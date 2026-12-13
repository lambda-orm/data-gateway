package gateway

import (
	"context"
	"encoding/json"
	"sync/atomic"
)

// TransactionOptions are the stage and the view of an interactive transaction (empty: those of the connection).
type TransactionOptions struct {
	Stage string
	View  string
}

// Transaction is an interactive transaction of the gateway (≥ 9.6, with transactions.enabled and the action
// transaction; over http(s) and ws(s)): its executes and scripts see what it wrote, until Commit or Rollback. It holds
// a connection of the source in the gateway: end it (Client.Transaction does).
type Transaction struct {
	client    *Client
	ID        string `json:"id"`
	Stage     string `json:"stage,omitempty"`
	View      string `json:"view,omitempty"`
	ExpiresAt string `json:"expiresAt,omitempty"`
	ended     atomic.Bool
}

// Begin begins an interactive transaction.
func (c *Client) Begin(ctx context.Context, options *TransactionOptions) (*Transaction, error) {
	a := args{}
	stage := c.target.stage
	if options != nil {
		if options.Stage != "" {
			stage = options.Stage
		}
		if options.View != "" {
			a["view"] = options.View
		}
	}
	if stage != "" {
		a["stage"] = stage
	}
	tx, err := callInto[*Transaction](ctx, c, "transactionBegin", a)
	if err != nil {
		return nil, err
	}
	tx.client = c
	return tx, nil
}

// Transaction runs work in an interactive transaction, as orm.transaction of @lambdaorm/lib: committed when work
// returns nil, rolled back when it returns an error (that error is returned) or panics.
func (c *Client) Transaction(ctx context.Context, options *TransactionOptions, work func(tx *Transaction) error) (err error) {
	tx, err := c.Begin(ctx, options)
	if err != nil {
		return err
	}
	defer func() {
		if p := recover(); p != nil {
			_ = tx.Rollback(context.WithoutCancel(ctx))
			panic(p)
		}
	}()
	if err := work(tx); err != nil {
		_ = tx.Rollback(context.WithoutCancel(ctx))
		return err
	}
	if tx.Ended() {
		return nil
	}
	return tx.Commit(ctx)
}

// Ended says whether it was committed or rolled back.
func (tx *Transaction) Ended() bool { return tx.ended.Load() }

func (tx *Transaction) open() error {
	if tx.ended.Load() {
		return &Error{Code: CodeInvalid, Message: "the transaction " + tx.ID + " already ended", Transport: tx.client.Transport()}
	}
	return nil
}

func (tx *Transaction) call(ctx context.Context, operation string, a args) (json.RawMessage, error) {
	if err := tx.open(); err != nil {
		return nil, err
	}
	a["transaction"] = tx.ID
	return tx.client.call(ctx, operation, a)
}

// Execute runs a query in the transaction. ExecuteInTx decodes it into a type.
func (tx *Transaction) Execute(ctx context.Context, query string, data any, options *QueryOptions) (any, error) {
	return ExecuteInTx[any](ctx, tx, query, data, options)
}

// ExecuteInTx runs a query in the transaction and decodes its result into T.
func ExecuteInTx[T any](ctx context.Context, tx *Transaction, query string, data any, options *QueryOptions) (T, error) {
	var value T
	raw, err := tx.call(ctx, "execute", args{"query": query, "data": data, "options": options})
	if err != nil {
		return value, err
	}
	err = decode(raw, &value, tx.client, "execute")
	return value, err
}

// ExecuteScript runs a script in the transaction (the gateway needs scripts.enabled).
func (tx *Transaction) ExecuteScript(ctx context.Context, script string, data any, options *ScriptOptions) (any, error) {
	var value any
	raw, err := tx.call(ctx, "executeScript", args{"script": script, "data": data, "options": options})
	if err != nil {
		return nil, err
	}
	err = decode(raw, &value, tx.client, "executeScript")
	return value, err
}

// Commit makes what it wrote durable, and ends it.
func (tx *Transaction) Commit(ctx context.Context) error {
	if err := tx.open(); err != nil {
		return err
	}
	tx.ended.Store(true)
	_, err := tx.client.call(ctx, "transactionCommit", args{"id": tx.ID})
	return err
}

// Rollback undoes what it wrote, and ends it (nothing when it already ended).
func (tx *Transaction) Rollback(ctx context.Context) error {
	if tx.ended.Swap(true) {
		return nil
	}
	_, err := tx.client.call(ctx, "transactionRollback", args{"id": tx.ID})
	return err
}

func decode(raw json.RawMessage, value any, c *Client, operation string) error {
	if err := json.Unmarshal(raw, value); err != nil {
		return &Error{Code: CodeInternal, Message: "the result of " + operation + " doesn't decode: " + err.Error(), Transport: c.Transport(), Operation: operation, cause: err}
	}
	return nil
}
