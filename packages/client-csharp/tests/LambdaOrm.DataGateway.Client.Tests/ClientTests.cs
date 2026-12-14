using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

public class ConnectionTests
{
    private static GatewayOptions NoEnv(GatewayOptions? options = null) => (options ?? new GatewayOptions()) with { Environment = _ => null };

    [Theory]
    [InlineData("http://localhost:8080/northwind", Transport.Http, "http://localhost:8080/northwind")]
    [InlineData("https://api.example.com/data/accounts/v1/", Transport.Http, "https://api.example.com/data/accounts/v1")]
    [InlineData("ws://localhost:8083/northwind", Transport.WebSocket, "ws://localhost:8083/northwind")]
    [InlineData("mcp+http://localhost:8081/northwind", Transport.McpHttp, "http://localhost:8081/northwind")]
    [InlineData("mcp+sses://gw/northwind", Transport.McpSse, "https://gw/northwind")]
    [InlineData("mcp+wss://gw:8082/iot/v1", Transport.McpWebSocket, "wss://gw:8082/iot/v1")]
    [InlineData("http://localhost:8080/", Transport.Http, "http://localhost:8080")]
    public void TheSchemeChoosesTheTransport(string text, Transport transport, string url)
    {
        var target = Target.Parse(text, NoEnv());
        Assert.Equal(transport, target.Transport);
        Assert.Equal(url, target.Url);
    }

    [Theory]
    [InlineData("http://user:pass@gw/n")]
    [InlineData("http://gw/n?apiKey=1")]
    [InlineData("ws://gw/n?token=1")]
    [InlineData("http://gw/n?other=1")]
    [InlineData("ftp://gw/n")]
    [InlineData("gw/n")]
    [InlineData("")]
    public void ACredentialOrAnUnknownOptionIsAnError(string text)
    {
        var e = Assert.Throws<GatewayException>(() => Target.Parse(text, NoEnv()));
        Assert.Equal(ErrorCode.Invalid, e.Code);
    }

    [Fact]
    public void TheOptionsOfTheUrlAndTheEnvironment()
    {
        string? Env(string name) => name switch
        {
            "DATA_GATEWAY_URL" => "http://gw:1/s?timeout=1500&stage=test",
            "DATA_GATEWAY_API_KEY" => "key",
            _ => null,
        };
        var target = Target.Parse(null, new GatewayOptions { Environment = Env });
        Assert.Equal(TimeSpan.FromMilliseconds(1500), target.Timeout);
        Assert.Equal("test", target.Stage);
        Assert.Equal("key", target.Headers["X-Api-Key"]);
        target = Target.Parse(null, new GatewayOptions { Environment = Env, ApiKey = "mine", ApiKeyHeader = "X-Key", Stage = "prod", Token = "tk" });
        Assert.Equal("mine", target.Headers["X-Key"]);
        Assert.Equal("Bearer tk", target.Headers["Authorization"]);
        Assert.Equal("prod", target.Stage);
    }

    [Fact]
    public void AUserAndItsPasswordAreBasic()
    {
        var target = Target.Parse("http://gw/n", new GatewayOptions { Environment = _ => null, User = "ana", Password = "sécret" });
        Assert.Equal("Basic YW5hOnPDqWNyZXQ=", target.Headers["Authorization"]);
        string? Env(string name) => name switch { "DATA_GATEWAY_USER" => "bob", "DATA_GATEWAY_PASSWORD" => "p", _ => null };
        Assert.Equal("Basic Ym9iOnA=", Target.Parse("http://gw/n", new GatewayOptions { Environment = Env }).Headers["Authorization"]);
        // a token goes before them
        Assert.Equal("Bearer t", Target.Parse("http://gw/n", new GatewayOptions { Environment = Env, Token = "t" }).Headers["Authorization"]);
        Assert.Throws<GatewayException>(() => Target.Parse("http://gw/n", new GatewayOptions { Environment = _ => null, User = "a:b", Password = "p" }));
    }
}

public class ErrorTests
{
    [Theory]
    [InlineData(400, null, ErrorCode.Invalid)]
    [InlineData(415, null, ErrorCode.Invalid)]
    [InlineData(422, null, ErrorCode.Invalid)]
    [InlineData(401, null, ErrorCode.Unauthorized)]
    [InlineData(403, null, ErrorCode.Forbidden)]
    [InlineData(404, null, ErrorCode.NotFound)]
    [InlineData(409, "23505", ErrorCode.Unique)]
    [InlineData(409, "ER_DUP_ENTRY", ErrorCode.Unique)]
    [InlineData(409, "23503", ErrorCode.ForeignKey)]
    [InlineData(409, "547", ErrorCode.ForeignKey)]
    [InlineData(409, null, ErrorCode.Conflict)]
    [InlineData(504, null, ErrorCode.Timeout)]
    [InlineData(413, null, ErrorCode.TooLarge)]
    [InlineData(429, null, ErrorCode.RateLimited)]
    [InlineData(503, null, ErrorCode.Unavailable)]
    [InlineData(501, null, ErrorCode.Unsupported)]
    [InlineData(412, null, ErrorCode.Conflict)]
    [InlineData(428, null, ErrorCode.Invalid)]
    [InlineData(500, null, ErrorCode.Internal)]
    public void TheCodeOfAStatus(int status, string? dbCode, ErrorCode code) => Assert.Equal(code, ErrorCodes.Of(status, dbCode));

    [Fact]
    public void ANumericDbCodeIsText()
    {
        var e = GatewayException.OfGateway(Transport.Http, 409, null, JsonValue.Create(1062), "dup", null);
        Assert.Equal(ErrorCode.Unique, e.Code);
        Assert.Equal("1062", e.DbCode);
        Assert.Equal("unique: dup", e.ToString());
        Assert.Equal("not_found", ErrorCode.NotFound.Text());
    }

    [Fact]
    public void AWhoamiKeepsWhatItDoesntName()
    {
        var w = JsonNode.Parse("""{"name":"reader","permissions":["read"],"scripts":true,"roles":["reader"]}""").Deserialize<Whoami>(GatewayClient.Json)!;
        Assert.Equal("reader", w.Name);
        Assert.Equal(["read"], w.Permissions);
        Assert.True(w.Scripts);
        Assert.True(w.Other!.ContainsKey("roles"));
    }

    [Fact]
    public void AnApprovalPending()
    {
        Assert.Equal("a1", GatewayClient.IsApprovalPending(JsonNode.Parse("""{"approval":"a1","status":"pending"}"""))?.Approval);
        Assert.Null(GatewayClient.IsApprovalPending(JsonNode.Parse("""{"approval":"a1","status":"done"}""")));
        Assert.Null(GatewayClient.IsApprovalPending(JsonNode.Parse("[1]")));
    }
}

public class TransportTests
{
    /// <summary>A port nobody listens on</summary>
    private static int ClosedPort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    /// <summary>A server of one connection that answers what it is given, or nothing</summary>
    private static int Serve(string? answer)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        _ = Task.Run(async () =>
        {
            using var socket = await listener.AcceptSocketAsync();
            await socket.ReceiveAsync(new byte[4096], SocketFlags.None);
            if (answer is null) await Task.Delay(5000);
            else await socket.SendAsync(Encoding.UTF8.GetBytes(answer), SocketFlags.None);
            listener.Stop();
        });
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    [Fact]
    public async Task AConnectionRefusedIsATransportError()
    {
        var port = ClosedPort();
        await using var gw = await GatewayClient.ConnectAsync($"http://127.0.0.1:{port}/northwind");
        var e = await Assert.ThrowsAsync<GatewayException>(() => gw.ExecuteAsync("Products"));
        Assert.Equal(ErrorCode.Transport, e.Code);
        Assert.Equal(Transport.Http, e.Transport);
        Assert.Equal("execute", e.Operation);
        foreach (var scheme in new[] { "ws", "mcp+http", "mcp+sse", "mcp+ws" })
        {
            var opening = await Assert.ThrowsAsync<GatewayException>(() => GatewayClient.ConnectAsync($"{scheme}://127.0.0.1:{port}/northwind"));
            Assert.Equal(ErrorCode.Transport, opening.Code);
        }
    }

    [Fact]
    public async Task AnAnswerThatNeverComesIsATimeout()
    {
        await using var gw = await GatewayClient.ConnectAsync($"http://127.0.0.1:{Serve(null)}/northwind?timeout=200");
        var e = await Assert.ThrowsAsync<GatewayException>(() => gw.General.HealthAsync());
        Assert.Equal(ErrorCode.Timeout, e.Code);
    }

    [Fact]
    public async Task AnErrorOfTheGatewayHasItsCode()
    {
        const string body = """{"error":"DbError","code":"23505","message":"duplicate key"}""";
        var answer = $"HTTP/1.1 409 Conflict\r\nContent-Type: application/json\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n{body}";
        await using var gw = await GatewayClient.ConnectAsync($"http://127.0.0.1:{Serve(answer)}/northwind");
        var e = await Assert.ThrowsAsync<GatewayException>(() => gw.ExecuteAsync("Categories.insert()", new { name = "x" }));
        Assert.True(e.Is(ErrorCode.Unique));
        Assert.Equal((409, "DbError", "23505"), (e.Status, e.Name, e.DbCode));
    }

    /// <summary>The rows of a stream whose answer is these lines of NDJSON, and how it ended</summary>
    private static async Task<(int Rows, GatewayException? Error)> Drain(string lines)
    {
        var answer = $"HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson; charset=utf-8\r\nConnection: close\r\n\r\n{lines}";
        await using var gw = await GatewayClient.ConnectAsync($"http://127.0.0.1:{Serve(answer)}/northwind");
        var rows = 0;
        try
        {
            await foreach (var batch in gw.StreamBatchesAsync("Products.map(p => p.id)", null, new QueryOptions { BatchSize = 2 }))
                rows += batch.Count;
        }
        catch (GatewayException e)
        {
            return (rows, e);
        }
        return (rows, null);
    }

    [Fact]
    public async Task AStreamGivesItsRowsItsErrorAndACut()
    {
        Assert.Equal((3, (GatewayException?)null), await Drain("{\"id\":1}\n{\"id\":2,\"n\":\"a\\nb\"}\n{\"id\":3}\n{\"@end\":{\"rows\":3}}\n"));
        var (rows, e) = await Drain("{\"id\":1}\n{\"@error\":{\"error\":\"TooManyRowsError\",\"message\":\"more\",\"status\":422}}\n");
        Assert.Equal((1, ErrorCode.Invalid, "TooManyRowsError", "stream"), (rows, e!.Code, e.Name, e.Operation));
        (rows, e) = await Drain("{\"id\":1}\n");
        Assert.Equal((1, ErrorCode.Transport), (rows, e!.Code));
    }

    [Fact]
    public async Task ATextIsAStringOfJson()
    {
        const string body = "declare namespace Northwind {}\n";
        var answer = $"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n{body}";
        await using var gw = await GatewayClient.ConnectAsync($"http://127.0.0.1:{Serve(answer)}/northwind");
        Assert.Equal(body, await gw.Schema.TypingsAsync());
    }

    [Fact]
    public void TheFilesAndTheSchemasNotOnMcp()
    {
        foreach (var (operation, where) in new[]
        {
            ("files", "use an http(s):// or ws(s):// connection"),
            ("fileUpload", "use an http(s):// or ws(s):// connection"),
            ("fileUrl", "use an http(s):// or ws(s):// connection"),
            ("schemas", "use an http(s):// or ws(s):// connection to the root of the gateway"),
        })
        {
            Assert.Null(Operations.Mcp(operation, []));
            Assert.NotNull(Operations.Rest(operation, []));
            Assert.NotNull(Operations.Rpc(operation, []));
            var e = GatewayException.Unsupported(Transport.McpHttp, operation);
            Assert.Equal(ErrorCode.Unsupported, e.Code);
            Assert.EndsWith(where, e.Message);
        }
    }

    [Fact]
    public void EveryOperationOfASchemaIsATool()
    {
        Assert.Equal("gateway_whoami", Operations.Mcp("whoami", [])!.Method);
        Assert.Equal("general.whoami", Operations.Rpc("whoami", [])!.Method);
        Assert.Equal("schema_typings", Operations.Mcp("typings", [])!.Method);
        Assert.Equal("queries_list", Operations.Mcp("queries", [])!.Method);
        Assert.Equal("transaction_commit", Operations.Mcp("transactionCommit", GatewayClient.Args(("id", "t1")))!.Method);
        Assert.Equal("t1", Operations.Mcp("execute", GatewayClient.Args(("query", "Orders"), ("transaction", "t1")))!.Params["transaction"]!.GetValue<string>());
    }

    [Fact]
    public void TheRoutesOfTheFiles()
    {
        var a = GatewayClient.Args(("entity", "Categories"), ("property", "name"), ("key", "a b/c"), ("type", "image/png"), ("size", 10));
        Assert.Equal(("GET", "/files/Categories/name/url?key=a%20b%2Fc"), (Operations.Rest("fileUrl", a)!.Method, Operations.Rest("fileUrl", a)!.Path));
        var upload = Operations.Rest("fileUpload", a)!;
        Assert.Equal(("POST", "/files/Categories/name/upload"), (upload.Method, upload.Path));
        Assert.Equal("""{"type":"image/png","size":10}""", upload.Body!.ToJsonString());
        var rpc = Operations.Rpc("fileUpload", a)!;
        Assert.Equal("files.upload", rpc.Method);
        Assert.Equal("""{"entity":"Categories","property":"name","type":"image/png","size":10}""", rpc.Params.ToJsonString());
        Assert.Equal("general.ping", Operations.Rpc("ping", [])!.Method);
        Assert.Equal("gateway.schemas", Operations.Rpc("schemas", [])!.Method);
    }

    [Fact]
    public async Task NotificationsOnlyOnAWebSocket()
    {
        await using var gw = await GatewayClient.ConnectAsync($"http://127.0.0.1:{ClosedPort()}/northwind");
        Assert.Equal(ErrorCode.Unsupported, Assert.Throws<GatewayException>(() => gw.On(Events.QueueCompleted, _ => { })).Code);
        var e = await Assert.ThrowsAsync<GatewayException>(() => gw.SubscribeAsync(new SubscribeTarget { Entity = "Orders" }, _ => { }));
        Assert.Equal(ErrorCode.Unsupported, e.Code);
    }
}
