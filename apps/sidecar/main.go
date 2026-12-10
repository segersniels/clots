// The clots sidecar joins the tailnet as its own node, serves HTTPS on <hostname>.<tailnet>.ts.net,
// and forwards admitted callers to the clots server on loopback.
package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"flag"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/tailcfg"
	"tailscale.com/tsnet"
)

// identityHeader carries the caller's Tailscale login to the clots server. The sidecar removes any
// value that the caller sent, so the server can trust it.
const identityHeader = "Clots-User-Login"

const (
	admissionOwner      = "tailscale_owner"
	admissionIdentified = "tailscale_identified"
)

// status is the file that `clots up`, `clots status`, and the server read to learn what the
// operator must do and when the tailnet address is reachable.
type status struct {
	// State is "starting", "needs_login", "needs_https" or "ready".
	State             string `json:"state"`
	AuthURL           string `json:"authUrl,omitempty"`
	URL               string `json:"url,omitempty"`
	NeedsApproval     bool   `json:"needsApproval,omitempty"`
	NeedsMagicDNS     bool   `json:"needsMagicDns,omitempty"`
	ProvisioningHTTPS bool   `json:"provisioningHttps,omitempty"`
}

// ownerCache keeps the Tailscale user ID that owns this node so admission does not have to query
// StatusWithoutPeers on every incoming HTTP request.
type ownerCache struct {
	mu     sync.RWMutex
	userID tailcfg.UserID
	ok     bool
}

func (c *ownerCache) set(id tailcfg.UserID) {
	c.mu.Lock()
	c.userID = id
	c.ok = true
	c.mu.Unlock()
}

func (c *ownerCache) get() (tailcfg.UserID, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.userID, c.ok
}

func main() {
	hostname := flag.String("hostname", "clots", "the name of the node on the tailnet")
	stateDir := flag.String("state-dir", "", "the directory for the Tailscale state and status.json")
	upstream := flag.String("upstream", "127.0.0.1:4587", "the address of the clots server")
	admission := flag.String("admission", admissionOwner, "who can connect: tailscale_owner or tailscale_identified")
	flag.Parse()

	if *stateDir == "" {
		log.Fatal("sidecar: --state-dir is required")
	}

	if *admission != admissionOwner && *admission != admissionIdentified {
		log.Fatalf("sidecar: unknown admission mode %q", *admission)
	}

	ctx, stopSignals := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopSignals()

	logf := func(string, ...any) {}
	if os.Getenv("CLOTS_TAILNET_DEBUG") == "1" {
		logf = log.Printf
	}

	server := &tsnet.Server{Hostname: *hostname, Dir: *stateDir, Logf: logf}
	client, err := server.LocalClient()
	if err != nil {
		log.Fatal(err)
	}

	statusPath := filepath.Join(*stateDir, "status.json")
	// Remove any status left behind by an earlier run before tsnet begins connecting.
	_ = os.Remove(statusPath)
	defer func() {
		_ = os.Remove(statusPath)
		_ = server.Close()
	}()

	var owner ownerCache
	listening := make(chan struct{})
	go reportStatus(ctx, client, statusPath, &owner, listening)

	// Listen blocks until tsnet finishes authenticating and bringing up the tailnet interface.
	listener, err := server.Listen("tcp", ":443")
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		log.Fatalf("sidecar: listen :443: %v", err)
	}
	close(listening)

	upstreamURL := &url.URL{Scheme: "http", Host: *upstream}
	proxy := newReverseProxy(upstreamURL)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		login, admitted := admit(r.Context(), client, &owner, r.RemoteAddr, *admission)
		if !admitted {
			http.Error(w, "clots: this Tailscale user is not admitted", http.StatusForbidden)
			return
		}

		// Strip any caller-supplied header and set the verified login before proxying.
		r.Header.Del(identityHeader)
		r.Header.Set(identityHeader, login)
		proxy.ServeHTTP(w, r)
	})

	httpsServer := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	// Also redirect plain HTTP on :80 to HTTPS so typing the bare .ts.net host in a browser works.
	var httpServer *http.Server
	if httpListener, err := server.Listen("tcp", ":80"); err == nil {
		httpServer = &http.Server{
			Handler:           http.HandlerFunc(redirectToHTTPS),
			ReadHeaderTimeout: 10 * time.Second,
		}
		go func() {
			if serveErr := httpServer.Serve(httpListener); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
				log.Printf("sidecar: http redirect server stopped: %v", serveErr)
			}
		}()
	}

	tlsListener := tls.NewListener(listener, newTLSConfig(client.GetCertificate))
	serveErrCh := make(chan error, 1)
	go func() {
		serveErrCh <- httpsServer.Serve(tlsListener)
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if httpServer != nil {
			_ = httpServer.Shutdown(shutdownCtx)
		}
		_ = httpsServer.Shutdown(shutdownCtx)
	case serveErr := <-serveErrCh:
		if serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			log.Printf("sidecar: https server stopped: %v", serveErr)
			os.Exit(1)
		}
	}
}

// newTLSConfig enables HTTP/2 negotiation on the Tailscale HTTPS listener for header compression
// and multiplexing. WebSockets stay on HTTP/1.1 because the Go HTTP/2 server does not advertise
// SETTINGS_ENABLE_CONNECT_PROTOCOL (RFC 8441) by default, so a browser opens a separate HTTP/1.1
// connection for each upgrade, and "http/1.1" must stay in NextProtos for that connection.
// GODEBUG=http2xconnect=1 turns the setting on, and httputil.ReverseProxy does not upgrade an
// HTTP/2 extended CONNECT, so keep it off.
func newTLSConfig(getCertificate func(*tls.ClientHelloInfo) (*tls.Certificate, error)) *tls.Config {
	return &tls.Config{
		GetCertificate: getCertificate,
		NextProtos:     []string{"h2", "http/1.1"},
	}
}

// newProxyTransport clones http.DefaultTransport with DisableCompression so loopback requests
// without Accept-Encoding do not trigger redundant gzip and gunzip between server and sidecar.
// Caller-supplied Accept-Encoding and upstream Content-Encoding headers still pass through.
func newProxyTransport() *http.Transport {
	if base, ok := http.DefaultTransport.(*http.Transport); ok {
		transport := base.Clone()
		transport.DisableCompression = true
		return transport
	}
	return &http.Transport{DisableCompression: true}
}

// newReverseProxy builds the loopback reverse proxy. Using Rewrite instead of the deprecated
// NewSingleHostReverseProxy strips spoofed X-Forwarded-* headers while preserving the Host header
// that the clots server's OriginCheck validates.
func newReverseProxy(upstream *url.URL) *httputil.ReverseProxy {
	return &httputil.ReverseProxy{
		Transport: newProxyTransport(),
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(upstream)
			pr.Out.Host = pr.In.Host
			pr.SetXForwarded()
			pr.Out.Header.Set("X-Forwarded-Proto", "https")
		},
		FlushInterval: -1,
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			log.Printf("sidecar: upstream error: %v", err)
			http.Error(w, "clots: the server is not reachable", http.StatusBadGateway)
		},
	}
}

// redirectToHTTPS redirects plain HTTP requests on port 80 to the same host over HTTPS.
func redirectToHTTPS(w http.ResponseWriter, r *http.Request) {
	if r.Host == "" {
		http.Error(w, "clots: missing Host header", http.StatusBadRequest)
		return
	}

	target := &url.URL{
		Scheme:   "https",
		Host:     r.Host,
		Path:     r.URL.Path,
		RawQuery: r.URL.RawQuery,
	}
	http.Redirect(w, r, target.String(), http.StatusMovedPermanently)
}

// admit reports the caller's login and whether the admission mode lets the caller in.
func admit(
	ctx context.Context,
	client *local.Client,
	owner *ownerCache,
	remoteAddr string,
	admission string,
) (string, bool) {
	who, err := client.WhoIs(ctx, remoteAddr)

	// A tagged node has no user, so it never passes.
	if err != nil || who == nil || who.UserProfile == nil || who.Node == nil || who.Node.IsTagged() {
		return "", false
	}

	if admission == admissionIdentified {
		return who.UserProfile.LoginName, true
	}

	ownerID, ok := owner.get()
	if !ok {
		self, err := client.StatusWithoutPeers(ctx)
		if err != nil || self == nil || self.Self == nil {
			return "", false
		}
		ownerID = self.Self.UserID
		owner.set(ownerID)
	}

	// The owner is the user who logged this node in.
	return who.UserProfile.LoginName, who.UserProfile.ID == ownerID
}

// reportStatus writes status.json each time the state of the node changes, and pre-warms the
// Let's Encrypt certificate before reporting "ready" so the first client connection does not time out.
func reportStatus(
	ctx context.Context,
	client *local.Client,
	path string,
	owner *ownerCache,
	listening <-chan struct{},
) {
	var last status
	var haveLast bool
	var certReady bool
	var lastCertAttempt time.Time

	writeIfChanged := func(current status) {
		if haveLast && current == last {
			return
		}
		last = current
		haveLast = true
		encoded, err := json.Marshal(current)
		if err != nil {
			return
		}

		// Write to a temporary file first, so a reader never sees a partial file.
		if err := os.WriteFile(path+".tmp", encoded, 0o600); err == nil {
			_ = os.Rename(path+".tmp", path)
		}
	}

	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()

	for {
		node, err := readNodeStatus(ctx, client)
		if err == nil && node != nil {
			if node.Self != nil {
				owner.set(node.Self.UserID)
			}

			isListening := false
			select {
			case <-listening:
				isListening = true
			default:
			}

			current := statusFromNode(node, isListening, certReady)
			writeIfChanged(current)

			// Once tsnet is listening with a certificate domain, pre-warm the certificate once.
			if isListening && !certReady && node.BackendState == "Running" && len(node.CertDomains) > 0 {
				if time.Since(lastCertAttempt) >= 5*time.Second {
					lastCertAttempt = time.Now()
					certCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
					_, _, certErr := client.CertPair(certCtx, node.CertDomains[0])
					cancel()
					if certErr == nil {
						certReady = true
						writeIfChanged(statusFromNode(node, true, true))
					} else if ctx.Err() == nil {
						log.Printf("sidecar: certificate provisioning for %s: %v", node.CertDomains[0], certErr)
					}
				}
			}
		}

		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func readNodeStatus(ctx context.Context, client *local.Client) (*ipnstate.Status, error) {
	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	return client.StatusWithoutPeers(reqCtx)
}

// statusFromNode maps a Tailscale node status snapshot to the status.json contract.
func statusFromNode(node *ipnstate.Status, isListening bool, certReady bool) status {
	switch node.BackendState {
	case "Running":
		// The tailnet admin must enable MagicDNS and HTTPS certificates before the node gets a cert domain.
		if len(node.CertDomains) == 0 {
			return status{
				State: "needs_https",
				// The suffix is set also when MagicDNS is off, so only this flag tells.
				NeedsMagicDNS: node.CurrentTailnet != nil && !node.CurrentTailnet.MagicDNSEnabled,
			}
		}

		if !isListening || !certReady {
			return status{
				State:             "starting",
				ProvisioningHTTPS: isListening && !certReady,
			}
		}

		return status{State: "ready", URL: "https://" + node.CertDomains[0]}

	case "NeedsMachineAuth":
		return status{State: "needs_login", NeedsApproval: true}

	case "NeedsLogin", "Stopped":
		return status{State: "needs_login", AuthURL: node.AuthURL}

	default:
		// Transitional states such as "Starting" or "NoState".
		return status{State: "starting"}
	}
}
