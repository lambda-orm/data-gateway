package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
)

// The code of a schema and the structure of its databases (docs/CLI.md §3.2): dgw build and dgw read.

// BuildRequest is the code asked for: Language node; Model and Repositories (both when neither is said); View, a
// view.role whose domain the code has; AllRoles, each role of the View in its folder; Write, also in the workspace
// (the model rewritten, a repository only when it is not there); Content, the text of each file in the answer.
type BuildRequest struct {
	Language     string `json:"language,omitempty"`
	Model        *bool  `json:"model,omitempty"`
	Repositories *bool  `json:"repositories,omitempty"`
	View         string `json:"view,omitempty"`
	// Namespace is the package (Go, Java, Kotlin) or the namespace (C#) of the code: by default, the one of paths.domain
	Namespace string `json:"namespace,omitempty"`
	// Jpa puts the annotations of JPA (data-gateway-jpa) on the classes of java and kotlin
	Jpa      bool `json:"jpa,omitempty"`
	AllRoles bool `json:"allRoles,omitempty"`
	Write    bool `json:"write,omitempty"`
	Content  bool `json:"content,omitempty"`
}

// BuiltFile is a file of the code: its path in the workspace (under Built.Base), its size, what was written of it
// (created, updated) and its text when asked for
type BuiltFile struct {
	Path    string `json:"path"`
	Bytes   int    `json:"bytes"`
	Written string `json:"written,omitempty"`
	Content string `json:"content,omitempty"`
}

// Built is the code of a schema: its language, its folder in the workspace and its files
type Built struct {
	Language string      `json:"language"`
	Base     string      `json:"base"`
	Files    []BuiltFile `json:"files"`
}

// Build generates the code of the domain of a schema (the action sourceCode.write)
func (c *Client) Build(ctx context.Context, schema string, request BuildRequest) (*Built, error) {
	var built Built
	if err := c.send(ctx, "build", route{method: http.MethodPost, path: workspace(schema) + "/build", body: request,
		tool: "admin_build", args: argsOf(request, map[string]any{"schema": schema})}, &built); err != nil {
		return nil, err
	}
	if !request.Content {
		// the tool always answers the text of each file: REST only when asked for
		for i := range built.Files {
			built.Files[i].Content = ""
		}
	}
	return &built, nil
}

// Structure is what λORM reads of the databases of a source (empty: every source of the stage) in a stage (empty:
// the first one): tables, columns, keys, relations (the action infrastructure.read)
func (c *Client) Structure(ctx context.Context, schema, source, stage string) (json.RawMessage, error) {
	path := workspace(schema) + "/structure"
	if source != "" {
		path = workspace(schema) + "/sources/" + url.PathEscape(source) + "/structure"
	}
	if stage != "" {
		path += "?stage=" + url.QueryEscape(stage)
	}
	args := map[string]any{"schema": schema}
	if source != "" {
		args["source"] = source
	}
	if stage != "" {
		args["stage"] = stage
	}
	return c.raw(ctx, "structure", route{method: http.MethodGet, path: path, tool: "admin_structure", args: args})
}
