package cli

import (
	"encoding/json"
	"io"
	"os"
	"strings"
)

// input reads what a command takes: a text (a query, a script), its data and its variables, from the arguments,
// from a file (@path) or from stdin (-); stdin only once
type input struct {
	stdin    io.Reader
	consumed bool
}

// text is an argument as it is, the content of a file (@path) or stdin (-)
func (in *input) text(arg string) (string, error) {
	switch {
	case arg == "-":
		return in.readStdin()
	case strings.HasPrefix(arg, "@"):
		content, err := os.ReadFile(arg[1:])
		if err != nil {
			return "", usageErrorf("%v", err)
		}
		return string(content), nil
	}
	return arg, nil
}

func (in *input) readStdin() (string, error) {
	if in.consumed {
		return "", usageErrorf("stdin (-) can be read only once")
	}
	in.consumed = true
	content, err := io.ReadAll(in.stdin)
	if err != nil {
		return "", err
	}
	return string(content), nil
}

// data is the JSON of --data (a text, @file or -) with the variables of --var over it: an object when there is
// neither; nil keeps "no data"
func (in *input) data(data string, vars []string) (any, error) {
	var value any
	if data != "" {
		text, err := in.text(data)
		if err != nil {
			return nil, err
		}
		decoder := json.NewDecoder(strings.NewReader(text))
		decoder.UseNumber()
		if err := decoder.Decode(&value); err != nil {
			return nil, usageErrorf("--data is not JSON: %v", err)
		}
	}
	if len(vars) == 0 {
		if value == nil {
			return map[string]any{}, nil
		}
		return value, nil
	}
	object, ok := value.(map[string]any)
	if value == nil {
		object, ok = map[string]any{}, true
	}
	if !ok {
		return nil, usageErrorf("--var needs --data to be an object")
	}
	values, err := variables(vars, "--var")
	if err != nil {
		return nil, err
	}
	for k, v := range values {
		object[k] = v
	}
	return object, nil
}

// variables are name=value pairs: the value as JSON when it is one (1, true, null, [1,2], {"a":1}, "1"), else a text
func variables(pairs []string, flag string) (map[string]any, error) {
	out := map[string]any{}
	for _, pair := range pairs {
		name, value, ok := strings.Cut(pair, "=")
		name = strings.TrimSpace(name)
		if !ok || name == "" {
			return nil, usageErrorf("%s %q: name=value", flag, pair)
		}
		out[name] = scalar(value)
	}
	return out, nil
}

func scalar(value string) any {
	decoder := json.NewDecoder(strings.NewReader(value))
	decoder.UseNumber()
	var parsed any
	if decoder.Decode(&parsed) == nil {
		// nothing after the value: "1 2" or "true story" are texts
		if _, err := decoder.Token(); err == io.EOF {
			return parsed
		}
	}
	return value
}

// headers are "Name: value" pairs
func headers(pairs []string) (map[string]string, error) {
	out := map[string]string{}
	for _, pair := range pairs {
		name, value, ok := strings.Cut(pair, ":")
		if !ok || strings.TrimSpace(name) == "" {
			return nil, usageErrorf("--header %q: \"Name: value\"", pair)
		}
		out[strings.TrimSpace(name)] = strings.TrimSpace(value)
	}
	return out, nil
}
