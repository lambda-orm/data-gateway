using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

/// <summary>The results decoded into their type while they arrive</summary>
public class DecodingTests
{
    private sealed record Row(int Id, string? Name = null);

    /// <summary>Answers a body by pieces, and then its end or an error</summary>
    private sealed class Pieces(byte[] body, int size, Exception? cut = null, Func<Task>? wait = null) : Stream
    {
        private int at;

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancel = default)
        {
            if (at > 0 && wait is not null) await wait().WaitAsync(cancel);
            if (at == body.Length) return cut is null ? 0 : throw cut;
            var n = Math.Min(Math.Min(size, buffer.Length), body.Length - at);
            body.AsMemory(at, n).CopyTo(buffer);
            at += n;
            return n;
        }

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => at; set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    private sealed class Handler(Func<Stream> body, string kind) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
        {
            var content = new StreamContent(body());
            content.Headers.TryAddWithoutValidation("Content-Type", kind);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        }
    }

    private static Task<GatewayClient> Answering(Func<Stream> body, string kind = "application/json", TimeSpan? timeout = null) =>
        GatewayClient.ConnectAsync("http://gw/northwind", new GatewayOptions
        {
            Environment = _ => null,
            HttpClient = new HttpClient(new Handler(body, kind)),
            Timeout = timeout ?? TimeSpan.FromSeconds(10),
        });

    private static async Task<T> Execute<T>(string body, int size = 7000)
    {
        await using var gw = await Answering(() => new Pieces(Encoding.UTF8.GetBytes(body), size));
        return await gw.ExecuteAsync<T>("Q");
    }

    private static string Many(int rows) =>
        "[" + string.Join(",", Enumerable.Range(0, rows).Select(i => $$"""{"id":{{i}},"name":"ñ \"{{i}}\""}""")) + "]";

    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    [InlineData(10_000)]
    public async Task TheRowsAreTheSameHoweverTheyArrive(int rows)
    {
        var expected = Enumerable.Range(0, rows).Select(i => new Row(i, $"ñ \"{i}\"")).ToList();
        foreach (var size in new[] { 1000, 32 * 1024, 1 << 22 })
        {
            Assert.Equal(expected, await Execute<List<Row>>(Many(rows), size));
            Assert.Equal(expected, await Execute<Row[]>(" \n" + Many(rows) + "\n", size));
        }
        Assert.Equal(rows, (await Execute<JsonNode>(Many(rows)))!.AsArray().Count);
        Assert.Equal(rows, (await Execute<List<JsonObject>>(Many(rows))).Count);
    }

    [Fact]
    public async Task WithoutAResultItIsTheDefault()
    {
        foreach (var body in new[] { "null", " null\n", "", " \n" })
        {
            Assert.Null(await Execute<List<Row>>(body));
            Assert.Equal(0, await Execute<int>(body));
            Assert.Null(await Execute<JsonNode>(body));
        }
        Assert.Equal(3, await Execute<int>("3"));
    }

    [Theory]
    [InlineData(2)]
    [InlineData(5000)]
    public async Task WhatDoesNotDecodeSaysWhy(int rows)
    {
        var good = Many(rows)[..^1];
        var e = await Assert.ThrowsAsync<GatewayException>(() => Execute<List<Row>>(good + """,{"id":"one"}]"""));
        Assert.Equal((ErrorCode.Internal, "execute"), (e.Code, e.Operation));
        foreach (var end in new[] { "", "}", "] x" })
        {
            e = await Assert.ThrowsAsync<GatewayException>(() => Execute<List<Row>>(good + end));
            Assert.Equal((ErrorCode.Transport, "execute"), (e.Code, e.Operation));
        }
        await using var gw = await Answering(() => new Pieces(Encoding.UTF8.GetBytes(good), 9000, new IOException("reset")));
        e = await Assert.ThrowsAsync<GatewayException>(() => gw.ExecuteAsync<List<Row>>("Q"));
        Assert.Equal(ErrorCode.Transport, e.Code);
        Assert.Contains("reset", e.Message);
    }

    [Fact]
    public async Task TheTimeoutIsAlsoForTheRows()
    {
        await using var gw = await Answering(() => new Pieces(Encoding.UTF8.GetBytes(Many(5000)), 40_000, wait: () => Task.Delay(Timeout.Infinite)),
            timeout: TimeSpan.FromMilliseconds(100));
        var e = await Assert.ThrowsAsync<GatewayException>(() => gw.ExecuteAsync<List<Row>>("Q"));
        Assert.Equal(ErrorCode.Timeout, e.Code);
    }

    private static async Task<List<T>> Stream<T>(string body, int size)
    {
        await using var gw = await Answering(() => new Pieces(Encoding.UTF8.GetBytes(body), size), "application/x-ndjson");
        var rows = new List<T>();
        await foreach (var row in gw.StreamAsync<T>("Q")) rows.Add(row);
        return rows;
    }

    [Theory]
    [InlineData(1)]
    [InlineData(10)]
    [InlineData(1000)]
    public async Task TheRowsOfAStreamDecodeFromTheirLine(int size)
    {
        const string body = "{\"id\":1}\r\n\n {\"id\":2,\"name\":\"ñ\"}\n{\"@end\":{\"rows\":2}}\n";
        Assert.Equal([new Row(1), new Row(2, "ñ")], await Stream<Row>(body, size));
        Assert.Equal(["{\"id\":1}", "{\"id\":2,\"name\":\"ñ\"}"], (await Stream<JsonNode>(body, size)).Select(n => n.ToJsonString(new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping })));
        var e = await Assert.ThrowsAsync<GatewayException>(() => Stream<Row>("{\"id\":1}\n", size));
        Assert.Equal((ErrorCode.Transport, "stream"), (e.Code, e.Operation));
        e = await Assert.ThrowsAsync<GatewayException>(() => Stream<Row>("{\"id\":1}\n{\"@error\":{\"error\":\"X\",\"message\":\"bad\",\"status\":400}}\n", size));
        Assert.Equal((400, "stream"), (e.Status, e.Operation));
    }
}
