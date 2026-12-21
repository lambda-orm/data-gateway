package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/coder/websocket"
	oteltrace "go.opentelemetry.io/otel/trace"
)

// The traceparent of each request: in the header over HTTP, in params._meta over a WebSocket.

type traceKey struct{}

const parent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"

// traceOf reads the traceparent from the ctx of the operation, as OpenTelemetry would read its span
func traceOf(ctx context.Context) string {
	trace, _ := ctx.Value(traceKey{}).(string)
	return trace
}

func TestTraceparentREST(t *testing.T) {
	server, requests := fake(t, func(w http.ResponseWriter, _ *http.Request, _ seen) { reply(w, 200, []any{}) })
	c := connectTest(t, server.URL+"/northwind", WithTraceparent(traceOf))
	_, _ = c.Execute(context.WithValue(context.Background(), traceKey{}, parent), "Categories", nil, nil)
	_, _ = c.Execute(context.Background(), "Categories", nil, nil)
	if got := (*requests)[0].header.Get("traceparent"); got != parent {
		t.Errorf("traceparent %q", got)
	}
	if _, ok := (*requests)[1].header["Traceparent"]; ok {
		t.Errorf("an empty traceparent was sent: %v", (*requests)[1].header)
	}
	panics := connectTest(t, server.URL+"/northwind", WithTraceparent(func(context.Context) string { panic("no span") }))
	if _, err := panics.Execute(context.Background(), "Categories", nil, nil); err != nil {
		t.Errorf("a trace failed a request: %v", err)
	}
}

func TestTraceparentOfOpenTelemetry(t *testing.T) {
	server, requests := fake(t, func(w http.ResponseWriter, _ *http.Request, _ seen) { reply(w, 200, []any{}) })
	c := connectTest(t, server.URL+"/northwind")
	traceID, _ := oteltrace.TraceIDFromHex("0af7651916cd43dd8448eb211c80319c")
	spanID, _ := oteltrace.SpanIDFromHex("b7ad6b7169203331")
	span := oteltrace.NewSpanContext(oteltrace.SpanContextConfig{TraceID: traceID, SpanID: spanID, TraceFlags: oteltrace.FlagsSampled})
	_, _ = c.Execute(oteltrace.ContextWithSpanContext(context.Background(), span), "Categories", nil, nil)
	_, _ = c.Execute(context.Background(), "Categories", nil, nil)
	if got := (*requests)[0].header.Get("traceparent"); got != parent {
		t.Errorf("traceparent %q", got)
	}
	if _, ok := (*requests)[1].header["Traceparent"]; ok {
		t.Errorf("a traceparent without a span: %v", (*requests)[1].header)
	}
}

func TestTraceparentWebSocket(t *testing.T) {
	var mu sync.Mutex
	var handshake string
	var messages []rpcMessage
	server := wsServer(t, func(conn *websocket.Conn, m rpcMessage) {
		mu.Lock()
		messages = append(messages, m)
		mu.Unlock()
		send(conn, map[string]any{"jsonrpc": "2.0", "id": m.ID, "result": []any{}})
	})
	recording := httptestWrap(server.Config.Handler, func(r *http.Request) {
		mu.Lock()
		handshake = r.Header.Get("traceparent")
		mu.Unlock()
	})
	server.Config.Handler = recording
	ctx := context.WithValue(context.Background(), traceKey{}, parent)
	c, err := Connect(ctx, strings.Replace(server.URL, "http://", "ws://", 1)+"/northwind", withEnv(noEnv), WithAPIKey("k"), WithTraceparent(traceOf))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	data := map[string]any{"_meta": map[string]any{"other": 1}, "a": 1}
	if _, err := c.Execute(ctx, "Categories", data, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Execute(context.Background(), "Categories", nil, nil); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if handshake != parent {
		t.Errorf("the handshake: %q", handshake)
	}
	var first, second map[string]any
	_ = json.Unmarshal(messages[0].Params, &first)
	_ = json.Unmarshal(messages[1].Params, &second)
	if meta, _ := first["_meta"].(map[string]any); meta == nil || meta["traceparent"] != parent {
		t.Errorf("_meta of the first message: %s", messages[0].Params)
	}
	if _, ok := second["_meta"]; ok {
		t.Errorf("_meta without a trace: %s", messages[1].Params)
	}
	if _, ok := data["_meta"].(map[string]any)["traceparent"]; ok {
		t.Error("the caller's params were changed")
	}
}

func httptestWrap(next http.Handler, before func(*http.Request)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		before(r)
		next.ServeHTTP(w, r)
	})
}

func TestWithTraceparent(t *testing.T) {
	cases := []struct {
		params any
		want   string
	}{
		{nil, `{"_meta":{"traceparent":"t"}}`},
		{map[string]any{"a": 1}, `{"_meta":{"traceparent":"t"},"a":1}`},
		{map[string]any{"_meta": map[string]any{"progressToken": 7}}, `{"_meta":{"progressToken":7,"traceparent":"t"}}`},
		{map[string]any{"_meta": "x"}, `{"_meta":{"traceparent":"t"}}`},
		{[]any{1, 2}, `[1,2]`},
		{struct {
			ID int `json:"id"`
		}{3}, `{"_meta":{"traceparent":"t"},"id":3}`},
	}
	for _, c := range cases {
		text, _ := json.Marshal(withTraceparent(c.params, "t"))
		if string(text) != c.want {
			t.Errorf("%v: %s, want %s", c.params, text, c.want)
		}
	}
}
