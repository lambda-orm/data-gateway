package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"time"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// The commands of λORM on a stage, run by the gateway as jobs (docs/CLI.md §3.2): push, pull, migrate… One at a time
// per schema (another one is a CodeConflict whose Details name the job running). Those that change the databases or
// the lambdaORM.yaml (push, drop, import, migrate, seed, pull, introspect, incorporate) run only what their preview
// showed: Preview first, then Run with its PreviewID, while the lambdaORM.yaml is the same.

// Commands is what a session may run in a schema: its stages, by command whether it may, and the job running
func (c *Client) Commands(ctx context.Context, schema string) (json.RawMessage, error) {
	return c.raw(ctx, "commands", route{method: http.MethodGet, path: workspace(schema) + "/commands", tool: "admin_commands", args: map[string]any{"schema": schema}})
}

// CommandRequest is what a command runs on. Stage empty: the default of the session's role. Source and Entities: of
// fetch, push, drop, pull, introspect and incorporate. Data: the export to import, or what introspect and incorporate
// read the entities from (Name, its root entity). Version: the one migrate goes back to. Columns, Names and
// TablePrefix: of pull; Keep, of pull, keeps what the databases don't have.
type CommandRequest struct {
	Stage       string              `json:"stage,omitempty"`
	Source      string              `json:"source,omitempty"`
	Entities    []string            `json:"entities,omitempty"`
	Data        any                 `json:"data,omitempty"`
	Name        string              `json:"name,omitempty"`
	Version     string              `json:"version,omitempty"`
	Columns     map[string][]string `json:"columns,omitempty"`
	Names       map[string]string   `json:"names,omitempty"`
	TablePrefix string              `json:"tablePrefix,omitempty"`
	Keep        bool                `json:"keep,omitempty"`
}

// Preview is what a command would do: the sentences by source (and those that can lose data), the rows by entity,
// the diff of the lambdaORM.yaml, the seed files or the migrations to undo; and the id to run exactly that
type Preview struct {
	PreviewID string          `json:"previewId"`
	Command   string          `json:"command"`
	Stage     string          `json:"stage"`
	ExpiresAt string          `json:"expiresAt"`
	Raw       json.RawMessage `json:"-"`
}

// Preview asks what a command would do
func (c *Client) Preview(ctx context.Context, schema, command string, request CommandRequest) (*Preview, error) {
	var raw json.RawMessage
	if err := c.send(ctx, "preview", route{method: http.MethodPost, path: workspace(schema) + "/commands/" + url.PathEscape(command) + "/preview", body: request,
		tool: "admin_command_preview", args: argsOf(request, map[string]any{"schema": schema, "command": command})}, &raw); err != nil {
		return nil, err
	}
	var preview Preview
	if err := json.Unmarshal(raw, &preview); err != nil {
		return nil, err
	}
	preview.Raw = raw
	return &preview, nil
}

// RunRequest starts a command: PreviewID for those with a preview; AllowDestructive lets push and migrate run what can
// lose data (the action destructive); Save keeps an export in the workspace (workbench.write); Functions, of test.
// Stage, Source and Entities, of those without a preview.
type RunRequest struct {
	PreviewID        string   `json:"previewId,omitempty"`
	Stage            string   `json:"stage,omitempty"`
	Source           string   `json:"source,omitempty"`
	Entities         []string `json:"entities,omitempty"`
	AllowDestructive bool     `json:"allowDestructive,omitempty"`
	Save             bool     `json:"save,omitempty"`
	Functions        []string `json:"functions,omitempty"`
}

// Job is a command run by the gateway: Status running, done or failed; Result (what it answered) only from Job
type Job struct {
	ID         string          `json:"id"`
	Schema     string          `json:"schema"`
	Command    string          `json:"command"`
	Stage      string          `json:"stage,omitempty"`
	Source     string          `json:"source,omitempty"`
	Entities   []string        `json:"entities,omitempty"`
	Status     string          `json:"status"`
	Credential string          `json:"credential"`
	StartedAt  string          `json:"startedAt"`
	FinishedAt string          `json:"finishedAt,omitempty"`
	Result     json.RawMessage `json:"result,omitempty"`
	Error      *JobError       `json:"error,omitempty"`
	File       string          `json:"file,omitempty"`
}

// JobError is why a job failed
type JobError struct {
	Name    string `json:"name"`
	Message string `json:"message"`
	Status  int    `json:"status,omitempty"`
}

// Running says whether it has not finished
func (j *Job) Running() bool { return j.Status == "running" }

// Run starts a command: the job started (version answers at once: its Result is the answer)
func (c *Client) Run(ctx context.Context, schema, command string, request RunRequest) (*Job, error) {
	var raw json.RawMessage
	if err := c.send(ctx, "run", route{method: http.MethodPost, path: workspace(schema) + "/commands/" + url.PathEscape(command), body: request,
		tool: "admin_command_run", args: argsOf(request, map[string]any{"schema": schema, "command": command})}, &raw); err != nil {
		return nil, err
	}
	var job Job
	if err := json.Unmarshal(raw, &job); err != nil {
		return nil, err
	}
	if job.ID == "" {
		// version: no job
		job = Job{Schema: schema, Command: command, Status: "done", Result: raw}
	}
	return &job, nil
}

// Jobs are the jobs of a schema the gateway keeps, the newest first (without their result)
func (c *Client) Jobs(ctx context.Context, schema string) ([]Job, error) {
	var jobs []Job
	err := c.send(ctx, "jobs", route{method: http.MethodGet, path: workspace(schema) + "/jobs", tool: "admin_jobs", args: map[string]any{"schema": schema}}, &jobs)
	return jobs, err
}

// Job is one job, with its result
func (c *Client) Job(ctx context.Context, schema, id string) (*Job, error) {
	var job Job
	if err := c.send(ctx, "job", route{method: http.MethodGet, path: workspace(schema) + "/jobs/" + url.PathEscape(id),
		tool: "admin_job", args: map[string]any{"schema": schema, "id": id}}, &job); err != nil {
		return nil, err
	}
	return &job, nil
}

// WaitJob asks for a job until it finishes (or ctx ends): every interval, 500 ms if 0
func (c *Client) WaitJob(ctx context.Context, schema, id string, interval time.Duration) (*Job, error) {
	if interval <= 0 {
		interval = 500 * time.Millisecond
	}
	for {
		job, err := c.Job(ctx, schema, id)
		if err != nil || !job.Running() {
			return job, err
		}
		select {
		case <-ctx.Done():
			return job, ctx.Err()
		case <-time.After(interval):
		}
	}
}

// previewed are the commands that run what their preview showed
var previewed = map[string]bool{"push": true, "drop": true, "import": true, "migrate": true, "seed": true, "pull": true, "introspect": true, "incorporate": true}

// Command runs a command from its preview to its result: the preview (for those that have one), the run and the wait
// for its job. A job that failed is an *gateway.Error with its status and message. run gives AllowDestructive, Save
// and Functions; its PreviewID is the one of the preview.
func (c *Client) Command(ctx context.Context, schema, command string, request CommandRequest, run RunRequest) (*Job, error) {
	if previewed[command] {
		preview, err := c.Preview(ctx, schema, command, request)
		if err != nil {
			return nil, err
		}
		run.PreviewID = preview.PreviewID
	} else {
		run.Stage, run.Source, run.Entities = request.Stage, request.Source, request.Entities
	}
	job, err := c.Run(ctx, schema, command, run)
	if err != nil {
		return nil, err
	}
	if job.Running() {
		if job, err = c.WaitJob(ctx, schema, job.ID, 0); err != nil {
			return job, err
		}
	}
	if job.Status == "failed" {
		e := &gateway.Error{Code: gateway.CodeInternal, Message: command + " failed", Transport: gateway.TransportHTTP, Operation: command}
		if job.Error != nil {
			e.Name, e.Status, e.Message = job.Error.Name, job.Error.Status, job.Error.Message
			e.Code = gateway.CodeOf(job.Error.Status, "")
		}
		return job, e
	}
	return job, nil
}
