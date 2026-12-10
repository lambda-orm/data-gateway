package cli

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/lambda-orm/data-gateway/packages/client-go/admin"
	"github.com/spf13/cobra"
)

// The commands of λORM on a stage (docs/CLI.md §3.2): the gateway runs them as jobs, in management. Those that change
// the databases or the lambdaORM.yaml show their preview first (on stderr) and ask; --yes runs it without asking,
// --dry-run only shows it (on stdout, in -o). dgw waits for the job and prints its result: exit 1 if it failed.

// jobFlags are the flags of every command of a stage
type jobFlags struct {
	yes, dryRun, wait bool
	source            string
	entities          []string
}

func (f *jobFlags) add(cmd *cobra.Command, previewed, scoped bool) {
	if previewed {
		cmd.Flags().BoolVarP(&f.yes, "yes", "y", false, "run it without asking (a pipeline)")
		cmd.Flags().BoolVar(&f.dryRun, "dry-run", false, "show what it would do and run nothing")
	}
	cmd.Flags().BoolVar(&f.wait, "wait", false, "if the schema is running another command, wait for it to finish")
	if scoped {
		cmd.Flags().StringVar(&f.source, "source", "", "only this source of the stage")
		cmd.Flags().StringSliceVar(&f.entities, "entities", nil, "only these entities (or tables of the database)")
	}
}

// terminal says whether stdin is a terminal (someone to ask)
func (a *app) terminal() bool {
	file, ok := a.in.stdin.(*os.File)
	if !ok {
		return false
	}
	info, err := file.Stat()
	return err == nil && info.Mode()&os.ModeCharDevice != 0
}

// ask writes a question on stderr and reads the answer, a line of the terminal
func (a *app) ask(question string) (string, error) {
	if a.in.consumed {
		return "", usageErrorf("stdin was read already: --yes")
	}
	_, _ = io.WriteString(a.stderr, question)
	line, err := bufio.NewReader(a.in.stdin).ReadString('\n')
	if err != nil && line == "" {
		return "", usageErrorf("no answer: --yes")
	}
	return strings.TrimSpace(line), nil
}

// busyJob is the job a BusyError names
func busyJob(err error) string {
	var gw *gateway.Error
	if !errors.As(err, &gw) || gw.Name != "BusyError" || len(gw.Details) == 0 {
		return ""
	}
	var details struct {
		Running struct {
			ID string `json:"id"`
		} `json:"running"`
	}
	_ = json.Unmarshal(gw.Details, &details)
	return details.Running.ID
}

// stageCommandSpec is how a command of a stage runs
type stageCommandSpec struct {
	command   string
	previewed bool
	flags     *jobFlags
	// what the preview asks (and the run of one without preview: its stage, source, entities)
	request func() (admin.CommandRequest, error)
	// what the run asks besides its preview
	run admin.RunRequest
	// before running a preview: an error stops it (drop asks for the stage)
	confirm func(preview *admin.Preview) error
	// the result printed: an error after it is the exit code (fetch with differences)
	done func(job *admin.Job) error
}

// runStage previews (if it has one), asks, runs and waits for a command of a stage
func (a *app) runStage(spec stageCommandSpec) func(*cobra.Command, []string) error {
	return func(cmd *cobra.Command, args []string) error {
		schema, err := a.schemaRoute()
		if err != nil {
			return err
		}
		request, err := spec.request()
		if err != nil {
			return err
		}
		if request.Stage == "" {
			request.Stage = a.stage
		}
		client, p, done, err := a.adminSession(cmd.Context())
		if err != nil {
			return err
		}
		defer done()
		ctx := cmd.Context()
		run := spec.run
		job, err := a.startStage(ctx, client, p, schema, spec, request, &run)
		if err != nil {
			a.forgetEndedSession(err)
			return err
		}
		if job == nil {
			return nil
		}
		if job.Running() {
			if job, err = client.WaitJob(ctx, schema, job.ID, 0); err != nil {
				return err
			}
		}
		if job.File != "" {
			a.warn("saved in " + job.File + " of the workspace")
		}
		if job.Status == "failed" && job.Error != nil {
			return failedJob(job)
		}
		// without an output asked for, what it did in words; with one (-o json…), its result as the gateway gave it
		if text, ok := humanResult(job); ok && p.format == "" {
			_, err := fmt.Fprint(a.stdout, text)
			if err == nil && spec.done != nil {
				return spec.done(job)
			}
			return err
		}
		if err := p.print(job.Result); err != nil {
			return err
		}
		if spec.done != nil {
			return spec.done(job)
		}
		return nil
	}
}

func (a *app) startStage(ctx context.Context, client *admin.Client, p *printer, schema string, spec stageCommandSpec, request admin.CommandRequest, run *admin.RunRequest) (*admin.Job, error) {
	for {
		if spec.previewed {
			preview, err := client.Preview(ctx, schema, spec.command, request)
			if err != nil {
				return nil, err
			}
			if spec.flags.dryRun {
				return nil, p.print(preview.Raw)
			}
			if !a.showPreview(preview) {
				return nil, nil
			}
			if spec.confirm != nil {
				if err := spec.confirm(preview); err != nil {
					return nil, err
				}
			} else if !spec.flags.yes {
				if !a.terminal() {
					return nil, usageErrorf("%s changes the stage %s: --yes to run it without a terminal (or --dry-run)", spec.command, preview.Stage)
				}
				answer, err := a.ask(fmt.Sprintf("Run %s on the stage %s of %s? [y/N] ", spec.command, preview.Stage, schemaLabel(schema)))
				if err != nil {
					return nil, err
				}
				if a := strings.ToLower(answer); a != "y" && a != "yes" {
					return nil, &failedError{spec.command + " not run"}
				}
			}
			run.PreviewID = preview.PreviewID
		} else {
			run.Stage, run.Source, run.Entities = request.Stage, request.Source, request.Entities
		}
		job, err := client.Run(ctx, schema, spec.command, *run)
		running := busyJob(err)
		if running == "" || !spec.flags.wait {
			return job, err
		}
		a.warn(fmt.Sprintf("waiting for %s to finish", running))
		if _, err := client.WaitJob(ctx, schema, running, 0); err != nil {
			return nil, err
		}
		if !spec.previewed {
			continue
		}
		// the preview is still valid: run it
		job, err = client.Run(ctx, schema, spec.command, *run)
		if busyJob(err) == "" {
			return job, err
		}
	}
}

func schemaLabel(schema string) string {
	if schema == "" {
		return "/"
	}
	return schema
}

// showPreview writes a preview on stderr, to be read: the sentences by source, the diff, the rows, the files. False:
// there is nothing to do.
func (a *app) showPreview(preview *admin.Preview) bool {
	var shown struct {
		Sentences []struct {
			Source    string `json:"source"`
			Sentences []struct {
				Sentence    string  `json:"sentence"`
				Destructive *string `json:"destructive"`
			} `json:"sentences"`
		} `json:"sentences"`
		Diff *struct {
			Added   int `json:"added"`
			Removed int `json:"removed"`
			Hunks   []struct {
				OldStart int `json:"oldStart"`
				NewStart int `json:"newStart"`
				Lines    []struct {
					Op   string `json:"op"`
					Text string `json:"text"`
				} `json:"lines"`
			} `json:"hunks"`
		} `json:"diff"`
		Rows       map[string]int `json:"rows"`
		Files      []string       `json:"files"`
		Migrations []struct {
			Version any `json:"version"`
			Source  any `json:"source"`
			Undo    []struct {
				Sentence string `json:"sentence"`
			} `json:"undo"`
		} `json:"migrations"`
	}
	_ = json.Unmarshal(preview.Raw, &shown)
	var b strings.Builder
	fmt.Fprintf(&b, "%s on the stage %s:\n", preview.Command, preview.Stage)
	for _, source := range shown.Sentences {
		fmt.Fprintf(&b, "-- source %s\n", source.Source)
		for _, s := range source.Sentences {
			b.WriteString(s.Sentence + ";\n")
			if s.Destructive != nil {
				fmt.Fprintf(&b, "   ! can lose data: %s (--allow-destructive)\n", *s.Destructive)
			}
		}
	}
	if d := shown.Diff; d != nil {
		fmt.Fprintf(&b, "lambdaORM.yaml: +%d -%d\n", d.Added, d.Removed)
		for _, h := range d.Hunks {
			fmt.Fprintf(&b, "@@ -%d +%d @@\n", h.OldStart, h.NewStart)
			for _, l := range h.Lines {
				b.WriteString(l.Op + l.Text + "\n")
			}
		}
	}
	for entity, rows := range shown.Rows {
		fmt.Fprintf(&b, "%s: %d rows\n", entity, rows)
	}
	for _, file := range shown.Files {
		b.WriteString("seed " + file + "\n")
	}
	for _, m := range shown.Migrations {
		fmt.Fprintf(&b, "-- undo %v (%v)\n", m.Version, m.Source)
		for _, u := range m.Undo {
			b.WriteString(u.Sentence + ";\n")
		}
	}
	nothing := len(shown.Sentences) == 0 && len(shown.Rows) == 0 && len(shown.Files) == 0 && len(shown.Migrations) == 0 &&
		(shown.Diff == nil || shown.Diff.Added+shown.Diff.Removed == 0)
	if nothing {
		b.WriteString("nothing to do\n")
	}
	_, _ = io.WriteString(a.stderr, b.String())
	return !nothing
}

// dataOf is the JSON of -d (a text, @file or -)
func (a *app) dataOf(flag, data string) (any, error) {
	if data == "" {
		return nil, usageErrorf("-d (--data) is the data: a JSON, @file or -")
	}
	value, err := a.in.data(data, nil)
	if err != nil {
		return nil, usageErrorf("%s: %v", flag, err)
	}
	return value, nil
}

func (a *app) stageCommands() []*cobra.Command {
	scoped := func(f *jobFlags) func() (admin.CommandRequest, error) {
		return func() (admin.CommandRequest, error) {
			return admin.CommandRequest{Source: f.source, Entities: f.entities}, nil
		}
	}
	none := func() (admin.CommandRequest, error) { return admin.CommandRequest{}, nil }

	var pushFlags jobFlags
	var pushDestructive bool
	push := &cobra.Command{
		Use:   "push",
		Short: "Bring the databases of the stage to the schema (ddl; what can lose data, with --allow-destructive)",
		Example: `  dgw push --schema shop
  dgw push --stage prod --yes --allow-destructive
  dgw push --dry-run -o json`,
		Args: cobra.NoArgs,
	}
	pushFlags.add(push, true, true)
	push.Flags().BoolVar(&pushDestructive, "allow-destructive", false, "run what can lose data too (the action destructive)")
	push.RunE = func(cmd *cobra.Command, args []string) error {
		return a.runStage(stageCommandSpec{command: "push", previewed: true, flags: &pushFlags, request: scoped(&pushFlags), run: admin.RunRequest{AllowDestructive: pushDestructive}})(cmd, args)
	}

	var pullFlags jobFlags
	var keep bool
	pull := &cobra.Command{
		Use:   "pull",
		Short: "Bring what the databases of the stage have to the lambdaORM.yaml (config.write), keeping its comments",
		Example: `  dgw pull --schema shop
  dgw pull --entities customers,orders --keep`,
		Args: cobra.NoArgs,
	}
	pullFlags.add(pull, true, true)
	pull.Flags().BoolVar(&keep, "keep", false, "keep the entities, properties and relations the databases don't have")
	pull.RunE = func(cmd *cobra.Command, args []string) error {
		request := func() (admin.CommandRequest, error) {
			r, _ := scoped(&pullFlags)()
			r.Keep = keep
			return r, nil
		}
		return a.runStage(stageCommandSpec{command: "pull", previewed: true, flags: &pullFlags, request: request})(cmd, args)
	}

	var fetchFlags jobFlags
	fetch := &cobra.Command{
		Use:   "fetch",
		Short: "What the databases of the stage have that the schema doesn't, and the other way round (exit 1 if they differ)",
		Args:  cobra.NoArgs,
	}
	fetchFlags.add(fetch, false, true)
	fetch.RunE = func(cmd *cobra.Command, args []string) error {
		differ := func(job *admin.Job) error {
			var mappings []struct {
				Entities []json.RawMessage `json:"entities"`
			}
			_ = json.Unmarshal(job.Result, &mappings)
			for _, m := range mappings {
				if len(m.Entities) > 0 {
					return &failedError{"the databases and the schema differ"}
				}
			}
			return nil
		}
		return a.runStage(stageCommandSpec{command: "fetch", flags: &fetchFlags, request: scoped(&fetchFlags), done: differ})(cmd, args)
	}

	var dropFlags jobFlags
	var dropConfirm string
	drop := &cobra.Command{
		Use:     "drop",
		Short:   "Drop the tables of the stage (ddl): asks to write the stage, or --confirm <stage>",
		Example: `  dgw drop --stage dev --confirm dev`,
		Args:    cobra.NoArgs,
	}
	dropFlags.add(drop, true, true)
	drop.Flags().StringVar(&dropConfirm, "confirm", "", "the stage again")
	drop.RunE = func(cmd *cobra.Command, args []string) error {
		confirm := func(preview *admin.Preview) error {
			if dropConfirm != "" {
				if dropConfirm != preview.Stage {
					return usageErrorf("to drop the stage %s, --confirm %s", preview.Stage, preview.Stage)
				}
				return nil
			}
			if !a.terminal() {
				return usageErrorf("to drop the stage %s, --confirm %s", preview.Stage, preview.Stage)
			}
			answer, err := a.ask(fmt.Sprintf("Write the stage (%s) to drop its tables: ", preview.Stage))
			if err != nil {
				return err
			}
			if answer != preview.Stage {
				return &failedError{"drop not run"}
			}
			return nil
		}
		return a.runStage(stageCommandSpec{command: "drop", previewed: true, flags: &dropFlags, request: scoped(&dropFlags), confirm: confirm})(cmd, args)
	}

	var importFlags jobFlags
	var importData string
	importCmd := &cobra.Command{
		Use:     "import",
		Short:   "Import data (as export gives it) into the stage (stage.import)",
		Example: `  dgw import -d @data.json --stage dev --yes`,
		Args:    cobra.NoArgs,
	}
	importFlags.add(importCmd, true, false)
	importCmd.Flags().StringVarP(&importData, "data", "d", "", "the data: a JSON, @file or -")
	importCmd.RunE = func(cmd *cobra.Command, args []string) error {
		request := func() (admin.CommandRequest, error) {
			data, err := a.dataOf("--data", importData)
			return admin.CommandRequest{Data: data}, err
		}
		return a.runStage(stageCommandSpec{command: "import", previewed: true, flags: &importFlags, request: request})(cmd, args)
	}

	var exportFlags jobFlags
	var save bool
	export := &cobra.Command{
		Use:     "export",
		Short:   "Export all the data of the stage (stage.export): to stdout, and with --save also to data/ of the workspace",
		Example: `  dgw export --stage prod > data.json`,
		Args:    cobra.NoArgs,
	}
	exportFlags.add(export, false, false)
	export.Flags().BoolVar(&save, "save", false, "also save it in data/ of the workspace (workbench.write)")
	export.RunE = func(cmd *cobra.Command, args []string) error {
		return a.runStage(stageCommandSpec{command: "export", flags: &exportFlags, request: none, run: admin.RunRequest{Save: save}})(cmd, args)
	}

	introspect := func(command, short string) *cobra.Command {
		var flags jobFlags
		var data, name string
		cmd := &cobra.Command{
			Use:     command,
			Short:   short,
			Example: fmt.Sprintf("  dgw %s -d @countries.json -n Countries", command),
			Args:    cobra.NoArgs,
		}
		flags.add(cmd, true, false)
		cmd.Flags().StringVarP(&data, "data", "d", "", "what to read the entities from: a JSON (an object or a list), @file or -")
		cmd.Flags().StringVarP(&name, "name", "n", "", "the name of the entity of the data")
		cmd.RunE = func(c *cobra.Command, args []string) error {
			if name == "" {
				return usageErrorf("-n (--name) is the name of the entity of the data")
			}
			request := func() (admin.CommandRequest, error) {
				value, err := a.dataOf("--data", data)
				return admin.CommandRequest{Data: value, Name: name}, err
			}
			return a.runStage(stageCommandSpec{command: command, previewed: true, flags: &flags, request: request})(c, args)
		}
		return cmd
	}

	var migrateFlags jobFlags
	var list bool
	var to string
	var migrateDestructive bool
	migrate := &cobra.Command{
		Use:   "migrate",
		Short: "The migrations of the stage (--list, read), or go back to one (--to, ddl)",
		Example: `  dgw migrate --list
  dgw migrate --to 261210120000 --yes`,
		Args: cobra.NoArgs,
	}
	migrateFlags.add(migrate, true, false)
	migrate.Flags().BoolVar(&list, "list", false, "list the migrations, the newest first")
	migrate.Flags().StringVar(&to, "to", "", "the version to go back to (as --list shows them)")
	migrate.Flags().BoolVar(&migrateDestructive, "allow-destructive", false, "run what can lose data too (the action destructive)")
	migrate.RunE = func(cmd *cobra.Command, args []string) error {
		if list == (to != "") {
			return usageErrorf("--list or --to <version>")
		}
		if list {
			return a.runStage(stageCommandSpec{command: "migrations", flags: &migrateFlags, request: none})(cmd, args)
		}
		request := func() (admin.CommandRequest, error) { return admin.CommandRequest{Version: to}, nil }
		return a.runStage(stageCommandSpec{command: "migrate", previewed: true, flags: &migrateFlags, request: request, run: admin.RunRequest{AllowDestructive: migrateDestructive}})(cmd, args)
	}

	var seedFlags jobFlags
	seed := &cobra.Command{
		Use:   "seed",
		Short: "Import the seed files of the stage (stages[].seed; stage.import)",
		Args:  cobra.NoArgs,
	}
	seedFlags.add(seed, true, false)
	seed.RunE = func(cmd *cobra.Command, args []string) error {
		return a.runStage(stageCommandSpec{command: "seed", previewed: true, flags: &seedFlags, request: none})(cmd, args)
	}

	var testFlags jobFlags
	var functions []string
	test := &cobra.Command{
		Use:     "test",
		Short:   "Run the tests of the functions and scripts of the schema (config.write)",
		Example: `  dgw test -f Crm.fullName,Crm --stage dev`,
		Args:    cobra.NoArgs,
	}
	testFlags.add(test, false, false)
	test.Flags().StringSliceVarP(&functions, "functions", "f", nil, "only these functions, namespaces or projects")
	test.RunE = func(cmd *cobra.Command, args []string) error {
		return a.runStage(stageCommandSpec{command: "test", flags: &testFlags, request: none, run: admin.RunRequest{Functions: functions}})(cmd, args)
	}

	jobs := &cobra.Command{
		Use:   "jobs [id]",
		Short: "The last jobs of the schema, or one with its result",
		Args:  cobra.MaximumNArgs(1),
	}
	jobs.RunE = func(cmd *cobra.Command, args []string) error {
		return a.withSchema(func(ctx context.Context, c *admin.Client, schema string) (any, error) {
			if len(args) == 1 {
				return c.Job(ctx, schema, args[0])
			}
			return c.Jobs(ctx, schema)
		})(cmd, args)
	}

	return []*cobra.Command{
		push, pull, fetch, drop, importCmd, export,
		introspect("introspect", "Put in the lambdaORM.yaml the entities of some data (config.write); a push creates them"),
		introspect("incorporate", "Put in the lambdaORM.yaml the entities of some data, push them and import the data (config.write, ddl, stage.import)"),
		migrate, seed, test, jobs,
	}
}
