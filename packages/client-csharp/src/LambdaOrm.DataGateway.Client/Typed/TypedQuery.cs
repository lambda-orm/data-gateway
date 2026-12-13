using System.Text.Json;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Typed;

/// <summary>
/// A query of an entity built with its metamodel, checked by the compiler:
/// <c>products.Query(p => new QProduct(p)).Filter(p => p.Price > min &amp; p.Category.Name.Eq("Beverages")).Sort(p => p.Name.Desc())</c>.
/// It writes the same text of λORM a <see cref="Query{T}"/> takes
/// (<c>Products.filter(p => p.price > _v1 &amp;&amp; p.category.name == _v2)</c>), the values it meets as variables of
/// the data, never in the text.
/// </summary>
public sealed class TypedQuery<T, M>
{
    private readonly Repository<T> repository;
    private readonly Func<string, M> meta;
    private readonly Renderer renderer = new();
    private readonly List<string> clauses = [];

    internal TypedQuery(Repository<T> repository, Func<string, M> meta)
    {
        this.repository = repository;
        this.meta = meta;
    }

    private TypedQuery<T, M> Clause(string name, Func<M, Expr> body)
    {
        clauses.Add($".{name}({renderer.Root(meta, body)})");
        return this;
    }

    /// <summary>Keeps the rows of a condition: <c>p => p.Region.Eq(region)</c>.</summary>
    public TypedQuery<T, M> Filter(Func<M, Condition> condition) => Clause("filter", condition);

    /// <summary>
    /// Brings relations: one (<c>p => p.Customer</c>), several (<c>p => Many.Of(p.Customer, p.Details)</c>), a list with
    /// its own clauses (<c>p => p.Details.Include(d => d.Product)</c>).
    /// </summary>
    public TypedQuery<T, M> Include(Func<M, Expr> relations) => Clause("include", relations);

    /// <summary>Filters the groups of a Map with aggregates: <c>p => Fn.Count() > 1</c>.</summary>
    public TypedQuery<T, M> Having(Func<M, Condition> condition) => Clause("having", condition);

    /// <summary>What each row answers: <c>p => Projection.Of("name", p.Name).And("total", p.Price.Sum())</c>.</summary>
    public TypedQuery<T, M> Map(Func<M, Projection> projection) => Clause("map", projection);

    /// <summary>Orders the rows: <c>p => p.Name</c>, <c>p => p.Name.Desc()</c>, <c>p => Many.Of(p.Region, p.Name.Desc())</c>.</summary>
    public TypedQuery<T, M> Sort(Func<M, Expr> order) => Clause("sort", order);

    /// <summary>A page of the rows: its number, from 1, and its size.</summary>
    public TypedQuery<T, M> Page(int page, int records)
    {
        clauses.Add($".page({page}, {records})");
        return this;
    }

    /// <summary>The query of λORM the gateway runs.</summary>
    public string Text => repository.Name + string.Concat(clauses);

    /// <summary>The values the query met, by the names of their variables.</summary>
    public IReadOnlyDictionary<string, object?> Values => renderer.Values;

    /// <summary>The data the query runs with: its values and those given (an object, a dictionary, or null).</summary>
    public JsonObject Data(object? data = null)
    {
        var given = data is null ? null : JsonSerializer.SerializeToNode(data, GatewayClient.Json);
        if (given is not null and not JsonObject)
            throw new GatewayException(ErrorCode.Invalid, "the data of a typed query is an object");
        var output = (JsonObject?)given ?? [];
        foreach (var (name, value) in renderer.Values)
            output[name] = JsonSerializer.SerializeToNode(value, GatewayClient.Json);
        return output;
    }

    /// <summary>Runs the query: its result as it comes (a Map answers other shapes than T).</summary>
    public Task<JsonNode?> ExecuteAsync(object? data = null, CancellationToken cancel = default) =>
        repository.Client.ExecuteAsync(Text, Data(data), repository.QueryOptions, cancel);

    /// <summary>Runs the query and reads its result into R (the shape of its Map).</summary>
    public Task<R> ExecuteAsync<R>(object? data = null, CancellationToken cancel = default) =>
        repository.Client.ExecuteAsync<R>(Text, Data(data), repository.QueryOptions, cancel);

    /// <summary>Runs the query and reads its rows into T.</summary>
    public Task<List<T>> ListAsync(object? data = null, CancellationToken cancel = default) => ExecuteAsync<List<T>>(data, cancel);

    /// <summary>The first row of the query, null when there is none.</summary>
    public async Task<T?> FirstAsync(object? data = null, CancellationToken cancel = default)
    {
        var rows = await ExecuteAsync<List<T>>(data, cancel).ConfigureAwait(false);
        return rows is { Count: > 0 } ? rows[0] : default;
    }

    private async Task<long> CountAsync(string action, CancellationToken cancel)
    {
        var text = $"{repository.Name}.{action}{string.Concat(clauses)}";
        return Query<T>.Count(await repository.Client.ExecuteAsync(text, Data(), repository.QueryOptions, cancel).ConfigureAwait(false));
    }

    /// <summary>Deletes the rows of the query (its Filter; none: all of them): the number of rows.</summary>
    public Task<long> DeleteAllAsync(CancellationToken cancel = default) => CountAsync("deleteAll()", cancel);

    /// <summary>Sets what set says in the rows of the query (its Filter): <c>p => Projection.Of("price", Fn.Value(price))</c>.</summary>
    public Task<long> UpdateAllAsync(Func<M, Projection> set, CancellationToken cancel = default) =>
        CountAsync($"updateAll({renderer.Root(meta, set)})", cancel);
}
