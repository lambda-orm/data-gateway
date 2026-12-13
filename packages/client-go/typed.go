package gateway

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/lambda-orm/data-gateway/packages/client-go/query"
)

// TypedQuery is a query of an entity built with its metamodel, checked by the compiler. It writes the same text of
// λORM a Query takes, the values it meets as variables of the data, never in the text.
type TypedQuery[T any, M any] struct {
	repository *Repository[T]
	meta       func(string) M
	renderer   *query.Renderer
	clauses    []string
}

// Typed is a query of the entity of a repository with its metamodel (dgw build -l go writes it):
//
//	products := domain.NewProductRepository(client)
//	rows, err := gateway.Typed(products.Repository, domain.NewQProduct).
//		Filter(func(p domain.QProduct) query.Condition { return p.Price.Gt(min) }).
//		List(ctx)
func Typed[T any, M any](repository *Repository[T], meta func(string) M) *TypedQuery[T, M] {
	return &TypedQuery[T, M]{repository: repository, meta: meta, renderer: query.NewRenderer()}
}

func (q *TypedQuery[T, M]) clause(name string, body func(M) query.Expr) *TypedQuery[T, M] {
	q.clauses = append(q.clauses, "."+name+"("+query.Root(q.renderer, q.meta, body)+")")
	return q
}

// Filter keeps the rows of a condition.
func (q *TypedQuery[T, M]) Filter(condition func(M) query.Condition) *TypedQuery[T, M] {
	return q.clause("filter", func(m M) query.Expr { return condition(m) })
}

// Include brings relations: one (p.Category()), several (query.Many(p.Customer(), p.Details())), a list with its
// own clauses (p.Details().Include(…)).
func (q *TypedQuery[T, M]) Include(relations func(M) query.Expr) *TypedQuery[T, M] {
	return q.clause("include", relations)
}

// Having filters the groups of a Map with aggregates: query.Count().Gt(1).
func (q *TypedQuery[T, M]) Having(condition func(M) query.Condition) *TypedQuery[T, M] {
	return q.clause("having", func(m M) query.Expr { return condition(m) })
}

// Map is what each row answers: query.Project("name", p.Name).And("total", p.Price.Sum()).
func (q *TypedQuery[T, M]) Map(projection func(M) query.Projection) *TypedQuery[T, M] {
	return q.clause("map", func(m M) query.Expr { return projection(m) })
}

// Sort orders the rows: p.Name, p.Name.Desc(), query.Many(p.Region, p.Name.Desc()).
func (q *TypedQuery[T, M]) Sort(order func(M) query.Expr) *TypedQuery[T, M] {
	return q.clause("sort", order)
}

// Page is a page of the rows: its number, from 1, and its size.
func (q *TypedQuery[T, M]) Page(page, records int) *TypedQuery[T, M] {
	q.clauses = append(q.clauses, ".page("+itoa(page)+", "+itoa(records)+")")
	return q
}

// Text is the query of λORM the gateway runs.
func (q *TypedQuery[T, M]) Text() string { return q.repository.Name + strings.Join(q.clauses, "") }

// Values are the values the query met, by the names of their variables.
func (q *TypedQuery[T, M]) Values() map[string]any { return q.renderer.Values() }

// Data is the data the query runs with: its values and those given (a map, a struct, or nil).
func (q *TypedQuery[T, M]) Data(data any) (map[string]any, error) {
	out := map[string]any{}
	if data != nil {
		raw, err := json.Marshal(data)
		if err != nil {
			return nil, &Error{Code: CodeInvalid, Message: "the data of the query is not JSON: " + err.Error()}
		}
		if err := json.Unmarshal(raw, &out); err != nil || out == nil {
			return nil, &Error{Code: CodeInvalid, Message: "the data of a typed query is an object"}
		}
	}
	for name, value := range q.renderer.Values() {
		out[name] = value
	}
	return out, nil
}

func (q *TypedQuery[T, M]) run(ctx context.Context, text string, data any) (any, error) {
	all, err := q.Data(data)
	if err != nil {
		return nil, err
	}
	return q.repository.client.Execute(ctx, text, all, q.repository.queryOptions())
}

// Execute runs the query with the variables of data (nil: none) and answers its result as it comes.
func (q *TypedQuery[T, M]) Execute(ctx context.Context, data any) (any, error) {
	return q.run(ctx, q.Text(), data)
}

// List runs the query and reads its rows into T.
func (q *TypedQuery[T, M]) List(ctx context.Context) ([]T, error) { return TypedList[T](ctx, q) }

// First is the first row of the query, nil when there is none.
func (q *TypedQuery[T, M]) First(ctx context.Context) (*T, error) {
	rows, err := q.List(ctx)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

func (q *TypedQuery[T, M]) action(ctx context.Context, action string) (int64, error) {
	return count(q.run(ctx, q.repository.Name+"."+action+strings.Join(q.clauses, ""), nil))
}

// DeleteAll deletes the rows of the query (its Filter; none: all of them): the number of rows.
func (q *TypedQuery[T, M]) DeleteAll(ctx context.Context) (int64, error) {
	return q.action(ctx, "deleteAll()")
}

// UpdateAll sets what set says in the rows of the query (its Filter): query.Project("price", query.Val(price)).
func (q *TypedQuery[T, M]) UpdateAll(ctx context.Context, set func(M) query.Projection) (int64, error) {
	text := query.Root(q.renderer, q.meta, func(m M) query.Expr { return set(m) })
	return q.action(ctx, "updateAll("+text+")")
}

// TypedList runs a typed query and reads its rows into R (the shape of its Map).
func TypedList[R any, T any, M any](ctx context.Context, q *TypedQuery[T, M]) ([]R, error) {
	all, err := q.Data(nil)
	if err != nil {
		return nil, err
	}
	return ExecuteInto[[]R](ctx, q.repository.client, q.Text(), all, q.repository.queryOptions())
}

func itoa(n int) string {
	raw, _ := json.Marshal(n)
	return string(raw)
}
