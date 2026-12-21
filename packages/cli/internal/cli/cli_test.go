package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// fakeGateway answers the REST API of a schema as the Data Gateway does, and keeps what it received
type fakeGateway struct {
	*httptest.Server
	requests []*http.Request
	bodies   []map[string]any
}

func newFakeGateway(t *testing.T) *fakeGateway {
	f := &fakeGateway{}
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.requests = append(f.requests, r)
		f.bodies = append(f.bodies, body)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if r.Header.Get("X-Api-Key") != "key" {
			w.WriteHeader(401)
			_, _ = io.WriteString(w, `{"error":"AuthenticationError","message":"no credential"}`)
			return
		}
		// a read in streaming: NDJSON, a row per line, its last line {"@end"} (or {"@error"} with "Many" in the query)
		if r.URL.Path == "/northwind/execute" && strings.Contains(r.Header.Get("Accept"), "ndjson") {
			query, _ := body["query"].(string)
			w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
			_, _ = io.WriteString(w, "{\"name\":\"Chai\",\"price\":18}\n{\"name\":\"Chang\",\"price\":19}\n{\"name\":\"Ikura\",\"price\":31}\n")
			if strings.Contains(query, "Many") {
				_, _ = io.WriteString(w, `{"@error":{"error":"TooManyRowsError","message":"more than 3","status":422}}`+"\n")
				return
			}
			_, _ = io.WriteString(w, `{"@end":{"rows":3}}`+"\n")
			return
		}
		switch r.URL.Path {
		case "/northwind/execute":
			query, _ := body["query"].(string)
			if strings.HasPrefix(query, "Nope") {
				w.WriteHeader(400)
				_, _ = io.WriteString(w, `{"error":"SchemaError","message":"entity Nope not found"}`)
				return
			}
			if strings.Contains(query, "insert") {
				_, _ = io.WriteString(w, `{"approval":"a1","status":"pending","expiresAt":"2026-12-05T00:00:00Z","message":"waits"}`)
				return
			}
			_, _ = io.WriteString(w, `[{"name":"Chai","price":18,"tags":["tea"]},{"name":"Chang","price":19}]`)
		case "/northwind/approvals/a1":
			_, _ = io.WriteString(w, `{"id":"a1","status":"done","result":{"id":7},"expiresAt":"x"}`)
		case "/northwind/typings":
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = io.WriteString(w, "interface QryProduct {}\n")
		case "/northwind/stages/default/exists":
			_, _ = io.WriteString(w, `{"exists":true}`)
		case "/northwind/stages/other/exists":
			_, _ = io.WriteString(w, `{"exists":false}`)
		case "/schemas":
			_, _ = io.WriteString(w, `[{"path":"northwind","status":"ready"}]`)
		case "/northwind/version":
			_, _ = io.WriteString(w, `{"version":"8.0.0"}`)
		default:
			w.WriteHeader(404)
			_, _ = io.WriteString(w, `{"error":"NotFoundError","message":"`+r.URL.Path+`"}`)
		}
	}))
	t.Cleanup(f.Close)
	return f
}

// run runs dgw with an environment of its own: answers its exit code, stdout and stderr
func run(t *testing.T, env map[string]string, stdin string, args ...string) (int, string, string) {
	t.Helper()
	var stdout, stderr bytes.Buffer
	if _, ok := env["DGW_CONFIG"]; !ok {
		env["DGW_CONFIG"] = filepath.Join(t.TempDir(), "config.yaml")
	}
	a := newApp(strings.NewReader(stdin), &stdout, &stderr, func(name string) string { return env[name] }, gateway.Connect)
	a.root.SetArgs(args)
	err := a.root.ExecuteContext(context.Background())
	if err != nil {
		PrintError(&stderr, err)
	}
	return ExitCode(err), stdout.String(), stderr.String()
}

func envOf(f *fakeGateway) map[string]string {
	return map[string]string{"DATA_GATEWAY_URL": f.URL + "/northwind", "DATA_GATEWAY_API_KEY": "key"}
}

func TestExecuteFormats(t *testing.T) {
	f := newFakeGateway(t)
	code, out, _ := run(t, envOf(f), "", "execute", "Products.map(p => [p.name, p.price])", "--compact")
	if code != 0 || out != `[{"name":"Chai","price":18,"tags":["tea"]},{"name":"Chang","price":19}]`+"\n" {
		t.Fatalf("json keeps the order of the keys: %d %q", code, out)
	}
	_, out, _ = run(t, envOf(f), "", "x", "Products", "-o", "table")
	if out != "NAME   PRICE  TAGS\nChai   18     [\"tea\"]\nChang  19     \n" {
		t.Fatalf("table: %q", out)
	}
	_, out, _ = run(t, envOf(f), "", "x", "Products", "-o", "raw")
	if out != "Chai\t18\t[\"tea\"]\nChang\t19\n" {
		t.Fatalf("raw: %q", out)
	}
	_, out, _ = run(t, envOf(f), "", "x", "Products", "-o", "ndjson")
	if out != "{\"name\":\"Chai\",\"price\":18,\"tags\":[\"tea\"]}\n{\"name\":\"Chang\",\"price\":19}\n" {
		t.Fatalf("ndjson: %q", out)
	}
	_, out, _ = run(t, envOf(f), "", "x", "Products", "-o", "yaml")
	if !strings.HasPrefix(out, "- name: Chai\n  price: 18\n  tags:\n    - tea\n") {
		t.Fatalf("yaml: %q", out)
	}
}

func TestStream(t *testing.T) {
	f := newFakeGateway(t)
	code, out, _ := run(t, envOf(f), "", "stream", "Products.map(p => [p.name, p.price])", "--batch-size", "2")
	if code != 0 || out != "{\"name\":\"Chai\",\"price\":18}\n{\"name\":\"Chang\",\"price\":19}\n{\"name\":\"Ikura\",\"price\":31}\n" {
		t.Fatalf("ndjson, its default: %d %q", code, out)
	}
	if options := f.bodies[len(f.bodies)-1]["options"].(map[string]any); options["batchSize"] != float64(2) {
		t.Fatalf("batchSize: %v", options)
	}
	_, out, _ = run(t, envOf(f), "", "st", "Products", "--limit", "2", "-o", "raw")
	if out != "Chai\t18\nChang\t19\n" {
		t.Fatalf("raw, --limit: %q", out)
	}
	_, out, _ = run(t, envOf(f), "", "st", "Products", "-o", "json", "--compact")
	if out != `[{"name":"Chai","price":18},{"name":"Chang","price":19},{"name":"Ikura","price":31}]`+"\n" {
		t.Fatalf("json, all of them: %q", out)
	}
	// an error after its first rows: those rows, then the error and its exit code
	code, out, errors := run(t, envOf(f), "", "st", "Many")
	if code != 1 || strings.Count(out, "\n") != 3 || !strings.Contains(errors, "TooManyRowsError") {
		t.Fatalf("%d %q %q", code, out, errors)
	}
}

func TestExecuteData(t *testing.T) {
	f := newFakeGateway(t)
	code, _, stderr := run(t, envOf(f), `{"min":1,"name":"x"}`, "x", "Products", "-d", "-", "--var", "min=50", "-v", "name=Chai", "-v", `list=[1,2]`, "-v", "text=1 2",
		"--view", "shop", "--context", "country=Germany")
	if code != 0 {
		t.Fatal(stderr)
	}
	body := f.bodies[len(f.bodies)-1]
	data, _ := json.Marshal(body["data"])
	if string(data) != `{"list":[1,2],"min":50,"name":"Chai","text":"1 2"}` {
		t.Fatalf("data: %s", data)
	}
	options, _ := json.Marshal(body["options"])
	if string(options) != `{"context":{"country":"Germany"},"view":"shop"}` {
		t.Fatalf("options: %s", options)
	}
	query := filepath.Join(t.TempDir(), "q.txt")
	_ = os.WriteFile(query, []byte("Products.page(1, 2)"), 0o600)
	run(t, envOf(f), "", "x", "@"+query)
	if f.bodies[len(f.bodies)-1]["query"] != "Products.page(1, 2)" {
		t.Fatalf("the query of a file: %v", f.bodies[len(f.bodies)-1])
	}
	if code, _, stderr := run(t, envOf(f), "", "x", "Products", "-d", "{nope"); code != ExitUsage || !strings.Contains(stderr, "--data is not JSON") {
		t.Fatalf("data that is not JSON: %d %s", code, stderr)
	}
	if code, _, _ := run(t, envOf(f), "x", "-", "-d", "-"); code != ExitUsage {
		t.Fatalf("stdin twice: %d", code)
	}
}

func TestExitCodes(t *testing.T) {
	f := newFakeGateway(t)
	code, _, stderr := run(t, envOf(f), "", "x", "Nope.map(p => p)")
	if code != ExitFailed || stderr != "dgw: invalid (SchemaError, 400): entity Nope not found\n" {
		t.Fatalf("an error of the gateway: %d %q", code, stderr)
	}
	if code, _, stderr := run(t, map[string]string{"DATA_GATEWAY_URL": f.URL + "/northwind"}, "", "x", "Products"); code != ExitFailed || !strings.HasPrefix(stderr, "dgw: unauthorized") {
		t.Fatalf("no credential: %d %q", code, stderr)
	}
	if code, _, _ := run(t, map[string]string{"DATA_GATEWAY_URL": "http://127.0.0.1:1/northwind"}, "", "x", "Products"); code != ExitConnection {
		t.Fatalf("no connection: %d", code)
	}
	if code, _, _ := run(t, envOf(f), "", "x"); code != ExitUsage {
		t.Fatalf("no query: %d", code)
	}
	if code, _, _ := run(t, envOf(f), "", "x", "P", "--nope"); code != ExitUsage {
		t.Fatalf("an unknown flag: %d", code)
	}
	if code, _, stderr := run(t, map[string]string{}, "", "x", "Products"); code != ExitUsage || !strings.Contains(stderr, "no gateway") {
		t.Fatalf("no URL: %d %q", code, stderr)
	}
	if code, _, _ := run(t, map[string]string{"DATA_GATEWAY_URL": "http://h/northwind?apiKey=x"}, "", "x", "Products"); code != ExitUsage {
		t.Fatalf("a credential in the URL: %d", code)
	}
	if code, out, _ := run(t, envOf(f), "", "stage", "exists", "other"); code != ExitFailed || out != "false\n" {
		t.Fatalf("stage exists false: %d %q", code, out)
	}
	if code, out, _ := run(t, envOf(f), "", "stage", "exists", "default"); code != ExitOK || out != "true\n" {
		t.Fatalf("stage exists true: %d %q", code, out)
	}
}

func TestApprovalWait(t *testing.T) {
	f := newFakeGateway(t)
	_, out, _ := run(t, envOf(f), "", "x", "Categories.insert()", "--compact")
	if !strings.Contains(out, `"approval":"a1"`) {
		t.Fatalf("without --wait, the pending approval: %q", out)
	}
	code, out, stderr := run(t, envOf(f), "", "x", "Categories.insert()", "--wait", "--compact")
	if code != 0 || out != `{"id":7}`+"\n" || !strings.Contains(stderr, "waiting for the approval a1") {
		t.Fatalf("with --wait, its result: %d %q %q", code, out, stderr)
	}
}

func TestTypingsSchemasVersion(t *testing.T) {
	f := newFakeGateway(t)
	if _, out, _ := run(t, envOf(f), "", "schema", "typings"); out != "interface QryProduct {}\n" {
		t.Fatalf("typings, as a text: %q", out)
	}
	env := envOf(f)
	env["DATA_GATEWAY_URL"] = f.URL
	if _, out, _ := run(t, env, "", "schemas", "-o", "raw"); out != "northwind\tready\n" {
		t.Fatalf("schemas: %q", out)
	}
	if _, out, _ := run(t, envOf(f), "", "version", "--compact"); out != `{"dgw":"`+version()+`","client":"`+gateway.Version+`","gateway":"8.0.0"}`+"\n" || version() == "" {
		t.Fatalf("version: %q", out)
	}
	if _, out, _ := run(t, map[string]string{}, "", "version", "--client", "--compact"); out != `{"dgw":"`+version()+`","client":"`+gateway.Version+`"}`+"\n" {
		t.Fatalf("version --client, without a gateway: %q", out)
	}
}

func TestProfiles(t *testing.T) {
	f := newFakeGateway(t)
	config := filepath.Join(t.TempDir(), "config.yaml")
	env := map[string]string{"DGW_CONFIG": config, "NW_KEY": "key"}
	if code, _, stderr := run(t, env, "", "profile", "set", "nw", "--url", f.URL+"/northwind", "--api-key-env", "NW_KEY", "--output", "raw"); code != 0 {
		t.Fatal(stderr)
	}
	if code, _, _ := run(t, env, "", "profile", "set", "bad", "--url", "http://h/s", "--api-key-env", "the-key-itself"); code != ExitUsage {
		t.Fatal("a profile keeps the name of a variable, never a credential")
	}
	text, _ := os.ReadFile(config)
	if strings.Contains(string(text), "the-key") || !strings.Contains(string(text), "current: nw") || !strings.Contains(string(text), "apiKeyEnv: NW_KEY") {
		t.Fatalf("the file of the profiles: %s", text)
	}
	if info, _ := os.Stat(config); info.Mode().Perm() != 0o600 {
		t.Fatalf("the file of the profiles is only of its user: %v", info.Mode())
	}
	// the current profile: its URL, the key of its variable, its output
	code, out, stderr := run(t, env, "", "x", "Products")
	if code != 0 || out != "Chai\t18\t[\"tea\"]\nChang\t19\n" {
		t.Fatalf("with the current profile: %d %q %q", code, out, stderr)
	}
	// the environment over the current profile; the profile chosen over the environment
	withEnv := map[string]string{"DGW_CONFIG": config, "NW_KEY": "key", "DATA_GATEWAY_URL": "http://127.0.0.1:1/northwind"}
	if code, _, _ := run(t, withEnv, "", "x", "Products"); code != ExitConnection {
		t.Fatalf("DATA_GATEWAY_URL over the current profile: %d", code)
	}
	if code, _, _ := run(t, withEnv, "", "-p", "nw", "x", "Products"); code != 0 {
		t.Fatalf("--profile over DATA_GATEWAY_URL: %d", code)
	}
	withEnv["DGW_PROFILE"] = "nw"
	if code, _, _ := run(t, withEnv, "", "x", "Products"); code != 0 {
		t.Fatalf("DGW_PROFILE over DATA_GATEWAY_URL: %d", code)
	}
	if code, _, _ := run(t, env, "", "-p", "nope", "x", "Products"); code != ExitUsage {
		t.Fatalf("a profile that doesn't exist: %d", code)
	}
	if code, _, _ := run(t, env, "", "profile", "remove", "nw"); code != 0 {
		t.Fatal("remove")
	}
	if code, _, _ := run(t, env, "", "x", "Products"); code != ExitUsage {
		t.Fatalf("without the profile, no gateway: %d", code)
	}
}

func TestVariables(t *testing.T) {
	values, err := variables([]string{"a=1", "b=true", "c=null", `d="1"`, "e=hello", "f=", "g=a=b", `h={"x":1}`}, "--var")
	if err != nil {
		t.Fatal(err)
	}
	text, _ := json.Marshal(values)
	if string(text) != `{"a":1,"b":true,"c":null,"d":"1","e":"hello","f":"","g":"a=b","h":{"x":1}}` {
		t.Fatalf("%s", text)
	}
	if _, err := variables([]string{"nope"}, "--var"); err == nil {
		t.Fatal("name=value")
	}
}

func TestTraceparentOfTheEnvironment(t *testing.T) {
	f := newFakeGateway(t)
	env := envOf(f)
	env["TRACEPARENT"] = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
	if code, _, stderr := run(t, env, "", "execute", "Products"); code != 0 {
		t.Fatalf("%d %s", code, stderr)
	}
	if got := f.requests[len(f.requests)-1].Header.Get("traceparent"); got != env["TRACEPARENT"] {
		t.Fatalf("traceparent %q", got)
	}
	run(t, envOf(f), "", "execute", "Products")
	if got := f.requests[len(f.requests)-1].Header.Get("traceparent"); got != "" {
		t.Fatalf("a traceparent without TRACEPARENT: %q", got)
	}
}
