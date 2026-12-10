package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/lambda-orm/data-gateway/packages/client-go/admin"
	"github.com/spf13/cobra"
	"gopkg.in/yaml.v3"
)

// The workspaces of the gateway and their lambdaORM.yaml, in management (docs/CLI.md §3.1): dgw schema list, create,
// delete, file get|put|validate, set|add|remove|rename, references, variables. The schema loaded (dgw schema get,
// entities…) is still read through the data.

// schemaRoute is the route of the schema of a command: --schema, DATA_GATEWAY_SCHEMA, else the path of the URL of the
// data (http://host:8080/northwind is northwind)
func (a *app) schemaRoute() (string, error) {
	if a.schemaName != "" {
		return strings.Trim(a.schemaName, "/"), nil
	}
	if env := a.getenv("DATA_GATEWAY_SCHEMA"); env != "" {
		return strings.Trim(env, "/"), nil
	}
	if c, err := a.resolve(); err == nil {
		if parsed, err := url.Parse(c.url); err == nil && strings.Trim(parsed.Path, "/") != "" {
			return strings.Trim(parsed.Path, "/"), nil
		}
	}
	return "", usageErrorf("which schema: --schema <route> (or DATA_GATEWAY_SCHEMA, or a URL of the data with its route)")
}

// schemaVersions are the versions of the lambdaORM.yaml dgw read (schema file get), for file put
type schemaVersions struct {
	Versions map[string]string `yaml:"versions,omitempty"`
	path     string
}

func (a *app) loadVersions() (*schemaVersions, error) {
	path, err := sessionsPath(a.configFile, a.getenv)
	if err != nil {
		return nil, err
	}
	v := &schemaVersions{Versions: map[string]string{}, path: filepath.Join(filepath.Dir(path), "versions.yaml")}
	text, err := os.ReadFile(v.path)
	if errors.Is(err, os.ErrNotExist) {
		return v, nil
	}
	if err != nil {
		return nil, err
	}
	if err := yaml.Unmarshal(text, v); err != nil {
		return nil, usageErrorf("%s: %v", v.path, err)
	}
	if v.Versions == nil {
		v.Versions = map[string]string{}
	}
	return v, nil
}

func (v *schemaVersions) save() error {
	if err := os.MkdirAll(filepath.Dir(v.path), 0o700); err != nil {
		return err
	}
	text, err := yaml.Marshal(v)
	if err != nil {
		return err
	}
	return os.WriteFile(v.path, append([]byte("# The versions of the lambdaORM.yaml dgw read (dgw schema file get), for dgw schema file put\n"), text...), 0o600)
}

// remember keeps the version of a schema read or written
func (a *app) remember(adminURL, schema, version string) {
	v, err := a.loadVersions()
	if err != nil {
		return
	}
	v.Versions[adminURL+" "+schema] = version
	_ = v.save()
}

// at is the path of names of an element: domain.entities.Products, or as JSON (["domain","entities","a.b"])
func parseAt(text string) ([]string, error) {
	if strings.HasPrefix(text, "[") {
		var at []string
		if err := json.Unmarshal([]byte(text), &at); err != nil {
			return nil, usageErrorf("at as JSON is a list of names: %v", err)
		}
		return at, nil
	}
	at := strings.Split(text, ".")
	for _, segment := range at {
		if segment == "" {
			return nil, usageErrorf("at is the path of names of the element, with dots: domain.entities.Products")
		}
	}
	return at, nil
}

// value is a value of the schema as JSON or YAML: the argument, @file or -
func (a *app) value(arg string) (any, error) {
	text, err := a.in.text(arg)
	if err != nil {
		return nil, err
	}
	var node yaml.Node
	if err := yaml.Unmarshal([]byte(text), &node); err != nil {
		return nil, usageErrorf("the value is not JSON nor YAML: %v", err)
	}
	return jsonOf(&node)
}

// jsonOf is a YAML node as JSON, its keys in the order they are written (a map of Go would sort them)
func jsonOf(node *yaml.Node) (json.RawMessage, error) {
	switch node.Kind {
	case yaml.DocumentNode:
		if len(node.Content) == 0 {
			return json.RawMessage("null"), nil
		}
		return jsonOf(node.Content[0])
	case yaml.AliasNode:
		return jsonOf(node.Alias)
	case yaml.MappingNode:
		var out bytes.Buffer
		out.WriteByte('{')
		for i := 0; i+1 < len(node.Content); i += 2 {
			if i > 0 {
				out.WriteByte(',')
			}
			key, _ := json.Marshal(node.Content[i].Value)
			value, err := jsonOf(node.Content[i+1])
			if err != nil {
				return nil, err
			}
			out.Write(key)
			out.WriteByte(':')
			out.Write(value)
		}
		out.WriteByte('}')
		return out.Bytes(), nil
	case yaml.SequenceNode:
		items := make([]json.RawMessage, 0, len(node.Content))
		for _, item := range node.Content {
			value, err := jsonOf(item)
			if err != nil {
				return nil, err
			}
			items = append(items, value)
		}
		return json.Marshal(items)
	}
	var scalar any
	if err := node.Decode(&scalar); err != nil {
		return nil, usageErrorf("the value: %v", err)
	}
	return json.Marshal(scalar)
}

// lineDiff is how the text there is differs from the one given: - the lines only there, + the lines only here
func lineDiff(there, here string) string {
	a, b := strings.Split(there, "\n"), strings.Split(here, "\n")
	start := 0
	for start < len(a) && start < len(b) && a[start] == b[start] {
		start++
	}
	endA, endB := len(a), len(b)
	for endA > start && endB > start && a[endA-1] == b[endB-1] {
		endA--
		endB--
	}
	var out strings.Builder
	fmt.Fprintf(&out, "@@ line %d @@\n", start+1)
	midA, midB := a[start:endA], b[start:endB]
	if len(midA)*len(midB) > 4_000_000 {
		for _, l := range midA {
			out.WriteString("-" + l + "\n")
		}
		for _, l := range midB {
			out.WriteString("+" + l + "\n")
		}
		return out.String()
	}
	// the longest common subsequence of the lines that differ
	lcs := make([][]int, len(midA)+1)
	for i := range lcs {
		lcs[i] = make([]int, len(midB)+1)
	}
	for i := len(midA) - 1; i >= 0; i-- {
		for j := len(midB) - 1; j >= 0; j-- {
			if midA[i] == midB[j] {
				lcs[i][j] = lcs[i+1][j+1] + 1
			} else {
				lcs[i][j] = max(lcs[i+1][j], lcs[i][j+1])
			}
		}
	}
	i, j := 0, 0
	for i < len(midA) || j < len(midB) {
		switch {
		case i < len(midA) && j < len(midB) && midA[i] == midB[j]:
			out.WriteString(" " + midA[i] + "\n")
			i++
			j++
		case i < len(midA) && (j == len(midB) || lcs[i+1][j] >= lcs[i][j+1]):
			out.WriteString("-" + midA[i] + "\n")
			i++
		default:
			out.WriteString("+" + midB[j] + "\n")
			j++
		}
	}
	return out.String()
}

// withSchema is a command of management on the schema of --schema
func (a *app) withSchema(do func(ctx context.Context, c *admin.Client, schema string) (any, error)) func(*cobra.Command, []string) error {
	return func(cmd *cobra.Command, args []string) error {
		schema, err := a.schemaRoute()
		if err != nil {
			return err
		}
		return a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) { return do(ctx, c, schema) })(cmd, args)
	}
}

func (a *app) addWorkspaceCommands(cmd *cobra.Command) {
	list := &cobra.Command{Use: "list", Short: "The workspaces of the gateway: their route, state and version (management)", Args: cobra.NoArgs}
	list.RunE = a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) { return c.Workspaces(ctx) })

	var w admin.NewWorkspace
	var dialect, connectionVar, source string
	create := &cobra.Command{
		Use:   "create <route>",
		Short: "Create a workspace under orm.workspacePath and serve its schema (schema.admin)",
		Long: `Creates a workspace (its lambdaORM.yaml, from the template empty or a copy of another schema) and serves its schema.

With --dialect and --connection-var it is also what lambdaorm init did: a source of that dialect whose connection is
${VAR}, in the stage default; the value of VAR, if dgw has it in its environment, goes to the .env of the workspace
(dgw schema variables set VAR does it later).`,
		Example: `  dgw schema create shop --name Shop
  NORTHWIND_DB=postgres://… dgw schema create northwind --dialect PostgreSQL --connection-var NORTHWIND_DB
  dgw schema create shop/v2 --copy-of shop`,
		Args: cobra.ExactArgs(1),
	}
	create.Flags().StringVar(&w.Template, "template", "", "the template of the new schema (empty)")
	create.Flags().StringVar(&w.CopyOf, "copy-of", "", "the route of a schema to copy")
	create.Flags().StringVar(&w.Name, "name", "", "the name of the schema, for people")
	create.Flags().StringVar(&w.Description, "description", "", "what the schema is, for people")
	create.Flags().StringVar(&dialect, "dialect", "", "a source of this dialect (PostgreSQL, MySQL, SqlServer, Oracle, MongoDB, SQLjs…)")
	create.Flags().StringVar(&connectionVar, "connection-var", "", "the variable that has the connection of the source")
	create.Flags().StringVar(&source, "source", "main", "the name of the source")
	create.RunE = func(cmd *cobra.Command, args []string) error {
		if (dialect == "") != (connectionVar == "") {
			return usageErrorf("--dialect and --connection-var go together")
		}
		if err := checkEnvName("connection-var", connectionVar); err != nil {
			return err
		}
		return a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) {
			w.Path = args[0]
			created, err := c.CreateWorkspace(ctx, w)
			if err != nil {
				return nil, err
			}
			if dialect == "" {
				return created, nil
			}
			if value := a.getenv(connectionVar); value != "" {
				if _, err := c.SetVariables(ctx, created.Path, map[string]string{connectionVar: value}, nil); err != nil {
					return nil, err
				}
			} else {
				a.warn(fmt.Sprintf("%s is not in the environment of dgw: dgw schema variables set %s --schema %s", connectionVar, connectionVar, created.Path))
			}
			patches := []admin.Patch{
				{Op: "add", At: []string{"infrastructure", "sources"}, Value: struct {
					Name       string `json:"name"`
					Dialect    string `json:"dialect"`
					Mapping    string `json:"mapping"`
					Connection string `json:"connection"`
				}{source, dialect, "default", "${" + connectionVar + "}"}},
				{Op: "add", At: []string{"infrastructure", "stages", "default", "sources"}, Value: map[string]string{"name": source}},
			}
			var last json.RawMessage
			for _, p := range patches {
				if last, err = c.PatchSchema(ctx, created.Path, p); err != nil {
					return nil, err
				}
			}
			var version struct {
				Version string `json:"version"`
			}
			_ = json.Unmarshal(last, &version)
			created.Version = version.Version
			return created, nil
		})(cmd, args)
	}

	var confirm string
	remove := &cobra.Command{
		Use:     "delete <route>",
		Short:   "Move a workspace to .trash and stop serving its schema (schema.admin); nothing is deleted",
		Example: `  dgw schema delete shop --confirm shop`,
		Args:    cobra.ExactArgs(1),
	}
	remove.Flags().StringVar(&confirm, "confirm", "", "the route again")
	remove.RunE = func(cmd *cobra.Command, args []string) error {
		if confirm != args[0] {
			return usageErrorf("to delete %q, --confirm %s", args[0], args[0])
		}
		return a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) {
			trash, err := c.RemoveWorkspace(ctx, args[0], confirm)
			if err != nil {
				return nil, err
			}
			return map[string]string{"path": args[0], "trash": trash}, nil
		})(cmd, args)
	}

	cmd.AddCommand(list, create, remove, a.schemaFileCommand(), a.variablesCommand())
	a.addPatchCommands(cmd)
}

func (a *app) schemaFileCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "file",
		Short: "The lambdaORM.yaml of a schema, whole: get, put (with its version), validate",
		Example: `  dgw schema file get -f lambdaORM.yaml --schema northwind
  dgw schema file put -f lambdaORM.yaml --schema northwind
  dgw schema file validate -f lambdaORM.yaml`,
	}
	var getFile string
	get := &cobra.Command{Use: "get", Short: "The text of the lambdaORM.yaml (its version in stderr, remembered for put)", Args: cobra.NoArgs}
	get.Flags().StringVarP(&getFile, "file", "f", "", "write it to this file (default stdout)")
	get.RunE = func(cmd *cobra.Command, _ []string) error {
		schema, err := a.schemaRoute()
		if err != nil {
			return err
		}
		client, p, done, err := a.adminSession(cmd.Context())
		if err != nil {
			return err
		}
		defer done()
		file, err := client.ReadSchema(cmd.Context(), schema)
		if err != nil {
			a.forgetEndedSession(err)
			return err
		}
		t, _ := a.resolveAdmin()
		a.remember(t.url, schema, file.Version)
		a.warn("version " + file.Version)
		switch {
		case getFile != "":
			return os.WriteFile(getFile, []byte(file.Text), 0o644)
		case p.format == "json" || p.format == "yaml":
			return p.printValue(file)
		}
		_, err = io.WriteString(a.stdout, file.Text)
		return err
	}

	var putFile, ifVersion string
	var force bool
	put := &cobra.Command{
		Use:   "put",
		Short: "Write the lambdaORM.yaml if it is the version read (config.write); a 412 shows what changed",
		Long: `Writes the lambdaORM.yaml if the gateway still has the version it was read in: --if-version, else the one of the last
dgw schema file get of that schema. If it changed, nothing is written: the exit code is 1 and the diff, what is there
(-) against the file (+). --force writes over what there is.`,
		Args: cobra.NoArgs,
	}
	put.Flags().StringVarP(&putFile, "file", "f", "", "the lambdaORM.yaml (- for stdin)")
	put.Flags().StringVar(&ifVersion, "if-version", "", "the version it changes")
	put.Flags().BoolVar(&force, "force", false, "write over whatever there is")
	put.RunE = func(cmd *cobra.Command, _ []string) error {
		if putFile == "" {
			return usageErrorf("-f <lambdaORM.yaml>")
		}
		text, err := a.in.text(fileArg(putFile))
		if err != nil {
			return err
		}
		schema, err := a.schemaRoute()
		if err != nil {
			return err
		}
		t, err := a.resolveAdmin()
		if err != nil {
			return err
		}
		return a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) {
			version := ifVersion
			if version == "" && !force {
				if v, err := a.loadVersions(); err == nil {
					version = v.Versions[t.url+" "+schema]
				}
			}
			if force {
				current, err := c.ReadSchema(ctx, schema)
				if err != nil {
					return nil, err
				}
				version = current.Version
			}
			if version == "" {
				return nil, usageErrorf("which version it changes: dgw schema file get first, --if-version or --force")
			}
			written, err := c.WriteSchema(ctx, schema, text, version)
			var gw *gateway.Error
			if errors.As(err, &gw) && gw.Status == 412 {
				var now struct {
					Text    string `json:"text"`
					Version string `json:"version"`
				}
				if json.Unmarshal(gw.Details, &now) == nil && now.Version != "" {
					_, _ = io.WriteString(a.stderr, lineDiff(now.Text, text))
					gw.Message += " (version " + now.Version + "; the diff above: - there, + the file)"
				}
				return nil, err
			}
			if err != nil {
				return nil, err
			}
			a.remember(t.url, schema, written)
			return map[string]string{"version": written}, nil
		})(cmd, nil)
	}

	var validateFile string
	validate := &cobra.Command{Use: "validate", Short: "The issues of a lambdaORM.yaml, with their line (exit 1 with any)", Args: cobra.NoArgs}
	validate.Flags().StringVarP(&validateFile, "file", "f", "lambdaORM.yaml", "the lambdaORM.yaml (- for stdin)")
	validate.RunE = func(cmd *cobra.Command, _ []string) error {
		text, err := a.in.text(fileArg(validateFile))
		if err != nil {
			return err
		}
		client, p, done, err := a.adminSession(cmd.Context())
		if err != nil {
			return err
		}
		defer done()
		result, err := client.Validate(cmd.Context(), text)
		if err != nil {
			a.forgetEndedSession(err)
			return err
		}
		if err := p.print(result); err != nil {
			return err
		}
		var issues struct {
			Valid bool `json:"valid"`
		}
		if json.Unmarshal(result, &issues) == nil && !issues.Valid {
			return &failedError{"the schema is not valid"}
		}
		return nil
	}
	cmd.AddCommand(get, put, validate)
	return cmd
}

// fileArg is a path as the input reads it: - stdin, else the file
func fileArg(path string) string {
	if path == "-" || strings.HasPrefix(path, "@") {
		return path
	}
	return "@" + path
}

func (a *app) addPatchCommands(cmd *cobra.Command) {
	var expected string
	patch := func(op string, at []string, value any, to string) func(ctx context.Context, c *admin.Client, schema string) (any, error) {
		return func(ctx context.Context, c *admin.Client, schema string) (any, error) {
			p := admin.Patch{Op: op, At: at, Value: value, To: to}
			if expected != "" {
				v, err := a.value(expected)
				if err != nil {
					return nil, err
				}
				p.Expected = v
			}
			return c.PatchSchema(ctx, schema, p)
		}
	}
	withValue := func(op, short, example string) *cobra.Command {
		sub := &cobra.Command{Use: op + " <at> <value>", Short: short, Example: example, Args: cobra.ExactArgs(2)}
		sub.RunE = func(cmd *cobra.Command, args []string) error {
			at, err := parseAt(args[0])
			if err != nil {
				return err
			}
			value, err := a.value(args[1])
			if err != nil {
				return err
			}
			return a.withSchema(patch(op, at, value, ""))(cmd, args)
		}
		return sub
	}
	set := withValue("set", "Set an element of the lambdaORM.yaml, keeping the rest of the file (the .write of its section)",
		`  dgw schema set domain.entities.Products.properties.price '{name: price, type: decimal, precision: 10}'
  dgw schema set application @application.yaml`)
	set.Flags().StringVar(&expected, "expected", "", "the element as it was read: if it is another now, nothing changes (exit 1)")
	add := withValue("add", "Add an item to a list of the lambdaORM.yaml (an entity, a property, a source…)",
		`  dgw schema add domain.entities.Products.properties '{name: description, type: string, length: 200}'`)
	removeCmd := &cobra.Command{
		Use:     "remove <at>",
		Short:   "Remove an element of the lambdaORM.yaml: what pointed to it is in references",
		Example: `  dgw schema remove domain.entities.Products.properties.description`,
		Args:    cobra.ExactArgs(1),
	}
	removeCmd.Flags().StringVar(&expected, "expected", "", "the element as it was read")
	removeCmd.RunE = func(cmd *cobra.Command, args []string) error {
		at, err := parseAt(args[0])
		if err != nil {
			return err
		}
		return a.withSchema(patch("remove", at, nil, ""))(cmd, args)
	}
	rename := &cobra.Command{
		Use:     "rename <at> <name>",
		Short:   "Rename an element (an entity, a property, a source…) and what points to it",
		Example: `  dgw schema rename domain.entities.Products Items`,
		Args:    cobra.ExactArgs(2),
	}
	rename.Flags().StringVar(&expected, "expected", "", "the element as it was read")
	rename.RunE = func(cmd *cobra.Command, args []string) error {
		at, err := parseAt(args[0])
		if err != nil {
			return err
		}
		return a.withSchema(patch("rename", at, nil, args[1]))(cmd, args)
	}
	references := &cobra.Command{
		Use:     "references <at>",
		Short:   "What uses an element: what removing it leaves pointing to nothing",
		Example: `  dgw schema references domain.entities.Products`,
		Args:    cobra.ExactArgs(1),
	}
	references.RunE = func(cmd *cobra.Command, args []string) error {
		at, err := parseAt(args[0])
		if err != nil {
			return err
		}
		return a.withSchema(func(ctx context.Context, c *admin.Client, schema string) (any, error) {
			return c.References(ctx, schema, at)
		})(cmd, args)
	}
	cmd.AddCommand(set, add, removeCmd, rename, references)
}

func (a *app) variablesCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "variables",
		Short: "The variables of a workspace: the ones its schema names and its .env defines (never a value)",
		Example: `  dgw schema variables --schema northwind -o table
  dgw schema variables set NORTHWIND_DB     # its value from the environment of dgw
  dgw schema variables set LOG_LEVEL=debug
  dgw schema variables remove OLD_DB`,
		Args: cobra.NoArgs,
	}
	cmd.RunE = a.withSchema(func(ctx context.Context, c *admin.Client, schema string) (any, error) {
		return c.Variables(ctx, schema)
	})
	set := &cobra.Command{
		Use:   "set NAME[=value]…",
		Short: "Set variables of the .env (a NAME alone: its value from the environment of dgw, out of the history)",
		Args:  cobra.MinimumNArgs(1),
	}
	set.RunE = func(cmd *cobra.Command, args []string) error {
		values := map[string]string{}
		for _, arg := range args {
			name, value, given := strings.Cut(arg, "=")
			if err := checkEnvName("set", name); err != nil || name == "" {
				return usageErrorf("%q is not NAME or NAME=value", arg)
			}
			if !given {
				value = a.getenv(name)
				if value == "" {
					return usageErrorf("%s is not in the environment of dgw (or NAME=value)", name)
				}
			}
			values[name] = value
		}
		return a.withSchema(func(ctx context.Context, c *admin.Client, schema string) (any, error) {
			return c.SetVariables(ctx, schema, values, nil)
		})(cmd, args)
	}
	remove := &cobra.Command{Use: "remove NAME…", Short: "Remove variables of the .env", Args: cobra.MinimumNArgs(1)}
	remove.RunE = func(cmd *cobra.Command, args []string) error {
		return a.withSchema(func(ctx context.Context, c *admin.Client, schema string) (any, error) {
			return c.SetVariables(ctx, schema, nil, args)
		})(cmd, args)
	}
	cmd.AddCommand(set, remove)
	return cmd
}
