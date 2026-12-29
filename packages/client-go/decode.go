package gateway

import (
	"bufio"
	"encoding"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"
	"strings"
)

// readError is an answer cut while it was read
type readError struct{ err error }

func (e *readError) Error() string { return e.err.Error() }

// decodeError is an answer that arrived well, and is not of the type of the program
type decodeError struct{ err error }

func (e *decodeError) Error() string { return e.err.Error() }

func decodeFailed(err error) error {
	if err == nil {
		return nil
	}
	return &decodeError{err}
}

// watched keeps the error of the connection: the decoder of JSON gives it as one of its own
type watched struct {
	reader io.Reader
	err    error
}

func (w *watched) Read(p []byte) (int, error) {
	n, err := w.reader.Read(p)
	if err != nil && !errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		w.err = err
	}
	return n, err
}

// decodeAnswer decodes the body of an answer into a pointer, the rows of a list one by one
func decodeAnswer(response *http.Response, where string, into any) error {
	body := &watched{reader: response.Body}
	reader := bufio.NewReaderSize(body, 32*1024)
	target := reflect.ValueOf(into).Elem()
	rows := target
	if isAny(target.Type()) {
		rows = reflect.ValueOf(&[]any{}).Elem()
	}
	if strings.HasPrefix(response.Header.Get("Content-Type"), "text/plain") || !byRows(rows.Type()) || !startsList(reader) {
		text, err := io.ReadAll(reader)
		if err != nil {
			return &readError{err}
		}
		raw, err := jsonOf(response, text, where)
		if err != nil {
			return err
		}
		return decodeFailed(json.Unmarshal(raw, into))
	}
	wrong, err := decodeRows(reader, rows)
	if body.err != nil {
		return &readError{body.err}
	}
	if err != nil {
		var syntax *json.SyntaxError
		if errors.As(err, &syntax) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return notJSON(where)
		}
		return decodeFailed(err)
	}
	if rows != target {
		target.Set(rows)
	}
	return decodeFailed(wrong)
}

// decodeRows adds each value of a list to a slice. As json.Unmarshal, a value that is not of its type doesn't stop it: it
// is the first error.
func decodeRows(reader io.Reader, rows reflect.Value) (wrong, err error) {
	decoder := json.NewDecoder(reader)
	if _, err := decoder.Token(); err != nil {
		return nil, err
	}
	rows.Set(reflect.MakeSlice(rows.Type(), 0, 0))
	for decoder.More() {
		n := rows.Len()
		rows.Grow(1)
		rows.SetLen(n + 1)
		if err := decoder.Decode(rows.Index(n).Addr().Interface()); err != nil {
			var other *json.UnmarshalTypeError
			if !errors.As(err, &other) {
				return nil, err
			}
			if wrong == nil {
				wrong = err
			}
		}
	}
	if _, err := decoder.Token(); err != nil {
		return nil, err
	}
	// nothing after the list; reading up to the end leaves the connection free for another request
	if _, err := decoder.Token(); err == nil {
		return nil, &json.SyntaxError{Offset: decoder.InputOffset()}
	} else if !errors.Is(err, io.EOF) {
		return nil, err
	}
	return wrong, nil
}

// startsList says whether the first character, after the spaces, opens a list
func startsList(reader *bufio.Reader) bool {
	for {
		next, err := reader.Peek(1)
		if err != nil {
			return false
		}
		switch next[0] {
		case ' ', '\t', '\r', '\n':
			_, _ = reader.Discard(1)
		default:
			return next[0] == '['
		}
	}
}

func isAny(t reflect.Type) bool { return t.Kind() == reflect.Interface && t.NumMethod() == 0 }

var (
	jsonUnmarshaler = reflect.TypeOf((*json.Unmarshaler)(nil)).Elem()
	textUnmarshaler = reflect.TypeOf((*encoding.TextUnmarshaler)(nil)).Elem()
)

// byRows says whether a type is a slice that json fills by itself
func byRows(t reflect.Type) bool {
	pointer := reflect.PointerTo(t)
	return t.Kind() == reflect.Slice && !pointer.Implements(jsonUnmarshaler) && !pointer.Implements(textUnmarshaler)
}
