using System.Buffers;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>The REST API: each operation a request under the route of the schema</summary>
internal sealed partial class RestTransport(Target target, HttpClient http) : ITransport, IDecoder
{
    public Task OpenAsync(CancellationToken cancel) => Task.CompletedTask;

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    public Task<JsonNode?> CallAsync(string operation, JsonObject args, CancellationToken cancel) =>
        SendAsync(operation, args, "application/json", cancel, async (response, route, token) =>
        {
            var text = await response.Content.ReadAsStringAsync(token).ConfigureAwait(false);
            if (string.IsNullOrWhiteSpace(text)) return null;
            // typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
            if (IsText(response)) return JsonValue.Create(text);
            try { return JsonNode.Parse(text); }
            catch (JsonException) { throw NotJson(route); }
        });

    /// <summary>How much of an answer is read before decoding: a small one is decoded at once, the others while they arrive</summary>
    private const int First = 32 * 1024;

    public Task<T> CallAsync<T>(string operation, JsonObject args, CancellationToken cancel) =>
        // a gateway that does not have the rows in binary answers JSON
        SendAsync(operation, args, operation is "execute" or "query" ? Rows.OrJson : "application/json", cancel, async (response, route, token) =>
        {
            if (Rows.Has(response))
            {
                await using var binary = await response.Content.ReadAsStreamAsync(token).ConfigureAwait(false);
                return await Rows.ReadAsync<T>(binary, token).ConfigureAwait(false);
            }
            if (IsText(response))
            {
                var text = await response.Content.ReadAsStringAsync(token).ConfigureAwait(false);
                return string.IsNullOrWhiteSpace(text) ? default! : JsonValue.Create(text).Deserialize<T>(GatewayClient.Json)!;
            }
            await using var body = await response.Content.ReadAsStreamAsync(token).ConfigureAwait(false);
            var first = ArrayPool<byte>.Shared.Rent(First);
            try
            {
                var length = await body.ReadAtLeastAsync(first, first.Length, throwOnEndOfStream: false, token).ConfigureAwait(false);
                if (length == first.Length)
                {
                    await using var rows = new Rest(first, body);
                    return (await JsonSerializer.DeserializeAsync<T>(rows, GatewayClient.Json, token).ConfigureAwait(false))!;
                }
                var whole = first.AsMemory(0, length);
                return IsNull(whole.Span) ? default! : JsonSerializer.Deserialize<T>(whole.Span, GatewayClient.Json)!;
            }
            // the reader of JSON found it: what is not of the type has another cause, or none
            catch (JsonException e) when (e.InnerException is JsonException) { throw NotJson(route); }
            finally { ArrayPool<byte>.Shared.Return(first); }
        });

    private static bool IsText(HttpResponseMessage response) => response.Content.Headers.ContentType?.MediaType == "text/plain";

    private static bool IsNull(ReadOnlySpan<byte> json)
    {
        var trimmed = json.Trim(" \t\r\n"u8);
        return trimmed.IsEmpty || trimmed.SequenceEqual("null"u8);
    }

    private static GatewayException NotJson(Operations.RestRoute route) =>
        GatewayException.OfTransport(Transport.Http, $"{route.Method} {route.Path} answered something that is not JSON");

    /// <summary>The request of an operation, and what to do with its answer when it is not an error, within the timeout</summary>
    private Task<T> SendAsync<T>(string operation, JsonObject args, string accept, CancellationToken cancel, Func<HttpResponseMessage, Operations.RestRoute, CancellationToken, Task<T>> read)
    {
        var route = Operations.Rest(operation, args) ?? throw GatewayException.Unsupported(Transport.Http, operation);
        return target.WithinAsync(operation, cancel, async token =>
        {
            var url = target.Url + route.Path;
            using var request = new HttpRequestMessage(new HttpMethod(route.Method), url);
            foreach (var (name, value) in await target.HeadersNowAsync(token).ConfigureAwait(false))
                request.Headers.TryAddWithoutValidation(name, value);
            request.Headers.TryAddWithoutValidation("Accept", accept);
            if (args["transaction"] is JsonValue tx && tx.TryGetValue(out string? id)) request.Headers.TryAddWithoutValidation(Operations.TransactionHeader, id);
            if (route.Body is not null)
                request.Content = new StringContent(route.Body.ToJsonString(), Encoding.UTF8, "application/json");
            try
            {
                using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token).ConfigureAwait(false);
                if (response.StatusCode == HttpStatusCode.NoContent) return default!;
                if (response.IsSuccessStatusCode) return await read(response, route, token).ConfigureAwait(false);
                var trimmed = (await response.Content.ReadAsStringAsync(token).ConfigureAwait(false)).Trim();
                JsonNode? node = null;
                try { node = trimmed.Length > 0 ? JsonNode.Parse(trimmed) : null; }
                catch (JsonException) { }
                var body = ErrorBody.Of(node);
                var message = !string.IsNullOrEmpty(body.Message) ? body.Message
                    : trimmed.Length > 0 ? trimmed
                    : response.ReasonPhrase ?? "error";
                throw GatewayException.OfGateway(Transport.Http, (int)response.StatusCode, body.Error, body.Code, message, body.Suggestions, body);
            }
            catch (Exception e) when (e is HttpRequestException or IOException)
            {
                throw GatewayException.OfTransport(Transport.Http, $"{route.Method} {url}: {Failures.Cause(e)}", e);
            }
        });
    }

    /// <summary>What was read of a body, and then the rest of it</summary>
    private sealed class Rest(ReadOnlyMemory<byte> read, Stream body) : Stream
    {
        private ReadOnlyMemory<byte> read = read;

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancel = default)
        {
            if (read.IsEmpty) return await body.ReadAsync(buffer, cancel).ConfigureAwait(false);
            var n = Math.Min(buffer.Length, read.Length);
            read[..n].CopyTo(buffer);
            read = read[n..];
            return n;
        }

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancel) =>
            ReadAsync(buffer.AsMemory(offset, count), cancel).AsTask();

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
