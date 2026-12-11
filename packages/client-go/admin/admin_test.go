package admin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// a management with one user (modeler / pass) and its sessions
func fakeManagement(t *testing.T) *httptest.Server {
	t.Helper()
	sessions := map[string]bool{}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /sessions", func(w http.ResponseWriter, r *http.Request) {
		user, pass, ok := r.BasicAuth()
		if (!ok || user != "modeler" || pass != "pass") && r.Header.Get("X-Api-Key") != "key" {
			w.WriteHeader(401)
			_, _ = w.Write([]byte(`{"error":"UnauthorizedError","message":"a valid credential is required"}`))
			return
		}
		var body struct {
			Client ClientInfo `json:"client"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.Client.App != "test" {
			t.Errorf("the client: %+v", body.Client)
		}
		sessions["tok"] = true
		w.WriteHeader(201)
		_, _ = w.Write([]byte(`{"id":"s1","token":"tok","credential":"modeler","permissions":["session.admin"],"idleTimeoutMs":1800000}`))
	})
	withSession := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if !sessions[r.Header.Get(SessionHeader)] {
				w.WriteHeader(401)
				_, _ = w.Write([]byte(`{"error":"SessionRequiredError","message":"management needs a session"}`))
				return
			}
			next(w, r)
		}
	}
	mux.HandleFunc("GET /admin/me", withSession(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"name":"modeler"}`))
	}))
	mux.HandleFunc("GET /sessions", withSession(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("all") != "true" {
			t.Errorf("all: %s", r.URL.RawQuery)
		}
		_, _ = w.Write([]byte(`[{"id":"s1","current":true}]`))
	}))
	mux.HandleFunc("DELETE /sessions", withSession(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("credential") != "ana" || r.URL.Query().Get("except") != "current" {
			t.Errorf("revoke: %s", r.URL.RawQuery)
		}
		_, _ = w.Write([]byte(`{"revoked":2}`))
	}))
	mux.HandleFunc("DELETE /sessions/current", withSession(func(w http.ResponseWriter, r *http.Request) {
		delete(sessions, r.Header.Get(SessionHeader))
		w.WriteHeader(204)
	}))
	mux.HandleFunc("GET /admin/workspaces/{path}/commands", withSession(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(501)
		_, _ = w.Write([]byte(`{"error":"NotImplementedError","message":"not done yet"}`))
	}))
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server
}

func TestSessions(t *testing.T) {
	ctx := context.Background()
	server := fakeManagement(t)
	c, err := New(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Me(ctx); !gateway.IsCode(err, gateway.CodeUnauthorized) {
		t.Fatalf("without a session: %v", err)
	}
	if _, err := c.Login(ctx, Basic("modeler", "bad"), ClientInfo{App: "test"}); !gateway.IsCode(err, gateway.CodeUnauthorized) {
		t.Fatalf("a wrong password: %v", err)
	}
	login, err := c.Login(ctx, Basic("modeler", "pass"), ClientInfo{App: "test"})
	if err != nil || login.Token != "tok" || c.Session() != "tok" {
		t.Fatalf("login: %+v %v", login, err)
	}
	me, err := c.Me(ctx)
	if err != nil || string(me) != `{"name":"modeler"}` {
		t.Fatalf("me: %s %v", me, err)
	}
	if list, err := c.Sessions(ctx, true); err != nil || string(list) != `[{"id":"s1","current":true}]` {
		t.Fatalf("sessions: %s %v", list, err)
	}
	if n, err := c.RevokeCredential(ctx, "ana", true); err != nil || n != 2 {
		t.Fatalf("revoke: %d %v", n, err)
	}
	err = c.Do(ctx, "GET", "/admin/workspaces/northwind/commands", nil, nil)
	var gw *gateway.Error
	if !errors.As(err, &gw) || gw.Code != gateway.CodeUnsupported || gw.Name != "NotImplementedError" || gw.Status != 501 {
		t.Fatalf("a route not done: %v", err)
	}
	if err := c.Logout(ctx); err != nil || c.Session() != "" {
		t.Fatalf("logout: %v", err)
	}
	// a session already open, by its token
	other, _ := New(server.URL, WithSession("tok"))
	if _, err := other.Me(ctx); !gateway.IsCode(err, gateway.CodeUnauthorized) {
		t.Fatalf("after logout: %v", err)
	}
	if _, err := c.Login(ctx, APIKey("key", ""), ClientInfo{App: "test"}); err != nil {
		t.Fatalf("login with a key: %v", err)
	}
}

func TestURL(t *testing.T) {
	for _, bad := range []string{"ws://host:1", "host:1", "http://user:pass@host:1", "http://host:1?apiKey=x"} {
		if _, err := New(bad); !gateway.IsCode(err, gateway.CodeInvalid) {
			t.Errorf("%s: %v", bad, err)
		}
	}
	if _, err := New("http://localhost:9090/admin-base/"); err != nil {
		t.Error(err)
	}
}

func TestNoConnection(t *testing.T) {
	c, _ := New("http://127.0.0.1:1")
	if _, err := c.Login(context.Background(), Bearer("x"), ClientInfo{}); !gateway.IsCode(err, gateway.CodeTransport) {
		t.Fatalf("refused: %v", err)
	}
}

func TestWorkspaces(t *testing.T) {
	ctx := context.Background()
	mux := http.NewServeMux()
	mux.HandleFunc("PUT /admin/workspaces/{schema}/schema", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("schema") != "iot/v1" {
			t.Errorf("the route: %q", r.PathValue("schema"))
		}
		w.WriteHeader(412)
		_, _ = w.Write([]byte(`{"error":"PreconditionFailedError","message":"changed","details":{"version":"v2","text":"a: 2\n"}}`))
	})
	mux.HandleFunc("PATCH /admin/workspaces/~/schema", func(w http.ResponseWriter, r *http.Request) {
		var p Patch
		_ = json.NewDecoder(r.Body).Decode(&p)
		_, _ = w.Write([]byte(`{"version":"v3","op":"` + p.Op + `"}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	c, _ := New(server.URL, WithSession("tok"))
	_, err := c.WriteSchema(ctx, "iot/v1", "a: 1\n", "v1")
	var gw *gateway.Error
	if !errors.As(err, &gw) || gw.Status != 412 || string(gw.Details) != `{"version":"v2","text":"a: 2\n"}` {
		t.Fatalf("412: %v %s", err, gw.Details)
	}
	out, err := c.PatchSchema(ctx, "", Patch{Op: "remove", At: []string{"domain", "entities", "A"}})
	if err != nil || string(out) != `{"version":"v3","op":"remove"}` {
		t.Fatalf("patch: %s %v", out, err)
	}
}

func TestCommands(t *testing.T) {
	ctx := context.Background()
	mux := http.NewServeMux()
	asked := 0
	mux.HandleFunc("POST /admin/workspaces/shop/commands/push/preview", func(w http.ResponseWriter, r *http.Request) {
		var req CommandRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		_, _ = w.Write([]byte(`{"previewId":"p1","command":"push","stage":"` + req.Stage + `","sentences":[]}`))
	})
	mux.HandleFunc("POST /admin/workspaces/shop/commands/push", func(w http.ResponseWriter, r *http.Request) {
		var req RunRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		if req.PreviewID != "p1" {
			w.WriteHeader(409)
			_, _ = w.Write([]byte(`{"error":"PreviewRequiredError","message":"preview"}`))
			return
		}
		w.WriteHeader(202)
		_, _ = w.Write([]byte(`{"id":"j1","schema":"shop","command":"push","status":"running"}`))
	})
	mux.HandleFunc("POST /admin/workspaces/shop/commands/version", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"version":"9.1.0","schema":"shop"}`))
	})
	mux.HandleFunc("GET /admin/workspaces/shop/jobs/j1", func(w http.ResponseWriter, r *http.Request) {
		asked++
		status := "running"
		if asked > 1 {
			status = "done"
		}
		_, _ = w.Write([]byte(`{"id":"j1","command":"push","status":"` + status + `","result":[1]}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	c, _ := New(server.URL, WithSession("tok"))
	if _, err := c.Run(ctx, "shop", "push", RunRequest{}); !gateway.IsCode(err, gateway.CodeConflict) {
		t.Fatalf("without preview: %v", err)
	}
	p, err := c.Preview(ctx, "shop", "push", CommandRequest{Stage: "dev"})
	if err != nil || p.PreviewID != "p1" || p.Stage != "dev" || len(p.Raw) == 0 {
		t.Fatalf("preview: %+v %v", p, err)
	}
	job, err := c.Run(ctx, "shop", "push", RunRequest{PreviewID: p.PreviewID})
	if err != nil || job.ID != "j1" || !job.Running() {
		t.Fatalf("run: %+v %v", job, err)
	}
	job, err = c.WaitJob(ctx, "shop", job.ID, time.Millisecond)
	if err != nil || job.Status != "done" || string(job.Result) != "[1]" || asked != 2 {
		t.Fatalf("wait: %+v %v", job, err)
	}
	v, err := c.Run(ctx, "shop", "version", RunRequest{})
	if err != nil || v.ID != "" || string(v.Result) != `{"version":"9.1.0","schema":"shop"}` {
		t.Fatalf("version: %+v %v", v, err)
	}
	// Command: the preview, the run and the wait in one call
	asked = 0
	job, err = c.Command(ctx, "shop", "push", CommandRequest{Stage: "dev"}, RunRequest{})
	if err != nil || job.Status != "done" || asked != 2 {
		t.Fatalf("command: %+v %v", job, err)
	}
	mux.HandleFunc("POST /admin/workspaces/shop/commands/fetch", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"id":"j2","schema":"shop","command":"fetch","status":"failed","error":{"name":"SchemaError","message":"no source","status":400}}`))
	})
	if _, err := c.Command(ctx, "shop", "fetch", CommandRequest{}, RunRequest{}); !gateway.IsCode(err, gateway.CodeInvalid) || err.Error() == "" {
		t.Fatalf("failed: %v", err)
	}
}

func TestCode(t *testing.T) {
	ctx := context.Background()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /admin/workspaces/shop/build", func(w http.ResponseWriter, r *http.Request) {
		var req map[string]any
		_ = json.NewDecoder(r.Body).Decode(&req)
		if req["model"] != false || req["content"] != true {
			t.Errorf("build: %v", req)
		}
		_, _ = w.Write([]byte(`{"language":"node","base":"src/node/domain","files":[{"path":"src/node/domain/repositoryA.ts","bytes":3,"content":"x\n"}]}`))
	})
	mux.HandleFunc("GET /admin/workspaces/shop/sources/main/structure", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"stage":"` + r.URL.Query().Get("stage") + `"}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	c, _ := New(server.URL, WithSession("tok"))
	no := false
	built, err := c.Build(ctx, "shop", BuildRequest{Model: &no, Content: true})
	if err != nil || built.Base != "src/node/domain" || built.Files[0].Content != "x\n" {
		t.Fatalf("build: %+v %v", built, err)
	}
	if out, err := c.Structure(ctx, "shop", "main", "dev"); err != nil || string(out) != `{"stage":"dev"}` {
		t.Fatalf("structure: %s %v", out, err)
	}
}
