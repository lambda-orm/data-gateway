package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

type decodeRow struct {
	ID    int       `json:"id"`
	Name  *string   `json:"name"`
	Lines []float64 `json:"lines"`
}

type ownRows []decodeRow

func (o *ownRows) UnmarshalJSON([]byte) error { *o = ownRows{{ID: 99}}; return nil }

func asJSON(handler http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		handler(w, r)
	})
}

func answering(t *testing.T, handler http.HandlerFunc, options ...Option) *Client {
	t.Helper()
	server := httptest.NewServer(asJSON(handler))
	t.Cleanup(server.Close)
	client, err := Connect(context.Background(), server.URL+"/northwind", options...)
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func jsonBody(body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(body))
	}
}

// the same value and the same error as json.Unmarshal of the whole answer
func same[T any](t *testing.T, body string) {
	t.Helper()
	var expected T
	wrong := json.Unmarshal([]byte(body), &expected)
	got, err := ExecuteInto[T](context.Background(), answering(t, jsonBody(body)), "Q", nil, nil)
	if (wrong != nil) != (err != nil) {
		t.Fatalf("%T %q: error %v, not %v", got, body, err, wrong)
	}
	if !reflect.DeepEqual(got, expected) {
		t.Fatalf("%T %q: %#v, not %#v", got, body, got, expected)
	}
}

func TestTheRowsDecodeAsTheWholeAnswer(t *testing.T) {
	var many strings.Builder
	for i := range 5000 {
		fmt.Fprintf(&many, `,{"id":%d,"name":"ñ\u00e1 \"%d\"","lines":[1.5,%d]}`, i, i, i)
	}
	for _, body := range []string{
		"null", "[]", " \n[ ] \n", `[{"id":1,"name":null}]`, `[null,{"id":2}]`, `[{"id":"text"},{"id":2}]`, `{"id":1}`, `[1,"a",[2],{"b":[]}]`,
		`3`, `"text"`, "[" + many.String()[1:] + "]",
	} {
		same[[]decodeRow](t, body)
		same[[]*decodeRow](t, body)
		same[[]map[string]any](t, body)
		same[any](t, body)
		same[[]any](t, body)
		same[json.RawMessage](t, body)
		same[ownRows](t, body)
		same[[2]any](t, body)
		same[*[]decodeRow](t, body)
	}
}

func TestAnAnswerThatIsNotJSONIsAnErrorOfTheTransport(t *testing.T) {
	for _, body := range []string{`[{"id":1},`, `[{"id":1}`, `[{"id":1}{"id":2}]`, `[{"id":1}] x`, `[{"id":1}] []`, `[1,]`, `{`, `<html>`} {
		rows, err := ExecuteInto[[]decodeRow](context.Background(), answering(t, jsonBody(body)), "Q", nil, nil)
		var e *Error
		if !errors.As(err, &e) || e.Code != CodeTransport || e.Operation != "execute" || rows != nil {
			t.Fatalf("%q: %v %v", body, rows, err)
		}
	}
}

func TestAnAnswerCutIsAnErrorOfTheTransport(t *testing.T) {
	client := answering(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`[{"id":1},{"id":2}`))
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	})
	rows, err := ExecuteInto[[]decodeRow](context.Background(), client, "Q", nil, nil)
	var e *Error
	if !errors.As(err, &e) || e.Code != CodeTransport || strings.Contains(e.Message, "not JSON") || rows != nil {
		t.Fatalf("%v %v", rows, err)
	}
}

func TestTheTimeoutIsAlsoForTheRows(t *testing.T) {
	slow := func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`[{"id":1},`))
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}
	_, err := ExecuteInto[[]decodeRow](context.Background(), answering(t, slow, WithTimeout(50*time.Millisecond)), "Q", nil, nil)
	var e *Error
	if !errors.As(err, &e) || e.Code != CodeTimeout {
		t.Fatalf("%v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(50*time.Millisecond, cancel)
	if _, err = ExecuteInto[[]decodeRow](ctx, answering(t, slow), "Q", nil, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("%v", err)
	}
}

// a row is decoded before the next ones are sent
func TestTheRowsAreDecodedWhileTheyArrive(t *testing.T) {
	seen := make(chan struct{}, 1)
	client := answering(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`["first",`))
		w.(http.Flusher).Flush()
		select {
		case <-seen:
			_, _ = w.Write([]byte(`"second"]`))
		case <-time.After(5 * time.Second):
			_, _ = w.Write([]byte(`"late"]`))
		}
	})
	arrived = seen
	rows, err := ExecuteInto[[]signal](context.Background(), client, "Q", nil, nil)
	if err != nil || len(rows) != 2 || rows[1] != "second" {
		t.Fatalf("%v %v", rows, err)
	}
}

type signal string

var arrived chan struct{}

func (s *signal) UnmarshalJSON(raw []byte) error {
	*s = signal(strings.Trim(string(raw), `"`))
	select {
	case arrived <- struct{}{}:
	default:
	}
	return nil
}

func BenchmarkExecuteInto(b *testing.B) {
	body := []byte("[" + strings.Repeat(`{"id":1,"name":"a name of a row","lines":[1.5,2,3.25]},`, 100_000) + `{"id":2}]`)
	server := httptest.NewServer(asJSON(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(body) }))
	defer server.Close()
	client, _ := Connect(context.Background(), server.URL+"/x")
	b.ReportAllocs()
	for range b.N {
		if rows, err := ExecuteInto[[]decodeRow](context.Background(), client, "Q", nil, nil); err != nil || len(rows) != 100_001 {
			b.Fatal(err)
		}
	}
}
