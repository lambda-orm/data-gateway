package cli

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/lambda-orm/data-gateway/packages/client-go/admin"
)

// What a command of a stage did, to be read by a person: what dgw prints when no output was asked for (-o, the
// profile or DGW_OUTPUT). With -o json, yaml… it prints the result of the gateway as it is, for scripts.

// where is the stage and the schema of a job: "on the stage default of lab"
func where(job *admin.Job) string {
	text := "on the stage " + job.Stage
	if job.Stage == "" {
		text = "on the default stage"
	}
	if job.Source != "" {
		text += ", source " + job.Source
	}
	return text + " of " + schemaLabel(job.Schema)
}

// took is how long a job took: " in 0.1 s" (nothing when its times are not known)
func took(job *admin.Job) string {
	start, err1 := time.Parse(time.RFC3339Nano, job.StartedAt)
	end, err2 := time.Parse(time.RFC3339Nano, job.FinishedAt)
	if err1 != nil || err2 != nil {
		return ""
	}
	d := end.Sub(start)
	if d < time.Second {
		return fmt.Sprintf(" in %d ms", d.Milliseconds())
	}
	return fmt.Sprintf(" in %.1f s", d.Seconds())
}

func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

// sentences are the lines of the sentences a job ran (push, drop, migrate, introspect, incorporate): ✓ or ✗ and
// what failed
func sentences(raw json.RawMessage, b *strings.Builder) (run, failed int) {
	var results []struct {
		Description string  `json:"description"`
		Error       *string `json:"error"`
	}
	_ = json.Unmarshal(raw, &results)
	for _, r := range results {
		run++
		if r.Error != nil && *r.Error != "" {
			failed++
			fmt.Fprintf(b, "  ✗ %s: %s\n", r.Description, *r.Error)
			continue
		}
		fmt.Fprintf(b, "  ✓ %s\n", r.Description)
	}
	return run, failed
}

// rows is "Countries 250, States 10" (sorted by name) and their total
func rows(byEntity map[string]int) (string, int) {
	names := make([]string, 0, len(byEntity))
	total := 0
	for name, n := range byEntity {
		names = append(names, name)
		total += n
	}
	sort.Strings(names)
	parts := make([]string, len(names))
	for i, name := range names {
		parts[i] = fmt.Sprintf("%s %d", name, byEntity[name])
	}
	return strings.Join(parts, ", "), total
}

// humanResult is what a finished job did, in words; ok false: it has no summary (its result is data, as export's)
func humanResult(job *admin.Job) (text string, ok bool) {
	var b strings.Builder
	head := func(format string, a ...any) {
		fmt.Fprintf(&b, "✓ "+format+"\n", a...)
	}
	switch job.Command {
	case "push", "drop", "migrate":
		var body strings.Builder
		run, failed := sentences(job.Result, &body)
		verb := map[string]string{"push": "pushed", "drop": "dropped", "migrate": "migrated"}[job.Command]
		switch {
		case run == 0:
			head("nothing to %s %s", job.Command, where(job))
		case failed > 0:
			fmt.Fprintf(&b, "✗ %s %s: %d of %s failed%s\n", job.Command, where(job), failed, plural(run, "sentence", "sentences"), took(job))
		default:
			head("%s %s: %s run%s", verb, where(job), plural(run, "sentence", "sentences"), took(job))
		}
		b.WriteString(body.String())
	case "import":
		var result struct {
			Imported map[string]int `json:"imported"`
		}
		_ = json.Unmarshal(job.Result, &result)
		list, total := rows(result.Imported)
		head("imported %s %s%s", plural(total, "row", "rows"), where(job), took(job))
		if list != "" {
			fmt.Fprintf(&b, "  %s\n", list)
		}
	case "seed":
		var files []struct {
			File     string `json:"file"`
			Entities []struct {
				Entity   string `json:"entity"`
				Inserted int    `json:"inserted"`
			} `json:"entities"`
		}
		_ = json.Unmarshal(job.Result, &files)
		if len(files) == 0 {
			head("nothing to seed %s (stages[].seed has no files)", where(job))
			break
		}
		head("seeded %s %s%s", plural(len(files), "file", "files"), where(job), took(job))
		for _, f := range files {
			byEntity := map[string]int{}
			for _, e := range f.Entities {
				byEntity[e.Entity] += e.Inserted
			}
			list, total := rows(byEntity)
			fmt.Fprintf(&b, "  %s: %s (%s)\n", f.File, plural(total, "new row", "new rows"), list)
		}
	case "pull", "introspect", "incorporate":
		var result struct {
			File    string          `json:"file"`
			Added   int             `json:"added"`
			Removed int             `json:"removed"`
			Results json.RawMessage `json:"results"`
		}
		_ = json.Unmarshal(job.Result, &result)
		head("%s %s: %s updated (+%d −%d lines)%s", job.Command, where(job), result.File, result.Added, result.Removed, took(job))
		sentences(result.Results, &b)
	case "fetch":
		var mappings []struct {
			Entities []struct {
				Name        string   `json:"name"`
				Differences []string `json:"differences"`
			} `json:"entities"`
		}
		_ = json.Unmarshal(job.Result, &mappings)
		var body strings.Builder
		differ := 0
		for _, m := range mappings {
			for _, e := range m.Entities {
				differ++
				fmt.Fprintf(&body, "  %s: %s\n", e.Name, strings.Join(e.Differences, ", "))
			}
		}
		if differ == 0 {
			head("the databases and the schema are the same %s", where(job))
		} else {
			fmt.Fprintf(&b, "✗ the databases and the schema differ %s: %s\n", where(job), plural(differ, "entity", "entities"))
			b.WriteString(body.String())
		}
	case "migrations":
		var list []map[string]any
		_ = json.Unmarshal(job.Result, &list)
		if len(list) == 0 {
			head("no migrations %s", where(job))
			break
		}
		head("%s %s, the newest first", plural(len(list), "migration", "migrations"), where(job))
		for _, m := range list {
			fmt.Fprintf(&b, "  %v  %v  %v\n", m["version"], m["source"], m["status"])
		}
	case "test":
		var reports []struct {
			Function string `json:"function"`
			Dialect  string `json:"dialect"`
			Tests    []struct {
				Name   string  `json:"name"`
				Passed bool    `json:"passed"`
				Error  *string `json:"error"`
			} `json:"tests"`
		}
		_ = json.Unmarshal(job.Result, &reports)
		var body strings.Builder
		passed, failed := 0, 0
		for _, r := range reports {
			for _, t := range r.Tests {
				if t.Passed {
					passed++
					continue
				}
				failed++
				reason := ""
				if t.Error != nil {
					reason = ": " + *t.Error
				}
				fmt.Fprintf(&body, "  ✗ %s (%s) %s%s\n", r.Function, r.Dialect, t.Name, reason)
			}
		}
		switch {
		case passed+failed == 0:
			head("no tests %s", where(job))
		case failed > 0:
			fmt.Fprintf(&b, "✗ %d of %s failed %s\n", failed, plural(passed+failed, "test", "tests"), where(job))
		default:
			head("%s passed %s%s", plural(passed, "test", "tests"), where(job), took(job))
		}
		b.WriteString(body.String())
	default:
		return "", false
	}
	return b.String(), true
}

// failedJob is why a job failed, in words
func failedJob(job *admin.Job) error {
	return &failedError{fmt.Sprintf("%s %s failed: %s (%s, job %s)", job.Command, where(job), job.Error.Message, job.Error.Name, job.ID)}
}
