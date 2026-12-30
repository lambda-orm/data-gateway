//! The configuration of the gateway: the same `data-gateway.config.yaml` as `@lambdaorm/data-gateway-node`
//! (orig: `domain/config/dataGatewayConfig.ts`, `domain/config/configReader.ts`). What data-gateway doesn't do yet
//! is read and reported as a warning, never silently ignored.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What the gateway adds to a role of λORM of a schema (`orm.schemas[].authorization.roles`): its stages and its actions.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct RoleConfig {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stages: Vec<String>,
    pub actions: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_rows: Option<u64>,
    /// the rows a read brings, with those of all its includes
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_total_rows: Option<u64>,
    /// the most bytes of an answer, as JSON
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "size_limit")]
    pub max_bytes: Option<u64>,
    /// of each user with the role
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "queries_limit")]
    pub max_queries_per_minute: Option<u64>,
    /// the most time of a query, in ms
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "time_limit")]
    pub timeout: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval: Option<String>,
}

/// each query of the last minute of a user is kept to count them
const QUERIES_PER_MINUTE_MAX: u64 = 100_000;

/// A limit of a role as it is written: a size, an amount of queries or a time; or what it must be
pub type ReadLimit = fn(&Value) -> Result<u64, String>;

pub fn read_size_limit(value: &Value) -> Result<u64, String> {
    parse_size(value)
        .map(|n| n as u64)
        .filter(|n| *n >= 1)
        .ok_or_else(|| "a size, 1 byte or more (bytes, or 512KB, 1MB)".into())
}

pub fn read_queries_limit(value: &Value) -> Result<u64, String> {
    value
        .as_u64()
        .or_else(|| value.as_str().and_then(|s| s.trim().parse().ok()))
        .filter(|n| (1..=QUERIES_PER_MINUTE_MAX).contains(n))
        .ok_or_else(|| format!("an integer from 1 to {QUERIES_PER_MINUTE_MAX}"))
}

pub fn read_time_limit(value: &Value) -> Result<u64, String> {
    parse_duration(value)
        .filter(|n| *n >= 1)
        .ok_or_else(|| "a duration, 1 ms or more (ms, or 500ms, 10s, 1m)".into())
}

fn limit<'de, D: serde::Deserializer<'de>>(from: D, key: &str, read: ReadLimit) -> Result<Option<u64>, D::Error> {
    let value = Value::deserialize(from)?;
    if value.is_null() {
        return Ok(None);
    }
    read(&value)
        .map(Some)
        .map_err(|what| serde::de::Error::custom(format!("{key} of a role must be {what}")))
}

fn size_limit<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Option<u64>, D::Error> {
    limit(from, "maxBytes", read_size_limit)
}

fn queries_limit<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Option<u64>, D::Error> {
    limit(from, "maxQueriesPerMinute", read_queries_limit)
}

fn time_limit<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Option<u64>, D::Error> {
    limit(from, "timeout", read_time_limit)
}

/// A role of the administration: the actions of the gateway.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct AdminRoleConfig {
    pub actions: Vec<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct UserKeyConfig {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    /// sha256 of the value, base64url
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hash: Option<String>,
}

/// A user: its roles (`<schema>.<view>.<role>` and those of the administration), its context and its secrets.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct UserConfig {
    pub roles: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context: Option<serde_json::Map<String, Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub keys: Vec<UserKeyConfig>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct AuthorizationConfig {
    pub roles: BTreeMap<String, AdminRoleConfig>,
    pub users: BTreeMap<String, UserConfig>,
    /// the users of the AI agents and the role agent_admin (domain/agents.rs): true by default
    pub agents: Option<bool>,
    /// the keys of the users of the agents, from DATA_GATEWAY_AGENT_<ROLE>_KEY: by user
    #[serde(skip)]
    pub agent_keys: BTreeMap<String, String>,
}

/// `none`, or `local` with its type (`apikey`, `bearer`, `basic`); `methods`, several in order.
#[derive(Clone, Debug, Deserialize)]
#[serde(default, from = "AuthenticationRaw")]
pub struct AuthenticationConfig {
    pub adapter: String,
    pub kind: Option<String>,
    pub header: Option<String>,
    pub methods: Vec<AuthenticationConfig>,
    pub jwt: Option<Value>,
}

/// An authentication as the YAML writes it: without `adapter`, a list of `methods` is `methods` (as the documentation
/// and @lambdaorm/data-gateway-node write it), and nothing is `none`
#[derive(Default, Deserialize)]
#[serde(default)]
struct AuthenticationRaw {
    adapter: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    header: Option<String>,
    methods: Vec<AuthenticationConfig>,
    jwt: Option<Value>,
    /// the fields of `adapter: jwt` written next to it (issuer, audience…), as data-gateway-node reads them
    #[serde(flatten)]
    rest: serde_json::Map<String, Value>,
}

impl From<AuthenticationRaw> for AuthenticationConfig {
    fn from(raw: AuthenticationRaw) -> Self {
        let adapter_is_jwt = raw.adapter.as_deref() == Some("jwt");
        let adapter = raw.adapter.unwrap_or_else(|| {
            if raw.methods.is_empty() {
                "none".into()
            } else {
                "methods".into()
            }
        });
        AuthenticationConfig {
            adapter,
            kind: raw.kind,
            header: raw.header,
            methods: raw.methods,
            jwt: raw
                .jwt
                .or_else(|| (adapter_is_jwt && !raw.rest.is_empty()).then_some(Value::Object(raw.rest))),
        }
    }
}

impl AuthenticationConfig {
    /// Lets in who brings no credential: `none`, or `methods` with `none` among them
    pub fn admits_anonymous(&self) -> bool {
        match self.adapter.as_str() {
            "none" => true,
            "methods" => self.methods.iter().any(AuthenticationConfig::admits_anonymous),
            _ => false,
        }
    }
}

impl Default for AuthenticationConfig {
    fn default() -> Self {
        AuthenticationConfig {
            adapter: "none".into(),
            kind: None,
            header: None,
            methods: Vec::new(),
            jwt: None,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ScriptsConfig {
    pub enabled: bool,
    pub max_length: usize,
    pub timeout_ms: u64,
    pub max_iterations: u64,
}

impl Default for ScriptsConfig {
    fn default() -> Self {
        ScriptsConfig {
            enabled: false,
            max_length: 20_000,
            timeout_ms: 30_000,
            max_iterations: 100_000,
        }
    }
}

/// The interactive transactions (G1): off by default; on, a role needs the action `transaction` too (they hold
/// connections and locks of the database between requests)
#[derive(Clone, Debug)]
pub struct TransactionsConfig {
    pub enabled: bool,
    /// without a request, it is rolled back
    pub idle_timeout_ms: u64,
    /// its whole life: then it is rolled back
    pub max_lifetime_ms: u64,
    /// open at once by a credential
    pub max_per_credential: usize,
    /// open at once in the schema
    pub max_total: usize,
}

impl Default for TransactionsConfig {
    fn default() -> Self {
        TransactionsConfig {
            enabled: false,
            idle_timeout_ms: 30_000,
            max_lifetime_ms: 300_000,
            max_per_credential: 5,
            max_total: 100,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ScriptsOverride {
    pub enabled: Option<bool>,
    pub max_length: Option<usize>,
    pub timeout_ms: Option<u64>,
    pub max_iterations: Option<u64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct SchemaAuthorizationConfig {
    pub roles: BTreeMap<String, RoleConfig>,
    pub context: BTreeMap<String, Value>,
    /// the roles of the AI agents in this schema (agents.<role>, domain/agents.rs): true by default
    pub agents: Option<bool>,
}

/// A schema to serve (`orm.schemas[]`): its route, its workspace (none: it adjusts a discovered one) and what it
/// overrides.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SchemaConfig {
    pub path: String,
    pub workspace: Option<String>,
    pub transports: Option<Vec<String>>,
    pub authentication: Option<AuthenticationConfig>,
    pub view: Option<String>,
    pub stage: Option<String>,
    pub authorization: Option<SchemaAuthorizationConfig>,
    pub env: BTreeMap<String, String>,
    pub scripts: Option<ScriptsOverride>,
    pub mcp: Option<McpOverride>,
    /// its files (docs/FILES_AND_PANELS.md): replace the global ones
    pub files: Option<Value>,
    #[serde(flatten)]
    pub other: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct McpOverride {
    pub max_rows: Option<u64>,
    pub free_queries: Option<bool>,
    pub tools: Option<ToolFilter>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct OrmConfig {
    pub workspace_path: Option<String>,
    pub schemas: Vec<SchemaConfig>,
}

/// A transport: on only when it has a port.
#[derive(Clone, Debug)]
pub struct TransportConfig {
    pub port: u16,
    pub host: String,
    pub base_path: String,
    /// where who is outside reaches it, its base path included (`https://api.example.com/data`): `/transports` tells it
    pub public_url: Option<String>,
    pub authentication: Option<AuthenticationConfig>,
    pub max_connections: usize,
    /// mcpHttp: Streamable HTTP with sessions
    pub stateful: bool,
    /// mcpHttp: also the HTTP+SSE of MCP 2024-11-05 (`GET {schema}/sse`, `POST {schema}/messages`)
    pub legacy_sse: bool,
}

#[derive(Clone, Debug)]
pub struct SessionsConfig {
    pub idle_timeout_ms: u64,
    pub max_lifetime_ms: u64,
    pub max_per_credential: usize,
    /// `sessions.store: memory`: in this replica only, even with a state (`auto`, the default: in the state)
    pub memory: bool,
}

/// Where the gateway keeps its state (docs/GATEWAY_STATE.md): `state.source`. Without it, SQLite in
/// `<orm.workspacePath>/.data-gateway/state.sqlite`; without a workspacePath, memory.
#[derive(Clone, Debug, Default)]
pub struct StateConfig {
    pub source: Option<StateSource>,
    /// how often a replica reads again the users and the roles of the state (ms; 30 s by default)
    pub refresh_ms: u64,
}

#[derive(Clone, Debug)]
pub struct StateSource {
    /// as λORM names it: SQLjs (SQLite is taken as SQLjs), PostgreSQL, MySQL, MariaDB, SqlServer, Oracle
    pub dialect: String,
    /// a URL, a file (SQLite) or the object of its driver
    pub connection: Value,
}

/// The dialects the state can be on (MongoDB is not: the state is relational)
const STATE_DIALECTS: &[&str] = &["SQLjs", "PostgreSQL", "MySQL", "MariaDB", "SqlServer", "Oracle"];

#[derive(Clone, Debug, Default)]
pub struct TransportsConfig {
    pub http: Option<TransportConfig>,
    pub web_socket: Option<TransportConfig>,
    pub mcp_http: Option<TransportConfig>,
    pub mcp_web_socket: Option<TransportConfig>,
    pub management: Option<(TransportConfig, SessionsConfig)>,
}

impl TransportsConfig {
    /// The authentication each transport says, by its name as the configuration names it
    pub fn authentications(&self) -> Vec<(&'static str, &AuthenticationConfig)> {
        [
            ("http", self.http.as_ref()),
            ("webSocket", self.web_socket.as_ref()),
            ("mcpHttp", self.mcp_http.as_ref()),
            ("mcpWebSocket", self.mcp_web_socket.as_ref()),
            ("management", self.management.as_ref().map(|(t, _)| t)),
        ]
        .into_iter()
        .filter_map(|(name, t)| t.and_then(|t| t.authentication.as_ref()).map(|a| (name, a)))
        .collect()
    }

    /// The names of the transports with a port, as the configuration names them
    pub fn names(&self) -> Vec<&'static str> {
        let mut names = Vec::new();
        if self.http.is_some() {
            names.push("http");
        }
        if self.web_socket.is_some() {
            names.push("webSocket");
        }
        if self.mcp_http.is_some() {
            names.push("mcpHttp");
        }
        if self.mcp_web_socket.is_some() {
            names.push("mcpWebSocket");
        }
        if self.management.is_some() {
            names.push("management");
        }
        names
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct ToolFilter {
    pub include: Vec<String>,
    pub exclude: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct McpConfig {
    pub name: String,
    pub tools: ToolFilter,
    pub max_rows: u64,
    pub free_queries: bool,
    /// the tools of the MCP of management that write (the schema, the variables, the workspaces, the commands): off
    /// by default, an agent proposes a change and a person applies it (`mcp.adminWrites`)
    pub admin_writes: bool,
    /// the tools of work of the MCP of a schema that write (its workbench, its model, its projects, the commands on
    /// its databases; docs/AI_MCP_TOOL_WORK.md): off by default (`mcp.workWrites`)
    pub work_writes: bool,
}

#[derive(Clone, Debug)]
pub struct ServerConfig {
    pub timeout_ms: u64,
    pub request_body_size: usize,
    pub max_concurrent: usize,
}

#[derive(Clone, Debug)]
pub struct AdminConfig {
    pub allow_anonymous: bool,
    pub max_file_bytes: usize,
}

/// Where a person sees the traces of this gateway (`observability.explore`): told at GET /observability of management.
#[derive(Clone, Debug)]
pub struct Config {
    pub orm: OrmConfig,
    pub authorization: AuthorizationConfig,
    pub authentication: AuthenticationConfig,
    pub transports: TransportsConfig,
    pub scripts: ScriptsConfig,
    pub transactions: TransactionsConfig,
    pub server: ServerConfig,
    pub mcp: McpConfig,
    pub admin: AdminConfig,
    pub state: StateConfig,
    pub log_level: String,
    /// `logger.format`: `text` (a line on stderr, as before) or `json` (the log data model of OpenTelemetry on stdout)
    pub log_format: String,
    pub audit: bool,
    /// `audit.includeData`: the `data` of each audited operation in its entry (it may have personal data)
    pub audit_include_data: bool,
    pub explore: Option<Value>,
    /// the section `observability` as written (its `OTEL_*` variables win when it is resolved)
    pub observability: Option<Value>,
    /// the files of some properties (docs/FILES_AND_PANELS.md), of the schemas without their own
    pub files: super::files::FilesConfig,
}

/// The configuration read, with its problems (it doesn't start) and its warnings (what is ignored).
#[derive(Debug)]
pub struct ReadConfig {
    pub config: Config,
    pub issues: Vec<String>,
    pub warnings: Vec<String>,
}

/// The sections of `@lambdaorm/data-gateway-node` that data-gateway doesn't do yet: they are read and warned about.
const PENDING_SECTIONS: &[&str] = &["cluster", "cache", "outbox", "queue", "runtime", "rateLimit", "metrics"];

/// The variables of the configuration, as the Node gateway resolves them (orig: `envResolver.ts`): a whole `$VAR` or
/// `${VAR}` is its value, and when it isn't defined the key is removed (it takes its default, or the transport isn't
/// exposed); `${VAR}` inside a longer text is interpolated, and one not defined removes the whole value; any other `$`
/// stays (secrets may have it).
pub fn solve_env(value: &mut Value, env: &dyn Fn(&str) -> Option<String>) {
    if let Some(resolved) = resolve(value, env) {
        *value = resolved;
    } else {
        *value = Value::Null;
    }
}

fn is_name(text: &str) -> bool {
    let mut chars = text.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn resolve(value: &Value, env: &dyn Fn(&str) -> Option<String>) -> Option<Value> {
    match value {
        Value::String(text) => {
            let trimmed = text.trim();
            let whole = trimmed
                .strip_prefix("${")
                .and_then(|t| t.strip_suffix('}'))
                .or_else(|| trimmed.strip_prefix('$'))
                .filter(|name| is_name(name));
            if let Some(name) = whole {
                return env(name).map(Value::String);
            }
            interpolate(text, env).map(Value::String)
        }
        Value::Array(items) => Some(Value::Array(
            items.iter().map(|v| resolve(v, env).unwrap_or(Value::Null)).collect(),
        )),
        Value::Object(map) => Some(Value::Object(
            map.iter()
                .filter_map(|(k, v)| resolve(v, env).map(|v| (k.clone(), v)))
                .collect(),
        )),
        other => Some(other.clone()),
    }
}

/// `${VAR}` inside a text; none when one isn't defined
fn interpolate(text: &str, env: &dyn Fn(&str) -> Option<String>) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("${") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        match after.find('}').filter(|end| is_name(&after[..*end])) {
            Some(end) => {
                out.push_str(&env(&after[..end])?);
                rest = &after[end + 1..];
            }
            None => {
                out.push_str("${");
                rest = after;
            }
        }
    }
    out.push_str(rest);
    Some(out)
}

/// A duration as the configuration writes it: ms as a number, or `500ms`, `30s`, `30m`, `12h`, `7d`.
pub fn parse_duration(value: &Value) -> Option<u64> {
    match value {
        Value::Number(n) => n.as_u64(),
        Value::String(text) => {
            let text = text.trim();
            let split = text
                .find(|c: char| !c.is_ascii_digit() && c != '.')
                .unwrap_or(text.len());
            let (number, unit) = text.split_at(split);
            let number: f64 = number.parse().ok()?;
            let factor = match unit.trim() {
                "" | "ms" => 1.0,
                "s" => 1000.0,
                "m" => 60_000.0,
                "h" => 3_600_000.0,
                "d" => 86_400_000.0,
                _ => return None,
            };
            Some((number * factor) as u64)
        }
        _ => None,
    }
}

/// A size: bytes as a number, or `14MB`, `512kb`, `1gb`.
pub fn parse_size(value: &Value) -> Option<usize> {
    match value {
        Value::Number(n) => n.as_u64().map(|n| n as usize),
        Value::String(text) => {
            let text = text.trim().to_ascii_lowercase();
            let split = text
                .find(|c: char| !c.is_ascii_digit() && c != '.')
                .unwrap_or(text.len());
            let (number, unit) = text.split_at(split);
            let number: f64 = number.parse().ok()?;
            let factor = match unit.trim() {
                "" | "b" => 1.0,
                "kb" | "k" => 1024.0,
                "mb" | "m" => 1024.0 * 1024.0,
                "gb" | "g" => 1024.0 * 1024.0 * 1024.0,
                _ => return None,
            };
            Some((number * factor) as usize)
        }
        _ => None,
    }
}

struct Reader {
    issues: Vec<String>,
    warnings: Vec<String>,
}

impl Reader {
    fn parse<T: serde::de::DeserializeOwned + Default>(&mut self, value: Option<&Value>, key: &str) -> T {
        match value {
            None | Some(Value::Null) => T::default(),
            Some(v) => serde_json::from_value(v.clone()).unwrap_or_else(|e| {
                self.issues.push(format!("{key}: {e}"));
                T::default()
            }),
        }
    }

    fn duration(&mut self, value: Option<&Value>, default: u64, key: &str) -> u64 {
        match value {
            None | Some(Value::Null) => default,
            Some(v) => parse_duration(v).unwrap_or_else(|| {
                self.issues.push(format!("{key}: a duration (ms, or 30s, 5m, 12h)"));
                default
            }),
        }
    }

    fn transport(&mut self, raw: &Value, key: &str) -> Option<TransportConfig> {
        let section = raw.as_object()?;
        let port = match section.get("port") {
            // a port from a variable that isn't defined: the transport is not exposed
            None | Some(Value::Null) => return None,
            Some(Value::String(s)) if s.trim().is_empty() => return None,
            Some(Value::Number(n)) => n.as_u64().and_then(|p| u16::try_from(p).ok()),
            Some(Value::String(s)) => s.trim().parse::<u16>().ok(),
            _ => None,
        }
        .filter(|p| *p > 0);
        let Some(port) = port else {
            self.issues.push(format!(
                "transports.{key}.port \"{}\" is not an integer between 1 and 65535",
                section
                    .get("port")
                    .map(|p| p.to_string().trim_matches('"').to_owned())
                    .unwrap_or_default()
            ));
            return None;
        };
        let text = |name: &str, default: &str| {
            section
                .get(name)
                .and_then(Value::as_str)
                .map_or_else(|| default.to_owned(), str::to_owned)
        };
        let base_path = text("basePath", "").trim_end_matches('/').to_owned();
        let base_path = if base_path.is_empty() || base_path.starts_with('/') {
            base_path
        } else {
            format!("/{base_path}")
        };
        let public_url = text("publicUrl", "").trim().trim_end_matches('/').to_owned();
        let public_url = (!public_url.is_empty()).then_some(public_url);
        if public_url.as_deref().is_some_and(|url| !is_public_url(url)) {
            self.issues.push(format!(
                "transports.{key}.publicUrl must be a URL (http, https, ws or wss) without a user, a query or a fragment"
            ));
        }
        let authentication = section
            .get("authentication")
            .map(|a| self.parse::<AuthenticationConfig>(Some(a), &format!("transports.{key}.authentication")));
        Some(TransportConfig {
            port,
            host: text("host", "0.0.0.0"),
            base_path,
            public_url,
            authentication,
            max_connections: section
                .get("maxConnections")
                .and_then(Value::as_u64)
                .map_or(1000, |n| n as usize),
            stateful: section.get("stateful").and_then(Value::as_bool).unwrap_or(false),
            legacy_sse: section.get("legacySse").and_then(Value::as_bool).unwrap_or(false),
        })
    }
}

fn is_public_url(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https" | "ws" | "wss")
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
            && u.query().is_none()
            && u.fragment().is_none()
    })
}

/// Reads the configuration from its YAML text, with `$VAR` / `${VAR}` taken from `env`.
pub fn read_config(text: &str, env: &dyn Fn(&str) -> Option<String>) -> Result<ReadConfig, String> {
    let yaml: serde_yaml_ng::Value =
        serde_yaml_ng::from_str(text).map_err(|e| format!("the configuration is not YAML: {e}"))?;
    let mut raw: Value = serde_json::to_value(yaml).map_err(|e| format!("the configuration: {e}"))?;
    if raw.is_null() {
        raw = Value::Object(serde_json::Map::new());
    }
    solve_env(&mut raw, env);
    let mut r = Reader {
        issues: Vec::new(),
        warnings: Vec::new(),
    };
    for section in PENDING_SECTIONS {
        if raw.get(section).is_some() {
            r.warnings.push(format!(
                "\"{section}\" is not supported by data-gateway yet: ignored (docs/pending/DATA_GATEWAY.md)"
            ));
        }
    }
    let orm: OrmConfig = r.parse(raw.get("orm"), "orm");
    for schema in &orm.schemas {
        for key in schema.other.keys() {
            r.warnings.push(format!(
                "orm.schemas \"{}\": \"{key}\" is not supported by data-gateway yet: ignored",
                schema.path
            ));
        }
    }
    for schema in &orm.schemas {
        super::files::read_files(
            schema.files.as_ref(),
            &format!("orm.schemas \"{}\".files", schema.path),
            &mut r.issues,
        );
    }
    let files = super::files::read_files(raw.get("files"), "files", &mut r.issues);
    let mut authorization: AuthorizationConfig = r.parse(raw.get("authorization"), "authorization");
    if authorization.agents != Some(false) {
        let keys = super::agents::AGENT_ROLES
            .iter()
            .map(|a| (a.user(), a.key_variable()))
            .chain([(
                super::agents::AGENT_ADMIN_USER.to_owned(),
                super::agents::AGENT_ADMIN_KEY_VARIABLE.to_owned(),
            )]);
        for (user, variable) in keys {
            if let Some(value) = env(&variable).filter(|v| !v.trim().is_empty()) {
                authorization.agent_keys.insert(user, value);
            }
        }
    }
    let authentication: AuthenticationConfig = r.parse(raw.get("authentication"), "authentication");
    check_authentication(&authentication, "authentication", &mut r.issues);
    let scripts: ScriptsConfig = r.parse(raw.get("scripts"), "scripts");
    let t = raw.get("transactions");
    let defaults = TransactionsConfig::default();
    let transactions = TransactionsConfig {
        enabled: t
            .and_then(|t| t.get("enabled"))
            .and_then(Value::as_bool)
            .unwrap_or(false),
        idle_timeout_ms: r.duration(
            t.and_then(|t| t.get("idleTimeout")),
            defaults.idle_timeout_ms,
            "transactions.idleTimeout",
        ),
        max_lifetime_ms: r.duration(
            t.and_then(|t| t.get("maxLifetime")),
            defaults.max_lifetime_ms,
            "transactions.maxLifetime",
        ),
        max_per_credential: t
            .and_then(|t| t.get("maxPerCredential"))
            .and_then(Value::as_u64)
            .map_or(defaults.max_per_credential, |n| {
                usize::try_from(n).unwrap_or(usize::MAX)
            }),
        max_total: t
            .and_then(|t| t.get("maxTotal"))
            .and_then(Value::as_u64)
            .map_or(defaults.max_total, |n| usize::try_from(n).unwrap_or(usize::MAX)),
    };

    let mut transports = TransportsConfig::default();
    if let Some(t) = raw.get("transports") {
        transports.http = t.get("http").and_then(|v| r.transport(v, "http"));
        transports.web_socket = t.get("webSocket").and_then(|v| r.transport(v, "webSocket"));
        transports.mcp_http = t.get("mcpHttp").and_then(|v| r.transport(v, "mcpHttp"));
        transports.mcp_web_socket = t.get("mcpWebSocket").and_then(|v| r.transport(v, "mcpWebSocket"));
        if let Some(m) = t.get("management")
            && let Some(transport) = r.transport(m, "management")
        {
            let s = m.get("sessions");
            let sessions = SessionsConfig {
                idle_timeout_ms: r.duration(
                    s.and_then(|s| s.get("idleTimeout")),
                    30 * 60_000,
                    "transports.management.sessions.idleTimeout",
                ),
                max_lifetime_ms: r.duration(
                    s.and_then(|s| s.get("maxLifetime")),
                    12 * 3_600_000,
                    "transports.management.sessions.maxLifetime",
                ),
                max_per_credential: s
                    .and_then(|s| s.get("maxPerCredential"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0) as usize,
                memory: match s.and_then(|s| s.get("store")) {
                    None => false,
                    Some(v) if v == "auto" => false,
                    Some(v) if v == "memory" => true,
                    Some(_) => {
                        r.issues
                            .push("transports.management.sessions.store: auto (the state) or memory".into());
                        false
                    }
                },
            };
            transports.management = Some((transport, sessions));
        }
    }
    if transports.names().is_empty() {
        r.issues.push("transports: no transport has a port".into());
    }
    // two transports on one address: neither would know which listens
    let endpoints = [
        ("http", transports.http.as_ref()),
        ("webSocket", transports.web_socket.as_ref()),
        ("mcpHttp", transports.mcp_http.as_ref()),
        ("mcpWebSocket", transports.mcp_web_socket.as_ref()),
        ("management", transports.management.as_ref().map(|(t, _)| t)),
    ];
    let mut seen: Vec<(String, &str)> = Vec::new();
    for (name, transport) in endpoints {
        let Some(t) = transport else { continue };
        let endpoint = format!("{}:{}", t.host, t.port);
        match seen.iter().find(|(e, _)| *e == endpoint) {
            Some((_, other)) => r.issues.push(format!(
                "transports.{name} and transports.{other} use the same {endpoint}"
            )),
            None => seen.push((endpoint, name)),
        }
    }

    let server = raw.get("server");
    let server = ServerConfig {
        timeout_ms: r.duration(server.and_then(|s| s.get("timeout")), 120_000, "server.timeout"),
        request_body_size: server
            .and_then(|s| s.get("requestBodySize"))
            .and_then(parse_size)
            .unwrap_or(14 * 1024 * 1024),
        max_concurrent: server
            .and_then(|s| s.get("maxConcurrent"))
            .and_then(Value::as_u64)
            .unwrap_or(0) as usize,
    };
    let mcp = raw.get("mcp");
    let mcp = McpConfig {
        name: mcp
            .and_then(|m| m.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("lambdaorm-data-gateway")
            .to_owned(),
        tools: r.parse(mcp.and_then(|m| m.get("tools")), "mcp.tools"),
        max_rows: mcp
            .and_then(|m| m.get("maxRows"))
            .and_then(Value::as_u64)
            .unwrap_or(500),
        free_queries: mcp
            .and_then(|m| m.get("freeQueries"))
            .and_then(Value::as_bool)
            .unwrap_or(true),
        admin_writes: mcp
            .and_then(|m| m.get("adminWrites"))
            .and_then(Value::as_bool)
            .unwrap_or(false),
        work_writes: mcp
            .and_then(|m| m.get("workWrites"))
            .and_then(Value::as_bool)
            .unwrap_or(false),
    };
    let admin = raw.get("admin");
    let admin = AdminConfig {
        allow_anonymous: admin
            .and_then(|a| a.get("allowAnonymous"))
            .and_then(Value::as_bool)
            .unwrap_or(false),
        max_file_bytes: admin
            .and_then(|a| a.get("maxFileBytes"))
            .and_then(parse_size)
            .unwrap_or(2 * 1024 * 1024),
    };
    let log_level = raw
        .pointer("/logger/level")
        .and_then(Value::as_str)
        .unwrap_or("info")
        .to_owned();
    let log_format = match raw.pointer("/logger/format").and_then(Value::as_str) {
        None | Some("text") => "text".to_owned(),
        Some("json") => "json".to_owned(),
        Some(other) => {
            r.warnings
                .push(format!("logger.format \"{other}\" is not text nor json: text"));
            "text".to_owned()
        }
    };
    // the audit of the writes is on unless it is turned off (local development)
    let audit = raw.pointer("/audit/enabled").and_then(Value::as_bool).unwrap_or(true);
    let audit_include_data = raw
        .pointer("/audit/includeData")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let explore = raw.pointer("/observability/explore").cloned();
    let observability = raw.get("observability").filter(|o| o.is_object()).cloned();
    // the headers of the exporter carry tokens: only in OTEL_EXPORTER_OTLP_HEADERS, never in a file
    if raw.pointer("/observability/exporter/headers").is_some() {
        r.issues.push(
            "observability.exporter.headers: the headers of the exporter (tokens) go only in \
             OTEL_EXPORTER_OTLP_HEADERS"
                .into(),
        );
    }
    let refresh_ms = r.duration(raw.pointer("/state/refresh"), 30_000, "state.refresh");
    let state = StateConfig {
        refresh_ms,
        source: raw.pointer("/state/source").and_then(|source| {
            let dialect = match source.get("dialect").and_then(Value::as_str) {
                Some("SQLite") => "SQLjs",
                Some(d) => d,
                None => {
                    r.issues
                        .push("state.source.dialect: the dialect of the database of the state".into());
                    return None;
                }
            };
            if !STATE_DIALECTS.contains(&dialect) {
                r.issues.push(format!(
                    "state.source.dialect \"{dialect}\": one of SQLite, {}",
                    STATE_DIALECTS[1..].join(", ")
                ));
                return None;
            }
            match source.get("connection") {
                None | Some(Value::Null) => {
                    r.issues
                        .push("state.source.connection: where the database of the state is".into());
                    None
                }
                Some(Value::String(c)) if c.is_empty() => {
                    r.issues
                        .push("state.source.connection is empty (a variable not defined?)".into());
                    None
                }
                Some(connection) => Some(StateSource {
                    dialect: dialect.to_owned(),
                    connection: match (dialect, connection) {
                        ("SQLjs", Value::String(file)) => serde_json::json!({ "file": file }),
                        (_, c) => c.clone(),
                    },
                }),
            }
        }),
    };
    if raw.get("state").is_some_and(|s| s.get("mapping").is_some()) {
        r.warnings
            .push("state: only state.source and state.refresh are read by data-gateway (its mapping, not yet)".into());
    }
    Ok(ReadConfig {
        config: Config {
            orm,
            authorization,
            authentication,
            transports,
            scripts,
            transactions,
            server,
            mcp,
            admin,
            log_level,
            log_format,
            audit,
            audit_include_data,
            explore,
            observability,
            state,
            files,
        },
        issues: r.issues,
        warnings: r.warnings,
    })
}

fn check_authentication(config: &AuthenticationConfig, key: &str, issues: &mut Vec<String>) {
    match config.adapter.as_str() {
        "none" => {}
        "local" => {
            if let Some(kind) = &config.kind
                && !["apikey", "bearer", "basic"].contains(&kind.as_str())
            {
                issues.push(format!("{key}.type: apikey, bearer or basic"));
            }
        }
        "methods" => {
            for (i, method) in config.methods.iter().enumerate() {
                check_authentication(method, &format!("{key}.methods[{i}]"), issues);
            }
        }
        "jwt" => {
            super::jwt_config::jwt_config(config.jwt.as_ref(), key, issues);
        }
        other => issues.push(format!("{key}.adapter: none, local or methods, not {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jwt_next_to_its_adapter() {
        // as data-gateway-node and the conformance suite write it: the fields of jwt next to adapter
        let yaml = "authentication:\n  methods:\n    - { adapter: jwt, issuer: 'http://idp.test', secret: s }\n    - { adapter: local, type: apikey }\ntransports: { http: { port: 1 } }\n";
        let read = read_config(yaml, &|_| None).unwrap();
        assert!(read.issues.is_empty(), "{:?}", read.issues);
        assert_eq!(
            read.config.authentication.methods[0].jwt.as_ref().unwrap()["issuer"],
            "http://idp.test"
        );
    }

    #[test]
    fn methods_without_adapter() {
        let yaml =
            "authentication:\n  methods:\n    - { adapter: local, type: basic }\ntransports: { http: { port: 1 } }\n";
        let config = read_config(yaml, &|_| None).unwrap().config;
        assert_eq!(config.authentication.adapter, "methods");
        assert_eq!(config.authentication.methods[0].kind.as_deref(), Some("basic"));
        assert!(!config.authentication.admits_anonymous());
        assert!(AuthenticationConfig::default().admits_anonymous());
        let config = read_config("transports: { http: { port: 1 } }\n", &|_| None)
            .unwrap()
            .config;
        assert_eq!(config.authentication.adapter, "none");
    }

    #[test]
    fn the_public_url_of_a_transport() {
        let read = |url: &str| {
            let yaml = format!("transports: {{ http: {{ port: 1, publicUrl: '{url}' }} }}\n");
            read_config(&yaml, &|_| None).unwrap()
        };
        let public = |url: &str| read(url).config.transports.http.unwrap().public_url;
        assert_eq!(
            public("https://api.example.com/data/").as_deref(),
            Some("https://api.example.com/data")
        );
        assert_eq!(public(""), None);
        assert!(read("https://api.example.com").issues.is_empty());
        for wrong in [
            "api.example.com",
            "javascript:alert(1)",
            "http://user:pass@host",
            "http://host/?a=1",
        ] {
            assert_eq!(read(wrong).issues.len(), 1, "{wrong}");
        }
    }

    #[test]
    fn observability_logger_and_audit() {
        let yaml = "observability: { serviceName: gw, traces: { enabled: true }, explore: { grafana: http://g } }\n\
                    logger: { format: json }\naudit: { includeData: true }\ntransports: { http: { port: 1 } }\n";
        let read = read_config(yaml, &|_| None).unwrap();
        assert!(
            read.issues.is_empty() && read.warnings.is_empty(),
            "{:?} {:?}",
            read.issues,
            read.warnings
        );
        let config = read.config;
        assert_eq!(config.observability.as_ref().unwrap()["serviceName"], "gw");
        assert_eq!(config.explore.as_ref().unwrap()["grafana"], "http://g");
        assert_eq!(config.log_format, "json");
        assert!(config.audit && config.audit_include_data);
        // the tokens of the exporter, never in the file
        let yaml = "observability: { exporter: { type: otlp, headers: { authorization: x } } }\n\
                    audit: { enabled: false }\ntransports: { http: { port: 1 } }\n";
        let read = read_config(yaml, &|_| None).unwrap();
        assert!(
            read.issues.iter().any(|i| i.contains("OTEL_EXPORTER_OTLP_HEADERS")),
            "{:?}",
            read.issues
        );
        assert!(!read.config.audit);
        assert_eq!(read.config.log_format, "text");
    }

    fn env(name: &str) -> Option<String> {
        match name {
            "KEY" => Some("secret".into()),
            "PORT" => Some("8080".into()),
            _ => None,
        }
    }

    #[test]
    fn substitutes_variables() {
        let mut v = serde_json::json!({
            "whole": "$KEY", "braced": "${PORT}", "inside": "a ${KEY} b", "kept": "a$b and $5",
            "missing": "${MISSING}", "partly": "x ${MISSING}", "list": ["$KEY", "$MISSING"]
        });
        solve_env(&mut v, &env);
        assert_eq!(
            v,
            serde_json::json!({ "whole": "secret", "braced": "8080", "inside": "a secret b", "kept": "a$b and $5",
                "list": ["secret", null] })
        );
    }

    #[test]
    fn ports_from_variables() {
        // a port whose variable isn't defined: the transport is not exposed
        let read = read_config(
            "transports:\n  http: { port: \"${PORT}\" }\n  webSocket: { port: \"${MISSING}\" }\n",
            &env,
        )
        .unwrap();
        assert!(read.issues.is_empty(), "{:?}", read.issues);
        assert_eq!(read.config.transports.names(), vec!["http"]);
        let read = read_config("transports:\n  http: { port: 9 }\n  mcpHttp: { port: '9' }\n", &env).unwrap();
        assert!(
            read.issues.iter().any(|i| i.contains("use the same")),
            "{:?}",
            read.issues
        );
    }

    #[test]
    fn the_limits_of_a_role() {
        let read = |text: &str| serde_yaml_ng::from_str::<RoleConfig>(text);
        let role = read("{ maxBytes: 1MB, maxQueriesPerMinute: '100', timeout: 10s }").unwrap();
        assert_eq!(
            (role.max_bytes, role.max_queries_per_minute, role.timeout),
            (Some(1024 * 1024), Some(100), Some(10_000))
        );
        assert_eq!(read("{ maxBytes: null }").unwrap(), RoleConfig::default());
        for wrong in [
            "maxBytes: x",
            "maxBytes: 0",
            "maxQueriesPerMinute: 0",
            "timeout: 10 hours",
        ] {
            assert!(
                read(wrong).unwrap_err().to_string().contains("of a role must be"),
                "{wrong}"
            );
        }
    }

    #[test]
    fn durations_and_sizes() {
        assert_eq!(parse_duration(&Value::from("30m")), Some(1_800_000));
        assert_eq!(parse_duration(&Value::from(250)), Some(250));
        assert_eq!(parse_size(&Value::from("14MB")), Some(14 * 1024 * 1024));
    }

    #[test]
    fn reads_the_transports() {
        let read = read_config(
            "transports:\n  http: { port: $PORT }\n  management: { port: 9, sessions: { idleTimeout: 5m } }\nauthentication: { adapter: local, type: apikey }\n",
            &env,
        )
        .unwrap();
        assert!(read.issues.is_empty(), "{:?}", read.issues);
        assert_eq!(read.config.transports.http.unwrap().port, 8080);
        assert_eq!(read.config.transports.management.unwrap().1.idle_timeout_ms, 300_000);
    }
}
