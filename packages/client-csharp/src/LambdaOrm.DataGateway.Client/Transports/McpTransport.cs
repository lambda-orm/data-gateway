using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>
/// The MCP server of a schema as a transport: each operation is the tool with its name (<c>orm_execute</c>,
/// <c>schema_entities</c>, …), and its answer what REST answers. The channel (Streamable HTTP, the legacy HTTP+SSE or
/// a WebSocket) is what each subclass adds.
/// </summary>
internal abstract class McpTransport(Target target) : ITransport
{
    private const string ProtocolVersion = "2025-03-26";

    protected Target Target { get; } = target;

    /// <summary>Sends a request of JSON-RPC and gives its answer</summary>
    protected abstract Task<RpcMessage> RequestAsync(string method, JsonObject @params, CancellationToken cancel);

    /// <summary>Opens the channel, before initialize</summary>
    protected abstract Task ConnectAsync(CancellationToken cancel);

    /// <summary>Sends notifications/initialized</summary>
    protected abstract Task InitializedAsync(CancellationToken cancel);

    public abstract ValueTask DisposeAsync();

    public async Task OpenAsync(CancellationToken cancel)
    {
        await ConnectAsync(cancel).ConfigureAwait(false);
        await Target.WithinAsync("initialize", cancel, async token =>
        {
            var initialize = new JsonObject
            {
                ["protocolVersion"] = ProtocolVersion,
                ["capabilities"] = new JsonObject(),
                ["clientInfo"] = new JsonObject { ["name"] = "LambdaOrm.DataGateway.Client", ["version"] = GatewayClient.Version },
            };
            var message = await RequestAsync("initialize", initialize, token).ConfigureAwait(false);
            if (message.Error is { } error) throw RpcFailure(error);
            await InitializedAsync(token).ConfigureAwait(false);
            return true;
        }).ConfigureAwait(false);
    }

    public async Task<JsonNode?> CallAsync(string operation, JsonObject args, CancellationToken cancel)
    {
        // MCP's own ping: the server answers {}, so the result is the pong of the other transports
        if (operation == "ping")
        {
            var pong = await Target.WithinAsync(operation, cancel, token => RequestAsync("ping", [], token)).ConfigureAwait(false);
            if (pong.Error is { } failure) throw RpcFailure(failure);
            return new JsonObject { ["message"] = "pong" };
        }
        var route = Operations.Mcp(operation, args) ?? throw GatewayException.Unsupported(Target.Transport, operation);
        var message = await Target.WithinAsync(operation, cancel,
            token => RequestAsync("tools/call", new JsonObject { ["name"] = route.Method, ["arguments"] = route.Params }, token)).ConfigureAwait(false);
        if (message.Error is { } error) throw RpcFailure(error);
        return ToolResult(message.Result);
    }

    /// <summary>A JSON-RPC error of the MCP server: not authenticated (-32001), an unknown tool, invalid arguments</summary>
    private GatewayException RpcFailure(RpcError e)
    {
        if (e.Code == RpcMessage.ClosedCode && e.Message.Contains("closed", StringComparison.Ordinal))
            return GatewayException.OfTransport(Target.Transport, e.Message);
        return GatewayException.OfGateway(Target.Transport, e.Code == -32001 ? 401 : 400, "McpError", null, e.Message, null);
    }

    /// <summary>The JSON of the text, or the error of an isError result with the name, status and code of its structuredContent</summary>
    private JsonNode? ToolResult(JsonNode? raw)
    {
        var value = ToolValue(raw, Target.Transport);
        if (!Target.TruncatedRows && value is JsonObject cut && cut["truncated"] is JsonValue tr && tr.TryGetValue(out bool truncated) && truncated
            && cut["rows"] is JsonArray)
        {
            var hint = cut["hint"] is JsonValue h && h.TryGetValue(out string? hs) && hs.Length > 0 ? hs : "ask for less with page()";
            throw new GatewayException(ErrorCode.Truncated,
                $"{cut["returned"]?.ToJsonString() ?? "?"} of {cut["total"]?.ToJsonString() ?? "?"} rows (mcp.maxRows of the gateway): {hint}")
            { Transport = Target.Transport };
        }
        return value;
    }

    /// <summary>
    /// The value of the result of a tool (the JSON of its text), or the error of an isError result with the name, status
    /// and code of its structuredContent; also for the MCP of management (<see cref="AdminClient"/>)
    /// </summary>
    internal static JsonNode? ToolValue(JsonNode? raw, Transport transport)
    {
        if (raw is not JsonObject result) throw GatewayException.OfTransport(transport, "the answer of tools/call is not a result of a tool");
        string? text = null;
        foreach (var content in result["content"] as JsonArray ?? [])
            if (content?["type"]?.GetValue<string>() == "text" && content["text"] is JsonValue t && t.TryGetValue(out string? s))
            {
                text = s;
                break;
            }
        if (result["isError"] is JsonValue isError && isError.TryGetValue(out bool failed) && failed)
        {
            var message = text ?? "error";
            var colon = text?.IndexOf(':') ?? -1;
            var name = colon > 0 ? text![..colon] : null;
            var body = ErrorBody.Of(result["structuredContent"]);
            if (!string.IsNullOrEmpty(body.Error)) name = body.Error;
            if (!string.IsNullOrEmpty(body.Message)) message = body.Message;
            throw GatewayException.OfGateway(transport, body.Status, name, body.Code, message, body.Suggestions, body);
        }
        if (string.IsNullOrEmpty(text)) return null;
        try { return JsonNode.Parse(text); }
        catch (JsonException) { throw GatewayException.OfTransport(transport, "the text of the result of the tool is not JSON"); }
    }

    /// <summary>The answer of a POST of Streamable HTTP that came as a stream: the last data of its events</summary>
    internal static string LastEventData(string payload)
    {
        var last = "";
        foreach (var line in payload.Replace("\r\n", "\n").Split('\n'))
            if (line.StartsWith("data:", StringComparison.Ordinal) && line[5..].Trim() is { Length: > 0 } data)
                last = data;
        return last;
    }

    protected static JsonObject Request(long id, string method, JsonObject @params) =>
        new() { ["jsonrpc"] = "2.0", ["id"] = id, ["method"] = method, ["params"] = @params };

    protected static JsonObject Initialized() => new() { ["jsonrpc"] = "2.0", ["method"] = "notifications/initialized" };

    protected async Task<HttpRequestMessage> HttpRequestAsync(HttpMethod method, string url, CancellationToken cancel)
    {
        var request = new HttpRequestMessage(method, url);
        foreach (var (name, value) in await Target.HeadersNowAsync(cancel).ConfigureAwait(false))
            request.Headers.TryAddWithoutValidation(name, value);
        return request;
    }

    protected GatewayException Failed(string what, Exception e) => GatewayException.OfTransport(Target.Transport, $"{what}: {Failures.Cause(e)}", e);
}

/// <summary>MCP Streamable HTTP: every request a POST to {schema}/mcp (the answer as JSON, or as one event of a stream)</summary>
internal sealed class McpHttpTransport(Target target, HttpClient http) : McpTransport(target)
{
    private long next;
    private volatile string? session;

    private string Endpoint => $"{Target.Url}/mcp";

    protected override Task ConnectAsync(CancellationToken cancel) => Task.CompletedTask;

    protected override async Task InitializedAsync(CancellationToken cancel) => await PostAsync(Initialized(), false, cancel).ConfigureAwait(false);

    protected override async Task<RpcMessage> RequestAsync(string method, JsonObject @params, CancellationToken cancel) =>
        await PostAsync(Request(Interlocked.Increment(ref next), method, @params), true, cancel).ConfigureAwait(false) ?? new RpcMessage();

    private async Task<HttpRequestMessage> To(HttpMethod method, CancellationToken cancel)
    {
        var request = await HttpRequestAsync(method, Endpoint, cancel).ConfigureAwait(false);
        if (session is { } s) request.Headers.TryAddWithoutValidation("Mcp-Session-Id", s);
        return request;
    }

    private async Task<RpcMessage?> PostAsync(JsonObject body, bool isRequest, CancellationToken cancel)
    {
        using var request = await To(HttpMethod.Post, cancel).ConfigureAwait(false);
        request.Headers.TryAddWithoutValidation("Accept", "application/json, text/event-stream");
        request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        HttpResponseMessage response;
        string payload;
        try
        {
            response = await http.SendAsync(request, cancel).ConfigureAwait(false);
            payload = await response.Content.ReadAsStringAsync(cancel).ConfigureAwait(false);
        }
        catch (HttpRequestException e)
        {
            throw Failed($"POST {Endpoint}", e);
        }
        using (response)
        {
            if (response.Headers.TryGetValues("Mcp-Session-Id", out var sessions)) session = sessions.FirstOrDefault() ?? session;
            if (!isRequest) return null;
            var status = (int)response.StatusCode;
            if (response.Content.Headers.ContentType?.MediaType == "text/event-stream")
                payload = LastEventData(payload); // the last data of the stream is the answer
            if (payload.Trim().Length == 0)
                throw GatewayException.OfGateway(Target.Transport, status, "McpError", null, $"POST {Endpoint} answered {status} without a body", null);
            var message = RpcMessage.Parse(payload);
            if (message is not null) return message;
            if (status >= 400) throw GatewayException.OfGateway(Target.Transport, status, "McpError", null, payload.Trim(), null);
            throw GatewayException.OfTransport(Target.Transport, $"POST {Endpoint} answered something that is not JSON-RPC");
        }
    }

    /// <summary>Ends the session of a stateful server</summary>
    public override async ValueTask DisposeAsync()
    {
        if (session is null) return;
        using var limit = new CancellationTokenSource(Target.Timeout);
        try
        {
            using var request = await To(HttpMethod.Delete, limit.Token).ConfigureAwait(false);
            using var _ = await http.SendAsync(request, limit.Token).ConfigureAwait(false);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or GatewayException) { }
    }
}

/// <summary>
/// MCP HTTP+SSE (legacy): GET {schema}/sse opens the stream; its first event says where to POST the requests, and
/// the answers come by the stream
/// </summary>
internal sealed class McpSseTransport(Target target, HttpClient http) : McpTransport(target)
{
    private long next;
    private string messages = "";
    private readonly ConcurrentDictionary<long, TaskCompletionSource<RpcMessage>> pending = new();
    private readonly CancellationTokenSource stop = new();
    private volatile bool closed;
    private Task? reader;

    private string Sse => $"{Target.Url}/sse";

    protected override Task ConnectAsync(CancellationToken cancel) => Target.WithinAsync("connect", cancel, async token =>
    {
        using var request = await HttpRequestAsync(HttpMethod.Get, Sse, token).ConfigureAwait(false);
        request.Headers.TryAddWithoutValidation("Accept", "text/event-stream");
        HttpResponseMessage response;
        try
        {
            // the stream lives until DisposeAsync, not until the token of the opening ends
            response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, stop.Token).WaitAsync(token).ConfigureAwait(false);
        }
        catch (HttpRequestException e)
        {
            throw Failed($"GET {Sse}", e);
        }
        if ((int)response.StatusCode != 200)
        {
            response.Dispose();
            throw GatewayException.OfGateway(Target.Transport, (int)response.StatusCode, "McpError", null, $"GET {Sse} answered {(int)response.StatusCode}", null);
        }
        var endpoint = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        reader = Task.Run(() => ReadAsync(response, endpoint));
        string path;
        try
        {
            path = await endpoint.Task.WaitAsync(token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (!cancel.IsCancellationRequested)
        {
            throw GatewayException.OfTransport(Target.Transport, $"{Sse} sent no endpoint event");
        }
        if (!Uri.TryCreate(new Uri(Sse), path, out var url))
            throw GatewayException.OfTransport(Target.Transport, $"the endpoint event of {Sse} is not a URL: {path}");
        messages = url.ToString();
        return true;
    });

    private async Task ReadAsync(HttpResponseMessage response, TaskCompletionSource<string> endpoint)
    {
        try
        {
            using (response)
            {
                using var stream = await response.Content.ReadAsStreamAsync(stop.Token).ConfigureAwait(false);
                using var lines = new StreamReader(stream, Encoding.UTF8);
                var kind = "message";
                var data = new List<string>();
                while (await lines.ReadLineAsync(stop.Token).ConfigureAwait(false) is { } line)
                {
                    if (line.Length == 0)
                    {
                        if (data.Count > 0 || kind == "endpoint")
                        {
                            var text = string.Join("\n", data);
                            if (kind == "endpoint") endpoint.TrySetResult(text);
                            else if (kind == "message") Receive(text);
                        }
                        kind = "message";
                        data.Clear();
                    }
                    else if (line.StartsWith("event:", StringComparison.Ordinal)) kind = line[6..].Trim();
                    else if (line.StartsWith("data:", StringComparison.Ordinal)) data.Add(line[5..].StartsWith(' ') ? line[6..] : line[5..]);
                }
            }
        }
        catch (Exception e) when (e is IOException or OperationCanceledException or ObjectDisposedException or HttpRequestException)
        {
            // the stream was closed
        }
        closed = true;
        endpoint.TrySetException(GatewayException.OfTransport(Target.Transport, $"{Sse} closed before its endpoint event"));
        foreach (var id in pending.Keys)
            if (pending.TryRemove(id, out var waiting)) waiting.TrySetResult(RpcMessage.Closed("the SSE stream was closed"));
    }

    private void Receive(string text)
    {
        if (RpcMessage.Parse(text) is { AnswerId: { } id } message && pending.TryRemove(id, out var waiting)) waiting.TrySetResult(message);
    }

    private async Task PostAsync(JsonObject body, CancellationToken cancel)
    {
        using var request = await HttpRequestAsync(HttpMethod.Post, messages, cancel).ConfigureAwait(false);
        request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        try
        {
            using var response = await http.SendAsync(request, cancel).ConfigureAwait(false);
            await response.Content.ReadAsByteArrayAsync(cancel).ConfigureAwait(false);
            var status = (int)response.StatusCode;
            if (status >= 400) throw GatewayException.OfGateway(Target.Transport, status, "McpError", null, $"POST {messages} answered {status}", null);
        }
        catch (HttpRequestException e)
        {
            throw Failed($"POST {messages}", e);
        }
    }

    protected override Task InitializedAsync(CancellationToken cancel) => PostAsync(Initialized(), cancel);

    protected override async Task<RpcMessage> RequestAsync(string method, JsonObject @params, CancellationToken cancel)
    {
        if (closed) return RpcMessage.Closed("the SSE stream is closed");
        var id = Interlocked.Increment(ref next);
        var waiting = new TaskCompletionSource<RpcMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        pending[id] = waiting;
        try
        {
            await PostAsync(Request(id, method, @params), cancel).ConfigureAwait(false);
            return await waiting.Task.WaitAsync(cancel).ConfigureAwait(false);
        }
        finally
        {
            pending.TryRemove(id, out _);
        }
    }

    public override async ValueTask DisposeAsync()
    {
        stop.Cancel();
        if (reader is not null) await reader.ConfigureAwait(false);
        stop.Dispose();
    }
}

/// <summary>MCP over WebSocket (not standard): the same JSON-RPC messages on a socket at {schema}/mcp</summary>
internal sealed class McpWebSocketTransport(Target target) : McpTransport(target)
{
    private readonly RpcSocket socket = new($"{target.Url}/mcp");

    protected override Task ConnectAsync(CancellationToken cancel) => socket.OpenAsync(Target, cancel);

    protected override async Task InitializedAsync(CancellationToken cancel)
    {
        try { await socket.NotifyAsync("notifications/initialized", cancel).ConfigureAwait(false); }
        catch (WebSocketException e) { throw Failed("notifications/initialized", e); }
    }

    protected override Task<RpcMessage> RequestAsync(string method, JsonObject @params, CancellationToken cancel) =>
        socket.RequestAsync(method, @params, cancel);

    public override ValueTask DisposeAsync() => socket.DisposeAsync();
}
