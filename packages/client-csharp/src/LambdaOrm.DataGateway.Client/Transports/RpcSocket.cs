using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>
/// JSON-RPC 2.0 over a WebSocket: requests matched to their answers by id, and the notifications of the server to
/// their listeners. The handshake carries the headers (the credential).
/// </summary>
internal sealed class RpcSocket(string url) : IAsyncDisposable
{
    public string Url { get; } = url;

    private readonly ClientWebSocket socket = new();
    private readonly SemaphoreSlim sending = new(1, 1);
    private readonly ConcurrentDictionary<long, TaskCompletionSource<RpcMessage>> pending = new();
    private readonly object gate = new();
    private readonly Dictionary<string, Dictionary<long, Action<JsonNode?>>> listeners = [];
    private long next;
    private long nextKey;
    private volatile bool closed;
    private Task? reader;
    private readonly CancellationTokenSource stop = new();
    private volatile Target? target;

    /// <summary>Opens the socket with the headers of the moment, within the timeout of the connection</summary>
    public Task OpenAsync(Target target, CancellationToken cancel) => target.WithinAsync("connect", cancel, async token =>
    {
        this.target = target;
        foreach (var (name, value) in await target.HeadersNowAsync(token).ConfigureAwait(false))
            socket.Options.SetRequestHeader(name, value);
        socket.Options.CollectHttpResponseDetails = true;
        try
        {
            await socket.ConnectAsync(new Uri(Url), token).ConfigureAwait(false);
        }
        catch (Exception e) when (e is WebSocketException or HttpRequestException)
        {
            var status = (int)socket.HttpStatusCode;
            if (status >= 400)
                throw GatewayException.OfGateway(target.Transport, status, "HandshakeError", null,
                    $"the handshake of {Url} was rejected: {status} {socket.HttpStatusCode}", null);
            throw GatewayException.OfTransport(target.Transport,
                $"can't connect to {Url} (refused, or the credential was rejected): {Failures.Cause(e)}", e);
        }
        reader = Task.Run(ReadAsync);
        return true;
    });

    private async Task ReadAsync()
    {
        var buffer = new byte[64 * 1024];
        var message = new MemoryStream();
        try
        {
            while (socket.State == WebSocketState.Open)
            {
                var received = await socket.ReceiveAsync(buffer, stop.Token).ConfigureAwait(false);
                if (received.MessageType == WebSocketMessageType.Close) break;
                message.Write(buffer, 0, received.Count);
                if (!received.EndOfMessage) continue;
                var text = Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length);
                message.SetLength(0);
                Receive(text);
            }
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException)
        {
            // the connection was closed
        }
        closed = true;
        foreach (var id in pending.Keys)
            if (pending.TryRemove(id, out var waiting)) waiting.TrySetResult(RpcMessage.Closed("the connection was closed"));
    }

    private void Receive(string text)
    {
        var message = RpcMessage.Parse(text);
        if (message is null) return;
        if (message.Id is not null)
        {
            if (message.AnswerId is { } id && pending.TryRemove(id, out var waiting)) waiting.TrySetResult(message);
            return;
        }
        if (message.Method is null) return;
        Action<JsonNode?>[] now;
        lock (gate)
        {
            if (!listeners.TryGetValue(message.Method, out var list)) return;
            now = [.. list.Values];
        }
        foreach (var listener in now) listener(message.Params);
    }

    private async Task<string?> SendAsync(JsonObject message, CancellationToken cancel)
    {
        var bytes = Encoding.UTF8.GetBytes(message.ToJsonString());
        await sending.WaitAsync(cancel).ConfigureAwait(false);
        try
        {
            await socket.SendAsync(bytes, WebSocketMessageType.Text, true, cancel).ConfigureAwait(false);
            return null;
        }
        catch (Exception e) when (e is WebSocketException or ObjectDisposedException or InvalidOperationException)
        {
            return e.Message;
        }
        finally
        {
            sending.Release();
        }
    }

    /// <summary>The params of a request with the traceparent of the moment in its <c>_meta</c>, when there is one</summary>
    private JsonNode? Traced(JsonNode? @params) => Traced(@params, target?.TraceparentNow());

    /// <summary>
    /// The params with the traceparent in <c>_meta.traceparent</c>: a copy (the caller's params are never changed),
    /// only when they are an object or absent; as they are without a traceparent
    /// </summary>
    internal static JsonNode? Traced(JsonNode? @params, string? trace)
    {
        if (trace is null || @params is not (null or JsonObject)) return @params;
        var copy = @params is null ? new JsonObject() : (JsonObject)@params.DeepClone();
        if (copy["_meta"] is not JsonObject meta) copy["_meta"] = meta = new JsonObject();
        meta["traceparent"] = trace;
        return copy;
    }

    /// <summary>Sends a request and waits for its answer, until the token ends</summary>
    public async Task<RpcMessage> RequestAsync(string method, JsonNode @params, CancellationToken cancel)
    {
        if (closed || reader is null) return RpcMessage.Closed("the connection is closed");
        var id = Interlocked.Increment(ref next);
        var waiting = new TaskCompletionSource<RpcMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        pending[id] = waiting;
        try
        {
            var problem = await SendAsync(new JsonObject { ["jsonrpc"] = "2.0", ["id"] = id, ["method"] = method, ["params"] = Traced(@params) }, cancel)
                .ConfigureAwait(false);
            if (problem is not null) return RpcMessage.Closed($"the connection was closed: {problem}");
            return await waiting.Task.WaitAsync(cancel).ConfigureAwait(false);
        }
        finally
        {
            pending.TryRemove(id, out _);
        }
    }

    /// <summary>
    /// The id of a request to send with <see cref="SendRequestAsync"/>, and where its answer will come; null when the
    /// connection is closed (query.stream: its rows come in notifications with this id, listened to before it goes)
    /// </summary>
    public (long Id, TaskCompletionSource<RpcMessage> Answer)? Begin()
    {
        if (closed || reader is null) return null;
        var id = Interlocked.Increment(ref next);
        var waiting = new TaskCompletionSource<RpcMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        pending[id] = waiting;
        return (id, waiting);
    }

    public async Task<string?> SendRequestAsync(long id, string method, JsonNode @params, CancellationToken cancel)
    {
        var problem = await SendAsync(new JsonObject { ["jsonrpc"] = "2.0", ["id"] = id, ["method"] = method, ["params"] = Traced(@params) }, cancel)
            .ConfigureAwait(false);
        if (problem is not null) Forget(id);
        return problem;
    }

    public void Forget(long id) => pending.TryRemove(id, out _);

    public Task<string?> NotifyAsync(string method, JsonNode @params, CancellationToken cancel) =>
        SendAsync(new JsonObject { ["jsonrpc"] = "2.0", ["method"] = method, ["params"] = Traced(@params) }, cancel);

    public async Task NotifyAsync(string method, CancellationToken cancel)
    {
        var problem = await SendAsync(new JsonObject { ["jsonrpc"] = "2.0", ["method"] = method }, cancel).ConfigureAwait(false);
        if (problem is not null) throw new WebSocketException(problem);
    }

    public IDisposable On(string method, Action<JsonNode?> listener)
    {
        long key;
        lock (gate)
        {
            key = ++nextKey;
            if (!listeners.TryGetValue(method, out var list)) listeners[method] = list = [];
            list[key] = listener;
        }
        return new Off(() =>
        {
            lock (gate)
                if (listeners.TryGetValue(method, out var list)) list.Remove(key);
        });
    }

    public async ValueTask DisposeAsync()
    {
        if (reader is not null && socket.State == WebSocketState.Open)
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            try { await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "", limit.Token).ConfigureAwait(false); }
            catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException) { }
        }
        stop.Cancel();
        if (reader is not null) await reader.ConfigureAwait(false);
        closed = true;
        socket.Dispose();
        stop.Dispose();
    }

    private sealed class Off(Action off) : IDisposable
    {
        private Action? off = off;

        public void Dispose() => Interlocked.Exchange(ref off, null)?.Invoke();
    }
}
