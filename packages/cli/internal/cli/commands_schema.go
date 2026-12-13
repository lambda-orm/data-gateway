package cli

import (
	"context"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/lambda-orm/data-gateway/packages/client-go/admin"
	"github.com/spf13/cobra"
)

// ------------------------------------------------------------------------------------------------------------- schema

func (a *app) schemaCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "schema",
		Short: "The schema: as the gateway loaded it (get, entities…), and its workspace in management (list, create, file, set…)",
		Example: `  dgw schema entities -o table
  dgw schema create shop --name Shop
  dgw schema add domain.entities '{name: Products, primaryKey: [id], properties: [{name: id, type: integer}]}' --schema shop
  dgw schema file get -f lambdaORM.yaml --schema shop
  dgw schema entities Products
  dgw schema search price
  dgw schema typings > model.d.ts`,
	}
	leaf := func(use, short string, args cobra.PositionalArgs, do func(ctx context.Context, c *gateway.Client, args []string) (any, error)) *cobra.Command {
		sub := &cobra.Command{Use: use, Short: short, Args: args}
		sub.RunE = func(cmd *cobra.Command, args []string) error {
			return a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return do(ctx, c, args) })(cmd, args)
		}
		return sub
	}
	none := cobra.NoArgs
	cmd.AddCommand(
		leaf("get", "All the schema", none, func(ctx context.Context, c *gateway.Client, _ []string) (any, error) { return c.Schema.Get(ctx) }),
		leaf("version", "The version of the schema", none, func(ctx context.Context, c *gateway.Client, _ []string) (any, error) {
			return c.Schema.Version(ctx)
		}),
		leaf("domain", "The domain: its entities and enums", none, func(ctx context.Context, c *gateway.Client, _ []string) (any, error) {
			return c.Schema.Domain(ctx)
		}),
		leaf("entities [entity]", "The entities, or one", cobra.MaximumNArgs(1), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			if len(args) == 1 {
				return c.Schema.Entity(ctx, args[0])
			}
			return c.Schema.Entities(ctx)
		}),
		leaf("enums [enum]", "The enums, or one", cobra.MaximumNArgs(1), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			if len(args) == 1 {
				return c.Schema.Enum(ctx, args[0])
			}
			return c.Schema.Enums(ctx)
		}),
		leaf("sources [source]", "The sources and their dialects, or one", cobra.MaximumNArgs(1), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			if len(args) == 1 {
				return c.Schema.Source(ctx, args[0])
			}
			return c.Schema.Sources(ctx)
		}),
		leaf("mappings [mapping [entity]]", "The mappings, one, or an entity of one", cobra.MaximumNArgs(2), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			switch len(args) {
			case 2:
				return c.Schema.EntityMapping(ctx, args[0], args[1])
			case 1:
				return c.Schema.Mapping(ctx, args[0])
			}
			return c.Schema.Mappings(ctx)
		}),
		leaf("stages [stage]", "The stages and their sources, or one", cobra.MaximumNArgs(1), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			if len(args) == 1 {
				return c.Schema.Stage(ctx, args[0])
			}
			return c.Schema.Stages(ctx)
		}),
		leaf("views", "The views the credential can use", none, func(ctx context.Context, c *gateway.Client, _ []string) (any, error) {
			return c.Schema.Views(ctx)
		}),
		leaf("search <text>", "Entities, properties and relations whose name contains the text", cobra.ExactArgs(1), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			return c.Schema.Search(ctx, args[0])
		}),
		leaf("describe <entity>...", "Some entities, two lines each", cobra.MinimumNArgs(1), func(ctx context.Context, c *gateway.Client, args []string) (any, error) {
			return c.Schema.Describe(ctx, args)
		}),
	)
	typings := &cobra.Command{
		Use:   "typings",
		Short: "The declarations of TypeScript of the domain, as a text (REST, WebSocket)",
		Args:  cobra.NoArgs,
	}
	typings.RunE = func(cmd *cobra.Command, _ []string) error {
		client, _, err := a.connect(cmd.Context())
		if err != nil {
			return err
		}
		defer client.Close()
		text, err := client.Schema.Typings(cmd.Context())
		if err != nil {
			return err
		}
		_, err = io.WriteString(a.stdout, text)
		return err
	}
	cmd.AddCommand(typings)
	a.addWorkspaceCommands(cmd)
	return cmd
}

// -------------------------------------------------------------------------------------------------------------- stage

func (a *app) stageCommand() *cobra.Command {
	cmd := &cobra.Command{Use: "stage", Short: "The data of a stage: exists, export, import"}
	exists := &cobra.Command{
		Use:     "exists <stage>",
		Short:   "Whether the stage has its state: prints true or false, exit 1 when false",
		Example: `  dgw stage exists default > /dev/null || dgw stage import default -d @seed.json`,
		Args:    cobra.ExactArgs(1),
	}
	exists.RunE = func(cmd *cobra.Command, args []string) error {
		client, p, err := a.connect(cmd.Context())
		if err != nil {
			return err
		}
		defer client.Close()
		ok, err := client.Stage.Exists(cmd.Context(), args[0])
		if err != nil {
			return err
		}
		if err := p.printValue(ok); err != nil {
			return err
		}
		if !ok {
			return &failedError{}
		}
		return nil
	}
	export := &cobra.Command{
		Use:     "export <stage>",
		Short:   "The data of the stage, as import takes it",
		Example: `  dgw stage export default --compact > northwind.json`,
		Args:    cobra.ExactArgs(1),
	}
	export.RunE = func(cmd *cobra.Command, args []string) error {
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.Stage.Export(ctx, args[0]) })(cmd, args)
	}
	var data string
	importCmd := &cobra.Command{
		Use:     "import <stage> -d <data>",
		Short:   "Load data (as export gives it) into the stage",
		Example: `  dgw stage import default -d @northwind.json`,
		Args:    cobra.ExactArgs(1),
	}
	importCmd.Flags().StringVarP(&data, "data", "d", "", "the data: JSON, @file or - (stdin) (required)")
	_ = importCmd.MarkFlagRequired("data")
	importCmd.RunE = func(cmd *cobra.Command, args []string) error {
		values, err := a.in.data(data, nil)
		if err != nil {
			return err
		}
		client, _, err := a.connect(cmd.Context())
		if err != nil {
			return err
		}
		defer client.Close()
		return client.Stage.Import(cmd.Context(), args[0], values)
	}
	cmd.AddCommand(exists, export, importCmd)
	return cmd
}

// -------------------------------------------------------------------------------------------------------------- files

func (a *app) filesCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "files",
		Short: "The files of some properties: list them, upload one, a URL to read one (REST, WebSocket)",
		Long: `The gateway keeps in some properties the key of a file of a storage (S3, Azure Blob) and signs short-lived
URLs to upload and to read them; the bytes go between dgw and the storage, never through the gateway.`,
	}
	list := &cobra.Command{Use: "list", Short: "The properties that keep files that the credential sees", Args: cobra.NoArgs}
	list.RunE = a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.Files.List(ctx) })

	var contentType string
	var signOnly bool
	upload := &cobra.Command{
		Use:   "upload <entity> <property> <file>",
		Short: "Upload a file to the storage of the property: prints its key, to keep it in the property with an update",
		Example: `  key=$(dgw files upload Products photo ./chai.png -o raw | head -1)   # raw: the key first
  dgw x 'Products.update(p => ({ photo: key })).filter(p => p.id == 1)' --var key="$key"`,
		Args: cobra.ExactArgs(3),
	}
	upload.Flags().StringVar(&contentType, "type", "", "the type (MIME) of the file; default by its extension")
	upload.Flags().BoolVar(&signOnly, "sign-only", false, "only the signed URL (key, url, method, headers): upload it yourself")
	upload.RunE = func(cmd *cobra.Command, args []string) error {
		path := args[2]
		info, err := os.Stat(path)
		if err != nil {
			return usageErrorf("%v", err)
		}
		if info.IsDir() {
			return usageErrorf("%s is a folder", path)
		}
		if contentType == "" {
			contentType = typeOf(path)
		}
		request := gateway.FileUploadRequest{Name: filepath.Base(path), Type: contentType, Size: info.Size()}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			signed, err := c.Files.Upload(ctx, args[0], args[1], request)
			if err != nil {
				return nil, err
			}
			if signOnly {
				return signed, nil
			}
			if err := put(ctx, signed, path, contentType, info.Size()); err != nil {
				return nil, err
			}
			return map[string]any{"key": signed.Key, "entity": args[0], "property": args[1], "type": contentType, "size": info.Size()}, nil
		})(cmd, args)
	}

	url := &cobra.Command{
		Use:     "url <entity> <property> <key>",
		Short:   "A URL to read the file of the key that a row keeps in the property",
		Example: `  curl -sf "$(dgw files url Products photo "$key" -o raw | head -1)" -o chai.png`,
		Args:    cobra.ExactArgs(3),
	}
	url.RunE = func(cmd *cobra.Command, args []string) error {
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			return c.Files.URL(ctx, args[0], args[1], args[2])
		})(cmd, args)
	}
	cmd.AddCommand(list, upload, url)
	return cmd
}

// typeOf is the type of a file by its extension
func typeOf(path string) string {
	if t := mime.TypeByExtension(filepath.Ext(path)); t != "" {
		if media, _, err := mime.ParseMediaType(t); err == nil {
			return media
		}
	}
	return "application/octet-stream"
}

// put sends the bytes of the file to the URL the gateway signed, with its method and its headers
func put(ctx context.Context, signed gateway.FileUpload, path, contentType string, size int64) error {
	file, err := os.Open(path)
	if err != nil {
		return usageErrorf("%v", err)
	}
	defer file.Close()
	method := signed.Method
	if method == "" {
		method = http.MethodPut
	}
	request, err := http.NewRequestWithContext(ctx, method, signed.URL, file)
	if err != nil {
		return err
	}
	request.ContentLength = size
	for k, v := range signed.Headers {
		request.Header.Set(k, v)
	}
	if request.Header.Get("Content-Type") == "" {
		request.Header.Set("Content-Type", contentType)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return &gateway.Error{Code: gateway.CodeTransport, Message: "the storage: " + err.Error(), Operation: "fileUpload"}
	}
	defer response.Body.Close()
	if response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 600))
		return &gateway.Error{Code: gateway.CodeOf(response.StatusCode, ""), Status: response.StatusCode, Name: "StorageError",
			Message: fmt.Sprintf("the storage answered %d to the upload: %s", response.StatusCode, strings.TrimSpace(string(body))), Operation: "fileUpload"}
	}
	return nil
}

// ------------------------------------------------------------------------------------------------------------ gateway

func (a *app) versionCommand() *cobra.Command {
	var clientOnly bool
	cmd := &cobra.Command{
		Use:   "version",
		Short: "The versions of dgw and of the gateway",
		Args:  cobra.NoArgs,
	}
	cmd.Flags().BoolVar(&clientOnly, "client", false, "only the version of dgw, without connecting")
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		if clientOnly {
			c, err := a.resolveOutput()
			if err != nil {
				return err
			}
			return c.printValue(versions{DGW: version(), Client: gateway.Version})
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			v, err := c.General.Version(ctx)
			if err != nil {
				return nil, err
			}
			return versions{DGW: version(), Client: gateway.Version, Gateway: v.Version}, nil
		})(cmd, args)
	}
	return cmd
}

type versions struct {
	DGW     string `json:"dgw"`
	Client  string `json:"client"`
	Gateway string `json:"gateway,omitempty"`
}

// resolveOutput is the printer of a command that doesn't connect
func (a *app) resolveOutput() (*printer, error) {
	if a.output != "" {
		return a.printer(a.output)
	}
	if c, err := a.resolve(); err == nil {
		return a.printer(c.output)
	}
	return a.printer(a.getenv("DGW_OUTPUT"))
}

func (a *app) healthCommand() *cobra.Command {
	cmd := &cobra.Command{Use: "health", Short: "Whether the gateway and its schema are well (exit 1 when not)", Args: cobra.NoArgs}
	cmd.RunE = a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.General.Health(ctx) })
	return cmd
}

func (a *app) pingCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:     "ping",
		Short:   "Whether the gateway answers, without checking the schema",
		Example: `  until dgw ping > /dev/null 2>&1; do sleep 1; done   # wait for the gateway`,
		Args:    cobra.NoArgs,
	}
	cmd.RunE = a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.General.Ping(ctx) })
	return cmd
}

func (a *app) schemasCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:     "schemas",
		Short:   "The schemas of the gateway and their state: on the URL of its root (REST, WebSocket)",
		Example: `  dgw schemas --url http://localhost:8080 -o table`,
		Args:    cobra.NoArgs,
	}
	cmd.RunE = a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
		schemas, err := c.General.Schemas(ctx)
		if gateway.IsCode(err, gateway.CodeNotFound) {
			a.warn("schemas is of the root of the gateway: its URL without the schema (http://host:8080)")
		}
		return schemas, err
	})
	return cmd
}

func (a *app) whoamiCommand() *cobra.Command {
	cmd := &cobra.Command{Use: "whoami", Short: "Who the credential is and what it can do: in management (/admin/me) when there is one, else the gateway", Args: cobra.NoArgs}
	byREST := a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.Whoami(ctx) })
	byAdmin := a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) { return c.Me(ctx) })
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		if t, err := a.resolveAdmin(); err == nil && t.url != "" {
			return byAdmin(cmd, args)
		}
		return byREST(cmd, args)
	}
	return cmd
}

// ------------------------------------------------------------------------------------------------------------ profile

func (a *app) profileCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "profile",
		Short: "The gateways dgw knows by a name (their URL, and the variables that have their credentials)",
		Example: `  dgw profile set local --url http://localhost:8080/northwind --api-key-env NORTHWIND_KEY
  dgw profile use local
  dgw -p prod schema entities`,
	}
	list := &cobra.Command{Use: "list", Short: "The profiles, the current one marked", Args: cobra.NoArgs}
	list.RunE = func(*cobra.Command, []string) error {
		config, err := loadConfig(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		p, err := a.printer(a.output)
		if err != nil {
			return err
		}
		type row struct {
			Name      string `json:"name"`
			Current   bool   `json:"current"`
			URL       string `json:"url"`
			APIKeyEnv string `json:"apiKeyEnv,omitempty"`
			TokenEnv  string `json:"tokenEnv,omitempty"`
		}
		rows := []row{}
		for _, name := range sortedKeys(config.Profiles) {
			profile := config.Profiles[name]
			rows = append(rows, row{name, name == config.Current, profile.URL, profile.APIKeyEnv, profile.TokenEnv})
		}
		return p.printValue(rows)
	}
	show := &cobra.Command{Use: "show [name]", Short: "A profile (default the current one)", Args: cobra.MaximumNArgs(1), ValidArgsFunction: a.completeProfiles}
	show.RunE = func(_ *cobra.Command, args []string) error {
		config, err := loadConfig(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		name := config.Current
		if len(args) == 1 {
			name = args[0]
		}
		if name == "" {
			return usageErrorf("no current profile (dgw profile use <name>)")
		}
		profile, err := config.profile(name)
		if err != nil {
			return err
		}
		p, err := a.printer(a.output)
		if err != nil {
			return err
		}
		return p.printValue(map[string]any{"name": name, "profile": profile})
	}
	var set Profile
	setCmd := &cobra.Command{
		Use:   "set <name>",
		Short: "Create or change a profile: only the flags given change",
		Args:  cobra.ExactArgs(1),
	}
	setFlags := setCmd.Flags()
	// these flags are of the profile, not of the connection of this run: new names, so they don't shadow the global ones
	setFlags.StringVar(&set.URL, "url", "", "the URL of the schema (or of the root of the gateway)")
	setFlags.StringVar(&set.AdminURL, "admin-url", "", "the URL of management (dgw login, session, whoami)")
	setFlags.StringVar(&set.User, "user", "", "the user of dgw login")
	setFlags.StringVar(&set.APIKeyEnv, "api-key-env", "", "the variable of the environment that has the API key")
	setFlags.StringVar(&set.APIKeyHeader, "api-key-header", "", "the header of the API key")
	setFlags.StringVar(&set.TokenEnv, "token-env", "", "the variable of the environment that has the token")
	setFlags.StringVar(&set.Stage, "stage", "", "the stage of the queries")
	setFlags.StringVar(&set.Timeout, "timeout", "", "how long an operation can take (30s, 2m)")
	setFlags.StringVar(&set.Output, "output", "", "the format of the results")
	setCmd.RunE = func(cmd *cobra.Command, args []string) error {
		if err := checkEnvName("api-key-env", set.APIKeyEnv); err != nil {
			return err
		}
		if err := checkEnvName("token-env", set.TokenEnv); err != nil {
			return err
		}
		config, err := loadConfig(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		profile, ok := config.Profiles[args[0]]
		if !ok {
			profile = &Profile{}
			config.Profiles[args[0]] = profile
		}
		changed := func(name string) bool { return cmd.Flags().Changed(name) }
		for name, field := range map[string]*string{"url": &profile.URL, "admin-url": &profile.AdminURL, "user": &profile.User, "api-key-env": &profile.APIKeyEnv, "api-key-header": &profile.APIKeyHeader,
			"token-env": &profile.TokenEnv, "stage": &profile.Stage, "timeout": &profile.Timeout, "output": &profile.Output} {
			if changed(name) {
				*field = map[string]string{"url": set.URL, "admin-url": set.AdminURL, "user": set.User, "api-key-env": set.APIKeyEnv, "api-key-header": set.APIKeyHeader,
					"token-env": set.TokenEnv, "stage": set.Stage, "timeout": set.Timeout, "output": set.Output}[name]
			}
		}
		if profile.URL == "" {
			return usageErrorf("the profile %s needs --url", args[0])
		}
		if config.Current == "" {
			config.Current = args[0]
		}
		if err := config.save(); err != nil {
			return err
		}
		a.warn(fmt.Sprintf("the profile %s is in %s", args[0], config.path))
		return nil
	}
	use := &cobra.Command{Use: "use <name>", Short: "The profile of the commands without --profile", Args: cobra.ExactArgs(1), ValidArgsFunction: a.completeProfiles}
	use.RunE = func(_ *cobra.Command, args []string) error {
		config, err := loadConfig(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		if _, err := config.profile(args[0]); err != nil {
			return err
		}
		config.Current = args[0]
		return config.save()
	}
	remove := &cobra.Command{Use: "remove <name>", Aliases: []string{"rm"}, Short: "Remove a profile", Args: cobra.ExactArgs(1), ValidArgsFunction: a.completeProfiles}
	remove.RunE = func(_ *cobra.Command, args []string) error {
		config, err := loadConfig(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		if _, err := config.profile(args[0]); err != nil {
			return err
		}
		delete(config.Profiles, args[0])
		if config.Current == args[0] {
			config.Current = ""
		}
		return config.save()
	}
	cmd.AddCommand(list, show, setCmd, use, remove)
	return cmd
}
