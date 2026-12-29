package gateway

import (
	"net/http"
	"sync"
)

// freeConnections is how many connections without a request are kept for each gateway. net/http keeps 2 and closes the
// others: with many callers it opens one for almost each request, until the machine has no ports left.
const freeConnections = 256

var pooled = sync.OnceValue(func() *http.Client {
	base, ok := http.DefaultTransport.(*http.Transport)
	if !ok {
		return http.DefaultClient
	}
	transport := base.Clone()
	if transport.MaxIdleConnsPerHost < freeConnections {
		transport.MaxIdleConnsPerHost = freeConnections
	}
	transport.MaxIdleConns = 0 // without a limit for all the gateways together
	return &http.Client{Transport: transport}
})

// httpClient is the one of WithHTTPClient, or one for all the connections of the program: the default of net/http, as it
// is at the first Connect, with more free connections. A program that changed http.DefaultClient has the one it put.
func (t *target) httpClient() *http.Client {
	if t.http != nil {
		return t.http
	}
	d := http.DefaultClient
	if d.Transport != nil || d.CheckRedirect != nil || d.Jar != nil || d.Timeout != 0 {
		return d
	}
	return pooled()
}
