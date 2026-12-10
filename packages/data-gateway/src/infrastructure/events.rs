//! The WebSocket of events of management (orig: `infrastructure/input/http/managementEvents.ts`): `{basePath}/events`,
//! authenticated with a session in the upgrade (X-Data-Gateway-Session, or the subprotocol `lambdaorm.session.<token>`
//! from a browser). It only pushes JSON-RPC notifications: session.revoked / session.expiring, schema.statusChanged and
//! workspace.changed; the IDE only tells its session.activity. A session with its socket open is "connected".

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::WebSocketUpgrade;
use axum::extract::ws::{CloseFrame, Message, WebSocket};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use super::auth::{PROTOCOL, offers_protocol, session_from_protocols};
use super::web::{Gateway, error_response};
use crate::application::sessions::EXPIRING_NOTICE_MS;

/// close code of a session that ended: the IDE tells why and doesn't reconnect with it
pub const SESSION_ENDED: u16 = 4401;

pub async fn upgrade(
    gateway: Arc<Gateway>,
    ws: WebSocketUpgrade,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> Response {
    let Some(sessions) = gateway.sessions.clone() else {
        return error_response(&crate::domain::error::GatewayError::not_found("no events here"));
    };
    let token = headers
        .get("x-data-gateway-session")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned)
        .or_else(|| session_from_protocols(headers));
    let ip = peer.map(|p| p.ip().to_string());
    let auth = match sessions
        .authenticate(token.as_deref(), ip.as_deref(), &gateway.catalog)
        .await
    {
        Ok(auth) => auth,
        Err(error) => return error_response(&error),
    };
    let ws = if offers_protocol(headers) {
        ws.protocols([PROTOCOL])
    } else {
        ws
    };
    let expiring_in = sessions.expiring_in_ms(&auth.session);
    let id = auth.session.id.clone();
    ws.on_upgrade(move |socket| connected(gateway, socket, id, expiring_in))
        .into_response()
}

fn notification(method: &str, params: &Value) -> Message {
    Message::Text(
        json!({ "jsonrpc": "2.0", "method": method, "params": params })
            .to_string()
            .into(),
    )
}

async fn connected(gateway: Arc<Gateway>, mut socket: WebSocket, id: String, expiring_in: i64) {
    let sessions = gateway.sessions.clone().expect("the sessions of management");
    sessions.connected(&id, true);
    let mut events = gateway.directory.events.subscribe();
    let mut ended = sessions.ended.subscribe();
    let mut ping = tokio::time::interval(Duration::from_secs(25));
    let mut check = tokio::time::interval(Duration::from_secs(5));
    let expiring = tokio::time::sleep(Duration::from_millis(expiring_in.max(0) as u64));
    tokio::pin!(expiring);
    let mut expiring_told = false;
    let mut alive = true;
    let mut last_activity = std::time::Instant::now() - Duration::from_secs(60);
    let close = |error: &crate::domain::error::GatewayError| {
        (
            notification(
                "session.revoked",
                &json!({ "error": error.name, "message": error.message }),
            ),
            Message::Close(Some(CloseFrame {
                code: SESSION_ENDED,
                reason: error.name.clone().into(),
            })),
        )
    };
    loop {
        tokio::select! {
            event = events.recv() => {
                let Ok(event) = event else { continue };
                if socket.send(notification(&event.method, &event.params)).await.is_err() { break; }
            }
            end = ended.recv() => {
                let Ok((ended_id, error)) = end else { continue };
                if ended_id != id { continue; }
                let (notice, frame) = close(&error);
                let _ = socket.send(notice).await;
                let _ = socket.send(frame).await;
                break;
            }
            () = &mut expiring, if !expiring_told => {
                expiring_told = true;
                if socket.send(notification("session.expiring", &json!({ "inMs": EXPIRING_NOTICE_MS }))).await.is_err() { break; }
            }
            _ = ping.tick() => {
                if !alive { break; }
                alive = false;
                if socket.send(Message::Ping(Vec::new().into())).await.is_err() { break; }
            }
            _ = check.tick() => {
                if let Some((_, error)) = sessions.check(std::slice::from_ref(&id)).await.into_iter().next() {
                    let (notice, frame) = close(&error);
                    let _ = socket.send(notice).await;
                    let _ = socket.send(frame).await;
                    break;
                }
            }
            message = socket.recv() => {
                match message {
                    Some(Ok(Message::Pong(_))) => alive = true,
                    Some(Ok(Message::Text(text))) => {
                        alive = true;
                        // only session.activity, at most every 10 s
                        let Ok(message) = serde_json::from_str::<Value>(&text) else { continue };
                        if message.get("method").and_then(Value::as_str) == Some("session.activity")
                            && message.get("params").is_some_and(Value::is_object)
                            && last_activity.elapsed() >= Duration::from_secs(10)
                        {
                            last_activity = std::time::Instant::now();
                            sessions.activity(&id, &message["params"]).await;
                        }
                    }
                    // the close answered: the client sees a clean close
                    Some(Ok(Message::Close(_))) => {
                        let _ = futures::SinkExt::close(&mut socket).await;
                        break;
                    }
                    None | Some(Err(_)) => break,
                    Some(Ok(_)) => alive = true,
                }
            }
        }
    }
    sessions.connected(&id, false);
}
