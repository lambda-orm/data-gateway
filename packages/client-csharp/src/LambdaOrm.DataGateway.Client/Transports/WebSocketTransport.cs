using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>The JSON-RPC 2.0 API of the gateway over WebSocket, with its notifications</summary>
internal sealed partial class WebSocketTransport(Target target) : ITransport, INotifier
{
    private readonly RpcSocket socket = new(target.Url);

    public Task OpenAsync(CancellationToken cancel) => socket.OpenAsync(target, cancel);

    public ValueTask DisposeAsync() => socket.DisposeAsync();

    public IDisposable On(string method, Action<JsonNode?> listener) => socket.On(method, listener);

    public async Task<JsonNode?> CallAsync(string operation, JsonObject args, CancellationToken cancel)
    {
        var route = Operations.Rpc(operation, args) ?? throw GatewayException.Unsupported(Transport.WebSocket, operation);
        var message = await target.WithinAsync(operation, cancel, token => socket.RequestAsync(route.Method, route.Params, token)).ConfigureAwait(false);
        if (message.Error is { } error) throw Failure(error);
        return message.Result;
    }

    /// <summary>The exception of an answer of JSON-RPC with an error</summary>
    internal static GatewayException Failure(RpcError error)
    {
        var data = ErrorBody.Of(error.Data);
        if (error.Code == RpcMessage.ClosedCode && data.Status == 0)
            return GatewayException.OfTransport(Transport.WebSocket, error.Message);
        // a JSON-RPC error of its own (an unknown method, invalid params) has no status: the codes say which
        var status = data.Status != 0 ? data.Status : error.Code switch { -32601 => 404, -32602 => 400, _ => 500 };
        return GatewayException.OfGateway(Transport.WebSocket, status, data.Name, data.Code, error.Message, data.Suggestions, data);
    }
}
