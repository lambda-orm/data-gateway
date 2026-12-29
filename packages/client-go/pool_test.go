package gateway

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// connections runs calls from several goroutines, and says how many connections they opened
func connections(t *testing.T, callers, calls int, options ...Option) int64 {
	t.Helper()
	var opened atomic.Int64
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[{"id":1}]`))
	}))
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			opened.Add(1)
		}
	}
	server.Start()
	defer server.Close()
	client, err := Connect(context.Background(), server.URL+"/northwind", options...)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = client.Close() }()
	var wait sync.WaitGroup
	for range callers {
		wait.Add(1)
		go func() {
			defer wait.Done()
			for range calls {
				if _, err := client.Execute(context.Background(), "Products", nil, nil); err != nil {
					t.Error(err)
					return
				}
			}
		}()
	}
	wait.Wait()
	return opened.Load()
}

// With the 2 free connections for each server of net/http, many callers opened one for almost each call, until the
// machine had no ports left: "cannot assign requested address"
func TestManyCallersKeepTheirConnections(t *testing.T) {
	const callers = 64
	if opened := connections(t, callers, 30); opened > 2*callers {
		t.Fatalf("%d connections for %d callers", opened, callers)
	}
}

func TestWithHTTPClientIsTheOneThatSends(t *testing.T) {
	var sent atomic.Int64
	mine := &http.Client{Transport: roundTripper(func(r *http.Request) (*http.Response, error) {
		sent.Add(1)
		return http.DefaultTransport.RoundTrip(r)
	})}
	connections(t, 2, 5, WithHTTPClient(mine))
	if sent.Load() != 10 {
		t.Fatalf("%d requests by the client of the program, not 10", sent.Load())
	}
}

// a program that changed the default client of net/http (its traces, its proxy) still has it here
func TestTheDefaultClientThatTheProgramChangedIsUsed(t *testing.T) {
	var sent atomic.Int64
	http.DefaultClient.Transport = roundTripper(func(r *http.Request) (*http.Response, error) {
		sent.Add(1)
		return http.DefaultTransport.RoundTrip(r)
	})
	defer func() { http.DefaultClient.Transport = nil }()
	connections(t, 1, 3)
	if sent.Load() != 3 {
		t.Fatalf("%d requests by the default client, not 3", sent.Load())
	}
}

type roundTripper func(*http.Request) (*http.Response, error)

func (f roundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
