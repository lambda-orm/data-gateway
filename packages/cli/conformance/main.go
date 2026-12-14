// The conformance suite (packages/conformance) with dgw: every case on the five transports, each operation as the
// command of dgw that does it (run in this process, with the connection in its environment), and a subscription on ws.
// `go run ./conformance` with the environment of the suite up (packages/conformance/README.md).
//
//	go run ./conformance [-transport http,ws,mcp+http,mcp+sse,mcp+ws] [-case <text in the name>]
package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/lambda-orm/data-gateway/packages/cli/internal/cli"
	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

const schema = "northwind"

var transports = []string{"http", "ws", "mcp+http", "mcp+sse", "mcp+ws"}

func connections() map[string]string {
	host := os.Getenv("CONFORMANCE_HOST")
	if host == "" {
		host = "127.0.0.1"
	}
	return map[string]string{
		"http":     fmt.Sprintf("http://%s:19080/%s", host, schema),
		"ws":       fmt.Sprintf("ws://%s:19083/%s", host, schema),
		"mcp+http": fmt.Sprintf("mcp+http://%s:19081/%s", host, schema),
		"mcp+sse":  fmt.Sprintf("mcp+sse://%s:19081/%s", host, schema),
		"mcp+ws":   fmt.Sprintf("mcp+ws://%s:19082/%s", host, schema),
	}
}

var keys = map[string]string{"reader": "conformance-reader-key", "backend": "conformance-backend-key"}

// the JWT of the suite (runner/index.mjs): HS256 with this secret; public, only for tests
const (
	jwtSecret   = "conformance-jwt-secret-of-32-bytes!!"
	jwtIssuer   = "https://conformance.lambdaorm"
	jwtAudience = "data-gateway"
)

func b64(v any) string {
	text, _ := json.Marshal(v)
	return base64.RawURLEncoding.EncodeToString(text)
}

func jwt(sub string, roles []string, expiresIn int64, claims map[string]any) string {
	now := time.Now().Unix()
	payload := map[string]any{"iss": jwtIssuer, "aud": jwtAudience, "sub": sub, "roles": roles, "tenant": "conformance", "iat": now, "exp": now + expiresIn}
	for k, v := range claims {
		payload[k] = v
	}
	unsigned := b64(map[string]string{"alg": "HS256", "typ": "JWT"}) + "." + b64(payload)
	mac := hmac.New(sha256.New, []byte(jwtSecret))
	mac.Write([]byte(unsigned))
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// credentialOf is how a credential of a case reaches dgw: the variable of its API key, or of its token
func credentialOf(name string) (string, string) {
	switch name {
	case "jwtReader":
		return "DATA_GATEWAY_TOKEN", jwt("jwt-reader", []string{"northwind.shop.reader"}, 600, map[string]any{})
	case "jwtBackend":
		return "DATA_GATEWAY_TOKEN", jwt("jwt-backend", []string{"northwind.shop.backend"}, 600, map[string]any{})
	case "jwtExpired":
		return "DATA_GATEWAY_TOKEN", jwt("jwt-reader", []string{"northwind.shop.reader"}, -120, map[string]any{})
	case "jwtSales":
		return "DATA_GATEWAY_TOKEN", jwt("jwt-sales", []string{"northwind.sales.reader"}, 600, map[string]any{"country": "Germany"})
	case "jwtSeller":
		return "DATA_GATEWAY_TOKEN", jwt("jwt-seller", []string{"northwind.shop.seller"}, 600, map[string]any{"country": "Germany"})
	case "jwtCustomer":
		return "DATA_GATEWAY_TOKEN", jwt("jwt-customer", []string{"northwind.shop.customer"}, 600, map[string]any{"country": "Germany"})
	}
	return "DATA_GATEWAY_API_KEY", keys[name]
}

// basics are the users of the cases with a basic credential, and their password
var basics = map[string][2]string{
	"basicReader": {"basic-reader", "conformance-basic-password"},
	"basicWrong":  {"basic-reader", "not-its-password"},
}

// ----------------------------------------------------------------------------------------------------------- the cases

type step struct {
	Operation string         `json:"operation"`
	Args      map[string]any `json:"args"`
	Expect    map[string]any `json:"expect"`
	MCP       map[string]any `json:"mcp"`
}

type testCase struct {
	step
	Name       string   `json:"name"`
	Credential string   `json:"credential"`
	Root       bool     `json:"root"`
	Transports []string `json:"transports"`
	Steps      []step   `json:"steps"`
	// Requires are the features of the gateway it needs: CONFORMANCE_SKIP leaves them out
	Requires []string `json:"requires"`
}

// skipped are the features of CONFORMANCE_SKIP, and the interactive transactions: a command of dgw is one process,
// it can't hold one
func skipped(c testCase) bool {
	off := append(strings.Split(os.Getenv("CONFORMANCE_SKIP"), ","), "transactions")
	for _, r := range c.Requires {
		for _, s := range off {
			if strings.TrimSpace(s) == r {
				return true
			}
		}
	}
	return false
}

func casesDir() string {
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "..", "..", "conformance", "cases")
}

func loadCases() ([]testCase, error) {
	files, err := filepath.Glob(filepath.Join(casesDir(), "*.json"))
	if err != nil {
		return nil, err
	}
	sort.Strings(files)
	var all []testCase
	for _, file := range files {
		text, err := os.ReadFile(file)
		if err != nil {
			return nil, err
		}
		var cases []testCase
		if err := json.Unmarshal(text, &cases); err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		for _, c := range cases {
			if !skipped(c) {
				all = append(all, c)
			}
		}
	}
	return all, nil
}

func (c testCase) steps() []step {
	if c.Steps != nil {
		return c.Steps
	}
	return []step{c.step}
}

var ref = regexp.MustCompile(`^\$(\d+)((?:\.[A-Za-z_][A-Za-z0-9_]*)*)$`)

// resolve: "$0", "$1"… is the result of that step ("$0.id" a field of it); "$transport" the name of the transport
func resolve(value any, results []any, transport string) any {
	switch v := value.(type) {
	case string:
		if v == "$transport" {
			return transport
		}
		if m := ref.FindStringSubmatch(v); m != nil {
			var i int
			fmt.Sscan(m[1], &i)
			if i >= len(results) {
				return nil
			}
			out := results[i]
			for _, key := range strings.Split(m[2], ".")[1:] {
				object, _ := out.(map[string]any)
				out = object[key]
			}
			return out
		}
		return strings.ReplaceAll(v, "$transport", transport)
	case []any:
		out := make([]any, len(v))
		for i, e := range v {
			out[i] = resolve(e, results, transport)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(v))
		for k, e := range v {
			out[k] = resolve(e, results, transport)
		}
		return out
	}
	return value
}

// ------------------------------------------------------------------------------------------------------- the operations

// ------------------------------------------------------------------------------------------------------- the operations

// command is the arguments of dgw that do an operation of a case, and how its output is the result of the operation
type command struct {
	args []string
	// result turns what dgw printed into the result of the operation (default: its JSON)
	result func(out string) (any, error)
}

func jsonText(v any) string {
	text, _ := json.Marshal(v)
	return string(text)
}

func s(a map[string]any, key string) string { v, _ := a[key].(string); return v }

// queryFlags are the flags of the options of a query that the cases use
func queryFlags(a map[string]any) ([]string, error) {
	options, _ := a["options"].(map[string]any)
	var flags []string
	for _, key := range sortedKeys(options) {
		switch value := options[key]; key {
		case "view":
			flags = append(flags, "--view", value.(string))
		case "stage":
			flags = append(flags, "--stage", value.(string))
		case "batchSize":
			flags = append(flags, "--batch-size", fmt.Sprint(int(value.(float64))))
		case "maxRows":
			flags = append(flags, "--max-rows", fmt.Sprint(int(value.(float64))))
		case "includeNull":
			if value == true {
				flags = append(flags, "--include-null")
			}
		case "includeEmpty":
			if value == true {
				flags = append(flags, "--include-empty")
			}
		case "context":
			values, _ := value.(map[string]any)
			for _, name := range sortedKeys(values) {
				// a text that is not JSON goes as it is; anything else, as JSON
				text, isText := values[name].(string)
				if !isText || json.Valid([]byte(text)) {
					text = jsonText(values[name])
				}
				flags = append(flags, "--context", name+"="+text)
			}
		default:
			return nil, fmt.Errorf("the runner has no flag for the option %s", key)
		}
	}
	return flags, nil
}

func sortedKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// commandOf is the command of dgw of an operation of a case
func commandOf(operation string, a map[string]any, temp string) (command, error) {
	withData := func(args ...string) (command, error) {
		flags, err := queryFlags(a)
		if err != nil {
			return command{}, err
		}
		data := a["data"]
		if data == nil {
			data = map[string]any{}
		}
		return command{args: append(append(args, "--data", jsonText(data)), flags...)}, nil
	}
	plain := func(args ...string) (command, error) { return command{args: args}, nil }
	switch operation {
	case "execute":
		return withData("execute", s(a, "query"))
	case "stream":
		cmd, err := withData("stream", s(a, "query"))
		if take, ok := a["take"].(float64); ok {
			cmd.args = append(cmd.args, "--limit", fmt.Sprint(int(take)))
		}
		return cmd, err
	case "executeScript":
		return withData("script", s(a, "script"))
	case "query":
		return withData("query", s(a, "name"))
	case "plan":
		flags, err := queryFlags(a)
		return command{args: append([]string{"plan", s(a, "query")}, flags...)}, err
	case "metadata", "model", "parameters", "constraints":
		return plain(operation, s(a, "query"))
	case "queries":
		return plain("queries")
	case "schemaVersion":
		return plain("schema", "version")
	case "domain", "views":
		return plain("schema", operation)
	case "entities", "enums", "sources", "mappings", "stages":
		return plain("schema", operation)
	case "entity", "enum", "source", "mapping", "stage":
		plural := map[string]string{"entity": "entities", "enum": "enums", "source": "sources", "mapping": "mappings", "stage": "stages"}
		return plain("schema", plural[operation], s(a, operation))
	case "search":
		return plain("schema", "search", s(a, "text"))
	case "describe":
		args := []string{"schema", "describe"}
		for _, e := range a["entities"].([]any) {
			args = append(args, e.(string))
		}
		return plain(args...)
	case "typings":
		return command{args: []string{"schema", "typings"}, result: func(out string) (any, error) { return out, nil }}, nil
	case "whoami":
		return command{args: []string{"whoami"}}, nil
	case "stageExists":
		return command{args: []string{"stage", "exists", s(a, "stage")}, result: func(out string) (any, error) {
			return map[string]any{"exists": strings.TrimSpace(out) == "true"}, nil
		}}, nil
	case "stageExport":
		return plain("stage", "export", s(a, "stage"))
	case "version":
		// dgw version gives the versions of dgw, of its client and of the gateway
		return command{args: []string{"version"}, result: func(out string) (any, error) {
			var v struct{ Gateway string }
			err := json.Unmarshal([]byte(out), &v)
			return map[string]any{"version": v.Gateway}, err
		}}, nil
	case "health", "ping", "schemas":
		return plain(operation)
	case "files":
		return plain("files", "list")
	case "fileUpload":
		// a file of that name and that size: the gateway only signs, so --sign-only
		name := s(a, "name")
		if name == "" {
			name = "file"
		}
		path := filepath.Join(temp, name)
		size, _ := a["size"].(float64)
		if err := os.WriteFile(path, make([]byte, int(size)), 0o600); err != nil {
			return command{}, err
		}
		return plain("files", "upload", s(a, "entity"), s(a, "property"), path, "--type", s(a, "type"), "--sign-only")
	case "fileUrl":
		return plain("files", "url", s(a, "entity"), s(a, "property"), s(a, "key"))
	}
	return command{}, fmt.Errorf("the runner has no command for the operation %s", operation)
}

// ------------------------------------------------------------------------------------------------------- comparisons

// plain is a value as JSON sees it (a struct by its json tags), to compare it with what the case expects
func plain(v any) any {
	text, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var out any
	_ = json.Unmarshal(text, &out)
	return out
}

// matches: every key of expected is in actual with a matching value; lists have the same length and match one by one
func matches(actual, expected any) bool {
	switch e := expected.(type) {
	case []any:
		a, ok := actual.([]any)
		if !ok || len(a) != len(e) {
			return false
		}
		for i := range e {
			if !matches(a[i], e[i]) {
				return false
			}
		}
		return true
	case map[string]any:
		a, ok := actual.(map[string]any)
		if !ok {
			return false
		}
		for k, v := range e {
			if !matches(a[k], v) {
				return false
			}
		}
		return true
	}
	return reflect.DeepEqual(actual, expected)
}

func typeOf(v any) string {
	switch v.(type) {
	case string:
		return "string"
	case float64:
		return "number"
	case bool:
		return "boolean"
	}
	return "object"
}

func show(v any) string {
	text, _ := json.Marshal(v)
	if len(text) > 300 {
		return string(text[:300]) + "…"
	}
	return string(text)
}

// check is "" when the outcome is what was expected; else what went wrong
func check(expect map[string]any, result any, err *gateway.Error) string {
	if expected, ok := expect["error"].(map[string]any); ok {
		if err == nil {
			return fmt.Sprintf("expected the error %s, got the result %s", show(expected), show(result))
		}
		if code, _ := expected["code"].(string); string(err.Code) != code {
			return fmt.Sprintf("expected the error code %s, got %s (%s %d: %s)", code, err.Code, err.Name, err.Status, err.Message)
		}
		if name, _ := expected["name"].(string); name != "" && err.Name != name {
			return fmt.Sprintf("expected the error %s, got %s", name, err.Name)
		}
		return ""
	}
	if err != nil {
		return fmt.Sprintf("unexpected error %s (%s %d): %s", err.Code, err.Name, err.Status, err.Message)
	}
	if want, ok := expect["result"]; ok && !reflect.DeepEqual(result, want) {
		return fmt.Sprintf("expected %s, got %s", show(want), show(result))
	}
	if want, ok := expect["match"]; ok && !matches(result, want) {
		return fmt.Sprintf("expected to match %s, got %s", show(want), show(result))
	}
	if want, ok := expect["length"].(float64); ok {
		if list, isList := result.([]any); !isList || len(list) != int(want) {
			return fmt.Sprintf("expected a list of %v, got %s", want, show(result))
		}
	}
	if want, ok := expect["keys"].([]any); ok {
		object, isObject := result.(map[string]any)
		for _, k := range want {
			if _, has := object[k.(string)]; !isObject || !has {
				return fmt.Sprintf("expected the keys %s, got %s", show(want), show(result))
			}
		}
	}
	if want, ok := expect["type"].(string); ok && typeOf(result) != want {
		return fmt.Sprintf("expected a %s, got %s", want, show(result))
	}
	return ""
}

// ------------------------------------------------------------------------------------------------------------- the run

// dgw runs a command of dgw with the connection of a case in its environment
func dgw(ctx context.Context, url, credential string, args ...string) (string, error) {
	env := map[string]string{"DATA_GATEWAY_URL": url, "DGW_CONFIG": os.DevNull}
	if basic, ok := basics[credential]; ok {
		env["DATA_GATEWAY_USER"], env["DATA_GATEWAY_PASSWORD"] = basic[0], basic[1]
	} else {
		variable, value := credentialOf(credential)
		env[variable] = value
	}
	return cli.Execute(ctx, append(args, "--output", "json", "--compact"), strings.NewReader(""), func(name string) string { return env[name] })
}

func runCase(ctx context.Context, c testCase, transport, url, temp string) string {
	credential := c.Credential
	if credential == "" {
		credential = "reader"
	}
	if c.Root {
		// the root of the gateway: its URL without the schema
		url = url[:strings.LastIndex(url, "/")]
	}
	var results []any
	for i, st := range c.steps() {
		a, _ := resolve(st.Args, results, transport).(map[string]any)
		if a == nil {
			a = map[string]any{}
		}
		cmd, err := commandOf(st.Operation, a, temp)
		if err != nil {
			return fmt.Sprintf("step %d: %v", i, err)
		}
		out, err := dgw(ctx, url, credential, cmd.args...)
		var gwErr *gateway.Error
		if err != nil && !errors.As(err, &gwErr) && cli.ExitCode(err) != cli.ExitFailed {
			return fmt.Sprintf("step %d (dgw %s): failed to run: %v", i, strings.Join(cmd.args, " "), err)
		}
		var result any
		if gwErr == nil {
			if cmd.result != nil {
				result, err = cmd.result(out)
			} else {
				err = json.Unmarshal([]byte(out), &result)
			}
			if err != nil {
				return fmt.Sprintf("step %d (dgw %s): its output: %v: %q", i, strings.Join(cmd.args, " "), err, out)
			}
		}
		results = append(results, result)
		expect := st.Expect
		if strings.HasPrefix(transport, "mcp+") && st.MCP != nil {
			expect = st.MCP
		}
		expect, _ = resolve(expect, results, transport).(map[string]any)
		if problem := check(expect, result, gwErr); problem != "" {
			return fmt.Sprintf("step %d (dgw %s): %s", i, cmd.args[0], problem)
		}
	}
	return ""
}

func main() {
	only := flag.String("transport", strings.Join(transports, ","), "the transports, separated by commas")
	filter := flag.String("case", "", "only the cases with this text in their name")
	flag.Parse()
	all, err := loadCases()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	var cases []testCase
	for _, c := range all {
		if *filter == "" || strings.Contains(c.Name, *filter) {
			cases = append(cases, c)
		}
	}
	temp, err := os.MkdirTemp("", "dgw-conformance-")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	defer os.RemoveAll(temp)
	ctx := context.Background()
	urls := connections()
	chosen := strings.Split(*only, ",")
	passed, failures := 0, 0
	for _, transport := range chosen {
		fmt.Printf("\n%s  %s\n", transport, urls[transport])
		for _, c := range cases {
			if c.Transports != nil && !containsString(c.Transports, transport) {
				continue
			}
			problem := runCase(ctx, c, transport, urls[transport], temp)
			if problem != "" {
				failures++
				fmt.Printf("  ✗ %s\n      %s\n", c.Name, problem)
			} else {
				passed++
				fmt.Printf("  ✓ %s\n", c.Name)
			}
		}
	}
	if containsString(chosen, "ws") && *filter == "" {
		problem := subscription(ctx, urls["ws"])
		if problem != "" {
			failures++
			fmt.Printf("  ✗ subscribe: a query\n      %s\n", problem)
		} else {
			passed++
			fmt.Println("  ✓ subscribe: a query")
		}
	}
	fmt.Printf("\n%d passed, %d failed (%d cases × %d transports, and a subscription)\n", passed, failures, len(cases), len(chosen))
	if failures > 0 {
		os.Exit(1)
	}
}

func containsString(list []string, value string) bool {
	for _, v := range list {
		if v == value {
			return true
		}
	}
	return false
}

// subscription: dgw subscribe --query prints the result of the query now, and again when a write changes it
func subscription(ctx context.Context, url string) string {
	name := fmt.Sprintf("conformance dgw subscription %d", time.Now().UnixNano())
	data := jsonText(map[string]any{"name": name})
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	type outcome struct {
		out string
		err error
	}
	done := make(chan outcome, 1)
	go func() {
		out, err := dgw(ctx, url, "backend", "subscribe", "--query", "Categories.filter(p => p.name == name).map(p => p.name)", "--data", data, "--count", "2")
		done <- outcome{out, err}
	}()
	// the subscription starts before the insert: dgw prints nothing until both events arrive, so wait a moment
	time.Sleep(2 * time.Second)
	if _, err := dgw(ctx, url, "backend", "execute", "Categories.insert()", "--data", data); err != nil {
		return "insert: " + err.Error()
	}
	result := <-done
	_, _ = dgw(context.Background(), url, "backend", "execute", "Categories.delete().filter(p => p.name == name)", "--data", data)
	if result.err != nil {
		return "subscribe: " + result.err.Error()
	}
	var events []struct {
		Type   string `json:"type"`
		Result any    `json:"result"`
	}
	for _, line := range strings.Split(strings.TrimSpace(result.out), "\n") {
		var e struct {
			Type   string `json:"type"`
			Result any    `json:"result"`
		}
		if json.Unmarshal([]byte(line), &e) != nil {
			return "an event that is not JSON: " + line
		}
		events = append(events, e)
	}
	if len(events) != 2 || events[0].Type != "query.result" || jsonText(events[0].Result) != "[]" ||
		events[1].Type != gateway.EventQueryChanged || jsonText(events[1].Result) != jsonText([]any{map[string]any{"name": name}}) {
		return "events: " + result.out
	}
	return ""
}
