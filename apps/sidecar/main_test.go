package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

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
