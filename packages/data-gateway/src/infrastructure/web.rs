//! What every HTTP transport shares: the request as the handlers read it, JSON answers and errors as the Node gateway
//! sends them, the gateway they serve.

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::Response;
use serde_json::Value;

use crate::application::admin::AdminService;
use crate::application::catalog::Catalog;
use crate::application::commands::CommandService;
use crate::application::schemas::{Directory, ServedSchema};
use crate::application::sessions::SessionService;
use crate::domain::config::{AuthenticationConfig, Config, TransportConfig};
use crate::domain::error::{GatewayError, GatewayResult};
use crate::infrastructure::auth::{Authenticator, Refusal};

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
    /// The authentication of a schema in a transport: the schema's, else the transport's, else the global one
    pub fn authenticator(&self, schema: Option<&ServedSchema>, transport: &TransportConfig) -> Authenticator {
        let config: AuthenticationConfig = schema
            .and_then(|s| s.settings.authentication.clone())
            .or_else(|| transport.authentication.clone())
            .unwrap_or_else(|| self.config.authentication.clone());
        Authenticator::new(config, Arc::clone(&self.catalog))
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

/// The span of a request (G9): under its `traceparent`, or a new trace; it is in the log lines of the request, it is
/// answered in `traceresponse`, and with `logger.level: debug` each request is a line with its status and time
pub async fn traced(request: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let trace =
        crate::domain::trace::TraceContext::under(request.headers().get("traceparent").and_then(|v| v.to_str().ok()));
    let header = HeaderValue::from_str(&trace.header()).ok();
    let line =
        crate::infrastructure::log::debugging().then(|| format!("{} {}", request.method(), request.uri().path()));
    let started = std::time::Instant::now();
    let mut response = crate::infrastructure::log::TRACE
        .scope(trace.clone(), async move {
            let response = next.run(request).await;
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
    if let Some(header) = header {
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
        response
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from_static("1"));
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

/// [`answer_validated`] for a result of λORM: serialized once to its text, off the runtime, with no tree of serde_json
/// in between (a read of 1000 customers with their orders is tens of MB)
pub async fn answer_rows(req: &Req, result: GatewayResult<h3lp::Value>) -> Response {
    let value = match result {
        Ok(value) if value.is_null() => return empty(204),
        Ok(value) => value,
        Err(error) => return error_response(&error),
    };
    let pretty = req.beautiful();
    let serialized = tokio::task::spawn_blocking(move || {
        let bytes = serde_json::to_vec(&value)?;
        let body = if pretty {
            Some(serde_json::to_vec_pretty(&value)?)
        } else {
            None
        };
        Ok::<_, serde_json::Error>((bytes, body))
    })
    .await;
    match serialized {
        Ok(Ok((bytes, body))) => validated(req, bytes, body).await,
        Ok(Err(e)) => error_response(&GatewayError::internal(format!(
            "the answer could not be serialized: {e}"
        ))),
        Err(e) => error_response(&GatewayError::internal(format!(
            "the answer could not be serialized: {e}"
        ))),
    }
}

/// The JSON of an answer (bytes, compact) with its ETag; body: what is sent instead (indented), if not the same
async fn validated(req: &Req, bytes: Vec<u8>, body: Option<Vec<u8>>) -> Response {
    use base64::Engine;
    use sha2::Digest;
    let (bytes, digest) = tokio::task::spawn_blocking(move || {
        let digest = sha2::Sha256::digest(&bytes);
        (bytes, digest)
    })
    .await
    .unwrap_or_default();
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
        text_response(200, "application/json; charset=utf-8", body.unwrap_or(bytes))
    };
    if let Ok(v) = HeaderValue::from_str(&etag) {
        response.headers_mut().insert(header::ETAG, v);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    response
}

/// Listens on a transport's address with an axum app
pub async fn serve(
    name: &str,
    config: &TransportConfig,
    app: axum::Router,
    shutdown: tokio::sync::watch::Receiver<bool>,
) -> std::io::Result<()> {
    let address = format!("{}:{}", config.host, config.port);
    let listener = tokio::net::TcpListener::bind(&address).await?;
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
}
