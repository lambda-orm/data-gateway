// The conformance suite (packages/conformance) with the C# client: every case on the five transports, through the
// public API of the client, and the subscriptions on ws. `scripts/dotnet.sh run --project conformance` with the
// environment of the suite up (packages/conformance/README.md).
//
//   scripts/dotnet.sh run --project conformance -- [--transport http,ws,mcp+http,mcp+sse,mcp+ws] [--case <text in the name>]

using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using LambdaOrm.DataGateway;

const string Schema = "northwind";
string[] all = ["http", "ws", "mcp+http", "mcp+sse", "mcp+ws"];

var host = Environment.GetEnvironmentVariable("CONFORMANCE_HOST") is { Length: > 0 } h ? h : "127.0.0.1";
var urls = new Dictionary<string, string>
{
    ["http"] = $"http://{host}:19080/{Schema}",
    ["ws"] = $"ws://{host}:19083/{Schema}",
    ["mcp+http"] = $"mcp+http://{host}:19081/{Schema}",
    ["mcp+sse"] = $"mcp+sse://{host}:19081/{Schema}",
    ["mcp+ws"] = $"mcp+ws://{host}:19082/{Schema}",
};

var chosen = all;
var filter = "";
for (var i = 0; i < args.Length; i++)
{
    switch (args[i].TrimStart('-'))
    {
        case "transport": chosen = args[++i].Split(','); break;
        case "case": filter = args[++i]; break;
        default: Console.Error.WriteLine($"unknown argument {args[i]}: --transport http,ws,… --case <text>"); return 2;
    }
}

var cases = Suite.LoadCases().Where(c => filter.Length == 0 || c["name"]!.GetValue<string>().Contains(filter)).ToList();
int passed = 0, failures = 0;
foreach (var transport in chosen)
{
    Console.WriteLine($"\n{transport}  {urls[transport]}");
    var open = new Dictionary<string, GatewayClient>();
    async Task<GatewayClient> Client(string credential, bool root)
    {
        // the root of the gateway: its URL without the schema
        var (key, url) = root ? ($"{credential} /", urls[transport][..urls[transport].LastIndexOf('/')]) : (credential, urls[transport]);
        if (open.TryGetValue(key, out var c)) return c;
        c = await GatewayClient.ConnectAsync(url, Suite.CredentialOf(credential));
        open[key] = c;
        return c;
    }
    foreach (var c in cases)
    {
        if (c["transports"] is JsonArray only && !only.Any(t => t!.GetValue<string>() == transport)) continue;
        var problem = await Suite.RunCase(c, transport, Client);
        if (problem is null)
        {
            passed++;
            Console.WriteLine($"  ✓ {c["name"]}");
        }
        else
        {
            failures++;
            Console.WriteLine($"  ✗ {c["name"]}\n      {problem}");
        }
    }
    foreach (var c in open.Values) await c.DisposeAsync();
}
if (chosen.Contains("ws") && filter.Length == 0)
{
    var problem = await Suite.Subscriptions(urls["ws"]);
    if (problem is null)
    {
        passed++;
        Console.WriteLine("  ✓ subscriptions: an entity and a query");
    }
    else
    {
        failures++;
        Console.WriteLine($"  ✗ subscriptions: an entity and a query\n      {problem}");
    }
}
Console.WriteLine($"\n{passed} passed, {failures} failed ({cases.Count} cases × {chosen.Length} transports, and the subscriptions)");
return failures > 0 ? 1 : 0;

internal static class Suite
{
    // the JWT of the suite (runner/index.mjs): HS256 with this secret; public, only for tests
    private const string JwtSecret = "conformance-jwt-secret-of-32-bytes!!";
    private const string JwtIssuer = "https://conformance.lambdaorm";
    private const string JwtAudience = "data-gateway";

    private static string B64(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static string Jwt(string sub, string[] roles, long expiresIn, JsonObject? claims = null)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var payload = new JsonObject
        {
            ["iss"] = JwtIssuer,
            ["aud"] = JwtAudience,
            ["sub"] = sub,
            ["roles"] = new JsonArray([.. roles.Select(r => (JsonNode)r)]),
            ["tenant"] = "conformance",
            ["iat"] = now,
            ["exp"] = now + expiresIn,
        };
        foreach (var (k, v) in claims ?? []) payload[k] = v?.DeepClone();
        var unsigned = $"{B64(Encoding.UTF8.GetBytes("""{"alg":"HS256","typ":"JWT"}"""))}.{B64(Encoding.UTF8.GetBytes(payload.ToJsonString()))}";
        using var mac = new HMACSHA256(Encoding.UTF8.GetBytes(JwtSecret));
        return $"{unsigned}.{B64(mac.ComputeHash(Encoding.UTF8.GetBytes(unsigned)))}";
    }

    /// <summary>How a credential of a case is sent: an API key, or a token</summary>
    public static GatewayOptions CredentialOf(string name) => name switch
    {
        "jwtReader" => new() { Token = Jwt("jwt-reader", ["northwind.shop.reader"], 600, new JsonObject()) },
        "jwtBackend" => new() { Token = Jwt("jwt-backend", ["northwind.shop.backend"], 600, new JsonObject()) },
        "jwtExpired" => new() { Token = Jwt("jwt-reader", ["northwind.shop.reader"], -120, new JsonObject()) },
        "jwtSales" => new() { Token = Jwt("jwt-sales", ["northwind.sales.reader"], 600, new JsonObject { ["country"] = "Germany" }) },
        "jwtSeller" => new() { Token = Jwt("jwt-seller", ["northwind.shop.seller"], 600, new JsonObject { ["country"] = "Germany" }) },
        "jwtCustomer" => new() { Token = Jwt("jwt-customer", ["northwind.shop.customer"], 600, new JsonObject { ["country"] = "Germany" }) },
        "backend" => new() { ApiKey = "conformance-backend-key" },
        "basicReader" => new() { User = "basic-reader", Password = "conformance-basic-password" },
        "basicWrong" => new() { User = "basic-reader", Password = "not-its-password" },
        _ => new() { ApiKey = "conformance-reader-key" },
    };

    private static string CasesDir([System.Runtime.CompilerServices.CallerFilePath] string file = "") =>
        Path.Combine(Path.GetDirectoryName(file)!, "..", "..", "conformance", "cases");

    /// <summary>the features of the gateway CONFORMANCE_SKIP leaves out: the cases that require one of them</summary>
    private static readonly string[] Skipped =
        (Environment.GetEnvironmentVariable("CONFORMANCE_SKIP") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    public static List<JsonObject> LoadCases() =>
        [.. Directory.GetFiles(CasesDir(), "*.json").Order(StringComparer.Ordinal)
            .SelectMany(f => JsonNode.Parse(File.ReadAllText(f))!.AsArray().Select(c => c!.AsObject()))
            .Where(c => !(c["requires"]?.AsArray() ?? []).Any(r => Skipped.Contains(r?.GetValue<string>())))];

    /// <summary>"$0", "$1"… is the result of that step ("$0.id" a field of it); "$transport" the name of the transport</summary>
    private static JsonNode? Resolve(JsonNode? value, List<JsonNode?> results, string transport) => value switch
    {
        JsonValue v when v.TryGetValue(out string? s) => s == "$transport" ? transport
            : System.Text.RegularExpressions.Regex.Match(s, @"^\$(\d+)((?:\.\w+)*)$") is { Success: true } m
                ? (int.Parse(m.Groups[1].Value) < results.Count
                    ? m.Groups[2].Value.Split('.', StringSplitOptions.RemoveEmptyEntries)
                        .Aggregate(results[int.Parse(m.Groups[1].Value)], (node, key) => node?[key])?.DeepClone()
                    : null)
            : s.Replace("$transport", transport),
        JsonArray a => new JsonArray([.. a.Select(e => Resolve(e, results, transport))]),
        JsonObject o => new JsonObject(o.Select(p => KeyValuePair.Create(p.Key, Resolve(p.Value, results, transport)))),
        _ => value?.DeepClone(),
    };

    private static string S(JsonObject a, string key) => a[key]?.GetValue<string>() ?? "";

    private static T? Options<T>(JsonObject a) where T : class => a["options"]?.Deserialize<T>(GatewayClient.Json);

    /// <summary>A value as JSON sees it, to compare it with what the case expects</summary>
    private static JsonNode? Plain(object? value) => value is null ? null : JsonSerializer.SerializeToNode(value, value.GetType(), GatewayClient.Json);

    /// <summary>stream: its batches in one list; take: stop once it has that many (leaving the loop stops the read)</summary>
    private static async Task<JsonArray> Collect(GatewayClient c, JsonObject a)
    {
        var take = a["take"]?.GetValue<int>();
        var rows = new JsonArray();
        await foreach (var batch in c.StreamBatchesAsync(S(a, "query"), a["data"], Options<QueryOptions>(a)))
        {
            foreach (var row in batch) rows.Add(row?.DeepClone());
            if (take is { } t && rows.Count >= t)
            {
                while (rows.Count > t) rows.RemoveAt(rows.Count - 1);
                break;
            }
        }
        return rows;
    }

    /// <summary>the transactions the cases began, by their id</summary>
    private static readonly Dictionary<string, Transaction> Transactions = [];

    private static async Task<object?> Begin(GatewayClient c)
    {
        var tx = await c.BeginAsync();
        Transactions[tx.Id] = tx;
        return new JsonObject { ["id"] = tx.Id };
    }

    /// <summary>Each operation of the cases as the public API of the client does it</summary>
    private static async Task<object?> Run(GatewayClient c, string operation, JsonObject a) => operation switch
    {
        "execute" when S(a, "transaction").Length > 0 => await Transactions[S(a, "transaction")].ExecuteAsync(S(a, "query"), a["data"], Options<QueryOptions>(a)),
        "executeScript" when S(a, "transaction").Length > 0 => await Transactions[S(a, "transaction")].ExecuteScriptAsync(S(a, "script"), a["data"], Options<ScriptOptions>(a)),
        "transactionBegin" => await Begin(c),
        "transactionCommit" => await Transactions[S(a, "id")].CommitAsync().ContinueWith(t => { t.GetAwaiter().GetResult(); return (object?)null; }),
        "transactionRollback" => await Transactions[S(a, "id")].RollbackAsync().ContinueWith(t => { t.GetAwaiter().GetResult(); return (object?)null; }),
        "execute" => await c.ExecuteAsync(S(a, "query"), a["data"], Options<QueryOptions>(a)),
        "stream" => await Collect(c, a),
        "executeScript" => await c.ExecuteScriptAsync(S(a, "script"), a["data"], Options<ScriptOptions>(a)),
        "plan" => await c.PlanAsync(S(a, "query"), Options<QueryOptions>(a)),
        "metadata" => await c.MetadataAsync(S(a, "query")),
        "model" => await c.ModelAsync(S(a, "query")),
        "parameters" => await c.ParametersAsync(S(a, "query")),
        "constraints" => await c.ConstraintsAsync(S(a, "query")),
        "queries" => await c.QueriesAsync(),
        "query" => await c.QueryAsync(S(a, "name"), a["data"], Options<QueryOptions>(a)),
        "schemaVersion" => await c.Schema.VersionAsync(),
        "domain" => await c.Schema.DomainAsync(),
        "entities" => await c.Schema.EntitiesAsync(),
        "entity" => await c.Schema.EntityAsync(S(a, "entity")),
        "search" => await c.Schema.SearchAsync(S(a, "text")),
        "describe" => await c.Schema.DescribeAsync((a["entities"] as JsonArray ?? []).Select(e => e!.GetValue<string>())),
        "enums" => await c.Schema.EnumsAsync(),
        "enum" => await c.Schema.EnumAsync(S(a, "enum")),
        "sources" => await c.Schema.SourcesAsync(),
        "source" => await c.Schema.SourceAsync(S(a, "source")),
        "mappings" => await c.Schema.MappingsAsync(),
        "mapping" => await c.Schema.MappingAsync(S(a, "mapping")),
        "stages" => await c.Schema.StagesAsync(),
        "stage" => await c.Schema.StageAsync(S(a, "stage")),
        "views" => await c.Schema.ViewsAsync(),
        "stageExists" => new JsonObject { ["exists"] = await c.Stage.ExistsAsync(S(a, "stage")) },
        "stageExport" => await c.Stage.ExportAsync(S(a, "stage")),
        "version" => await c.General.VersionAsync(),
        "health" => await c.General.HealthAsync(),
        "ping" => await c.General.PingAsync(),
        "schemas" => await c.General.SchemasAsync(),
        "typings" => await c.Schema.TypingsAsync(),
        "whoami" => await c.WhoamiAsync(),
        "files" => await c.Files.ListAsync(),
        "fileUpload" => await c.Files.UploadAsync(S(a, "entity"), S(a, "property"),
            new FileUploadRequest { Name = S(a, "name"), Type = S(a, "type"), Size = a["size"]?.GetValue<long>() ?? 0 }),
        "fileUrl" => await c.Files.UrlAsync(S(a, "entity"), S(a, "property"), S(a, "key")),
        _ => throw new NotSupportedException($"the runner has no operation {operation}"),
    };

    /// <summary>Equal as JSON: the order of the keys doesn't matter, and 97 is 97.0</summary>
    private static bool Equal(JsonNode? a, JsonNode? b) => (a, b) switch
    {
        (null, null) => true,
        (JsonArray x, JsonArray y) => x.Count == y.Count && x.Zip(y).All(p => Equal(p.First, p.Second)),
        (JsonObject x, JsonObject y) => x.Count == y.Count && x.All(p => y.TryGetPropertyValue(p.Key, out var w) && Equal(p.Value, w)),
        (JsonValue x, JsonValue y) when x.GetValueKind() == JsonValueKind.Number && y.GetValueKind() == JsonValueKind.Number =>
            x.GetValue<double>() == y.GetValue<double>(),
        (JsonValue x, JsonValue y) => x.ToJsonString() == y.ToJsonString(),
        _ => false,
    };

    /// <summary>Every key of expected is in actual with a matching value; lists have the same length and match one by one</summary>
    private static bool Matches(JsonNode? actual, JsonNode? expected) => expected switch
    {
        JsonArray e => actual is JsonArray a && a.Count == e.Count && a.Zip(e).All(p => Matches(p.First, p.Second)),
        JsonObject e => actual is JsonObject a && e.All(p => Matches(a[p.Key], p.Value)),
        _ => Equal(actual, expected),
    };

    private static string TypeOf(JsonNode? v) => v?.GetValueKind() switch
    {
        JsonValueKind.String => "string",
        JsonValueKind.Number => "number",
        JsonValueKind.True or JsonValueKind.False => "boolean",
        _ => "object",
    };

    private static string Show(JsonNode? v)
    {
        var text = v?.ToJsonString() ?? "null";
        return text.Length > 300 ? text[..300] + "…" : text;
    }

    /// <summary>null when the outcome is what was expected; else what went wrong</summary>
    private static string? Check(JsonObject expect, JsonNode? result, GatewayException? e)
    {
        if (expect["error"] is JsonObject expected)
        {
            if (e is null) return $"expected the error {Show(expected)}, got the result {Show(result)}";
            var code = S(expected, "code");
            if (e.Code.Text() != code) return $"expected the error code {code}, got {e.Code.Text()} ({e.Name} {e.Status}: {e.Message})";
            var name = S(expected, "name");
            if (name.Length > 0 && e.Name != name) return $"expected the error {name}, got {e.Name}";
            foreach (var (key, got) in new[] { ("category", e.Category), ("entity", e.Entity), ("action", e.Action) })
            {
                var wanted = S(expected, key);
                if (wanted.Length > 0 && got != wanted) return $"expected the error {key} {wanted}, got {got}";
            }
            return null;
        }
        if (e is not null) return $"unexpected error {e.Code.Text()} ({e.Name} {e.Status}): {e.Message}";
        if (expect.TryGetPropertyValue("result", out var want) && !Equal(result, want)) return $"expected {Show(want)}, got {Show(result)}";
        if (expect.TryGetPropertyValue("match", out var match) && !Matches(result, match)) return $"expected to match {Show(match)}, got {Show(result)}";
        if (expect["length"] is JsonValue length && (result is not JsonArray list || list.Count != length.GetValue<int>()))
            return $"expected a list of {length}, got {Show(result)}";
        if (expect["keys"] is JsonArray keys && !keys.All(k => result is JsonObject o && o.ContainsKey(k!.GetValue<string>())))
            return $"expected the keys {Show(keys)}, got {Show(result)}";
        if (expect["type"] is JsonValue type && TypeOf(result) != type.GetValue<string>()) return $"expected a {type}, got {Show(result)}";
        return null;
    }

    public static async Task<string?> RunCase(JsonObject c, string transport, Func<string, bool, Task<GatewayClient>> client)
    {
        var credential = c["credential"]?.GetValue<string>() ?? "reader";
        var root = c["root"]?.GetValue<bool>() ?? false;
        var steps = c["steps"] is JsonArray s ? s.Select(x => x!.AsObject()).ToList() : [c];
        var results = new List<JsonNode?>();
        for (var i = 0; i < steps.Count; i++)
        {
            var step = steps[i];
            var operation = S(step, "operation");
            GatewayClient conn;
            try { conn = await client(credential, root); }
            catch (GatewayException e) { return $"failed to connect: {e}"; }
            var a = Resolve(step["args"], results, transport) as JsonObject ?? [];
            JsonNode? result = null;
            GatewayException? error = null;
            try { result = Plain(await Run(conn, operation, a)); }
            catch (GatewayException e) { error = e; }
            catch (NotSupportedException e) { return $"step {i}: {e.Message}"; }
            results.Add(result);
            var expect = transport.StartsWith("mcp+") && step["mcp"] is JsonObject mcp ? mcp : step["expect"] as JsonObject ?? [];
            if (Check(Resolve(expect, results, transport) as JsonObject ?? [], result, error) is { } problem)
                return $"step {i} ({operation}): {problem}";
        }
        return null;
    }

    /// <summary>A write reaches the subscription of its entity and the one of a query that reads it</summary>
    public static async Task<string?> Subscriptions(string url)
    {
        await using var c = await GatewayClient.ConnectAsync(url, CredentialOf("backend"));
        var name = $"conformance csharp client subscription {Stopwatch.GetTimestamp()}";
        var events = new List<GatewayEvent>();
        void Listener(GatewayEvent e)
        {
            lock (events) events.Add(e);
        }
        var entity = await c.SubscribeAsync(new SubscribeTarget { Entity = "Categories" }, Listener);
        var query = await c.SubscribeAsync(
            new SubscribeTarget { Query = "Categories.filter(p => p.name == name).map(p => p.name)", Data = new { name } }, Listener);
        if (query.Result is not JsonArray { Count: 0 }) return $"the first result of the query: {Show(query.Result)}";
        await c.ExecuteAsync("Categories.insert()", new { name });
        var want = new JsonArray(new JsonObject { ["name"] = name });
        bool Arrived()
        {
            lock (events)
                return events.Any(e => e.Type == Events.DataChanged && e.Subscription == entity.Id)
                    && events.Any(e => e.Type == Events.QueryChanged && e.Subscription == query.Id && Equal(e.Params["result"], want));
        }
        for (var end = DateTime.UtcNow.AddSeconds(3); !Arrived() && DateTime.UtcNow < end;) await Task.Delay(50);
        await c.ExecuteAsync("Categories.delete().filter(p => p.name == name)", new { name });
        await entity.UnsubscribeAsync();
        await query.UnsubscribeAsync();
        if (!Arrived())
            lock (events)
                return $"events: {string.Join(", ", events.Select(e => $"{e.Type} {e.Subscription}"))}";
        return null;
    }
}
