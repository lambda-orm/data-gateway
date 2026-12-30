//! The MCP of management over a connection that stays open, besides `POST {basePath}/admin/mcp`: a WebSocket at the same
//! route, and the HTTP+SSE of MCP 2024-11-05 (`GET {basePath}/admin/sse`, whose first event says where to POST the
//! messages). Both need the session of management. It ends with them: each message authenticates it again, with the
//! permissions its credential has then, and what is open is closed when it ends.

use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::WebSocketUpgrade;
use axum::extract::ws::{CloseFrame, Message, WebSocket};
use axum::http::{HeaderMap, HeaderValue, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use super::auth::{PROTOCOL, offers_protocol, session_from_protocols, with_protocol_headers};
use super::events::SESSION_ENDED;
use super::http::{SESSION_HEADER, principal_of};
use super::telemetry::in_rpc;
use super::web::{Gateway, Req, empty, error_response, json_response};
use crate::application::admin_mcp::AdminMcpServer;
use crate::application::mcp::rpc_failure;
use crate::application::sessions::{Authenticated, SessionService};
use crate::domain::auth::Principal;
use crate::domain::error::GatewayError;

/// What is open: how many connections (of `maxConnections` of management) and the streams, by their id
#[derive(Default)]
pub struct AdminMcpStreams {
    open: AtomicUsize,
    streams: Mutex<HashMap<String, Stream>>,
}

/// A stream of HTTP+SSE: where its answers go and the session that opened it
struct Stream {
    sender: mpsc::Sender<Value>,
    session: String,
}

/// A connection counted while it is open; that of a stream also removes it
struct Slot {
    all: Arc<AdminMcpStreams>,
    stream: Option<String>,
}

impl Slot {
    fn take(all: &Arc<AdminMcpStreams>, max: usize) -> Result<Self, Response> {
        let slot = Slot {
            all: Arc::clone(all),
            stream: None,
        };
        // counted before it is compared: two at once don't both take the last one
        if all.open.fetch_add(1, Ordering::Relaxed) >= max {
            return Err(json_response(
                503,
                &json!({ "error": "Service Unavailable", "message": format!("too many connections (maxConnections {max})") }),
                false,
            ));
        }
        Ok(slot)
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        self.all.open.fetch_sub(1, Ordering::Relaxed);
        if let (Some(id), Ok(mut streams)) = (&self.stream, self.all.streams.lock()) {
            streams.remove(id);
        }
    }
}

/// Runs a message, or each one of a batch, and sends what it answers
async fn run(gateway: &Gateway, who: &Principal, message: Value, answers: &mpsc::Sender<Value>) {
    let server = AdminMcpServer {
        admin: &gateway.admin,
        commands: &gateway.commands,
        writes: gateway.config.mcp.admin_writes,
    };
    let messages = match message {
        Value::Array(list) => list,
        one => vec![one],
    };
    for message in &messages {
        if let Some(answer) = in_rpc(message, "management", server.handle(who, message)).await
            && answers.send(answer).await.is_err()
        {
            return;
        }
    }
}

/// Waits until a session ends, and says why: at once when it ends in this replica, within seconds in another
async fn ended(sessions: &SessionService, id: &str) -> GatewayError {
    let mut told = sessions.ended.subscribe();
    let mut check = tokio::time::interval(Duration::from_secs(5));
    let id = id.to_owned();
    loop {
        tokio::select! {
            end = told.recv() => match end {
                Ok((ended, error)) if ended == id => return error,
                Ok(_) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(tokio::sync::broadcast::error::RecvError::Closed) => tokio::time::sleep(Duration::from_secs(5)).await,
            },
            _ = check.tick() => {
                if let Some((_, error)) = sessions.check(std::slice::from_ref(&id)).await.into_iter().next() {
                    return error;
                }
            }
        }
    }
}

// ─── WebSocket ──────────────────────────────────────────────────────────────

/// The upgrade at `{basePath}/admin/mcp`: the session in its header or, from a browser, in the subprotocols
pub async fn upgrade(
    all: &Arc<AdminMcpStreams>,
    gateway: Arc<Gateway>,
    max: usize,
    ws: WebSocketUpgrade,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> Response {
    let Some(sessions) = gateway.sessions.clone() else {
        return error_response(&GatewayError::not_found("no MCP here"));
    };
    let token = with_protocol_headers(headers)
        .get(SESSION_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|t| t.trim().to_owned())
        .or_else(|| session_from_protocols(headers));
    let ip = peer.map(|p| p.ip().to_string());
    let auth = match sessions
        .authenticate(token.as_deref(), ip.as_deref(), &gateway.catalog)
        .await
    {
        Ok(auth) => auth,
        Err(error) => return error_response(&error),
    };
    let slot = match Slot::take(all, max) {
        Ok(slot) => slot,
        Err(response) => return response,
    };
    let ws = if offers_protocol(headers) {
        ws.protocols([PROTOCOL])
    } else {
        ws
    };
    let token = token.unwrap_or_default();
    ws.max_message_size(gateway.config.server.request_body_size)
        .on_upgrade(move |socket| async move {
            connected(gateway, sessions, socket, auth.session.id, token, ip).await;
            drop(slot);
        })
        .into_response()
}

async fn connected(
    gateway: Arc<Gateway>,
    sessions: Arc<SessionService>,
    mut socket: WebSocket,
    id: String,
    token: String,
    ip: Option<String>,
) {
    let (answers, mut answered) = mpsc::channel::<Value>(64);
    let end = ended(&sessions, &id);
    tokio::pin!(end);
    let mut ping = tokio::time::interval(Duration::from_secs(25));
    let mut alive = true;
    let error = loop {
        tokio::select! {
            error = &mut end => break error,
            Some(answer) = answered.recv() => {
                if socket.send(Message::Text(answer.to_string().into())).await.is_err() { return; }
            }
            _ = ping.tick() => {
                if !alive || socket.send(Message::Ping(Bytes::new())).await.is_err() { return; }
                alive = false;
            }
            message = socket.recv() => {
                alive = true;
                let text = match message {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Binary(_))) => {
                        let refused = rpc_failure(&Value::Null, -32700, "Parse error: binary messages are not accepted");
                        if socket.send(Message::Text(refused.to_string().into())).await.is_err() { return; }
                        continue;
                    }
                    Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
                    Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                };
                let message: Value = match serde_json::from_str(&text) {
                    Ok(message) => message,
                    Err(e) => {
                        let refused = rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}"));
                        if socket.send(Message::Text(refused.to_string().into())).await.is_err() { return; }
                        continue;
                    }
                };
                // as each request of REST: it renews the session, and its permissions are those of now
                let auth = match sessions.authenticate(Some(&token), ip.as_deref(), &gateway.catalog).await {
                    Ok(auth) => auth,
                    Err(error) => break error,
                };
                let who = principal_of(&auth, ip.clone());
                let (gateway, answers) = (Arc::clone(&gateway), answers.clone());
                tokio::spawn(async move { run(&gateway, &who, message, &answers).await });
            }
        }
    };
    let _ = socket
        .send(Message::Close(Some(CloseFrame {
            code: SESSION_ENDED,
            reason: error.name.clone().into(),
        })))
        .await;
}

// ─── HTTP+SSE ───────────────────────────────────────────────────────────────

/// `GET {basePath}/admin/sse`: the stream where the answers of its messages come
pub fn open(
    all: &Arc<AdminMcpStreams>,
    gateway: &Gateway,
    auth: &Authenticated,
    base_path: &str,
    max: usize,
) -> Response {
    use futures::StreamExt;
    let Some(sessions) = gateway.sessions.clone() else {
        return error_response(&GatewayError::not_found("no MCP here"));
    };
    let mut slot = match Slot::take(all, max) {
        Ok(slot) => slot,
        Err(response) => return response,
    };
    let id = uuid::Uuid::new_v4().to_string();
    let session = auth.session.id.clone();
    let (sender, receiver) = mpsc::channel::<Value>(64);
    if let Ok(mut streams) = all.streams.lock() {
        streams.insert(
            id.clone(),
            Stream {
                sender,
                session: session.clone(),
            },
        );
    }
    slot.stream = Some(id.clone());
    let first = futures::stream::once(std::future::ready(Ok::<_, Infallible>(Bytes::from(format!(
        "event: endpoint\ndata: {base_path}/admin/messages?sessionId={id}\n\n"
    )))));
    let rest = futures::stream::unfold((receiver, slot), |(mut receiver, slot)| async move {
        let text = tokio::select! {
            message = receiver.recv() => message.map(|m| format!("event: message\ndata: {m}\n\n")),
            // a comment now and then: proxies don't close a quiet stream
            () = tokio::time::sleep(Duration::from_secs(25)) => Some(": ping\n\n".to_owned()),
        };
        text.map(|text| (Ok(Bytes::from(text)), (receiver, slot)))
    })
    .take_until(async move { ended(&sessions, &session).await });
    let mut response = Response::new(axum::body::Body::from_stream(first.chain(rest)));
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response
}

/// `POST {basePath}/admin/messages?sessionId=…`: a message of an open stream, whose answer goes in it (202 here)
pub fn message(
    all: &AdminMcpStreams,
    gateway: &Arc<Gateway>,
    auth: &Authenticated,
    who: Principal,
    req: &Req,
) -> Response {
    // of another session, as one that isn't there
    let found = req.query.get("sessionId").and_then(|id| {
        let streams = all.streams.lock().ok()?;
        streams
            .get(id)
            .filter(|s| s.session == auth.session.id)
            .map(|s| s.sender.clone())
    });
    let Some(answers) = found else {
        return json_response(
            404,
            &rpc_failure(
                &Value::Null,
                -32000,
                "no open stream of this session with that sessionId (GET …/admin/sse first)",
            ),
            false,
        );
    };
    let message: Value = match serde_json::from_slice(&req.body) {
        Ok(message) => message,
        Err(e) => {
            return json_response(
                400,
                &rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}")),
                false,
            );
        }
    };
    let gateway = Arc::clone(gateway);
    tokio::spawn(async move { run(&gateway, &who, message, &answers).await });
    empty(202)
}
