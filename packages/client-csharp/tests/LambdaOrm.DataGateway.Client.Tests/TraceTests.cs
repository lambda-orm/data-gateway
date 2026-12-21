using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using LambdaOrm.DataGateway.Transports;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

public sealed class TraceTests : IDisposable
{
    private const string Trace = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

    private readonly HttpListener listener = new();
    private readonly ConcurrentQueue<string> headers = new();
    private readonly ConcurrentQueue<JsonNode?> messages = new();

    private static GatewayOptions Options(Func<string?> traceparent) => new() { Environment = _ => null, Traceparent = traceparent };

    /// <summary>A gateway that records the traceparent of each request (and of each message of a WebSocket) and answers []</summary>
    private string Serve()
    {
        var probe = new TcpListener(IPAddress.Loopback, 0);
        probe.Start();
        var port = ((IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        listener.Start();
        _ = Task.Run(async () =>
        {
            while (listener.IsListening)
            {
                HttpListenerContext context;
                try { context = await listener.GetContextAsync(); }
                catch (Exception e) when (e is HttpListenerException or ObjectDisposedException or InvalidOperationException) { return; }
                _ = Task.Run(() => AnswerAsync(context));
            }
        });
        return $"127.0.0.1:{port}/lab";
    }

    private async Task AnswerAsync(HttpListenerContext context)
    {
        headers.Enqueue(context.Request.Headers["traceparent"] ?? "null");
        if (context.Request.IsWebSocketRequest)
        {
            var ws = (await context.AcceptWebSocketAsync(null)).WebSocket;
            var buffer = new byte[64 * 1024];
            try
            {
                while (ws.State == WebSocketState.Open)
                {
                    var received = await ws.ReceiveAsync(buffer, CancellationToken.None);
                    if (received.MessageType == WebSocketMessageType.Close) break;
                    var message = JsonNode.Parse(Encoding.UTF8.GetString(buffer, 0, received.Count))!;
                    messages.Enqueue(message["params"]?.DeepClone());
                    var answer = new JsonObject { ["jsonrpc"] = "2.0", ["id"] = message["id"]!.DeepClone(), ["result"] = new JsonArray() };
                    await ws.SendAsync(Encoding.UTF8.GetBytes(answer.ToJsonString()), WebSocketMessageType.Text, true, CancellationToken.None);
                }
                await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None);
            }
            catch (WebSocketException) { }
            return;
        }
        using (var reader = new StreamReader(context.Request.InputStream)) await reader.ReadToEndAsync();
        var body = "[]"u8.ToArray();
        context.Response.ContentType = "application/json";
        context.Response.ContentLength64 = body.Length;
        await context.Response.OutputStream.WriteAsync(body);
        context.Response.Close();
    }

    public void Dispose() => listener.Close();

    [Fact]
    public async Task EachRequestCarriesTheTraceparentOfTheMoment()
    {
        string? now = Trace;
        await using (var gw = await GatewayClient.ConnectAsync($"http://{Serve()}", Options(() => now)))
        {
            await gw.ExecuteAsync("Countries");
            now = null;
            await gw.ExecuteAsync("Countries");
            now = "";
            await gw.ExecuteAsync("Countries");
        }
        Assert.Equal([Trace, "null", "null"], headers.ToArray());
    }

    [Fact]
    public async Task WithoutAFunctionTheCurrentActivity()
    {
        var url = Serve();
        await using (var gw = await GatewayClient.ConnectAsync($"http://{url}", new GatewayOptions { Environment = _ => null }))
        {
            using (var activity = new System.Diagnostics.Activity("caller").SetParentId(Trace).Start())
                await gw.ExecuteAsync("Countries");
            await gw.ExecuteAsync("Countries");
        }
        await using (var gw = await GatewayClient.ConnectAsync($"ws://{url}", new GatewayOptions { Environment = _ => null }))
        {
            using var activity = new System.Diagnostics.Activity("caller").SetParentId(Trace).Start();
            await gw.ExecuteAsync("Countries");
        }
        var seen = headers.ToArray();
        Assert.StartsWith("00-4bf92f3577b34da6a3ce929d0e0e4736-", seen[0]);
        Assert.DoesNotContain(",", seen[0]);
        Assert.Equal("null", seen[1]);
        Assert.StartsWith("00-4bf92f3577b34da6a3ce929d0e0e4736-", messages.ToArray()[0]?["_meta"]?["traceparent"]?.GetValue<string>());
    }

    [Fact]
    public async Task AFunctionThatFailsSendsNone()
    {
        await using (var gw = await GatewayClient.ConnectAsync($"http://{Serve()}", Options(() => throw new InvalidOperationException("boom"))))
            await gw.ExecuteAsync("Countries");
        Assert.Equal(["null"], headers.ToArray());
    }

    [Fact]
    public async Task OverAWebSocketInTheHandshakeAndTheMetaOfEachMessage()
    {
        var n = 0;
        await using (var gw = await GatewayClient.ConnectAsync($"ws://{Serve()}", Options(() => n++ == 2 ? null : $"00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b{n}-01")))
        {
            await gw.ExecuteAsync("Countries");
            await gw.ExecuteAsync("Countries");
        }
        Assert.Equal(["00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b1-01"], headers.ToArray());
        var sent = messages.ToArray();
        Assert.Equal(2, sent.Length);
        Assert.Equal("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b2-01", sent[0]?["_meta"]?["traceparent"]?.GetValue<string>());
        Assert.Null(sent[1]?["_meta"]);
    }

    [Fact]
    public void TheMetaIsACopyOnlyOfAnObject()
    {
        var mine = new JsonObject { ["query"] = "Countries", ["_meta"] = new JsonObject { ["progressToken"] = 1 } };
        var traced = RpcSocket.Traced(mine, Trace)!;
        Assert.Equal(Trace, traced["_meta"]!["traceparent"]!.GetValue<string>());
        Assert.Equal(1, traced["_meta"]!["progressToken"]!.GetValue<int>());
        Assert.Null(mine["_meta"]!["traceparent"]);
        Assert.Equal(Trace, RpcSocket.Traced(null, Trace)!["_meta"]!["traceparent"]!.GetValue<string>());
        var list = new JsonArray(1, 2);
        Assert.Same(list, RpcSocket.Traced(list, Trace));
        Assert.Same(mine, RpcSocket.Traced(mine, null));
    }
}
