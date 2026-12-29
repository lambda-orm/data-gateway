using System.Text.Json;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>One of the five transports: an operation of the common API in, its result as JSON (or a GatewayException) out</summary>
internal interface ITransport : IAsyncDisposable
{
    Task OpenAsync(CancellationToken cancel);

    Task<JsonNode?> CallAsync(string operation, JsonObject args, CancellationToken cancel);
}

/// <summary>A transport with reads in streaming (the gateway ≥ 8.2): REST (NDJSON) and WebSocket (query.stream)</summary>
internal interface IStreamer
{
    /// <summary>Its batches as they come; leaving the enumeration before its end stops the read in the gateway</summary>
    IAsyncEnumerable<JsonArray> StreamAsync(JsonObject args, CancellationToken cancel);
}

/// <summary>A transport that decodes the results into their type while they arrive: REST</summary>
internal interface IDecoder
{
    /// <summary>A result that is not of the type is the exception of its decoding</summary>
    Task<T> CallAsync<T>(string operation, JsonObject args, CancellationToken cancel);

    /// <summary>The rows of a stream, each one decoded from its line</summary>
    IAsyncEnumerable<T> StreamAsync<T>(JsonObject args, CancellationToken cancel);
}

/// <summary>A transport with the notifications of the gateway: only the WebSocket (JSON-RPC) one</summary>
internal interface INotifier
{
    IDisposable On(string method, Action<JsonNode?> listener);
}

/// <summary>A message of JSON-RPC 2.0</summary>
internal sealed class RpcMessage
{
    public JsonNode? Id { get; init; }
    public string? Method { get; init; }
    public JsonNode? Params { get; init; }
    public JsonNode? Result { get; init; }
    public RpcError? Error { get; init; }

    /// <summary>The code of the error a request gets when the connection closes before its answer</summary>
    public const int ClosedCode = -32603;

    public static RpcMessage Closed(string message) => new() { Error = new RpcError(ClosedCode, message, null) };

    public static RpcMessage? Parse(string text)
    {
        JsonObject? o;
        try { o = JsonNode.Parse(text) as JsonObject; }
        catch (JsonException) { return null; }
        if (o is null) return null;
        RpcError? error = null;
        if (o["error"] is JsonObject e)
        {
            var code = e["code"] is JsonValue c && c.TryGetValue(out int n) ? n : 0;
            var message = e["message"] is JsonValue m && m.TryGetValue(out string? s) ? s : "";
            error = new RpcError(code, message, e["data"]);
        }
        return new RpcMessage
        {
            Id = o["id"],
            Method = o["method"] is JsonValue mv && mv.TryGetValue(out string? method) ? method : null,
            Params = o["params"],
            Result = o["result"],
            Error = error,
        };
    }

    /// <summary>The id of an answer, or null when it is a notification</summary>
    public long? AnswerId => Id is JsonValue v && v.TryGetValue(out long id) ? id : null;
}

internal sealed record RpcError(int Code, string Message, JsonNode? Data);

/// <summary>The fields of an error as the gateway gives it, on any transport</summary>
internal sealed class ErrorBody
{
    public string? Error { get; private init; }
    public string? Name { get; private init; }
    public int Status { get; private init; }
    public JsonNode? Code { get; private init; }
    public string? Message { get; private init; }
    public IReadOnlyList<Suggestion>? Suggestions { get; private init; }
    public string? Category { get; private init; }
    public string? Entity { get; private init; }
    public string? Action { get; private init; }

    public static ErrorBody Of(JsonNode? node)
    {
        if (node is not JsonObject o) return new ErrorBody();
        string? Text(string key) => o[key] is JsonValue v && v.TryGetValue(out string? s) ? s : null;
        IReadOnlyList<Suggestion>? suggestions = null;
        try { suggestions = o["suggestions"]?.Deserialize<List<Suggestion>>(); }
        catch (JsonException) { }
        return new ErrorBody
        {
            Error = Text("error"),
            Name = Text("name"),
            Status = o["status"] is JsonValue s && s.TryGetValue(out int status) ? status : 0,
            Code = o["code"],
            Message = Text("message"),
            Suggestions = suggestions,
            Category = Text("category"),
            Entity = Text("entity"),
            Action = Text("action"),
        };
    }
}

internal static class Failures
{
    /// <summary>The innermost message of an exception: what happened, without the repetition of the wrappers</summary>
    public static string Cause(Exception e)
    {
        while (e.InnerException is not null) e = e.InnerException;
        return e.Message;
    }
}
