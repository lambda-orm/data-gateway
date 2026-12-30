using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using LambdaOrm.DataGateway.Transports;

namespace LambdaOrm.DataGateway;

/// <summary>
/// A connection to one schema of a Data Gateway, by the transport its connection string names. The same API on the
/// five transports (<c>docs/DATA_GATEWAY_CLIENTS_PLAN.md</c> §3); an operation that fails throws a
/// <see cref="GatewayException"/>. It is safe to use from several threads.
/// </summary>
/// <example>
/// <code>
/// await using var gw = await GatewayClient.ConnectAsync("http://localhost:8080/northwind", new() { ApiKey = "reader-demo-key" });
/// var products = await gw.ExecuteAsync&lt;List&lt;Product&gt;&gt;(
///     "Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price }))", new { minPrice = 50 });
/// </code>
/// </example>
public sealed class GatewayClient : IAsyncDisposable
{
    /// <summary>The version of this client.</summary>
    public const string Version = "0.12.0";

    /// <summary>How the client writes the data and the options, and reads the results into a type: camelCase, as the gateway.</summary>
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly ITransport transport;
    private readonly Target target;
    private readonly HttpClient? ownHttp;

    /// <summary>The schema as the gateway loaded it.</summary>
    public SchemaOperations Schema { get; }

    /// <summary>The data of a stage.</summary>
    public StageOperations Stage { get; }

    /// <summary>The gateway.</summary>
    public GeneralOperations General { get; }

    /// <summary>The files of some properties (REST and WebSocket).</summary>
    public FileOperations Files { get; }

    /// <summary>The transport of the connection.</summary>
    public Transport Transport => target.Transport;

    private GatewayClient(ITransport transport, Target target, HttpClient? ownHttp)
    {
        this.transport = transport;
        this.target = target;
        this.ownHttp = ownHttp;
        Schema = new SchemaOperations(this);
        Stage = new StageOperations(this);
        General = new GeneralOperations(this);
        Files = new FileOperations(this);
    }

    /// <summary>
    /// Connects to a schema of a Data Gateway. The scheme of the URL chooses the transport: <c>http(s)://</c> REST,
    /// <c>ws(s)://</c> JSON-RPC over WebSocket, <c>mcp+http(s)://</c> MCP Streamable HTTP, <c>mcp+sse(s)://</c> MCP
    /// HTTP+SSE (legacy), <c>mcp+ws(s)://</c> MCP over WebSocket. Without a URL, <c>DATA_GATEWAY_URL</c>.
    /// </summary>
    public static async Task<GatewayClient> ConnectAsync(string? connection, GatewayOptions? options = null, CancellationToken cancel = default)
    {
        var target = Target.Parse(connection, options);
        // a large answer comes compressed (the gateway's server.compression): br or gzip, undone by the handler
        var ownHttp = options?.HttpClient is null
            ? new HttpClient(new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.GZip | System.Net.DecompressionMethods.Brotli }) { Timeout = System.Threading.Timeout.InfiniteTimeSpan }
            : null;
        var http = options?.HttpClient ?? ownHttp!;
        ITransport transport = target.Transport switch
        {
            Transport.Http => new RestTransport(target, http),
            Transport.WebSocket => new WebSocketTransport(target),
            Transport.McpHttp => new McpHttpTransport(target, http),
            Transport.McpSse => new McpSseTransport(target, http),
            _ => new McpWebSocketTransport(target),
        };
        try
        {
            await transport.OpenAsync(cancel).ConfigureAwait(false);
        }
        catch
        {
            await transport.DisposeAsync().ConfigureAwait(false);
            ownHttp?.Dispose();
            throw;
        }
        return new GatewayClient(transport, target, ownHttp);
    }

    /// <summary>Closes the connection (the socket, the MCP session).</summary>
    public async ValueTask DisposeAsync()
    {
        await transport.DisposeAsync().ConfigureAwait(false);
        ownHttp?.Dispose();
    }

    internal static JsonNode? ToNode(object? value, string what)
    {
        try
        {
            return value switch
            {
                null => null,
                JsonNode node => node.DeepClone(),
                JsonElement element => JsonNode.Parse(element.GetRawText()),
                _ => JsonSerializer.SerializeToNode(value, value.GetType(), Json),
            };
        }
        catch (Exception e) when (e is JsonException or NotSupportedException)
        {
            throw new GatewayException(ErrorCode.Invalid, $"{what} is not JSON: {e.Message}", e);
        }
    }

    internal static JsonObject Args(params (string Key, object? Value)[] pairs)
    {
        var args = new JsonObject();
        foreach (var (key, value) in pairs)
            if (ToNode(value, $"the {key}") is { } node) args[key] = node;
        return args;
    }

    /// <summary>One operation of the common API on the transport: its result as JSON</summary>
    internal Task<JsonNode?> CallAsync(string operation, JsonObject args, CancellationToken cancel) =>
        LabelledAsync(operation, transport.CallAsync, args, cancel);

    private async Task<T> LabelledAsync<T>(string operation, Func<string, JsonObject, CancellationToken, Task<T>> call, JsonObject args, CancellationToken cancel)
    {
        try
        {
            return await call(operation, args, cancel).ConfigureAwait(false);
        }
        catch (GatewayException e)
        {
            e.Operation ??= operation;
            e.Transport ??= Transport;
            throw;
        }
    }

    /// <summary>An operation with its result decoded into T</summary>
    internal async Task<T> CallAsync<T>(string operation, JsonObject args, CancellationToken cancel)
    {
        if (typeof(T) == typeof(JsonNode)) return (T)(object)(await CallAsync(operation, args, cancel).ConfigureAwait(false))!;
        try
        {
            if (transport is IDecoder decoder) return await LabelledAsync(operation, decoder.CallAsync<T>, args, cancel).ConfigureAwait(false);
            var result = await CallAsync(operation, args, cancel).ConfigureAwait(false);
            return result is null ? default! : result.Deserialize<T>(Json)!;
        }
        catch (Exception e) when (e is JsonException or NotSupportedException or InvalidOperationException)
        {
            throw new GatewayException(ErrorCode.Internal, $"the result of {operation} doesn't decode: {e.Message}", e)
            { Transport = Transport, Operation = operation };
        }
    }

    private object? WithStage(QueryOptions? options)
    {
        if (target.Stage is null || !string.IsNullOrEmpty(options?.Stage)) return options;
        return options is null ? new QueryOptions { Stage = target.Stage } : options with { Stage = target.Stage };
    }

    /// <summary>
    /// Runs a query, the text of a λORM expression with its variables in data: its rows, or what an insert, update
    /// or delete answers, as JSON. <see cref="ExecuteAsync{T}"/> decodes it into a type.
    /// </summary>
    public Task<JsonNode?> ExecuteAsync(string query, object? data = null, QueryOptions? options = null, CancellationToken cancel = default) =>
        ExecuteAsync<JsonNode?>(query, data, options, cancel);

    /// <summary>Runs a query and decodes its result into T (a class or a record by its properties, a list of them, …).</summary>
    public Task<T> ExecuteAsync<T>(string query, object? data = null, QueryOptions? options = null, CancellationToken cancel = default) =>
        CallAsync<T>("execute", Args(("query", query), ("data", data), ("options", WithStage(options))), cancel);

    /// <summary>
    /// A read in streaming (the gateway ≥ 8.2): its rows in batches of <see cref="QueryOptions.BatchSize"/> as the
    /// gateway reads them, without the whole result in memory on either side. Only reads (a write is
    /// <see cref="ErrorCode.Invalid"/>, StreamNotSupportedError), over <c>http(s)://</c> (NDJSON) and <c>ws(s)://</c>
    /// (query.stream); on MCP, <see cref="ErrorCode.Unsupported"/>. Leaving the <c>await foreach</c> before its end
    /// stops the read in the gateway. An error after the first rows comes with the same code as ExecuteAsync's; a
    /// stream cut before its end is <see cref="ErrorCode.Transport"/>.
    /// </summary>
    public async IAsyncEnumerable<JsonArray> StreamBatchesAsync(string query, object? data = null, QueryOptions? options = null,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancel = default)
    {
        if (transport is not IStreamer streamer) throw GatewayException.Unsupported(Transport, "stream");
        var args = Args(("query", query), ("data", data ?? new JsonObject()), ("options", WithStage(options)));
        await using var batches = streamer.StreamAsync(args, cancel).GetAsyncEnumerator(cancel);
        while (true)
        {
            try
            {
                if (!await batches.MoveNextAsync().ConfigureAwait(false)) yield break;
            }
            catch (GatewayException e)
            {
                e.Operation ??= "stream";
                e.Transport ??= Transport;
                throw;
            }
            yield return batches.Current;
        }
    }

    /// <summary><see cref="StreamBatchesAsync"/> a row at a time, decoded into T.</summary>
    public async IAsyncEnumerable<T> StreamAsync<T>(string query, object? data = null, QueryOptions? options = null,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancel = default)
    {
        if (transport is not IDecoder decoder || typeof(T) == typeof(JsonNode))
        {
            await foreach (var batch in StreamBatchesAsync(query, data, options, cancel).ConfigureAwait(false))
                foreach (var row in batch)
                    yield return typeof(T) == typeof(JsonNode) ? (T)(object)row! : row.Deserialize<T>(Json)!;
            yield break;
        }
        var args = Args(("query", query), ("data", data ?? new JsonObject()), ("options", WithStage(options)));
        await using var rows = decoder.StreamAsync<T>(args, cancel).GetAsyncEnumerator(cancel);
        while (true)
        {
            try
            {
                if (!await rows.MoveNextAsync().ConfigureAwait(false)) yield break;
            }
            catch (GatewayException e)
            {
                e.Operation ??= "stream";
                e.Transport ??= Transport;
                throw;
            }
            yield return rows.Current;
        }
    }

    /// <summary>Begins an interactive transaction of the gateway (≥ 9.6; over http(s), ws(s) and MCP): see <see cref="Transaction"/>.</summary>
    public async Task<Transaction> BeginAsync(TransactionOptions? options = null, CancellationToken cancel = default)
    {
        var stage = !string.IsNullOrEmpty(options?.Stage) ? options.Stage : target.Stage;
        var begun = await CallAsync("transactionBegin", Args(("stage", stage), ("view", options?.View)), cancel).ConfigureAwait(false);
        return new Transaction(this, begun);
    }

    /// <summary>
    /// Runs work in an interactive transaction, as orm.transaction of @lambdaorm/lib: committed when it ends, rolled
    /// back when it throws (and the exception thrown again).
    /// </summary>
    public async Task<T> TransactionAsync<T>(Func<Transaction, Task<T>> work, TransactionOptions? options = null, CancellationToken cancel = default)
    {
        await using var tx = await BeginAsync(options, cancel).ConfigureAwait(false);
        var result = await work(tx).ConfigureAwait(false);
        if (!tx.Ended) await tx.CommitAsync(cancel).ConfigureAwait(false);
        return result;
    }

    /// <summary><see cref="TransactionAsync{T}"/> of a work without a result.</summary>
    public Task TransactionAsync(Func<Transaction, Task> work, TransactionOptions? options = null, CancellationToken cancel = default) =>
        TransactionAsync<bool>(async tx => { await work(tx).ConfigureAwait(false); return true; }, options, cancel);

    /// <summary>Runs a script of λORM in one transaction (the gateway needs scripts.enabled): the value of its last statement.</summary>
    public Task<JsonNode?> ExecuteScriptAsync(string script, object? data = null, ScriptOptions? options = null, CancellationToken cancel = default) =>
        ExecuteScriptAsync<JsonNode?>(script, data, options, cancel);

    /// <summary>Runs a script and decodes its result into T.</summary>
    public Task<T> ExecuteScriptAsync<T>(string script, object? data = null, ScriptOptions? options = null, CancellationToken cancel = default) =>
        CallAsync<T>("executeScript", Args(("script", script), ("data", data), ("options", WithStage(options))), cancel);

    /// <summary>
    /// Queues a query to the topic: the gateway runs it in the background (on ws, the notifications queue.completed and
    /// queue.failed tell when). A null chunk is the default of the gateway.
    /// </summary>
    public Task<JsonNode?> ExecuteQueuedAsync(string query, string topic, object? data = null, int? chunk = null, QueryOptions? options = null,
        CancellationToken cancel = default) =>
        CallAsync<JsonNode?>("executeQueued", Args(("query", query), ("topic", topic), ("data", data), ("chunk", chunk), ("options", WithStage(options))), cancel);

    /// <summary>The sentences a query would run, on which source and dialect, without running it.</summary>
    public Task<JsonObject> PlanAsync(string query, QueryOptions? options = null, CancellationToken cancel = default) =>
        CallAsync<JsonObject>("plan", Args(("query", query), ("options", WithStage(options))), cancel);

    /// <summary>What a query reads and returns.</summary>
    public Task<JsonObject> MetadataAsync(string query, CancellationToken cancel = default) =>
        CallAsync<JsonObject>("metadata", Args(("query", query)), cancel);

    /// <summary>The properties a query returns, with their types.</summary>
    public Task<List<JsonObject>> ModelAsync(string query, CancellationToken cancel = default) =>
        CallAsync<List<JsonObject>>("model", Args(("query", query)), cancel);

    /// <summary>The variables a query needs, with their types.</summary>
    public Task<List<JsonObject>> ParametersAsync(string query, CancellationToken cancel = default) =>
        CallAsync<List<JsonObject>>("parameters", Args(("query", query)), cancel);

    /// <summary>The constraints a write checks.</summary>
    public Task<JsonObject> ConstraintsAsync(string query, CancellationToken cancel = default) =>
        CallAsync<JsonObject>("constraints", Args(("query", query)), cancel);

    /// <summary>The queries of the projects of the application (&lt;project&gt;.&lt;query&gt;) of the schema that this credential can use (REST and WebSocket; on MCP they are the tools query_&lt;name&gt;).</summary>
    public Task<List<NamedQuery>> QueriesAsync(CancellationToken cancel = default) => CallAsync<List<NamedQuery>>("queries", [], cancel);

    /// <summary>Runs a query of the projects of the application (&lt;project&gt;.&lt;query&gt;) by its name, with its parameters: every transport.</summary>
    public Task<JsonNode?> QueryAsync(string name, object? data = null, QueryOptions? options = null, CancellationToken cancel = default) =>
        QueryAsync<JsonNode?>(name, data, options, cancel);

    /// <summary>Runs a named query and decodes its result into T.</summary>
    public Task<T> QueryAsync<T>(string name, object? data = null, QueryOptions? options = null, CancellationToken cancel = default) =>
        CallAsync<T>("query", Args(("name", name), ("data", data), ("options", WithStage(options))), cancel);

    /// <summary>The state now of a write that waits for a person to approve it (see <see cref="IsApprovalPending"/>).</summary>
    public Task<Approval> ApprovalAsync(string id, CancellationToken cancel = default) => CallAsync<Approval>("approval", Args(("id", id)), cancel);

    /// <summary>Who the credential is and what it can do (REST; WebSocket and MCP with a gateway ≥ 9.6).</summary>
    public Task<Whoami> WhoamiAsync(CancellationToken cancel = default) => CallAsync<Whoami>("whoami", [], cancel);

    /// <summary>Whether the result of Execute, Query or ExecuteScript is a write that waits for approval.</summary>
    public static ApprovalPending? IsApprovalPending(JsonNode? result)
    {
        if (result is not JsonObject o) return null;
        string? Text(string key) => o[key] is JsonValue v && v.TryGetValue(out string? s) ? s : null;
        return Text("approval") is { Length: > 0 } id && Text("status") == "pending"
            ? new ApprovalPending(id, "pending", Text("expiresAt"), Text("message"))
            : null;
    }

    /// <summary>
    /// Listens to a notification of the gateway (ws only): queue.completed / queue.failed when an ExecuteQueued of this
    /// connection ends, schema.statusChanged. The listener runs on the thread that reads the socket: it must not
    /// block. Dispose what it answers to stop listening.
    /// </summary>
    public IDisposable On(string @event, Action<JsonNode?> listener)
    {
        if (transport is not INotifier notifier)
            throw new GatewayException(ErrorCode.Unsupported, $"notifications are not available on {Transport.Text()}: use a ws:// connection")
            { Transport = Transport, Operation = "on" };
        return notifier.On(@event, listener);
    }

    /// <summary>
    /// Follows the writes of the schema (ws only, <c>docs/SUBSCRIPTIONS.md</c>): those of an entity (each write: the
    /// action, the keys its view sees, the count) or the result of a query, a named one too (its result now, and
    /// again when it changes). The listener gets the events of this subscription only, on the thread that reads the
    /// socket.
    /// </summary>
    public async Task<Subscription> SubscribeAsync(SubscribeTarget to, Action<GatewayEvent> listener, CancellationToken cancel = default)
    {
        if (transport is not INotifier notifier) throw GatewayException.Unsupported(Transport, "subscribeEntity");
        // the listeners go first: an event may arrive right behind the answer that says the id of the subscription
        var gate = new object();
        // keeps the order: the early events before the later ones (a listener takes gate, then deliver; never both)
        var deliver = new object();
        string? known = null;
        var early = new List<GatewayEvent>();
        var offs = new List<IDisposable>();
        foreach (var kind in new[] { Events.DataChanged, Events.QueryChanged, Events.SubscriptionFailed })
            offs.Add(notifier.On(kind, raw =>
            {
                if (raw is not JsonObject @params) return;
                var id = @params["subscription"] is JsonValue v && v.TryGetValue(out string? s) ? s : "";
                var e = new GatewayEvent(kind, id, @params);
                bool mine;
                lock (gate)
                {
                    if (known is null)
                    {
                        early.Add(e);
                        return;
                    }
                    mine = known == id;
                }
                if (mine)
                    lock (deliver)
                        listener(e);
            }));
        var (operation, args) = to switch
        {
            { Entity: { Length: > 0 } entity } => ("subscribeEntity", Args(("entity", entity))),
            { Name: { Length: > 0 } name } => ("subscribeQuery", Args(("name", name), ("data", to.Data))),
            { Query: { Length: > 0 } query } => ("subscribeQuery", Args(("query", query), ("data", to.Data))),
            _ => throw new ArgumentException("subscribe: an Entity, a Query or a Name", nameof(to)),
        };
        JsonObject started;
        try
        {
            started = await CallAsync<JsonObject>(operation, args, cancel).ConfigureAwait(false);
        }
        catch
        {
            foreach (var off in offs) off.Dispose();
            throw;
        }
        var subscription = started["subscription"]?.GetValue<string>() ?? "";
        lock (deliver)
        {
            List<GatewayEvent> pending;
            lock (gate)
            {
                known = subscription;
                pending = [.. early];
                early.Clear();
            }
            foreach (var e in pending.Where(e => e.Subscription == subscription)) listener(e);
        }
        return new Subscription(this, subscription, started["result"]?.DeepClone(), offs);
    }
}

/// <summary>A subscription started: its id, and for a query its result now.</summary>
public sealed class Subscription : IAsyncDisposable
{
    private readonly GatewayClient client;
    private readonly List<IDisposable> offs;

    /// <summary>The id of the subscription.</summary>
    public string Id { get; }

    /// <summary>For a query, its result now.</summary>
    public JsonNode? Result { get; }

    internal Subscription(GatewayClient client, string id, JsonNode? result, List<IDisposable> offs)
    {
        this.client = client;
        this.offs = offs;
        Id = id;
        Result = result;
    }

    /// <summary>Ends the subscription.</summary>
    public async Task UnsubscribeAsync(CancellationToken cancel = default)
    {
        foreach (var off in offs) off.Dispose();
        await client.CallAsync("unsubscribe", GatewayClient.Args(("subscription", Id)), cancel).ConfigureAwait(false);
    }

    /// <summary>Ends the subscription.</summary>
    public async ValueTask DisposeAsync() => await UnsubscribeAsync().ConfigureAwait(false);
}

/// <summary>The schema as the gateway loaded it. A name that doesn't exist fails with <see cref="ErrorCode.NotFound"/>.</summary>
public sealed class SchemaOperations
{
    private readonly GatewayClient c;

    internal SchemaOperations(GatewayClient c) => this.c = c;

    /// <summary>The whole schema.</summary>
    public Task<JsonObject> GetAsync(CancellationToken cancel = default) => c.CallAsync<JsonObject>("schema", [], cancel);

    /// <summary>The version of the schema.</summary>
    public Task<VersionInfo> VersionAsync(CancellationToken cancel = default) => c.CallAsync<VersionInfo>("schemaVersion", [], cancel);

    /// <summary>The domain of the schema: its entities and enums.</summary>
    public Task<JsonObject> DomainAsync(CancellationToken cancel = default) => c.CallAsync<JsonObject>("domain", [], cancel);

    /// <summary>The entities of the domain.</summary>
    public Task<List<JsonObject>> EntitiesAsync(CancellationToken cancel = default) => c.CallAsync<List<JsonObject>>("entities", [], cancel);

    /// <summary>An entity of the domain.</summary>
    public Task<JsonObject> EntityAsync(string entity, CancellationToken cancel = default) =>
        c.CallAsync<JsonObject>("entity", GatewayClient.Args(("entity", entity)), cancel);

    /// <summary>The entities, properties and relations whose name contains the text, as compact lines.</summary>
    public Task<DomainSearch> SearchAsync(string text, CancellationToken cancel = default) =>
        c.CallAsync<DomainSearch>("search", GatewayClient.Args(("text", text)), cancel);

    /// <summary>Some entities, two lines each; the names that don't exist apart, with the closest ones.</summary>
    public Task<DescribedEntities> DescribeAsync(IEnumerable<string> entities, CancellationToken cancel = default) =>
        c.CallAsync<DescribedEntities>("describe", GatewayClient.Args(("entities", entities.ToArray())), cancel);

    /// <summary>The enums of the domain.</summary>
    public Task<List<JsonObject>> EnumsAsync(CancellationToken cancel = default) => c.CallAsync<List<JsonObject>>("enums", [], cancel);

    /// <summary>An enum of the domain.</summary>
    public Task<JsonObject> EnumAsync(string name, CancellationToken cancel = default) =>
        c.CallAsync<JsonObject>("enum", GatewayClient.Args(("enum", name)), cancel);

    /// <summary>The sources of the schema.</summary>
    public Task<List<Source>> SourcesAsync(CancellationToken cancel = default) => c.CallAsync<List<Source>>("sources", [], cancel);

    /// <summary>A source of the schema.</summary>
    public Task<Source> SourceAsync(string source, CancellationToken cancel = default) =>
        c.CallAsync<Source>("source", GatewayClient.Args(("source", source)), cancel);

    /// <summary>The mappings of the schema.</summary>
    public Task<List<JsonObject>> MappingsAsync(CancellationToken cancel = default) => c.CallAsync<List<JsonObject>>("mappings", [], cancel);

    /// <summary>A mapping of the schema.</summary>
    public Task<JsonObject> MappingAsync(string mapping, CancellationToken cancel = default) =>
        c.CallAsync<JsonObject>("mapping", GatewayClient.Args(("mapping", mapping)), cancel);

    /// <summary>An entity of a mapping.</summary>
    public Task<JsonObject> EntityMappingAsync(string mapping, string entity, CancellationToken cancel = default) =>
        c.CallAsync<JsonObject>("entityMapping", GatewayClient.Args(("mapping", mapping), ("entity", entity)), cancel);

    /// <summary>The stages of the schema.</summary>
    public Task<List<JsonObject>> StagesAsync(CancellationToken cancel = default) => c.CallAsync<List<JsonObject>>("stages", [], cancel);

    /// <summary>A stage of the schema.</summary>
    public Task<JsonObject> StageAsync(string stage, CancellationToken cancel = default) =>
        c.CallAsync<JsonObject>("stage", GatewayClient.Args(("stage", stage)), cancel);

    /// <summary>The views of the schema the credential can use.</summary>
    public Task<List<string>> ViewsAsync(CancellationToken cancel = default) => c.CallAsync<List<string>>("views", [], cancel);

    /// <summary>The declarations of TypeScript of the domain (REST and WebSocket).</summary>
    public Task<string> TypingsAsync(CancellationToken cancel = default) => c.CallAsync<string>("typings", [], cancel);
}

/// <summary>The data of a stage.</summary>
public sealed class StageOperations
{
    private readonly GatewayClient c;

    internal StageOperations(GatewayClient c) => this.c = c;

    /// <summary>Whether the stage has its tables.</summary>
    public async Task<bool> ExistsAsync(string stage, CancellationToken cancel = default)
    {
        var answer = await c.CallAsync<JsonObject>("stageExists", GatewayClient.Args(("stage", stage)), cancel).ConfigureAwait(false);
        return answer?["exists"]?.GetValue<bool>() ?? false;
    }

    /// <summary>The data of the stage (SchemaData of λORM).</summary>
    public Task<JsonObject> ExportAsync(string stage, CancellationToken cancel = default) =>
        c.CallAsync<JsonObject>("stageExport", GatewayClient.Args(("stage", stage)), cancel);

    /// <summary>Loads data (SchemaData of λORM, as Export gives it) into the stage.</summary>
    public Task ImportAsync(string stage, object data, CancellationToken cancel = default) =>
        c.CallAsync("stageImport", GatewayClient.Args(("stage", stage), ("data", data)), cancel);
}

/// <summary>The gateway.</summary>
public sealed class GeneralOperations
{
    private readonly GatewayClient c;

    internal GeneralOperations(GatewayClient c) => this.c = c;

    /// <summary>The version of the gateway.</summary>
    public Task<VersionInfo> VersionAsync(CancellationToken cancel = default) => c.CallAsync<VersionInfo>("version", [], cancel);

    /// <summary>Whether the gateway is up.</summary>
    public Task<Health> HealthAsync(CancellationToken cancel = default) => c.CallAsync<Health>("health", [], cancel);

    /// <summary>Tells that the gateway answers, without checking the schema (on MCP, MCP's own ping).</summary>
    public Task<Pong> PingAsync(CancellationToken cancel = default) => c.CallAsync<Pong>("ping", [], cancel);

    /// <summary>
    /// The schemas of the gateway and their state: on a connection to its root (a URL without a schema), REST and
    /// WebSocket.
    /// </summary>
    public Task<List<SchemaState>> SchemasAsync(CancellationToken cancel = default) => c.CallAsync<List<SchemaState>>("schemas", [], cancel);
}

/// <summary>
/// The files of some properties (files.properties of the gateway, <c>docs/FILES_AND_PANELS.md</c>): the gateway signs
/// short-lived URLs, the bytes go between the caller and the storage. REST and WebSocket.
/// </summary>
public sealed class FileOperations
{
    private readonly GatewayClient c;

    internal FileOperations(GatewayClient c) => this.c = c;

    /// <summary>The properties that keep files that the credential sees.</summary>
    public Task<List<FileProperty>> ListAsync(CancellationToken cancel = default) => c.CallAsync<List<FileProperty>>("files", [], cancel);

    /// <summary>
    /// A URL to upload a file to the property (write on its entity; its type and size within what its storage takes).
    /// </summary>
    public Task<FileUpload> UploadAsync(string entity, string property, FileUploadRequest file, CancellationToken cancel = default) =>
        c.CallAsync<FileUpload>("fileUpload", GatewayClient.Args(("entity", entity), ("property", property),
            ("name", string.IsNullOrEmpty(file.Name) ? null : file.Name), ("type", string.IsNullOrEmpty(file.Type) ? null : file.Type),
            ("size", file.Size)), cancel);

    /// <summary>A URL to read the file of the key that a row of the entity keeps in the property.</summary>
    public Task<FileUrl> UrlAsync(string entity, string property, string key, CancellationToken cancel = default) =>
        c.CallAsync<FileUrl>("fileUrl", GatewayClient.Args(("entity", entity), ("property", property), ("key", key)), cancel);
}
