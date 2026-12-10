package cli

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// fakeManagement answers the sessions of management: user modeler / pass, or the key "key"
type fakeManagement struct {
	*httptest.Server
	mu       sync.Mutex
	sessions map[string]string
	logins   int
}

func newFakeManagement(t *testing.T) *fakeManagement {
	f := &fakeManagement{sessions: map[string]string{}}
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if r.Method == "POST" && r.URL.Path == "/sessions" {
			user, pass, ok := r.BasicAuth()
			credential := ""
			switch {
			case ok && user == "modeler" && pass == "pass":
				credential = "modeler"
			case r.Header.Get("X-Api-Key") == "key":
				credential = "ci"
			default:
				w.WriteHeader(401)
				_, _ = io.WriteString(w, `{"error":"UnauthorizedError","message":"a valid credential is required"}`)
				return
			}
			f.logins++
			token := "tok-" + credential
			f.sessions[token] = credential
			w.WriteHeader(201)
			_, _ = io.WriteString(w, `{"id":"id-`+credential+`","token":"`+token+`","credential":"`+credential+`","expiresAt":"2026-12-11T00:00:00.000Z"}`)
			return
		}
		credential, ok := f.sessions[r.Header.Get("X-Data-Gateway-Session")]
		if !ok {
			w.WriteHeader(401)
			_, _ = io.WriteString(w, `{"error":"SessionRevokedError","message":"the session was revoked"}`)
			return
		}
		switch r.Method + " " + r.URL.Path {
		case "GET /admin/me":
			_, _ = io.WriteString(w, `{"name":"`+credential+`"}`)
		case "GET /sessions":
			_, _ = io.WriteString(w, `[{"id":"id-`+credential+`","credential":"`+credential+`","all":`+map[bool]string{true: "true", false: "false"}[r.URL.Query().Get("all") == "true"]+`}]`)
		case "GET /sessions/current":
			_, _ = io.WriteString(w, `{"id":"id-`+credential+`","credential":"`+credential+`"}`)
		case "DELETE /sessions/current":
			delete(f.sessions, r.Header.Get("X-Data-Gateway-Session"))
			w.WriteHeader(204)
		case "DELETE /sessions":
			n := 0
			for token, c := range f.sessions {
				if c == r.URL.Query().Get("credential") {
					delete(f.sessions, token)
					n++
				}
			}
			_, _ = io.WriteString(w, `{"revoked":`+string(rune('0'+n))+`}`)
		case "DELETE /sessions/id-other":
			w.WriteHeader(204)
		default:
			w.WriteHeader(404)
			_, _ = io.WriteString(w, `{"error":"NotFoundError","message":"no route"}`)
		}
	}))
	t.Cleanup(f.Close)
	return f
}

func TestLoginLogout(t *testing.T) {
	f := newFakeManagement(t)
	dir := t.TempDir()
	env := map[string]string{"DGW_CONFIG": filepath.Join(dir, "config.yaml"), "DATA_GATEWAY_ADMIN_URL": f.URL + "/"}
	if code, _, errText := run(t, env, "", "session", "list"); code != 2 || !strings.Contains(errText, "dgw login") {
		t.Fatalf("without a session: %d %s", code, errText)
	}
	if code, _, errText := run(t, env, "", "login", "--user", "modeler"); code != 2 || !strings.Contains(errText, "--password-stdin") {
		t.Fatalf("no terminal: %d %s", code, errText)
	}
	if code, _, errText := run(t, env, "bad\n", "login", "--user", "modeler", "--password-stdin"); code != 1 || !strings.Contains(errText, "UnauthorizedError") {
		t.Fatalf("a wrong password: %d %s", code, errText)
	}
	if code, _, errText := run(t, env, "pass\n", "login", "--user", "modeler", "--password-stdin"); code != 0 || !strings.Contains(errText, "as modeler") {
		t.Fatalf("login: %d %s", code, errText)
	}
	file := filepath.Join(dir, "sessions.yaml")
	info, err := os.Stat(file)
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("sessions.yaml: %v %v", info, err)
	}
	text, _ := os.ReadFile(file)
	if !strings.Contains(string(text), "tok-modeler") || strings.Contains(string(text), "pass") {
		t.Fatalf("only the token is kept: %s", text)
	}
	if code, out, _ := run(t, env, "", "whoami", "--compact"); code != 0 || out != `{"name":"modeler"}`+"\n" {
		t.Fatalf("whoami: %d %q", code, out)
	}
	if code, out, _ := run(t, env, "", "session", "list", "--all", "--compact"); code != 0 || !strings.Contains(out, `"all":true`) {
		t.Fatalf("session list --all: %d %q", code, out)
	}
	if code, _, _ := run(t, env, "", "session", "revoke", "id-other"); code != 0 {
		t.Fatalf("session revoke: %d", code)
	}
	if code, _, errText := run(t, env, "", "logout"); code != 0 || !strings.Contains(errText, "logged out") {
		t.Fatalf("logout: %d %s", code, errText)
	}
	if text, _ := os.ReadFile(file); strings.Contains(string(text), "tok-modeler") {
		t.Fatalf("the token is forgotten: %s", text)
	}
	if code, _, _ := run(t, env, "", "logout"); code != 2 {
		t.Fatalf("logout without a session: %d", code)
	}
	// a session revoked in the gateway: dgw forgets it
	_, _, _ = run(t, env, "pass\n", "login", "--user", "modeler", "--password-stdin")
	f.mu.Lock()
	delete(f.sessions, "tok-modeler")
	f.mu.Unlock()
	if code, _, errText := run(t, env, "", "whoami"); code != 1 || !strings.Contains(errText, "SessionRevokedError") {
		t.Fatalf("revoked: %d %s", code, errText)
	}
	if text, _ := os.ReadFile(file); strings.Contains(string(text), "tok-modeler") {
		t.Fatalf("a revoked session is forgotten: %s", text)
	}
	// logout --all: every session of the credential
	_, _, _ = run(t, env, "pass\n", "login", "--user", "modeler", "--password-stdin")
	if code, _, _ := run(t, env, "", "logout", "--all"); code != 0 || len(f.sessions) != 0 {
		t.Fatalf("logout --all: %d %v", code, f.sessions)
	}
}

func TestImplicitSession(t *testing.T) {
	f := newFakeManagement(t)
	// a pipeline: the API key opens a session for the run, closed at its end
	env := map[string]string{"DATA_GATEWAY_ADMIN_URL": f.URL, "DATA_GATEWAY_API_KEY": "key"}
	if code, out, _ := run(t, env, "", "whoami", "--compact"); code != 0 || out != `{"name":"ci"}`+"\n" {
		t.Fatalf("whoami: %d %q", code, out)
	}
	if f.logins != 1 || len(f.sessions) != 0 {
		t.Fatalf("one session, closed: %d %v", f.logins, f.sessions)
	}
	// a session given by its token
	f.sessions["given"] = "ana"
	env = map[string]string{"DATA_GATEWAY_ADMIN_URL": f.URL, "DATA_GATEWAY_SESSION": "given"}
	if code, out, _ := run(t, env, "", "session", "current", "--compact"); code != 0 || !strings.Contains(out, `"credential":"ana"`) {
		t.Fatalf("session current: %d %q", code, out)
	}
	if _, ok := f.sessions["given"]; !ok || f.logins != 1 {
		t.Fatal("a session given is not closed by the command")
	}
}

func TestProfileAdmin(t *testing.T) {
	f := newFakeManagement(t)
	env := map[string]string{"DGW_CONFIG": filepath.Join(t.TempDir(), "config.yaml")}
	if code, _, _ := run(t, env, "", "profile", "set", "local", "--url", "http://x/northwind", "--admin-url", f.URL, "--user", "modeler"); code != 0 {
		t.Fatal("profile set")
	}
	if code, _, errText := run(t, env, "pass\n", "login", "--password-stdin"); code != 0 || !strings.Contains(errText, "as modeler") {
		t.Fatalf("login with the user of the profile: %d %s", code, errText)
	}
}
