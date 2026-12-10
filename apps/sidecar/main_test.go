package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"sync"
	"testing"
	"time"

	"tailscale.com/ipn/ipnstate"
)

func TestStatusFromNode(t *testing.T) {
	tests := []struct {
		name        string
		node        *ipnstate.Status
		isListening bool
		certReady   bool
		want        status
	}{
		{
			name: "starting transitional state",
			node: &ipnstate.Status{BackendState: "Starting"},
			want: status{State: "starting"},
		},
		{
			name: "needs login with auth url",
			node: &ipnstate.Status{BackendState: "NeedsLogin", AuthURL: "https://login.tailscale.com/a/123"},
			want: status{State: "needs_login", AuthURL: "https://login.tailscale.com/a/123"},
		},
		{
			name: "needs machine approval",
			node: &ipnstate.Status{BackendState: "NeedsMachineAuth"},
			want: status{State: "needs_login", NeedsApproval: true},
		},
		{
			name: "needs https when magic dns is enabled",
			node: &ipnstate.Status{
				BackendState:   "Running",
				CurrentTailnet: &ipnstate.TailnetStatus{MagicDNSSuffix: "tail1234.ts.net", MagicDNSEnabled: true},
			},
			want: status{State: "needs_https", NeedsMagicDNS: false},
		},
		{
			name: "needs magic dns and https when magic dns is off, although the suffix is set",
			node: &ipnstate.Status{
				BackendState:   "Running",
				CurrentTailnet: &ipnstate.TailnetStatus{MagicDNSSuffix: "tail1234.ts.net"},
			},
			want: status{State: "needs_https", NeedsMagicDNS: true},
		},
		{
			name: "running before listener is up",
			node: &ipnstate.Status{
				BackendState: "Running",
				CertDomains:  []string{"clots.tail1234.ts.net"},
			},
			isListening: false,
			certReady:   false,
			want:        status{State: "starting", ProvisioningHTTPS: false},
		},
		{
			name: "provisioning https certificate",
			node: &ipnstate.Status{
				BackendState: "Running",
				CertDomains:  []string{"clots.tail1234.ts.net"},
			},
			isListening: true,
			certReady:   false,
			want:        status{State: "starting", ProvisioningHTTPS: true},
		},
		{
			name: "ready once listening and certificate is warmed",
			node: &ipnstate.Status{
				BackendState: "Running",
				CertDomains:  []string{"clots.tail1234.ts.net"},
			},
			isListening: true,
			certReady:   true,
			want:        status{State: "ready", URL: "https://clots.tail1234.ts.net"},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := statusFromNode(tc.node, tc.isListening, tc.certReady)
			if got != tc.want {
				t.Fatalf("statusFromNode() = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestRedirectToHTTPS(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "http://clots.tail1234.ts.net/bots?tab=1", nil)
	rec := httptest.NewRecorder()

	redirectToHTTPS(rec, req)

	if rec.Code != http.StatusMovedPermanently {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusMovedPermanently)
	}
	if got, want := rec.Header().Get("Location"), "https://clots.tail1234.ts.net/bots?tab=1"; got != want {
		t.Fatalf("Location = %q, want %q", got, want)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return fn(r)
}

func TestNewReverseProxyPreservesHostAndSetsForwardedHeaders(t *testing.T) {
	var receivedHost string
	var receivedURL string
	var receivedProto string
	var receivedForwardedFor string

	upstreamURL, err := url.Parse("http://127.0.0.1:4587")
	if err != nil {
		t.Fatal(err)
	}

	proxy := newReverseProxy(upstreamURL)
	proxy.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		receivedHost = r.Host
		receivedURL = r.URL.String()
		receivedProto = r.Header.Get("X-Forwarded-Proto")
		receivedForwardedFor = r.Header.Get("X-Forwarded-For")
		rec := httptest.NewRecorder()
		rec.WriteHeader(http.StatusOK)
		return rec.Result(), nil
	})

	req := httptest.NewRequest(http.MethodGet, "https://clots.tail1234.ts.net/server", nil)
	req.Host = "clots.tail1234.ts.net"
	req.RemoteAddr = "100.64.0.1:54321"
	req.Header.Set("X-Forwarded-For", "1.2.3.4")
	rec := httptest.NewRecorder()

	proxy.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if receivedHost != "clots.tail1234.ts.net" {
		t.Fatalf("Host = %q, want %q", receivedHost, "clots.tail1234.ts.net")
	}
	if receivedURL != "http://127.0.0.1:4587/server" {
		t.Fatalf("URL = %q, want %q", receivedURL, "http://127.0.0.1:4587/server")
	}
	if receivedProto != "https" {
		t.Fatalf("X-Forwarded-Proto = %q, want %q", receivedProto, "https")
	}
	// Rewrite + SetXForwarded strips client-supplied X-Forwarded-For instead of appending to spoofed values.
	if receivedForwardedFor != "100.64.0.1" {
		t.Fatalf("X-Forwarded-For = %q, want %q", receivedForwardedFor, "100.64.0.1")
	}
}

// pipeListener serves real HTTP and TLS connections over in-memory net.Pipe pairs so tests never
// need loopback sockets.
type pipeListener struct {
	conns  chan net.Conn
	closed chan struct{}
	once   sync.Once
}

func newPipeListener() *pipeListener {
	return &pipeListener{
		conns:  make(chan net.Conn),
		closed: make(chan struct{}),
	}
}

func (l *pipeListener) Accept() (net.Conn, error) {
	select {
	case conn := <-l.conns:
		return conn, nil
	case <-l.closed:
		return nil, net.ErrClosed
	}
}

func (l *pipeListener) Close() error {
	l.once.Do(func() { close(l.closed) })
	return nil
}

func (l *pipeListener) Addr() net.Addr {
	return &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 443}
}

func (l *pipeListener) DialContext(ctx context.Context, _, _ string) (net.Conn, error) {
	clientConn, serverConn := net.Pipe()
	select {
	case l.conns <- serverConn:
		return clientConn, nil
	case <-l.closed:
		_ = clientConn.Close()
		_ = serverConn.Close()
		return nil, errors.New("listener closed")
	case <-ctx.Done():
		_ = clientConn.Close()
		_ = serverConn.Close()
		return nil, ctx.Err()
	}
}

func TestNewReverseProxyDisablesLoopbackCompressionAndPassesHeadersThrough(t *testing.T) {
	var compressedBody bytes.Buffer
	gz := gzip.NewWriter(&compressedBody)
	if _, err := gz.Write([]byte("compressed payload from clots server")); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}

	var receivedAcceptEncoding string
	ln := newPipeListener()
	defer func() { _ = ln.Close() }()

	upstream := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAcceptEncoding = r.Header.Get("Accept-Encoding")
			if receivedAcceptEncoding != "" {
				w.Header().Set("Content-Encoding", "gzip")
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(compressedBody.Bytes())
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("plain payload"))
		}),
		ReadHeaderTimeout: 5 * time.Second,
	}
	defer func() { _ = upstream.Close() }()
	go func() {
		_ = upstream.Serve(ln)
	}()

	upstreamURL, err := url.Parse("http://127.0.0.1:4587")
	if err != nil {
		t.Fatal(err)
	}

	proxy := newReverseProxy(upstreamURL)
	transport, ok := proxy.Transport.(*http.Transport)
	if !ok {
		t.Fatalf("proxy.Transport = %T, want *http.Transport", proxy.Transport)
	}
	if !transport.DisableCompression {
		t.Fatalf("proxy transport DisableCompression = false, want true")
	}
	if defaultTransport, ok := http.DefaultTransport.(*http.Transport); ok && defaultTransport.DisableCompression {
		t.Fatalf("http.DefaultTransport was mutated: DisableCompression = true")
	}
	transport.DialContext = ln.DialContext

	t.Run("does not inject Accept-Encoding when caller omits it", func(t *testing.T) {
		receivedAcceptEncoding = "sentinel"
		req := httptest.NewRequest(http.MethodGet, "https://clots.tail1234.ts.net/health", nil)
		rec := httptest.NewRecorder()

		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if receivedAcceptEncoding != "" {
			t.Fatalf("upstream Accept-Encoding = %q, want empty", receivedAcceptEncoding)
		}
		if got := rec.Header().Get("Content-Encoding"); got != "" {
			t.Fatalf("Content-Encoding = %q, want empty", got)
		}
		if got := rec.Body.String(); got != "plain payload" {
			t.Fatalf("body = %q, want %q", got, "plain payload")
		}
	})

	t.Run("passes caller Accept-Encoding and upstream Content-Encoding through untouched", func(t *testing.T) {
		receivedAcceptEncoding = ""
		req := httptest.NewRequest(http.MethodGet, "https://clots.tail1234.ts.net/assets/app.js", nil)
		req.Header.Set("Accept-Encoding", "br, gzip")
		rec := httptest.NewRecorder()

		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if receivedAcceptEncoding != "br, gzip" {
			t.Fatalf("upstream Accept-Encoding = %q, want %q", receivedAcceptEncoding, "br, gzip")
		}
		if got := rec.Header().Get("Content-Encoding"); got != "gzip" {
			t.Fatalf("Content-Encoding = %q, want %q", got, "gzip")
		}
		if !bytes.Equal(rec.Body.Bytes(), compressedBody.Bytes()) {
			t.Fatalf("response body was altered instead of passed through as raw gzip bytes")
		}
	})
}

func TestNewTLSConfigNegotiatesHTTP2(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
	}
	certDER, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert := &tls.Certificate{
		Certificate: [][]byte{certDER},
		PrivateKey:  key,
	}

	tlsConfig := newTLSConfig(func(*tls.ClientHelloInfo) (*tls.Certificate, error) {
		return cert, nil
	})
	wantProtos := []string{"h2", "http/1.1"}
	if !slices.Equal(tlsConfig.NextProtos, wantProtos) {
		t.Fatalf("NextProtos = %v, want %v", tlsConfig.NextProtos, wantProtos)
	}
	if tlsConfig.GetCertificate == nil {
		t.Fatal("GetCertificate = nil, want non-nil")
	}

	ln := newPipeListener()
	defer func() { _ = ln.Close() }()

	server := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(r.Proto))
		}),
		ReadHeaderTimeout: 5 * time.Second,
	}
	defer func() { _ = server.Close() }()

	go func() {
		_ = server.Serve(tls.NewListener(ln, tlsConfig))
	}()

	client := &http.Client{
		Transport: &http.Transport{
			DialContext:       ln.DialContext,
			ForceAttemptHTTP2: true,
			TLSClientConfig:   &tls.Config{InsecureSkipVerify: true},
		},
	}
	defer client.CloseIdleConnections()

	resp, err := client.Get("https://127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	if resp.Proto != "HTTP/2.0" || string(body) != "HTTP/2.0" {
		t.Fatalf("negotiated proto = %q (server saw %q), want HTTP/2.0", resp.Proto, string(body))
	}
}
