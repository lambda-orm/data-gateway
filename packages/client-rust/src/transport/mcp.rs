//! The MCP server of a schema as a transport: each operation is the tool with its name (`orm_execute`,
//! `schema_entities`, …), and its answer what REST answers. The channel (Streamable HTTP, the legacy HTTP+SSE or a
//! WebSocket) is what each transport adds.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

use super::socket::RpcSocket;
use super::{cause_of, within, ErrorBody, RpcError, RpcMessage, CLOSED_CODE};
use crate::connection::{Target, Transport};
use crate::error::{Error, ErrorCode, Result};
use crate::operations::{self, Args};

const PROTOCOL_VERSION: &str = "2025-03-26";

fn initialize_params() -> Value {
    json!({
        "protocolVersion": PROTOCOL_VERSION,
        "capabilities": {},
        "clientInfo": { "name": "lambdaorm-data-gateway-client", "version": crate::VERSION }
    })
}

pub(crate) struct Mcp {
    target: Arc<Target>,
    channel: McpChannel,
}

impl Mcp {
    pub fn transport(&self) -> Transport {
        self.target.transport
    }
}

enum McpChannel {
    Http(StreamableHttp),
    Sse(Sse),
    WebSocket(RpcSocket),
}

impl Mcp {
    pub async fn open(target: Arc<Target>, http: reqwest::Client) -> Result<Mcp> {
        use Transport::*;
        let channel = match target.transport {
            McpHttp => McpChannel::Http(StreamableHttp { target: target.clone(), http, next: Mutex::new(0), session: Mutex::new(None) }),
            McpSse => McpChannel::Sse(Sse::open(target.clone(), http).await?),
            _ => {
                let socket = RpcSocket::new(format!("{}/mcp", target.url));
                socket.open(&target).await?;
                McpChannel::WebSocket(socket)
            }
        };
        let mcp = Mcp { target, channel };
        if let Err(e) = mcp.initialize().await {
            mcp.close().await;
            return Err(e);
        }
        Ok(mcp)
    }

    async fn request(&self, method: &str, params: Value) -> Result<RpcMessage> {
        match &self.channel {
            McpChannel::Http(h) => h.request(method, params).await,
            McpChannel::Sse(s) => s.request(method, params).await,
            McpChannel::WebSocket(w) => Ok(w.request(method, params).await),
        }
    }

    async fn initialize(&self) -> Result<()> {
        within(&self.target, "initialize", async {
            let message = self.request("initialize", initialize_params()).await?;
            if let Some(error) = message.error {
                return Err(self.rpc_error(error));
            }
            let sent = match &self.channel {
                McpChannel::Http(h) => h.post(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }), false).await.map(|_| ()),
                McpChannel::Sse(s) => s.post(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await,
                McpChannel::WebSocket(w) => w
                    .notify("notifications/initialized")
                    .await
                    .map_err(|e| Error::transport(self.target.transport, format!("notifications/initialized: {e}"))),
            };
            sent
        })
        .await
    }

    pub async fn call(&self, operation: &str, a: &Args) -> Result<Value> {
        // MCP's own ping: the server answers {}, so the result is the pong of the other transports
        if operation == "ping" {
            return within(&self.target, operation, async {
                let message = self.request("ping", json!({})).await?;
                if let Some(error) = message.error {
                    return Err(self.rpc_error(error));
                }
                Ok(json!({ "message": "pong" }))
            })
            .await;
        }
        let route = operations::mcp(operation, a).ok_or_else(|| Error::unsupported(self.target.transport, operation))?;
        within(&self.target, operation, async {
            let message = self.request("tools/call", json!({ "name": route.method, "arguments": route.params })).await?;
            if let Some(error) = message.error {
                return Err(self.rpc_error(error));
            }
            self.tool_result(message.result.unwrap_or(Value::Null))
        })
        .await
    }

    fn rpc_error(&self, e: RpcError) -> Error {
        rpc_error(self.target.transport, e)
    }

    fn tool_result(&self, raw: Value) -> Result<Value> {
        tool_result(self.target.transport, self.target.truncated_rows, raw)
    }

    pub async fn close(&self) {
        match &self.channel {
            McpChannel::Http(h) => h.close().await,
            McpChannel::Sse(s) => s.close(),
            McpChannel::WebSocket(w) => w.close().await,
        }
    }
}

/// A JSON-RPC error of an MCP server: not authenticated (-32001), an unknown tool, invalid arguments
pub(crate) fn rpc_error(transport: Transport, e: RpcError) -> Error {
    if e.code == CLOSED_CODE && e.message.contains("closed") {
        return Error::transport(transport, e.message);
    }
    let status = if e.code == -32001 { 401 } else { 400 };
    Error::gateway(transport, status, Some("McpError".into()), None, e.message, vec![])
}

/// The answer of a POST of Streamable HTTP as one JSON-RPC message: a stream (text/event-stream) answers with its
/// last data
pub(crate) fn streamed_answer(payload: String, stream: bool) -> String {
    if !stream {
        return payload;
    }
    let mut last = String::new();
    for line in payload.replace("\r\n", "\n").lines() {
        if let Some(data) = line.strip_prefix("data:") {
            let data = data.trim();
            if !data.is_empty() {
                last = data.to_string();
            }
        }
    }
    last
}

/// The JSON of the text, or the error of an isError result with the name, status and code of its
/// structuredContent
pub(crate) fn tool_result(transport: Transport, truncated_rows: bool, raw: Value) -> Result<Value> {
    #[derive(Deserialize)]
    struct Content {
        #[serde(rename = "type", default)]
        kind: String,
        #[serde(default)]
        text: Option<String>,
    }
    #[derive(Deserialize)]
    struct ToolResult {
        #[serde(default)]
        content: Vec<Content>,
        #[serde(rename = "structuredContent", default)]
        structured: Option<ErrorBody>,
        #[serde(rename = "isError", default)]
        is_error: bool,
    }
    let result: ToolResult =
        serde_json::from_value(raw).map_err(|_| Error::transport(transport, "the answer of tools/call is not a result of a tool"))?;
    let text = result.content.into_iter().find(|c| c.kind == "text").and_then(|c| c.text);
    if result.is_error {
        let mut message = text.clone().unwrap_or_else(|| "error".into());
        let mut name = text.as_ref().and_then(|t| t.find(':').filter(|i| *i > 0).map(|i| t[..i].to_string()));
        let (mut status, mut code, mut suggestions) = (0, None, vec![]);
        let mut fault = (None, None, None);
        let mut details = None;
        if let Some(s) = result.structured {
            status = s.status.unwrap_or(0);
            code = s.code;
            suggestions = s.suggestions.unwrap_or_default();
            fault = (s.category, s.entity, s.action);
            details = s.details.filter(|d| !d.is_null());
            if let Some(error) = s.error.filter(|e| !e.is_empty()) {
                name = Some(error);
            }
            if let Some(m) = s.message.filter(|m| !m.is_empty()) {
                message = m;
            }
        }
        let mut e = Error::gateway(transport, status, name, code.as_ref(), message, suggestions).with_fault(fault.0, fault.1, fault.2);
        e.details = details;
        return Err(e);
    }
    let Some(text) = text.filter(|t| !t.is_empty()) else { return Ok(Value::Null) };
    let value: Value =
        serde_json::from_str(&text).map_err(|_| Error::transport(transport, "the text of the result of the tool is not JSON"))?;
    if !truncated_rows {
        if let Some(cut) = value.as_object() {
            if cut.get("truncated").and_then(Value::as_bool) == Some(true) && cut.get("rows").is_some_and(Value::is_array) {
                let hint = cut.get("hint").and_then(Value::as_str).filter(|h| !h.is_empty()).unwrap_or("ask for less with page()");
                let show = |key: &str| cut.get(key).map(Value::to_string).unwrap_or_else(|| "?".into());
                return Err(Error::new(
                    ErrorCode::Truncated,
                    format!("{} of {} rows (mcp.maxRows of the gateway): {hint}", show("returned"), show("total")),
                )
                .on(transport));
            }
        }
    }
    Ok(value)
}

// ------------------------------------------------------------------------------------------------- Streamable HTTP

/// MCP Streamable HTTP: every request a POST to {schema}/mcp (the answer as JSON, or as one event of a stream)
struct StreamableHttp {
    target: Arc<Target>,
    http: reqwest::Client,
    next: Mutex<i64>,
    session: Mutex<Option<String>>,
}

impl StreamableHttp {
    fn endpoint(&self) -> String {
        format!("{}/mcp", self.target.url)
    }

    async fn request_to(&self, method: reqwest::Method) -> Result<reqwest::RequestBuilder> {
        let mut request = self.http.request(method, self.endpoint());
        for (name, value) in self.target.headers_now().await? {
            request = request.header(name, value);
        }
        if let Some(session) = self.session.lock().unwrap().clone() {
            request = request.header("Mcp-Session-Id", session);
        }
        Ok(request)
    }

    async fn post(&self, body: Value, is_request: bool) -> Result<Option<RpcMessage>> {
        let transport = self.target.transport;
        let endpoint = self.endpoint();
        let failed = |e: reqwest::Error| Error::transport(transport, format!("POST {endpoint}: {}", cause_of(&e)));
        let response = self
            .request_to(reqwest::Method::POST)
            .await?
            .header("Content-Type", "application/json")
            .header("Accept", "application/json, text/event-stream")
            .body(body.to_string())
            .send()
            .await
            .map_err(failed)?;
        if let Some(session) = response.headers().get("Mcp-Session-Id").and_then(|v| v.to_str().ok()) {
            *self.session.lock().unwrap() = Some(session.to_string());
        }
        let status = response.status().as_u16();
        let stream = response.headers().get("Content-Type").and_then(|v| v.to_str().ok()).is_some_and(|t| t.contains("text/event-stream"));
        let mut payload = response.text().await.map_err(failed)?;
        if !is_request {
            return Ok(None);
        }
        payload = streamed_answer(payload, stream);
        if payload.trim().is_empty() {
            return Err(Error::gateway(
                transport,
                status,
                Some("McpError".into()),
                None,
                format!("POST {endpoint} answered {status} without a body"),
                vec![],
            ));
        }
        match serde_json::from_str::<RpcMessage>(&payload) {
            Ok(message) => Ok(Some(message)),
            Err(_) if status >= 400 => {
                Err(Error::gateway(transport, status, Some("McpError".into()), None, payload.trim().to_string(), vec![]))
            }
            Err(_) => Err(Error::transport(transport, format!("POST {endpoint} answered something that is not JSON-RPC"))),
        }
    }

    async fn request(&self, method: &str, params: Value) -> Result<RpcMessage> {
        let id = {
            let mut next = self.next.lock().unwrap();
            *next += 1;
            *next
        };
        let message = self.post(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }), true).await?;
        Ok(message.unwrap_or_default())
    }

    /// Ends the session of a stateful server
    async fn close(&self) {
        if self.session.lock().unwrap().is_none() {
            return;
        }
        if let Ok(request) = self.request_to(reqwest::Method::DELETE).await {
            let _ = tokio::time::timeout(self.target.timeout, request.send()).await;
        }
    }
}

// ------------------------------------------------------------------------------------------------ HTTP+SSE (legacy)

#[derive(Default)]
struct SseState {
    next: i64,
    pending: HashMap<i64, oneshot::Sender<RpcMessage>>,
    closed: bool,
}

/// MCP HTTP+SSE (legacy): GET {schema}/sse opens the stream; its first event says where to POST the requests, and
/// the answers come by the stream
struct Sse {
    target: Arc<Target>,
    http: reqwest::Client,
    messages: String,
    state: Arc<Mutex<SseState>>,
    reader: JoinHandle<()>,
}

impl Sse {
    async fn open(target: Arc<Target>, http: reqwest::Client) -> Result<Sse> {
        let transport = target.transport;
        let sse = format!("{}/sse", target.url);
        let state: Arc<Mutex<SseState>> = Arc::default();
        let (endpoint_tx, endpoint_rx) = oneshot::channel::<String>();
        let reader = within(&target, "connect", async {
            let mut request = http.get(&sse).header("Accept", "text/event-stream");
            for (name, value) in target.headers_now().await? {
                request = request.header(name, value);
            }
            let response = request.send().await.map_err(|e| Error::transport(transport, format!("GET {sse}: {}", cause_of(&e))))?;
            let status = response.status().as_u16();
            if status != 200 {
                return Err(Error::gateway(
                    transport,
                    status,
                    Some("McpError".into()),
                    None,
                    format!("GET {sse} answered {status}"),
                    vec![],
                ));
            }
            let state = state.clone();
            Ok(tokio::spawn(async move {
                let mut stream = response.bytes_stream();
                let mut buffer = String::new();
                let (mut event, mut data) = ("message".to_string(), Vec::<String>::new());
                let mut endpoint = Some(endpoint_tx);
                'read: while let Some(Ok(chunk)) = stream.next().await {
                    buffer.push_str(&String::from_utf8_lossy(&chunk));
                    while let Some(end) = buffer.find('\n') {
                        let line: String = buffer.drain(..=end).collect();
                        let line = line.trim_end_matches(['\r', '\n']);
                        if line.is_empty() {
                            if !data.is_empty() || event == "endpoint" {
                                let text = data.join("\n");
                                if event == "endpoint" {
                                    if let Some(tx) = endpoint.take() {
                                        let _ = tx.send(text);
                                    }
                                } else if event == "message" {
                                    receive(&state, &text);
                                }
                            }
                            event = "message".into();
                            data.clear();
                        } else if let Some(name) = line.strip_prefix("event:") {
                            event = name.trim().to_string();
                        } else if let Some(value) = line.strip_prefix("data:") {
                            data.push(value.strip_prefix(' ').unwrap_or(value).to_string());
                        }
                        if state.lock().unwrap().closed {
                            break 'read;
                        }
                    }
                }
                let mut s = state.lock().unwrap();
                s.closed = true;
                for (_, waiting) in s.pending.drain() {
                    let _ = waiting.send(RpcMessage::closed("the SSE stream was closed"));
                }
            }))
        })
        .await?;
        let path = match within(&target, "connect", async {
            endpoint_rx.await.map_err(|_| Error::transport(transport, format!("{sse} closed before its endpoint event")))
        })
        .await
        {
            Ok(path) => path,
            Err(e) => {
                reader.abort();
                return Err(if e.code == ErrorCode::Timeout {
                    Error::transport(transport, format!("{sse} sent no endpoint event"))
                } else {
                    e
                });
            }
        };
        let messages = match url::Url::parse(&sse).and_then(|base| base.join(&path)) {
            Ok(url) => url.to_string(),
            Err(_) => {
                reader.abort();
                return Err(Error::transport(transport, format!("the endpoint event of {sse} is not a URL: {path}")));
            }
        };
        Ok(Sse { target, http, messages, state, reader })
    }

    async fn post(&self, body: Value) -> Result<()> {
        let transport = self.target.transport;
        let mut request = self.http.post(&self.messages).header("Content-Type", "application/json").body(body.to_string());
        for (name, value) in self.target.headers_now().await? {
            request = request.header(name, value);
        }
        let response =
            request.send().await.map_err(|e| Error::transport(transport, format!("POST {}: {}", self.messages, cause_of(&e))))?;
        let status = response.status().as_u16();
        let _ = response.bytes().await;
        if status >= 400 {
            return Err(Error::gateway(
                transport,
                status,
                Some("McpError".into()),
                None,
                format!("POST {} answered {status}", self.messages),
                vec![],
            ));
        }
        Ok(())
    }

    async fn request(&self, method: &str, params: Value) -> Result<RpcMessage> {
        let (id, waiting) = {
            let mut s = self.state.lock().unwrap();
            if s.closed {
                return Ok(RpcMessage::closed("the SSE stream is closed"));
            }
            s.next += 1;
            let (id, (tx, rx)) = (s.next, oneshot::channel());
            s.pending.insert(id, tx);
            (id, rx)
        };
        let _forget = Forget { state: &self.state, id };
        self.post(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await?;
        Ok(waiting.await.unwrap_or_else(|_| RpcMessage::closed("the SSE stream was closed")))
    }

    fn close(&self) {
        self.state.lock().unwrap().closed = true;
        self.reader.abort();
    }
}

struct Forget<'a> {
    state: &'a Arc<Mutex<SseState>>,
    id: i64,
}

impl Drop for Forget<'_> {
    fn drop(&mut self) {
        if let Ok(mut s) = self.state.lock() {
            s.pending.remove(&self.id);
        }
    }
}

fn receive(state: &Arc<Mutex<SseState>>, text: &str) {
    let Ok(message) = serde_json::from_str::<RpcMessage>(text) else { return };
    let Some(id) = message.id.as_ref().and_then(Value::as_i64) else { return };
    let waiting = state.lock().unwrap().pending.remove(&id);
    if let Some(waiting) = waiting {
        let _ = waiting.send(message);
    }
}
