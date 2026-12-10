package cli

import (
	"encoding/json"
	"testing"

	"github.com/lambda-orm/data-gateway/packages/client-go/admin"
)

func TestHumanResult(t *testing.T) {
	job := func(command, result string) *admin.Job {
		return &admin.Job{ID: "j1", Schema: "lab", Command: command, Stage: "default", Status: "done",
			StartedAt: "2026-12-10T14:45:45.407Z", FinishedAt: "2026-12-10T14:45:45.519Z", Result: json.RawMessage(result)}
	}
	cases := []struct{ command, result, want string }{
		{"push", `[{"description":"create table Countries","result":null,"error":null},{"description":"add addUk Countries_UK","result":null,"error":null}]`,
			"✓ pushed on the stage default of lab: 2 sentences run in 112 ms\n  ✓ create table Countries\n  ✓ add addUk Countries_UK\n"},
		{"push", `[]`, "✓ nothing to push on the stage default of lab\n"},
		{"drop", `[{"description":"drop table States","error":"locked"}]`,
			"✗ drop on the stage default of lab: 1 of 1 sentence failed in 112 ms\n  ✗ drop table States: locked\n"},
		{"import", `{"imported":{"States":10,"Countries":250}}`, "✓ imported 260 rows on the stage default of lab in 112 ms\n  Countries 250, States 10\n"},
		{"seed", `[{"file":"data/seed.json","entities":[{"entity":"Countries","inserted":3}]}]`,
			"✓ seeded 1 file on the stage default of lab in 112 ms\n  data/seed.json: 3 new rows (Countries 3)\n"},
		{"pull", `{"file":"lambdaORM.yaml","version":"v2","added":14,"removed":1,"results":[]}`,
			"✓ pull on the stage default of lab: lambdaORM.yaml updated (+14 −1 lines) in 112 ms\n"},
		{"fetch", `[{"name":"default","entities":[]}]`, "✓ the databases and the schema are the same on the stage default of lab\n"},
		{"migrations", `[]`, "✓ no migrations on the stage default of lab\n"},
		{"test", `[{"function":"geo.distance","dialect":"3xpr","tests":[{"name":"t1","passed":true},{"name":"t2","passed":false,"error":"2 != 3"}]}]`,
			"✗ 1 of 2 tests failed on the stage default of lab\n  ✗ geo.distance (3xpr) t2: 2 != 3\n"},
	}
	for _, c := range cases {
		got, ok := humanResult(job(c.command, c.result))
		if !ok || got != c.want {
			t.Errorf("%s %s:\n got %q\nwant %q", c.command, c.result, got, c.want)
		}
	}
	if _, ok := humanResult(job("export", `{"entities":[]}`)); ok {
		t.Error("export is data: no summary")
	}
	failed := job("push", "")
	failed.Error = &admin.JobError{Name: "DestructiveChangeError", Message: "the type of Countries.name would be shorter"}
	if got := failedJob(failed).Error(); got != "push on the stage default of lab failed: the type of Countries.name would be shorter (DestructiveChangeError, job j1)" {
		t.Errorf("failed: %q", got)
	}
}
