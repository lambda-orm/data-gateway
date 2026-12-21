// Package cli is dgw, the command line of the λORM Data Gateway: the operations of its clients from a terminal, a
// script or a pipeline, on the five transports chosen by the URL (docs/DATA_GATEWAY_CLIENTS_PLAN.md §8).
package cli

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"runtime/debug"
	"strings"
	"time"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/spf13/cobra"
)

// Version of dgw: set at build time (-ldflags "-X github.com/lambda-orm/data-gateway/packages/cli/internal/cli.Version=…",
// scripts/dist.sh); without it, the version of the module go install built (its tag packages/cli/v<version>), or "dev".
var Version = ""

func version() string {
	if Version != "" {
		return Version
	}
	if info, ok := debug.ReadBuildInfo(); ok && strings.HasPrefix(info.Main.Version, "v") {
		return strings.TrimPrefix(info.Main.Version, "v")
	}
	return "dev"
}

// app is the state of one run of dgw: its flags, its streams and its connection
type app struct {
	url          string
	adminURL     string
	schemaName   string
	session      string
	apiKey       string
	apiKeyHeader string
	token        string
	profile      string
	configFile   string
	stage        string
	output       string
	timeout      time.Duration
	headers      []string
	truncated    bool
	compact      bool

	stdout, stderr io.Writer
	in             *input
	root           *cobra.Command
	// getenv is the environment (os.Getenv; another in tests)
	getenv func(string) string
	// connect opens the connection (gateway.Connect; another in tests)
	connectTo func(ctx context.Context, url string, options ...gateway.Option) (*gateway.Client, error)
}

// Run runs dgw with its arguments and answers its exit code
func Run(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	a := newApp(stdin, stdout, stderr, os.Getenv, gateway.Connect)
	a.root.SetArgs(args)
	err := a.root.ExecuteContext(ctx)
	if err != nil {
		PrintError(stderr, err)
	}
	return ExitCode(err)
}

func newApp(stdin io.Reader, stdout, stderr io.Writer, getenv func(string) string, connect func(context.Context, string, ...gateway.Option) (*gateway.Client, error)) *app {
	a := &app{stdout: stdout, stderr: stderr, in: &input{stdin: stdin}, getenv: getenv, connectTo: connect}
	root := &cobra.Command{
		Use:   "dgw",
		Short: "The command line of the λORM Data Gateway",
		Long: `dgw runs the queries of λORM and the operations of a Data Gateway from a terminal, a script or a pipeline.

The scheme of the URL chooses the transport: http(s):// REST, ws(s):// JSON-RPC over WebSocket,
mcp+http(s):// MCP Streamable HTTP, mcp+sse(s):// MCP HTTP+SSE, mcp+ws(s):// MCP over WebSocket.
The URL names the schema (http://localhost:8080/northwind); without one, the root of the gateway (schemas).

The connection, from the first that says it: the flags; the profile of --profile or DGW_PROFILE; the
environment (DATA_GATEWAY_URL, DATA_GATEWAY_API_KEY, DATA_GATEWAY_TOKEN, DATA_GATEWAY_USER and DATA_GATEWAY_PASSWORD); the current profile (dgw profile).
A credential is never part of the URL, and a profile keeps only the name of the variable that has it.

The administration goes through management (--admin-url, DATA_GATEWAY_ADMIN_URL), with a session: dgw login keeps
its token; in a pipeline, DATA_GATEWAY_SESSION, or the API key or the token opens one for the run.

Exit codes: 0 done, 1 the gateway answered an error (or a check is false), 2 usage, 3 no connection.`,
		Example: `  export DATA_GATEWAY_URL=http://localhost:8080/northwind DATA_GATEWAY_API_KEY=…
  dgw execute 'Products.filter(p => p.price > min).map(p => [p.name, p.price])' --var min=50 -o table
  dgw query Northwind.customersOf -d '{"country":"Germany"}' -o ndjson | jq .name
  dgw execute @insert.query -d @rows.json
  dgw schema entities -o table`,
		SilenceUsage:  true,
		SilenceErrors: true,
		Version:       version(),
	}
	root.SetOut(stdout)
	root.SetErr(stderr)
	root.SetIn(stdin)
	root.SetFlagErrorFunc(func(_ *cobra.Command, err error) error { return &usageError{err.Error()} })
	flags := root.PersistentFlags()
	flags.StringVarP(&a.url, "url", "u", "", "the URL of the schema (or of the gateway); default DATA_GATEWAY_URL")
	flags.StringVar(&a.adminURL, "admin-url", "", "the URL of management (sessions, administration); default DATA_GATEWAY_ADMIN_URL")
	flags.StringVar(&a.schemaName, "schema", "", "the route of the schema of a command of management; default DATA_GATEWAY_SCHEMA or the path of --url")
	flags.StringVar(&a.session, "session", "", "the token of a session of management (prefer DATA_GATEWAY_SESSION)")
	flags.StringVar(&a.apiKey, "api-key", "", "the API key (prefer DATA_GATEWAY_API_KEY: a flag stays in the history)")
	flags.StringVar(&a.apiKeyHeader, "api-key-header", "", "the header of the API key (default X-Api-Key)")
	flags.StringVar(&a.token, "token", "", "the token, sent as Authorization: Bearer (prefer DATA_GATEWAY_TOKEN)")
	flags.StringVarP(&a.profile, "profile", "p", "", "the profile of the gateway (dgw profile list); default DGW_PROFILE")
	flags.StringVar(&a.configFile, "config", "", "the file of the profiles; default DGW_CONFIG or ~/.config/dgw/config.yaml")
	flags.StringVar(&a.stage, "stage", "", "the stage of the queries")
	flags.StringVarP(&a.output, "output", "o", "", "the format of the result: json, yaml, table, ndjson, raw (default json)")
	flags.DurationVar(&a.timeout, "timeout", 0, "how long an operation can take (default 30s)")
	flags.StringArrayVarP(&a.headers, "header", "H", nil, `another header of the requests, "Name: value" (repeatable)`)
	flags.BoolVar(&a.truncated, "truncated", false, "MCP: give the rows of a list cut at mcp.maxRows instead of failing")
	flags.BoolVar(&a.compact, "compact", false, "JSON in one line")
	_ = root.RegisterFlagCompletionFunc("output", func(*cobra.Command, []string, string) ([]string, cobra.ShellCompDirective) {
		return formats, cobra.ShellCompDirectiveNoFileComp
	})
	_ = root.RegisterFlagCompletionFunc("profile", a.completeProfiles)
	a.root = root
	a.addCommands()
	return a
}

// connection is what the flags, the profile and the environment say of the connection
type connection struct {
	url     string
	options []gateway.Option
	output  string
}

// resolve says how to connect: the flags, then the profile chosen (--profile, DGW_PROFILE), then the environment,
// then the current profile
func (a *app) resolve() (*connection, error) {
	config, err := loadConfig(a.configFile, a.getenv)
	if err != nil {
		return nil, err
	}
	name, chosen := a.profile, true
	if name == "" {
		name = a.getenv("DGW_PROFILE")
	}
	if name == "" {
		name, chosen = config.Current, false
	}
	profile := &Profile{}
	if name != "" {
		if profile, err = config.profile(name); err != nil {
			return nil, err
		}
	}
	envOf := func(variable string) string {
		if variable == "" {
			return ""
		}
		return a.getenv(variable)
	}
	// the first that is not empty: the flag, the profile chosen, the environment, the current profile
	pick := func(flag, fromProfile, fromEnv string) string {
		order := []string{flag, fromEnv, fromProfile}
		if chosen {
			order = []string{flag, fromProfile, fromEnv}
		}
		for _, v := range order {
			if v != "" {
				return v
			}
		}
		return ""
	}
	c := &connection{url: pick(a.url, profile.URL, a.getenv("DATA_GATEWAY_URL"))}
	if c.url == "" {
		return nil, usageErrorf("no gateway: --url, DATA_GATEWAY_URL or a profile (dgw profile set <name> --url …)")
	}
	apiKey := pick(a.apiKey, envOf(profile.APIKeyEnv), a.getenv("DATA_GATEWAY_API_KEY"))
	token := pick(a.token, envOf(profile.TokenEnv), a.getenv("DATA_GATEWAY_TOKEN"))
	if profile.APIKeyEnv != "" && apiKey == "" && token == "" {
		a.warn("the variable " + profile.APIKeyEnv + " of the profile " + name + " is empty")
	}
	c.options = append(c.options, gateway.WithAPIKey(apiKey), gateway.WithToken(token))
	// a user of the gateway and its password (Authorization: Basic): the password only from the environment, never
	// from a profile
	if password := a.getenv("DATA_GATEWAY_PASSWORD"); password != "" && token == "" {
		if user := pick("", profile.User, a.getenv("DATA_GATEWAY_USER")); user != "" {
			c.options = append(c.options, gateway.WithBasic(user, password))
		}
	}
	if header := pick(a.apiKeyHeader, profile.APIKeyHeader, ""); header != "" {
		c.options = append(c.options, gateway.WithAPIKeyHeader(header))
	}
	if stage := pick(a.stage, profile.Stage, ""); stage != "" {
		c.options = append(c.options, gateway.WithStage(stage))
	}
	timeout := a.timeout
	if timeout == 0 && profile.Timeout != "" {
		if timeout, err = time.ParseDuration(profile.Timeout); err != nil {
			return nil, usageErrorf("the timeout of the profile %s: %v", name, err)
		}
	}
	if timeout > 0 {
		c.options = append(c.options, gateway.WithTimeout(timeout))
	}
	extra, err := headers(a.headers)
	if err != nil {
		return nil, err
	}
	for k, v := range extra {
		c.options = append(c.options, gateway.WithHeader(k, v))
	}
	if a.truncated {
		c.options = append(c.options, gateway.WithTruncatedRows())
	}
	// the trace of who runs dgw (a pipeline, a script): TRACEPARENT, the carrier of OpenTelemetry in the environment
	if trace := strings.TrimSpace(a.getenv("TRACEPARENT")); trace != "" {
		c.options = append(c.options, gateway.WithTraceparent(func(context.Context) string { return trace }))
	}
	c.output = pick(a.output, profile.Output, a.getenv("DGW_OUTPUT"))
	return c, nil
}

// connect opens the connection of the command; close it when done
func (a *app) connect(ctx context.Context) (*gateway.Client, *printer, error) {
	c, err := a.resolve()
	if err != nil {
		return nil, nil, err
	}
	p, err := a.printer(c.output)
	if err != nil {
		return nil, nil, err
	}
	client, err := a.connectTo(ctx, c.url, c.options...)
	if err != nil {
		var gw *gateway.Error
		if !errors.As(err, &gw) {
			// a connection string that is wrong
			return nil, nil, usageErrorf("%v", err)
		}
		return nil, nil, err
	}
	return client, p, nil
}

func (a *app) printer(output string) (*printer, error) {
	if output == "" {
		output = a.output
	}
	for _, f := range formats {
		if output == "" || output == f {
			return &printer{out: a.stdout, format: output, compact: a.compact}, nil
		}
	}
	return nil, usageErrorf("unknown output %q (%s)", output, strings.Join(formats, ", "))
}

func (a *app) warn(message string) { _, _ = io.WriteString(a.stderr, "dgw: "+message+"\n") }

// run is a command that connects, does its operation and prints its result
func (a *app) run(do func(ctx context.Context, c *gateway.Client) (any, error)) func(*cobra.Command, []string) error {
	return func(cmd *cobra.Command, _ []string) error {
		client, p, err := a.connect(cmd.Context())
		if err != nil {
			return err
		}
		defer client.Close()
		result, err := do(cmd.Context(), client)
		if err != nil {
			return err
		}
		if raw, ok := result.(json.RawMessage); ok {
			return p.print(raw)
		}
		return p.printValue(result)
	}
}

func (a *app) completeProfiles(*cobra.Command, []string, string) ([]string, cobra.ShellCompDirective) {
	config, err := loadConfig(a.configFile, a.getenv)
	if err != nil {
		return nil, cobra.ShellCompDirectiveNoFileComp
	}
	return sortedKeys(config.Profiles), cobra.ShellCompDirectiveNoFileComp
}

// Execute runs dgw in the same process, with that environment: what it wrote to stdout, and the error of the command
// (nil when it was done; ExitCode tells its exit code). The conformance suite runs the commands with it.
func Execute(ctx context.Context, args []string, stdin io.Reader, getenv func(string) string) (string, error) {
	var stdout, stderr strings.Builder
	a := newApp(stdin, &stdout, &stderr, getenv, gateway.Connect)
	a.root.SetArgs(args)
	err := a.root.ExecuteContext(ctx)
	return stdout.String(), err
}
