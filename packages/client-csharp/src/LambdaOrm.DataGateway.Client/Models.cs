using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace LambdaOrm.DataGateway;

/// <summary>
/// The options of a query (QueryOptions of λORM). The stage of the connection (<see cref="GatewayOptions.Stage"/>,
/// <c>?stage=</c>) fills <see cref="Stage"/> when it is empty.
/// </summary>
public record QueryOptions
{
    /// <summary>The stage the query runs on.</summary>
    public string? Stage { get; init; }

    /// <summary>The view of the schema the query sees.</summary>
    public string? View { get; init; }

    /// <summary>The rows of each sentence of an include.</summary>
    public int? ChunkSize { get; init; }

    /// <summary>Tries every constraint and answers all that fail.</summary>
    public bool? TryAllCan { get; init; }

    /// <summary>The context of the query (what its defaults and its constraints read).</summary>
    public JsonObject? Context { get; init; }

    /// <summary>A query across sources: the rows it can bring to sort or group in memory.</summary>
    public int? MaxRows { get; init; }

    /// <summary>A read keeps the properties whose value is null (λORM ≥ 5 leaves them out, includes too).</summary>
    public bool? IncludeNull { get; init; }

    /// <summary>A read keeps the properties whose value is <c>""</c> or <c>[]</c> (an include without rows).</summary>
    public bool? IncludeEmpty { get; init; }

    /// <summary>Only for a read in streaming: the rows of each batch (1 to 10 000; the gateway's default when null).</summary>
    public int? BatchSize { get; init; }
}

/// <summary>The options of a script: those of a query, and its limits.</summary>
public sealed record ScriptOptions : QueryOptions
{
    /// <summary>In milliseconds: past it the loops of the script stop and its transaction rolls back.</summary>
    public int? Timeout { get; init; }

    /// <summary>Of all the loops of the script together.</summary>
    public int? MaxIterations { get; init; }
}

/// <summary>The version of the gateway or of the schema.</summary>
public sealed record VersionInfo(string Version);

/// <summary>What the gateway answers to health.</summary>
public sealed record Health(string? Message, string? Time, double Uptime);

/// <summary>What <see cref="GeneralOperations.PingAsync"/> answers: "pong" (and the time of the gateway, but not on MCP).</summary>
public sealed record Pong(string Message, string? Time);

/// <summary>The state of a schema of the gateway.</summary>
public sealed record SchemaState
{
    /// <summary>The path of the schema.</summary>
    public required string Path { get; init; }

    /// <summary>Its status (ready, …).</summary>
    public required string Status { get; init; }

    /// <summary>Since when it has that status.</summary>
    public string? Since { get; init; }

    /// <summary>How many times it restarted.</summary>
    public int? Restarts { get; init; }

    /// <summary>Why it failed.</summary>
    public string? Error { get; init; }
}

/// <summary>A property whose value is the key of a file of a storage (<c>docs/FILES_AND_PANELS.md</c>).</summary>
public sealed record FileProperty
{
    /// <summary>The entity.</summary>
    public required string Entity { get; init; }

    /// <summary>The property.</summary>
    public required string Property { get; init; }

    /// <summary>The storage of its files.</summary>
    public required string Storage { get; init; }

    /// <summary>The most bytes a file may have.</summary>
    public long MaxBytes { get; init; }

    /// <summary>The types (MIME) its storage takes; all when null.</summary>
    public IReadOnlyList<string>? Types { get; init; }
}

/// <summary>What to upload: its name (for the extension of its key), its type (MIME) and its size in bytes.</summary>
public sealed record FileUploadRequest
{
    /// <summary>Its name, for the extension of its key.</summary>
    public string? Name { get; init; }

    /// <summary>Its type (MIME).</summary>
    public string? Type { get; init; }

    /// <summary>Its size in bytes.</summary>
    public long Size { get; init; }
}

/// <summary>
/// A URL signed to upload a file: a request with that method and those headers to the URL, with the bytes as its
/// body; then keep Key in the property with an update.
/// </summary>
public sealed record FileUpload
{
    /// <summary>The key of the file, to keep in the property.</summary>
    public required string Key { get; init; }

    /// <summary>The URL signed.</summary>
    public required string Url { get; init; }

    /// <summary>The method of the request (PUT, …).</summary>
    public required string Method { get; init; }

    /// <summary>The headers the request must send.</summary>
    public IReadOnlyDictionary<string, string>? Headers { get; init; }

    /// <summary>When the URL expires.</summary>
    public required string ExpiresAt { get; init; }
}

/// <summary>A URL signed to read the file a row names.</summary>
public sealed record FileUrl(string Url, string ExpiresAt);

/// <summary>The credential of the connection and what it can do (REST only).</summary>
public sealed record Whoami
{
    /// <summary>The name of the credential.</summary>
    public string? Name { get; init; }

    /// <summary>What it may do, by its roles.</summary>
    public IReadOnlyList<string> Permissions { get; init; } = [];

    /// <summary>The schema of the connection.</summary>
    public string? Schema { get; init; }

    /// <summary>Whether it can run scripts.</summary>
    public bool Scripts { get; init; }

    /// <summary>The rest of what the gateway answers (roles, context, …).</summary>
    [JsonExtensionData]
    public Dictionary<string, object?>? Other { get; init; }
}

/// <summary>A source of the schema: its name and its dialect.</summary>
public sealed record Source(string Name, string? Dialect);

/// <summary>What <see cref="SchemaOperations.SearchAsync"/> answers: one line per match; More beyond 40, DidYouMean when nothing matches.</summary>
public sealed record DomainSearch
{
    /// <summary>One line per match.</summary>
    public IReadOnlyList<string> Matches { get; init; } = [];

    /// <summary>How many more there are, beyond 40.</summary>
    public int? More { get; init; }

    /// <summary>How to ask for less.</summary>
    public string? Hint { get; init; }

    /// <summary>The closest names, when nothing matches.</summary>
    public IReadOnlyList<string>? DidYouMean { get; init; }
}

/// <summary>What <see cref="SchemaOperations.DescribeAsync"/> answers: two lines per entity, the names that don't exist apart.</summary>
public sealed record DescribedEntities
{
    /// <summary>Two lines per entity.</summary>
    public IReadOnlyList<string> Entities { get; init; } = [];

    /// <summary>The names that don't exist, with the closest ones.</summary>
    public IReadOnlyList<Suggestion>? NotFound { get; init; }
}

/// <summary>A query of the projects of the application (<c>&lt;project&gt;.&lt;query&gt;</c>) of the schema: its parameters and its model, never its text.</summary>
public sealed record NamedQuery
{
    /// <summary>Its name.</summary>
    public required string Name { get; init; }

    /// <summary>What it is for.</summary>
    public string? Description { get; init; }

    /// <summary>Its parameters, with their types.</summary>
    public IReadOnlyList<JsonObject> Parameters { get; init; } = [];

    /// <summary>What it returns, with the types.</summary>
    public IReadOnlyList<JsonObject> Model { get; init; } = [];

    /// <summary>Whether it writes.</summary>
    public bool Writes { get; init; }
}

/// <summary>
/// The state of a write that waits for a person to approve it: pending, approved, done (with its Result), failed,
/// rejected (with the Reason) or expired.
/// </summary>
public sealed record Approval
{
    /// <summary>Its id.</summary>
    public required string Id { get; init; }

    /// <summary>pending, approved, done, failed, rejected or expired.</summary>
    public required string Status { get; init; }

    /// <summary>The result of the write, when done.</summary>
    public JsonNode? Result { get; init; }

    /// <summary>Why it failed.</summary>
    public string? Error { get; init; }

    /// <summary>Why it was rejected.</summary>
    public string? Reason { get; init; }

    /// <summary>When it expires.</summary>
    public string? ExpiresAt { get; init; }
}

/// <summary>What a write that waits for a person answers at once: nothing changed yet; <see cref="GatewayClient.ApprovalAsync"/> tells its state.</summary>
public sealed record ApprovalPending(string Approval, string Status, string? ExpiresAt, string? Message);

/// <summary>What a subscription follows: an entity, a query (with its data) or a named query (with its data).</summary>
public sealed record SubscribeTarget
{
    /// <summary>The writes of an entity.</summary>
    public string? Entity { get; init; }

    /// <summary>The result of a query.</summary>
    public string? Query { get; init; }

    /// <summary>The result of a named query.</summary>
    public string? Name { get; init; }

    /// <summary>The variables of the query.</summary>
    public object? Data { get; init; }
}

/// <summary>
/// A notification of a subscription: Type is data.changed, query.changed or subscription.failed, Params all of it
/// (action, keys and count of a write of the entity; the result of the query again).
/// </summary>
public sealed record GatewayEvent(string Type, string Subscription, JsonObject Params);

/// <summary>The notifications of the gateway (WebSocket only).</summary>
public static class Events
{
    /// <summary>An ExecuteQueued of this connection ended.</summary>
    public const string QueueCompleted = "queue.completed";

    /// <summary>An ExecuteQueued of this connection failed.</summary>
    public const string QueueFailed = "queue.failed";

    /// <summary>The schema changed its status.</summary>
    public const string SchemaStatusChanged = "schema.statusChanged";

    /// <summary>A write of a subscribed entity.</summary>
    public const string DataChanged = "data.changed";

    /// <summary>The result of a subscribed query changed.</summary>
    public const string QueryChanged = "query.changed";

    /// <summary>A subscription can't go on.</summary>
    public const string SubscriptionFailed = "subscription.failed";
}
