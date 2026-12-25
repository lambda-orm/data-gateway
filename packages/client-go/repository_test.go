package gateway

import (
	"context"
	"net/http"
	"testing"
)

type country struct {
	Iso3       string   `json:"iso3"`
	Name       string   `json:"name"`
	Population *int64   `json:"population,omitempty"`
	States     []string `json:"states,omitempty"`
}

func TestRepositoryQueriesAsText(t *testing.T) {
	answers := []any{
		[]map[string]any{{"iso3": "ARG", "name": "Argentina"}},                                    // First
		[]map[string]any{{"iso3": "ARG", "name": "Argentina"}, {"iso3": "BRA", "name": "Brasil"}}, // List
		2,                  // DeleteAll
		[]any{1.0, 1.0},    // BulkInsert
		1,                  // Update
		2,                  // BulkDelete
		[]map[string]any{}, // First, none
	}
	server, requests := fake(t, func(w http.ResponseWriter, _ *http.Request, _ seen) {
		answer := answers[0]
		answers = answers[1:]
		reply(w, 200, answer)
	})
	c := connectTest(t, server.URL+"/lab", WithAPIKey("k"))
	countries := NewRepository[country](c, "Countries", RepositoryOptions{View: "lab.reader"})
	ctx := context.Background()

	first, err := countries.Query().Filter("p => p.iso3 == iso3").Include("p => p.states").First(ctx, map[string]any{"iso3": "ARG"})
	if err != nil || first == nil || first.Name != "Argentina" {
		t.Fatalf("%v %v", first, err)
	}
	list, err := countries.Query().Filter("p => p.region == 'Americas'").Sort("p => p.name").Page(1, 10).List(ctx, nil)
	if err != nil || len(list) != 2 {
		t.Fatalf("%v %v", list, err)
	}
	deleted, err := countries.Query().Filter("p => p.iso3 == iso3").DeleteAll(ctx, map[string]any{"iso3": "ARG"})
	if err != nil || deleted != 2 {
		t.Fatalf("%v %v", deleted, err)
	}
	if _, err := countries.BulkInsert(ctx, []country{{Iso3: "ARG", Population: Ptr(int64(45))}}, "p => p.states"); err != nil {
		t.Fatal(err)
	}
	if n, err := countries.Update(ctx, country{Iso3: "ARG", Name: "Argentina!"}); err != nil || n != 1 {
		t.Fatalf("%v %v", n, err)
	}
	if n, err := countries.BulkDelete(ctx, []country{{Iso3: "ARG"}, {Iso3: "BRA"}}, "p => p.states"); err != nil || n != 2 {
		t.Fatalf("%v %v", n, err)
	}
	none, err := countries.Query().Filter("p => p.iso3 == 'XXX'").First(ctx, nil)
	if err != nil || none != nil {
		t.Fatalf("%v %v", none, err)
	}

	want := []string{
		"Countries.first().filter(p => p.iso3 == iso3).include(p => p.states)",
		"Countries.filter(p => p.region == 'Americas').sort(p => p.name).page(1, 10)",
		"Countries.deleteAll().filter(p => p.iso3 == iso3)",
		"Countries.bulkInsert().include(p => p.states)",
		"Countries.update()",
		"Countries.bulkDelete().include(p => p.states)",
	}
	for i, query := range want {
		r := (*requests)[i]
		if r.body["query"] != query {
			t.Errorf("%d: %v, not %s", i, r.body["query"], query)
		}
		if options, _ := r.body["options"].(map[string]any); options["view"] != "lab.reader" {
			t.Errorf("%d: options %v", i, r.body["options"])
		}
	}
	if data := (*requests)[3].body["data"].([]any)[0].(map[string]any); data["population"] != 45.0 || data["name"] != "" {
		t.Errorf("data %v", data)
	}
	if text := countries.Query().Map("p => { name: p.name }").Text(); text != "Countries.map(p => { name: p.name })" {
		t.Error(text)
	}
}
