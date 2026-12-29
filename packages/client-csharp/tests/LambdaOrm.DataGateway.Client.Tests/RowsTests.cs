using System.Buffers.Binary;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

/// <summary>The rows in the binary format of the gateway (docs/ROWS_FORMAT.md): the same as the ones of the JSON</summary>
public class RowsTests
{
    private const string Kind = "application/vnd.lambdaorm.rows";

    private const string Orders = """
        [
          {"id":1,"total":1.5,"at":"2022-07-30T10:15:54.123Z","day":"1969-12-31","customer":{"id":7,"name":"ña \"x\""},"tags":["a","b"],"paid":true,"state":"Open"},
          {"id":300,"total":-2,"at":null,"day":null,"customer":{"id":7,"name":"ña \"x\""},"tags":[],"paid":false,"parent":{"id":1,"customer":{"id":7,"name":"ña \"x\""}}},
          {"id":5,"tags":null,"total":0.1},
          {"id":6,"total":123456789012.34567}
        ]
        """;

    /// <summary>Writes a JSON in the format, as the gateway does</summary>
    private sealed class Writer
    {
        public readonly List<byte> Out = [.. "LR\u0001"u8];
        private readonly List<string> shapes = [];
        private readonly List<string> shared = [];

        private void Varint(ulong n)
        {
            for (; n >= 0x80; n >>= 7) Out.Add((byte)(n | 0x80));
            Out.Add((byte)n);
        }

        private void Zigzag(long n) => Varint((ulong)(n << 1) ^ (ulong)(n >> 63));

        public void Batch()
        {
            Out.Add(0x11);
            shapes.Clear();
            shared.Clear();
        }

        public void Value(JsonNode? value)
        {
            switch (value)
            {
                case null: Out.Add(0); break;
                case JsonArray list:
                    Out.Add(9);
                    Varint((ulong)list.Count);
                    foreach (var item in list) Value(item);
                    break;
                case JsonObject row:
                    // two equal objects are the same one
                    var number = shared.IndexOf(row.ToJsonString());
                    if (number >= 0)
                    {
                        Out.Add(15);
                        Varint((ulong)number);
                        return;
                    }
                    Out.Add(14);
                    Varint((ulong)shared.Count);
                    shared.Add(row.ToJsonString());
                    var names = string.Join('|', row.Select(p => p.Key));
                    var shape = shapes.IndexOf(names);
                    if (shape < 0)
                    {
                        shape = shapes.Count;
                        shapes.Add(names);
                        Out.Add(12);
                        Varint((ulong)shape);
                        Varint((ulong)row.Count);
                        foreach (var (name, _) in row) Bytes(Encoding.UTF8.GetBytes(name));
                    }
                    Out.Add(13);
                    Varint((ulong)shape);
                    foreach (var (_, item) in row) Value(item);
                    break;
                default: Leaf(value.AsValue()); break;
            }
        }

        private void Bytes(byte[] bytes)
        {
            Varint((ulong)bytes.Length);
            Out.AddRange(bytes);
        }

        private void Leaf(JsonValue value)
        {
            if (value.TryGetValue(out bool yes)) Out.Add(yes ? (byte)2 : (byte)1);
            else if (value.TryGetValue(out long n))
            {
                if (n is >= 0 and < 128) Out.Add((byte)(0x80 | n));
                else
                {
                    Out.Add(3);
                    Zigzag(n);
                }
            }
            else if (value.TryGetValue(out double d))
            {
                var bytes = new byte[8];
                BinaryPrimitives.WriteDoubleLittleEndian(bytes, d);
                Out.Add(4);
                Out.AddRange(bytes);
            }
            else if (value.GetValue<string>() is var text && DateTime.TryParseExact(text, "yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture,
                DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var at))
            {
                Out.Add(7);
                Zigzag((long)(at - DateTime.UnixEpoch).TotalMilliseconds);
            }
            else if (DateOnly.TryParseExact(text, "yyyy-MM-dd", out var day))
            {
                Out.Add(8);
                Zigzag(day.DayNumber - DateOnly.FromDateTime(DateTime.UnixEpoch).DayNumber);
            }
            else if (text.Length < 64 && text.All(char.IsAscii))
            {
                Out.Add((byte)(0x40 | text.Length));
                Out.AddRange(Encoding.UTF8.GetBytes(text));
            }
            else
            {
                Out.Add(5);
                Bytes(Encoding.UTF8.GetBytes(text));
            }
        }
    }

    /// <summary>A JSON in the format: a value, or the rows of a list in batches of a size</summary>
    private static byte[] InRows(string json, int batch, string? error = null)
    {
        var writer = new Writer();
        var value = JsonNode.Parse(json);
        if (value is not JsonArray rows || batch == 0)
        {
            writer.Value(value);
            return [.. writer.Out];
        }
        writer.Out.Add(10);
        for (var i = 0; i < rows.Count; i++)
        {
            if (i % batch == 0) writer.Batch();
            writer.Value(rows[i]);
        }
        writer.Out.Add(error is null ? (byte)11 : (byte)16);
        if (error is not null) writer.Value(JsonValue.Create(error));
        return [.. writer.Out];
    }

    private sealed class Pieces(byte[] body, int size) : MemoryStream(body)
    {
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancel = default) =>
            base.ReadAsync(buffer[..Math.Min(size, buffer.Length)], cancel);
    }

    private sealed class Handler(byte[] body, int size) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
        {
            Assert.Contains(Kind, string.Join(",", request.Headers.GetValues("Accept")));
            var content = new StreamContent(new Pieces(body, size));
            content.Headers.TryAddWithoutValidation("Content-Type", Kind);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        }
    }

    private static Task<GatewayClient> Answering(byte[] body, int size = 1 << 20) => GatewayClient.ConnectAsync("http://gw/northwind",
        new GatewayOptions { Environment = _ => null, HttpClient = new HttpClient(new Handler(body, size)) });

    private static async Task<T> Execute<T>(byte[] body, int size = 1 << 20)
    {
        await using var gw = await Answering(body, size);
        return await gw.ExecuteAsync<T>("Q");
    }

    /// <summary>The same as System.Text.Json reads from the JSON</summary>
    private static async Task Same<T>(string json)
    {
        var expected = JsonSerializer.Serialize(JsonSerializer.Deserialize<T>(json, GatewayClient.Json));
        foreach (var batch in new[] { 0, 1, 2, 1000 })
            Assert.Equal(expected, JsonSerializer.Serialize(await Execute<T>(InRows(json, batch))));
    }

    public class Customer
    {
        public long Id { get; set; }
        public string Name { get; init; } = "";
    }

    public enum State { None, Open }

    public class Order
    {
        public int Id { get; set; }
        public decimal? Total { get; set; }
        public DateTime? At { get; set; }
        public DateOnly? Day { get; set; }
        public Customer? Customer { get; set; }
        public List<string>? Tags { get; set; }
        public bool Paid { get; set; }
        public Order? Parent { get; set; }
        [JsonIgnore] public string Ignored { get; set; } = "x";
        public int Computed => Id * 2;
    }

    public record OrderRecord(int Id, double Total, DateTimeOffset? At, Customer? Customer, IReadOnlyList<string>? Tags, int Missing = 9);

    public struct OrderStruct
    {
        public short Id { get; set; }
        [JsonPropertyName("customer")] public Customer Who { get; set; }
        public string[] Tags { get; set; }
    }

    // left to System.Text.Json
    public class Others
    {
        [JsonConverter(typeof(JsonStringEnumConverter))] public State State { get; set; }
        [JsonExtensionData] public Dictionary<string, JsonElement>? Rest { get; set; }
    }

    public record WithBody(int Id)
    {
        public decimal Total { get; set; }
        public JsonNode? Customer { get; set; }
        public Dictionary<string, object>? Parent { get; set; }
    }

    [Fact]
    public async Task TheRowsAreTheOnesOfTheJson()
    {
        await Same<List<Order>>(Orders);
        await Same<Order[]>(Orders);
        await Same<IReadOnlyList<Order>>(Orders);
        await Same<List<OrderRecord>>("""[{"id":1,"total":2.5,"at":"2022-07-30T10:15:54.123Z","customer":{"id":1,"name":"a"},"tags":["x"]},{"id":2,"total":3}]""");
        await Same<List<OrderStruct>>(Orders);
        await Same<List<Others>>(Orders);
        await Same<List<WithBody>>(Orders);
        await Same<JsonArray>(Orders);
        await Same<object>(Orders);
        await Same<List<Dictionary<string, object>>>(Orders);
        await Same<List<int?>>("[1,null,300]");
        await Same<List<List<double>>>("[[1,2.5],[-3]]");
        await Same<Customer>("""{"id":7,"name":"é"}""");
        await Same<List<Order>>("[]");
        Assert.Null(await Execute<List<Order>?>(InRows("null", 0)));
    }

    [Fact]
    public async Task ADateHasTheKindOfItsJson()
    {
        var rows = await Execute<List<Order>>(InRows(Orders, 2));
        Assert.Equal((DateTimeKind.Utc, new DateTime(2022, 7, 30, 10, 15, 54, 123)), (rows[0].At!.Value.Kind, rows[0].At!.Value));
        Assert.Equal(new DateOnly(1969, 12, 31), rows[0].Day);
        Assert.Equal((0.1m, 123456789012.34567m), (rows[2].Total, rows[3].Total));
    }

    [Fact]
    public async Task WhatIsNotOfTheTypeHasTheErrorOfTheJson()
    {
        foreach (var json in new[] { """[{"id":"a"}]""", """[{"id":3000000000}]""", """[{"id":null}]""", """[{"id":1.5}]""", """[{"tags":7}]""", "[7]", """[{"at":"x"}]""" })
        {
            var error = await Assert.ThrowsAsync<GatewayException>(() => Execute<List<Order>>(InRows(json, 1)));
            Assert.Equal(ErrorCode.Internal, error.Code);
        }
    }

    [Fact]
    public async Task AStreamIsTheSameWhateverThePiecesItComesIn()
    {
        var expected = JsonSerializer.Serialize(JsonSerializer.Deserialize<List<Order>>(Orders, GatewayClient.Json));
        var body = InRows(Orders, 2);
        foreach (var size in Enumerable.Range(1, 20).Append(body.Length - 1).Append(body.Length))
        {
            await using var gw = await Answering(body, size);
            var rows = new List<Order>();
            await foreach (var row in gw.StreamAsync<Order>("Q")) rows.Add(row);
            Assert.Equal(expected, JsonSerializer.Serialize(rows));
            Assert.Equal(expected, JsonSerializer.Serialize(await Execute<List<Order>>(body, size)));
        }
    }

    [Fact]
    public async Task AnErrorAfterSomeRowsIsTheOneOfTheGateway()
    {
        var body = InRows(Orders, 2, """{"status":400,"error":"X","code":"22012","message":"division by zero, in a text of more than 64 bytes"}""");
        var error = await Assert.ThrowsAsync<GatewayException>(() => Execute<List<Order>>(body));
        Assert.StartsWith("division by zero", error.Message);
        await using var gw = await Answering(body, 10);
        var rows = 0;
        error = await Assert.ThrowsAsync<GatewayException>(async () => { await foreach (var _ in gw.StreamAsync<Order>("Q")) rows++; });
        Assert.StartsWith("division by zero", error.Message);
        Assert.Equal(4, rows);
    }

    [Fact]
    public async Task AnAnswerThatIsCutIsAnError()
    {
        var body = InRows(Orders, 2);
        for (var length = 0; length < body.Length; length++)
        {
            var error = await Assert.ThrowsAsync<GatewayException>(() => Execute<List<Order>>(body[..length]));
            Assert.Equal(ErrorCode.Transport, error.Code);
        }
    }

    [Theory]
    [InlineData(new byte[] { 76, 82, 2, 10, 11 })]
    [InlineData(new byte[] { 91, 93, 32, 32, 32 })]
    [InlineData(new byte[] { 76, 82, 1, 10, 13, 3, 11 })]
    [InlineData(new byte[] { 76, 82, 1, 10, 15, 0, 11 })]
    [InlineData(new byte[] { 76, 82, 1, 10, 32, 11 })]
    // an object inside itself
    [InlineData(new byte[] { 76, 82, 1, 10, 12, 0, 1, 1, 97, 14, 0, 13, 0, 15, 0, 11 })]
    public async Task WhatIsNotOfTheFormatIsAnError(byte[] body)
    {
        var error = await Assert.ThrowsAsync<GatewayException>(() => Execute<object>(body));
        Assert.Equal(ErrorCode.Transport, error.Code);
    }

    [Fact]
    public async Task ManyRowsFromSeveralTasks()
    {
        var json = "[" + string.Join(',', Enumerable.Range(0, 5000).Select(i => $$"""{"id":{{i}},"total":{{i}}.25,"customer":{"id":{{i % 7}},"name":"n"} }""")) + "]";
        var body = InRows(json, 1000);
        await Task.WhenAll(Enumerable.Range(0, 8).Select(async _ =>
        {
            var rows = await Execute<List<Order>>(body, 5000);
            Assert.Equal((5000, 4999.25m, 1L), (rows.Count, rows[4999].Total, rows[4999].Customer!.Id));
        }));
    }
}
