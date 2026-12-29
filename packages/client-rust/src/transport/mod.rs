//! The five transports: an operation of the common API in, its result as JSON (or an [`Error`]) out.

mod mcp;
mod rest;
pub(crate) mod rows;
mod socket;
pub(crate) mod stream;

use std::future::Future;
use std::sync::Arc;

use serde::Deserialize;
use serde_json::Value;

use crate::connection::{Target, Transport};
use crate::error::{Error, Result, Suggestion};
use crate::operations::Args;

pub(crate) use mcp::{rpc_error, streamed_answer, tool_result};
pub(crate) use socket::Listener;

/// A message of JSON-RPC 2.0
#[derive(Debug, Default, Deserialize)]
pub(crate) struct RpcMessage {
    #[serde(default)]
    pub id: Option<Value>,
    #[serde(default)]
    pub method: Option<String>,
    #[serde(default)]
    pub params: Value,
    #[serde(default)]
    pub result: Option<Value>,
    #[serde(default)]
    pub error: Option<RpcError>,
}

#[derive(Debug, Default, Deserialize)]
pub(crate) struct RpcError {
    #[serde(default)]
    pub code: i64,
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub data: Option<Value>,
}

/// The code of the error a request gets when the connection closes before its answer
pub(crate) const CLOSED_CODE: i64 = -32603;

impl RpcMessage {
    pub fn closed(message: &str) -> RpcMessage {
        RpcMessage { error: Some(RpcError { code: CLOSED_CODE, message: message.to_string(), data: None }), ..Default::default() }
    }
}

/// The error of an answer as the gateway gives it (its fields, on any transport)
#[derive(Debug, Default, Deserialize)]
pub(crate) struct ErrorBody {
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub status: Option<u16>,
    #[serde(default)]
    pub code: Option<Value>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub suggestions: Option<Vec<Suggestion>>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub entity: Option<String>,
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub details: Option<Value>,
}

/// The text of an error and the errors behind it, without the repetition of reqwest ("error sending request for
/// url (…)"): the last cause says what happened
pub(crate) fn cause_of(e: &(dyn std::error::Error + 'static)) -> String {
    let mut last: &(dyn std::error::Error + 'static) = e;
    while let Some(source) = last.source() {
        last = source;
    }
    last.to_string()
}

/// Runs an operation within the timeout of the connection
pub(crate) async fn within<T>(target: &Target, operation: &str, f: impl Future<Output = Result<T>>) -> Result<T> {
    match tokio::time::timeout(target.timeout, f).await {
        Ok(result) => result,
        Err(_) => Err(Error::timeout(target.transport, operation, target.timeout)),
    }
}

/// The result of an operation: over REST, the bytes of its JSON, to decode them once, straight into the type of the program
pub(crate) enum Answer {
    Value(Value),
    Json {
        text: Vec<u8>,
        route: String,
    },
    /// its rows in the binary format of the gateway
    Rows(Vec<u8>),
}

pub(crate) enum Undecoded {
    /// it is not JSON
    Transport(Box<Error>),
    /// it is not of the type
    Type(serde_json::Error),
}

impl Answer {
    pub fn decode<T: serde::de::DeserializeOwned>(self) -> std::result::Result<T, Undecoded> {
        match self {
            Answer::Value(value) => serde_json::from_value(value).map_err(Undecoded::Type),
            Answer::Rows(bytes) => rows::whole(&bytes).map_err(Undecoded::from),
            Answer::Json { text, route } => serde_json::from_slice(&text).map_err(|e| {
                if e.is_data() {
                    Undecoded::Type(e)
                } else {
                    Undecoded::Transport(Box::new(Error::transport(
                        Transport::Http,
                        format!("{route} answered something that is not JSON"),
                    )))
                }
            }),
        }
    }
}

pub(crate) enum Channel {
    Rest(rest::Rest),
    WebSocket(socket::WebSocket),
    Mcp(mcp::Mcp),
}

impl Channel {
    pub async fn open(target: Arc<Target>, http: reqwest::Client) -> Result<Channel> {
        Ok(match target.transport {
            Transport::Http => Channel::Rest(rest::Rest::new(target, http)),
            Transport::WebSocket => Channel::WebSocket(socket::WebSocket::open(target).await?),
            Transport::McpHttp | Transport::McpSse | Transport::McpWebSocket => Channel::Mcp(mcp::Mcp::open(target, http).await?),
        })
    }

    pub async fn call(&self, operation: &str, a: &Args) -> Result<Answer> {
        match self {
            Channel::Rest(t) => t.call(operation, a).await,
            Channel::WebSocket(t) => t.call(operation, a).await.map(Answer::Value),
            Channel::Mcp(t) => t.call(operation, a).await.map(Answer::Value),
        }
    }

    /// A read in streaming: REST (NDJSON) and WebSocket (query.stream)
    pub async fn stream(&self, params: Value) -> Result<stream::Rows> {
        match self {
            Channel::Rest(t) => t.stream(params).await,
            Channel::WebSocket(t) => t.stream(params).await,
            Channel::Mcp(t) => Err(Error::unsupported(t.transport(), "stream")),
        }
    }

    /// Stops a read in streaming of the WebSocket: query.cancel, and its listener off
    pub async fn cancel_stream(&self, id: i64, key: usize) {
        if let Channel::WebSocket(t) = self {
            t.socket.off("query.rows", key);
            t.socket.forget(id);
            let _ = t.socket.notify_with("query.cancel", serde_json::json!({ "id": id })).await;
        }
    }

    pub fn stream_ended(&self, key: usize) {
        self.off("query.rows", key)
    }

    /// Listens to a notification: only the WebSocket (JSON-RPC) transport has them
    pub fn on(&self, method: &str, listener: Listener) -> Option<usize> {
        match self {
            Channel::WebSocket(t) => Some(t.socket.on(method, listener)),
            _ => None,
        }
    }

    pub fn off(&self, method: &str, key: usize) {
        if let Channel::WebSocket(t) = self {
            t.socket.off(method, key)
        }
    }

    pub async fn close(&self) {
        match self {
            Channel::Rest(_) => {}
            Channel::WebSocket(t) => t.socket.close().await,
            Channel::Mcp(t) => t.close().await,
        }
    }
}
