package admin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// a call of a tool the fake MCP of management received
type toolCall struct {
	name string
	args map[string]any
}

// fakeMCP is the MCP of management as the gateway answers it: tools/list, and tools/call of the tools given (a value
// is its result; a map with "isError" the structuredContent of a failure). Without writes, the tools that write are
// unknown, as without mcp.adminWrites. A session is required, as in /admin.
func fakeMCP(t *testing.T, writes bool, tools map[string]any) (*httptest.Server, *[]toolCall, *[]string) {
	t.Helper()
	calls := &[]toolCall{}
	methods := &[]string{}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /admin/mcp", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get(SessionHeader) != "tok" {
			w.WriteHeader(401)
			_, _ = w.Write([]byte(`{"error":"SessionRequiredError","message":"management needs a session"}`))
			return
		}
		var message struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
			Params struct {
				Name      string         `json:"name"`
				Arguments map[string]any `json:"arguments"`
			} `json:"params"`
		}
		if err := json.NewDecoder(r.Body).Decode(&message); err != nil {
			t.Errorf("not JSON-RPC: %v", err)
		}
		*methods = append(*methods, message.Method)
		answer := func(result any) {
			_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": message.ID, "result": result})
		}
		switch message.Method {
		case "tools/list":
			list := []map[string]any{{"name": "admin_me", "title": "Who am I", "description": "Who the credential is", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{}}}}
			if writes {
				list = append(list, map[string]any{"name": "admin_schema_put", "description": "Writes the schema", "inputSchema": map[string]any{"type": "object", "required": []string{"text"}}})
			}
			answer(map[string]any{"tools": list})
		case "tools/call":
			name := message.Params.Name
			*calls = append(*calls, toolCall{name, message.Params.Arguments})
			if !writes && (name == "admin_schema_put" || name == "admin_command_run") {
				_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": message.ID, "error": map[string]any{"code": -32602,
					"message": `unknown tool "` + name + `" (the tools that write need mcp.adminWrites)`}})
				return
			}
			value, ok := tools[name]
			if !ok {
				_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": message.ID, "error": map[string]any{"code": -32602, "message": `unknown tool "` + name + `"`}})
				return
			}
			if failure, ok := value.(map[string]any); ok && failure["isError"] == true {
				delete(failure, "isError")
				answer(map[string]any{"content": []map[string]any{{"type": "text", "text": failure["error"].(string) + ": " + failure["message"].(string)}}, "structuredContent": failure, "isError": true})
				return
			}
			text, _ := json.Marshal(value)
			result := map[string]any{"content": []map[string]any{{"type": "text", "text": string(text)}}, "isError": false}
			if _, isObject := value.(map[string]any); isObject {
				result["structuredContent"] = value
			}
			answer(result)
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": message.ID, "error": map[string]any{"code": -32601, "message": "not found"}})
		}
	})
	mux.HandleFunc("GET /sessions", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`[{"id":"s1"}]`))
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server, calls, methods
}

func TestMCPMethods(t *testing.T) {
	ctx := context.Background()
	server, calls, methods := fakeMCP(t, true, map[string]any{
		"admin_me":               map[string]any{"name": "modeler"},
		"admin_workspaces":       []any{map[string]any{"path": "shop"}},
		"admin_schema_get":       map[string]any{"text": "a: 1\n", "version": "v1"},
		"admin_schema_put":       map[string]any{"version": "v2"},
		"admin_schema_patch":     map[string]any{"version": "v3"},
		"admin_variables_set":    map[string]any{"variables": []any{}},
		"admin_command_preview":  map[string]any{"previewId": "p1", "command": "push", "stage": "dev"},
		"admin_command_run":      map[string]any{"id": "j1", "schema": "shop", "command": "push", "status": "done"},
		"admin_jobs":             []any{map[string]any{"id": "j1", "status": "done"}},
		"admin_job":              map[string]any{"id": "j1", "status": "done", "result": []any{1}},
		"admin_build":            map[string]any{"language": "go", "base": "domain", "files": []any{map[string]any{"path": "domain/model.go", "bytes": 3, "content": "x\n"}}},
		"admin_structure":        map[string]any{"stage": "dev"},
		"admin_workspace_remove": map[string]any{"trash": ".trash/shop"},
	})
	c, _ := New(server.URL, WithSession("tok"), WithTransport(MCP))
	last := func() toolCall { return (*calls)[len(*calls)-1] }
	expect := func(name string, args map[string]any) {
		t.Helper()
		got := last()
		if got.name != name || !reflect.DeepEqual(got.args, args) {
			t.Fatalf("%s %v, not %s %v", got.name, got.args, name, args)
		}
	}

	if me, err := c.Me(ctx); err != nil || string(me) != `{"name":"modeler"}` {
		t.Fatalf("me: %s %v", me, err)
	}
	expect("admin_me", map[string]any{})
	if list, err := c.Workspaces(ctx); err != nil || string(list) != `[{"path":"shop"}]` {
		t.Fatalf("workspaces: %s %v", list, err)
	}
	file, err := c.ReadSchema(ctx, "iot/v1")
	if err != nil || file.Text != "a: 1\n" || file.Version != "v1" {
		t.Fatalf("read: %+v %v", file, err)
	}
	expect("admin_schema_get", map[string]any{"schema": "iot/v1"})
	if v, err := c.WriteSchema(ctx, "shop", "a: 2\n", "v1"); err != nil || v != "v2" {
		t.Fatalf("write: %s %v", v, err)
	}
	expect("admin_schema_put", map[string]any{"schema": "shop", "text": "a: 2\n", "version": "v1"})
	if _, err := c.PatchSchema(ctx, "", Patch{Op: "remove", At: []string{"domain", "entities", "A"}}); err != nil {
		t.Fatal(err)
	}
	expect("admin_schema_patch", map[string]any{"schema": "", "op": "remove", "at": []any{"domain", "entities", "A"}})
	if _, err := c.SetVariables(ctx, "shop", map[string]string{"A": "1"}, nil); err != nil {
		t.Fatal(err)
	}
	expect("admin_variables_set", map[string]any{"schema": "shop", "set": map[string]any{"A": "1"}, "remove": []any{}})
	trash, err := c.RemoveWorkspace(ctx, "shop", "shop")
	if err != nil || trash != ".trash/shop" {
		t.Fatalf("remove: %s %v", trash, err)
	}
	expect("admin_workspace_remove", map[string]any{"schema": "shop", "confirm": "shop"})

	// Command: the preview, the run (done at once) over MCP
	job, err := c.Command(ctx, "shop", "push", CommandRequest{Stage: "dev"}, RunRequest{AllowDestructive: true})
	if err != nil || job.ID != "j1" || job.Status != "done" {
		t.Fatalf("command: %+v %v", job, err)
	}
	expect("admin_command_run", map[string]any{"schema": "shop", "command": "push", "previewId": "p1", "allowDestructive": true})
	if (*calls)[len(*calls)-2].name != "admin_command_preview" || !reflect.DeepEqual((*calls)[len(*calls)-2].args, map[string]any{"schema": "shop", "command": "push", "stage": "dev"}) {
		t.Fatalf("preview: %+v", (*calls)[len(*calls)-2])
	}
	if jobs, err := c.Jobs(ctx, "shop"); err != nil || len(jobs) != 1 || jobs[0].ID != "j1" {
		t.Fatalf("jobs: %+v %v", jobs, err)
	}
	if one, err := c.Job(ctx, "shop", "j1"); err != nil || string(one.Result) != "[1]" {
		t.Fatalf("job: %+v %v", one, err)
	}
	expect("admin_job", map[string]any{"schema": "shop", "id": "j1"})

	// the tool always answers the text of the files: REST only with Content
	built, err := c.Build(ctx, "shop", BuildRequest{Language: "go"})
	if err != nil || built.Files[0].Path != "domain/model.go" || built.Files[0].Content != "" {
		t.Fatalf("build: %+v %v", built, err)
	}
	expect("admin_build", map[string]any{"schema": "shop", "language": "go"})
	if built, _ := c.Build(ctx, "shop", BuildRequest{Language: "go", Content: true}); built.Files[0].Content != "x\n" {
		t.Fatalf("build with content: %+v", built)
	}
	if out, err := c.Structure(ctx, "shop", "main", "dev"); err != nil || string(out) != `{"stage":"dev"}` {
		t.Fatalf("structure: %s %v", out, err)
	}
	expect("admin_structure", map[string]any{"schema": "shop", "source": "main", "stage": "dev"})

	// the sessions stay on REST; no initialize before the calls (the MCP of management is stateless)
	if list, err := c.Sessions(ctx, false); err != nil || string(list) != `[{"id":"s1"}]` {
		t.Fatalf("sessions: %s %v", list, err)
	}
	for _, method := range *methods {
		if method != "tools/call" {
			t.Fatalf("a request that is not tools/call: %s", method)
		}
	}
}

func TestMCPErrors(t *testing.T) {
	ctx := context.Background()
	server, _, _ := fakeMCP(t, false, map[string]any{
		"admin_schema_get": map[string]any{"isError": true, "error": "NotFoundError", "status": 404, "message": "no schema nope"},
		"admin_schema_patch": map[string]any{"isError": true, "error": "PreconditionFailedError", "status": 412, "message": "changed",
			"details": map[string]any{"version": "v2"}},
	})
	c, _ := New(server.URL, WithSession("tok"), WithTransport(MCP))
	var gw *gateway.Error
	_, err := c.ReadSchema(ctx, "nope")
	if !errors.As(err, &gw) || gw.Code != gateway.CodeNotFound || gw.Name != "NotFoundError" || gw.Message != "no schema nope" || gw.Operation != "readSchema" {
		t.Fatalf("not found: %+v", err)
	}
	_, err = c.PatchSchema(ctx, "shop", Patch{Op: "remove", At: []string{"a"}})
	if !errors.As(err, &gw) || gw.Code != gateway.CodeConflict || gw.Status != 412 || string(gw.Details) != `{"version":"v2"}` {
		t.Fatalf("412: %+v", err)
	}
	// a tool that writes, without mcp.adminWrites
	_, err = c.WriteSchema(ctx, "shop", "a: 1\n", "v1")
	if !errors.As(err, &gw) || gw.Code != gateway.CodeForbidden || !strings.Contains(gw.Message, "mcp.adminWrites") || gw.Transport != gateway.TransportMCPHTTP {
		t.Fatalf("writes: %+v", err)
	}
	if _, err := c.Run(ctx, "shop", "push", RunRequest{PreviewID: "p1"}); !gateway.IsCode(err, gateway.CodeForbidden) {
		t.Fatalf("run without writes: %v", err)
	}
	// a tool the gateway doesn't have
	if _, err := c.CallTool(ctx, "admin_nope", nil); !gateway.IsCode(err, gateway.CodeNotFound) {
		t.Fatalf("unknown tool: %v", err)
	}
	// an operation without a tool
	err = c.send(ctx, "history", route{method: http.MethodGet, path: "/admin/workspaces/shop/history"}, nil)
	if !errors.As(err, &gw) || gw.Code != gateway.CodeUnsupported || gw.Message != "history is not available on mcp: the MCP of management has no tool for it" {
		t.Fatalf("unsupported: %+v", err)
	}
	// without a session: the 401 of /admin
	other, _ := New(server.URL, WithTransport(MCP))
	if _, err := other.Me(ctx); !errors.As(err, &gw) || gw.Code != gateway.CodeUnauthorized || gw.Transport != gateway.TransportMCPHTTP {
		t.Fatalf("no session: %+v", err)
	}
	if _, err := New(server.URL, WithTransport("grpc")); !gateway.IsCode(err, gateway.CodeInvalid) {
		t.Fatalf("a transport that is not: %v", err)
	}
}

func TestMCPTools(t *testing.T) {
	ctx := context.Background()
	server, calls, _ := fakeMCP(t, true, map[string]any{"admin_expressions": map[string]any{"functions": []any{"now"}}})
	// on REST too: Tools and CallTool always go to /admin/mcp
	c, _ := New(server.URL, WithSession("tok"))
	tools, err := c.Tools(ctx)
	if err != nil || len(tools) != 2 || tools[0].Name != "admin_me" || tools[0].Title != "Who am I" || tools[1].Name != "admin_schema_put" ||
		!strings.Contains(string(tools[1].InputSchema), `"required":["text"]`) {
		t.Fatalf("tools: %+v %v", tools, err)
	}
	out, err := c.CallTool(ctx, "admin_expressions", map[string]any{"x": 1})
	if err != nil || string(out) != `{"functions":["now"]}` {
		t.Fatalf("call: %s %v", out, err)
	}
	if got := (*calls)[0]; got.name != "admin_expressions" || got.args["x"] != float64(1) {
		t.Fatalf("args: %+v", got)
	}
}
