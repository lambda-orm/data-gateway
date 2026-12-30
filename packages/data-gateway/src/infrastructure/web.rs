//! What every HTTP transport shares: the request as the handlers read it, JSON answers and errors as the Node gateway
//! sends them, the gateway they serve.

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::Response;
use axum::serve::ListenerExt;
use serde_json::Value;

use crate::application::admin::AdminService;
use crate::application::catalog::Catalog;
use crate::application::commands::CommandService;
use crate::application::schemas::{Directory, ServedSchema};
use crate::application::sessions::SessionService;
use crate::domain::config::{AuthenticationConfig, Config, TransportConfig};
use crate::domain::error::{GatewayError, GatewayResult};
use crate::infrastructure::auth::{Authenticator, Refusal};

/// What a connection did, for its line among the sessions: its schema, what it called, its client (clientInfo of MCP)
#[derive(Default)]
pub struct Call<'a> {
    pub schema: Option<&'a str>,
    pub what: Option<String>,
    pub app: Option<&'a Value>,
}

/// Everything the transports serve
pub struct Gateway {
    pub config: Arc<Config>,
    pub directory: Arc<Directory>,
    pub catalog: Arc<Catalog>,
    pub admin: Arc<AdminService>,
    /// the commands of λORM on a stage, as jobs
    pub commands: Arc<CommandService>,
    /// of management, when it is exposed
    pub sessions: Option<Arc<SessionService>>,
}

impl std::fmt::Debug for Gateway {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Gateway").finish_non_exhaustive()
    }
}

impl Gateway {
    /// A request of a connection with its credential (REST, WebSocket, MCP; not a session of management): listed among
    /// the sessions of management with its user, its roles, its transport and its client (SessionService::seen).
    /// Its id, for a socket that stays open.
    pub async fn seen(
        &self,
        principal: &crate::domain::auth::Principal,
        transport: &str,
        headers: &axum::http::HeaderMap,
        ip: Option<String>,
        call: Call<'_>,
    ) -> Option<String> {
        let Call { schema, what, app } = call;
        let sessions = self.sessions.as_ref()?;
        if principal.via.as_deref() == Some("session") {
            return None;
        }
        let mut client = serde_json::Map::new();
        client.insert("transport".into(), Value::from(transport));
        if let Some(agent) = headers
            .get(axum::http::header::USER_AGENT)
            .and_then(|v| v.to_str().ok())
        {
            client.insert(
                "userAgent".into(),
                Value::from(agent.chars().take(300).collect::<String>()),
            );
        }
        if let Some(app) = app {
            for (from, to) in [("name", "app"), ("version", "version")] {
                if let Some(v) = app.get(from).and_then(Value::as_str) {
                    client.insert(to.into(), Value::from(v.chars().take(100).collect::<String>()));
                }
            }
        }
        if let Some(key) = &principal.key {
            client.insert("key".into(), Value::from(key.as_str()));
        }
        let mut activity = serde_json::Map::new();
        if let Some(schema) = schema {
            activity.insert(
                "schema".into(),
                Value::from(if schema.is_empty() { "/" } else { schema }),
            );
        }
        if let Some(what) = what {
            activity.insert("tab".into(), Value::from(what));
        }
        let activity = (!activity.is_empty()).then_some(Value::Object(activity));
        sessions.seen(principal, Value::Object(client), ip, activity).await
    }

    /// The authentication of a schema in a transport: the schema's, else the transport's, else the global one
    pub fn authentication(&self, schema: Option<&ServedSchema>, transport: &TransportConfig) -> AuthenticationConfig {
        schema
            .and_then(|s| s.settings.authentication.clone())
            .or_else(|| transport.authentication.clone())
            .unwrap_or_else(|| self.config.authentication.clone())
    }

    pub fn authenticator(&self, schema: Option<&ServedSchema>, transport: &TransportConfig) -> Authenticator {
        Authenticator::new(self.authentication(schema, transport), Arc::clone(&self.catalog))
    }

    /// The schema of a path (relative to the base of the transport) exposed on it: the longest route that is a prefix;
    /// and the rest of the path
    pub fn schema_of<'a>(&self, transport: &str, relative: &'a str) -> Option<(Arc<ServedSchema>, &'a str)> {
        let mut found: Option<(Arc<ServedSchema>, &str)> = None;
        for schema in self.directory.exposed_on(transport) {
            let rest = if schema.path.is_empty() {
                Some(relative)
            } else {
                relative
                    .strip_prefix(&format!("/{}", schema.path))
                    .filter(|r| r.is_empty() || r.starts_with('/'))
            };
            if let Some(rest) = rest
                && found.as_ref().is_none_or(|(f, _)| schema.path.len() > f.path.len())
            {
                found = Some((schema, rest));
            }
        }
        found
    }
}

/// A request, as the handlers read it
#[derive(Debug)]
pub struct Req {
    pub method: Method,
    /// the path, still encoded
    pub path: String,
    pub query: BTreeMap<String, String>,
    pub headers: HeaderMap,
    pub body: axum::body::Bytes,
    pub peer: Option<SocketAddr>,
}

impl Req {
    pub async fn read(request: axum::extract::Request, limit: usize) -> Result<Self, Response> {
        let (parts, body) = request.into_parts();
        let peer = parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0);
        let query = parts.uri.query().map(parse_query).unwrap_or_default();
        let body = axum::body::to_bytes(body, limit).await.map_err(|_| {
            error_response(&GatewayError::new(
                413,
                "PayloadTooLargeError",
                format!("the body is larger than server.requestBodySize ({limit} bytes)"),
            ))
        })?;
        Ok(Req {
            method: parts.method,
            path: parts.uri.path().to_owned(),
            query,
            headers: parts.headers,
            body,
            peer,
        })
    }

    /// The body as JSON (none: {})
    pub fn json(&self) -> GatewayResult<Value> {
        if self.body.iter().all(u8::is_ascii_whitespace) {
            return Ok(Value::Object(serde_json::Map::new()));
        }
        serde_json::from_slice(&self.body)
            .map_err(|e| GatewayError::new(400, "entity.parse.failed", format!("the body is not JSON: {e}")))
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).and_then(|v| v.to_str().ok())
    }

    pub fn beautiful(&self) -> bool {
        self.query
            .get("format")
            .is_some_and(|f| f.eq_ignore_ascii_case("beautiful"))
    }

    /// The address of the client (the first of X-Forwarded-For when the peer is a trusted proxy is not done yet: the
    /// peer)
    pub fn ip(&self) -> Option<String> {
        self.peer.map(|p| p.ip().to_string())
    }

    /// If-Match as a version: without W/ and quotes
    pub fn if_match(&self) -> Option<String> {
        self.header("if-match")
            .map(|v| v.trim().trim_start_matches("W/").trim_matches('"').to_owned())
            .filter(|v| !v.is_empty())
    }
}

pub fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        match bytes[i] {
            b'%' => {
                match (
                    bytes.get(i + 1).and_then(|b| hex(*b)),
                    bytes.get(i + 2).and_then(|b| hex(*b)),
                ) {
                    (Some(h), Some(l)) => {
                        out.push((h * 16 + l) as u8);
                        i += 3;
                    }
                    _ => {
                        out.push(b'%');
                        i += 1;
                    }
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn parse_query(query: &str) -> BTreeMap<String, String> {
    query
        .split('&')
        .filter(|p| !p.is_empty())
        .map(|pair| {
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            (
                percent_decode(&k.replace('+', " ")),
                percent_decode(&v.replace('+', " ")),
            )
        })
        .collect()
}

/// The span of a request (G9, L73): a `SERVER` span under its `traceparent`, or a new trace; it is in the log lines of
/// the request, it is answered in `traceresponse`, λORM's spans are under it, and with `logger.level: debug` each
/// request is a line with its status and time
pub async fn traced(request: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let traceparent = request
        .headers()
        .get("traceparent")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let method = request.method().as_str().to_owned();
    let path = request.uri().path().to_owned();
    let line = crate::infrastructure::log::debugging().then(|| format!("{method} {path}"));
    let started = std::time::Instant::now();
    let (mut response, trace) =
        crate::infrastructure::telemetry::http(&method, &path, traceparent.as_deref(), || async move {
            let response = match crate::domain::error::contained(next.run(request)).await {
                Ok(response) => response,
                Err(error) => error_response(&error),
            };
            if let Some(line) = line {
                crate::infrastructure::log::debug(&format!(
                    "{line} {} {} ms",
                    response.status().as_u16(),
                    started.elapsed().as_millis()
                ));
            }
            response
        })
        .await;
    if let Ok(header) = HeaderValue::from_str(&trace.header()) {
        response.headers_mut().insert("traceresponse", header);
    }
    response
}

/// The `traceparent` of a JSON-RPC message, in `params._meta` (as MCP carries it): its span is under it, not under
/// the one of the connection
pub fn meta_traceparent(message: &Value) -> Option<&str> {
    message.pointer("/params/_meta/traceparent").and_then(Value::as_str)
}

/// A JSON answer: indented with ?format=beautiful
pub fn json_response(status: u16, body: &Value, beautiful: bool) -> Response {
    let bytes = if beautiful {
        serde_json::to_vec_pretty(body)
    } else {
        serde_json::to_vec(body)
    }
    .unwrap_or_default();
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::OK))
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .body(Body::from(bytes))
        .expect("a response")
}

pub fn text_response(status: u16, content_type: &str, body: impl Into<Body>) -> Response {
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::OK))
        .header(header::CONTENT_TYPE, content_type)
        .body(body.into())
        .expect("a response")
}

pub fn empty(status: u16) -> Response {
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::NO_CONTENT))
        .body(Body::empty())
        .expect("a response")
}

pub fn error_response(error: &GatewayError) -> Response {
    if error.status >= 500 && error.status != 503 && error.status != 501 {
        crate::infrastructure::log::error(&error.to_string());
    }
    let mut response = json_response(error.status, &error.body(), false);
    if error.status == 429 {
        let seconds = error
            .details
            .as_ref()
            .and_then(|d| d["retryAfter"].as_u64())
            .unwrap_or(1);
        response
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from(seconds));
    }
    response
}

pub fn refusal_response(refusal: &Refusal) -> Response {
    let name = if refusal.status == 401 {
        "Unauthorized"
    } else {
        "Unavailable"
    };
    let mut response = json_response(
        refusal.status,
        &serde_json::json!({ "error": name, "message": refusal.message }),
        false,
    );
    if let Some(challenge) = refusal.challenge.as_ref().and_then(|c| HeaderValue::from_str(c).ok()) {
        response.headers_mut().insert(header::WWW_AUTHENTICATE, challenge);
    }
    response
}

/// The answer of an operation: 204 without a value, else JSON
pub fn answer(result: GatewayResult<Value>, beautiful: bool) -> Response {
    match result {
        Ok(Value::Null) => empty(204),
        Ok(value) => json_response(200, &value, beautiful),
        Err(error) => error_response(&error),
    }
}

/// The answer with validators: an ETag (the hash of its JSON) and Cache-Control private, no-cache; If-None-Match with it
/// is a 304
pub async fn answer_validated(req: &Req, result: GatewayResult<Value>) -> Response {
    match result {
        Ok(Value::Null) => empty(204),
        Ok(value) => {
            let pretty = req.beautiful();
            let bytes = serde_json::to_vec(&value).unwrap_or_default();
            let body = if pretty {
                serde_json::to_vec_pretty(&value).unwrap_or_default()
            } else {
                Vec::new()
            };
            validated(req, bytes, pretty.then_some(body)).await
        }
        Err(error) => error_response(&error),
    }
}

/// Runs a query and answers it. The rows of a large read are written as JSON by parts while they come from the database,
/// so they are never all in memory; the text waits for the end, that says whether there was an error, its ETag and its
/// length.
pub async fn execute_rows(
    req: &Req,
    schema: &crate::application::schemas::ServedSchema,
    ctx: &crate::application::operations::Ctx,
    body: &Value,
) -> Response {
    if req.beautiful() {
        return answer_rows(req, schema.execute_rows(ctx, body).await).await;
    }
    let (out, mut parts) = tokio::sync::mpsc::unbounded_channel::<Vec<u8>>();
    let encode: lambdaorm::connection::PartEncoder = std::sync::Arc::new(|rows| {
        let mut text = Vec::new();
        for row in &rows {
            text.push(b',');
            serde_json::to_writer(&mut text, row).map_err(|e| lambdaorm::Error::Other(e.to_string()))?;
        }
        Ok(text)
    });
    let result = schema.execute_in_parts(ctx, body, Some((encode, out))).await;
    let Ok(first) = parts.try_recv() else {
        return answer_rows(req, result).await;
    };
    let rest = match result {
        Ok(rest) => rest,
        Err(error) => return error_response(&error),
    };
    let written = tokio::task::spawn_blocking(move || {
        use std::io::Write;
        let mut writer = ChunkedWriter::default();
        writer.write_all(b"[")?;
        // each row has a comma before it: not the first one
        writer.write_all(&first[1..])?;
        while let Ok(part) = parts.try_recv() {
            writer.write_all(&part)?;
        }
        for row in rest.as_list().unwrap_or_default() {
            writer.write_all(b",")?;
            serde_json::to_writer(&mut writer, row)?;
        }
        writer.write_all(b"]")?;
        Ok::<_, std::io::Error>(writer)
    })
    .await;
    match written {
        Ok(Ok(writer)) => {
            let (digest, body, len) = writer.finish();
            respond_validated(req, &digest, body, Some(len))
        }
        Ok(Err(e)) => error_response(&GatewayError::internal(format!(
            "the answer could not be serialized: {e}"
        ))),
        Err(e) => error_response(&GatewayError::internal(format!(
            "the answer could not be serialized: {e}"
        ))),
    }
}

/// [`answer_validated`] for a result of λORM: serialized once to its text, off the runtime, with no tree of serde_json
/// in between (a read of 1000 customers with their orders is tens of MB). Its ETag is hashed while it is written (no
/// second pass over the text), and the result is freed in another task after the answer, not before it (freeing
/// millions of rows takes long).
pub async fn answer_rows(req: &Req, result: GatewayResult<h3lp::Value>) -> Response {
    let value = match result {
        Ok(value) if value.is_null() => return empty(204),
        Ok(value) => value,
        Err(error) => return error_response(&error),
    };
    let pretty = req.beautiful();
    // a small one is serialized here: passing it to another thread costs more
    if !pretty && !crate::application::rows::larger_than(&value, crate::application::rows::SMALL) {
        return match serde_json::to_vec(&value) {
            Ok(bytes) => {
                use sha2::Digest;
                let digest = sha2::Sha256::digest(&bytes);
                respond_validated(req, &digest, Body::from(bytes), None)
            }
            Err(e) => error_response(&GatewayError::internal(format!(
                "the answer could not be serialized: {e}"
            ))),
        };
    }
    let serialized = tokio::task::spawn_blocking(move || {
        let mut writer = ChunkedWriter::default();
        let written = serde_json::to_writer(&mut writer, &value);
        let body = match written {
            Ok(()) if pretty => serde_json::to_vec_pretty(&value).map(Some),
            Ok(()) => Ok(None),
            Err(e) => Err(e),
        };
        // freed apart: the answer does not wait for it
        tokio::task::spawn_blocking(move || drop(value));
        body.map(|body| (writer, body))
    })
    .await;
    match serialized {
        Ok(Ok((writer, pretty))) => {
            let (digest, compact, len) = writer.finish();
            match pretty {
                Some(pretty) => respond_validated(req, &digest, Body::from(pretty), None),
                // the length of the pieces: a client knows how much comes, as with a body in one piece
                None => respond_validated(req, &digest, compact, Some(len)),
            }
        }
        Ok(Err(e)) => error_response(&GatewayError::internal(format!(
            "the answer could not be serialized: {e}"
        ))),
        Err(e) => error_response(&GatewayError::internal(format!(
            "the answer could not be serialized: {e}"
        ))),
    }
}

/// The size of the pieces of a large answer.
const CHUNK: usize = 1 << 20;

/// The text of an answer in pieces of [`CHUNK`] and the SHA-256 of what is written, in the same pass: a text of
/// hundreds of MB in one `Vec` that grows is reallocated and copied again and again (a read of 2 M rows: ~3 s more to
/// serialize); in pieces it is written once and sent as they are.
#[derive(Default)]
struct ChunkedWriter {
    chunks: Vec<Vec<u8>>,
    current: Vec<u8>,
    len: usize,
    hasher: sha2::Sha256,
}

impl ChunkedWriter {
    /// The digest and the pieces as the body of the answer, with its length.
    fn finish(mut self) -> (sha2::digest::Output<sha2::Sha256>, Body, usize) {
        sha2::Digest::update(&mut self.hasher, &self.current);
        let digest = sha2::Digest::finalize(self.hasher);
        if self.chunks.is_empty() {
            return (digest, Body::from(self.current), self.len);
        }
        if !self.current.is_empty() {
            self.chunks.push(std::mem::take(&mut self.current));
        }
        let pieces = self
            .chunks
            .into_iter()
            .map(|chunk| Ok::<_, std::convert::Infallible>(axum::body::Bytes::from(chunk)));
        (digest, Body::from_stream(futures::stream::iter(pieces)), self.len)
    }
}

impl std::io::Write for ChunkedWriter {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        // hashed by whole pieces: the serializer writes a few bytes at a time, and each update has its cost
        if self.current.len() + data.len() > CHUNK && !self.current.is_empty() {
            let full = std::mem::replace(&mut self.current, Vec::with_capacity(CHUNK.max(data.len())));
            sha2::Digest::update(&mut self.hasher, &full);
            self.chunks.push(full);
        }
        self.current.extend_from_slice(data);
        self.len += data.len();
        Ok(data.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// The JSON of an answer (bytes, compact) with its ETag; body: what is sent instead (indented), if not the same
async fn validated(req: &Req, bytes: Vec<u8>, body: Option<Vec<u8>>) -> Response {
    use sha2::Digest;
    let (bytes, digest) = tokio::task::spawn_blocking(move || {
        let digest = sha2::Sha256::digest(&bytes);
        (bytes, digest)
    })
    .await
    .unwrap_or_default();
    respond_validated(req, &digest, Body::from(body.unwrap_or(bytes)), None)
}

/// The answer with its ETag (the first 20 bytes of the SHA-256 of the compact JSON): a 304 if If-None-Match has it
fn respond_validated(req: &Req, digest: &[u8], body: Body, len: Option<usize>) -> Response {
    use base64::Engine;
    let etag = format!(
        "W/\"{}\"",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..20])
    );
    let sent: Vec<&str> = req
        .header("if-none-match")
        .map(|v| v.split(',').map(str::trim).collect())
        .unwrap_or_default();
    let mut response = if sent.contains(&etag.as_str()) || sent.contains(&&etag[2..]) {
        empty(304)
    } else {
        let mut response = text_response(200, "application/json; charset=utf-8", body);
        if let Some(len) = len {
            response
                .headers_mut()
                .insert(header::CONTENT_LENGTH, HeaderValue::from(len));
        }
        response
    };
    if let Ok(v) = HeaderValue::from_str(&etag) {
        response.headers_mut().insert(header::ETAG, v);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    response
}

/// Its connections send each piece of an answer at once. Without it, the last piece, when it doesn't fill a packet, waits
/// until the client acknowledges the one before, which Linux may delay 40 ms
fn without_delay(
    listener: tokio::net::TcpListener,
) -> axum::serve::TapIo<tokio::net::TcpListener, fn(&mut tokio::net::TcpStream)> {
    listener.tap_io(|stream| {
        // a connection without it only is slower
        let _ = stream.set_nodelay(true);
    })
}

/// Listens on a transport's address with an axum app
pub async fn serve(
    name: &str,
    config: &TransportConfig,
    app: axum::Router,
    shutdown: tokio::sync::watch::Receiver<bool>,
) -> std::io::Result<()> {
    let address = format!("{}:{}", config.host, config.port);
    let listener = without_delay(tokio::net::TcpListener::bind(&address).await?);
    crate::infrastructure::log::info(&format!(
        "{name} listening on {address}{}",
        if config.base_path.is_empty() {
            "/"
        } else {
            &config.base_path
        }
    ));
    let mut shutdown = shutdown;
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(async move {
            let _ = shutdown.wait_for(|stop| *stop).await;
        })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes() {
        assert_eq!(percent_decode("iot%2Fv1"), "iot/v1");
        assert_eq!(percent_decode("a%"), "a%");
        let q = parse_query("credential=a%20b&except=current&x");
        assert_eq!(q.get("credential").map(String::as_str), Some("a b"));
        assert_eq!(q.get("x").map(String::as_str), Some(""));
    }

    #[tokio::test]
    async fn a_connection_sends_each_piece_at_once() {
        use axum::serve::Listener;
        let mut listener = without_delay(tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap());
        let address = listener.local_addr().unwrap();
        let (_client, (stream, _)) = tokio::join!(tokio::net::TcpStream::connect(address), listener.accept());
        assert!(stream.nodelay().unwrap());
    }

    #[tokio::test]
    async fn a_request_that_panics_is_answered() {
        async fn boom() -> &'static str {
            panic!("boom")
        }
        let app = axum::Router::new()
            .route("/boom", axum::routing::get(boom))
            .layer(axum::middleware::from_fn(traced));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/boom", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let response = reqwest::get(url).await.unwrap();
        assert_eq!(response.status(), 500);
        let body: Value = response.json().await.unwrap();
        assert_eq!(body["message"], "the request failed unexpectedly: boom");
    }
}
