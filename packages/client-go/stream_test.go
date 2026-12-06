package gateway

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

// ndjsonServer answers POST /execute with these lines, a flush after each
func ndjsonServer(t *testing.T, lines ...string) (string, *[]seen) {
	server, requests := fake(t, func(w http.ResponseWriter, _ *http.Request, _ seen) {
		w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
		w.WriteHeader(200)
		for _, line := range lines {
			_, _ = w.Write([]byte(line + "\n"))
			w.(http.Flusher).Flush()
		}
	})
	return server.URL + "/northwind", requests
}

func drain(s *Stream) ([]map[string]any, error) {
	var rows []map[string]any
	for s.Next() {
		var batch []map[string]any
		if err := s.Decode(&batch); err != nil {
			return rows, err
		}
		rows = append(rows, batch...)
	}
	return rows, s.Err()
}

func TestRESTStream(t *testing.T) {
	url, requests := ndjsonServer(t, `{"id":1}`, `{"id":2,"name":"a\nb"}`, `{"id":3}`, `{"@end":{"rows":3}}`)
	c := connectTest(t, url, WithAPIKey("k"))
	s, err := c.Stream(context.Background(), "Products.map(p => p.id)", nil, &QueryOptions{BatchSize: 2})
	if err != nil {
		t.Fatal(err)
	}
	rows, err := drain(s)
	if err != nil || len(rows) != 3 || rows[1]["name"] != "a\nb" {
		t.Fatalf("%v %v", rows, err)
	}
	r := (*requests)[0]
	if r.path != "/northwind/execute" || r.header.Get("Accept") != "application/x-ndjson" || r.body["options"].(map[string]any)["batchSize"] != float64(2) {
		t.Errorf("%+v", r)
	}
}

func TestRESTStreamErrors(t *testing.T) {
	// an error after its first rows: those rows, then the error with its code
	url, _ := ndjsonServer(t, `{"id":1}`, `{"@error":{"error":"TooManyRowsError","message":"more than 1","status":422}}`)
	s, err := connectTest(t, url).Stream(context.Background(), "Products", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := drain(s)
	if len(rows) != 1 || !IsCode(err, CodeInvalid) || err.(*Error).Name != "TooManyRowsError" || err.(*Error).Operation != "stream" {
		t.Fatalf("%v %v", rows, err)
	}
	// cut before its end: transport
	url, _ = ndjsonServer(t, `{"id":1}`)
	s, _ = connectTest(t, url).Stream(context.Background(), "Products", nil, nil)
	if _, err := drain(s); !IsCode(err, CodeTransport) {
		t.Fatalf("%v", err)
	}
	// an error before the first row: the answer of the gateway, as Execute's
	server, _ := fake(t, func(w http.ResponseWriter, _ *http.Request, _ seen) {
		reply(w, 422, map[string]any{"error": "StreamNotSupportedError", "message": "a stream reads"})
	})
	if _, err := connectTest(t, server.URL+"/northwind").Stream(context.Background(), "Products.insert()", nil, nil); !IsCode(err, CodeInvalid) || !strings.Contains(err.Error(), "a stream reads") {
		t.Fatalf("%v", err)
	}
}
