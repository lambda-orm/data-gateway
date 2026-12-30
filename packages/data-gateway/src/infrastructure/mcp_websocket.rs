//! MCP over WebSocket (not standard; orig: `infrastructure/input/mcp/mcpWebSocketTransport.ts`): the same JSON-RPC
//! messages as the Streamable HTTP, on a socket at `{basePath}/{schema}/mcp`, authenticated in the upgrade (headers, or
//! the subprotocols of a browser). Each message is answered on the socket; a notification is not.

use std::sync::Arc;

use axum::Router;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{FromRequestParts, State, WebSocketUpgrade};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use super::auth::{PROTOCOL, offers_protocol, with_protocol_headers};
use super::endpoint_page;
use super::web::{Gateway, json_response, refusal_response};
use crate::application::mcp::{McpServer, rpc_failure};
use crate::application::operations::Ctx;
use crate::application::schemas::ServedSchema;
use crate::domain::config::TransportConfig;

pub const NAME: &str = "mcpWebSocket";

pub struct McpWebSocketTransport {
    pub config: TransportConfig,
    pub gateway: Arc<Gateway>,
    connections: std::sync::atomic::AtomicUsize,
}

impl std::fmt::Debug for McpWebSocketTransport {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("McpWebSocketTransport").finish_non_exhaustive()
    }
}

impl McpWebSocketTransport {
    pub fn new(config: TransportConfig, gateway: Arc<Gateway>) -> Arc<Self> {
        Arc::new(McpWebSocketTransport {
            config,
            gateway,
            connections: std::sync::atomic::AtomicUsize::new(0),
        })
    }

    pub fn router(self: &Arc<Self>) -> Router {
        Router::new()
            .fallback(handle)
            .layer(axum::middleware::from_fn(crate::infrastructure::web::traced))
            .with_state(Arc::clone(self))
    }

    /// The schema of `{basePath}/{schema}/mcp` (`{basePath}/mcp`, the one at the root)
    fn schema_at(&self, path: &str) -> Option<Arc<ServedSchema>> {
        let relative = path.strip_prefix(self.config.base_path.as_str())?;
        let prefix = relative.strip_suffix("/mcp")?;
        let prefix = if prefix.is_empty() { "/" } else { prefix };
        self.gateway
            .schema_of(NAME, prefix)
            .filter(|(_, rest)| rest.is_empty() || *rest == "/")
            .map(|(s, _)| s)
            .or_else(|| {
                (prefix == "/")
                    .then(|| self.gateway.directory.exposed_on(NAME).find(|s| s.path.is_empty()))
                    .flatten()
            })
    }
}

async fn handle(State(t): State<Arc<McpWebSocketTransport>>, request: axum::extract::Request) -> Response {
    let path = request.uri().path().trim_end_matches('/').to_owned();
    let base = t.config.base_path.as_str();
    if !request.headers().contains_key(axum::http::header::UPGRADE) {
        if request.method() == axum::http::Method::GET && path == base && endpoint_page::wants_html(request.headers()) {
            return endpoint_page::page(&t.gateway, NAME, &t.config);
        }
        if path == format!("{base}/health") {
            return json_response(200, &t.gateway.directory.health(), false);
        }
        return json_response(
            426,
            &json!({ "error": "UpgradeRequired", "message": "connect with WebSocket to {schema}/mcp" }),
            false,
        );
    }
    let Some(schema) = t.schema_at(&path) else {
        return json_response(
            404,
            &json!({ "error": "Not Found", "message": format!("no MCP endpoint at {path}") }),
            false,
        );
    };
    if t.connections.load(std::sync::atomic::Ordering::Relaxed) >= t.config.max_connections {
        return json_response(
            503,
            &json!({ "error": "Service Unavailable", "message": format!("too many connections (maxConnections {})", t.config.max_connections) }),
            false,
        );
    }
    let (mut parts, _) = request.into_parts();
    let headers = with_protocol_headers(&parts.headers);
    let principal = match t
        .gateway
        .authenticator(Some(&schema), &t.config)
        .authenticate(&headers)
        .await
    {
        Ok(p) => p,
        Err(refusal) => return refusal_response(&refusal),
    };
    let ip = parts
        .extensions
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
        .map(|c| c.0.ip().to_string());
    let ws = match WebSocketUpgrade::from_request_parts(&mut parts, &()).await {
        Ok(ws) => ws,
        Err(rejection) => return rejection.into_response(),
    };
    let ws = if offers_protocol(&parts.headers) {
        ws.protocols([PROTOCOL])
    } else {
        ws
    };
    // listed among the sessions of management while it is open
    let seen = t
        .gateway
        .seen(
            &principal,
            NAME,
            &parts.headers,
            ip.clone(),
            super::web::Call {
                schema: Some(schema.path.as_str()),
                what: Some("mcp socket".to_owned()),
                app: None,
            },
        )
        .await;
    let ctx = Ctx {
        principal: principal.with_actor(&[("ip", ip)]),
        transport: NAME,
    };
    ws.on_upgrade(move |socket| async move {
        let sessions = t.gateway.sessions.clone();
        if let (Some(sessions), Some(id)) = (&sessions, &seen) {
            sessions.connected(id, true);
        }
        connection(t, socket, ctx, schema).await;
        if let (Some(sessions), Some(id)) = (&sessions, &seen) {
            sessions.connected(id, false);
        }
    })
    .into_response()
}

async fn connection(t: Arc<McpWebSocketTransport>, socket: WebSocket, ctx: Ctx, schema: Arc<ServedSchema>) {
    use futures::{SinkExt, StreamExt};
    t.connections.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let (mut sink, mut source) = socket.split();
    // every frame goes through one writer: the answers of the messages, each one run on its own
    let (out, mut outgoing) = mpsc::channel::<Message>(64);
    let writer = tokio::spawn(async move {
        while let Some(message) = outgoing.recv().await {
            if let Message::Close(None) = message {
                let _ = sink.close().await;
                break;
            }
            if sink.send(message).await.is_err() {
                break;
            }
        }
    });
    let ctx = Arc::new(ctx);
    while let Some(message) = source.next().await {
        let text = match message {
            Ok(Message::Text(text)) => text.to_string(),
            Ok(Message::Binary(_)) => {
                let error = rpc_failure(&Value::Null, -32700, "Parse error: binary messages are not accepted");
                let _ = out.send(Message::Text(error.to_string().into())).await;
                continue;
            }
            Ok(Message::Close(_)) => {
                let _ = out.send(Message::Close(None)).await;
                break;
            }
            Err(_) => break,
            Ok(_) => continue,
        };
        let (t, ctx, schema, out) = (Arc::clone(&t), Arc::clone(&ctx), Arc::clone(&schema), out.clone());
        tokio::spawn(async move {
            let message: Value = match serde_json::from_str(&text) {
                Ok(m) => m,
                Err(e) => {
                    let error = rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}"));
                    let _ = out.send(Message::Text(error.to_string().into())).await;
                    return;
                }
            };
            let server = McpServer {
                schema: &schema,
                config: &t.gateway.config.mcp,
                uptime: t.gateway.directory.uptime(),
                admin: Some(&t.gateway.admin),
                commands: Some(&t.gateway.commands),
            };
            // its span (L73): under the traceparent of its _meta, else a trace of its own
            let answer =
                crate::infrastructure::telemetry::in_rpc(&message, "mcpWebSocket", server.handle(&ctx, &message)).await;
            if let Some(answer) = answer {
                let _ = out.send(Message::Text(answer.to_string().into())).await;
            }
        });
    }
    drop(out);
    let _ = writer.await;
    t.connections.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
}
