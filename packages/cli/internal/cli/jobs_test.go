package cli

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// a gateway whose shop runs push (busy once), fetch (with differences) and drop
type fakeJobs struct {
	*httptest.Server
	mu    sync.Mutex
	busy  int
	runs  []map[string]any
	asked int
}

func newFakeJobs(t *testing.T) *fakeJobs {
	f := &fakeJobs{busy: 1}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /admin/workspaces/shop/commands/{command}/preview", func(w http.ResponseWriter, r *http.Request) {
		sentences := `[{"source":"main","sentences":[{"sentence":"CREATE TABLE A (id INTEGER)","destructive":null}]}]`
		if r.PathValue("command") == "drop" {
			sentences = `[]`
		}
		_, _ = w.Write([]byte(`{"previewId":"p-` + r.PathValue("command") + `","command":"` + r.PathValue("command") + `","stage":"dev","sentences":` + sentences + `}`))
	})
	mux.HandleFunc("POST /admin/workspaces/shop/commands/{command}", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if f.busy > 0 {
			f.busy--
			w.WriteHeader(409)
			_, _ = w.Write([]byte(`{"error":"BusyError","message":"busy","details":{"running":{"id":"j0","status":"running"}}}`))
			return
		}
		body["command"] = r.PathValue("command")
		f.runs = append(f.runs, body)
		w.WriteHeader(202)
		_, _ = w.Write([]byte(`{"id":"j-` + r.PathValue("command") + `","command":"` + r.PathValue("command") + `","status":"running"}`))
	})
	mux.HandleFunc("GET /admin/workspaces/shop/jobs/{id}", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.asked++
		f.mu.Unlock()
		result := `[{"description":"create table A"}]`
		if r.PathValue("id") == "j-fetch" {
			result = `[{"name":"dev","entities":[{"name":"B"}]}]`
		}
		command := strings.TrimPrefix(r.PathValue("id"), "j-")
		_, _ = w.Write([]byte(`{"id":"` + r.PathValue("id") + `","schema":"shop","command":"` + command + `","stage":"dev","status":"done","result":` + result + `}`))
	})
	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

func TestStageCommands(t *testing.T) {
	f := newFakeJobs(t)
	env := map[string]string{
		"DGW_CONFIG": filepath.Join(t.TempDir(), "config.yaml"), "DATA_GATEWAY_ADMIN_URL": f.URL, "DATA_GATEWAY_SESSION": "tok",
		"DATA_GATEWAY_SCHEMA": "shop",
	}
	// busy: without --wait it exits 1; the preview is shown on stderr
	if code, _, errText := run(t, env, "", "push", "--yes"); code != 1 || !strings.Contains(errText, "CREATE TABLE A") || !strings.Contains(errText, "busy") {
		t.Fatalf("busy: %d %s", code, errText)
	}
	// --wait: waits for j0, then runs its preview
	f.busy = 1
	code, out, errText := run(t, env, "", "push", "--yes", "--wait", "--allow-destructive", "--stage", "dev", "-o", "json", "--compact")
	if code != 0 || out != `[{"description":"create table A"}]`+"\n" || !strings.Contains(errText, "waiting for j0") {
		t.Fatalf("wait: %d %q %s", code, out, errText)
	}
	if last := f.runs[len(f.runs)-1]; last["previewId"] != "p-push" || last["allowDestructive"] != true {
		t.Fatalf("run: %v", last)
	}
	// without -o: what it did, in words
	if code, out, _ := run(t, env, "", "push", "--yes"); code != 0 || out != "✓ pushed on the stage dev of shop: 1 sentence run\n  ✓ create table A\n" {
		t.Fatalf("push in words: %d %q", code, out)
	}
	// without a terminal nor --yes: exit 2, nothing run
	runs := len(f.runs)
	if code, _, _ := run(t, env, "", "push"); code != 2 || len(f.runs) != runs {
		t.Fatalf("no terminal: %d", code)
	}
	// --dry-run: the preview on stdout
	if code, out, _ := run(t, env, "", "push", "--dry-run", "--compact"); code != 0 || !strings.Contains(out, `"previewId":"p-push"`) || len(f.runs) != runs {
		t.Fatalf("dry-run: %d %s", code, out)
	}
	// fetch with differences: its result and exit 1
	if code, out, _ := run(t, env, "", "fetch", "--source", "main"); code != 1 || !strings.Contains(out, "✗ the databases and the schema differ on the stage dev of shop: 1 entity") || !strings.Contains(out, "  B: ") {
		t.Fatalf("fetch: %d %s", code, out)
	}
	if last := f.runs[len(f.runs)-1]; last["source"] != "main" {
		t.Fatalf("fetch: %v", last)
	}
	// drop with nothing to do: not run
	runs = len(f.runs)
	if code, _, errText := run(t, env, "", "drop", "--confirm", "dev"); code != 0 || !strings.Contains(errText, "nothing to do") || len(f.runs) != runs {
		t.Fatalf("drop: %d %s", code, errText)
	}
	if code, _, _ := run(t, env, "", "migrate"); code != 2 {
		t.Fatal("migrate needs --list or --to")
	}
}

func TestBuildAndRead(t *testing.T) {
	mux := http.NewServeMux()
	var asked map[string]any
	mux.HandleFunc("POST /admin/workspaces/shop/build", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&asked)
		files := `[{"path":"src/node/domain/model.ts","bytes":2,"content":"m\n"},{"path":"src/node/domain/seller/repositoryA.ts","bytes":2,"content":"r\n"}]`
		if r.URL.Query().Get("evil") != "" || asked["view"] == "evil" {
			files = `[{"path":"src/node/domain/../../../x.ts","content":"x"}]`
		}
		_, _ = w.Write([]byte(`{"language":"node","base":"src/node/domain","files":` + files + `}`))
	})
	mux.HandleFunc("GET /admin/workspaces/shop/structure", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"stage":"` + r.URL.Query().Get("stage") + `","mappings":[]}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	dir := t.TempDir()
	env := map[string]string{
		"DGW_CONFIG": filepath.Join(dir, "config.yaml"), "DATA_GATEWAY_ADMIN_URL": server.URL, "DATA_GATEWAY_SESSION": "tok",
		"DATA_GATEWAY_SCHEMA": "shop",
	}
	out := filepath.Join(dir, "src")
	code, stdout, errText := run(t, env, "", "build", "-m", "--out", out, "--compact")
	if code != 0 || strings.Contains(stdout, `"content"`) || asked["model"] != true || asked["repositories"] != false || asked["content"] != true {
		t.Fatalf("build: %d %s %s %v", code, stdout, errText, asked)
	}
	if b, err := os.ReadFile(filepath.Join(out, "seller", "repositoryA.ts")); err != nil || string(b) != "r\n" {
		t.Fatalf("written: %q %v", b, err)
	}
	if code, _, _ := run(t, env, "", "build", "--view", "evil", "--out", out); code != 2 {
		t.Fatalf("outside --out: %d", code)
	}
	if code, _, _ := run(t, env, "", "build"); code != 2 {
		t.Fatal("build needs --out or --write")
	}
	if code, stdout, _ := run(t, env, "", "read", "--stage", "dev", "--compact"); code != 0 || stdout != `{"stage":"dev","mappings":[]}`+"\n" {
		t.Fatalf("read: %d %s", code, stdout)
	}
}
