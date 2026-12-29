package gateway

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"math"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// The rows of an answer in the binary format of the gateway (application/vnd.lambdaorm.rows, docs/ROWS_FORMAT.md),
// straight into the type of the program: the same values, and the same rules, as the JSON of the answer.

const (
	rowsType    = "application/vnd.lambdaorm.rows"
	rowsOrJSON  = rowsType + ", application/json;q=0.9"
	rowsOrLines = rowsType + ", application/x-ndjson;q=0.9"
	rowsHeader  = "LR\x01"
	// the values inside others: a value inside itself is not of the format
	rowsDepth = 1000
)

const (
	tagNull      = 0
	tagFalse     = 1
	tagTrue      = 2
	tagInt       = 3
	tagDouble    = 4
	tagText      = 5
	tagASCII     = 6
	tagInstant   = 7
	tagDay       = 8
	tagList      = 9
	tagListOpen  = 10
	tagListEnd   = 11
	tagShape     = 12
	tagObject    = 13
	tagShared    = 14
	tagSharedRef = 15
	tagError     = 16
	tagBatch     = 17
	tagShort     = 0x40
	tagSmallInt  = 0x80
)

var (
	errCut    = errors.New("the answer was cut before its end")
	errFormat = errors.New("the answer is not rows in binary, or it is of another version")
)

// rowsError is the error of a read that failed after its first rows: its JSON
type rowsError struct{ text string }

func (e *rowsError) Error() string { return e.text }

func (e *rowsError) gateway() error {
	var body struct {
		Error       string       `json:"error"`
		Code        any          `json:"code"`
		Message     string       `json:"message"`
		Status      int          `json:"status"`
		Suggestions []Suggestion `json:"suggestions"`
		Fault
	}
	_ = json.Unmarshal([]byte(e.text), &body)
	if body.Status == 0 {
		body.Status = 500
	}
	return gatewayError(TransportHTTP, answer{status: body.Status, name: body.Error, dbCode: body.Code, message: body.Message, suggestions: body.Suggestions, fault: body.Fault})
}

// shape is the names of the properties of some objects, and the fields of the types that they were read into
type shape struct {
	names  []string
	fields map[reflect.Type][]*rowField
}

// rowsKnown is what the values of a batch refer to: the shapes, and where the objects that are in several places are
type rowsKnown struct {
	shapes []*shape
	shared []int
}

func (k *rowsKnown) clear() { k.shapes, k.shared = k.shapes[:0], k.shared[:0] }

// rowsCursor reads the pieces of the format
type rowsCursor struct {
	bytes []byte
	at    int
}

func (c *rowsCursor) peek() (byte, error) {
	if c.at >= len(c.bytes) {
		return 0, errCut
	}
	return c.bytes[c.at], nil
}

func (c *rowsCursor) take(length int) ([]byte, error) {
	if length > len(c.bytes)-c.at {
		return nil, errCut
	}
	c.at += length
	return c.bytes[c.at-length : c.at], nil
}

func (c *rowsCursor) varint() (uint64, error) {
	n, size := binary.Uvarint(c.bytes[c.at:])
	if size == 0 {
		return 0, errCut
	}
	if size < 0 {
		return 0, errFormat
	}
	c.at += size
	return n, nil
}

func (c *rowsCursor) zigzag() (int64, error) {
	n, err := c.varint()
	return int64(n>>1) ^ -int64(n&1), err
}

func (c *rowsCursor) size() (int, error) {
	n, err := c.varint()
	if err == nil && n > math.MaxInt32 {
		return 0, errFormat
	}
	return int(n), err
}

func (c *rowsCursor) shape(known *rowsKnown) error {
	number, err := c.size()
	if err != nil {
		return err
	}
	count, err := c.size()
	if err != nil {
		return err
	}
	names := make([]string, 0, min(count, 256))
	for range count {
		length, err := c.size()
		if err != nil {
			return err
		}
		name, err := c.take(length)
		if err != nil {
			return err
		}
		names = append(names, string(name))
	}
	switch {
	case number == len(known.shapes):
		known.shapes = append(known.shapes, &shape{names: names})
	case number > len(known.shapes):
		return errFormat
	}
	// one that is known comes from a value that is read again
	return nil
}

func (c *rowsCursor) shared(known *rowsKnown) error {
	number, err := c.size()
	switch {
	case err != nil:
		return err
	case number == len(known.shared):
		known.shared = append(known.shared, c.at)
	case number > len(known.shared):
		return errFormat
	}
	return nil
}

func (c *rowsCursor) shapeOf(known *rowsKnown) (*shape, error) {
	number, err := c.size()
	if err != nil {
		return nil, err
	}
	if number >= len(known.shapes) {
		return nil, errFormat
	}
	return known.shapes[number], nil
}

// skip goes over a value. open are the values left of each list and object that is open: when the bytes are not all
// there, it goes on later from where it was.
func (c *rowsCursor) skip(known *rowsKnown, open *[]int) error {
	for {
		next := *c
		tag, err := next.peek()
		if err != nil {
			return err
		}
		next.at++
		inside := 0
		switch {
		case tag >= tagSmallInt || tag <= tagTrue:
		case tag >= tagShort:
			_, err = next.take(int(tag - tagShort))
		case tag == tagInt || tag == tagInstant || tag == tagDay || tag == tagSharedRef:
			_, err = next.varint()
		case tag == tagDouble:
			_, err = next.take(8)
		case tag == tagText || tag == tagASCII:
			var length int
			if length, err = next.size(); err == nil {
				_, err = next.take(length)
			}
		case tag == tagList:
			inside, err = next.size()
		case tag == tagObject:
			var of *shape
			if of, err = next.shapeOf(known); err == nil {
				inside = len(of.names)
			}
		case tag == tagShape || tag == tagShared:
			if tag == tagShape {
				err = next.shape(known)
			} else {
				err = next.shared(known)
			}
			if err != nil {
				return err
			}
			*c = next
			continue
		default:
			err = errFormat
		}
		if err != nil {
			return err
		}
		*c = next
		if inside > 0 {
			*open = append(*open, inside)
			continue
		}
		// this value ended, and with it the ones that it was the last of
		for {
			last := len(*open) - 1
			if last < 0 {
				return nil
			}
			(*open)[last]--
			if (*open)[last] > 0 {
				break
			}
			*open = (*open)[:last]
		}
	}
}

// ---------------------------------------------------------------------------------------------- the rows that arrive

// rowsReader gives the rows of an answer as they arrive
type rowsReader struct {
	reader io.Reader
	// the bytes from the start of the batch: its rows can refer to what came before in it
	batch []byte
	// up to where its rows were given, up to where they are whole, and up to where they are read
	given, ends, at int
	known           rowsKnown
	open            []int
	ended           error
}

// list says whether the answer is a list that comes by parts. If not, its bytes are all in batch.
func (r *rowsReader) list() (bool, error) {
	for len(r.batch) <= len(rowsHeader) {
		if err := r.more(); err != nil {
			return false, err
		}
	}
	if string(r.batch[:len(rowsHeader)]) != rowsHeader {
		return false, errFormat
	}
	r.at = len(rowsHeader)
	if r.batch[r.at] == tagListOpen {
		r.at++
		r.given, r.ends = r.at, r.at
		return true, nil
	}
	for {
		if err := r.more(); err == errCut { //nolint:errorlint
			return false, nil
		} else if err != nil {
			return false, err
		}
	}
}

// more reads some more bytes: errCut when there are no more
func (r *rowsReader) more() error {
	if cap(r.batch)-len(r.batch) < 4096 {
		grown := make([]byte, len(r.batch), max(2*cap(r.batch), 64*1024))
		copy(grown, r.batch)
		r.batch = grown
	}
	n, err := r.reader.Read(r.batch[len(r.batch):cap(r.batch)])
	r.batch = r.batch[:len(r.batch)+n]
	switch {
	case n > 0:
		return nil
	case err == nil:
		return nil
	case err == io.EOF: //nolint:errorlint
		return errCut
	default:
		return &readError{err}
	}
}

// next gives the next rows, how many, that a decoder reads from where it is; io.EOF at the end
func (r *rowsReader) next() (rowsDecoder, int, error) {
	r.given = r.ends
	rows := 0
	for r.ended == nil {
		n, err := r.arrived(rows)
		rows = n
		if rows > 0 {
			if err != nil && err != errCut { //nolint:errorlint
				r.ended = err
			}
			break
		}
		if err == nil {
			continue
		}
		if err != errCut { //nolint:errorlint
			r.ended = err
		} else if err := r.more(); err != nil {
			r.ended = err
		}
	}
	if rows == 0 {
		return rowsDecoder{}, 0, r.ended
	}
	return rowsDecoder{rowsCursor: rowsCursor{bytes: r.batch[:r.ends], at: r.given}, known: &r.known}, rows, nil
}

// arrived goes over the rows of this batch that are whole. The end of the batch waits for its rows to be given.
func (r *rowsReader) arrived(rows int) (int, error) {
	for {
		cursor := rowsCursor{bytes: r.batch, at: r.at}
		if len(r.open) == 0 {
			tag, err := cursor.peek()
			if err != nil {
				return rows, err
			}
			if (tag == tagBatch || tag == tagListEnd || tag == tagError) && rows > 0 {
				return rows, nil
			}
			switch tag {
			case tagBatch:
				r.batch = r.batch[:copy(r.batch, r.batch[r.at+1:])]
				r.given, r.ends, r.at = 0, 0, 0
				r.known.clear()
				continue
			case tagListEnd:
				return rows, io.EOF
			case tagError:
				cursor.at++
				decoder := rowsDecoder{rowsCursor: cursor, known: &r.known}
				return rows, decoder.failure()
			}
		}
		err := cursor.skip(&r.known, &r.open)
		r.at = cursor.at
		if err != nil {
			return rows, err
		}
		r.ends = r.at
		rows++
	}
}

// decodeBinary decodes an answer into a pointer, its rows as they arrive
func decodeBinary(reader io.Reader, into any) error {
	target := reflect.ValueOf(into).Elem()
	source := &rowsReader{reader: reader}
	list, err := source.list()
	if err != nil {
		return binaryError(err)
	}
	rows := target
	if isAny(target.Type()) && (target.IsNil() || target.Elem().Kind() != reflect.Pointer) {
		rows = reflect.ValueOf(&[]any{}).Elem()
	}
	if !list {
		decoder := rowsDecoder{rowsCursor: rowsCursor{bytes: source.batch, at: source.at}, known: &source.known}
		if err := decoder.into(target); err != nil {
			return binaryError(err)
		}
		return decodeFailed(decoder.wrong)
	}
	if !byRows(rows.Type()) || rows.Type().Elem().Kind() == reflect.Uint8 {
		// a type that reads the JSON by itself
		text := []byte{'['}
		for {
			decoder, count, err := source.next()
			if err == io.EOF { //nolint:errorlint
				return decodeFailed(json.Unmarshal(append(text, ']'), into))
			}
			if err != nil {
				return binaryError(err)
			}
			for range count {
				if len(text) > 1 {
					text = append(text, ',')
				}
				if text, err = decoder.json(text); err != nil {
					return binaryError(err)
				}
			}
		}
	}
	var wrong error
	rows.Set(reflect.MakeSlice(rows.Type(), 0, 0))
	for {
		decoder, count, err := source.next()
		if err == io.EOF { //nolint:errorlint
			break
		}
		if err != nil {
			return binaryError(err)
		}
		if err := decoder.rows(rows, count); err != nil {
			return binaryError(err)
		}
		if wrong == nil {
			wrong = decoder.wrong
		}
	}
	if rows != target {
		target.Set(rows)
	}
	// up to its end, the connection is not free for another request
	_, _ = io.Copy(io.Discard, reader)
	return decodeFailed(wrong)
}

// binaryError is the error of an answer that could not be read
func binaryError(err error) error {
	var failed *rowsError
	if errors.As(err, &failed) {
		return failed.gateway()
	}
	if errors.Is(err, errCut) || errors.Is(err, errFormat) {
		return transportError(TransportHTTP, err.Error(), nil)
	}
	return err
}

// binaryRows is the answer of a read in streaming
type binaryRows struct {
	source rowsReader
	body   io.Closer
	cancel func()
	first  bool
	batch  rowsDecoder
	count  int
}

func (b *binaryRows) next(context.Context) ([]json.RawMessage, error) { return nil, b.advance() }

func (b *binaryRows) advance() error {
	if !b.first {
		b.first = true
		if list, err := b.source.list(); err != nil {
			return binaryError(err)
		} else if !list {
			return binaryError(errFormat)
		}
	}
	var err error
	if b.batch, b.count, err = b.source.next(); err != nil && err != io.EOF { //nolint:errorlint
		var cut *readError
		if errors.As(err, &cut) {
			return transportError(TransportHTTP, "the stream was cut before its end", cut.err)
		}
		if errors.Is(err, errCut) {
			return transportError(TransportHTTP, "the stream was cut before its end", nil)
		}
		return binaryError(err)
	}
	return err
}

// raw is the rows of the batch as JSON
func (b *binaryRows) raw() ([]json.RawMessage, error) {
	decoder := b.batch
	rows := make([]json.RawMessage, 0, b.count)
	for range b.count {
		row, err := decoder.json(nil)
		if err != nil {
			return nil, err
		}
		rows = append(rows, row)
	}
	return rows, nil
}

func (b *binaryRows) decode(into any) error {
	target := reflect.ValueOf(into)
	if target.Kind() != reflect.Pointer || target.IsNil() {
		return &json.InvalidUnmarshalError{Type: reflect.TypeOf(into)}
	}
	target = target.Elem()
	if !byRows(target.Type()) || target.Type().Elem().Kind() == reflect.Uint8 {
		rows, err := b.raw()
		if err != nil {
			return err
		}
		return unmarshalRows(rows, into)
	}
	// the rows go where the ones of the batch before were
	target.SetLen(0)
	if target.IsNil() {
		target.Set(reflect.MakeSlice(target.Type(), 0, b.count))
	}
	decoder := b.batch
	if err := decoder.rows(target, b.count); err != nil {
		return err
	}
	return decoder.wrong
}

func (b *binaryRows) stop() {
	b.cancel()
	_ = b.body.Close()
}

// --------------------------------------------------------------------------------------------------------- the values

type rowsDecoder struct {
	rowsCursor
	known *rowsKnown
	depth int
	// the first value that is not of its type: as in encoding/json, it doesn't stop the others
	wrong error
}

// rows adds rows to a slice
func (d *rowsDecoder) rows(rows reflect.Value, count int) error {
	read := readerOf(rows.Type().Elem())
	n := rows.Len()
	rows.Grow(count)
	rows.SetLen(n + count)
	for i := range count {
		row := rows.Index(n + i)
		// what the slice had there from before is not of this row
		row.SetZero()
		if err := read(d, row); err != nil {
			rows.SetLen(n)
			return err
		}
	}
	return nil
}

func (d *rowsDecoder) into(value reflect.Value) error { return readerOf(value.Type())(d, value) }

func (d *rowsDecoder) failure() error {
	start := *d
	if err := start.skipValue(); err != nil {
		return err
	}
	text, _, err := d.text()
	if err != nil {
		return err
	}
	return &rowsError{string(text)}
}

func (d *rowsDecoder) skipValue() error {
	var open []int
	return d.skip(d.known, &open)
}

// tag is the one of the next value, that stays there: the shapes and the numbers of the objects before it are taken
func (d *rowsDecoder) tag() (byte, error) {
	for {
		tag, err := d.peek()
		if err != nil || tag != tagShape && tag != tagShared {
			return tag, err
		}
		d.at++
		if tag == tagShape {
			err = d.shape(d.known)
		} else {
			err = d.shared(d.known)
		}
		if err != nil {
			return 0, err
		}
	}
}

// text is the next value when it is a text; of a date, the one that it has in JSON
func (d *rowsDecoder) text() ([]byte, bool, error) {
	tag, err := d.tag()
	if err != nil {
		return nil, false, err
	}
	length := int(tag) - tagShort
	switch {
	case tag >= tagShort && tag < tagSmallInt:
		d.at++
	case tag == tagText || tag == tagASCII:
		d.at++
		if length, err = d.size(); err != nil {
			return nil, false, err
		}
	case tag == tagInstant || tag == tagDay:
		d.at++
		n, err := d.zigzag()
		return dateText(tag, n), true, err
	default:
		return nil, false, nil
	}
	text, err := d.take(length)
	if err == nil && tag == tagText && !utf8.Valid(text) {
		err = errFormat
	}
	return text, true, err
}

// number is the next value when it is a number: an integer, or one with decimals
func (d *rowsDecoder) number() (integer int64, decimal float64, whole, ok bool, err error) {
	tag, err := d.tag()
	if err != nil {
		return 0, 0, false, false, err
	}
	switch {
	case tag >= tagSmallInt:
		d.at++
		return int64(tag - tagSmallInt), 0, true, true, nil
	case tag == tagInt:
		d.at++
		integer, err = d.zigzag()
		return integer, 0, true, true, err
	case tag == tagDouble:
		d.at++
		bytes, err := d.take(8)
		if err != nil {
			return 0, 0, false, false, err
		}
		return 0, math.Float64frombits(binary.LittleEndian.Uint64(bytes)), false, true, nil
	}
	return 0, 0, false, false, nil
}

func dateText(tag byte, n int64) []byte {
	if tag == tagInstant {
		return time.UnixMilli(n).UTC().AppendFormat(nil, "2006-01-02T15:04:05.000Z")
	}
	return time.Unix(n*86400, 0).UTC().AppendFormat(nil, "2006-01-02")
}

// null takes the next value when it is one
func (d *rowsDecoder) null() (bool, error) {
	tag, err := d.tag()
	if err != nil || tag != tagNull {
		return false, err
	}
	d.at++
	return true, nil
}

// other goes over a value that is not of its type
func (d *rowsDecoder) other(t reflect.Type) error {
	tag, err := d.tag()
	if err != nil {
		return err
	}
	if d.wrong == nil {
		what := "string"
		switch {
		case tag == tagTrue || tag == tagFalse:
			what = "bool"
		case tag >= tagSmallInt || tag == tagInt || tag == tagDouble:
			what = "number"
		case tag == tagList:
			what = "array"
		case tag == tagObject || tag == tagSharedRef:
			what = "object"
		}
		d.wrong = &json.UnmarshalTypeError{Value: what, Type: t, Offset: int64(d.at)}
	}
	return d.skipValue()
}

// object reads the properties of the next value when it is an object
func (d *rowsDecoder) object(read func(*shape) error) (bool, error) {
	tag, err := d.tag()
	if err != nil || tag != tagObject && tag != tagSharedRef {
		return false, err
	}
	d.at++
	d.depth++
	defer func() { d.depth-- }()
	if d.depth > rowsDepth {
		return true, errFormat
	}
	if tag == tagObject {
		of, err := d.shapeOf(d.known)
		if err != nil {
			return true, err
		}
		return true, read(of)
	}
	number, err := d.size()
	if err != nil {
		return true, err
	}
	if number >= len(d.known.shared) {
		return true, errFormat
	}
	back := d.at
	d.at = d.known.shared[number]
	defer func() { d.at = back }()
	if ok, err := d.object(read); err != nil || ok {
		return true, err
	}
	return true, errFormat
}

// list reads the values of the next one when it is a list
func (d *rowsDecoder) list(read func(count int) error) (bool, error) {
	tag, err := d.tag()
	if err != nil || tag != tagList {
		return false, err
	}
	d.at++
	d.depth++
	defer func() { d.depth-- }()
	count, err := d.size()
	if err != nil {
		return true, err
	}
	if d.depth > rowsDepth {
		return true, errFormat
	}
	if count > len(d.bytes)-d.at {
		return true, errCut // each value is one byte at least
	}
	return true, read(count)
}

// any reads a value as encoding/json into an any
func (d *rowsDecoder) any() (any, error) {
	tag, err := d.tag()
	if err != nil {
		return nil, err
	}
	switch tag {
	case tagNull:
		d.at++
		return nil, nil
	case tagTrue, tagFalse:
		d.at++
		return tag == tagTrue, nil
	case tagList:
		var items []any
		_, err := d.list(func(count int) error {
			items = make([]any, count)
			for i := range items {
				if items[i], err = d.any(); err != nil {
					return err
				}
			}
			return nil
		})
		return items, err
	case tagObject, tagSharedRef:
		var values map[string]any
		_, err := d.object(func(of *shape) error {
			values = make(map[string]any, len(of.names))
			for _, name := range of.names {
				if values[name], err = d.any(); err != nil {
					return err
				}
			}
			return nil
		})
		return values, err
	}
	if integer, decimal, whole, ok, err := d.number(); ok || err != nil {
		if whole {
			decimal = float64(integer)
		}
		return decimal, err
	}
	if text, ok, err := d.text(); ok || err != nil {
		return string(text), err
	}
	return nil, errFormat
}

// json adds a value as JSON
func (d *rowsDecoder) json(out []byte) ([]byte, error) {
	tag, err := d.tag()
	if err != nil {
		return nil, err
	}
	switch tag {
	case tagNull:
		d.at++
		return append(out, "null"...), nil
	case tagTrue, tagFalse:
		d.at++
		return strconv.AppendBool(out, tag == tagTrue), nil
	case tagList:
		out = append(out, '[')
		_, err := d.list(func(count int) error {
			for i := range count {
				if i > 0 {
					out = append(out, ',')
				}
				if out, err = d.json(out); err != nil {
					return err
				}
			}
			return nil
		})
		return append(out, ']'), err
	case tagObject, tagSharedRef:
		out = append(out, '{')
		_, err := d.object(func(of *shape) error {
			for i, name := range of.names {
				if i > 0 {
					out = append(out, ',')
				}
				out = append(appendText(out, name), ':')
				if out, err = d.json(out); err != nil {
					return err
				}
			}
			return nil
		})
		return append(out, '}'), err
	}
	if integer, decimal, whole, ok, err := d.number(); ok || err != nil {
		if whole {
			return strconv.AppendInt(out, integer, 10), err
		}
		return strconv.AppendFloat(out, decimal, 'g', -1, 64), err
	}
	text, ok, err := d.text()
	if err == nil && !ok {
		err = errFormat
	}
	return appendText(out, string(text)), err
}

func appendText(out []byte, text string) []byte {
	for i := range len(text) {
		if c := text[i]; c < ' ' || c == '"' || c == '\\' || c >= utf8.RuneSelf {
			quoted, _ := json.Marshal(text)
			return append(out, quoted...)
		}
	}
	return append(append(append(out, '"'), text...), '"')
}

// --------------------------------------------------------------------------------------------------------- the types

// rowReader reads the next value into one of its type
type rowReader func(d *rowsDecoder, value reflect.Value) error

var rowReaders sync.Map // reflect.Type: rowReader

func readerOf(t reflect.Type) rowReader {
	if found, ok := rowReaders.Load(t); ok {
		return found.(rowReader)
	}
	// a type can have itself inside: meanwhile, one that waits for it
	var (
		ready sync.WaitGroup
		read  rowReader
	)
	ready.Add(1)
	found, known := rowReaders.LoadOrStore(t, rowReader(func(d *rowsDecoder, value reflect.Value) error {
		ready.Wait()
		return read(d, value)
	}))
	if known {
		return found.(rowReader)
	}
	read = newReader(t)
	ready.Done()
	rowReaders.Store(t, read)
	return read
}

var timeType = reflect.TypeOf(time.Time{})

func newReader(t reflect.Type) rowReader {
	if t == timeType {
		return readTime
	}
	if t.Kind() != reflect.Pointer {
		if pointer := reflect.PointerTo(t); pointer.Implements(jsonUnmarshaler) || pointer.Implements(textUnmarshaler) {
			return readJSON
		}
	}
	switch t.Kind() {
	case reflect.Pointer:
		return pointerReader(t)
	case reflect.String:
		if t == reflect.TypeOf(json.Number("")) {
			return readJSON
		}
		return readString
	case reflect.Bool:
		return readBool
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return readInt
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return readUint
	case reflect.Float32, reflect.Float64:
		return readFloat
	case reflect.Interface:
		if isAny(t) {
			return readAny
		}
	case reflect.Map:
		if t.Key().Kind() == reflect.String && !reflect.PointerTo(t.Key()).Implements(textUnmarshaler) {
			return mapReader(t)
		}
	case reflect.Slice:
		if t.Elem().Kind() != reflect.Uint8 {
			return sliceReader(t)
		}
	case reflect.Struct:
		if fields, ok := fieldsOf(t); ok {
			return structReader(t, fields)
		}
	}
	return readJSON
}

// readJSON is for the types that read their JSON, and the ones that are not here
func readJSON(d *rowsDecoder, value reflect.Value) error {
	text, err := d.json(nil)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(text, value.Addr().Interface()); err != nil && d.wrong == nil {
		d.wrong = err
	}
	return nil
}

func readTime(d *rowsDecoder, value reflect.Value) error {
	tag, err := d.tag()
	if err != nil {
		return err
	}
	if tag != tagInstant {
		return readJSON(d, value)
	}
	d.at++
	millis, err := d.zigzag()
	*value.Addr().Interface().(*time.Time) = time.UnixMilli(millis).UTC()
	return err
}

func pointerReader(t reflect.Type) rowReader {
	read := readerOf(t.Elem())
	return func(d *rowsDecoder, value reflect.Value) error {
		if null, err := d.null(); null || err != nil {
			value.SetZero()
			return err
		}
		if value.IsNil() {
			value.Set(reflect.New(t.Elem()))
		}
		return read(d, value.Elem())
	}
}

func readString(d *rowsDecoder, value reflect.Value) error {
	text, ok, err := d.text()
	if err != nil {
		return err
	}
	if ok {
		value.SetString(string(text))
		return nil
	}
	return d.nullOrOther(value.Type())
}

// nullOrOther is what is not of the type: a null leaves what there was
func (d *rowsDecoder) nullOrOther(t reflect.Type) error {
	if null, err := d.null(); null || err != nil {
		return err
	}
	return d.other(t)
}

func readBool(d *rowsDecoder, value reflect.Value) error {
	tag, err := d.tag()
	if err != nil {
		return err
	}
	if tag == tagTrue || tag == tagFalse {
		d.at++
		value.SetBool(tag == tagTrue)
		return nil
	}
	return d.nullOrOther(value.Type())
}

func readInt(d *rowsDecoder, value reflect.Value) error {
	back := d.at
	integer, _, whole, ok, err := d.number()
	if err != nil {
		return err
	}
	if ok && whole && !value.OverflowInt(integer) {
		value.SetInt(integer)
		return nil
	}
	d.at = back
	return d.nullOrOther(value.Type())
}

func readUint(d *rowsDecoder, value reflect.Value) error {
	back := d.at
	integer, _, whole, ok, err := d.number()
	if err != nil {
		return err
	}
	if ok && whole && integer >= 0 && !value.OverflowUint(uint64(integer)) {
		value.SetUint(uint64(integer))
		return nil
	}
	d.at = back
	return d.nullOrOther(value.Type())
}

func readFloat(d *rowsDecoder, value reflect.Value) error {
	back := d.at
	integer, decimal, whole, ok, err := d.number()
	if err != nil {
		return err
	}
	if whole {
		decimal = float64(integer)
	}
	if ok && !value.OverflowFloat(decimal) {
		value.SetFloat(decimal)
		return nil
	}
	d.at = back
	return d.nullOrOther(value.Type())
}

func readAny(d *rowsDecoder, value reflect.Value) error {
	if !value.IsNil() && value.Elem().Kind() == reflect.Pointer {
		return readJSON(d, value)
	}
	found, err := d.any()
	if err != nil {
		return err
	}
	if found == nil {
		value.SetZero()
	} else {
		value.Set(reflect.ValueOf(found))
	}
	return nil
}

func mapReader(t reflect.Type) rowReader {
	read := readerOf(t.Elem())
	ofAny := t == reflect.TypeOf(map[string]any{})
	return func(d *rowsDecoder, value reflect.Value) error {
		if null, err := d.null(); null || err != nil {
			value.SetZero()
			return err
		}
		if ofAny && value.IsNil() {
			if tag, _ := d.peek(); tag == tagObject || tag == tagSharedRef {
				found, err := d.any()
				if err == nil {
					value.Set(reflect.ValueOf(found))
				}
				return err
			}
		}
		ok, err := d.object(func(of *shape) error {
			if value.IsNil() {
				value.Set(reflect.MakeMapWithSize(t, len(of.names)))
			}
			for _, name := range of.names {
				item := reflect.New(t.Elem()).Elem()
				if err := read(d, item); err != nil {
					return err
				}
				value.SetMapIndex(reflect.ValueOf(name).Convert(t.Key()), item)
			}
			return nil
		})
		if ok || err != nil {
			return err
		}
		return d.other(t)
	}
}

func sliceReader(t reflect.Type) rowReader {
	read := readerOf(t.Elem())
	return func(d *rowsDecoder, value reflect.Value) error {
		if null, err := d.null(); null || err != nil {
			value.SetZero()
			return err
		}
		ok, err := d.list(func(count int) error {
			value.Set(reflect.MakeSlice(t, count, count))
			for i := range count {
				if err := read(d, value.Index(i)); err != nil {
					return err
				}
			}
			return nil
		})
		if ok || err != nil {
			return err
		}
		return d.other(t)
	}
}

// rowField is a field of a struct
type rowField struct {
	name   string
	index  []int
	tagged bool
	read   rowReader
}

// fieldsOf is the fields of a struct with the rules of encoding/json: the names of the tags, and the fields of the structs
// inside without a name, where the one that is less deep wins. false for what is left to it.
func fieldsOf(t reflect.Type) ([]*rowField, bool) {
	type level struct {
		t     reflect.Type
		index []int
	}
	var fields []*rowField
	seen := map[reflect.Type]bool{}
	taken := map[string]bool{}
	for next := []level{{t, nil}}; len(next) > 0; {
		here := next
		next = nil
		found := map[string][]*rowField{}
		var names []string
		for _, in := range here {
			if seen[in.t] {
				return nil, false
			}
			seen[in.t] = true
			for i := range in.t.NumField() {
				field := in.t.Field(i)
				tag := field.Tag.Get("json")
				if tag == "-" {
					continue
				}
				name, options, _ := strings.Cut(tag, ",")
				if strings.Contains(options, "string") || strings.ContainsAny(name, "\"\\'` ") {
					return nil, false
				}
				index := append(append([]int(nil), in.index...), i)
				if field.Anonymous {
					if field.Type.Kind() == reflect.Pointer {
						return nil, false
					}
					if name == "" && field.Type.Kind() == reflect.Struct {
						next = append(next, level{field.Type, index})
						continue
					}
				}
				if !field.IsExported() {
					continue
				}
				tagged := name != ""
				if !tagged {
					name = field.Name
				}
				if found[name] == nil {
					names = append(names, name)
				}
				found[name] = append(found[name], &rowField{name: name, index: index, tagged: tagged, read: readerOf(field.Type)})
			}
		}
		for _, name := range names {
			if taken[name] {
				continue
			}
			taken[name] = true
			same := found[name]
			if len(same) > 1 {
				var tagged []*rowField
				for _, field := range same {
					if field.tagged {
						tagged = append(tagged, field)
					}
				}
				same = tagged
			}
			if len(same) == 1 {
				fields = append(fields, same[0])
			}
		}
	}
	return fields, true
}

func structReader(t reflect.Type, fields []*rowField) rowReader {
	byName := make(map[string]*rowField, len(fields))
	for _, field := range fields {
		byName[field.name] = field
	}
	find := func(name string) *rowField {
		if field := byName[name]; field != nil {
			return field
		}
		for _, field := range fields {
			if strings.EqualFold(field.name, name) {
				return field
			}
		}
		return nil
	}
	return func(d *rowsDecoder, value reflect.Value) error {
		ok, err := d.object(func(of *shape) error {
			into, known := of.fields[t]
			if !known {
				into = make([]*rowField, len(of.names))
				for i, name := range of.names {
					into[i] = find(name)
				}
				if of.fields == nil {
					of.fields = map[reflect.Type][]*rowField{}
				}
				of.fields[t] = into
			}
			for _, field := range into {
				var err error
				switch {
				case field == nil:
					err = d.skipValue()
				case len(field.index) == 1:
					err = field.read(d, value.Field(field.index[0]))
				default:
					err = field.read(d, value.FieldByIndex(field.index))
				}
				if err != nil {
					return err
				}
			}
			return nil
		})
		if ok || err != nil {
			return err
		}
		return d.nullOrOther(t)
	}
}
