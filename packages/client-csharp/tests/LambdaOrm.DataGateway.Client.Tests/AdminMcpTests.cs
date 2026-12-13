using System.Text.Json.Nodes;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

/// <summary>The admin client over the MCP of management: each method a tool, answering what REST answers.</summary>
public class AdminMcpTests
{
    /// <summary>A JSON-RPC answer with the result of a tool: its value as text, as the gateway gives it</summary>
    private static (int, string) Tool(string json)
    {
        var text = JsonNode.Parse(json)!.ToJsonString();
        var result = new JsonObject
        {
            ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = text }),
            ["isError"] = false,
        };
        return (200, new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 1, ["result"] = result }.ToJsonString());
    }

    private static (int, string) ToolError(string structured, string text) =>
        (200, new JsonObject
        {
            ["jsonrpc"] = "2.0",
            ["id"] = 1,
            ["result"] = new JsonObject
            {
                ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = text }),
                ["structuredContent"] = JsonNode.Parse(structured),
                ["isError"] = true,
            },
        }.ToJsonString());

    private static (int, string) RpcError(int code, string message) =>
        (200, new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 1, ["error"] = new JsonObject { ["code"] = code, ["message"] = message } }.ToJsonString());

    private static AdminClient Mcp(FakeHandler handler) =>
        new("http://gw:9292/base", new AdminOptions { Handler = handler, Transport = AdminTransport.Mcp, Session = "tok" });

    private static void Called(FakeHandler handler, int i, string tool)
    {
        var (method, path, body, headers) = handler.Seen[i];
        Assert.Equal(("POST", "/base/admin/mcp"), (method, path));
        Assert.Equal("tools/call", body?["method"]?.GetValue<string>());
        Assert.Equal(tool, body?["params"]?["name"]?.GetValue<string>());
        Assert.Equal("tok", headers[AdminClient.SessionHeader]);
    }

    private static JsonNode? Arguments(FakeHandler handler, int i) => handler.Seen[i].Body?["params"]?["arguments"];

    [Fact]
    public async Task EachMethodCallsItsToolAndAnswersWhatRestAnswers()
    {
        var handler = new FakeHandler(
            Tool("""{"credential":"lab","roles":["admin"]}"""),
            Tool("""[{"path":"lab","status":"ready"}]"""),
            Tool("""{"text":"domain: {}","version":"v1"}"""),
            Tool("""{"version":"v2"}"""),
            Tool("""{"path":"iot/v1","version":"v1","status":"ready"}"""),
            Tool("""{"previewId":"p1","command":"push"}"""),
            Tool("""{"id":"j1","schema":"","command":"push","status":"running"}"""),
            Tool("""{"id":"j1","schema":"","command":"push","status":"done","result":{"sentences":2}}"""),
            Tool("""[{"id":"j1","schema":"","command":"push","status":"done"}]"""),
            Tool("""{"language":"csharp","base":"src","files":[{"path":"Model.cs","bytes":10,"content":"class A {}"}]}"""),
            Tool("""{"sources":[]}"""),
            Tool("""{"names":["DB_URL"]}"""));
        using var admin = Mcp(handler);

        Assert.Equal("lab", (await admin.MeAsync())?["credential"]?.GetValue<string>());
        Assert.Equal("ready", (await admin.WorkspacesAsync())?[0]?["status"]?.GetValue<string>());
        Assert.Equal(new SchemaFile("domain: {}", "v1"), await admin.ReadSchemaAsync("lab"));
        Assert.Equal("v2", await admin.WriteSchemaAsync("lab", "domain: {}", "v1"));
        Assert.Equal(new Created("iot/v1", "v1", "ready"), await admin.CreateWorkspaceAsync(new NewWorkspace("iot/v1", CopyOf: "lab")));
        var job = await admin.CommandAsync("~", "push", new CommandRequest { Stage = "default" }, new RunRequest { AllowDestructive = true });
        Assert.Equal(2, job.Result?["sentences"]?.GetValue<int>());
        Assert.Single(await admin.JobsAsync("~"));
        var built = await admin.BuildAsync("lab", new BuildRequest { Language = "csharp" });
        Assert.Equal(("Model.cs", null), (built.Files[0].Path, built.Files[0].Content));
        Assert.NotNull(await admin.StructureAsync("lab", "main", "default"));
        Assert.NotNull(await admin.VariablesAsync("lab"));

        Called(handler, 0, "admin_me");
        Called(handler, 1, "admin_workspaces");
        Called(handler, 2, "admin_schema_get");
        Assert.Equal("lab", Arguments(handler, 2)?["schema"]?.GetValue<string>());
        Called(handler, 3, "admin_schema_put");
        Assert.Equal(("domain: {}", "v1"), (Arguments(handler, 3)?["text"]?.GetValue<string>(), Arguments(handler, 3)?["version"]?.GetValue<string>()));
        Called(handler, 4, "admin_workspace_create");
        Assert.Equal(("iot/v1", "lab"), (Arguments(handler, 4)?["path"]?.GetValue<string>(), Arguments(handler, 4)?["copyOf"]?.GetValue<string>()));
        Called(handler, 5, "admin_command_preview");
        Assert.Equal(("", "push", "default"),
            (Arguments(handler, 5)?["schema"]?.GetValue<string>(), Arguments(handler, 5)?["command"]?.GetValue<string>(), Arguments(handler, 5)?["stage"]?.GetValue<string>()));
        Called(handler, 6, "admin_command_run");
        Assert.Equal(("p1", true), (Arguments(handler, 6)?["previewId"]?.GetValue<string>(), Arguments(handler, 6)?["allowDestructive"]?.GetValue<bool>()));
        Called(handler, 7, "admin_job");
        Assert.Equal("j1", Arguments(handler, 7)?["id"]?.GetValue<string>());
        Called(handler, 8, "admin_jobs");
        Called(handler, 9, "admin_build");
        Assert.Equal("csharp", Arguments(handler, 9)?["language"]?.GetValue<string>());
        Assert.Null(Arguments(handler, 9)?["content"]);
        Called(handler, 10, "admin_structure");
        Assert.Equal(("main", "default"), (Arguments(handler, 10)?["source"]?.GetValue<string>(), Arguments(handler, 10)?["stage"]?.GetValue<string>()));
        Called(handler, 11, "admin_variables");
    }

    [Fact]
    public async Task BuildKeepsTheTextOfTheFilesWhenAsked()
    {
        var handler = new FakeHandler(Tool("""{"language":"node","base":"src","files":[{"path":"model.ts","bytes":3,"content":"x"}]}"""));
        using var admin = Mcp(handler);
        var built = await admin.BuildAsync("lab", new BuildRequest { Content = true });
        Assert.Equal("x", built.Files[0].Content);
    }

    [Fact]
    public async Task AnErrorResultIsTheCodeOfItsStatus()
    {
        var handler = new FakeHandler(
            ToolError("""{"error":"NotFoundError","status":404,"message":"no schema nope"}""", "NotFoundError: no schema nope"),
            ToolError("""{"error":"ForbiddenError","status":403,"message":"admin_build writes in the workspace only with mcp.adminWrites"}""", "ForbiddenError: …"),
            (401, """{"error":"UnauthorizedError","message":"no credential"}"""));
        using var admin = Mcp(handler);
        var e = await Assert.ThrowsAsync<GatewayException>(() => admin.ReadSchemaAsync("nope"));
        Assert.Equal((ErrorCode.NotFound, "NotFoundError", "no schema nope", 404, "readSchema", Transport.McpHttp), (e.Code, e.Name, e.Message, e.Status, e.Operation, e.Transport));
        e = await Assert.ThrowsAsync<GatewayException>(() => admin.BuildAsync("lab", new BuildRequest { Write = true }));
        Assert.Equal(ErrorCode.Forbidden, e.Code);
        Assert.Contains("mcp.adminWrites", e.Message);
        e = await Assert.ThrowsAsync<GatewayException>(() => admin.MeAsync());
        Assert.Equal((ErrorCode.Unauthorized, 401), (e.Code, e.Status));
    }

    [Fact]
    public async Task AToolThatWritesWithoutAdminWritesIsForbidden()
    {
        var handler = new FakeHandler(
            RpcError(-32602, "unknown tool \"admin_schema_put\" (the tools that write need mcp.adminWrites)"),
            RpcError(-32602, "unknown tool \"admin_nope\""));
        using var admin = Mcp(handler);
        var e = await Assert.ThrowsAsync<GatewayException>(() => admin.WriteSchemaAsync("lab", "domain: {}", "v1"));
        Assert.Equal((ErrorCode.Forbidden, 403), (e.Code, e.Status));
        Assert.Contains("mcp.adminWrites", e.Message);
        e = await Assert.ThrowsAsync<GatewayException>(() => admin.CallToolAsync("admin_nope"));
        Assert.Equal(ErrorCode.NotFound, e.Code);
    }

    [Fact]
    public async Task AMethodWithoutToolIsUnsupportedAndTheSessionsStayOnRest()
    {
        var handler = new FakeHandler(
            (201, """{"id":"s1","token":"t2","credential":"lab","permissions":["*"],"idleTimeoutMs":0}"""),
            (200, """{"id":"s1"}"""),
            (204, ""));
        using var admin = Mcp(handler);
        var e = await Assert.ThrowsAsync<GatewayException>(() => admin.RequestAsync(HttpMethod.Get, "/admin/workbench"));
        Assert.Equal(ErrorCode.Unsupported, e.Code);
        Assert.Equal("request is not available on mcp: the MCP of management has no tool for it", e.Message);
        await admin.LoginAsync(AdminClient.ApiKey("k"));
        await admin.CurrentAsync();
        await admin.LogoutAsync();
        Assert.Equal(("POST", "/base/sessions"), (handler.Seen[0].Method, handler.Seen[0].Path));
        Assert.Equal(("GET", "/base/sessions/current"), (handler.Seen[1].Method, handler.Seen[1].Path));
        Assert.Equal("t2", handler.Seen[1].Headers[AdminClient.SessionHeader]);
        Assert.Equal(("DELETE", "/base/sessions/current"), (handler.Seen[2].Method, handler.Seen[2].Path));
    }

    [Fact]
    public async Task ToolsAndCallToolOnEitherTransport()
    {
        var handler = new FakeHandler(
            (200, """{"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"admin_me","title":"Who am I","description":"Who","inputSchema":{"type":"object","properties":{}},"annotations":{"readOnlyHint":true}}]}}"""),
            Tool("""{"errors":[],"warnings":[]}"""));
        using var admin = new AdminClient("http://gw:9292", new AdminOptions { Handler = handler, Session = "tok" });
        var tools = await admin.ToolsAsync();
        Assert.Equal(("admin_me", "Who am I", "object"), (tools[0].Name, tools[0].Title, tools[0].InputSchema?["type"]?.GetValue<string>()));
        var valid = await admin.CallToolAsync("admin_validate", new { text = "domain: {}" });
        Assert.Empty(valid!["errors"]!.AsArray());

        Assert.Equal(("POST", "/admin/mcp"), (handler.Seen[0].Method, handler.Seen[0].Path));
        Assert.Equal("tools/list", handler.Seen[0].Body?["method"]?.GetValue<string>());
        Assert.Equal("admin_validate", handler.Seen[1].Body?["params"]?["name"]?.GetValue<string>());
        Assert.Equal("domain: {}", handler.Seen[1].Body?["params"]?["arguments"]?["text"]?.GetValue<string>());
        Assert.Null(handler.Seen[1].Body?["params"]?["arguments"]?["schema"]);
    }
}
