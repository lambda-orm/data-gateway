use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::stream::{SplitSink, StreamExt};
use futures_util::SinkExt;
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderName, HeaderValue};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{self, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

use super::{cause_of, within, RpcMessage, CLOSED_CODE};
use crate::connection::{traceparent_now, Target, TraceparentFn, Transport};
use crate::error::{Error, Result};
use crate::operations::{self, Args};

/// A listener of a notification: it gets its params, on the task that reads the socket
pub(crate) type Listener = Arc<dyn Fn(Value) + Send + Sync>;

type Sink = SplitSink<WebSocketStream<MaybeTlsStream<TcpStream>>, Message>;

/// The largest message a socket reads (the export of a stage can be large)
const MAX_MESSAGE: usize = 1 << 30;

#[derive(Default)]
struct State {
    next: i64,
    pending: HashMap<i64, oneshot::Sender<RpcMessage>>,
    listeners: HashMap<String, Vec<(usize, Listener)>>,
    next_key: usize,
    closed: bool,
}

/// JSON-RPC 2.0 over a WebSocket: requests matched to their answers by id, and the notifications of the server to
/// their listeners. The handshake carries the headers (the credential).
pub(crate) struct RpcSocket {
    pub url: String,
    state: Arc<Mutex<State>>,
    sink: tokio::sync::Mutex<Option<Sink>>,
    reader: Mutex<Option<JoinHandle<()>>>,
    /// The traceparent of each message, from the target it was opened for
    traceparent: Mutex<Option<TraceparentFn>>,
}

impl RpcSocket {
    pub fn new(url: String) -> RpcSocket {
        RpcSocket {
            url,
            state: Arc::default(),
            sink: tokio::sync::Mutex::new(None),
            reader: Mutex::new(None),
            traceparent: Mutex::new(None),
        }
    }

    /// The params of a request with the traceparent of the moment in its `_meta`, when there is one (only params that
    /// are an object or absent; the caller's value is moved in, never shared)
    fn traced(&self, params: Value) -> Value {
        let trace = self.traceparent.lock().unwrap().as_ref().and_then(traceparent_now);
        with_trace(params, trace)
    }

    /// Opens the socket with the headers of the moment, within the timeout of the connection
    pub async fn open(&self, target: &Target) -> Result<()> {
        let transport = target.transport;
        *self.traceparent.lock().unwrap() = target.traceparent.clone();
        within(target, "connect", async {
            let mut request =
                self.url.as_str().into_client_request().map_err(|e| Error::transport(transport, format!("{}: {e}", self.url)))?;
            for (name, value) in target.headers_now().await? {
                let (Ok(name), Ok(value)) = (HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_str(&value)) else {
                    return Err(Error::transport(transport, format!("the header {name} is not valid")));
                };
                request.headers_mut().insert(name, value);
            }
            let mut config = WebSocketConfig::default();
            config.max_message_size = Some(MAX_MESSAGE);
            config.max_frame_size = Some(MAX_MESSAGE);
            let (stream, _) = match tokio_tungstenite::connect_async_with_config(request, Some(config), false).await {
                Ok(opened) => opened,
                Err(tungstenite::Error::Http(response)) if response.status().as_u16() >= 400 => {
                    let status = response.status();
                    return Err(Error::gateway(
                        transport,
                        status.as_u16(),
                        Some("HandshakeError".into()),
                        None,
                        format!("the handshake of {} was rejected: {status}", self.url),
                        vec![],
                    ));
                }
                Err(e) => {
                    return Err(Error::transport(
                        transport,
                        format!("can't connect to {} (refused, or the credential was rejected): {}", self.url, cause_of(&e)),
                    ))
                }
            };
            let (sink, mut stream) = stream.split();
            *self.sink.lock().await = Some(sink);
            let state = self.state.clone();
            let reader = tokio::spawn(async move {
                while let Some(message) = stream.next().await {
                    let text = match message {
                        Ok(Message::Text(text)) => text.to_string(),
                        Ok(Message::Binary(bytes)) => String::from_utf8_lossy(&bytes).into_owned(),
                        Ok(Message::Close(_)) | Err(_) => break,
                        Ok(_) => continue,
                    };
                    receive(&state, &text);
                }
                let mut s = state.lock().unwrap();
                s.closed = true;
                for (_, waiting) in s.pending.drain() {
                    let _ = waiting.send(RpcMessage::closed("the connection was closed"));
                }
            });
            *self.reader.lock().unwrap() = Some(reader);
            Ok(())
        })
        .await
    }

    async fn send(&self, message: Value) -> std::result::Result<(), String> {
        let mut sink = self.sink.lock().await;
        match sink.as_mut() {
            Some(sink) => sink.send(Message::text(message.to_string())).await.map_err(|e| e.to_string()),
            None => Err("the connection is closed".into()),
        }
    }

    /// Sends a request and waits for its answer (the caller bounds it with the timeout)
    pub async fn request(&self, method: &str, params: Value) -> RpcMessage {
        let (id, waiting) = {
            let mut s = self.state.lock().unwrap();
            if s.closed {
                return RpcMessage::closed("the connection is closed");
            }
            s.next += 1;
            let (id, (tx, rx)) = (s.next, oneshot::channel());
            s.pending.insert(id, tx);
            (id, rx)
        };
        // the id is forgotten if the answer never comes (the caller's timeout drops this future)
        let _forget = Forget { state: &self.state, id };
        let params = self.traced(params);
        if let Err(e) = self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await {
            return RpcMessage::closed(&format!("the connection was closed: {e}"));
        }
        waiting.await.unwrap_or_else(|_| RpcMessage::closed("the connection was closed"))
    }

    /// The id of a request to send with [`RpcSocket::send_request`], and where its answer will come; None when the
    /// connection is closed (query.stream: its rows come in notifications with this id, listened to before it goes)
    pub fn begin(&self) -> Option<(i64, oneshot::Receiver<RpcMessage>)> {
        let mut s = self.state.lock().unwrap();
        if s.closed {
            return None;
        }
        s.next += 1;
        let (id, (tx, rx)) = (s.next, oneshot::channel());
        s.pending.insert(id, tx);
        Some((id, rx))
    }

    pub async fn send_request(&self, id: i64, method: &str, params: Value) -> std::result::Result<(), String> {
        let params = self.traced(params);
        let sent = self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await;
        if sent.is_err() {
            self.forget(id);
        }
        sent
    }

    pub fn forget(&self, id: i64) {
        self.state.lock().unwrap().pending.remove(&id);
    }

    pub async fn notify_with(&self, method: &str, params: Value) -> std::result::Result<(), String> {
        self.send(json!({ "jsonrpc": "2.0", "method": method, "params": params })).await
    }

    pub async fn notify(&self, method: &str) -> std::result::Result<(), String> {
        self.send(json!({ "jsonrpc": "2.0", "method": method })).await
    }

    pub fn on(&self, method: &str, listener: Listener) -> usize {
        let mut s = self.state.lock().unwrap();
        s.next_key += 1;
        let key = s.next_key;
        s.listeners.entry(method.to_string()).or_default().push((key, listener));
        key
    }

    pub fn off(&self, method: &str, key: usize) {
        let mut s = self.state.lock().unwrap();
        if let Some(listeners) = s.listeners.get_mut(method) {
            listeners.retain(|(k, _)| *k != key);
        }
    }

    pub async fn close(&self) {
        if let Some(mut sink) = self.sink.lock().await.take() {
            let _ = sink.send(Message::Close(None)).await;
            let _ = sink.close().await;
        }
        let reader = self.reader.lock().unwrap().take();
        if let Some(reader) = reader {
            if tokio::time::timeout(Duration::from_secs(5), &mut Box::pin(reader)).await.is_err() {
                // the server didn't close its side in time: the socket goes anyway
            }
        }
        self.state.lock().unwrap().closed = true;
    }
}

struct Forget<'a> {
    state: &'a Arc<Mutex<State>>,
    id: i64,
}

impl Drop for Forget<'_> {
    fn drop(&mut self) {
        if let Ok(mut s) = self.state.lock() {
            s.pending.remove(&self.id);
        }
    }
}

/// Params with this traceparent in their `_meta`: only params that are an object (its other `_meta` kept) or absent
fn with_trace(params: Value, trace: Option<String>) -> Value {
    let Some(trace) = trace else { return params };
    let mut params = match params {
        Value::Null => Value::Object(Default::default()),
        Value::Object(_) => params,
        other => return other,
    };
    let object = params.as_object_mut().expect("an object");
    let meta = object.entry("_meta").or_insert_with(|| Value::Object(Default::default()));
    if !meta.is_object() {
        *meta = Value::Object(Default::default());
    }
    meta.as_object_mut().expect("an object").insert("traceparent".into(), Value::String(trace));
    params
}

fn receive(state: &Arc<Mutex<State>>, text: &str) {
    let Ok(message) = serde_json::from_str::<RpcMessage>(text) else { return };
    if let Some(id) = message.id.as_ref().filter(|id| !id.is_null()) {
        let Some(id) = id.as_i64() else { return };
        let waiting = state.lock().unwrap().pending.remove(&id);
        if let Some(waiting) = waiting {
            let _ = waiting.send(message);
        }
        return;
    }
    if let Some(method) = &message.method {
        let listeners: Vec<Listener> =
            state.lock().unwrap().listeners.get(method).map(|list| list.iter().map(|(_, l)| l.clone()).collect()).unwrap_or_default();
        for listener in listeners {
            listener(message.params.clone());
        }
    }
}

/// The JSON-RPC 2.0 API of the gateway over WebSocket, with its notifications
pub(crate) struct WebSocket {
    target: Arc<Target>,
    pub socket: RpcSocket,
}

impl WebSocket {
    /// query.stream: its rows in query.rows notifications with the id of its request (listened to before it is
    /// sent), then its answer
    pub async fn stream(&self, params: Value) -> Result<super::stream::Rows> {
        let Some((id, answer)) = self.socket.begin() else {
            return Err(Error::transport(Transport::WebSocket, "the connection is closed"));
        };
        let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
        let key = self.socket.on(
            "query.rows",
            Arc::new(move |params: Value| {
                if params.get("id").and_then(Value::as_i64) == Some(id) {
                    if let Some(Value::Array(rows)) = params.get("rows") {
                        let _ = tx.send(rows.clone());
                    }
                }
            }),
        );
        if let Err(e) = self.socket.send_request(id, "query.stream", params).await {
            self.socket.off("query.rows", key);
            return Err(Error::transport(Transport::WebSocket, format!("the connection was closed: {e}")));
        }
        Ok(super::stream::Rows::WebSocket(super::stream::SocketRows { id, key, rows: rx, answer, result: None }))
    }

    pub async fn open(target: Arc<Target>) -> Result<WebSocket> {
        let socket = RpcSocket::new(target.url.clone());
        socket.open(&target).await?;
        Ok(WebSocket { target, socket })
    }

    pub async fn call(&self, operation: &str, a: &Args) -> Result<Value> {
        let route = operations::rpc(operation, a).ok_or_else(|| Error::unsupported(Transport::WebSocket, operation))?;
        let message = within(&self.target, operation, async { Ok(self.socket.request(&route.method, route.params).await) }).await?;
        if let Some(error) = message.error {
            return Err(rpc_error(error));
        }
        Ok(message.result.unwrap_or(Value::Null))
    }
}

/// The [`Error`] of an answer of JSON-RPC with an error
pub(crate) fn rpc_error(error: super::RpcError) -> Error {
    {
        {
            let data: super::ErrorBody = error.data.and_then(|d| serde_json::from_value(d).ok()).unwrap_or_default();
            let status = data.status.unwrap_or(0);
            if error.code == CLOSED_CODE && status == 0 {
                return Error::transport(Transport::WebSocket, error.message);
            }
            // a JSON-RPC error of its own (an unknown method, invalid params) has no status: the codes say which
            let status = match (status, error.code) {
                (0, -32601) => 404,
                (0, -32602) => 400,
                (0, _) => 500,
                (status, _) => status,
            };
            Error::gateway(Transport::WebSocket, status, data.name, data.code.as_ref(), error.message, data.suggestions.unwrap_or_default())
                .with_fault(data.category, data.entity, data.action)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::with_trace;
    use serde_json::json;

    #[test]
    fn the_traceparent_goes_in_the_meta_of_the_params() {
        let t = || Some("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01".to_string());
        let trace = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
        assert_eq!(with_trace(json!({ "a": 1 }), t()), json!({ "a": 1, "_meta": { "traceparent": trace } }));
        assert_eq!(with_trace(json!(null), t()), json!({ "_meta": { "traceparent": trace } }));
        assert_eq!(
            with_trace(json!({ "_meta": { "progressToken": 1 } }), t()),
            json!({ "_meta": { "progressToken": 1, "traceparent": trace } })
        );
        assert_eq!(with_trace(json!([1, 2]), t()), json!([1, 2]));
        assert_eq!(with_trace(json!({ "a": 1 }), None), json!({ "a": 1 }));
    }
}
