using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Channels;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>REST: POST /execute with Accept: application/x-ndjson, a row per line, the last one {"@end":…} or {"@error":…}</summary>
internal sealed partial class RestTransport : IStreamer
{
    public async IAsyncEnumerable<JsonArray> StreamAsync(JsonObject args, [EnumeratorCancellation] CancellationToken cancel)
    {
        using var response = await OpenAsync(args, "application/x-ndjson", cancel).ConfigureAwait(false);
        await foreach (var lines in LinesAsync(response, cancel).ConfigureAwait(false))
        {
            var rows = new JsonArray();
            foreach (var line in lines) rows.Add(JsonNode.Parse(line.Span));
            yield return rows;
        }
    }

    public async IAsyncEnumerable<T> StreamAsync<T>(JsonObject args, [EnumeratorCancellation] CancellationToken cancel)
    {
        using var response = await OpenAsync(args, Rows.OrLines, cancel).ConfigureAwait(false);
        if (Rows.Has(response))
        {
            await using var body = await response.Content.ReadAsStreamAsync(cancel).ConfigureAwait(false);
            var source = new RowsSource(body);
            if (!await WholeAsync(source.OpenAsync(cancel)).ConfigureAwait(false)) throw Rows.Wrong();
            while (await WholeAsync(source.NextAsync(cancel).AsTask()).ConfigureAwait(false) is var count and > 0)
                for (var i = 0; i < count; i++)
                    yield return source.Decoder.Read<T>()!;
            yield break;
        }
        await foreach (var lines in LinesAsync(response, cancel).ConfigureAwait(false))
            foreach (var line in lines)
                yield return JsonSerializer.Deserialize<T>(line.Span, GatewayClient.Json)!;
    }

    private static readonly byte[] Blanks = [(byte)' ', (byte)'\t', (byte)'\r'];

    private static async Task<T> WholeAsync<T>(Task<T> read)
    {
        try { return await read.ConfigureAwait(false); }
        catch (Exception e) when (e is IOException or HttpRequestException)
        {
            throw GatewayException.OfTransport(Transport.Http, $"the stream was cut: {Failures.Cause(e)}", e);
        }
    }

    /// <summary>The answer of POST /execute, when it is the rows of a stream: its headers within the timeout of the connection</summary>
    private async Task<HttpResponseMessage> OpenAsync(JsonObject args, string accept, CancellationToken cancel)
    {
        var url = target.Url + "/execute";
        var response = await target.WithinAsync("stream", cancel, async token =>
        {
            var request = new HttpRequestMessage(HttpMethod.Post, url);
            foreach (var (name, value) in await target.HeadersNowAsync(token).ConfigureAwait(false))
                request.Headers.TryAddWithoutValidation(name, value);
            request.Headers.TryAddWithoutValidation("Accept", accept);
            request.Content = new StringContent(args.ToJsonString(), Encoding.UTF8, "application/json");
            try
            {
                return await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token).ConfigureAwait(false);
            }
            catch (HttpRequestException e)
            {
                throw GatewayException.OfTransport(Transport.Http, $"POST {url}: {Failures.Cause(e)}", e);
            }
        }).ConfigureAwait(false);
        if (response.IsSuccessStatusCode && (Rows.Has(response) || response.Content.Headers.ContentType?.MediaType?.Contains("ndjson") == true))
            return response;
        using (response)
        {
            var text = (await response.Content.ReadAsStringAsync(cancel).ConfigureAwait(false)).Trim();
            if (response.IsSuccessStatusCode)
                throw GatewayException.OfTransport(Transport.Http, "POST /execute did not answer NDJSON: a gateway older than 8.2");
            JsonNode? node = null;
            try { node = text.Length > 0 ? JsonNode.Parse(text) : null; }
            catch (JsonException) { }
            var body = ErrorBody.Of(node);
            var message = !string.IsNullOrEmpty(body.Message) ? body.Message : text.Length > 0 ? text : response.ReasonPhrase ?? "error";
            throw GatewayException.OfGateway(Transport.Http, (int)response.StatusCode, body.Error, body.Code, message, body.Suggestions, body);
        }
    }

    /// <summary>The lines of the rows that arrived, valid until the next ones are asked for</summary>
    private static async IAsyncEnumerable<List<ReadOnlyMemory<byte>>> LinesAsync(HttpResponseMessage response, [EnumeratorCancellation] CancellationToken cancel)
    {
        await using var stream = await response.Content.ReadAsStreamAsync(cancel).ConfigureAwait(false);
        var buffer = new byte[64 * 1024];
        var pending = new MemoryStream();
        var ended = false;
        while (true)
        {
            int read;
            try { read = await stream.ReadAsync(buffer, cancel).ConfigureAwait(false); }
            catch (Exception e) when (e is IOException or HttpRequestException)
            {
                throw GatewayException.OfTransport(Transport.Http, $"the stream was cut: {Failures.Cause(e)}", e);
            }
            if (read == 0) break;
            pending.Write(buffer, 0, read);
            var bytes = pending.GetBuffer();
            var cut = Array.LastIndexOf(bytes, (byte)'\n', (int)pending.Length - 1);
            if (cut < 0) continue;
            var rows = new List<ReadOnlyMemory<byte>>();
            GatewayException? failure = null;
            for (var from = 0; from < cut;)
            {
                var length = bytes.AsSpan(from, cut - from).IndexOf((byte)'\n');
                var line = bytes.AsMemory(from, length < 0 ? cut - from : length).Trim(Blanks);
                from = length < 0 ? cut : from + length + 1;
                if (line.IsEmpty) continue;
                if (line.Span.StartsWith("{\"@end\""u8)) { ended = true; continue; }
                if (line.Span.StartsWith("{\"@error\""u8))
                {
                    var body = ErrorBody.Of(JsonNode.Parse(line.Span)?["@error"]);
                    failure = GatewayException.OfGateway(Transport.Http, body.Status != 0 ? body.Status : 500, body.Error, body.Code, body.Message ?? "", body.Suggestions, body);
                    break;
                }
                rows.Add(line);
            }
            var rest = pending.Length - (cut + 1);
            var left = new MemoryStream();
            left.Write(bytes, cut + 1, (int)rest);
            pending = left;
            if (rows.Count > 0) yield return rows;
            if (failure is not null) throw failure;
        }
        if (!ended) throw GatewayException.OfTransport(Transport.Http, "the stream was cut before its end");
    }
}

/// <summary>WebSocket: query.stream, its rows in query.rows notifications with the id of its request, then its answer</summary>
internal sealed partial class WebSocketTransport : IStreamer
{
    public async IAsyncEnumerable<JsonArray> StreamAsync(JsonObject args, [EnumeratorCancellation] CancellationToken cancel)
    {
        if (socket.Begin() is not { } begun) throw GatewayException.OfTransport(Transport.WebSocket, "the connection is closed");
        var (id, answer) = begun;
        var batches = Channel.CreateUnbounded<JsonArray>(new UnboundedChannelOptions { SingleReader = true, SingleWriter = true });
        using var off = socket.On("query.rows", @params =>
        {
            if (@params?["id"] is JsonValue v && v.TryGetValue(out long of) && of == id && @params["rows"] is JsonArray rows)
                batches.Writer.TryWrite((JsonArray)rows.DeepClone());
        });
        // every query.rows came before its answer, on the same socket: the answer ends the batches
        _ = answer.Task.ContinueWith(_ => batches.Writer.TryComplete(), TaskScheduler.Default);
        var problem = await socket.SendRequestAsync(id, "query.stream", args, cancel).ConfigureAwait(false);
        if (problem is not null) throw GatewayException.OfTransport(Transport.WebSocket, $"the connection was closed: {problem}");
        var ended = false;
        try
        {
            while (await batches.Reader.WaitToReadAsync(cancel).ConfigureAwait(false))
                while (batches.Reader.TryRead(out var batch)) yield return batch;
            ended = true;
        }
        finally
        {
            if (!ended && !answer.Task.IsCompleted)
            {
                socket.Forget(id);
                using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                await socket.NotifyAsync("query.cancel", new JsonObject { ["id"] = id }, limit.Token).ConfigureAwait(false);
            }
        }
        var message = await answer.Task.ConfigureAwait(false);
        if (message.Error is { } error) throw Failure(error);
    }
}
