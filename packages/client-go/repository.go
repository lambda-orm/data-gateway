package gateway

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

// RepositoryOptions is where the queries of a repository run: the stage and the view of the schema (none: the
// connection's, the first).
type RepositoryOptions struct {
	Stage string
	View  string
}

// Repository is the repository of an entity on a connection to the gateway: the methods of λORM's Repository (Insert,
// Update, List, First…, and Query), each one a query of λORM the gateway runs with the permissions of the credential.
// T is the type of the entity, as dgw build -l go generates it: the result of a query is read into it.
//
//	countries := gateway.NewRepository[Country](client, "Countries", gateway.RepositoryOptions{})
//	argentina, err := countries.Query().Filter("p => p.iso3 == iso3").Include("p => p.states").First(ctx, map[string]any{"iso3": "ARG"})
type Repository[T any] struct {
	// Name is the name of the entity in the domain
	Name    string
	client  *Client
	options RepositoryOptions
}

// NewRepository is the repository of the entity name on a connection.
func NewRepository[T any](client *Client, name string, options RepositoryOptions) *Repository[T] {
	return &Repository[T]{Name: name, client: client, options: options}
}

// Client is the connection the repository runs on.
func (r *Repository[T]) Client() *Client { return r.client }

func (r *Repository[T]) queryOptions() *QueryOptions {
	if r.options.Stage == "" && r.options.View == "" {
		return nil
	}
	return &QueryOptions{Stage: r.options.Stage, View: r.options.View}
}

// Execute runs a query of the entity given after its name: `.filter(p => p.id == id)`.
func (r *Repository[T]) Execute(ctx context.Context, query string, data any) (any, error) {
	return r.client.Execute(ctx, r.Name+query, data, r.queryOptions())
}

// Query is a query of the entity built by its clauses: Filter, Include, Having, Map, Sort, Page.
func (r *Repository[T]) Query() *Query[T] { return &Query[T]{repository: r} }

// Insert inserts an entity (with the relations of include, if given) and answers what λORM answers: its keys.
func (r *Repository[T]) Insert(ctx context.Context, entity T, include ...string) (any, error) {
	return r.Query().include(include).action(ctx, "insert()", entity)
}

// BulkInsert inserts several entities (with the relations of include, if given).
func (r *Repository[T]) BulkInsert(ctx context.Context, entities []T, include ...string) (any, error) {
	return r.Query().include(include).action(ctx, "bulkInsert()", entities)
}

// Update updates an entity by its key (with the relations of include): the number of rows.
func (r *Repository[T]) Update(ctx context.Context, entity T, include ...string) (int64, error) {
	return count(r.Query().include(include).action(ctx, "update()", entity))
}

// Merge updates or inserts an entity (with the relations of include): the number of rows.
func (r *Repository[T]) Merge(ctx context.Context, entity T, include ...string) (int64, error) {
	return count(r.Query().include(include).action(ctx, "merge()", entity))
}

// Upsert inserts or updates an entity (with the relations of include): the number of rows.
func (r *Repository[T]) Upsert(ctx context.Context, entity T, include ...string) (int64, error) {
	return count(r.Query().include(include).action(ctx, "upsert()", entity))
}

// Delete deletes an entity by its key (with the relations of include): the number of rows.
func (r *Repository[T]) Delete(ctx context.Context, entity T, include ...string) (int64, error) {
	return count(r.Query().include(include).action(ctx, "delete()", entity))
}

// BulkDelete deletes several entities by their keys (with the relations of include): the number of rows.
func (r *Repository[T]) BulkDelete(ctx context.Context, entities []T, include ...string) (int64, error) {
	return count(r.Query().include(include).action(ctx, "bulkDelete()", entities))
}

// BulkMerge updates or inserts several entities.
func (r *Repository[T]) BulkMerge(ctx context.Context, entities []T, include ...string) (any, error) {
	return r.Query().include(include).action(ctx, "bulkMerge()", entities)
}

// List is every entity (as Query().List).
func (r *Repository[T]) List(ctx context.Context, data any) ([]T, error) {
	return r.Query().List(ctx, data)
}

// Query is a query of an entity, built by its clauses (in the order of λORM: filter, include, having, map, sort,
// page) as texts of λORM: `p => p.iso3 == iso3`. It runs with an action: Execute, List, First, DeleteAll,
// UpdateAll… The clauses are kept, so a Query is not shared between goroutines.
type Query[T any] struct {
	repository *Repository[T]
	clauses    []string
}

func (q *Query[T]) clause(name, predicate string) *Query[T] {
	q.clauses = append(q.clauses, fmt.Sprintf(".%s(%s)", name, predicate))
	return q
}

func (q *Query[T]) include(include []string) *Query[T] {
	for _, predicate := range include {
		if predicate != "" {
			q.clause("include", predicate)
		}
	}
	return q
}

// Filter keeps the rows of a predicate: `p => p.region == region`.
func (q *Query[T]) Filter(predicate string) *Query[T] { return q.clause("filter", predicate) }

// Include brings the relations: `p => p.states`, `p => [p.states, p.region]`, `p => p.states.filter(s => …)`.
func (q *Query[T]) Include(predicate string) *Query[T] { return q.clause("include", predicate) }

// Having filters the groups of a Map with aggregates.
func (q *Query[T]) Having(predicate string) *Query[T] { return q.clause("having", predicate) }

// Map is what each row answers: `p => { name: p.name, count: count(1) }`.
func (q *Query[T]) Map(predicate string) *Query[T] { return q.clause("map", predicate) }

// Sort orders the rows: `p => p.name`, `p => [p.region, desc(p.name)]`.
func (q *Query[T]) Sort(predicate string) *Query[T] { return q.clause("sort", predicate) }

// Page is a page of the rows: its number (from 1) and its size.
func (q *Query[T]) Page(page, records int) *Query[T] {
	q.clauses = append(q.clauses, fmt.Sprintf(".page(%d, %d)", page, records))
	return q
}

// Text is the query of λORM the gateway runs: `Countries.filter(p => p.iso3 == iso3).include(p => p.states)`.
func (q *Query[T]) Text() string { return q.repository.Name + strings.Join(q.clauses, "") }

func (q *Query[T]) action(ctx context.Context, action string, data any) (any, error) {
	query := q.repository.Name + "." + action + strings.Join(q.clauses, "")
	return q.repository.client.Execute(ctx, query, data, q.repository.queryOptions())
}

// Execute runs the query and answers its result as it comes (a Map answers other shapes than T).
func (q *Query[T]) Execute(ctx context.Context, data any) (any, error) {
	return q.repository.client.Execute(ctx, q.Text(), data, q.repository.queryOptions())
}

// List runs the query and reads its rows into T.
func (q *Query[T]) List(ctx context.Context, data any) ([]T, error) {
	return ExecuteInto[[]T](ctx, q.repository.client, q.Text(), data, q.repository.queryOptions())
}

// First is the first row of the query, nil when there is none.
func (q *Query[T]) First(ctx context.Context, data any) (*T, error) {
	query := q.repository.Name + ".first()" + strings.Join(q.clauses, "")
	rows, err := ExecuteInto[[]T](ctx, q.repository.client, query, data, q.repository.queryOptions())
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

// DeleteAll deletes the rows of the query (its Filter): the number of rows.
func (q *Query[T]) DeleteAll(ctx context.Context, data any) (int64, error) {
	return count(q.action(ctx, "deleteAll()", data))
}

// UpdateAll sets what set says in the rows of the query (its Filter): `p => { name: concat(p.name, '!') }`.
func (q *Query[T]) UpdateAll(ctx context.Context, set string, data any) (int64, error) {
	return count(q.action(ctx, "updateAll("+set+")", data))
}

// BulkInsert inserts several entities with the relations of the query's Include.
func (q *Query[T]) BulkInsert(ctx context.Context, entities []T) (any, error) {
	return q.action(ctx, "bulkInsert()", entities)
}

// Insert inserts an entity with the relations of the query's Include.
func (q *Query[T]) Insert(ctx context.Context, entity T) (any, error) {
	return q.action(ctx, "insert()", entity)
}

// count is a result of λORM that is a number of rows (a number, or a list of them).
func count(result any, err error) (int64, error) {
	if err != nil {
		return 0, err
	}
	switch v := result.(type) {
	case float64:
		return int64(v), nil
	case json.Number:
		return v.Int64()
	case int64:
		return v, nil
	case []any:
		var total int64
		for _, item := range v {
			n, _ := count(item, nil)
			total += n
		}
		return total, nil
	}
	return 0, nil
}

// Ptr is a pointer to a value: for the optional fields of a model (`Population: gateway.Ptr(int64(45))`).
func Ptr[T any](value T) *T { return &value }
