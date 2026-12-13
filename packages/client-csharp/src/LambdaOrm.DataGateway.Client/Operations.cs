using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway;

/// <summary>
/// The operations of the common API (<c>docs/DATA_GATEWAY_CLIENTS_PLAN.md</c> §3) and how each transport calls them:
/// the route of the REST API, the method of the JSON-RPC API and the tool of the MCP server of the schema.
/// </summary>
internal static class Operations
{
    internal sealed record RestRoute(string Method, string Path, JsonNode? Body);

    /// <summary>The header of REST that runs an execute or a script in an interactive transaction.</summary>
    public const string TransactionHeader = "X-Data-Gateway-Transaction";

    internal sealed record RpcRoute(string Method, JsonObject Params);

    private static JsonNode? Copy(JsonNode? node) => node?.DeepClone();

    /// <summary>An object of JSON without the values not given (null), as JSON.stringify drops undefined</summary>
    private static JsonObject Obj(params (string Key, JsonNode? Value)[] pairs)
    {
        var o = new JsonObject();
        foreach (var (key, value) in pairs)
            if (value is not null) o[key] = Copy(value);
        return o;
    }

    /// <summary>The data of a query: an empty object when none is given</summary>
    private static JsonNode Data(JsonObject a) => a["data"] is { } d ? d : new JsonObject();

    private static string S(JsonObject a, string key) => a[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    private static string Enc(string text) => Uri.EscapeDataString(text);

    private static RestRoute Get(string path) => new("GET", path, null);

    private static RestRoute Post(string path, JsonNode? body) => new("POST", path, body);

    /// <summary>The request of the REST API of an operation, or null when it has none</summary>
    public static RestRoute? Rest(string operation, JsonObject a) => operation switch
    {
        "execute" => Post("/execute", Obj(("query", a["query"]), ("data", Data(a)), ("options", a["options"]))),
        "executeScript" => Post("/script", Obj(("script", a["script"]), ("data", Data(a)), ("options", a["options"]))),
        // the interactive transactions (G1): an execute or a script in one has its header (TransactionHeader)
        "transactionBegin" => Post("/transactions", Obj(("stage", a["stage"]), ("view", a["view"]))),
        "transactionCommit" => Post($"/transactions/{Enc(S(a, "id"))}/commit", null),
        "transactionRollback" => Post($"/transactions/{Enc(S(a, "id"))}/rollback", null),
        "executeQueued" => Post("/execute-queued",
            Obj(("topic", a["topic"]), ("query", a["query"]), ("data", Data(a)), ("chunk", a["chunk"]), ("options", a["options"]))),
        "plan" => Post("/plan", Obj(("query", a["query"]), ("options", a["options"]))),
        "metadata" or "model" or "parameters" or "constraints" => Post($"/{operation}", Obj(("query", a["query"]))),
        "schema" => Get("/schema"),
        "schemaVersion" => Get("/schema/version"),
        "domain" => Get("/domain"),
        "entities" => Get("/entities"),
        "entity" => Get($"/entities/{Enc(S(a, "entity"))}"),
        "search" => Get($"/search?q={Uri.EscapeDataString(S(a, "text"))}"),
        "describe" => Get("/describe?entities=" + string.Join(",",
            (a["entities"] as JsonArray ?? []).Select(e => Uri.EscapeDataString(e?.GetValue<string>() ?? "")))),
        "enums" => Get("/enums"),
        "enum" => Get($"/enums/{Enc(S(a, "enum"))}"),
        "sources" => Get("/sources"),
        "source" => Get($"/sources/{Enc(S(a, "source"))}"),
        "mappings" => Get("/mappings"),
        "mapping" => Get($"/mappings/{Enc(S(a, "mapping"))}"),
        "entityMapping" => Get($"/mappings/{Enc(S(a, "mapping"))}/{Enc(S(a, "entity"))}"),
        "stages" => Get("/stages"),
        "stage" => Get($"/stages/{Enc(S(a, "stage"))}"),
        "views" => Get("/views"),
        "stageExists" => Get($"/stages/{Enc(S(a, "stage"))}/exists"),
        "stageExport" => Get($"/stages/{Enc(S(a, "stage"))}/export"),
        "stageImport" => Post($"/stages/{Enc(S(a, "stage"))}/import", Copy(a["data"])),
        "version" => Get("/version"),
        "health" => Get("/health"),
        "whoami" => Get("/whoami"),
        "queries" => Get("/queries"),
        "query" => Post($"/queries/{Enc(S(a, "name"))}", Obj(("data", Data(a)), ("options", a["options"]))),
        "approval" => Get($"/approvals/{Enc(S(a, "id"))}"),
        "ping" => Get("/ping"),
        // text/plain: the declarations of TypeScript of the domain
        "typings" => Get("/typings"),
        // of the gateway: on a connection to its root (a URL without a schema)
        "schemas" => Get("/schemas"),
        "files" => Get("/files"),
        "fileUpload" => Post($"/files/{Enc(S(a, "entity"))}/{Enc(S(a, "property"))}/upload",
            Obj(("name", a["name"]), ("type", a["type"]), ("size", a["size"]))),
        "fileUrl" => Get($"/files/{Enc(S(a, "entity"))}/{Enc(S(a, "property"))}/url?key={Uri.EscapeDataString(S(a, "key"))}"),
        _ => null,
    };

    private static RpcRoute With(string method, JsonObject a, params string[] keys) =>
        new(method, Obj(keys.Select(k => (k, a[k])).ToArray()));

    private static RpcRoute Fixed(string method) => new(method, []);

    /// <summary>The method of the JSON-RPC API (WebSocket) of an operation</summary>
    public static RpcRoute? Rpc(string operation, JsonObject a) => operation switch
    {
        "execute" => new("query.execute", Obj(("query", a["query"]), ("data", Data(a)), ("options", a["options"]), ("transaction", a["transaction"]))),
        "executeScript" => new("query.script", Obj(("script", a["script"]), ("data", Data(a)), ("options", a["options"]), ("transaction", a["transaction"]))),
        "transactionBegin" => With("transaction.begin", a, "stage", "view"),
        "transactionCommit" => With("transaction.commit", a, "id"),
        "transactionRollback" => With("transaction.rollback", a, "id"),
        "executeQueued" => new("query.executeQueued", Obj(("topic", a["topic"]), ("query", a["query"]), ("data", Data(a)),
            ("chunk", a["chunk"]), ("options", a["options"]), ("notify", true))),
        "plan" => With("query.plan", a, "query", "options"),
        "metadata" => With("query.metadata", a, "query"),
        "model" => With("query.model", a, "query"),
        "parameters" => With("query.parameters", a, "query"),
        "constraints" => With("query.constraints", a, "query"),
        "schema" => Fixed("schema.schema"),
        "schemaVersion" => Fixed("schema.version"),
        "domain" => Fixed("schema.domain"),
        "entities" => Fixed("schema.entities"),
        "entity" => With("schema.entity", a, "entity"),
        "search" => With("schema.search", a, "text"),
        "describe" => With("schema.describe", a, "entities"),
        "enums" => Fixed("schema.enums"),
        "enum" => With("schema.enum", a, "enum"),
        "sources" => Fixed("schema.sources"),
        "source" => With("schema.source", a, "source"),
        "mappings" => Fixed("schema.mappings"),
        "mapping" => With("schema.mapping", a, "mapping"),
        "entityMapping" => With("schema.entityMapping", a, "mapping", "entity"),
        "stages" => Fixed("schema.stages"),
        "stage" => With("schema.stage", a, "stage"),
        "views" => Fixed("schema.views"),
        "stageExists" => With("stage.exists", a, "stage"),
        "stageExport" => With("stage.export", a, "stage"),
        "stageImport" => With("stage.import", a, "stage", "data"),
        "version" => Fixed("general.version"),
        "health" => Fixed("general.health"),
        "queries" => Fixed("queries.list"),
        "query" => new("queries.execute", Obj(("name", a["name"]), ("data", Data(a)), ("options", a["options"]))),
        "approval" => With("approvals.status", a, "id"),
        "ping" => Fixed("general.ping"),
        "typings" => Fixed("schema.typings"),
        "whoami" => Fixed("general.whoami"),
        "schemas" => Fixed("gateway.schemas"),
        "files" => Fixed("files.list"),
        "fileUpload" => With("files.upload", a, "entity", "property", "name", "type", "size"),
        "fileUrl" => With("files.url", a, "entity", "property", "key"),
        "subscribeEntity" => With("subscribe.entity", a, "entity"),
        "subscribeQuery" => S(a, "name").Length > 0
            ? new("subscribe.query", Obj(("name", a["name"]), ("data", Data(a))))
            : new("subscribe.query", Obj(("query", a["query"]), ("data", Data(a)))),
        "unsubscribe" => With("unsubscribe", a, "subscription"),
        _ => null,
    };

    /// <summary>The tool of the MCP server of an operation</summary>
    public static RpcRoute? Mcp(string operation, JsonObject a) => operation switch
    {
        "execute" => new("orm_execute", Obj(("query", a["query"]), ("data", Data(a)), ("options", a["options"]), ("transaction", a["transaction"]))),
        "executeScript" => new("orm_execute_script", Obj(("script", a["script"]), ("data", Data(a)), ("options", a["options"]), ("transaction", a["transaction"]))),
        // the gateway ≥ 9.6: every operation of a schema is a tool
        "transactionBegin" => With("transaction_begin", a, "stage", "view"),
        "transactionCommit" => With("transaction_commit", a, "id"),
        "transactionRollback" => With("transaction_rollback", a, "id"),
        "whoami" => Fixed("gateway_whoami"),
        "typings" => Fixed("schema_typings"),
        "queries" => Fixed("queries_list"),
        "executeQueued" => new("orm_execute_queued", Obj(("topic", a["topic"]), ("query", a["query"]), ("data", Data(a)),
            ("chunk", a["chunk"]), ("options", a["options"]))),
        "plan" => With("orm_plan", a, "query", "options"),
        "metadata" => With("orm_metadata", a, "query"),
        "model" => With("orm_model", a, "query"),
        "parameters" => With("orm_parameters", a, "query"),
        "constraints" => With("orm_constraints", a, "query"),
        "schema" => Fixed("schema_get"),
        "schemaVersion" => Fixed("schema_version"),
        "domain" => Fixed("schema_domain"),
        "entities" => Fixed("schema_entities"),
        "entity" => With("schema_entities", a, "entity"),
        "search" => With("schema_search", a, "text"),
        "describe" => With("schema_describe", a, "entities"),
        "enums" => Fixed("schema_enums"),
        "enum" => With("schema_enums", a, "enum"),
        "sources" => Fixed("schema_sources"),
        "source" => With("schema_sources", a, "source"),
        "mappings" => Fixed("schema_mappings"),
        "mapping" => With("schema_mappings", a, "mapping"),
        "entityMapping" => With("schema_mappings", a, "mapping", "entity"),
        "stages" => Fixed("schema_stages"),
        "stage" => With("schema_stages", a, "stage"),
        "views" => Fixed("schema_views"),
        "stageExists" => With("stage_exists", a, "stage"),
        "stageExport" => With("stage_export", a, "stage"),
        "stageImport" => With("stage_import", a, "stage", "data"),
        "version" => Fixed("gateway_version"),
        "health" => Fixed("gateway_health"),
        // a named query is the tool query_[<namespace>__]<query> (a tool name has no dot), its parameters as its arguments
        "query" => new($"query_{S(a, "name").Replace(".", "__")}", Data(a) is JsonObject data ? (JsonObject)data.DeepClone() : []),
        "approval" => With("approval_status", a, "id"),
        _ => null,
    };
}
