package admin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// The MCP of management (POST {basePath}/admin/mcp, gateway in Rust ≥ 9.x): each endpoint of /admin is a tool
// (admin_me, admin_schema_get, admin_command_preview, …), with the same permissions as REST. It is stateless: a
// tools/call needs no initialize before it. The tools that write (admin_workspace_create, admin_workspace_remove,
// admin_schema_put, admin_schema_patch, admin_variables_set, admin_command_run, admin_connection_test, and
// admin_build with Write) are there only when the gateway has mcp.adminWrites: true.

// Transport is how the administration goes: REST (the default) or MCP
type Transport string

const (
	// REST is the API of /admin/…
	REST Transport = "rest"
	// MCP is the MCP of management, /admin/mcp: every method with a tool calls it, with the same answer as REST. The
	// sessions (Login, Logout, Current, Sessions, Revoke, RevokeCredential) and Do stay on REST.
	MCP Transport = "mcp"
)

// WithTransport is how the administration goes: REST (default) or MCP
func WithTransport(transport Transport) Option { return func(c *Client) { c.transport = transport } }

// mcpPath is where the MCP of management answers, under the base
const mcpPath = "/admin/mcp"

// route is an operation of the administration: its request of REST and its tool of MCP ("" none)
type route struct {
	method, path string
	body         any
	tool         string
	args         map[string]any
}

// send is an operation of the administration over the transport of the client: the JSON it answers in out
func (c *Client) send(ctx context.Context, operation string, r route, out any) error {
	if c.transport != MCP {
		return c.do(ctx, operation, r.method, r.path, r.body, nil, out)
	}
	if r.tool == "" {
		return &gateway.Error{Code: gateway.CodeUnsupported, Message: operation + " is not available on mcp: the MCP of management has no tool for it",
			Transport: gateway.TransportMCPHTTP, Operation: operation}
	}
	value, err := c.callTool(ctx, operation, r.tool, r.args)
	if err != nil {
		return err
	}
	if out == nil || string(value) == "null" {
		return nil
	}
	if err := json.Unmarshal(value, out); err != nil {
		return &gateway.Error{Code: gateway.CodeTransport, Message: r.tool + " answered something that is not what " + operation + " answers: " + err.Error(),
			Transport: gateway.TransportMCPHTTP, Operation: operation}
	}
	return nil
}

// argsOf are the fields of a body as the arguments of a tool, with extra (the schema, the command) on them
func argsOf(body any, extra map[string]any) map[string]any {
	args := map[string]any{}
	if text, err := json.Marshal(body); err == nil {
		_ = json.Unmarshal(text, &args)
	}
	for name, value := range extra {
		args[name] = value
	}
	return args
}

// Tool is a tool of the MCP of management: its name, what it does, its arguments (a JSON Schema) and its hints
// (readOnlyHint, destructiveHint, …)
type Tool struct {
	Name        string          `json:"name"`
	Title       string          `json:"title,omitempty"`
	Description string          `json:"description,omitempty"`
	InputSchema json.RawMessage `json:"inputSchema,omitempty"`
	Annotations json.RawMessage `json:"annotations,omitempty"`
}

// Tools are the tools of the MCP of management the gateway offers (those that write only with mcp.adminWrites), on
// either transport
func (c *Client) Tools(ctx context.Context) ([]Tool, error) {
	result, err := c.rpc(ctx, "tools", "tools/list", map[string]any{})
	if err != nil {
		return nil, err
	}
	var list struct {
		Tools []Tool `json:"tools"`
	}
	if err := json.Unmarshal(result, &list); err != nil {
		return nil, &gateway.Error{Code: gateway.CodeTransport, Message: "the answer of tools/list is not a list of tools", Transport: gateway.TransportMCPHTTP, Operation: "tools"}
	}
	return list.Tools, nil
}

// CallTool calls a tool of the MCP of management by its name, on either transport: the JSON of its result ("null"
// without one), or the *gateway.Error of its failure (a write tool the gateway doesn't offer without mcp.adminWrites
// is CodeForbidden)
func (c *Client) CallTool(ctx context.Context, name string, args map[string]any) (json.RawMessage, error) {
	return c.callTool(ctx, name, name, args)
}

func (c *Client) callTool(ctx context.Context, operation, name string, args map[string]any) (json.RawMessage, error) {
	if args == nil {
		args = map[string]any{}
	}
	result, err := c.rpc(ctx, operation, "tools/call", map[string]any{"name": name, "arguments": args})
	if err != nil {
		return nil, err
	}
	value, err := gateway.ToolResult(gateway.TransportMCPHTTP, result)
	if err != nil {
		var e *gateway.Error
		if errors.As(err, &e) {
			e.Operation = operation
		}
		return nil, err
	}
	return value, nil
}

// rpc sends one request of JSON-RPC to the MCP of management, with the session (or the headers) of the client: its
// result, or the *gateway.Error of its error
func (c *Client) rpc(ctx context.Context, operation, method string, params any) (json.RawMessage, error) {
	request := map[string]any{"jsonrpc": "2.0", "id": c.next.Add(1), "method": method, "params": params}
	var message struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := c.do(ctx, operation, http.MethodPost, mcpPath, request, nil, &message); err != nil {
		var e *gateway.Error
		if errors.As(err, &e) {
			e.Transport = gateway.TransportMCPHTTP
		}
		return nil, err
	}
	if message.Error != nil {
		return nil, mcpError(operation, message.Error.Code, message.Error.Message)
	}
	if len(message.Result) == 0 {
		return nil, &gateway.Error{Code: gateway.CodeTransport, Message: "POST " + mcpPath + " answered without a result", Transport: gateway.TransportMCPHTTP, Operation: operation}
	}
	return message.Result, nil
}

// mcpError is a JSON-RPC error of the MCP of management: a tool that writes without mcp.adminWrites is forbidden, any
// other unknown tool not found, the rest as the data client maps them
func mcpError(operation string, code int, message string) *gateway.Error {
	e := gateway.RPCError(gateway.TransportMCPHTTP, code, message)
	e.Operation = operation
	switch {
	case strings.Contains(message, "mcp.adminWrites"):
		e.Code, e.Status = gateway.CodeForbidden, http.StatusForbidden
		e.Message = operation + " needs mcp.adminWrites: true in the gateway to go over the MCP of management (" + message + ")"
	case code == -32602 && strings.HasPrefix(message, "unknown tool"):
		e.Code, e.Status = gateway.CodeNotFound, http.StatusNotFound
	}
	return e
}
