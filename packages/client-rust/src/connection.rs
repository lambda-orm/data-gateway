use std::collections::HashMap;
use std::fmt;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use crate::error::{Error, ErrorCode, Result};

/// The transport of a connection: the scheme of its URL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Transport {
    /// The REST API: `http://`, `https://`
    Http,
    /// JSON-RPC 2.0 over WebSocket, with notifications: `ws://`, `wss://`
    WebSocket,
    /// MCP Streamable HTTP: `mcp+http://`, `mcp+https://`
    McpHttp,
    /// MCP HTTP+SSE, the legacy one: `mcp+sse://`, `mcp+sses://`
    McpSse,
    /// MCP over WebSocket (not standard): `mcp+ws://`, `mcp+wss://`
    McpWebSocket,
}

impl Transport {
    /// The name the other clients give it: `http`, `ws`, `mcp+http`, `mcp+sse`, `mcp+ws`.
    pub fn as_str(&self) -> &'static str {
        match self {
            Transport::Http => "http",
            Transport::WebSocket => "ws",
            Transport::McpHttp => "mcp+http",
            Transport::McpSse => "mcp+sse",
            Transport::McpWebSocket => "mcp+ws",
        }
    }
}

impl fmt::Display for Transport {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// How long an operation can take when neither the options nor the URL say it.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);

/// The future a [`TokenFn`] answers.
pub type TokenFuture = Pin<Box<dyn Future<Output = std::result::Result<String, String>> + Send>>;

/// Gives the token when it is needed (on every request of REST and MCP over HTTP, on opening a WebSocket): the token
/// of an identity provider, refreshed.
pub type TokenFn = Arc<dyn Fn() -> TokenFuture + Send + Sync>;

/// Gives the context of the trace (W3C `traceparent`) of the moment, on every request; None or empty for none.
pub type TraceparentFn = Arc<dyn Fn() -> Option<String> + Send + Sync>;

/// Reads a variable of the environment (std::env::var, or another one in the tests)
type EnvFn = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// The options of [`crate::Client::connect`]: the credential, the headers, the timeout, the stage.
#[derive(Clone, Default)]
pub struct Options {
    api_key: Option<String>,
    api_key_header: Option<String>,
    token: Option<String>,
    token_fn: Option<TokenFn>,
    basic: Option<(String, String)>,
    traceparent: Option<TraceparentFn>,
    headers: Vec<(String, String)>,
    timeout: Option<Duration>,
    stage: Option<String>,
    truncated_rows: bool,
    env: Option<EnvFn>,
}

impl fmt::Debug for Options {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Options")
            .field("api_key", &self.api_key.as_ref().map(|_| "…"))
            .field("token", &self.token.as_ref().map(|_| "…"))
            .field("traceparent", &self.traceparent.as_ref().map(|_| "fn"))
            .field("timeout", &self.timeout)
            .field("stage", &self.stage)
            .field("truncated_rows", &self.truncated_rows)
            .finish()
    }
}

impl Options {
    pub fn new() -> Options {
        Options::default()
    }

    /// Sends the key as the `X-Api-Key` header (or the one of [`Options::api_key_header`]). Default:
    /// `DATA_GATEWAY_API_KEY`.
    pub fn api_key(mut self, key: impl Into<String>) -> Options {
        self.api_key = Some(key.into());
        self
    }

    /// The header of the API key, when the gateway uses another one than `X-Api-Key`.
    pub fn api_key_header(mut self, header: impl Into<String>) -> Options {
        self.api_key_header = Some(header.into());
        self
    }

    /// Sends `Authorization: Bearer <token>`. Default: `DATA_GATEWAY_TOKEN`.
    pub fn token(mut self, token: impl Into<String>) -> Options {
        self.token = Some(token.into());
        self
    }

    /// Sends a user of the gateway and its password as `Authorization: Basic` (a gateway with the authentication
    /// `local` of `type: basic`). Default: `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`. A token goes before them.
    pub fn basic(mut self, user: impl Into<String>, password: impl Into<String>) -> Options {
        self.basic = Some((user.into(), password.into()));
        self
    }

    /// Asks for the token on every request (and on opening a WebSocket), instead of a fixed one.
    ///
    /// ```no_run
    /// # use lambdaorm_gateway::Options;
    /// let options = Options::new().token_fn(|| async { Ok::<_, String>(std::env::var("TOKEN").unwrap_or_default()) });
    /// ```
    pub fn token_fn<F, Fut>(mut self, token: F) -> Options
    where
        F: Fn() -> Fut + Send + Sync + 'static,
        Fut: Future<Output = std::result::Result<String, String>> + Send + 'static,
    {
        self.token_fn = Some(Arc::new(move || Box::pin(token())));
        self
    }

    /// The context of the trace of each request (W3C Trace Context): the gateway (≥ 9.6) continues it, and its log
    /// carries its trace id. It is asked on every request: over HTTP (REST, MCP) it goes in the header `traceparent`
    /// (and in the handshake of a WebSocket), over a WebSocket in the `params._meta.traceparent` of each message.
    /// None, an empty value or one that is not a valid header sends nothing, and a function that panics too: a trace
    /// never fails a request. Without it, with the feature `opentelemetry`, the span of OpenTelemetry's
    /// `Context::current()` ([`active_traceparent`]): the one of a future run `with_context`, or of a span made current.
    ///
    /// ```no_run
    /// # use lambdaorm_gateway::Options;
    /// let options = Options::new().traceparent(|| std::env::var("TRACEPARENT").ok());
    /// ```
    pub fn traceparent<F>(mut self, traceparent: F) -> Options
    where
        F: Fn() -> Option<String> + Send + Sync + 'static,
    {
        self.traceparent = Some(Arc::new(traceparent));
        self
    }

    /// Adds any other header to every request (and to the handshake of a WebSocket).
    pub fn header(mut self, name: impl Into<String>, value: impl Into<String>) -> Options {
        self.headers.push((name.into(), value.into()));
        self
    }

    /// How long each operation can take before it fails with [`ErrorCode::Timeout`]. Default 30 s, or
    /// `?timeout=<ms>`.
    pub fn timeout(mut self, timeout: Duration) -> Options {
        self.timeout = Some(timeout);
        self
    }

    /// The stage of every query, unless its options say another one. Default: `?stage=` of the URL.
    pub fn stage(mut self, stage: impl Into<String>) -> Options {
        self.stage = Some(stage.into());
        self
    }

    /// On MCP, a list cut at the `mcp.maxRows` of the gateway gives its cut result (`{ rows, truncated, … }`)
    /// instead of an error with [`ErrorCode::Truncated`] (the default: a program never gets incomplete data without
    /// knowing it).
    pub fn truncated_rows(mut self) -> Options {
        self.truncated_rows = true;
        self
    }

    #[cfg(test)]
    pub(crate) fn env(mut self, env: impl Fn(&str) -> Option<String> + Send + Sync + 'static) -> Options {
        self.env = Some(Arc::new(env));
        self
    }
}

/// A connection string resolved with its options
#[derive(Clone)]
pub(crate) struct Target {
    pub transport: Transport,
    /// The URL of the schema for the transport: http(s)://… or ws(s)://…, without a trailing slash
    pub url: String,
    pub headers: HashMap<String, String>,
    pub token_fn: Option<TokenFn>,
    pub traceparent: Option<TraceparentFn>,
    pub timeout: Duration,
    pub truncated_rows: bool,
    pub stage: Option<String>,
}

const CREDENTIAL_PARAMS: [&str; 8] = ["apikey", "api_key", "api-key", "key", "token", "access_token", "password", "secret"];
const CREDENTIAL_HINT: &str =
    "pass it with Options::api_key, Options::token or Options::basic, or by DATA_GATEWAY_API_KEY / DATA_GATEWAY_TOKEN / DATA_GATEWAY_USER";

fn invalid(message: String) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// Resolves a connection string (`docs/DATA_GATEWAY_CLIENTS_PLAN.md` §2):
/// `<scheme>://host[:port][/basePath]/<schema>[?timeout=<ms>&stage=<stage>]`. A credential in the URL is an error.
pub(crate) fn parse(connection: &str, options: Options) -> Result<Target> {
    let env = |name: &str| match &options.env {
        Some(env) => env(name),
        None => std::env::var(name).ok(),
    };
    let text = if connection.is_empty() { env("DATA_GATEWAY_URL").unwrap_or_default() } else { connection.to_string() };
    if text.is_empty() {
        return Err(invalid("no connection string: pass one (http://host/schema, ws://…, mcp+http://…) or set DATA_GATEWAY_URL".into()));
    }
    let (scheme, rest) = text.split_once("://").ok_or_else(|| invalid(format!("invalid connection string: {text}")))?;
    let (transport, protocol) = match scheme.to_ascii_lowercase().as_str() {
        "http" => (Transport::Http, "http"),
        "https" => (Transport::Http, "https"),
        "ws" => (Transport::WebSocket, "ws"),
        "wss" => (Transport::WebSocket, "wss"),
        "mcp+http" => (Transport::McpHttp, "http"),
        "mcp+https" => (Transport::McpHttp, "https"),
        "mcp+sse" => (Transport::McpSse, "http"),
        "mcp+sses" => (Transport::McpSse, "https"),
        "mcp+ws" => (Transport::McpWebSocket, "ws"),
        "mcp+wss" => (Transport::McpWebSocket, "wss"),
        _ => {
            return Err(invalid(format!(
                "unknown transport {scheme} (http, https, ws, wss, mcp+http, mcp+https, mcp+sse, mcp+sses, mcp+ws, mcp+wss)"
            )))
        }
    };
    // the URL with the protocol of the transport parses as a URL of the web
    let url = url::Url::parse(&format!("{protocol}://{rest}")).map_err(|_| invalid(format!("invalid connection string: {text}")))?;
    let host = match url.host_str() {
        Some(host) if !host.is_empty() => host.to_string(),
        _ => return Err(invalid(format!("invalid connection string: {text}"))),
    };
    if !url.username().is_empty() || url.password().is_some() {
        return Err(invalid(format!("the connection string has a credential (user:password@): {CREDENTIAL_HINT}")));
    }
    let mut timeout_param = None;
    let mut stage_param = None;
    for (name, value) in url.query_pairs() {
        if CREDENTIAL_PARAMS.contains(&name.to_ascii_lowercase().as_str()) {
            return Err(invalid(format!("the connection string has a credential ({name}=): {CREDENTIAL_HINT}")));
        }
        match name.as_ref() {
            "timeout" => timeout_param = Some(value.to_string()),
            "stage" => stage_param = Some(value.to_string()),
            _ => return Err(invalid(format!("unknown option of the connection string: {name} (timeout, stage)"))),
        }
    }
    let authority = match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host,
    };
    let mut target = Target {
        transport,
        url: format!("{protocol}://{authority}{}", url.path().trim_end_matches('/')),
        headers: HashMap::new(),
        token_fn: options.token_fn.clone(),
        traceparent: options.traceparent.clone().or_else(default_traceparent),
        timeout: options.timeout.filter(|t| !t.is_zero()).unwrap_or_else(|| {
            timeout_param.and_then(|ms| ms.parse::<u64>().ok()).filter(|ms| *ms > 0).map(Duration::from_millis).unwrap_or(DEFAULT_TIMEOUT)
        }),
        truncated_rows: options.truncated_rows,
        stage: options.stage.clone().filter(|s| !s.is_empty()).or(stage_param.filter(|s| !s.is_empty())),
    };
    let api_key = options.api_key.clone().or_else(|| env("DATA_GATEWAY_API_KEY")).filter(|k| !k.is_empty());
    if let Some(key) = api_key {
        target.headers.insert(options.api_key_header.clone().unwrap_or_else(|| "X-Api-Key".into()), key);
    }
    let token = options.token.clone().or_else(|| env("DATA_GATEWAY_TOKEN")).filter(|t| !t.is_empty());
    let basic = options
        .basic
        .clone()
        .or_else(|| env("DATA_GATEWAY_USER").map(|user| (user, env("DATA_GATEWAY_PASSWORD").unwrap_or_default())))
        .filter(|(user, _)| !user.is_empty());
    if let (Some((user, password)), None, None) = (basic, &token, &options.token_fn) {
        if user.contains(':') {
            return Err(Error::new(ErrorCode::Invalid, "the user of Authorization: Basic has no colon"));
        }
        target.headers.insert("Authorization".into(), format!("Basic {}", base64(format!("{user}:{password}").as_bytes())));
    }
    if let (Some(token), None) = (token, &options.token_fn) {
        target.headers.insert("Authorization".into(), format!("Bearer {token}"));
    }
    for (name, value) in &options.headers {
        target.headers.insert(name.clone(), value.clone());
    }
    Ok(target)
}

impl Target {
    /// The headers of a request: the fixed ones, and the token of the moment when a [`TokenFn`] gives it
    pub async fn headers_now(&self) -> Result<HashMap<String, String>> {
        let mut headers = self.headers.clone();
        if let Some(token_fn) = &self.token_fn {
            let token = token_fn().await.map_err(|e| Error::transport(self.transport, format!("the token: {e}")))?;
            if !token.is_empty() {
                headers.insert("Authorization".into(), format!("Bearer {token}"));
            }
        }
        if let Some(trace) = self.traceparent() {
            headers.insert("traceparent".into(), trace);
        }
        Ok(headers)
    }

    /// The traceparent of the moment, or None: none, empty, not a valid header, or its function panicked (a trace
    /// never fails a request)
    pub fn traceparent(&self) -> Option<String> {
        traceparent_now(self.traceparent.as_ref()?)
    }
}

/// The traceparent when the options give none: OpenTelemetry's active span, with the feature `opentelemetry`
fn default_traceparent() -> Option<TraceparentFn> {
    #[cfg(feature = "opentelemetry")]
    {
        Some(Arc::new(active_traceparent))
    }
    #[cfg(not(feature = "opentelemetry"))]
    {
        None
    }
}

/// The traceparent of the span of OpenTelemetry's `Context::current()` (W3C Trace Context), or None when there is no
/// valid one: what is sent when [`Options::traceparent`] is not given
#[cfg(feature = "opentelemetry")]
pub fn active_traceparent() -> Option<String> {
    use opentelemetry::trace::TraceContextExt;
    let context = opentelemetry::Context::current();
    let span = context.span();
    let span = span.span_context();
    span.is_valid().then(|| format!("00-{}-{}-{:02x}", span.trace_id(), span.span_id(), span.trace_flags().to_u8()))
}

/// What a [`TraceparentFn`] gives now, or None: none, empty, not a valid header, or it panicked
pub(crate) fn traceparent_now(traceparent: &TraceparentFn) -> Option<String> {
    let trace = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| traceparent())).ok().flatten()?;
    let trace = trace.trim();
    (!trace.is_empty() && reqwest::header::HeaderValue::from_str(trace).is_ok()).then(|| trace.to_string())
}

/// The standard base64 of the bytes (RFC 4648, with padding): the credential of `Authorization: Basic`
pub(crate) fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16) | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8) | u32::from(*chunk.get(2).unwrap_or(&0));
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn no_env() -> Options {
        Options::new().env(|_| None)
    }

    #[test]
    fn the_scheme_chooses_the_transport() {
        let cases = [
            ("http://localhost:8080/northwind", Transport::Http, "http://localhost:8080/northwind"),
            ("https://api.example.com/data/accounts/v1/", Transport::Http, "https://api.example.com/data/accounts/v1"),
            ("ws://localhost:8083/northwind", Transport::WebSocket, "ws://localhost:8083/northwind"),
            ("mcp+http://localhost:8081/northwind", Transport::McpHttp, "http://localhost:8081/northwind"),
            ("mcp+sses://gw/northwind", Transport::McpSse, "https://gw/northwind"),
            ("mcp+wss://gw:8082/iot/v1", Transport::McpWebSocket, "wss://gw:8082/iot/v1"),
            ("http://localhost:8080/", Transport::Http, "http://localhost:8080"),
        ];
        for (text, transport, url) in cases {
            let t = parse(text, no_env()).unwrap();
            assert_eq!(t.transport, transport, "{text}");
            assert_eq!(t.url, url, "{text}");
        }
    }

    #[test]
    fn a_credential_in_the_url_is_an_error() {
        for text in ["http://user:pass@gw/n", "http://gw/n?apiKey=1", "ws://gw/n?token=1", "http://gw/n?other=1", "ftp://gw/n", "gw/n"] {
            let e = parse(text, no_env()).err().unwrap_or_else(|| panic!("{text} parsed"));
            assert_eq!(e.code, ErrorCode::Invalid, "{text}");
        }
    }

    #[test]
    fn the_options_of_the_url_and_the_environment() {
        let env = |name: &str| match name {
            "DATA_GATEWAY_URL" => Some("http://gw:1/s?timeout=1500&stage=test".to_string()),
            "DATA_GATEWAY_API_KEY" => Some("key".to_string()),
            _ => None,
        };
        let t = parse("", Options::new().env(env)).unwrap();
        assert_eq!(t.timeout, Duration::from_millis(1500));
        assert_eq!(t.stage.as_deref(), Some("test"));
        assert_eq!(t.headers.get("X-Api-Key").map(String::as_str), Some("key"));
        let t = parse("", Options::new().env(env).api_key("mine").api_key_header("X-Key").stage("prod").token("tk")).unwrap();
        assert_eq!(t.headers.get("X-Key").map(String::as_str), Some("mine"));
        assert_eq!(t.headers.get("Authorization").map(String::as_str), Some("Bearer tk"));
        assert_eq!(t.stage.as_deref(), Some("prod"));
        assert!(parse("", no_env()).is_err());
    }

    #[test]
    fn a_user_and_its_password_are_basic() {
        let t = parse("http://gw/n", no_env().basic("ana", "sécret")).unwrap();
        assert_eq!(t.headers.get("Authorization").map(String::as_str), Some("Basic YW5hOnPDqWNyZXQ="));
        let env = |name: &str| match name {
            "DATA_GATEWAY_USER" => Some("bob".to_string()),
            "DATA_GATEWAY_PASSWORD" => Some("p".to_string()),
            _ => None,
        };
        let t = parse("http://gw/n", Options::new().env(env)).unwrap();
        assert_eq!(t.headers.get("Authorization").map(String::as_str), Some("Basic Ym9iOnA="));
        // a token goes before them
        let t = parse("http://gw/n", Options::new().env(env).token("t")).unwrap();
        assert_eq!(t.headers.get("Authorization").map(String::as_str), Some("Bearer t"));
        assert!(parse("http://gw/n", no_env().basic("a:b", "p")).is_err());
        assert_eq!(base64(b"ab"), "YWI=");
        assert_eq!(base64(b"a"), "YQ==");
        assert_eq!(base64(b"abc"), "YWJj");
    }
}
