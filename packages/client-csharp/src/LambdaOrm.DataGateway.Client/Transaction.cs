using System.Text.Json;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway;

/// <summary>The stage and the view of an interactive transaction (null: those of the connection).</summary>
public sealed record TransactionOptions
{
    /// <summary>The stage of the transaction.</summary>
    public string? Stage { get; init; }

    /// <summary>The view of the transaction.</summary>
    public string? View { get; init; }
}

/// <summary>
/// An interactive transaction of the gateway (≥ 9.6, with transactions.enabled and the action transaction; over
/// http(s), ws(s) and MCP): its executes and scripts see what it wrote, until <see cref="CommitAsync"/> or
/// <see cref="RollbackAsync"/>. It holds a connection of the source in the gateway: end it (disposing it rolls back
/// one not ended; <see cref="GatewayClient.TransactionAsync{T}"/> ends it).
/// </summary>
public sealed class Transaction : IAsyncDisposable
{
    private readonly GatewayClient client;
    private int ended;

    internal Transaction(GatewayClient client, JsonNode? begun)
    {
        this.client = client;
        Id = begun?["id"]?.GetValue<string>() ?? throw new GatewayException(ErrorCode.Internal, "the gateway began a transaction without its id");
        Stage = begun?["stage"]?.GetValue<string>();
        View = begun?["view"]?.GetValue<string>();
        ExpiresAt = begun?["expiresAt"]?.GetValue<string>();
    }

    /// <summary>Its id in the gateway.</summary>
    public string Id { get; }

    /// <summary>Its stage.</summary>
    public string? Stage { get; }

    /// <summary>Its view.</summary>
    public string? View { get; }

    /// <summary>When the gateway rolls it back if it is idle.</summary>
    public string? ExpiresAt { get; }

    /// <summary>It was committed or rolled back.</summary>
    public bool Ended => Volatile.Read(ref ended) == 1;

    private void Open()
    {
        if (Ended) throw new GatewayException(ErrorCode.Invalid, $"the transaction {Id} already ended");
    }

    /// <summary>Runs a query in the transaction: its result as JSON.</summary>
    public Task<JsonNode?> ExecuteAsync(string query, object? data = null, QueryOptions? options = null, CancellationToken cancel = default) =>
        ExecuteAsync<JsonNode?>(query, data, options, cancel);

    /// <summary>Runs a query in the transaction and decodes its result into T.</summary>
    public Task<T> ExecuteAsync<T>(string query, object? data = null, QueryOptions? options = null, CancellationToken cancel = default)
    {
        Open();
        return client.CallAsync<T>("execute", GatewayClient.Args(("query", query), ("data", data), ("options", options), ("transaction", Id)), cancel);
    }

    /// <summary>Runs a script in the transaction (the gateway needs scripts.enabled).</summary>
    public Task<JsonNode?> ExecuteScriptAsync(string script, object? data = null, ScriptOptions? options = null, CancellationToken cancel = default)
    {
        Open();
        return client.CallAsync<JsonNode?>("executeScript", GatewayClient.Args(("script", script), ("data", data), ("options", options), ("transaction", Id)), cancel);
    }

    /// <summary>Makes what it wrote durable, and ends it.</summary>
    public async Task CommitAsync(CancellationToken cancel = default)
    {
        if (Interlocked.Exchange(ref ended, 1) == 1) throw new GatewayException(ErrorCode.Invalid, $"the transaction {Id} already ended");
        await client.CallAsync("transactionCommit", GatewayClient.Args(("id", Id)), cancel).ConfigureAwait(false);
    }

    /// <summary>Undoes what it wrote, and ends it (nothing when it already ended).</summary>
    public async Task RollbackAsync(CancellationToken cancel = default)
    {
        if (Interlocked.Exchange(ref ended, 1) == 1) return;
        await client.CallAsync("transactionRollback", GatewayClient.Args(("id", Id)), cancel).ConfigureAwait(false);
    }

    /// <summary>Rolls it back when it did not end.</summary>
    public async ValueTask DisposeAsync()
    {
        try
        {
            await RollbackAsync().ConfigureAwait(false);
        }
        catch (GatewayException)
        {
            // the gateway rolls it back when it expires
        }
    }
}
