package gateway

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// batches is the source of a Stream: its next batch (io.EOF when it ended well), and how to stop it
type batches interface {
	next(ctx context.Context) ([]json.RawMessage, error)
	stop()
}

// Stream is a read in streaming (the gateway ≥ 8.2, over http(s):// and ws(s)://): its rows a batch at a time as the
// gateway reads them, without the whole result in memory on either side. As sql.Rows:
//
//	stream, err := client.Stream(ctx, "Orders.include(p => p.details)", nil, &gateway.QueryOptions{BatchSize: 500})
//	if err != nil { … }
//	defer stream.Close()
//	for stream.Next() {
//		var orders []Order
//		if err := stream.Decode(&orders); err != nil { … }
//	}
//	if err := stream.Err(); err != nil { … }
//
// Close before its end stops the read in the gateway. An error after the first rows (the gateway's, with the same
// code as Execute's) comes in Err; a stream cut before its end is CodeTransport.
type Stream struct {
	ctx     context.Context
	source  batches
	binary  *binaryRows // the source, when its rows come in binary
	batch   []json.RawMessage
	err     error
	done    bool
	onError func(error) error
}

// Next advances to the next batch: false at the end, or on an error (Err says which).
func (s *Stream) Next() bool {
	if s.done {
		return false
	}
	var batch []json.RawMessage
	var err error
	if s.binary != nil {
		err = s.binary.advance()
	} else {
		batch, err = s.source.next(s.ctx)
	}
	if err != nil {
		s.done = true
		s.batch = nil
		// io.EOF itself: a transport error wraps the io.EOF of a body cut before its end
		if err != io.EOF { //nolint:errorlint
			s.err = s.onError(err)
		}
		s.source.stop()
		return false
	}
	s.batch = batch
	return true
}

// Batch is the rows of the batch Next advanced to, each one as its JSON.
func (s *Stream) Batch() []json.RawMessage {
	if s.binary != nil && s.batch == nil && !s.done {
		s.batch, _ = s.binary.raw()
	}
	return s.batch
}

// Decode decodes the rows of the current batch into v: a pointer to a slice ([]Order, []map[string]any, …).
func (s *Stream) Decode(v any) error {
	if s.binary != nil && !s.done {
		return s.binary.decode(v)
	}
	return unmarshalRows(s.batch, v)
}

func unmarshalRows(rows []json.RawMessage, v any) error {
	var text bytes.Buffer
	text.WriteByte('[')
	for i, row := range rows {
		if i > 0 {
			text.WriteByte(',')
		}
		text.Write(row)
	}
	text.WriteByte(']')
	return json.Unmarshal(text.Bytes(), v)
}

// Err is the error that ended the stream, nil when it ended well (or was closed).
func (s *Stream) Err() error { return s.err }

// Close stops the stream: before its end, the read in the gateway stops too.
func (s *Stream) Close() error {
	if !s.done {
		s.done = true
		s.source.stop()
	}
	return nil
}

// Stream reads a query in streaming: its rows in batches of options.BatchSize as the gateway reads them. Only reads
// (a write is CodeInvalid, StreamNotSupportedError), over http(s):// (binary rows, or NDJSON) and ws(s):// (query.stream); on MCP,
// CodeUnsupported. An error before the first row may come here or in Err.
func (c *Client) Stream(ctx context.Context, query string, data any, options *QueryOptions) (*Stream, error) {
	s, ok := c.transport.(streamer)
	if !ok {
		return nil, &Error{Code: CodeUnsupported, Message: "stream is not available on " + string(c.Transport()) + ": " + where["stream"], Transport: c.Transport(), Operation: "stream"}
	}
	label := func(err error) error {
		var e *Error
		if errors.As(err, &e) && e.Operation == "" {
			e.Operation = "stream"
		}
		return err
	}
	source, err := s.stream(ctx, args{"query": query, "data": data, "options": c.queryOptions(options)})
	if err != nil {
		return nil, label(err)
	}
	binary, _ := source.(*binaryRows)
	return &Stream{ctx: ctx, source: source, binary: binary, onError: label}, nil
}

// ------------------------------------------------------------------------------------------------- REST: NDJSON

// ndjson is the answer of POST /execute with Accept: application/x-ndjson: a row per line, the last one
// {"@end":…} or {"@error":…}
type ndjson struct {
	transport Transport
	reader    *bufio.Reader
	body      io.Closer
	cancel    context.CancelFunc
	ended     bool
	pending   error
}

func (r *restTransport) stream(ctx context.Context, a args) (batches, error) {
	ctx, cancel := context.WithCancel(ctx)
	text, err := json.Marshal(obj("query", a["query"], "data", dataOf(a), "options", a["options"]))
	if err != nil {
		cancel()
		return nil, &Error{Code: CodeInvalid, Message: "the arguments are not JSON: " + err.Error(), Transport: TransportHTTP, cause: err}
	}
	url := r.target.url + "/execute"
	request, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(text))
	if err != nil {
		cancel()
		return nil, transportError(TransportHTTP, err.Error(), err)
	}
	headers, err := r.target.headersOf(ctx)
	if err != nil {
		cancel()
		return nil, err
	}
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", rowsOrLines)
	// the timeout of the connection is for its headers: the rows take what they take
	var expired atomic.Bool
	timer := time.AfterFunc(r.target.timeout, func() { expired.Store(true); cancel() })
	response, err := r.client.Do(request)
	timer.Stop()
	if err != nil {
		cancel()
		if expired.Load() {
			return nil, timeoutError(TransportHTTP, "stream", r.target.timeout, err)
		}
		return nil, failed(ctx, r.target, "stream", "POST "+url, err)
	}
	if response.StatusCode >= 200 && response.StatusCode < 300 && isRows(response) {
		return &binaryRows{source: rowsReader{reader: response.Body}, body: response.Body, cancel: cancel}, nil
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 || !strings.Contains(response.Header.Get("Content-Type"), "ndjson") {
		defer cancel()
		defer response.Body.Close()
		body, _ := io.ReadAll(response.Body)
		if response.StatusCode >= 200 && response.StatusCode < 300 {
			return nil, transportError(TransportHTTP, "POST /execute did not answer NDJSON: a gateway older than 8.2", nil)
		}
		var payload struct {
			Error   string `json:"error"`
			Code    any    `json:"code"`
			Message string `json:"message"`
			Fault
		}
		_ = json.Unmarshal(body, &payload)
		message := payload.Message
		if message == "" {
			message = http.StatusText(response.StatusCode)
		}
		return nil, gatewayError(TransportHTTP, answer{status: response.StatusCode, name: payload.Error, dbCode: payload.Code, message: message, fault: payload.Fault})
	}
	return &ndjson{transport: TransportHTTP, reader: bufio.NewReaderSize(response.Body, 64*1024), body: response.Body, cancel: cancel}, nil
}

// next is the rows of the lines that arrived (at least one line), as they came in a batch of the gateway
func (n *ndjson) next(context.Context) ([]json.RawMessage, error) {
	if n.pending != nil {
		return nil, n.pending
	}
	var rows []json.RawMessage
	for {
		line, err := n.reader.ReadBytes('\n')
		line = bytes.TrimSpace(line)
		if len(line) > 0 {
			switch {
			case bytes.HasPrefix(line, []byte(`{"@end"`)):
				n.ended = true
			case bytes.HasPrefix(line, []byte(`{"@error"`)):
				var e struct {
					Error struct {
						Error   string `json:"error"`
						Code    any    `json:"code"`
						Message string `json:"message"`
						Status  int    `json:"status"`
						Fault
					} `json:"@error"`
				}
				_ = json.Unmarshal(line, &e)
				status := e.Error.Status
				if status == 0 {
					status = 500
				}
				n.pending = gatewayError(n.transport, answer{status: status, name: e.Error.Error, dbCode: e.Error.Code, message: e.Error.Message, fault: e.Error.Fault})
				if len(rows) > 0 {
					return rows, nil
				}
				return nil, n.pending
			default:
				rows = append(rows, json.RawMessage(append([]byte(nil), line...)))
			}
		}
		if err != nil {
			if n.ended {
				n.pending = io.EOF
			} else {
				n.pending = transportError(n.transport, "the stream was cut before its end", err)
			}
			if len(rows) > 0 {
				return rows, nil
			}
			return nil, n.pending
		}
		// what arrived so far is a batch
		if len(rows) > 0 && n.reader.Buffered() == 0 {
			return rows, nil
		}
	}
}

func (n *ndjson) stop() {
	n.cancel()
	_ = n.body.Close()
}

// ------------------------------------------------------------------------------------------ WebSocket: query.stream

// rpcStream is query.stream: its rows in query.rows notifications with the id of its request, then its answer
type rpcStream struct {
	socket  *rpcSocket
	id      int64
	answer  chan rpcMessage
	off     func()
	mu      sync.Mutex
	queue   [][]json.RawMessage
	arrived chan struct{}
	result  *rpcMessage
	stopped bool
}

func (w *webSocketTransport) stream(ctx context.Context, a args) (batches, error) {
	s := &rpcStream{socket: w.socket, arrived: make(chan struct{}, 1)}
	// the listener before the request: its first rows may come before start returns
	ready := make(chan struct{})
	s.off = w.socket.on("query.rows", func(params json.RawMessage) {
		<-ready
		var batch struct {
			ID   int64             `json:"id"`
			Rows []json.RawMessage `json:"rows"`
		}
		if json.Unmarshal(params, &batch) != nil || batch.ID != s.id {
			return
		}
		s.mu.Lock()
		s.queue = append(s.queue, batch.Rows)
		s.mu.Unlock()
		s.signal()
	})
	id, answer, early, err := w.socket.start(ctx, "query.stream", obj("query", a["query"], "data", dataOf(a), "options", a["options"]))
	s.id = id
	close(ready)
	if err != nil || early != nil {
		s.off()
		if early != nil {
			return nil, rpcFailure(*early)
		}
		return nil, failed(ctx, w.target, "stream", "query.stream", err)
	}
	s.answer = answer
	return s, nil
}

func (s *rpcStream) signal() {
	select {
	case s.arrived <- struct{}{}:
	default:
	}
}

func (s *rpcStream) next(ctx context.Context) ([]json.RawMessage, error) {
	for {
		s.mu.Lock()
		if len(s.queue) > 0 {
			batch := s.queue[0]
			s.queue = s.queue[1:]
			s.mu.Unlock()
			return batch, nil
		}
		result := s.result
		s.mu.Unlock()
		if result != nil {
			if result.Error != nil {
				return nil, rpcFailure(*result)
			}
			return nil, io.EOF
		}
		select {
		case <-s.arrived:
		case message := <-s.answer:
			// every query.rows came before its answer, on the same socket
			s.mu.Lock()
			s.result = &message
			s.mu.Unlock()
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

func (s *rpcStream) stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.stopped {
		return
	}
	s.stopped = true
	s.off()
	if s.result == nil {
		s.socket.forget(s.id)
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = s.socket.notifyWith(ctx, "query.cancel", map[string]any{"id": s.id})
	}
}
