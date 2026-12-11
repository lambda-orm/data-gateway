using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace LambdaOrm.DataGateway;

/// <summary>A credential to open a session: the header it goes in and its value (<see cref="AdminClient.Basic"/>, …).</summary>
public sealed record Credential(string Header, string Value);

/// <summary>Who opens a session: the application, its version and its kind (cli, ide, app).</summary>
public sealed record ClientInfo(string? App = null, string? Version = null, string? Kind = null);

/// <summary>A session just opened: its token is secret (the gateway keeps only its hash).</summary>
public sealed record Login(string Id, string Token, string Credential, List<string>? Permissions, string? CreatedAt, string? ExpiresAt, long IdleTimeoutMs);

/// <summary>A workspace to create: its route, and a template or the schema it copies.</summary>
public sealed record NewWorkspace(string Path, string? Template = null, string? CopyOf = null, string? Name = null, string? Description = null);

/// <summary>A workspace just created: its route, the version of its file and the state of its schema.</summary>
public sealed record Created(string Path, string Version, string Status);

/// <summary>The lambdaORM.yaml of a schema and its version.</summary>
public sealed record SchemaFile(string Text, string Version);

/// <summary>
/// What a command runs on. Stage null: the default of the session's role. Source and Entities: of fetch, push, drop,
/// pull, introspect and incorporate. Data: the export to import, or what introspect and incorporate read the entities
/// from (Name, its root entity). Version: the one migrate goes back to.
/// </summary>
public sealed record CommandRequest
{
    /// <summary>The stage (null: the default of the role).</summary>
    public string? Stage { get; init; }
    /// <summary>Only this source.</summary>
    public string? Source { get; init; }
    /// <summary>Only these entities.</summary>
    public List<string>? Entities { get; init; }
    /// <summary>The data the command reads (import, introspect, incorporate).</summary>
    public object? Data { get; init; }
    /// <summary>The name of the root entity of the data.</summary>
    public string? Name { get; init; }
    /// <summary>The version migrate goes back to.</summary>
    public string? Version { get; init; }
    /// <summary>pull: the columns of each table.</summary>
    public Dictionary<string, List<string>>? Columns { get; init; }
    /// <summary>pull: the names of the entities.</summary>
    public Dictionary<string, string>? Names { get; init; }
    /// <summary>pull: the prefix of the tables.</summary>
    public string? TablePrefix { get; init; }
    /// <summary>pull: keeps what the databases do not have.</summary>
    public bool? Keep { get; init; }
}

/// <summary>
/// Starts a command: PreviewId for those with a preview; AllowDestructive lets push and migrate run what can lose data;
/// Save keeps an export in the workspace; Functions, of test. Stage, Source and Entities, of those without a preview.
/// </summary>
public sealed record RunRequest
{
    /// <summary>The preview the run does.</summary>
    public string? PreviewId { get; init; }
    /// <summary>The stage (null: the default of the role).</summary>
    public string? Stage { get; init; }
    /// <summary>Only this source.</summary>
    public string? Source { get; init; }
    /// <summary>Only these entities.</summary>
    public List<string>? Entities { get; init; }
    /// <summary>Lets push and migrate run what can lose data.</summary>
    public bool? AllowDestructive { get; init; }
    /// <summary>Keeps an export in the workspace.</summary>
    public bool? Save { get; init; }
    /// <summary>The functions test runs.</summary>
    public List<string>? Functions { get; init; }
}

/// <summary>Why a job failed.</summary>
public sealed record JobError(string? Name, string? Message, int? Status);

/// <summary>A command run by the gateway: Status running, done or failed; Result only from <see cref="AdminClient.JobAsync"/>.</summary>
public sealed record Job
{
    /// <summary>Its id.</summary>
    public string Id { get; init; } = "";
    /// <summary>Its schema.</summary>
    public string Schema { get; init; } = "";
    /// <summary>Its command.</summary>
    public string Command { get; init; } = "";
    /// <summary>The stage (null: the default of the role).</summary>
    public string? Stage { get; init; }
    /// <summary>running, done or failed.</summary>
    public string Status { get; init; } = "";
    /// <summary>Who started it.</summary>
    public string? Credential { get; init; }
    /// <summary>When it started.</summary>
    public string? StartedAt { get; init; }
    /// <summary>When it finished.</summary>
    public string? FinishedAt { get; init; }
    /// <summary>What it answered.</summary>
    public JsonNode? Result { get; init; }
    /// <summary>Why it failed.</summary>
    public JobError? Error { get; init; }
    /// <summary>The file it wrote.</summary>
    public string? File { get; init; }

    /// <summary>Whether it has not finished.</summary>
    [JsonIgnore]
    public bool Running => Status == "running";
}

/// <summary>What the code of a schema is generated for: its language (node, go, csharp, java, kotlin), …</summary>
public sealed record BuildRequest
{
    /// <summary>node, go, csharp, java or kotlin.</summary>
    public string? Language { get; init; }
    /// <summary>The model.</summary>
    public bool? Model { get; init; }
    /// <summary>The repositories.</summary>
    public bool? Repositories { get; init; }
    /// <summary>A view.role: the domain of that role.</summary>
    public string? View { get; init; }
    /// <summary>The package or the namespace of the code: by default, the one of paths.domain.</summary>
    public string? Namespace { get; init; }
    /// <summary>Each role of the view in its folder.</summary>
    public bool? AllRoles { get; init; }
    /// <summary>Also write it in the workspace.</summary>
    public bool? Write { get; init; }
    /// <summary>Answer the text of each file.</summary>
    public bool? Content { get; init; }
}

/// <summary>A file of the code: its path under <see cref="Built.Base"/>, its size, what was written of it, its text.</summary>
public sealed record BuiltFile(string Path, int Bytes, string? Written, string? Content);

/// <summary>The code of a schema: its language, its folder in the workspace and its files.</summary>
public sealed record Built(string Language, string Base, List<BuiltFile> Files);

/// <summary>How an <see cref="AdminClient"/> connects.</summary>
public sealed record AdminOptions
{
    /// <summary>The token of a session already opened.</summary>
    public string? Session { get; init; }

    /// <summary>How long a request waits (30 s by default).</summary>
    public TimeSpan Timeout { get; init; } = GatewayOptions.DefaultTimeout;

    /// <summary>Headers sent in every request.</summary>
    public Dictionary<string, string> Headers { get; init; } = [];

    /// <summary>The HttpClient (or a handler for the tests); one of its own by default.</summary>
    public HttpMessageHandler? Handler { get; init; }
}

/// <summary>
/// The administration of a gateway: its management port (http(s)://host:port[/basePath]), the API of dgw and the IDE.
/// A session opened with a credential (<see cref="LoginAsync"/>), the workspaces and their lambdaORM.yaml, the commands
/// of λORM on a stage as jobs (<see cref="CommandAsync"/>: from the preview to the result), the code of a schema
/// (<see cref="BuildAsync"/>) and what its databases have (<see cref="StructureAsync"/>). A failure is a
/// <see cref="GatewayException"/>.
/// </summary>
public sealed class AdminClient : IDisposable
{
    /// <summary>The header that carries the token of a session.</summary>
    public const string SessionHeader = "X-Data-Gateway-Session";

    private static readonly HashSet<string> Previewed = ["push", "drop", "import", "migrate", "seed", "pull", "introspect", "incorporate"];

    private readonly string baseUrl;
    private readonly HttpClient http;
    private readonly AdminOptions options;

    /// <summary>The token of the session, after <see cref="LoginAsync"/>.</summary>
    public string? Session { get; private set; }

    /// <summary>A client of the management port of a gateway.</summary>
    public AdminClient(string url, AdminOptions? options = null)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var parsed) || (parsed.Scheme != "http" && parsed.Scheme != "https"))
            throw new GatewayException(ErrorCode.Invalid, $"the URL of management is http(s)://host:port[/basePath], not {url}") { Transport = DataGateway.Transport.Http };
        if (!string.IsNullOrEmpty(parsed.UserInfo) || !string.IsNullOrEmpty(parsed.Query))
            throw new GatewayException(ErrorCode.Invalid, "a credential is never part of the URL of management") { Transport = DataGateway.Transport.Http };
        baseUrl = url.TrimEnd('/');
        this.options = options ?? new AdminOptions();
        Session = this.options.Session;
        http = this.options.Handler is null ? new HttpClient() : new HttpClient(this.options.Handler, disposeHandler: false);
        http.Timeout = Timeout.InfiniteTimeSpan;
    }

    /// <summary>A user and a password (Authorization: Basic).</summary>
    public static Credential Basic(string user, string password) =>
        new("Authorization", "Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes($"{user}:{password}")));

    /// <summary>An API key, in X-Api-Key or the header the gateway configures.</summary>
    public static Credential ApiKey(string key, string header = "X-Api-Key") => new(header, key);

    /// <summary>A token of an identity provider (Authorization: Bearer).</summary>
    public static Credential Bearer(string token) => new("Authorization", "Bearer " + token);

    private static string Workspace(string schema) =>
        string.IsNullOrEmpty(schema) || schema == "~" ? "/admin/workspaces/~" : "/admin/workspaces/" + Uri.EscapeDataString(schema);

    // ─── sessions ───────────────────────────────────────────────────────────────────────────────────────────────────

    /// <summary>Opens a session with a credential; the client keeps its token for the requests that follow.</summary>
    public async Task<Login> LoginAsync(Credential credential, ClientInfo? client = null, CancellationToken cancel = default)
    {
        var login = await CallAsync<Login>("login", HttpMethod.Post, "/sessions", new { client = client ?? new ClientInfo("client-csharp") }, credential, cancel).ConfigureAwait(false);
        Session = login.Token;
        return login;
    }

    /// <summary>Closes the session of the client.</summary>
    public async Task LogoutAsync(CancellationToken cancel = default)
    {
        await CallAsync<JsonNode?>("logout", HttpMethod.Delete, "/sessions/current", null, null, cancel).ConfigureAwait(false);
        Session = null;
    }

    /// <summary>The session of the client.</summary>
    public Task<JsonNode?> CurrentAsync(CancellationToken cancel = default) => CallAsync<JsonNode?>("session", HttpMethod.Get, "/sessions/current", null, null, cancel);

    /// <summary>Who the session is: its credential, its roles and permissions.</summary>
    public Task<JsonNode?> MeAsync(CancellationToken cancel = default) => CallAsync<JsonNode?>("me", HttpMethod.Get, "/admin/me", null, null, cancel);

    /// <summary>Another route of the management port, with the session.</summary>
    public Task<JsonNode?> RequestAsync(HttpMethod method, string path, object? body = null, CancellationToken cancel = default) =>
        CallAsync<JsonNode?>($"{method} {path}", method, path, body, null, cancel);

    // ─── workspaces ─────────────────────────────────────────────────────────────────────────────────────────────────

    /// <summary>The workspaces of the schemas the session reads.</summary>
    public Task<JsonNode?> WorkspacesAsync(CancellationToken cancel = default) => CallAsync<JsonNode?>("workspaces", HttpMethod.Get, "/admin/workspaces", null, null, cancel);

    /// <summary>Creates a workspace and serves its schema.</summary>
    public Task<Created> CreateWorkspaceAsync(NewWorkspace workspace, CancellationToken cancel = default) =>
        CallAsync<Created>("createWorkspace", HttpMethod.Post, "/admin/workspaces", workspace, null, cancel);

    /// <summary>The lambdaORM.yaml of a schema and its version.</summary>
    public Task<SchemaFile> ReadSchemaAsync(string schema, CancellationToken cancel = default) =>
        CallAsync<SchemaFile>("readSchema", HttpMethod.Get, Workspace(schema) + "/schema", null, null, cancel);

    /// <summary>Writes the lambdaORM.yaml of a schema if its version is still ifVersion: its new version.</summary>
    public async Task<string?> WriteSchemaAsync(string schema, string text, string ifVersion, CancellationToken cancel = default)
    {
        var written = await CallAsync<JsonNode?>("writeSchema", HttpMethod.Put, Workspace(schema) + "/schema", new { text, version = ifVersion }, null, cancel).ConfigureAwait(false);
        return written?["version"]?.GetValue<string>();
    }

    /// <summary>The variables of a schema: their names, whether they have a value, where it comes from.</summary>
    public Task<JsonNode?> VariablesAsync(string schema, CancellationToken cancel = default) =>
        CallAsync<JsonNode?>("variables", HttpMethod.Get, Workspace(schema) + "/variables", null, null, cancel);

    // ─── commands and jobs ──────────────────────────────────────────────────────────────────────────────────────────

    /// <summary>What a command would do: the sentences, the rows, the diff of the lambdaORM.yaml…, and its previewId.</summary>
    public Task<JsonObject> PreviewAsync(string schema, string command, CommandRequest? request = null, CancellationToken cancel = default) =>
        CallAsync<JsonObject>("preview", HttpMethod.Post, $"{Workspace(schema)}/commands/{Uri.EscapeDataString(command)}/preview", request ?? new CommandRequest(), null, cancel);

    /// <summary>Starts a command: the job started (version answers at once: its Result is the answer).</summary>
    public async Task<Job> RunAsync(string schema, string command, RunRequest? request = null, CancellationToken cancel = default)
    {
        var answer = await CallAsync<JsonNode?>("run", HttpMethod.Post, $"{Workspace(schema)}/commands/{Uri.EscapeDataString(command)}", request ?? new RunRequest(), null, cancel).ConfigureAwait(false);
        if (answer is JsonObject o && o["id"] is not null && o["status"] is not null)
            return answer.Deserialize<Job>(GatewayClient.Json)!;
        return new Job { Schema = schema, Command = command, Status = "done", Result = answer };
    }

    /// <summary>The jobs of a schema, the newest first (without their result).</summary>
    public Task<List<Job>> JobsAsync(string schema, CancellationToken cancel = default) =>
        CallAsync<List<Job>>("jobs", HttpMethod.Get, Workspace(schema) + "/jobs", null, null, cancel);

    /// <summary>One job, with its result.</summary>
    public Task<Job> JobAsync(string schema, string id, CancellationToken cancel = default) =>
        CallAsync<Job>("job", HttpMethod.Get, $"{Workspace(schema)}/jobs/{Uri.EscapeDataString(id)}", null, null, cancel);

    /// <summary>Asks for a job until it finishes: every interval, 500 ms by default.</summary>
    public async Task<Job> WaitJobAsync(string schema, string id, TimeSpan? interval = null, CancellationToken cancel = default)
    {
        while (true)
        {
            var job = await JobAsync(schema, id, cancel).ConfigureAwait(false);
            if (!job.Running) return job;
            await Task.Delay(interval ?? TimeSpan.FromMilliseconds(500), cancel).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// A command from its preview to its result: the preview (for those that have one), the run and the wait for its
    /// job. A job that failed is a <see cref="GatewayException"/> with its status and message.
    /// </summary>
    public async Task<Job> CommandAsync(string schema, string command, CommandRequest? request = null, RunRequest? run = null, CancellationToken cancel = default)
    {
        request ??= new CommandRequest();
        run ??= new RunRequest();
        if (Previewed.Contains(command))
        {
            var preview = await PreviewAsync(schema, command, request, cancel).ConfigureAwait(false);
            run = run with { PreviewId = preview["previewId"]?.GetValue<string>() };
        }
        else
        {
            run = run with { Stage = request.Stage, Source = request.Source, Entities = request.Entities };
        }
        var job = await RunAsync(schema, command, run, cancel).ConfigureAwait(false);
        if (job.Running) job = await WaitJobAsync(schema, job.Id, null, cancel).ConfigureAwait(false);
        if (job.Status == "failed")
        {
            var status = job.Error?.Status ?? 0;
            throw new GatewayException(ErrorCodes.Of(status, null), job.Error?.Message ?? $"{command} failed")
            {
                Name = job.Error?.Name,
                Status = status,
                Transport = DataGateway.Transport.Http,
                Operation = command,
            };
        }
        return job;
    }

    // ─── code and structure ─────────────────────────────────────────────────────────────────────────────────────────

    /// <summary>The code of the domain of a schema for a language.</summary>
    public Task<Built> BuildAsync(string schema, BuildRequest? request = null, CancellationToken cancel = default) =>
        CallAsync<Built>("build", HttpMethod.Post, Workspace(schema) + "/build", request ?? new BuildRequest(), null, cancel);

    /// <summary>What λORM reads of the databases of a source (null: every source of the stage) in a stage (null: the first).</summary>
    public Task<JsonNode?> StructureAsync(string schema, string? source = null, string? stage = null, CancellationToken cancel = default)
    {
        var route = source is null ? Workspace(schema) + "/structure" : $"{Workspace(schema)}/sources/{Uri.EscapeDataString(source)}/structure";
        if (stage is not null) route += "?stage=" + Uri.EscapeDataString(stage);
        return CallAsync<JsonNode?>("structure", HttpMethod.Get, route, null, null, cancel);
    }

    // ─── the request ────────────────────────────────────────────────────────────────────────────────────────────────

    private async Task<T> CallAsync<T>(string operation, HttpMethod method, string path, object? body, Credential? credential, CancellationToken cancel)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        timeout.CancelAfter(options.Timeout);
        using var request = new HttpRequestMessage(method, baseUrl + path);
        foreach (var (name, value) in options.Headers) request.Headers.TryAddWithoutValidation(name, value);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (body is not null)
            request.Content = new StringContent(JsonSerializer.Serialize(body, GatewayClient.Json), Encoding.UTF8, "application/json");
        if (credential is not null) request.Headers.TryAddWithoutValidation(credential.Header, credential.Value);
        else if (Session is not null) request.Headers.TryAddWithoutValidation(SessionHeader, Session);
        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, timeout.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (!cancel.IsCancellationRequested)
        {
            throw new GatewayException(ErrorCode.Timeout, $"{method} {baseUrl}{path}: no answer in {options.Timeout}") { Transport = DataGateway.Transport.Http, Operation = operation };
        }
        catch (HttpRequestException e)
        {
            throw new GatewayException(ErrorCode.Transport, $"{method} {baseUrl}{path}: {e.Message}", e) { Transport = DataGateway.Transport.Http, Operation = operation };
        }
        using (response)
        {
            var text = await response.Content.ReadAsStringAsync(timeout.Token).ConfigureAwait(false);
            var status = (int)response.StatusCode;
            if (status is >= 200 and < 300)
            {
                if (response.StatusCode == HttpStatusCode.NoContent || string.IsNullOrWhiteSpace(text)) return default!;
                try
                {
                    return JsonSerializer.Deserialize<T>(text, GatewayClient.Json)!;
                }
                catch (JsonException)
                {
                    throw new GatewayException(ErrorCode.Transport, $"{method} {path} answered something that is not JSON") { Transport = DataGateway.Transport.Http, Operation = operation };
                }
            }
            string? name = null, message = null;
            try
            {
                var error = JsonNode.Parse(text);
                name = error?["error"]?.GetValue<string>();
                message = error?["message"]?.GetValue<string>();
            }
            catch (JsonException)
            {
            }
            var code = status switch
            {
                501 => ErrorCode.Unsupported,
                412 => ErrorCode.Conflict,
                428 => ErrorCode.Invalid,
                _ => ErrorCodes.Of(status, null),
            };
            throw new GatewayException(code, message ?? (string.IsNullOrWhiteSpace(text) ? $"{status}" : text.Trim()))
            {
                Name = name,
                Status = status,
                Transport = DataGateway.Transport.Http,
                Operation = operation,
            };
        }
    }

    /// <summary>Lets go of its HttpClient.</summary>
    public void Dispose() => http.Dispose();
}
