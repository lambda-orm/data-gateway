package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/spf13/cobra"
)

// queryFlags are the data and the options of a command that runs a query
type queryFlags struct {
	data         string
	vars         []string
	view         string
	context      []string
	includeNull  bool
	includeEmpty bool
	wait         bool
	interval     time.Duration
}

func (f *queryFlags) add(cmd *cobra.Command, withData, withWait bool) {
	flags := cmd.Flags()
	if withData {
		flags.StringVarP(&f.data, "data", "d", "", "the data of the query: JSON, @file or - (stdin)")
		flags.StringArrayVarP(&f.vars, "var", "v", nil, "a variable, name=value: the value as JSON when it is one, else a text (repeatable)")
	}
	flags.StringVar(&f.view, "view", "", "the view of λORM to run it in")
	flags.StringArrayVar(&f.context, "context", nil, "a value of the context of the request, name=value (repeatable)")
	flags.BoolVar(&f.includeNull, "include-null", false, "keep the properties whose value is null")
	flags.BoolVar(&f.includeEmpty, "include-empty", false, `keep the properties whose value is "" or []`)
	if withWait {
		flags.BoolVar(&f.wait, "wait", false, "a write that waits for approval: wait until it is decided, and give its result")
		flags.DurationVar(&f.interval, "interval", 2*time.Second, "with --wait, how often to ask for the approval")
	}
}

func (f *queryFlags) options() (*gateway.QueryOptions, error) {
	o := &gateway.QueryOptions{View: f.view, IncludeNull: f.includeNull, IncludeEmpty: f.includeEmpty}
	if len(f.context) > 0 {
		values, err := variables(f.context, "--context")
		if err != nil {
			return nil, err
		}
		o.Context = values
	}
	if o.View == "" && !o.IncludeNull && !o.IncludeEmpty && o.Context == nil {
		return nil, nil
	}
	return o, nil
}

// settled is the result of a write: with --wait, the one after its approval
func (a *app) settled(ctx context.Context, c *gateway.Client, raw json.RawMessage, f *queryFlags) (any, error) {
	if !f.wait {
		return raw, nil
	}
	var result any
	if json.Unmarshal(raw, &result) != nil {
		return raw, nil
	}
	pending, ok := gateway.IsApprovalPending(result)
	if !ok {
		return raw, nil
	}
	a.warn("waiting for the approval " + pending.Approval + " (" + pending.Message + ")")
	return a.waitApproval(ctx, c, pending.Approval, f.interval)
}

// waitApproval asks for an approval until it is decided: its result when done, an error when not
func (a *app) waitApproval(ctx context.Context, c *gateway.Client, id string, interval time.Duration) (any, error) {
	for {
		approval, err := c.Approval(ctx, id)
		if err != nil {
			return nil, err
		}
		switch approval.Status {
		case "pending", "approved":
		case "done":
			return approval.Result, nil
		default:
			reason := approval.Reason
			if reason == "" {
				reason = approval.Error
			}
			return nil, &failedError{fmt.Sprintf("the approval %s is %s: %s", id, approval.Status, reason)}
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(interval):
		}
	}
}

func (a *app) addCommands() {
	a.root.AddGroup(
		&cobra.Group{ID: "query", Title: "Queries:"},
		&cobra.Group{ID: "schema", Title: "The schema and its data:"},
		&cobra.Group{ID: "commands", Title: "The commands of λORM on a stage (management):"},
		&cobra.Group{ID: "gateway", Title: "The gateway:"},
		&cobra.Group{ID: "session", Title: "Sessions of management:"},
		&cobra.Group{ID: "config", Title: "Configuration:"},
	)
	for _, cmd := range []*cobra.Command{a.executeCommand(), a.streamCommand(), a.queryCommand(), a.queriesCommand(), a.scriptCommand(), a.queuedCommand(), a.planCommand()} {
		cmd.GroupID = "query"
		a.root.AddCommand(cmd)
	}
	for _, name := range []string{"metadata", "model", "parameters", "constraints"} {
		cmd := a.describeQueryCommand(name)
		cmd.GroupID = "query"
		a.root.AddCommand(cmd)
	}
	for _, cmd := range []*cobra.Command{a.approvalCommand(), a.subscribeCommand(), a.listenCommand()} {
		cmd.GroupID = "query"
		a.root.AddCommand(cmd)
	}
	for _, cmd := range []*cobra.Command{a.schemaCommand(), a.stageCommand(), a.filesCommand()} {
		cmd.GroupID = "schema"
		a.root.AddCommand(cmd)
	}
	for _, cmd := range append(a.stageCommands(), a.codeCommands()...) {
		cmd.GroupID = "commands"
		a.root.AddCommand(cmd)
	}
	for _, cmd := range []*cobra.Command{a.versionCommand(), a.healthCommand(), a.pingCommand(), a.schemasCommand(), a.whoamiCommand()} {
		cmd.GroupID = "gateway"
		a.root.AddCommand(cmd)
	}
	for _, cmd := range []*cobra.Command{a.loginCommand(), a.logoutCommand(), a.sessionCommand()} {
		cmd.GroupID = "session"
		a.root.AddCommand(cmd)
	}
	// a command of commands: an unknown one is a mistake (exit 2), not its help
	for _, cmd := range a.root.Commands() {
		if cmd.HasSubCommands() && cmd.RunE == nil {
			cmd.Args = cobra.ArbitraryArgs
			cmd.RunE = groupRun
		}
	}
	profile := a.profileCommand()
	profile.Args, profile.RunE = cobra.ArbitraryArgs, groupRun
	profile.GroupID = "config"
	a.root.AddCommand(profile)
	a.root.SetCompletionCommandGroupID("config")
	a.root.SetHelpCommandGroupID("config")
}

// groupRun is the run of a command of commands: its help, or an unknown command
func groupRun(cmd *cobra.Command, args []string) error {
	if len(args) > 0 {
		return usageErrorf("unknown command %q for %q (%s --help)", args[0], cmd.CommandPath(), cmd.CommandPath())
	}
	return cmd.Help()
}

// ------------------------------------------------------------------------------------------------------------ queries

func (a *app) executeCommand() *cobra.Command {
	f := &queryFlags{}
	cmd := &cobra.Command{
		Use:     "execute <query>",
		Aliases: []string{"exec", "x"},
		Short:   "Run a query of λORM: its rows, or what a write answers",
		Long:    "Run a query of λORM, given as its text, @file or - (stdin), with its variables in --data and --var.",
		Example: `  dgw execute 'Products.filter(p => p.price > min).map(p => [p.name, p.price])' --var min=50
  dgw x 'Categories.insert()' -d '{"name":"Snacks"}'
  dgw x @query.txt -d - < data.json`,
		Args: cobra.ExactArgs(1),
	}
	f.add(cmd, true, true)
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		query, data, options, err := a.queryInput(args[0], f)
		if err != nil {
			return err
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			raw, err := gateway.ExecuteInto[json.RawMessage](ctx, c, query, data, options)
			if err != nil {
				return nil, err
			}
			return a.settled(ctx, c, raw, f)
		})(cmd, args)
	}
	return cmd
}

func (a *app) streamCommand() *cobra.Command {
	f := &queryFlags{}
	var batchSize, maxRows, limit int
	cmd := &cobra.Command{
		Use:     "stream <query>",
		Aliases: []string{"st"},
		Short:   "Read a query in streaming: its rows as the gateway reads them, one per line (gateway ≥ 8.2)",
		Long: `Read a query in streaming (http(s):// and ws(s)://, a gateway ≥ 8.2): its rows as the gateway reads them, in
batches of --batch-size, without the whole result in memory. With -o ndjson (its default) or raw each row is written
as it comes; json, yaml and table wait for all of them. --limit stops after that many rows (the gateway stops
reading). Only reads: a write is an error.`,
		Example: `  dgw stream 'Orders.include(p => p.details)' --batch-size 500 > orders.ndjson
  dgw stream 'Products.map(p => [p.name, p.price])' -o raw | while IFS=$'\t' read name price; do …; done
  dgw st 'Customers.map(p => p.id)' --limit 10`,
		Args: cobra.ExactArgs(1),
	}
	f.add(cmd, true, false)
	cmd.Flags().IntVar(&batchSize, "batch-size", 0, "the rows of each batch (1 to 10 000; the gateway's default when 0)")
	cmd.Flags().IntVar(&maxRows, "max-rows", 0, "the most rows the query may give: more is an error (the role's maxRows, when lower)")
	cmd.Flags().IntVar(&limit, "limit", 0, "stop after this many rows")
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		query, data, options, err := a.queryInput(args[0], f)
		if err != nil {
			return err
		}
		if batchSize != 0 || maxRows != 0 {
			if options == nil {
				options = &gateway.QueryOptions{}
			}
			options.BatchSize, options.MaxRows = batchSize, maxRows
		}
		client, p, err := a.connect(cmd.Context())
		if err != nil {
			return err
		}
		defer client.Close()
		if p.format == "" {
			p.format = "ndjson"
		}
		stream, err := client.Stream(cmd.Context(), query, data, options)
		if err != nil {
			return err
		}
		defer stream.Close()
		// ndjson and raw: a row per line, as it comes; the others need all of them
		each := p.format == "ndjson" || p.format == "raw"
		var all []json.RawMessage
		rows := 0
		for stream.Next() {
			batch := stream.Batch()
			if limit > 0 && rows+len(batch) > limit {
				batch = batch[:limit-rows]
			}
			rows += len(batch)
			if each {
				list, err := json.Marshal(batch)
				if err != nil {
					return err
				}
				if err := p.print(list); err != nil {
					return err
				}
			} else {
				all = append(all, batch...)
			}
			if limit > 0 && rows >= limit {
				break
			}
		}
		if err := stream.Err(); err != nil {
			return err
		}
		if each {
			return nil
		}
		if all == nil {
			all = []json.RawMessage{}
		}
		list, err := json.Marshal(all)
		if err != nil {
			return err
		}
		return p.print(list)
	}
	return cmd
}

// queryInput is the text, the data and the options of a command that runs a query
func (a *app) queryInput(arg string, f *queryFlags) (string, any, *gateway.QueryOptions, error) {
	query, err := a.in.text(arg)
	if err != nil {
		return "", nil, nil, err
	}
	data, err := a.in.data(f.data, f.vars)
	if err != nil {
		return "", nil, nil, err
	}
	options, err := f.options()
	return query, data, options, err
}

func (a *app) queryCommand() *cobra.Command {
	f := &queryFlags{}
	cmd := &cobra.Command{
		Use:     "query <name>",
		Aliases: []string{"q"},
		Short:   "Run a query of the projects of the schema by its name ([<namespace>.]<query>)",
		Example: `  dgw query Northwind.customersOf --var country=Germany
  dgw queries -o table   # the queries this credential can use`,
		Args: cobra.ExactArgs(1),
	}
	f.add(cmd, true, true)
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		data, err := a.in.data(f.data, f.vars)
		if err != nil {
			return err
		}
		options, err := f.options()
		if err != nil {
			return err
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			raw, err := gateway.QueryInto[json.RawMessage](ctx, c, args[0], data, options)
			if err != nil {
				return nil, err
			}
			return a.settled(ctx, c, raw, f)
		})(cmd, args)
	}
	return cmd
}

func (a *app) queriesCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "queries",
		Short: "The queries of the projects that this credential can use, with their parameters (REST, WebSocket)",
		Args:  cobra.NoArgs,
	}
	cmd.RunE = a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.Queries(ctx) })
	return cmd
}

func (a *app) scriptCommand() *cobra.Command {
	f := &queryFlags{}
	var timeout time.Duration
	var maxIterations int
	cmd := &cobra.Command{
		Use:     "script <script>",
		Short:   "Run a script of λORM in one transaction (the gateway needs scripts.enabled)",
		Example: `  dgw script @load.3xpr -d @rows.json`,
		Args:    cobra.ExactArgs(1),
	}
	f.add(cmd, true, true)
	cmd.Flags().DurationVar(&timeout, "script-timeout", 0, "past it the loops of the script stop and its transaction rolls back")
	cmd.Flags().IntVar(&maxIterations, "max-iterations", 0, "of all the loops of the script together")
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		script, data, options, err := a.queryInput(args[0], f)
		if err != nil {
			return err
		}
		var scriptOptions *gateway.ScriptOptions
		if options != nil || timeout > 0 || maxIterations > 0 {
			scriptOptions = &gateway.ScriptOptions{Timeout: int(timeout.Milliseconds()), MaxIterations: maxIterations}
			if options != nil {
				scriptOptions.QueryOptions = *options
			}
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			raw, err := gateway.ExecuteScriptInto[json.RawMessage](ctx, c, script, data, scriptOptions)
			if err != nil {
				return nil, err
			}
			return a.settled(ctx, c, raw, f)
		})(cmd, args)
	}
	return cmd
}

func (a *app) queuedCommand() *cobra.Command {
	f := &queryFlags{}
	var topic string
	var chunk int
	cmd := &cobra.Command{
		Use:   "queued <query>",
		Short: "Queue a query to a topic: the gateway runs it in the background",
		Args:  cobra.ExactArgs(1),
	}
	f.add(cmd, true, false)
	cmd.Flags().StringVar(&topic, "topic", "", "the topic of the queue (required)")
	cmd.Flags().IntVar(&chunk, "chunk", 0, "the rows of each message")
	_ = cmd.MarkFlagRequired("topic")
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		query, data, options, err := a.queryInput(args[0], f)
		if err != nil {
			return err
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			return c.ExecuteQueued(ctx, query, topic, data, chunk, options)
		})(cmd, args)
	}
	return cmd
}

func (a *app) planCommand() *cobra.Command {
	f := &queryFlags{}
	cmd := &cobra.Command{
		Use:   "plan <query>",
		Short: "The sentences a query would run, on which source and dialect, without running it",
		Args:  cobra.ExactArgs(1),
	}
	f.add(cmd, false, false)
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		query, err := a.in.text(args[0])
		if err != nil {
			return err
		}
		options, err := f.options()
		if err != nil {
			return err
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) { return c.Plan(ctx, query, options) })(cmd, args)
	}
	return cmd
}

func (a *app) describeQueryCommand(name string) *cobra.Command {
	short := map[string]string{
		"metadata":    "What a query reads and returns",
		"model":       "The properties a query returns, with their types",
		"parameters":  "The variables a query needs, with their types",
		"constraints": "The constraints a write checks",
	}[name]
	cmd := &cobra.Command{Use: name + " <query>", Short: short, Args: cobra.ExactArgs(1)}
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		query, err := a.in.text(args[0])
		if err != nil {
			return err
		}
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			switch name {
			case "metadata":
				return c.Metadata(ctx, query)
			case "model":
				return c.Model(ctx, query)
			case "parameters":
				return c.Parameters(ctx, query)
			}
			return c.Constraints(ctx, query)
		})(cmd, args)
	}
	return cmd
}

func (a *app) approvalCommand() *cobra.Command {
	var wait bool
	var interval time.Duration
	cmd := &cobra.Command{
		Use:   "approval <id>",
		Short: "The state of a write that waits for a person to approve it",
		Args:  cobra.ExactArgs(1),
	}
	cmd.Flags().BoolVar(&wait, "wait", false, "wait until it is decided: its result when done, exit 1 when rejected, failed or expired")
	cmd.Flags().DurationVar(&interval, "interval", 2*time.Second, "with --wait, how often to ask")
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		return a.run(func(ctx context.Context, c *gateway.Client) (any, error) {
			if wait {
				return a.waitApproval(ctx, c, args[0], interval)
			}
			return c.Approval(ctx, args[0])
		})(cmd, args)
	}
	return cmd
}

// ------------------------------------------------------------------------------------------------- notifications (ws)

// stream prints the events of a ws connection as NDJSON until ctx ends or count of them arrived
func (a *app) stream(cmd *cobra.Command, count int, start func(ctx context.Context, c *gateway.Client, emit func(any)) (func(), error)) error {
	client, _, err := a.connect(cmd.Context())
	if err != nil {
		return err
	}
	defer client.Close()
	ctx, cancel := context.WithCancel(cmd.Context())
	defer cancel()
	p := &printer{out: a.stdout, format: "ndjson"}
	events := make(chan any, 64)
	emit := func(e any) {
		select {
		case events <- e:
		case <-ctx.Done():
		}
	}
	stop, err := start(ctx, client, emit)
	if err != nil {
		return err
	}
	defer stop()
	for n := 0; count == 0 || n < count; n++ {
		select {
		case <-ctx.Done():
			return nil
		case e := <-events:
			if err := p.printValue(e); err != nil {
				return err
			}
		}
	}
	return nil
}

func (a *app) subscribeCommand() *cobra.Command {
	var entity, query, name, data string
	var vars []string
	var count int
	cmd := &cobra.Command{
		Use:   "subscribe (--entity <entity> | --query <query> | --name <query>)",
		Short: "Follow the writes of an entity or the result of a query, as NDJSON (ws:// only)",
		Long: `Follow the writes of an entity (each one: its action, the keys its view sees, the count) or the result of a
query, a named one too (its result now, and again when it changes): one JSON per line until Ctrl-C or --count.`,
		Example: `  dgw subscribe --url ws://localhost:8083/northwind --entity Orders
  dgw subscribe --query 'Products.filter(p => p.stock < 5).map(p => p.name)' --count 2`,
		Args: cobra.NoArgs,
	}
	cmd.Flags().StringVar(&entity, "entity", "", "the entity whose writes to follow")
	cmd.Flags().StringVar(&query, "query", "", "the query whose result to follow (its text, @file or -)")
	cmd.Flags().StringVar(&name, "name", "", "the query of the projects whose result to follow")
	cmd.Flags().StringVarP(&data, "data", "d", "", "the data of the query: JSON, @file or - (stdin)")
	cmd.Flags().StringArrayVarP(&vars, "var", "v", nil, "a variable of the query, name=value (repeatable)")
	cmd.Flags().IntVar(&count, "count", 0, "stop after this many events (the first result of a query is one)")
	cmd.MarkFlagsOneRequired("entity", "query", "name")
	cmd.MarkFlagsMutuallyExclusive("entity", "query", "name")
	cmd.RunE = func(cmd *cobra.Command, _ []string) error {
		target := gateway.SubscribeTarget{Entity: entity, Name: name}
		if query != "" {
			text, err := a.in.text(query)
			if err != nil {
				return err
			}
			target.Query = text
		}
		if entity == "" {
			values, err := a.in.data(data, vars)
			if err != nil {
				return err
			}
			target.Data = values
		}
		return a.stream(cmd, count, func(ctx context.Context, c *gateway.Client, emit func(any)) (func(), error) {
			s, err := c.Subscribe(ctx, target, func(e gateway.Event) {
				event := map[string]any{"type": e.Type}
				for k, v := range e.Params {
					event[k] = v
				}
				emit(event)
			})
			if err != nil {
				return nil, err
			}
			if entity == "" {
				emit(map[string]any{"type": "query.result", "subscription": s.ID, "result": s.Result})
			}
			return func() { _ = s.Unsubscribe(context.Background()) }, nil
		})
	}
	return cmd
}

func (a *app) listenCommand() *cobra.Command {
	var count int
	cmd := &cobra.Command{
		Use:       "listen <event>...",
		Short:     "Print the notifications of the gateway as NDJSON (ws:// only): schema.statusChanged, queue.completed…",
		Example:   `  dgw listen schema.statusChanged --url ws://localhost:8083/northwind`,
		Args:      cobra.MinimumNArgs(1),
		ValidArgs: []string{gateway.EventSchemaStatusChanged, gateway.EventQueueCompleted, gateway.EventQueueFailed},
	}
	cmd.Flags().IntVar(&count, "count", 0, "stop after this many notifications")
	cmd.RunE = func(cmd *cobra.Command, args []string) error {
		return a.stream(cmd, count, func(_ context.Context, c *gateway.Client, emit func(any)) (func(), error) {
			var offs []func()
			for _, event := range args {
				event := event
				off, err := c.On(event, func(params json.RawMessage) {
					emit(map[string]any{"event": event, "params": params})
				})
				if err != nil {
					return nil, err
				}
				offs = append(offs, off)
			}
			return func() {
				for _, off := range offs {
					off()
				}
			}, nil
		})
	}
	return cmd
}
