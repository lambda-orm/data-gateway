using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>The REST API: each operation a request under the route of the schema</summary>
internal sealed partial class RestTransport(Target target, HttpClient http) : ITransport
{
    public Task OpenAsync(CancellationToken cancel) => Task.CompletedTask;

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    public Task<JsonNode?> CallAsync(string operation, JsonObject args, CancellationToken cancel)
    {
        var route = Operations.Rest(operation, args) ?? throw GatewayException.Unsupported(Transport.Http, operation);
        return target.WithinAsync(operation, cancel, async token =>
        {
            var url = target.Url + route.Path;
            using var request = new HttpRequestMessage(new HttpMethod(route.Method), url);
            foreach (var (name, value) in await target.HeadersNowAsync(token).ConfigureAwait(false))
                request.Headers.TryAddWithoutValidation(name, value);
            request.Headers.TryAddWithoutValidation("Accept", "application/json");
            if (args["transaction"] is JsonValue tx && tx.TryGetValue(out string? id)) request.Headers.TryAddWithoutValidation(Operations.TransactionHeader, id);
            if (route.Body is not null)
                request.Content = new StringContent(route.Body.ToJsonString(), Encoding.UTF8, "application/json");
            HttpResponseMessage response;
            string text;
            try
            {
                response = await http.SendAsync(request, token).ConfigureAwait(false);
                text = await response.Content.ReadAsStringAsync(token).ConfigureAwait(false);
            }
            catch (HttpRequestException e)
            {
                throw GatewayException.OfTransport(Transport.Http, $"{route.Method} {url}: {Failures.Cause(e)}", e);
            }
            using (response)
            {
                var status = (int)response.StatusCode;
                if (response.StatusCode == HttpStatusCode.NoContent) return null;
                var trimmed = text.Trim();
                if (response.IsSuccessStatusCode)
                {
                    if (trimmed.Length == 0) return null;
                    // typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
                    if (response.Content.Headers.ContentType?.MediaType == "text/plain") return JsonValue.Create(text);
                    try { return JsonNode.Parse(trimmed); }
                    catch (JsonException) { throw GatewayException.OfTransport(Transport.Http, $"{route.Method} {route.Path} answered something that is not JSON"); }
                }
                JsonNode? node = null;
                try { node = trimmed.Length > 0 ? JsonNode.Parse(trimmed) : null; }
                catch (JsonException) { }
                var body = ErrorBody.Of(node);
                var message = !string.IsNullOrEmpty(body.Message) ? body.Message
                    : trimmed.Length > 0 ? trimmed
                    : response.ReasonPhrase ?? "error";
                throw GatewayException.OfGateway(Transport.Http, status, body.Error, body.Code, message, body.Suggestions, body);
            }
        });
    }
}
