package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
)

// restTransport is the REST API: each operation a request under the route of the schema
type restTransport struct {
	target *target
	client *http.Client
}

func (r *restTransport) name() Transport            { return TransportHTTP }
func (r *restTransport) open(context.Context) error { return nil }
func (r *restTransport) close() error               { return nil }

func (r *restTransport) call(ctx context.Context, operation string, a args) (json.RawMessage, error) {
	var raw json.RawMessage
	err := r.read(ctx, operation, a, false, func(response *http.Response, where string) error {
		text, err := io.ReadAll(response.Body)
		if err != nil {
			return &readError{err}
		}
		raw, err = jsonOf(response, text, where)
		return err
	})
	return raw, err
}

// callInto is call with its result decoded into a pointer. The rows of a list are decoded while they arrive: the answer
// is never whole in memory.
func (r *restTransport) callInto(ctx context.Context, operation string, a args, into any) error {
	// a gateway that does not have the rows in binary answers JSON
	return r.read(ctx, operation, a, operation == "execute" || operation == "query", func(response *http.Response, where string) error {
		if isRows(response) {
			return decodeBinary(response.Body, into)
		}
		return decodeAnswer(response, where, into)
	})
}

// read does the request of an operation, and gives its answer to use when it is not an error. The timeout is for both.
func (r *restTransport) read(ctx context.Context, operation string, a args, binary bool, use func(response *http.Response, where string) error) error {
	route, ok := rest[operation]
	if !ok {
		return unsupported(TransportHTTP, operation)
	}
	ctx, cancel := withTimeout(ctx, r.target.timeout)
	defer cancel()
	to := route(a)
	var body io.Reader
	if to.body != nil {
		text, err := json.Marshal(to.body)
		if err != nil {
			return &Error{Code: CodeInvalid, Message: "the arguments are not JSON: " + err.Error(), Transport: TransportHTTP, Operation: operation, cause: err}
		}
		body = bytes.NewReader(text)
	}
	url := r.target.url + to.path
	request, err := http.NewRequestWithContext(ctx, to.method, url, body)
	if err != nil {
		return transportError(TransportHTTP, err.Error(), err)
	}
	headers, err := r.target.headersOf(ctx)
	if err != nil {
		return err
	}
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if id := str(a, "transaction"); id != "" {
		request.Header.Set(TransactionHeader, id)
	}
	request.Header.Set("Accept", "application/json")
	if binary {
		request.Header.Set("Accept", rowsOrJSON)
	}
	response, err := r.client.Do(request)
	if err != nil {
		return failed(ctx, r.target, operation, to.method+" "+url, err)
	}
	defer response.Body.Close()
	if response.StatusCode >= 200 && response.StatusCode < 300 {
		err := use(response, to.method+" "+to.path)
		var cut *readError
		if errors.As(err, &cut) {
			return failed(ctx, r.target, operation, to.method+" "+url, cut.err)
		}
		return err
	}
	text, err := io.ReadAll(response.Body)
	if err != nil {
		return failed(ctx, r.target, operation, to.method+" "+url, err)
	}
	return errorOf(response, text)
}

func isRows(response *http.Response) bool {
	return strings.HasPrefix(response.Header.Get("Content-Type"), rowsType)
}

// jsonOf is the body of an answer that is not an error, as JSON
func jsonOf(response *http.Response, text []byte, where string) (json.RawMessage, error) {
	trimmed := bytes.TrimSpace(text)
	if len(trimmed) == 0 {
		return json.RawMessage("null"), nil
	}
	// typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
	if strings.HasPrefix(response.Header.Get("Content-Type"), "text/plain") {
		quoted, _ := json.Marshal(string(text))
		return json.RawMessage(quoted), nil
	}
	if !json.Valid(trimmed) {
		return nil, notJSON(where)
	}
	return json.RawMessage(trimmed), nil
}

func notJSON(where string) error {
	return transportError(TransportHTTP, where+" answered something that is not JSON", nil)
}

func errorOf(response *http.Response, text []byte) error {
	trimmed := bytes.TrimSpace(text)
	var payload struct {
		Error       string       `json:"error"`
		Code        any          `json:"code"`
		Message     string       `json:"message"`
		Suggestions []Suggestion `json:"suggestions"`
		Fault
	}
	_ = json.Unmarshal(trimmed, &payload)
	message := payload.Message
	if message == "" {
		message = strings.TrimSpace(string(text))
	}
	if message == "" {
		message = http.StatusText(response.StatusCode)
	}
	return gatewayError(TransportHTTP, answer{status: response.StatusCode, name: payload.Error, dbCode: payload.Code, message: message, suggestions: payload.Suggestions, fault: payload.Fault})
}
