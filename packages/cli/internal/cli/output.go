package cli

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"sort"
	"strings"
	"text/tabwriter"

	"gopkg.in/yaml.v3"
)

// The formats of the output (-o): json (default), yaml, table, ndjson (a list: one element per line) and raw (the
// values without JSON, for the shell: a list one element per line, the values of an object or a list in it separated
// by tabs, as `while read` takes them; an object alone, one value per line).
var formats = []string{"json", "yaml", "table", "ndjson", "raw"}

// printer writes the results of the commands in the chosen format
type printer struct {
	out     io.Writer
	format  string
	compact bool
}

// print writes a result: raw is its JSON, with the keys of its objects in the order the gateway gave them
func (p *printer) print(raw json.RawMessage) error {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 {
		raw = json.RawMessage("null")
	}
	switch p.format {
	case "", "json":
		return p.json(raw)
	case "yaml":
		return p.yaml(raw)
	case "table":
		return p.table(raw)
	case "ndjson":
		return p.ndjson(raw)
	case "raw":
		value, err := parseOrdered(raw)
		if err != nil {
			return err
		}
		return p.raw(value)
	}
	return usageErrorf("unknown output %q (%s)", p.format, strings.Join(formats, ", "))
}

// printValue writes a value of Go (a struct by its json tags)
func (p *printer) printValue(v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return p.print(raw)
}

func (p *printer) json(raw json.RawMessage) error {
	var buffer bytes.Buffer
	var err error
	if p.compact {
		err = json.Compact(&buffer, raw)
	} else {
		err = json.Indent(&buffer, raw, "", "  ")
	}
	if err != nil {
		return err
	}
	buffer.WriteByte('\n')
	_, err = p.out.Write(buffer.Bytes())
	return err
}

func (p *printer) ndjson(raw json.RawMessage) error {
	var list []json.RawMessage
	if json.Unmarshal(raw, &list) != nil {
		list = []json.RawMessage{raw}
	}
	for _, item := range list {
		var buffer bytes.Buffer
		if err := json.Compact(&buffer, item); err != nil {
			return err
		}
		buffer.WriteByte('\n')
		if _, err := p.out.Write(buffer.Bytes()); err != nil {
			return err
		}
	}
	return nil
}

// yaml: JSON is YAML, so its node keeps the order of the keys; in blocks, not in the flow style of JSON
func (p *printer) yaml(raw json.RawMessage) error {
	var node yaml.Node
	if err := yaml.Unmarshal(raw, &node); err != nil {
		return err
	}
	block(&node)
	encoder := yaml.NewEncoder(p.out)
	encoder.SetIndent(2)
	if err := encoder.Encode(&node); err != nil {
		return err
	}
	return encoder.Close()
}

func block(node *yaml.Node) {
	node.Style = 0
	for _, child := range node.Content {
		block(child)
	}
}

func (p *printer) raw(value any) error {
	var lines []string
	switch v := value.(type) {
	case []any:
		for _, item := range v {
			lines = append(lines, strings.Join(values(item), "\t"))
		}
	case *object:
		lines = values(v)
	default:
		lines = []string{cell(value)}
	}
	for _, line := range lines {
		if _, err := fmt.Fprintln(p.out, line); err != nil {
			return err
		}
	}
	return nil
}

// values are the cells of the values of an object or a list, or of a value alone
func values(value any) []string {
	switch v := value.(type) {
	case *object:
		out := make([]string, len(v.keys))
		for i, k := range v.keys {
			out[i] = cell(v.values[k])
		}
		return out
	case []any:
		out := make([]string, len(v))
		for i, item := range v {
			out[i] = cell(item)
		}
		return out
	}
	return []string{cell(value)}
}

// table: a list of objects in columns (the keys of all of them, in the order they appear), an object in two columns
// (key, value), anything else as it is; a value that is an object or a list, as JSON
func (p *printer) table(raw json.RawMessage) error {
	value, err := parseOrdered(raw)
	if err != nil {
		return err
	}
	w := tabwriter.NewWriter(p.out, 0, 0, 2, ' ', 0)
	switch v := value.(type) {
	case []any:
		var columns []string
		seen := map[string]bool{}
		scalars := false
		for _, item := range v {
			o, ok := item.(*object)
			if !ok {
				scalars = true
				continue
			}
			for _, k := range o.keys {
				if !seen[k] {
					seen[k] = true
					columns = append(columns, k)
				}
			}
		}
		if scalars || len(columns) == 0 {
			for _, item := range v {
				fmt.Fprintln(w, cell(item))
			}
			break
		}
		header := make([]string, len(columns))
		for i, c := range columns {
			header[i] = strings.ToUpper(c)
		}
		fmt.Fprintln(w, strings.Join(header, "\t"))
		for _, item := range v {
			o := item.(*object)
			row := make([]string, len(columns))
			for i, c := range columns {
				if value, ok := o.values[c]; ok {
					row[i] = cell(value)
				}
			}
			fmt.Fprintln(w, strings.Join(row, "\t"))
		}
	case *object:
		for _, k := range v.keys {
			fmt.Fprintf(w, "%s\t%s\n", k, cell(v.values[k]))
		}
	default:
		fmt.Fprintln(w, cell(value))
	}
	return w.Flush()
}

// cell is a value in one line: a text as it is, null empty, an object or a list as JSON
func cell(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		return strings.NewReplacer("\n", `\n`, "\t", `\t`).Replace(v)
	case json.Number:
		return v.String()
	case bool:
		if v {
			return "true"
		}
		return "false"
	}
	text, _ := json.Marshal(value)
	return string(text)
}

// object is an object of JSON with its keys in order
type object struct {
	keys   []string
	values map[string]any
}

func (o *object) MarshalJSON() ([]byte, error) {
	var buffer bytes.Buffer
	buffer.WriteByte('{')
	for i, k := range o.keys {
		if i > 0 {
			buffer.WriteByte(',')
		}
		key, _ := json.Marshal(k)
		value, err := json.Marshal(o.values[k])
		if err != nil {
			return nil, err
		}
		buffer.Write(key)
		buffer.WriteByte(':')
		buffer.Write(value)
	}
	buffer.WriteByte('}')
	return buffer.Bytes(), nil
}

// parseOrdered is a JSON as values of Go whose objects keep the order of their keys (*object)
func parseOrdered(raw []byte) (any, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	return parseValue(decoder)
}

func parseValue(decoder *json.Decoder) (any, error) {
	token, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	switch t := token.(type) {
	case json.Delim:
		switch t {
		case '{':
			o := &object{values: map[string]any{}}
			for decoder.More() {
				key, err := decoder.Token()
				if err != nil {
					return nil, err
				}
				k, _ := key.(string)
				value, err := parseValue(decoder)
				if err != nil {
					return nil, err
				}
				if _, seen := o.values[k]; !seen {
					o.keys = append(o.keys, k)
				}
				o.values[k] = value
			}
			_, err := decoder.Token()
			return o, err
		case '[':
			list := []any{}
			for decoder.More() {
				value, err := parseValue(decoder)
				if err != nil {
					return nil, err
				}
				list = append(list, value)
			}
			_, err := decoder.Token()
			return list, err
		}
	}
	return token, nil
}

// sortedKeys are the keys of a map in order
func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
