//! The λORM API over WebSocket, JSON-RPC 2.0 (orig: `infrastructure/input/websocket/webSocketTransport.ts`): a
//! connection per schema route, authenticated in the upgrade (headers, or the subprotocols of a browser); the root
//! (without a schema there) answers general.* and gateway.schemas. Besides answers it notifies schema.statusChanged and
//! workspace.changed; query.stream sends its rows in query.rows notifications.

use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{FromRequestParts, State, WebSocketUpgrade};
use axum::http::Method;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use tokio::sync::{Mutex, mpsc};

use super::auth::{PROTOCOL, offers_protocol, with_protocol_headers};
use super::endpoint_page;
use super::web::{Gateway, error_response, json_response, refusal_response, text_response};
use crate::application::operations::Ctx;
use crate::application::rpc;
use crate::application::schemas::{ServedSchema, now_iso};
use crate::application::subscriptions::Subscriptions;
use crate::domain::config::TransportConfig;
use crate::domain::error::GatewayError;

pub const NAME: &str = "webSocket";
/// the subscriptions at a time on one connection
const MAX_SUBSCRIPTIONS: usize = 100;
/// a subscribed query is run again at most once in this time, however many writes arrive
const SUBSCRIPTION_DEBOUNCE: std::time::Duration = std::time::Duration::from_millis(200);

pub struct WebSocketTransport {
    pub config: TransportConfig,
    pub gateway: Arc<Gateway>,
    connections: std::sync::atomic::AtomicUsize,
}

impl std::fmt::Debug for WebSocketTransport {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("WebSocketTransport").finish_non_exhaustive()
    }
}

impl WebSocketTransport {
    pub fn new(config: TransportConfig, gateway: Arc<Gateway>) -> Arc<Self> {
        Arc::new(WebSocketTransport {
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

    fn route(&self, schema: &ServedSchema) -> String {
        let route = format!(
            "{}{}",
            self.config.base_path,
            if schema.path.is_empty() {
                String::new()
            } else {
                format!("/{}", schema.path)
            }
        );
        if route.is_empty() { "/".into() } else { route }
    }

    fn status(&self) -> Value {
        let schemas: Vec<Value> = self
            .gateway
            .directory
            .exposed_on(NAME)
            .map(|s| json!({ "path": s.path, "url": self.route(&s) }))
            .collect();
        json!({ "transport": NAME, "schemas": schemas,
            "connections": self.connections.load(std::sync::atomic::Ordering::Relaxed), "max": self.config.max_connections })
    }

    fn asyncapi(&self) -> Value {
        let yaml: serde_yaml_ng::Value = serde_yaml_ng::from_str(include_str!("../../assets/websocket-asyncapi.yaml"))
            .unwrap_or(serde_yaml_ng::Value::Null);
        let mut document = serde_json::to_value(yaml).unwrap_or_default();
        let servers: serde_json::Map<String, Value> = self
            .gateway
            .directory
            .exposed_on(NAME)
            .map(|s| {
                (
                    if s.path.is_empty() { "root".to_owned() } else { s.path.clone() },
                    json!({ "host": format!("localhost:{}", self.config.port), "protocol": "ws", "pathname": self.route(&s) }),
                )
            })
            .collect();
        document["servers"] = Value::Object(servers);
        // each method with its parameters and an example (the document has one operation for all of them)
        document["x-methods"] = endpoint_page::websocket_methods().clone();
        document
    }
}

async fn handle(State(t): State<Arc<WebSocketTransport>>, request: axum::extract::Request) -> Response {
    let path = request.uri().path().trim_end_matches('/').to_owned();
    let path = if path.is_empty() { "/".to_owned() } else { path };
    let base = t.config.base_path.as_str();
    let upgrading = request.headers().contains_key(axum::http::header::UPGRADE);
    if !upgrading {
        if request.method() == Method::GET {
            let root = if base.is_empty() { "/" } else { base };
            if path == root && endpoint_page::wants_html(request.headers()) {
                return endpoint_page::page(&t.gateway, NAME, &t.config);
            }
            if path == format!("{base}/status") {
                return json_response(200, &t.status(), false);
            }
            if path == format!("{base}/health") {
                return json_response(200, &t.gateway.directory.health(), false);
            }
            if path == format!("{base}/asyncapi.json") {
                return json_response(200, &t.asyncapi(), false);
            }
            if path == format!("{base}/asyncapi") {
                return text_response(
                    200,
                    "application/yaml",
                    serde_yaml_ng::to_string(&t.asyncapi()).unwrap_or_default(),
                );
            }
        }
        return json_response(
            426,
            &json!({ "error": "UpgradeRequired", "message": "connect with WebSocket to a schema route" }),
            false,
        );
    }
    let schema = t.gateway.directory.exposed_on(NAME).find(|s| t.route(s) == path);
    let at_root = schema.is_none() && path == if base.is_empty() { "/" } else { base };
    if schema.is_none() && !at_root {
        return json_response(
            404,
            &json!({ "error": "Not Found", "message": format!("no schema at {path}") }),
            false,
        );
    }
    if t.connections.load(std::sync::atomic::Ordering::Relaxed) >= t.config.max_connections {
        return json_response(
            503,
            &json!({ "error": "Service Unavailable", "message": format!("too many connections (maxConnections {})", t.config.max_connections) }),
            false,
        );
    }
    let (mut parts, _) = request.into_parts();
    let headers = with_protocol_headers(&parts.headers);
    let authenticator = t.gateway.authenticator(schema.as_deref(), &t.config);
    let principal = match authenticator.authenticate(&headers).await {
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
                schema: schema.as_ref().map(|s| s.path.as_str()),
                what: Some("websocket socket".to_owned()),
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

/// The streams of a connection, by the id of their request
type Streams = Arc<Mutex<HashMap<String, tokio::task::JoinHandle<()>>>>;

async fn connection(t: Arc<WebSocketTransport>, socket: WebSocket, ctx: Ctx, schema: Option<Arc<ServedSchema>>) {
    use futures::{SinkExt, StreamExt};
    t.connections.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let (mut sink, mut source) = socket.split();
    // every frame goes through one writer: answers, notifications and the rows of the streams
    let (out, mut outgoing) = mpsc::channel::<Message>(64);
    let writer = tokio::spawn(async move {
        while let Some(message) = outgoing.recv().await {
            if let Message::Close(None) = message {
                // the client closed: its close is answered (queued by tungstenite) when the sink is closed
                let _ = sink.close().await;
                break;
            }
            let close = matches!(message, Message::Close(_));
            if sink.send(message).await.is_err() || close {
                break;
            }
        }
    });
    let mut events = t.gateway.directory.events.subscribe();
    let streams: Streams = Arc::new(Mutex::new(HashMap::new()));
    // the subscriptions of the connection (docs/SUBSCRIPTIONS.md): what they tell goes out as notifications
    let subscriptions = schema.as_ref().map(|schema| {
        let (emit, mut told) = mpsc::channel::<(&'static str, Value)>(64);
        let out = out.clone();
        tokio::spawn(async move {
            while let Some((method, params)) = told.recv().await {
                let text = json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string();
                if out.send(Message::Text(text.into())).await.is_err() {
                    break;
                }
            }
        });
        Arc::new(Subscriptions::new(
            Arc::clone(schema),
            ctx.clone(),
            emit,
            MAX_SUBSCRIPTIONS,
            SUBSCRIPTION_DEBOUNCE,
        ))
    });
    let ctx = Arc::new(ctx);
    loop {
        tokio::select! {
            event = events.recv() => {
                let Ok(event) = event else { continue };
                let ours = match &schema {
                    None => event.method == "workspace.changed",
                    // how the backups go, only to who may see them
                    Some(s) if event.method.starts_with("backup.") || event.method.starts_with("stageBackup.") => s.path == event.path && s.sees_backups(&ctx),
                    Some(s) => s.path == event.path,
                };
                if ours {
                    let text = json!({ "jsonrpc": "2.0", "method": event.method, "params": event.params }).to_string();
                    if out.send(Message::Text(text.into())).await.is_err() { break; }
                }
            }
            message = source.next() => {
                let text = match message {
                    Some(Ok(Message::Text(text))) => text.to_string(),
                    Some(Ok(Message::Binary(_))) => {
                        let error = json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "parse error: binary messages are not accepted" } });
                        let _ = out.send(Message::Text(error.to_string().into())).await;
                        continue;
                    }
                    Some(Ok(Message::Close(_))) => {
                        // the close answered: the client sees a clean close
                        let _ = out.send(Message::Close(None)).await;
                        break;
                    }
                    None | Some(Err(_)) => break,
                    Some(Ok(_)) => continue,
                };
                let t = Arc::clone(&t);
                let ctx = Arc::clone(&ctx);
                let schema = schema.clone();
                let out = out.clone();
                let streams = Arc::clone(&streams);
                let subscriptions = subscriptions.clone();
                // each request runs on its own: a slow one doesn't hold the others
                // its span (G9, L73): a SERVER span named by its method, under the traceparent of the message, else
                // a trace of its own
                let message = serde_json::from_str::<Value>(&text).unwrap_or(Value::Null);
                tokio::spawn(async move {
                    let answer = crate::infrastructure::telemetry::in_rpc(&message, "webSocket", async {
                        let run = request(&t, &ctx, schema, subscriptions.as_deref(), &text, &out, &streams);
                        match crate::domain::error::contained(run).await {
                            Ok(answer) => answer,
                            Err(error) => message
                                .get("id")
                                .map(|id| json!({ "jsonrpc": "2.0", "id": id, "error": error.rpc_error() })),
                        }
                    })
                    .await;
                    if let Some(answer) = answer {
                        let _ = out.send(Message::Text(answer.to_string().into())).await;
                    }
                });
            }
        }
    }
    for (_, task) in streams.lock().await.drain() {
        task.abort();
    }
    drop(out);
    let _ = writer.await;
    t.connections.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
}

/// One message: its answer (none for a notification, or for a stream, which answers itself)
async fn request(
    t: &WebSocketTransport,
    ctx: &Ctx,
    schema: Option<Arc<ServedSchema>>,
    subscriptions: Option<&Subscriptions>,
    text: &str,
    out: &mpsc::Sender<Message>,
    streams: &Streams,
) -> Option<Value> {
    let message: Value = match serde_json::from_str(text) {
        Ok(m) => m,
        Err(e) => {
            return Some(
                json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": format!("parse error: {e}") } }),
            );
        }
    };
    let method = message.get("method").and_then(Value::as_str);
    if !message.is_object() || message.get("jsonrpc").and_then(Value::as_str) != Some("2.0") || method.is_none() {
        return Some(
            json!({ "jsonrpc": "2.0", "id": message.get("id").cloned().unwrap_or(Value::Null),
            "error": { "code": -32600, "message": "invalid request: one JSON-RPC 2.0 object with a method (no batches)" } }),
        );
    }
    let method = method.unwrap_or_default();
    let notification = message.get("id").is_none();
    let id = message.get("id").cloned().unwrap_or(Value::Null);
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let result: Result<Value, GatewayError> = match (method, &schema) {
        ("query.stream", Some(schema)) => {
            if notification {
                Err(GatewayError::rpc(
                    -32602,
                    "query.stream needs an id: its rows come in query.rows with it",
                ))
            } else {
                return stream(schema, ctx, id, &params, out, streams).await;
            }
        }
        ("query.cancel", _) => {
            let key = params.get("id").cloned().unwrap_or(Value::Null).to_string();
            let task = streams.lock().await.remove(&key);
            let cancelled = task.is_some();
            if let Some(task) = task {
                task.abort();
            }
            Ok(json!({ "cancelled": cancelled }))
        }
        ("gateway.schemas", s) if s.as_ref().is_none_or(|s| s.path.is_empty()) => {
            Ok(json!(t.gateway.directory.states()))
        }
        ("gateway.schemas", _) => Err(GatewayError::rpc(
            -32601,
            "gateway.schemas is a method of the root connection",
        )),
        ("subscribe.entity", Some(_)) => match subscriptions {
            Some(s) => s.entity(params.get("entity")),
            None => Err(GatewayError::not_implemented("subscriptions")),
        },
        ("subscribe.query", Some(_)) => match subscriptions {
            Some(s) => s.query(&params).await,
            None => Err(GatewayError::not_implemented("subscriptions")),
        },
        ("unsubscribe", Some(_)) => match subscriptions {
            Some(s) => s.unsubscribe(params.get("subscription")),
            None => Err(GatewayError::not_implemented("subscriptions")),
        },
        (method, Some(schema)) => rpc::dispatch(schema, ctx, method, &params, t.gateway.directory.uptime()).await,
        ("general.version", None) => Ok(t.gateway.directory.version()),
        ("general.health", None) => Ok(t.gateway.directory.health()),
        ("general.ping", None) => Ok(json!({ "message": "pong", "time": now_iso() })),
        (method, None) => Err(GatewayError::rpc(
            -32601,
            format!("method \"{method}\" not found at the root: connect to a schema route"),
        )),
    };
    if notification {
        return None;
    }
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error.rpc_error() }),
    })
}

/// A read in streaming: its batches as query.rows { id, rows }, then its answer { rows: n } (cancelled: true when
/// query.cancel stopped it)
async fn stream(
    schema: &ServedSchema,
    ctx: &Ctx,
    id: Value,
    params: &Value,
    out: &mpsc::Sender<Message>,
    streams: &Streams,
) -> Option<Value> {
    let key = id.to_string();
    if streams.lock().await.contains_key(&key) {
        return Some(
            json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32602, "message": format!("a stream with the id {key} is running") } }),
        );
    }
    let mut receiver = match schema.stream(ctx, params).await {
        Ok(r) => r,
        Err(error) => {
            return Some(json!({ "jsonrpc": "2.0", "id": id, "error": error.rpc_error() }));
        }
    };
    let out = out.clone();
    let registry = Arc::clone(streams);
    let task_key = key.clone();
    let mut lock = streams.lock().await;
    let task = tokio::spawn(async move {
        let mut total = 0usize;
        let mut failure = None;
        while let Some(batch) = receiver.recv().await {
            match batch {
                Ok(batch) => {
                    // an event of the trace (options.trace), as it happens
                    if let Some(event) = &batch.trace {
                        let frame = json!({ "jsonrpc": "2.0", "method": "query.trace", "params": { "id": id, "event": event } });
                        if out.send(Message::Text(frame.to_string().into())).await.is_err() {
                            return;
                        }
                        continue;
                    }
                    total += batch.rows;
                    // the rows are already JSON: the frame is written around them
                    let frame = format!(
                        r#"{{"jsonrpc":"2.0","method":"query.rows","params":{{"id":{id},"rows":{}}}}}"#,
                        batch.array()
                    );
                    // the next batch is read when this one left
                    if out.send(Message::Text(frame.into())).await.is_err() {
                        return;
                    }
                }
                Err(error) => {
                    failure = Some(error);
                    break;
                }
            }
        }
        registry.lock().await.remove(&task_key);
        let answer = match failure {
            Some(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error.rpc_error() }),
            None => json!({ "jsonrpc": "2.0", "id": id, "result": { "rows": total } }),
        };
        let _ = out.send(Message::Text(answer.to_string().into())).await;
    });
    lock.insert(key, task);
    None
}

/// For the errors of the upgrade itself
#[allow(dead_code)]
fn refused(error: &GatewayError) -> Response {
    error_response(error)
}
