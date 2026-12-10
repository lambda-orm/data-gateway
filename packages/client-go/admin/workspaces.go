package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
)

// The workspaces of the gateway and their lambdaORM.yaml (docs/CLI.md §3.1): a schema is named by its route (iot/v1;
// "" is the schema at the root of a gateway with one).

func workspace(schema string) string {
	if schema == "" {
		return "/admin/workspaces/~"
	}
	return "/admin/workspaces/" + url.PathEscape(schema)
}

// Workspaces are the workspaces of the schemas the session reads: their route, state and the version of their file
func (c *Client) Workspaces(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, "workspaces", http.MethodGet, "/admin/workspaces", nil)
}

// NewWorkspace is what a new workspace starts from: the template empty, or a copy of another schema
type NewWorkspace struct {
	Path        string `json:"path"`
	Template    string `json:"template,omitempty"`
	CopyOf      string `json:"copyOf,omitempty"`
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
}

// Created is a workspace just created: its route, the version of its file and the state of its schema
type Created struct {
	Path    string `json:"path"`
	Version string `json:"version"`
	Status  string `json:"status"`
}

// CreateWorkspace creates a workspace under orm.workspacePath and serves its schema (the action schema.admin)
func (c *Client) CreateWorkspace(ctx context.Context, w NewWorkspace) (*Created, error) {
	var created Created
	if err := c.do(ctx, "createWorkspace", http.MethodPost, "/admin/workspaces", w, nil, &created); err != nil {
		return nil, err
	}
	return &created, nil
}

// RemoveWorkspace moves a workspace to .trash and stops serving its schema; confirm repeats its route. Where it went.
func (c *Client) RemoveWorkspace(ctx context.Context, schema, confirm string) (string, error) {
	var removed struct {
		Trash string `json:"trash"`
	}
	err := c.do(ctx, "removeWorkspace", http.MethodDelete, workspace(schema)+"?confirm="+url.QueryEscape(confirm), nil, nil, &removed)
	return removed.Trash, err
}

// SchemaFile is the text of a lambdaORM.yaml and its version
type SchemaFile struct {
	Text    string `json:"text"`
	Version string `json:"version"`
}

// ReadSchema is the lambdaORM.yaml of a schema: all of it with config.read, else the sections the session reads
func (c *Client) ReadSchema(ctx context.Context, schema string) (*SchemaFile, error) {
	var file SchemaFile
	if err := c.do(ctx, "readSchema", http.MethodGet, workspace(schema)+"/schema", nil, nil, &file); err != nil {
		return nil, err
	}
	return &file, nil
}

// WriteSchema writes the lambdaORM.yaml if it is still the version read (ifVersion); a 412 brings in Details the
// version and the text there are now. The new version.
func (c *Client) WriteSchema(ctx context.Context, schema, text, ifVersion string) (string, error) {
	var written struct {
		Version string `json:"version"`
	}
	err := c.do(ctx, "writeSchema", http.MethodPut, workspace(schema)+"/schema", map[string]string{"text": text, "version": ifVersion}, nil, &written)
	return written.Version, err
}

// Validate says the issues of a lambdaORM.yaml, with their line
func (c *Client) Validate(ctx context.Context, text string) (json.RawMessage, error) {
	return c.raw(ctx, "validate", http.MethodPost, "/admin/validate", map[string]string{"text": text})
}

// Patch is one change of one element of a schema: at names it by names (["domain","entities","Products"])
type Patch struct {
	// Op is set, add, remove or rename
	Op string   `json:"op"`
	At []string `json:"at"`
	// Value: set, the element as it will be; add, the new item (with its name)
	Value any `json:"value,omitempty"`
	// To: rename, the new name
	To string `json:"to,omitempty"`
	// Expected: the element as it was read; another value now, and nothing is changed (412)
	Expected any `json:"expected,omitempty"`
}

// PatchSchema applies one change, keeping the rest of the file; the new version and what pointed to the element
func (c *Client) PatchSchema(ctx context.Context, schema string, patch Patch) (json.RawMessage, error) {
	return c.raw(ctx, "patchSchema", http.MethodPatch, workspace(schema)+"/schema", patch)
}

// References are the elements that use one: what a remove leaves pointing to nothing
func (c *Client) References(ctx context.Context, schema string, at []string) (json.RawMessage, error) {
	return c.raw(ctx, "references", http.MethodPost, workspace(schema)+"/references", map[string]any{"at": at})
}

// Variables are the variables of a workspace: the ones its schema names and the ones its .env defines, never a value
func (c *Client) Variables(ctx context.Context, schema string) (json.RawMessage, error) {
	return c.raw(ctx, "variables", http.MethodGet, workspace(schema)+"/variables", nil)
}

// SetVariables sets and removes variables of the .env of a workspace; its schema reloads with them
func (c *Client) SetVariables(ctx context.Context, schema string, set map[string]string, remove []string) (json.RawMessage, error) {
	body := map[string]any{"set": set, "remove": remove}
	if set == nil {
		body["set"] = map[string]string{}
	}
	if remove == nil {
		body["remove"] = []string{}
	}
	return c.raw(ctx, "setVariables", http.MethodPut, workspace(schema)+"/variables", body)
}
