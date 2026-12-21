using System.Text;
using System.Web;

namespace LambdaOrm.DataGateway;

/// <summary>The transport of a connection: the scheme of its URL.</summary>
public enum Transport
{
    /// <summary>The REST API: <c>http://</c>, <c>https://</c></summary>
    Http,
    /// <summary>JSON-RPC 2.0 over WebSocket, with notifications: <c>ws://</c>, <c>wss://</c></summary>
    WebSocket,
    /// <summary>MCP Streamable HTTP: <c>mcp+http://</c>, <c>mcp+https://</c></summary>
    McpHttp,
    /// <summary>MCP HTTP+SSE, the legacy one: <c>mcp+sse://</c>, <c>mcp+sses://</c></summary>
    McpSse,
    /// <summary>MCP over WebSocket (not standard): <c>mcp+ws://</c>, <c>mcp+wss://</c></summary>
    McpWebSocket,
}

/// <summary>The names of the transports as the other clients write them.</summary>
public static class TransportNames
{
    /// <summary>The name of the transport: <c>http</c>, <c>ws</c>, <c>mcp+http</c>, <c>mcp+sse</c>, <c>mcp+ws</c>.</summary>
    public static string Text(this Transport transport) => transport switch
    {
        Transport.Http => "http",
        Transport.WebSocket => "ws",
        Transport.McpHttp => "mcp+http",
        Transport.McpSse => "mcp+sse",
        _ => "mcp+ws",
    };
}

/// <summary>
/// The options of <see cref="GatewayClient.ConnectAsync"/>: the credential, the headers, the timeout, the stage.
/// What is not given comes from <c>DATA_GATEWAY_API_KEY</c>, <c>DATA_GATEWAY_TOKEN</c> and the query of the URL.
/// </summary>
public sealed record GatewayOptions
{
    /// <summary>How long an operation can take when neither the options nor the URL say it.</summary>
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(30);

    /// <summary>Sent as the <c>X-Api-Key</c> header (or the one of <see cref="ApiKeyHeader"/>). Default: <c>DATA_GATEWAY_API_KEY</c>.</summary>
    public string? ApiKey { get; init; }

    /// <summary>The header of the API key, when the gateway uses another one than <c>X-Api-Key</c>.</summary>
    public string? ApiKeyHeader { get; init; }

    /// <summary>Sent as <c>Authorization: Bearer &lt;token&gt;</c>. Default: <c>DATA_GATEWAY_TOKEN</c>.</summary>
    public string? Token { get; init; }

    /// <summary>Asked for the token on every request (and on opening a WebSocket), instead of a fixed one: the token of an identity provider, refreshed.</summary>
    public Func<CancellationToken, Task<string>>? TokenProvider { get; init; }

    /// <summary>
    /// A user of the gateway, sent with its <see cref="Password"/> as <c>Authorization: Basic</c> (a gateway with the
    /// authentication local of type basic). Default: <c>DATA_GATEWAY_USER</c>. A token goes before them.
    /// </summary>
    public string? User { get; init; }

    /// <summary>The password of <see cref="User"/>. Default: <c>DATA_GATEWAY_PASSWORD</c>.</summary>
    public string? Password { get; init; }

    /// <summary>Any other header of every request (and of the handshake of a WebSocket).</summary>
    public IReadOnlyDictionary<string, string>? Headers { get; init; }

    /// <summary>
    /// The context of the trace of each request (W3C Trace Context): the gateway continues it, and its log and its
    /// <c>traceresponse</c> carry its trace id. It is asked on every request, on the caller's flow: over HTTP (REST and
    /// MCP) it goes in the header <c>traceparent</c> (and in the handshake of a WebSocket), over a WebSocket in the
    /// <c>params._meta.traceparent</c> of each request. Null or empty sends none, and one that throws too: a trace never
    /// fails a request. Without it, <see cref="ActiveTraceparent"/>: the current <see cref="System.Diagnostics.Activity"/>
    /// (OpenTelemetry .NET is on Activity), nothing to write to continue the application's trace. A function that gives
    /// null (<c>() =&gt; null</c>) sends none.
    /// </summary>
    public Func<string?>? Traceparent { get; init; }

    /// <summary>
    /// The traceparent of <see cref="System.Diagnostics.Activity.Current"/> (W3C Trace Context), or null when there is
    /// none or its id is not W3C: what is sent when <see cref="Traceparent"/> is not given
    /// </summary>
    public static string? ActiveTraceparent() =>
        System.Diagnostics.Activity.Current is { IdFormat: System.Diagnostics.ActivityIdFormat.W3C } activity ? activity.Id : null;

    /// <summary>How long each operation can take before it fails with <see cref="ErrorCode.Timeout"/>. Default 30 s, or <c>?timeout=&lt;ms&gt;</c>.</summary>
    public TimeSpan? Timeout { get; init; }

    /// <summary>The stage of every query, unless its options say another one. Default: <c>?stage=</c> of the URL.</summary>
    public string? Stage { get; init; }

    /// <summary>
    /// On MCP, a list cut at the <c>mcp.maxRows</c> of the gateway gives its cut result (<c>{ rows, truncated, … }</c>)
    /// instead of an error with <see cref="ErrorCode.Truncated"/> (the default: a program never gets incomplete data
    /// without knowing it).
    /// </summary>
    public bool TruncatedRows { get; init; }

    /// <summary>The HttpClient of REST and MCP over HTTP (by default one of the connection).</summary>
    public HttpClient? HttpClient { get; init; }

    internal Func<string, string?> Environment { get; init; } = System.Environment.GetEnvironmentVariable;
}

/// <summary>A connection string resolved with its options</summary>
internal sealed class Target
{
    public required Transport Transport { get; init; }

    /// <summary>The URL of the schema for the transport: http(s)://… or ws(s)://…, without a trailing slash</summary>
    public required string Url { get; init; }

    public Dictionary<string, string> Headers { get; } = new(StringComparer.OrdinalIgnoreCase);
    public Func<CancellationToken, Task<string>>? TokenProvider { get; init; }
    /// <summary>The traceparent of the moment (W3C Trace Context), or null</summary>
    public Func<string?>? Traceparent { get; init; }
    public TimeSpan Timeout { get; init; }
    public bool TruncatedRows { get; init; }
    public string? Stage { get; init; }

    private static readonly Dictionary<string, (Transport, string)> Schemes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["http"] = (Transport.Http, "http"),
        ["https"] = (Transport.Http, "https"),
        ["ws"] = (Transport.WebSocket, "ws"),
        ["wss"] = (Transport.WebSocket, "wss"),
        ["mcp+http"] = (Transport.McpHttp, "http"),
        ["mcp+https"] = (Transport.McpHttp, "https"),
        ["mcp+sse"] = (Transport.McpSse, "http"),
        ["mcp+sses"] = (Transport.McpSse, "https"),
        ["mcp+ws"] = (Transport.McpWebSocket, "ws"),
        ["mcp+wss"] = (Transport.McpWebSocket, "wss"),
    };

    private static readonly string[] CredentialParams = ["apikey", "api_key", "api-key", "key", "token", "access_token", "password", "secret"];

    private const string CredentialHint = "pass it with GatewayOptions.ApiKey, Token or User and Password, or by DATA_GATEWAY_API_KEY / DATA_GATEWAY_TOKEN / DATA_GATEWAY_USER";

    private static GatewayException Invalid(string message) => new(ErrorCode.Invalid, message);

    /// <summary>
    /// Resolves a connection string (<c>docs/DATA_GATEWAY_CLIENTS_PLAN.md</c> §2):
    /// <c>&lt;scheme&gt;://host[:port][/basePath]/&lt;schema&gt;[?timeout=&lt;ms&gt;&amp;stage=&lt;stage&gt;]</c>. A credential in the URL is an error.
    /// </summary>
    public static Target Parse(string? connection, GatewayOptions? options)
    {
        options ??= new GatewayOptions();
        var env = options.Environment;
        var text = string.IsNullOrEmpty(connection) ? env("DATA_GATEWAY_URL") ?? "" : connection;
        if (text.Length == 0)
            throw Invalid("no connection string: pass one (http://host/schema, ws://…, mcp+http://…) or set DATA_GATEWAY_URL");
        var at = text.IndexOf("://", StringComparison.Ordinal);
        if (at <= 0) throw Invalid($"invalid connection string: {text}");
        var scheme = text[..at];
        if (!Schemes.TryGetValue(scheme, out var known))
            throw Invalid($"unknown transport {scheme} (http, https, ws, wss, mcp+http, mcp+https, mcp+sse, mcp+sses, mcp+ws, mcp+wss)");
        var (transport, protocol) = known;
        // the URL with the protocol of the transport parses as a URL of the web
        if (!Uri.TryCreate($"{protocol}{text[at..]}", UriKind.Absolute, out var uri) || uri.Host.Length == 0)
            throw Invalid($"invalid connection string: {text}");
        if (uri.UserInfo.Length > 0)
            throw Invalid($"the connection string has a credential (user:password@): {CredentialHint}");
        string? timeoutParam = null, stageParam = null;
        var query = HttpUtility.ParseQueryString(uri.Query);
        foreach (var name in query.AllKeys)
        {
            if (name is null) continue;
            if (CredentialParams.Contains(name.ToLowerInvariant()))
                throw Invalid($"the connection string has a credential ({name}=): {CredentialHint}");
            switch (name)
            {
                case "timeout": timeoutParam = query[name]; break;
                case "stage": stageParam = query[name]; break;
                default: throw Invalid($"unknown option of the connection string: {name} (timeout, stage)");
            }
        }
        var timeout = options.Timeout is { } t && t > TimeSpan.Zero
            ? t
            : long.TryParse(timeoutParam, out var ms) && ms > 0 ? TimeSpan.FromMilliseconds(ms) : GatewayOptions.DefaultTimeout;
        var target = new Target
        {
            Transport = transport,
            Url = $"{protocol}://{uri.Authority}{uri.AbsolutePath.TrimEnd('/')}",
            TokenProvider = options.TokenProvider,
            Traceparent = options.Traceparent ?? GatewayOptions.ActiveTraceparent,
            Timeout = timeout,
            TruncatedRows = options.TruncatedRows,
            Stage = !string.IsNullOrEmpty(options.Stage) ? options.Stage : string.IsNullOrEmpty(stageParam) ? null : stageParam,
        };
        var apiKey = options.ApiKey ?? env("DATA_GATEWAY_API_KEY");
        if (!string.IsNullOrEmpty(apiKey)) target.Headers[options.ApiKeyHeader ?? "X-Api-Key"] = apiKey;
        var token = options.Token ?? env("DATA_GATEWAY_TOKEN");
        var user = options.User ?? env("DATA_GATEWAY_USER");
        if (!string.IsNullOrEmpty(user) && string.IsNullOrEmpty(token) && options.TokenProvider is null)
        {
            if (user.Contains(':')) throw Invalid("the user of Authorization: Basic has no colon");
            var password = options.Password ?? env("DATA_GATEWAY_PASSWORD") ?? "";
            target.Headers["Authorization"] = "Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes($"{user}:{password}"));
        }
        if (!string.IsNullOrEmpty(token) && options.TokenProvider is null) target.Headers["Authorization"] = $"Bearer {token}";
        foreach (var (name, value) in options.Headers ?? new Dictionary<string, string>()) target.Headers[name] = value;
        return target;
    }

    /// <summary>
    /// The headers of a request: the fixed ones, the token of the moment when a provider gives it, and the traceparent
    /// of the moment
    /// </summary>
    public async Task<Dictionary<string, string>> HeadersNowAsync(CancellationToken cancel)
    {
        var headers = new Dictionary<string, string>(Headers, StringComparer.OrdinalIgnoreCase);
        if (TokenProvider is not null)
        {
            string token;
            try { token = await TokenProvider(cancel).ConfigureAwait(false); }
            catch (Exception e) when (e is not OperationCanceledException) { throw GatewayException.OfTransport(Transport, $"the token: {e.Message}", e); }
            if (!string.IsNullOrEmpty(token)) headers["Authorization"] = $"Bearer {token}";
        }
        if (TraceparentNow() is { } trace) headers["traceparent"] = trace;
        return headers;
    }

    /// <summary>The traceparent of the moment, or null: none, or its function failed (a trace never fails a request)</summary>
    public string? TraceparentNow()
    {
        if (Traceparent is null) return null;
        try
        {
            var trace = Traceparent();
            return string.IsNullOrEmpty(trace) ? null : trace;
        }
        catch (Exception)
        {
            return null;
        }
    }

    /// <summary>
    /// Runs an operation within the timeout of the connection: past it, an error with <see cref="ErrorCode.Timeout"/>
    /// (a cancel of the caller stays an OperationCanceledException)
    /// </summary>
    public async Task<T> WithinAsync<T>(string operation, CancellationToken cancel, Func<CancellationToken, Task<T>> run)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(Timeout);
        try
        {
            return await run(limit.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (!cancel.IsCancellationRequested)
        {
            throw GatewayException.OfTimeout(Transport, operation, Timeout);
        }
    }
}
