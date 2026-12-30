//! MCP over Streamable HTTP (orig: `infrastructure/input/mcp/mcpHttpTransport.ts`): `POST {basePath}/{schema}/mcp`
//! with one JSON-RPC message, answered in JSON; stateless (no Mcp-Session-Id, no GET stream). A notification is 202.
//! With `legacySse`, also the HTTP+SSE of MCP 2024-11-05: `GET {schema}/sse` opens a stream whose first event
//! (`endpoint`) names where to POST the messages (`{schema}/messages?sessionId=…`), answered as `message` events of it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::State;
use axum::http::Method;
use axum::response::Response;
use serde_json::{Value, json};

use super::endpoint_page;
use super::web::{Gateway, Req, empty, json_response, refusal_response};
use crate::application::mcp::{McpServer, rpc_failure};
use crate::application::operations::Ctx;
use crate::domain::config::TransportConfig;

pub const NAME: &str = "mcpHttp";

pub struct McpHttpTransport {
    pub config: TransportConfig,
    pub gateway: Arc<Gateway>,
    /// the streams of the legacy SSE open, by their session id
    sessions: Mutex<HashMap<String, SseSession>>,
    /// the client each caller said it is in its initialize (clientInfo: name, version), by credential, user agent and
    /// IP: stateless, the other requests don't say it
    clients: Mutex<HashMap<String, Value>>,
}

/// A stream of the legacy SSE: where its answers go, its schema and who opened it
struct SseSession {
    sender: tokio::sync::mpsc::Sender<Value>,
    schema: Arc<crate::application::schemas::ServedSchema>,
    ctx: Arc<Ctx>,
}

/// Removes its session when its stream ends (the client closed it)
struct SessionGuard {
    transport: Arc<McpHttpTransport>,
    id: String,
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        if let Ok(mut sessions) = self.transport.sessions.lock() {
            sessions.remove(&self.id);
        }
    }
}

impl std::fmt::Debug for McpHttpTransport {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("McpHttpTransport").finish_non_exhaustive()
    }
}

impl McpHttpTransport {
    pub fn new(config: TransportConfig, gateway: Arc<Gateway>) -> Arc<Self> {
        Arc::new(McpHttpTransport {
            config,
            gateway,
            sessions: Mutex::default(),
            clients: Mutex::default(),
        })
    }

    pub fn router(self: &Arc<Self>) -> Router {
        Router::new()
            .fallback(handle)
            .layer(axum::middleware::from_fn(crate::infrastructure::web::traced))
            .with_state(Arc::clone(self))
    }
}

async fn handle(State(t): State<Arc<McpHttpTransport>>, request: axum::extract::Request) -> Response {
    let req = match Req::read(request, t.gateway.config.server.request_body_size).await {
        Ok(req) => req,
        Err(response) => return response,
    };
    let base = t.config.base_path.as_str();
    let relative = req
        .path
        .strip_prefix(base)
        .unwrap_or("")
        .trim_end_matches('/')
        .to_owned();
    if req.method == Method::GET
        && relative.is_empty()
        && req.path.starts_with(base)
        && endpoint_page::wants_html(&req.headers)
    {
        return endpoint_page::page(&t.gateway, NAME, &t.config);
    }
    if req.method == Method::GET && (relative == "/health" || relative.is_empty() && base.is_empty()) {
        return json_response(200, &t.gateway.directory.health(), false);
    }
    if t.config.legacy_sse {
        if let Some(prefix) = relative.strip_suffix("/sse")
            && req.method == Method::GET
            && let Some(schema) = schema_at(&t, prefix)
        {
            return open_sse(&t, &req, schema, prefix).await;
        }
        if let Some(prefix) = relative.strip_suffix("/messages")
            && req.method == Method::POST
            && schema_at(&t, prefix).is_some()
        {
            return sse_message(&t, &req).await;
        }
    }
    let found = relative
        .strip_suffix("/mcp")
        .map(|prefix| {
            if prefix.is_empty() {
                "/".to_owned()
            } else {
                prefix.to_owned()
            }
        })
        .and_then(|prefix| {
            t.gateway
                .schema_of(NAME, &prefix)
                .filter(|(_, rest)| rest.is_empty() || *rest == "/")
                .map(|(s, _)| Arc::clone(&s))
        })
        .or_else(|| {
            // the only schema at the root: {basePath}/mcp
            (relative == "/mcp")
                .then(|| t.gateway.directory.exposed_on(NAME).find(|s| s.path.is_empty()))
                .flatten()
        });
    let Some(schema) = found else {
        return json_response(
            404,
            &json!({ "error": "Not Found", "message": format!("no MCP endpoint at {}", req.path) }),
            false,
        );
    };
    if req.method != Method::POST {
        // stateless: no stream to open (GET) and no session to end (DELETE)
        let mut response = json_response(
            405,
            &rpc_failure(
                &Value::Null,
                -32000,
                "Method not allowed: this endpoint is stateless, use POST",
            ),
            false,
        );
        response
            .headers_mut()
            .insert(axum::http::header::ALLOW, axum::http::HeaderValue::from_static("POST"));
        return response;
    }
    let principal = match t
        .gateway
        .authenticator(Some(&schema), &t.config)
        .authenticate(&req.headers)
        .await
    {
        Ok(p) => p.with_actor(&[("ip", req.ip())]),
        Err(refusal) => return refusal_response(&refusal),
    };
    let message: Value = match serde_json::from_slice(&req.body) {
        Ok(m) => m,
        Err(e) => {
            return json_response(
                400,
                &rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}")),
                false,
            );
        }
    };
    // listed among the sessions of management: its user, its roles, its client (clientInfo of its initialize)
    let caller = format!(
        "{}\u{0}{}\u{0}{}",
        principal.name,
        req.header("user-agent").unwrap_or_default(),
        req.ip().unwrap_or_default()
    );
    let first = match &message {
        Value::Array(list) => list.first(),
        one => Some(one),
    };
    if let Some(info) = first
        .filter(|m| m["method"] == "initialize")
        .and_then(|m| m.pointer("/params/clientInfo"))
        .filter(|i| i.is_object())
    {
        let mut clients = t.clients.lock().expect("mcp clients");
        if clients.len() > 1000 {
            clients.clear();
        }
        clients.insert(caller.clone(), info.clone());
    }
    let app = t.clients.lock().expect("mcp clients").get(&caller).cloned();
    let what = first.map(
        |m| match (m["method"].as_str(), m.pointer("/params/name").and_then(Value::as_str)) {
            (Some("tools/call"), Some(tool)) => format!("tools/call {tool}"),
            (Some(method), _) => method.to_owned(),
            _ => "mcp".to_owned(),
        },
    );
    t.gateway
        .seen(
            &principal,
            NAME,
            &req.headers,
            req.ip(),
            super::web::Call {
                schema: Some(&schema.path),
                what,
                app: app.as_ref(),
            },
        )
        .await;
    let ctx = Ctx {
        principal,
        transport: NAME,
    };
    let server = McpServer {
        schema: &schema,
        config: &t.gateway.config.mcp,
        uptime: t.gateway.directory.uptime(),
        admin: Some(&t.gateway.admin),
        commands: Some(&t.gateway.commands),
    };
    let messages = match message {
        Value::Array(list) => list,
        one => vec![one],
    };
    let mut answers = Vec::new();
    for message in &messages {
        // its span (L73): under the traceparent of its _meta, else under the span of the HTTP request
        let answer = crate::infrastructure::telemetry::in_rpc(message, "mcpHttp", server.handle(&ctx, message)).await;
        if let Some(answer) = answer {
            answers.push(answer);
        }
    }
    match answers.len() {
        0 => empty(202),
        1 if messages.len() == 1 => json_response(200, &answers.remove(0), false),
        _ => json_response(200, &Value::Array(answers), false),
    }
}

/// The schema at a route (`/{schema}`, or `` for the one at the root)
fn schema_at(t: &McpHttpTransport, prefix: &str) -> Option<Arc<crate::application::schemas::ServedSchema>> {
    let prefix = if prefix.is_empty() { "/" } else { prefix };
    t.gateway
        .schema_of(NAME, prefix)
        .filter(|(_, rest)| rest.is_empty() || *rest == "/")
        .map(|(s, _)| s)
        .or_else(|| {
            (prefix == "/")
                .then(|| t.gateway.directory.exposed_on(NAME).find(|s| s.path.is_empty()))
                .flatten()
        })
}

/// GET {schema}/sse: a stream whose first event says where to POST the messages; its answers come in it
async fn open_sse(
    t: &Arc<McpHttpTransport>,
    req: &Req,
    schema: Arc<crate::application::schemas::ServedSchema>,
    prefix: &str,
) -> Response {
    use futures::StreamExt;
    let principal = match t
        .gateway
        .authenticator(Some(&schema), &t.config)
        .authenticate(&req.headers)
        .await
    {
        Ok(p) => p.with_actor(&[("ip", req.ip())]),
        Err(refusal) => return refusal_response(&refusal),
    };
    let id = uuid::Uuid::new_v4().to_string();
    let (sender, receiver) = tokio::sync::mpsc::channel::<Value>(64);
    if let Ok(mut sessions) = t.sessions.lock() {
        sessions.insert(
            id.clone(),
            SseSession {
                sender,
                schema,
                ctx: Arc::new(Ctx {
                    principal,
                    transport: NAME,
                }),
            },
        );
    }
    let guard = SessionGuard {
        transport: Arc::clone(t),
        id: id.clone(),
    };
    let endpoint = format!("{}{prefix}/messages?sessionId={id}", t.config.base_path);
    let first = futures::stream::once(async move {
        Ok::<_, std::convert::Infallible>(axum::body::Bytes::from(format!(
            "event: endpoint\ndata: {endpoint}\n\n"
        )))
    });
    let rest = futures::stream::unfold((receiver, guard), |(mut receiver, guard)| async move {
        let text = tokio::select! {
            message = receiver.recv() => message.map(|m| format!("event: message\ndata: {m}\n\n")),
            // a comment now and then: proxies don't close a quiet stream
            () = tokio::time::sleep(std::time::Duration::from_secs(25)) => Some(": ping\n\n".to_owned()),
        };
        text.map(|text| (Ok(axum::body::Bytes::from(text)), (receiver, guard)))
    });
    let mut response = Response::new(axum::body::Body::from_stream(first.chain(rest)));
    let headers = response.headers_mut();
    headers.insert(
        axum::http::header::CONTENT_TYPE,
        axum::http::HeaderValue::from_static("text/event-stream"),
    );
    headers.insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-cache"),
    );
    response
}

/// POST {schema}/messages?sessionId=…: a message of an open stream, whose answer goes in it (202 here)
async fn sse_message(t: &Arc<McpHttpTransport>, req: &Req) -> Response {
    let found = req.query.get("sessionId").and_then(|id| {
        t.sessions.lock().ok().and_then(|sessions| {
            sessions
                .get(id)
                .map(|s| (s.sender.clone(), Arc::clone(&s.schema), Arc::clone(&s.ctx)))
        })
    });
    let Some((sender, schema, ctx)) = found else {
        return json_response(
            404,
            &rpc_failure(
                &Value::Null,
                -32000,
                "no open stream with that sessionId (GET …/sse first)",
            ),
            false,
        );
    };
    // who posts is who opened the stream
    match t
        .gateway
        .authenticator(Some(&schema), &t.config)
        .authenticate(&req.headers)
        .await
    {
        Ok(p) if p.name == ctx.principal.name => {}
        Ok(_) => {
            return json_response(
                403,
                &rpc_failure(&Value::Null, -32000, "the stream is of another credential"),
                false,
            );
        }
        Err(refusal) => return refusal_response(&refusal),
    }
    let message: Value = match serde_json::from_slice(&req.body) {
        Ok(m) => m,
        Err(e) => {
            return json_response(
                400,
                &rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}")),
                false,
            );
        }
    };
    let gateway = Arc::clone(&t.gateway);
    tokio::spawn(async move {
        let server = McpServer {
            schema: &schema,
            config: &gateway.config.mcp,
            uptime: gateway.directory.uptime(),
            admin: Some(&gateway.admin),
            commands: Some(&gateway.commands),
        };
        let messages = match message {
            Value::Array(list) => list,
            one => vec![one],
        };
        for message in &messages {
            let answer =
                crate::infrastructure::telemetry::in_rpc(message, "mcpHttp", server.handle(&ctx, message)).await;
            if let Some(answer) = answer {
                let _ = sender.send(answer).await;
            }
        }
    });
    empty(202)
}
