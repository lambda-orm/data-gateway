package cli

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"gopkg.in/yaml.v3"
)

// fakeWorkspaces is a management with one session ("tok") and the lambdaORM.yaml of the schema shop
type fakeWorkspaces struct {
	*httptest.Server
	mu      sync.Mutex
	text    string
	version int
	patches []map[string]any
	vars    map[string]any
}

func newFakeWorkspaces(t *testing.T) *fakeWorkspaces {
	f := &fakeWorkspaces{text: "a: 1\n", version: 1}
	mux := http.NewServeMux()
	auth := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			f.mu.Lock()
			defer f.mu.Unlock()
			if r.Header.Get("X-Data-Gateway-Session") != "tok" {
				w.WriteHeader(401)
				_, _ = io.WriteString(w, `{"error":"SessionRequiredError","message":"no session"}`)
				return
			}
			next(w, r)
		}
	}
	version := func() string { return "v" + string(rune('0'+f.version)) }
	mux.HandleFunc("POST /admin/workspaces", auth(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		w.WriteHeader(201)
		_, _ = io.WriteString(w, `{"path":"`+body["path"].(string)+`","version":"v1","status":"ready"}`)
	}))
	mux.HandleFunc("PATCH /admin/workspaces/{schema}/schema", auth(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		body["raw"] = string(raw)
		body["schema"] = r.PathValue("schema")
		f.patches = append(f.patches, body)
		_, _ = io.WriteString(w, `{"version":"v9","references":[]}`)
	}))
	mux.HandleFunc("GET /admin/workspaces/{schema}/schema", auth(func(w http.ResponseWriter, _ *http.Request) {
		answer, _ := json.Marshal(map[string]string{"text": f.text, "version": version()})
		_, _ = w.Write(answer)
	}))
	mux.HandleFunc("PUT /admin/workspaces/{schema}/schema", auth(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["version"] != version() {
			details, _ := json.Marshal(map[string]string{"text": f.text, "version": version()})
			w.WriteHeader(412)
			_, _ = io.WriteString(w, `{"error":"PreconditionFailedError","message":"changed","details":`+string(details)+`}`)
			return
		}
		f.text = body["text"]
		f.version++
		_, _ = io.WriteString(w, `{"version":"`+version()+`"}`)
	}))
	mux.HandleFunc("PUT /admin/workspaces/{schema}/variables", auth(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&f.vars)
		_, _ = io.WriteString(w, `{"variables":[]}`)
	}))
	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

func TestSchemaCommands(t *testing.T) {
	f := newFakeWorkspaces(t)
	dir := t.TempDir()
	env := map[string]string{
		"DGW_CONFIG": filepath.Join(dir, "config.yaml"), "DATA_GATEWAY_ADMIN_URL": f.URL, "DATA_GATEWAY_SESSION": "tok",
		"DATA_GATEWAY_URL": "http://localhost:1/shop", "SHOP_DB": "postgres://x",
	}
	// create with a source: the variable, the source and its stage
	if code, out, errText := run(t, env, "", "schema", "create", "shop", "--dialect", "PostgreSQL", "--connection-var", "SHOP_DB", "--compact"); code != 0 || !strings.Contains(out, `"version":"v9"`) {
		t.Fatalf("create: %d %s %s", code, out, errText)
	}
	if f.vars["set"].(map[string]any)["SHOP_DB"] != "postgres://x" || len(f.patches) != 2 {
		t.Fatalf("create: %v %v", f.vars, f.patches)
	}
	if f.patches[0]["raw"] != `{"op":"add","at":["infrastructure","sources"],"value":{"name":"main","dialect":"PostgreSQL","mapping":"default","connection":"${SHOP_DB}"}}` {
		t.Fatalf("the source, its keys in order: %s", f.patches[0]["raw"])
	}
	// the schema of the URL of the data; the value keeps the order of its keys
	if code, _, errText := run(t, env, "", "schema", "add", "domain.entities.Products.properties", "{name: price, type: decimal, precision: 10}"); code != 0 {
		t.Fatalf("add: %d %s", code, errText)
	}
	last := f.patches[len(f.patches)-1]
	if last["schema"] != "shop" || last["raw"] != `{"op":"add","at":["domain","entities","Products","properties"],"value":{"name":"price","type":"decimal","precision":10}}` {
		t.Fatalf("add: %v", last)
	}
	if code, _, _ := run(t, env, "", "schema", "rename", `["domain","entities","a.b"]`, "C", "--schema", "iot/v1"); code != 0 {
		t.Fatal("rename")
	}
	if last := f.patches[len(f.patches)-1]; last["schema"] != "iot/v1" || last["to"] != "C" {
		t.Fatalf("rename: %v", last)
	}
	// file: get remembers the version; put with it; a 412 shows the diff and exits 1
	file := filepath.Join(dir, "lambdaORM.yaml")
	if code, _, errText := run(t, env, "", "schema", "file", "get", "-f", file); code != 0 || !strings.Contains(errText, "version v1") {
		t.Fatalf("get: %d %s", code, errText)
	}
	writeFile(t, file, "a: 2\n")
	if code, out, _ := run(t, env, "", "schema", "file", "put", "-f", file, "--compact"); code != 0 || out != `{"version":"v2"}`+"\n" {
		t.Fatalf("put: %d %q", code, out)
	}
	f.mu.Lock()
	f.text, f.version = "a: 3\n", 5
	f.mu.Unlock()
	writeFile(t, file, "a: 4\n")
	code, _, errText := run(t, env, "", "schema", "file", "put", "-f", file)
	if code != 1 || !strings.Contains(errText, "-a: 3\n+a: 4\n") || !strings.Contains(errText, "conflict (PreconditionFailedError, 412)") {
		t.Fatalf("412: %d %s", code, errText)
	}
	if code, _, _ := run(t, env, "", "schema", "file", "put", "-f", file, "--force"); code != 0 || f.text != "a: 4\n" {
		t.Fatalf("--force: %d %q", code, f.text)
	}
	// variables: a name alone takes its value from the environment of dgw
	if code, _, errText := run(t, env, "", "schema", "variables", "set", "SHOP_DB", "LEVEL=debug"); code != 0 {
		t.Fatalf("variables: %d %s", code, errText)
	}
	if set := f.vars["set"].(map[string]any); set["SHOP_DB"] != "postgres://x" || set["LEVEL"] != "debug" {
		t.Fatalf("variables: %v", f.vars)
	}
	if code, _, _ := run(t, env, "", "schema", "variables", "set", "NOPE"); code != 2 {
		t.Fatal("a variable dgw doesn't have")
	}
	if code, _, _ := run(t, env, "", "schema", "delete", "shop"); code != 2 {
		t.Fatal("delete without --confirm")
	}
}

func TestPatchValues(t *testing.T) {
	if at, err := parseAt("domain.entities.Products"); err != nil || len(at) != 3 {
		t.Fatal(at, err)
	}
	if _, err := parseAt("domain..x"); err == nil {
		t.Fatal("an empty name")
	}
	var node yaml.Node
	_ = yaml.Unmarshal([]byte("{b: 1, a: [x, 2.5, true, null], c: {z: '1'}}"), &node)
	out, err := jsonOf(&node)
	if err != nil || string(out) != `{"b":1,"a":["x",2.5,true,null],"c":{"z":"1"}}` {
		t.Fatalf("%s %v", out, err)
	}
	if diff := lineDiff("a\nb\nc\n", "a\nx\nc\n"); diff != "@@ line 2 @@\n-b\n+x\n" {
		t.Fatalf("%q", diff)
	}
}

func writeFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}
