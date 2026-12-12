using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace LambdaOrm.DataGateway;

/// <summary>
/// The code of an error, the same on every transport and in every client of the Data Gateway (the table of the
/// conformance suite: <c>packages/conformance/README.md</c>, "Errors").
/// </summary>
public enum ErrorCode
{
    /// <summary>400, 415 or 422: the query, the model or a value is wrong (SchemaError, SintaxisError, ValidationError…)</summary>
    Invalid,
    /// <summary>401: no credential, or a wrong one</summary>
    Unauthorized,
    /// <summary>403: the credential lacks the permission</summary>
    Forbidden,
    /// <summary>404: a name the schema doesn't have, or a script's <c>throw { status: 404 }</c></summary>
    NotFound,
    /// <summary>409 with the database's code of a unique key</summary>
    Unique,
    /// <summary>409 with the database's code of a foreign key</summary>
    ForeignKey,
    /// <summary>Any other 409</summary>
    Conflict,
    /// <summary>408 or 504, or the operation took longer than the timeout of the connection</summary>
    Timeout,
    /// <summary>413</summary>
    TooLarge,
    /// <summary>429</summary>
    RateLimited,
    /// <summary>503: the schema is not ready</summary>
    Unavailable,
    /// <summary>Any other status</summary>
    Internal,
    /// <summary>MCP only: the list was cut at the <c>mcp.maxRows</c> of the gateway (see <see cref="GatewayOptions.TruncatedRows"/>)</summary>
    Truncated,
    /// <summary>The operation is not on that transport</summary>
    Unsupported,
    /// <summary>The connection failed (refused, closed, a handshake rejected)</summary>
    Transport,
}

/// <summary>The codes as the other clients write them.</summary>
public static class ErrorCodes
{
    private static readonly string[] Unique = ["23505", "ER_DUP_ENTRY", "1062", "ORA-00001", "2627", "2601", "11000"];
    private static readonly string[] ForeignKey =
        ["23503", "ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "1451", "1452", "ORA-02291", "ORA-02292", "547"];

    /// <summary>The code as text: <c>invalid</c>, <c>not_found</c>, <c>foreign_key</c>, …</summary>
    public static string Text(this ErrorCode code) => code switch
    {
        ErrorCode.Invalid => "invalid",
        ErrorCode.Unauthorized => "unauthorized",
        ErrorCode.Forbidden => "forbidden",
        ErrorCode.NotFound => "not_found",
        ErrorCode.Unique => "unique",
        ErrorCode.ForeignKey => "foreign_key",
        ErrorCode.Conflict => "conflict",
        ErrorCode.Timeout => "timeout",
        ErrorCode.TooLarge => "too_large",
        ErrorCode.RateLimited => "rate_limited",
        ErrorCode.Unavailable => "unavailable",
        ErrorCode.Internal => "internal",
        ErrorCode.Truncated => "truncated",
        ErrorCode.Unsupported => "unsupported",
        _ => "transport",
    };

    /// <summary>The code of an error from the status the gateway answers and, for a conflict, the code of the database.</summary>
    public static ErrorCode Of(int status, string? dbCode) => Of(status, dbCode, null);

    /// <summary>
    /// The code of an error from the status the gateway answers and, for a conflict, the category of the failure of the
    /// database (or, from a gateway without it, the code of the database).
    /// </summary>
    public static ErrorCode Of(int status, string? dbCode, string? category) => status switch
    {
        409 when category == "unique" => ErrorCode.Unique,
        409 when category == "foreign_key" => ErrorCode.ForeignKey,
        409 when dbCode is not null && Unique.Contains(dbCode) => ErrorCode.Unique,
        409 when dbCode is not null && ForeignKey.Contains(dbCode) => ErrorCode.ForeignKey,
        409 => ErrorCode.Conflict,
        400 or 415 or 422 => ErrorCode.Invalid,
        401 => ErrorCode.Unauthorized,
        403 => ErrorCode.Forbidden,
        404 => ErrorCode.NotFound,
        408 or 504 => ErrorCode.Timeout,
        413 => ErrorCode.TooLarge,
        429 => ErrorCode.RateLimited,
        503 => ErrorCode.Unavailable,
        _ => ErrorCode.Internal,
    };
}

/// <summary>A name of a query that doesn't exist, with the closest ones of the schema.</summary>
public sealed record Suggestion(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("didYouMean")] IReadOnlyList<string>? DidYouMean);

/// <summary>What every operation that fails throws, on any transport: branch on <see cref="Code"/>.</summary>
public sealed class GatewayException : Exception
{
    /// <summary>The code of the error, the same on every transport.</summary>
    public ErrorCode Code { get; }

    /// <summary>The name the gateway gave the error: SchemaError, ValidationError, ForbiddenError, NotFoundError, …</summary>
    public string? Name { get; init; }

    /// <summary>The HTTP status the gateway answers it with (also on WebSocket and MCP); 0 when there is none.</summary>
    public int Status { get; init; }

    /// <summary>The code of the database, for an error of the database (Postgres 23505, MySQL ER_DUP_ENTRY, …).</summary>
    public string? DbCode { get; init; }

    /// <summary>
    /// What kind of failure of the database it is, the same for every dialect (gateway ≥ 9.6): unique, foreign_key,
    /// not_null, check, lock_timeout, deadlock, serialization, query_timeout.
    /// </summary>
    public string? Category { get; init; }

    /// <summary>The entity of the sentence that failed in the database.</summary>
    public string? Entity { get; init; }

    /// <summary>What the sentence that failed did: insert, update, delete, select.</summary>
    public string? Action { get; init; }

    /// <summary>The names of the query that don't exist, with the closest ones.</summary>
    public IReadOnlyList<Suggestion> Suggestions { get; init; } = [];

    /// <summary>The transport the operation went by.</summary>
    public Transport? Transport { get; internal set; }

    /// <summary>The operation of the common API that failed: execute, entities, …</summary>
    public string? Operation { get; internal set; }

    internal GatewayException(ErrorCode code, string message, Exception? cause = null) : base(message, cause) => Code = code;

    /// <summary>Whether the error has that code.</summary>
    public bool Is(ErrorCode code) => Code == code;

    /// <inheritdoc/>
    public override string ToString() => $"{Code.Text()}{(Name is null ? "" : $" ({Name})")}: {Message}";

    internal static GatewayException OfTransport(Transport transport, string message, Exception? cause = null) =>
        new(ErrorCode.Transport, message, cause) { Transport = transport };

    internal static GatewayException OfTimeout(Transport transport, string operation, TimeSpan timeout) =>
        new(ErrorCode.Timeout, $"{operation} took longer than {timeout.TotalMilliseconds} ms") { Transport = transport, Operation = operation };

    internal static GatewayException Unsupported(Transport transport, string operation)
    {
        var where = operation switch
        {
            "whoami" => "use an http(s):// connection",
            "queries" => "use an http(s):// or ws(s):// connection (on MCP they are the tools query_[<namespace>__]<query> of tools/list)",
            "subscribeEntity" or "subscribeQuery" => "use a ws(s):// connection (or the SSE of GET /subscribe)",
            "unsubscribe" or "on" => "use a ws(s):// connection",
            "typings" or "files" or "fileUpload" or "fileUrl" => "use an http(s):// or ws(s):// connection",
            "schemas" => "use an http(s):// or ws(s):// connection to the root of the gateway",
            "stream" => "reads in streaming need an http(s):// or ws(s):// connection",
            _ => "not on this transport",
        };
        return new(ErrorCode.Unsupported, $"{operation} is not available on {transport.Text()}: {where}") { Transport = transport, Operation = operation };
    }

    /// <summary>An error as the gateway answered it, on any transport</summary>
    internal static GatewayException OfGateway(Transport transport, int status, string? name, JsonNode? dbCode, string message, IReadOnlyList<Suggestion>? suggestions,
        Transports.ErrorBody? body = null)
    {
        var code = dbCode switch
        {
            null => null,
            JsonValue v when v.TryGetValue(out string? text) => text,
            _ => dbCode.ToJsonString(),
        };
        return new(ErrorCodes.Of(status, code, body?.Category), message)
        {
            Name = string.IsNullOrEmpty(name) ? null : name,
            Status = status,
            DbCode = code,
            Category = body?.Category,
            Entity = body?.Entity,
            Action = body?.Action,
            Suggestions = suggestions ?? [],
            Transport = transport,
        };
    }
}
