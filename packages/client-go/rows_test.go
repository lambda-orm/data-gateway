package gateway

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"
)

// rowsWriter writes values of JSON in the format, as the gateway does
type rowsWriter struct {
	out    []byte
	shapes []string
	shared map[string]int
}

func (w *rowsWriter) varint(n uint64) { w.out = binary.AppendUvarint(w.out, n) }
func (w *rowsWriter) zigzag(n int64)  { w.varint(uint64(n<<1) ^ uint64(n>>63)) }

func (w *rowsWriter) value(value any) {
	switch v := value.(type) {
	case nil:
		w.out = append(w.out, tagNull)
	case bool:
		w.out = append(w.out, map[bool]byte{true: tagTrue, false: tagFalse}[v])
	case float64:
		switch {
		case v != math.Trunc(v):
			w.out = binary.LittleEndian.AppendUint64(append(w.out, tagDouble), math.Float64bits(v))
		case v >= 0 && v < 128:
			w.out = append(w.out, tagSmallInt|byte(v))
		default:
			w.out = append(w.out, tagInt)
			w.zigzag(int64(v))
		}
	case string:
		if at, err := time.Parse("2006-01-02T15:04:05.000Z", v); err == nil {
			w.out = append(w.out, tagInstant)
			w.zigzag(at.UnixMilli())
			return
		}
		if at, err := time.Parse("2006-01-02", v); err == nil {
			w.out = append(w.out, tagDay)
			w.zigzag(at.Unix() / 86400)
			return
		}
		if len(v) < 64 && strings.IndexFunc(v, func(r rune) bool { return r > 127 }) < 0 {
			w.out = append(w.out, tagShort|byte(len(v)))
		} else {
			w.out = append(w.out, tagText)
			w.varint(uint64(len(v)))
		}
		w.out = append(w.out, v...)
	case []any:
		w.out = append(w.out, tagList)
		w.varint(uint64(len(v)))
		for _, item := range v {
			w.value(item)
		}
	case map[string]any:
		// two equal objects are the same one
		text, _ := json.Marshal(v)
		if number, known := w.shared[string(text)]; known {
			w.out = append(w.out, tagSharedRef)
			w.varint(uint64(number))
			return
		}
		w.out = append(w.out, tagShared)
		w.varint(uint64(len(w.shared)))
		w.shared[string(text)] = len(w.shared)
		var names []string
		for name := range v {
			names = append(names, name)
		}
		sort.Strings(names)
		number := -1
		for i, known := range w.shapes {
			if known == strings.Join(names, "\x00") {
				number = i
			}
		}
		if number < 0 {
			number = len(w.shapes)
			w.shapes = append(w.shapes, strings.Join(names, "\x00"))
			w.out = append(w.out, tagShape)
			w.varint(uint64(number))
			w.varint(uint64(len(names)))
			for _, name := range names {
				w.varint(uint64(len(name)))
				w.out = append(w.out, name...)
			}
		}
		w.out = append(w.out, tagObject)
		w.varint(uint64(number))
		for _, name := range names {
			w.value(v[name])
		}
	}
}

// inRows is a JSON in the format: a value, or the rows of a list in batches of a size
func inRows(body string, batch int) []byte {
	var value any
	if err := json.Unmarshal([]byte(body), &value); err != nil {
		panic(err)
	}
	w := rowsWriter{out: []byte(rowsHeader), shared: map[string]int{}}
	rows, isList := value.([]any)
	if !isList || batch == 0 {
		w.value(value)
		return w.out
	}
	w.out = append(w.out, tagListOpen)
	for i, row := range rows {
		if i%batch == 0 {
			w.out = append(w.out, tagBatch)
			w.shapes, w.shared = nil, map[string]int{}
		}
		w.value(row)
	}
	return append(w.out, tagListEnd)
}

// binaryBody answers bytes in pieces of a size
func binaryBody(body []byte, piece int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept"), rowsType) {
			w.WriteHeader(http.StatusNotAcceptable)
			return
		}
		w.Header().Set("Content-Type", rowsType)
		for left := body; len(left) > 0; {
			n := min(piece, len(left))
			_, _ = w.Write(left[:n])
			w.(http.Flusher).Flush()
			left = left[n:]
		}
	}
}

// the same value and the same error as json.Unmarshal of the JSON
func sameRows[T any](t *testing.T, body string) {
	t.Helper()
	var expected T
	wrong := json.Unmarshal([]byte(body), &expected)
	for _, batch := range []int{0, 1, 2, 1000} {
		got, err := ExecuteInto[T](context.Background(), answering(t, binaryBody(inRows(body, batch), 1<<20)), "Q", nil, nil)
		if (wrong != nil) != (err != nil) {
			t.Fatalf("%T %q: error %v, not %v", got, body, err, wrong)
		}
		if !reflect.DeepEqual(got, expected) {
			t.Fatalf("%T %q in batches of %d:\n%#v, not\n%#v", got, body, batch, got, expected)
		}
	}
}

const someOrders = `[
 {"id":1,"total":1.5,"at":"2022-07-30T10:15:54.123Z","day":"1969-12-31","customer":{"id":7,"name":"ña \"x\""},"tags":["a","b"],"paid":true},
 {"id":300,"total":-2,"at":null,"day":null,"customer":{"id":7,"name":"ña \"x\""},"tags":[],"paid":false,"parent":{"id":1,"customer":{"id":7,"name":"ña \"x\""}}},
 {"id":5,"tags":null,"TOTAL":9007199254740991}
]`

type rowsBase struct {
	ID   int `json:"id"`
	Note string
}

type rowsCustomer struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type rowsOrder struct {
	rowsBase
	Total    float64 `json:"total"`
	At       *time.Time
	Day      string `json:"day,omitempty"`
	Customer *rowsCustomer
	Tags     []string
	Paid     bool
	Parent   *rowsOrder
	hidden   int    //nolint:unused
	Skipped  string `json:"-"`
}

type rowsOwn struct{ text string }

func (o *rowsOwn) UnmarshalJSON(text []byte) error { o.text = string(text); return nil }

type rowsID string

func TestTheRowsInBinaryAreTheOnesOfTheJSON(t *testing.T) {
	sameRows[any](t, someOrders)
	sameRows[[]any](t, someOrders)
	sameRows[[]map[string]any](t, someOrders)
	sameRows[[]Object](t, someOrders)
	sameRows[[]rowsOrder](t, someOrders)
	sameRows[[]*rowsOrder](t, someOrders)
	sameRows[[]struct {
		ID       uint16
		Customer map[rowsID]any
		Tags     *[]any
		At       time.Time
		Total    float32
	}](t, someOrders)
	// with encoding/json for what is left to it
	sameRows[[]struct {
		*rowsCustomer
		Tags [1]string
	}](t, someOrders)
	sameRows[[]struct {
		ID json.Number `json:"id"`
	}](t, someOrders)
	for _, body := range []string{`[]`, `null`, `[null,null]`, `7`, `"a"`, `{"id":1,"name":"x"}`, `[[1,2],[3]]`, `[1,2.5,-3]`, `["a","é"]`} {
		sameRows[any](t, body)
		sameRows[*rowsCustomer](t, body)
		sameRows[[]*int](t, body)
		sameRows[[]string](t, body)
		sameRows[[][]float64](t, body)
		sameRows[string](t, body)
	}
}

func TestAValueOfAnotherTypeIsAnErrorAndTheOthersAreRead(t *testing.T) {
	sameRows[[]struct {
		ID       string
		Total    int
		Customer []int
		Tags     map[string]int
		Paid     float64
		Day      bool
	}](t, someOrders)
	sameRows[[]struct{ ID int8 }](t, someOrders)
	sameRows[[]struct{ Total uint }](t, someOrders)
}

func TestATypeThatReadsItsJSON(t *testing.T) {
	rows, err := ExecuteInto[[]struct{ Customer rowsOwn }](context.Background(), answering(t, binaryBody(inRows(someOrders, 2), 1<<20)), "Q", nil, nil)
	if err != nil || !json.Valid([]byte(rows[1].Customer.text)) || !strings.Contains(rows[1].Customer.text, `"id":7`) {
		t.Fatalf("%v %v", rows, err)
	}
	raw, err := ExecuteInto[json.RawMessage](context.Background(), answering(t, binaryBody(inRows(someOrders, 2), 1<<20)), "Q", nil, nil)
	var got, expected any
	_ = json.Unmarshal(raw, &got)
	_ = json.Unmarshal([]byte(someOrders), &expected)
	if err != nil || !reflect.DeepEqual(got, expected) {
		t.Fatalf("%s %v", raw, err)
	}
}

func streamed(t *testing.T, body []byte, piece int) ([]any, []any, error) {
	t.Helper()
	stream, err := answering(t, binaryBody(body, piece)).Stream(context.Background(), "Q", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	var rows, raws []any
	for stream.Next() {
		var batch []any
		if err := stream.Decode(&batch); err != nil {
			t.Fatal(err)
		}
		rows = append(rows, batch...)
		for _, raw := range stream.Batch() {
			var row any
			if err := json.Unmarshal(raw, &row); err != nil {
				t.Fatal(err)
			}
			raws = append(raws, row)
		}
	}
	return rows, raws, stream.Err()
}

func TestAStreamInBinaryIsTheSameWhateverThePiecesItComesIn(t *testing.T) {
	var expected []any
	_ = json.Unmarshal([]byte(someOrders), &expected)
	body := inRows(someOrders, 2)
	for _, piece := range []int{1, 2, 3, 7, 50, len(body) - 1, len(body)} {
		rows, raws, err := streamed(t, body, piece)
		if err != nil || !reflect.DeepEqual(rows, expected) || !reflect.DeepEqual(raws, expected) {
			t.Fatalf("in pieces of %d: %v %v", piece, rows, err)
		}
	}
}

func TestAnErrorAfterSomeRowsInBinary(t *testing.T) {
	w := rowsWriter{out: inRows(someOrders, 2)}
	w.out[len(w.out)-1] = tagError
	w.value(`{"status":400,"error":"X","code":"22012","message":"division by zero, and a text of more than sixty four bytes"}`)
	_, err := ExecuteInto[[]rowsOrder](context.Background(), answering(t, binaryBody(w.out, 1<<20)), "Q", nil, nil)
	var failure *Error
	if !errors.As(err, &failure) || failure.Status != 400 || !strings.HasPrefix(failure.Message, "division by zero") {
		t.Fatalf("%v", err)
	}
	rows, _, err := streamed(t, w.out, 10)
	if len(rows) != 3 || !errors.As(err, &failure) || !strings.HasPrefix(failure.Message, "division by zero") {
		t.Fatalf("%d rows, %v", len(rows), err)
	}
}

func TestAnAnswerInBinaryThatIsCutIsAnError(t *testing.T) {
	body := inRows(someOrders, 2)
	for length := range body {
		var rows []rowsOrder
		err := decodeBinary(bytes.NewReader(body[:length]), &rows)
		var failure *Error
		if !errors.As(err, &failure) || failure.Code != CodeTransport {
			t.Fatalf("%d bytes: %v", length, err)
		}
	}
}

func TestBytesThatAreNotOfTheFormatAreAnError(t *testing.T) {
	for _, body := range []string{"LR\x02\x0a\x0b", "[]xx", "LR\x01\x0a\x0d\x03\x0b", "LR\x01\x0a\x0f\x00\x0b", "LR\x01\x0a\x20\x0b", "LR\x01\x0a\x05\x01\xff\x0b",
		// an object inside itself
		"LR\x01\x0a\x0c\x00\x01\x01a\x0e\x00\x0d\x00\x0f\x00\x0b"} {
		_, err := ExecuteInto[any](context.Background(), answering(t, binaryBody([]byte(body), 1<<20)), "Q", nil, nil)
		var failure *Error
		if !errors.As(err, &failure) || failure.Code != CodeTransport {
			t.Errorf("%q: %v", body, err)
		}
	}
}

func BenchmarkRows(b *testing.B) {
	var rows strings.Builder
	rows.WriteByte('[')
	for i := range 20000 {
		if i > 0 {
			rows.WriteByte(',')
		}
		fmt.Fprintf(&rows, `{"orderKey":%d,"partKey":%d,"quantity":%d,"price":%d.25,"flag":"N","shipDate":"1996-03-13T00:00:00.000Z","commitDate":"1996-02-12T00:00:00.000Z","mode":"TRUCK","remark":"egular courts above the %d"}`, i, i*7, i%50, i, i)
	}
	rows.WriteByte(']')
	type line struct {
		OrderKey, PartKey    int
		Quantity, Price      float64
		Flag, Mode, Remark   string
		ShipDate, CommitDate time.Time
	}
	for name, handler := range map[string]http.HandlerFunc{"json": jsonBody(rows.String()), "binary": binaryBody(inRows(rows.String(), 1000), 64*1024)} {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			server := httptest.NewServer(asJSON(handler))
			defer server.Close()
			client, _ := Connect(context.Background(), server.URL+"/x")
			for range b.N {
				found, err := ExecuteInto[[]line](context.Background(), client, "Q", nil, nil)
				if err != nil || len(found) != 20000 {
					b.Fatal(err)
				}
			}
		})
	}
}
