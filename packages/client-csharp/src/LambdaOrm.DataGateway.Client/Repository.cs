using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway;

/// <summary>Where the queries of a repository run: the stage and the view of the schema (none: the connection's, the first).</summary>
public sealed record RepositoryOptions
{
    /// <summary>The stage the queries run on.</summary>
    public string? Stage { get; init; }

    /// <summary>The view (a view.role) the queries see.</summary>
    public string? View { get; init; }
}

/// <summary>
/// The repository of an entity on a connection to the gateway: the methods of λORM's Repository (Insert, Update, List,
/// First…, and <see cref="Query"/>), each one a query of λORM the gateway runs with the permissions of the credential.
/// T is the class of the entity, as <c>dgw build -l csharp</c> generates it: the rows of a query are read into it.
/// <code>
/// var countries = new Repository&lt;Country&gt;(client, "Countries");
/// var argentina = await countries.Query().Filter("p => p.iso3 == iso3").Include("p => p.states").FirstAsync(new { iso3 = "ARG" });
/// </code>
/// </summary>
public class Repository<T>(GatewayClient client, string name, RepositoryOptions? options = null)
{
    /// <summary>The name of the entity in the domain.</summary>
    public string Name { get; } = name;

    /// <summary>The connection the repository runs on.</summary>
    public GatewayClient Client { get; } = client;

    /// <summary>Where its queries run.</summary>
    public RepositoryOptions Options { get; } = options ?? new RepositoryOptions();

    internal QueryOptions? QueryOptions =>
        Options.Stage is null && Options.View is null ? null : new QueryOptions { Stage = Options.Stage, View = Options.View };

    /// <summary>A query of the entity built by its clauses: Filter, Include, Having, Map, Sort, Page.</summary>
    public Query<T> Query() => new(this);

    /// <summary>
    /// A query of the entity built with its metamodel, checked by the compiler: <c>products.Query(p => new QProduct(p))</c>
    /// (<c>dgw build -l csharp</c> writes the metamodels).
    /// </summary>
    public Typed.TypedQuery<T, M> Query<M>(Func<string, M> meta) => new(this, meta);

    /// <summary>Runs a query of the entity given after its name: <c>.filter(p => p.id == id)</c>.</summary>
    public Task<JsonNode?> ExecuteAsync(string query, object? data = null, CancellationToken cancel = default) =>
        Client.ExecuteAsync(Name + query, data, QueryOptions, cancel);

    /// <summary>Inserts an entity (with the relations of include, if given): what λORM answers, its keys.</summary>
    public Task<JsonNode?> InsertAsync(T entity, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).ActionAsync("insert()", entity, cancel);

    /// <summary>Inserts several entities (with the relations of include, if given).</summary>
    public Task<JsonNode?> BulkInsertAsync(IEnumerable<T> entities, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).ActionAsync("bulkInsert()", entities, cancel);

    /// <summary>Updates an entity by its key (with the relations of include): the number of rows.</summary>
    public Task<long> UpdateAsync(T entity, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).CountAsync("update()", entity, cancel);

    /// <summary>Updates or inserts an entity (with the relations of include): the number of rows.</summary>
    public Task<long> MergeAsync(T entity, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).CountAsync("merge()", entity, cancel);

    /// <summary>Inserts or updates an entity (with the relations of include): the number of rows.</summary>
    public Task<long> UpsertAsync(T entity, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).CountAsync("upsert()", entity, cancel);

    /// <summary>Deletes an entity by its key (with the relations of include): the number of rows.</summary>
    public Task<long> DeleteAsync(T entity, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).CountAsync("delete()", entity, cancel);

    /// <summary>Deletes several entities by their keys (with the relations of include): the number of rows.</summary>
    public Task<long> BulkDeleteAsync(IEnumerable<T> entities, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).CountAsync("bulkDelete()", entities, cancel);

    /// <summary>Updates or inserts several entities.</summary>
    public Task<JsonNode?> BulkMergeAsync(IEnumerable<T> entities, string? include = null, CancellationToken cancel = default) =>
        Query().Include(include).ActionAsync("bulkMerge()", entities, cancel);

    /// <summary>Every entity.</summary>
    public Task<List<T>> ListAsync(object? data = null, CancellationToken cancel = default) => Query().ListAsync(data, cancel);
}

/// <summary>
/// A query of an entity, built by its clauses (in the order of λORM: filter, include, having, map, sort, page) as texts
/// of λORM: <c>p => p.iso3 == iso3</c>. It runs with an action: ExecuteAsync, ListAsync, FirstAsync, DeleteAllAsync,
/// UpdateAllAsync…
/// </summary>
public sealed class Query<T>
{
    private readonly Repository<T> repository;
    private readonly List<string> clauses = [];

    internal Query(Repository<T> repository) => this.repository = repository;

    private Query<T> Clause(string name, string? predicate)
    {
        if (!string.IsNullOrEmpty(predicate)) clauses.Add($".{name}({predicate})");
        return this;
    }

    /// <summary>Keeps the rows of a predicate: <c>p => p.region == region</c>.</summary>
    public Query<T> Filter(string predicate) => Clause("filter", predicate);

    /// <summary>Brings the relations: <c>p => p.states</c>, <c>p => [p.states, p.region]</c>.</summary>
    public Query<T> Include(string? predicate) => Clause("include", predicate);

    /// <summary>Filters the groups of a Map with aggregates.</summary>
    public Query<T> Having(string predicate) => Clause("having", predicate);

    /// <summary>What each row answers: <c>p => { name: p.name, count: count(1) }</c>.</summary>
    public Query<T> Map(string predicate) => Clause("map", predicate);

    /// <summary>Orders the rows: <c>p => p.name</c>, <c>p => [p.region, desc(p.name)]</c>.</summary>
    public Query<T> Sort(string predicate) => Clause("sort", predicate);

    /// <summary>A page of the rows: its number (from 1) and its size.</summary>
    public Query<T> Page(int page, int records)
    {
        clauses.Add($".page({page}, {records})");
        return this;
    }

    /// <summary>The query of λORM the gateway runs: <c>Countries.filter(p => p.iso3 == iso3).include(p => p.states)</c>.</summary>
    public string Text => repository.Name + string.Concat(clauses);

    /// <summary>The query of an action of λORM (insert(), deleteAll()…) with the clauses of this one.</summary>
    public string ActionText(string action) => $"{repository.Name}.{action}{string.Concat(clauses)}";

    internal Task<JsonNode?> ActionAsync(string action, object? data, CancellationToken cancel) =>
        repository.Client.ExecuteAsync(ActionText(action), data, repository.QueryOptions, cancel);

    internal async Task<long> CountAsync(string action, object? data, CancellationToken cancel) =>
        Count(await ActionAsync(action, data, cancel).ConfigureAwait(false));

    /// <summary>Runs the query: its result as it comes (a Map answers other shapes than T).</summary>
    public Task<JsonNode?> ExecuteAsync(object? data = null, CancellationToken cancel = default) =>
        repository.Client.ExecuteAsync(Text, data, repository.QueryOptions, cancel);

    /// <summary>Runs the query and reads its result into R (the shape of its Map).</summary>
    public Task<R> ExecuteAsync<R>(object? data = null, CancellationToken cancel = default) =>
        repository.Client.ExecuteAsync<R>(Text, data, repository.QueryOptions, cancel);

    /// <summary>Runs the query and reads its rows into T.</summary>
    public Task<List<T>> ListAsync(object? data = null, CancellationToken cancel = default) =>
        repository.Client.ExecuteAsync<List<T>>(Text, data, repository.QueryOptions, cancel);

    /// <summary>The first row of the query, null when there is none.</summary>
    public async Task<T?> FirstAsync(object? data = null, CancellationToken cancel = default)
    {
        var rows = await repository.Client.ExecuteAsync<List<T>>(ActionText("first()"), data, repository.QueryOptions, cancel).ConfigureAwait(false);
        return rows is { Count: > 0 } ? rows[0] : default;
    }

    /// <summary>Deletes the rows of the query (its Filter): the number of rows.</summary>
    public Task<long> DeleteAllAsync(object? data = null, CancellationToken cancel = default) => CountAsync("deleteAll()", data, cancel);

    /// <summary>Sets what set says in the rows of the query (its Filter): <c>p => { name: concat(p.name, '!') }</c>.</summary>
    public Task<long> UpdateAllAsync(string set, object? data = null, CancellationToken cancel = default) =>
        CountAsync($"updateAll({set})", data, cancel);

    /// <summary>Inserts an entity with the relations of the query's Include.</summary>
    public Task<JsonNode?> InsertAsync(T entity, CancellationToken cancel = default) => ActionAsync("insert()", entity, cancel);

    /// <summary>Inserts several entities with the relations of the query's Include.</summary>
    public Task<JsonNode?> BulkInsertAsync(IEnumerable<T> entities, CancellationToken cancel = default) =>
        ActionAsync("bulkInsert()", entities, cancel);

    /// <summary>A result of λORM that is a number of rows: a number, or a list of them.</summary>
    internal static long Count(JsonNode? result) => result switch
    {
        JsonValue value when value.TryGetValue(out long n) => n,
        JsonValue value when value.TryGetValue(out double d) => (long)d,
        JsonArray list => list.Sum(Count),
        _ => 0,
    };
}
