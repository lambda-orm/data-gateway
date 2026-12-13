//! The client of the transport management of a gateway: its sessions (the login with a credential gives a token, and
//! every other request carries the token) and its administration (/admin), as the admin clients of Go, C#, Java and
//! Node.
//!
//! ```no_run
//! # async fn f() -> lambdaorm_gateway::Result<()> {
//! use lambdaorm_gateway::admin::{AdminClient, ClientInfo, Credential};
//! let mut admin = AdminClient::new("https://admin.example.com")?;
//! admin.login(Credential::basic("modeler", "secret"), ClientInfo::default()).await?;
//! let me = admin.me().await?;
//! admin.logout().await?;
//! # Ok(()) }
//! ```

use std::time::Duration;

use reqwest::Method;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::connection::{base64, Transport, DEFAULT_TIMEOUT};
use crate::error::{Error, ErrorCode, Result};

/// The header that carries the token of a session
pub const SESSION_HEADER: &str = "X-Data-Gateway-Session";

/// How `login` proves who it is
#[derive(Clone, Debug)]
pub struct Credential {
    header: String,
    value: String,
}

impl Credential {
    /// A user and its password (Authorization: Basic)
    pub fn basic(user: &str, password: &str) -> Credential {
        Credential { header: "Authorization".into(), value: format!("Basic {}", base64(format!("{user}:{password}").as_bytes())) }
    }

    /// An API key, in X-Api-Key or the header given
    pub fn api_key(key: &str, header: Option<&str>) -> Credential {
        Credential { header: header.unwrap_or("X-Api-Key").into(), value: key.into() }
    }

    /// A token (a JWT, or a key the gateway takes as Bearer)
    pub fn bearer(token: &str) -> Credential {
        Credential { header: "Authorization".into(), value: format!("Bearer {token}") }
    }
}

/// What the session tells of who opened it (the IDE lists it): its application, version and kind
#[derive(Clone, Debug, Default, Serialize)]
pub struct ClientInfo {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

/// A session opened by `login`
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Login {
    pub id: String,
    pub token: String,
    pub credential: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub expires_at: String,
    #[serde(default)]
    pub idle_timeout_ms: i64,
}

/// A new workspace: its route, and a template or a schema it copies
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewWorkspace {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub template: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub copy_of: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// A workspace created
#[derive(Clone, Debug, Deserialize)]
pub struct Created {
    pub path: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub status: String,
}

/// The lambdaORM.yaml of a schema and its version (for `write_schema`)
#[derive(Clone, Debug, Deserialize)]
pub struct SchemaFile {
    pub text: String,
    pub version: String,
}

/// One change of one element of the lambdaORM.yaml: op is set, add, remove or rename; at, the path of names of the
/// element
#[derive(Clone, Debug, Default, Serialize)]
pub struct Patch {
    pub op: String,
    pub at: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected: Option<Value>,
}

/// What `build` generates: the language (node, go, csharp, java, kotlin), the model and the repositories (both by
/// default), the view, …
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repositories: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub namespace: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub jpa: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub all_roles: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub write: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub content: bool,
}

/// A file `build` generated
#[derive(Clone, Debug, Deserialize)]
pub struct BuiltFile {
    pub path: String,
    #[serde(default)]
    pub bytes: u64,
    pub written: Option<String>,
    pub content: Option<String>,
}

/// What `build` generated
#[derive(Clone, Debug, Deserialize)]
pub struct Built {
    pub language: String,
    pub base: String,
    pub files: Vec<BuiltFile>,
}

/// The preview of a command, or what a command runs on
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub entities: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub columns: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub names: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table_prefix: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub keep: bool,
}

/// What a command would run, and the id to run exactly that
#[derive(Clone, Debug)]
pub struct Preview {
    pub preview_id: String,
    pub command: String,
    pub stage: String,
    pub expires_at: String,
    /// the whole answer: its sentences, its changes
    pub raw: Value,
}

/// How a command runs: the id of its preview (the ones that change the databases) or its stage, source and entities
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub entities: Vec<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub allow_destructive: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub save: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub functions: Vec<String>,
}

/// The failure of a job
#[derive(Clone, Debug, Deserialize)]
pub struct JobError {
    pub name: String,
    pub message: String,
    #[serde(default)]
    pub status: u16,
}

/// A command that runs (or ran) in the gateway
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub schema: String,
    #[serde(default)]
    pub command: String,
    pub stage: Option<String>,
    pub source: Option<String>,
    #[serde(default)]
    pub entities: Vec<String>,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub credential: String,
    #[serde(default)]
    pub started_at: String,
    pub finished_at: Option<String>,
    pub result: Option<Value>,
    pub error: Option<JobError>,
    pub file: Option<String>,
}

impl Job {
    /// It didn't finish yet
    pub fn running(&self) -> bool {
        self.status == "running"
    }
}

/// The commands that change the databases: they run only what their preview showed
const PREVIEWED: &[&str] = &["push", "drop", "import", "migrate", "seed", "pull", "introspect", "incorporate"];

fn workspace(schema: &str) -> String {
    if schema.is_empty() {
        "/admin/workspaces/~".into()
    } else {
        format!("/admin/workspaces/{}", encode(schema))
    }
}

fn encode(text: &str) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// A connection to the transport management of a gateway; with a session after `login` (or `with_session`)
#[derive(Clone)]
pub struct AdminClient {
    base: String,
    http: reqwest::Client,
    timeout: Duration,
    headers: Vec<(String, String)>,
    session: Option<String>,
}

impl AdminClient {
    /// A client of the management of a gateway: its base URL (`http(s)://host:port[/basePath]`), without a credential
    pub fn new(base_url: &str) -> Result<AdminClient> {
        let invalid = |message: String| Error::new(ErrorCode::Invalid, message).on(Transport::Http);
        let (scheme, rest) = base_url
            .split_once("://")
            .ok_or_else(|| invalid(format!("the URL of management is http(s)://host:port[/basePath], not {base_url}")))?;
        if !matches!(scheme, "http" | "https") || rest.is_empty() || rest.starts_with('/') {
            return Err(invalid(format!("the URL of management is http(s)://host:port[/basePath], not {base_url}")));
        }
        if rest.split('/').next().is_some_and(|host| host.contains('@')) || rest.contains('?') {
            return Err(invalid("a credential is never part of the URL of management".into()));
        }
        Ok(AdminClient {
            base: base_url.trim_end_matches('/').to_owned(),
            http: reqwest::Client::new(),
            timeout: DEFAULT_TIMEOUT,
            headers: Vec::new(),
            session: None,
        })
    }

    /// Uses a session already open: its token
    pub fn with_session(mut self, token: &str) -> AdminClient {
        self.session = Some(token.to_owned());
        self
    }

    /// How long each request can take (default 30 s)
    pub fn with_timeout(mut self, timeout: Duration) -> AdminClient {
        self.timeout = timeout;
        self
    }

    /// Adds a header to every request
    pub fn with_header(mut self, name: &str, value: &str) -> AdminClient {
        self.headers.push((name.to_owned(), value.to_owned()));
        self
    }

    /// The token of the session of the client (None before `login`)
    pub fn session(&self) -> Option<&str> {
        self.session.as_deref()
    }

    /// Opens a session with a credential; the client keeps its token for the requests that follow
    pub async fn login(&mut self, credential: Credential, info: ClientInfo) -> Result<Login> {
        let login: Login = self.request("login", Method::POST, "/sessions", Some(json!({ "client": info })), Some(&credential)).await?;
        self.session = Some(login.token.clone());
        Ok(login)
    }

    /// Closes the session of the client
    pub async fn logout(&mut self) -> Result<()> {
        self.request::<Value>("logout", Method::DELETE, "/sessions/current", None, None).await?;
        self.session = None;
        Ok(())
    }

    /// The session of the client as the gateway lists it
    pub async fn current(&self) -> Result<Value> {
        self.request("session", Method::GET, "/sessions/current", None, None).await
    }

    /// The sessions of the credential of the client; all, every credential's (the action session.admin)
    pub async fn sessions(&self, all: bool) -> Result<Value> {
        let path = if all { "/sessions?all=true" } else { "/sessions" };
        self.request("sessions", Method::GET, path, None, None).await
    }

    /// Ends a session by its id: one of its own credential, or any with session.admin
    pub async fn revoke(&self, id: &str) -> Result<()> {
        self.request::<Value>("revoke", Method::DELETE, &format!("/sessions/{}", encode(id)), None, None).await.map(|_| ())
    }

    /// Ends every session of a credential (but the client's own with `except_current`): how many
    pub async fn revoke_credential(&self, credential: &str, except_current: bool) -> Result<u64> {
        let mut path = format!("/sessions?credential={}", encode(credential));
        if except_current {
            path.push_str("&except=current");
        }
        let answer: Value = self.request("revoke", Method::DELETE, &path, None, None).await?;
        Ok(answer["revoked"].as_u64().unwrap_or(0))
    }

    /// Who the session is: its user, its roles of the administration and, by schema, its role, stages and actions
    pub async fn me(&self) -> Result<Value> {
        self.request("me", Method::GET, "/admin/me", None, None).await
    }

    /// The schemas of the gateway (their workspaces) the credential can see
    pub async fn workspaces(&self) -> Result<Value> {
        self.request("workspaces", Method::GET, "/admin/workspaces", None, None).await
    }

    /// A new workspace, served at once (schema.admin)
    pub async fn create_workspace(&self, workspace: &NewWorkspace) -> Result<Created> {
        self.request("createWorkspace", Method::POST, "/admin/workspaces", Some(json!(workspace)), None).await
    }

    /// Stops a schema and moves its workspace to .trash (confirm: its route again): where it went
    pub async fn remove_workspace(&self, schema: &str, confirm: &str) -> Result<String> {
        let path = format!("{}?confirm={}", workspace(schema), encode(confirm));
        let removed: Value = self.request("removeWorkspace", Method::DELETE, &path, None, None).await?;
        Ok(removed["trash"].as_str().unwrap_or_default().to_owned())
    }

    /// The lambdaORM.yaml of a schema ("": the one at the root) and its version
    pub async fn read_schema(&self, schema: &str) -> Result<SchemaFile> {
        self.request("readSchema", Method::GET, &format!("{}/schema", workspace(schema)), None, None).await
    }

    /// Writes the lambdaORM.yaml of a schema if it is still `if_version`: its new version
    pub async fn write_schema(&self, schema: &str, text: &str, if_version: &str) -> Result<String> {
        let body = json!({ "text": text, "version": if_version });
        let written: Value = self.request("writeSchema", Method::PUT, &format!("{}/schema", workspace(schema)), Some(body), None).await?;
        Ok(written["version"].as_str().unwrap_or_default().to_owned())
    }

    /// Validates a lambdaORM.yaml without writing it
    pub async fn validate(&self, text: &str) -> Result<Value> {
        self.request("validate", Method::POST, "/admin/validate", Some(json!({ "text": text })), None).await
    }

    /// One change of one element of the lambdaORM.yaml
    pub async fn patch_schema(&self, schema: &str, patch: &Patch) -> Result<Value> {
        self.request("patchSchema", Method::PATCH, &format!("{}/schema", workspace(schema)), Some(json!(patch)), None).await
    }

    /// Where an element of the schema is referred to
    pub async fn references(&self, schema: &str, at: &[&str]) -> Result<Value> {
        self.request("references", Method::POST, &format!("{}/references", workspace(schema)), Some(json!({ "at": at })), None).await
    }

    /// The variables of the .env of a schema (their names, never their values)
    pub async fn variables(&self, schema: &str) -> Result<Value> {
        self.request("variables", Method::GET, &format!("{}/variables", workspace(schema)), None, None).await
    }

    /// Sets and removes variables of the .env of a schema, and reloads it
    pub async fn set_variables(&self, schema: &str, set: &[(&str, &str)], remove: &[&str]) -> Result<Value> {
        let set: serde_json::Map<String, Value> = set.iter().map(|(k, v)| ((*k).to_owned(), json!(v))).collect();
        let body = json!({ "set": set, "remove": remove });
        self.request("setVariables", Method::PUT, &format!("{}/variables", workspace(schema)), Some(body), None).await
    }

    /// Generates the code of the domain of a schema (the action sourceCode.write)
    pub async fn build(&self, schema: &str, request: &BuildRequest) -> Result<Built> {
        self.request("build", Method::POST, &format!("{}/build", workspace(schema)), Some(json!(request)), None).await
    }

    /// What λORM reads of the databases of a source (None: every source of the stage) in a stage (None: the first)
    pub async fn structure(&self, schema: &str, source: Option<&str>, stage: Option<&str>) -> Result<Value> {
        let mut path = match source {
            Some(source) => format!("{}/sources/{}/structure", workspace(schema), encode(source)),
            None => format!("{}/structure", workspace(schema)),
        };
        if let Some(stage) = stage {
            path.push_str(&format!("?stage={}", encode(stage)));
        }
        self.request("structure", Method::GET, &path, None, None).await
    }

    /// The commands of a schema and what the credential can run
    pub async fn commands(&self, schema: &str) -> Result<Value> {
        self.request("commands", Method::GET, &format!("{}/commands", workspace(schema)), None, None).await
    }

    /// What a command that changes the databases would run, and the id to run exactly that
    pub async fn preview(&self, schema: &str, command: &str, request: &CommandRequest) -> Result<Preview> {
        let path = format!("{}/commands/{}/preview", workspace(schema), encode(command));
        let raw: Value = self.request("preview", Method::POST, &path, Some(json!(request)), None).await?;
        let text = |key: &str| raw[key].as_str().unwrap_or_default().to_owned();
        Ok(Preview { preview_id: text("previewId"), command: text("command"), stage: text("stage"), expires_at: text("expiresAt"), raw })
    }

    /// Runs a command: its job (one that answers at once is a job already done, its answer the result)
    pub async fn run(&self, schema: &str, command: &str, request: &RunRequest) -> Result<Job> {
        let path = format!("{}/commands/{}", workspace(schema), encode(command));
        let raw: Value = self.request("run", Method::POST, &path, Some(json!(request)), None).await?;
        match serde_json::from_value::<Job>(raw.clone()) {
            Ok(job) if !job.id.is_empty() => Ok(job),
            _ => Ok(Job { schema: schema.into(), command: command.into(), status: "done".into(), result: Some(raw), ..Default::default() }),
        }
    }

    /// The jobs of the commands of a schema
    pub async fn jobs(&self, schema: &str) -> Result<Vec<Job>> {
        self.request("jobs", Method::GET, &format!("{}/jobs", workspace(schema)), None, None).await
    }

    /// One job of a command
    pub async fn job(&self, schema: &str, id: &str) -> Result<Job> {
        self.request("job", Method::GET, &format!("{}/jobs/{}", workspace(schema), encode(id)), None, None).await
    }

    /// Waits until a job finishes, asking every `interval` (None: 500 ms)
    pub async fn wait_job(&self, schema: &str, id: &str, interval: Option<Duration>) -> Result<Job> {
        loop {
            let job = self.job(schema, id).await?;
            if !job.running() {
                return Ok(job);
            }
            tokio::time::sleep(interval.unwrap_or(Duration::from_millis(500))).await;
        }
    }

    /// A command as dgw runs it: its preview first when it changes the databases, then the run, then its job until
    /// it finishes; a failed job is an error
    pub async fn command(&self, schema: &str, command: &str, request: &CommandRequest, mut run: RunRequest) -> Result<Job> {
        if PREVIEWED.contains(&command) {
            run.preview_id = Some(self.preview(schema, command, request).await?.preview_id);
        } else {
            run.stage = request.stage.clone();
            run.source = request.source.clone();
            run.entities = request.entities.clone();
        }
        let mut job = self.run(schema, command, &run).await?;
        if job.running() {
            job = self.wait_job(schema, &job.id, None).await?;
        }
        if job.status == "failed" {
            let mut e = Error::new(ErrorCode::Internal, format!("{command} failed")).on(Transport::Http);
            e.operation = Some(command.to_owned());
            if let Some(failure) = &job.error {
                e.code = ErrorCode::of(failure.status, None);
                e.name = Some(failure.name.clone());
                e.status = failure.status;
                e.message = failure.message.clone();
            }
            return Err(e);
        }
        Ok(job)
    }

    /// A request of management with the session (a path under the base, /admin/…), for the routes this client has
    /// no method for yet
    pub async fn send<T: DeserializeOwned>(&self, method: Method, path: &str, body: Option<Value>) -> Result<T> {
        let operation = format!("{method} {path}");
        self.request(&operation, method, path, body, None).await
    }

    async fn request<T: DeserializeOwned>(
        &self,
        operation: &str,
        method: Method,
        path: &str,
        body: Option<Value>,
        credential: Option<&Credential>,
    ) -> Result<T> {
        let failed = |code: ErrorCode, message: String| {
            let mut e = Error::new(code, message).on(Transport::Http);
            e.operation = Some(operation.to_owned());
            e
        };
        let url = format!("{}{path}", self.base);
        let mut request = self.http.request(method.clone(), &url).timeout(self.timeout).header("Accept", "application/json");
        for (name, value) in &self.headers {
            request = request.header(name, value);
        }
        match (credential, &self.session) {
            (Some(c), _) => request = request.header(&c.header, &c.value),
            (None, Some(token)) => request = request.header(SESSION_HEADER, token),
            _ => {}
        }
        if let Some(body) = body {
            request = request.header("Content-Type", "application/json").body(body.to_string());
        }
        let response = request.send().await.map_err(|e| {
            let code = if e.is_timeout() { ErrorCode::Timeout } else { ErrorCode::Transport };
            failed(code, format!("{method} {url}: {e}"))
        })?;
        let status = response.status().as_u16();
        let text = response.text().await.map_err(|e| failed(ErrorCode::Transport, e.to_string()))?;
        if (200..300).contains(&status) {
            let trimmed = text.trim();
            let value = if status == 204 || trimmed.is_empty() { "null" } else { trimmed };
            return serde_json::from_str(value)
                .map_err(|_| failed(ErrorCode::Transport, format!("{method} {path} answered something that is not what was expected")));
        }
        let payload: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        let message = payload["message"].as_str().map(str::to_owned).filter(|m| !m.is_empty()).unwrap_or_else(|| {
            if text.trim().is_empty() {
                format!("status {status}")
            } else {
                text.trim().to_owned()
            }
        });
        let mut e = failed(ErrorCode::of(status, None), message);
        if status == 501 {
            // a route this gateway doesn't have yet
            e.code = ErrorCode::Unsupported;
        }
        e.status = status;
        e.name = payload["error"].as_str().map(str::to_owned);
        Err(e)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_url_and_the_credentials() {
        assert!(AdminClient::new("http://gw:9292").is_ok());
        assert!(AdminClient::new("https://gw/base/").is_ok());
        for bad in ["gw:9292", "ftp://gw", "http://user:pw@gw", "http://gw?key=1", "http://"] {
            assert!(AdminClient::new(bad).is_err(), "{bad}");
        }
        assert_eq!(Credential::basic("ana", "pw").value, "Basic YW5hOnB3");
        assert_eq!(Credential::api_key("k", None).header, "X-Api-Key");
        assert_eq!(Credential::bearer("t").value, "Bearer t");
        assert_eq!(workspace(""), "/admin/workspaces/~");
        assert_eq!(workspace("iot/v1"), "/admin/workspaces/iot%2Fv1");
    }
}
