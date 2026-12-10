package cli

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
		_, _ = w.Write([]byte(`{"id":"` + r.PathValue("id") + `","status":"done","result":` + result + `}`))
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
	code, out, errText := run(t, env, "", "push", "--yes", "--wait", "--allow-destructive", "--stage", "dev", "--compact")
	if code != 0 || out != `[{"description":"create table A"}]`+"\n" || !strings.Contains(errText, "waiting for j0") {
		t.Fatalf("wait: %d %q %s", code, out, errText)
	}
	if last := f.runs[len(f.runs)-1]; last["previewId"] != "p-push" || last["allowDestructive"] != true {
		t.Fatalf("run: %v", last)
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
	if code, out, _ := run(t, env, "", "fetch", "--source", "main"); code != 1 || !strings.Contains(out, `"B"`) {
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
