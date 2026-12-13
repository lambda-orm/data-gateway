// Package admin is the client of the transport management of a λORM Data Gateway: its sessions (the login with a
// credential gives a token, and every other request carries the token) and its administration (/admin). It is the
// API dgw uses; the other clients of the gateway don't have it.
//
//	c, _ := admin.New("https://admin.example.com")
//	login, err := c.Login(ctx, admin.Basic("modeler", password), admin.ClientInfo{App: "my-tool"})
//	me, err := c.Me(ctx)
//	err = c.Logout(ctx)
//
// WithTransport(admin.MCP) sends the administration through the MCP of management (/admin/mcp) instead of REST: each
// method with a tool calls it and answers the same; the sessions and Do stay on REST. Tools and CallTool reach any
// tool of that MCP on either transport.
//
// A failure is a *gateway.Error, the same as the operations of the data: branch on its Code.
package admin

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// SessionHeader is the header that carries the token of a session
const SessionHeader = "X-Data-Gateway-Session"

// Client is a connection to the transport management of a gateway; with a session after Login (or WithSession)
type Client struct {
	base    string
	http    *http.Client
	timeout time.Duration
	headers map[string]string
	session string
	// transport is how the administration goes: REST (/admin/…) or the MCP of management (/admin/mcp)
	transport Transport
	// next is the id of the next JSON-RPC request over MCP
	next atomic.Int64
}

// Option changes how a Client connects
type Option func(*Client)

// WithSession uses a session already open: its token
func WithSession(token string) Option { return func(c *Client) { c.session = token } }

// WithTimeout is how long each request can take (default gateway.DefaultTimeout)
func WithTimeout(timeout time.Duration) Option { return func(c *Client) { c.timeout = timeout } }

// WithHeader adds a header to every request
func WithHeader(name, value string) Option { return func(c *Client) { c.headers[name] = value } }

// WithHTTPClient uses that client of HTTP (its transport, its proxy, its certificates)
func WithHTTPClient(client *http.Client) Option { return func(c *Client) { c.http = client } }

// New is a client of the management of a gateway: its base URL (http(s)://host:port[/basePath]), without a credential
func New(baseURL string, options ...Option) (*Client, error) {
	parsed, err := url.Parse(baseURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return nil, &gateway.Error{Code: gateway.CodeInvalid, Message: "the URL of management is http(s)://host:port[/basePath], not " + baseURL, Transport: gateway.TransportHTTP}
	}
	if parsed.User != nil || parsed.RawQuery != "" {
		return nil, &gateway.Error{Code: gateway.CodeInvalid, Message: "a credential is never part of the URL of management", Transport: gateway.TransportHTTP}
	}
	c := &Client{base: strings.TrimRight(baseURL, "/"), http: http.DefaultClient, timeout: gateway.DefaultTimeout, headers: map[string]string{}, transport: REST}
	for _, option := range options {
		option(c)
	}
	if c.transport != REST && c.transport != MCP {
		return nil, &gateway.Error{Code: gateway.CodeInvalid, Message: "the transport of the administration is rest or mcp, not " + string(c.transport), Transport: gateway.TransportHTTP}
	}
	return c, nil
}

// Session is the token of the session of the client ("" before Login)
func (c *Client) Session() string { return c.session }

// Credential is how Login proves who it is: Basic, APIKey or Bearer
type Credential struct {
	header, value string
}

// Basic is a user and its password (Authorization: Basic)
func Basic(user, password string) Credential {
	return Credential{"Authorization", "Basic " + base64.StdEncoding.EncodeToString([]byte(user+":"+password))}
}

// APIKey is an API key, in X-Api-Key or the header given
func APIKey(key, header string) Credential {
	if header == "" {
		header = "X-Api-Key"
	}
	return Credential{header, key}
}

// Bearer is a token (a JWT, or a key the gateway takes as Bearer)
func Bearer(token string) Credential { return Credential{"Authorization", "Bearer " + token} }

// ClientInfo is what the session tells of who opened it (the IDE lists it): its application, version and kind
type ClientInfo struct {
	App     string `json:"app,omitempty"`
	Version string `json:"version,omitempty"`
	Kind    string `json:"kind,omitempty"`
}

// Login is a session just opened: its token is secret (the gateway keeps only its hash)
type Login struct {
	ID            string   `json:"id"`
	Token         string   `json:"token"`
	Credential    string   `json:"credential"`
	Permissions   []string `json:"permissions"`
	CreatedAt     string   `json:"createdAt"`
	ExpiresAt     string   `json:"expiresAt"`
	IdleTimeoutMs int64    `json:"idleTimeoutMs"`
}

// Login opens a session with a credential; the client keeps its token for the requests that follow
func (c *Client) Login(ctx context.Context, credential Credential, info ClientInfo) (*Login, error) {
	var login Login
	if err := c.do(ctx, "login", http.MethodPost, "/sessions", map[string]any{"client": info}, &credential, &login); err != nil {
		return nil, err
	}
	c.session = login.Token
	return &login, nil
}

// Logout closes the session of the client
func (c *Client) Logout(ctx context.Context) error {
	err := c.do(ctx, "logout", http.MethodDelete, "/sessions/current", nil, nil, nil)
	if err == nil {
		c.session = ""
	}
	return err
}

// Current is the session of the client as the gateway lists it (id, credential, dates, ip, client, connected…)
func (c *Client) Current(ctx context.Context) (json.RawMessage, error) {
	return c.rest(ctx, "session", http.MethodGet, "/sessions/current")
}

// Sessions are the sessions of the credential of the client; all, every credential's (the action session.admin)
func (c *Client) Sessions(ctx context.Context, all bool) (json.RawMessage, error) {
	path := "/sessions"
	if all {
		path += "?all=true"
	}
	return c.rest(ctx, "sessions", http.MethodGet, path)
}

// Revoke ends a session by its id: one of its own credential, or any with session.admin
func (c *Client) Revoke(ctx context.Context, id string) error {
	return c.do(ctx, "revoke", http.MethodDelete, "/sessions/"+url.PathEscape(id), nil, nil, nil)
}

// RevokeCredential ends every session of a credential (but the client's own with exceptCurrent): how many
func (c *Client) RevokeCredential(ctx context.Context, credential string, exceptCurrent bool) (int, error) {
	path := "/sessions?credential=" + url.QueryEscape(credential)
	if exceptCurrent {
		path += "&except=current"
	}
	var result struct {
		Revoked int `json:"revoked"`
	}
	err := c.do(ctx, "revoke", http.MethodDelete, path, nil, nil, &result)
	return result.Revoked, err
}

// Me is who the session is: its user, how it came in, its roles of the administration and, by schema, its role, its
// stages and its actions
func (c *Client) Me(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, "me", route{method: http.MethodGet, path: "/admin/me", tool: "admin_me"})
}

// Do sends a request of management with the session (a path under the base, /admin/…): the JSON it answers in out
// (nil: ignored). For the routes this package has no method for yet. Always REST, whatever WithTransport says.
func (c *Client) Do(ctx context.Context, method, path string, body, out any) error {
	return c.do(ctx, method+" "+path, method, path, body, nil, out)
}

// rest is a request of REST whatever the transport: the sessions are always there (POST /sessions opens them)
func (c *Client) rest(ctx context.Context, operation, method, path string) (json.RawMessage, error) {
	var out json.RawMessage
	err := c.do(ctx, operation, method, path, nil, nil, &out)
	return out, err
}

func (c *Client) raw(ctx context.Context, operation string, r route) (json.RawMessage, error) {
	var out json.RawMessage
	err := c.send(ctx, operation, r, &out)
	return out, err
}

func (c *Client) do(ctx context.Context, operation, method, path string, body any, credential *Credential, out any) error {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	var reader io.Reader
	if body != nil {
		text, err := json.Marshal(body)
		if err != nil {
			return &gateway.Error{Code: gateway.CodeInvalid, Message: "the body is not JSON: " + err.Error(), Transport: gateway.TransportHTTP, Operation: operation}
		}
		reader = bytes.NewReader(text)
	}
	request, err := http.NewRequestWithContext(ctx, method, c.base+path, reader)
	if err != nil {
		return &gateway.Error{Code: gateway.CodeInvalid, Message: err.Error(), Transport: gateway.TransportHTTP, Operation: operation}
	}
	for name, value := range c.headers {
		request.Header.Set(name, value)
	}
	request.Header.Set("Accept", "application/json")
	if reader != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if credential != nil {
		request.Header.Set(credential.header, credential.value)
	} else if c.session != "" {
		request.Header.Set(SessionHeader, c.session)
	}
	response, err := c.http.Do(request)
	if err != nil {
		code := gateway.CodeTransport
		if ctx.Err() == context.DeadlineExceeded {
			code = gateway.CodeTimeout
		}
		return &gateway.Error{Code: code, Message: method + " " + c.base + path + ": " + err.Error(), Transport: gateway.TransportHTTP, Operation: operation}
	}
	defer response.Body.Close()
	text, err := io.ReadAll(response.Body)
	if err != nil {
		return &gateway.Error{Code: gateway.CodeTransport, Message: err.Error(), Transport: gateway.TransportHTTP, Operation: operation}
	}
	if response.StatusCode >= 200 && response.StatusCode < 300 {
		trimmed := bytes.TrimSpace(text)
		if out == nil || response.StatusCode == http.StatusNoContent || len(trimmed) == 0 {
			return nil
		}
		if err := json.Unmarshal(trimmed, out); err != nil {
			return &gateway.Error{Code: gateway.CodeTransport, Message: method + " " + path + " answered something that is not JSON", Transport: gateway.TransportHTTP, Operation: operation}
		}
		return nil
	}
	var payload struct {
		Error   string          `json:"error"`
		Message string          `json:"message"`
		Details json.RawMessage `json:"details"`
	}
	_ = json.Unmarshal(text, &payload)
	message := payload.Message
	if message == "" {
		message = strings.TrimSpace(string(text))
	}
	if message == "" {
		message = http.StatusText(response.StatusCode)
	}
	code := gateway.CodeOf(response.StatusCode, "")
	if response.StatusCode == http.StatusNotImplemented {
		// a route this gateway doesn't have yet (the gateway in Rust, docs/pending/DATA_GATEWAY.md)
		code = gateway.CodeUnsupported
	}
	return &gateway.Error{
		Code:      code,
		Name:      payload.Error,
		Status:    response.StatusCode,
		Message:   message,
		Details:   payload.Details,
		Transport: gateway.TransportHTTP,
		Operation: operation,
	}
}
