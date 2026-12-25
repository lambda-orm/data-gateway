using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

/// <summary>A gateway that answers each request with the next answer, and keeps what it was asked.</summary>
internal sealed class FakeHandler(params (int Status, string Body)[] answers) : HttpMessageHandler
{
    private readonly Queue<(int, string)> answers = new(answers);
    public List<(string Method, string Path, JsonNode? Body, Dictionary<string, string> Headers)> Seen { get; } = [];

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        var body = request.Content is null ? null : JsonNode.Parse(await request.Content.ReadAsStringAsync(cancel));
        var headers = request.Headers.ToDictionary(h => h.Key, h => string.Join(",", h.Value));
        Seen.Add((request.Method.Method, request.RequestUri!.PathAndQuery, body, headers));
        var (status, text) = answers.Dequeue();
        return new HttpResponseMessage((HttpStatusCode)status) { Content = new StringContent(text, Encoding.UTF8, "application/json") };
    }
}

public class Country
{
    [JsonPropertyName("iso3")]
    public string Iso3 { get; set; } = "";
    [JsonPropertyName("name")]
    public string Name { get; set; } = "";
    [JsonPropertyName("population")]
    public long? Population { get; set; }
}

public class RepositoryTests
{
    [Fact]
    public async Task TheQueriesOfARepositoryAreTextsOfLambdaOrm()
    {
        var handler = new FakeHandler(
            (200, """[{"iso3":"ARG","name":"Argentina"}]"""),
            (200, """[{"iso3":"ARG","name":"Argentina"},{"iso3":"BRA","name":"Brasil"}]"""),
            (200, "2"),
            (200, "[1,1]"),
            (200, "1"),
            (200, "2"),
            (200, "[]"));
        await using var gw = await GatewayClient.ConnectAsync("http://gw/lab", new GatewayOptions { HttpClient = new HttpClient(handler), Environment = _ => null });
        var countries = new Repository<Country>(gw, "Countries", new RepositoryOptions { View = "lab.reader" });

        var argentina = await countries.Query().Filter("p => p.iso3 == iso3").Include("p => p.states").FirstAsync(new { iso3 = "ARG" });
        Assert.Equal("Argentina", argentina?.Name);
        var list = await countries.Query().Filter("p => p.region == 'Americas'").Sort("p => p.name").Page(1, 10).ListAsync();
        Assert.Equal(2, list.Count);
        Assert.Equal(2, await countries.Query().Filter("p => p.iso3 == iso3").DeleteAllAsync(new { iso3 = "ARG" }));
        await countries.BulkInsertAsync([new Country { Iso3 = "ARG", Population = 45 }], "p => p.states");
        Assert.Equal(1, await countries.UpdateAsync(new Country { Iso3 = "ARG", Name = "Argentina!" }));
        Assert.Equal(2, await countries.BulkDeleteAsync([new Country { Iso3 = "ARG" }, new Country { Iso3 = "BRA" }], "p => p.states"));
        Assert.Null(await countries.Query().Filter("p => p.iso3 == 'XXX'").FirstAsync());

        string[] queries =
        [
            "Countries.first().filter(p => p.iso3 == iso3).include(p => p.states)",
            "Countries.filter(p => p.region == 'Americas').sort(p => p.name).page(1, 10)",
            "Countries.deleteAll().filter(p => p.iso3 == iso3)",
            "Countries.bulkInsert().include(p => p.states)",
            "Countries.update()",
            "Countries.bulkDelete().include(p => p.states)",
        ];
        for (var i = 0; i < queries.Length; i++)
        {
            Assert.Equal(queries[i], handler.Seen[i].Body?["query"]?.GetValue<string>());
            Assert.Equal("lab.reader", handler.Seen[i].Body?["options"]?["view"]?.GetValue<string>());
        }
        var inserted = handler.Seen[3].Body?["data"]?[0];
        Assert.Equal(45, inserted?["population"]?.GetValue<long>());
        Assert.Equal("Countries.map(p => { name: p.name })", countries.Query().Map("p => { name: p.name }").Text);
    }
}

public class AdminTests
{
    [Fact]
    public async Task ASessionThenACommandFromItsPreviewToItsResult()
    {
        var handler = new FakeHandler(
            (201, """{"id":"s1","token":"tok","credential":"lab","permissions":["*"],"idleTimeoutMs":0}"""),
            (200, """{"previewId":"p1","command":"pull","stage":"default"}"""),
            (202, """{"id":"j1","schema":"lab","command":"pull","status":"running"}"""),
            (200, """{"id":"j1","schema":"lab","command":"pull","status":"done","result":{"added":3}}"""),
            (200, """{"id":"j2","schema":"lab","command":"fetch","status":"failed","error":{"name":"SchemaError","message":"no source","status":400}}"""),
            (204, ""));
        using var admin = new AdminClient("http://gw:9292", new AdminOptions { Handler = handler });
        var login = await admin.LoginAsync(AdminClient.ApiKey("k"));
        Assert.Equal("tok", login.Token);
        var job = await admin.CommandAsync("lab", "pull", null, null);
        Assert.Equal(3, job.Result?["added"]?.GetValue<int>());
        var e = await Assert.ThrowsAsync<GatewayException>(() => admin.CommandAsync("lab", "fetch"));
        Assert.Equal((ErrorCode.Invalid, "SchemaError", "no source"), (e.Code, e.Name, e.Message));
        await admin.LogoutAsync();

        Assert.Equal(("POST", "/sessions"), (handler.Seen[0].Method, handler.Seen[0].Path));
        Assert.Equal("k", handler.Seen[0].Headers["X-Api-Key"]);
        Assert.Equal("/admin/workspaces/lab/commands/pull/preview", handler.Seen[1].Path);
        Assert.Equal("p1", handler.Seen[2].Body?["previewId"]?.GetValue<string>());
        Assert.Equal("tok", handler.Seen[2].Headers[AdminClient.SessionHeader]);
        Assert.Equal("/admin/workspaces/lab/jobs/j1", handler.Seen[3].Path);
        Assert.Equal("/admin/workspaces/lab/commands/fetch", handler.Seen[4].Path);
        Assert.Equal(("DELETE", "/sessions/current"), (handler.Seen[5].Method, handler.Seen[5].Path));
        Assert.Null(admin.Session);
    }
}
