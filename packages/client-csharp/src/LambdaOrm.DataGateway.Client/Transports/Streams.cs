using System.Net.Http.Headers;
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
        var url = target.Url + "/execute";
        // within the timeout of the connection, its headers; the rows take what they take
        var response = await target.WithinAsync("stream", cancel, async token =>
        {
            var request = new HttpRequestMessage(HttpMethod.Post, url);
            foreach (var (name, value) in await target.HeadersNowAsync(token).ConfigureAwait(false))
                request.Headers.TryAddWithoutValidation(name, value);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/x-ndjson"));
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
        using (response)
        {
            var ndjson = response.Content.Headers.ContentType?.MediaType?.Contains("ndjson") == true;
            if (!response.IsSuccessStatusCode || !ndjson)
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
                var rows = new JsonArray();
                GatewayException? failure = null;
                foreach (var line in Encoding.UTF8.GetString(bytes, 0, cut).Split('\n'))
                {
                    var trimmed = line.Trim();
                    if (trimmed.Length == 0) continue;
                    if (trimmed.StartsWith("{\"@end\"", StringComparison.Ordinal)) { ended = true; continue; }
                    if (trimmed.StartsWith("{\"@error\"", StringComparison.Ordinal))
                    {
                        var body = ErrorBody.Of(JsonNode.Parse(trimmed)?["@error"]);
                        failure = GatewayException.OfGateway(Transport.Http, body.Status != 0 ? body.Status : 500, body.Error, body.Code, body.Message ?? "", body.Suggestions, body);
                        break;
                    }
                    rows.Add(JsonNode.Parse(trimmed));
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
