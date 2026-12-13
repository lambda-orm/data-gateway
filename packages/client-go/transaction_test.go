package gateway

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
)

func TestTransactionCommitsAndSendsItsHeader(t *testing.T) {
	server, requests := fake(t, func(w http.ResponseWriter, r *http.Request, s seen) {
		switch {
		case r.URL.Path == "/northwind/transactions":
			reply(w, 200, map[string]any{"id": "tx1"})
		case strings.HasSuffix(r.URL.Path, "/commit"):
			reply(w, 200, map[string]any{"committed": true})
		default:
			reply(w, 200, []any{map[string]any{"id": 1}})
		}
	})
	c := connectTest(t, server.URL+"/northwind")
	var rows any
	err := c.Transaction(context.Background(), nil, func(tx *Transaction) (err error) {
		rows, err = tx.Execute(context.Background(), "Categories.map(p => p.id)", nil, nil)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows.([]any)) != 1 {
		t.Errorf("rows %v", rows)
	}
	got := []string{}
	for _, s := range *requests {
		got = append(got, s.method+" "+s.path+" "+s.header.Get(TransactionHeader))
	}
	want := "POST /northwind/transactions |POST /northwind/execute tx1|POST /northwind/transactions/tx1/commit "
	if strings.Join(got, "|") != want {
		t.Errorf("got %q", strings.Join(got, "|"))
	}
}

func TestTransactionRollsBackOnAnError(t *testing.T) {
	server, requests := fake(t, func(w http.ResponseWriter, r *http.Request, s seen) {
		if r.URL.Path == "/northwind/transactions" {
			reply(w, 200, map[string]any{"id": "tx2"})
			return
		}
		reply(w, 200, map[string]any{"rolledBack": true})
	})
	c := connectTest(t, server.URL+"/northwind")
	var kept *Transaction
	noStock := errors.New("no stock")
	err := c.Transaction(context.Background(), nil, func(tx *Transaction) error { kept = tx; return noStock })
	if !errors.Is(err, noStock) {
		t.Fatalf("err %v", err)
	}
	if last := (*requests)[len(*requests)-1]; last.path != "/northwind/transactions/tx2/rollback" {
		t.Errorf("last request %s", last.path)
	}
	if _, err := kept.Execute(context.Background(), "Categories", nil, nil); err == nil || !strings.Contains(err.Error(), "already ended") {
		t.Errorf("an ended transaction: %v", err)
	}
}
