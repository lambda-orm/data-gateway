//! The two sources of a read in streaming: the lines of NDJSON of REST and the query.rows of the WebSocket.

use serde_json::Value;
use tokio::sync::{mpsc, oneshot};

use super::{cause_of, RpcMessage, Undecoded};
use crate::connection::Transport;
use crate::error::{Error, Result};

pub(crate) enum Rows {
    Rest(NdjsonRows),
    Binary(super::rows::BinaryRows),
    WebSocket(SocketRows),
}

/// The answer of POST /execute with Accept: application/x-ndjson: a row per line, the last one {"@end":…} or
/// {"@error":…}. Dropping it drops the request: the gateway stops the read.
pub(crate) struct NdjsonRows {
    response: reqwest::Response,
    pending: Vec<u8>,
    ended: bool,
    failed: Option<Error>,
    finished: bool,
}

impl NdjsonRows {
    pub fn new(response: reqwest::Response) -> NdjsonRows {
        NdjsonRows { response, pending: Vec::new(), ended: false, failed: None, finished: false }
    }

    /// The rows of the lines of the next chunks that arrived (a batch of the gateway, or part of one); None at the end
    pub async fn next(&mut self) -> Result<Option<Lines>> {
        if let Some(e) = self.failed.take() {
            self.finished = true;
            return Err(e);
        }
        if self.finished {
            return Ok(None);
        }
        loop {
            let chunk = match self.response.chunk().await {
                Ok(chunk) => chunk,
                Err(e) => {
                    self.finished = true;
                    return Err(Error::transport(Transport::Http, format!("the stream was cut: {}", cause_of(&e))));
                }
            };
            let Some(chunk) = chunk else {
                self.finished = true;
                if self.ended {
                    return Ok(None);
                }
                return Err(Error::transport(Transport::Http, "the stream was cut before its end"));
            };
            self.pending.extend_from_slice(&chunk);
            let Some(cut) = self.pending.iter().rposition(|b| *b == b'\n') else { continue };
            let lines: Vec<u8> = self.pending.drain(..=cut).collect();
            let mut rows = Vec::new();
            let mut next = 0;
            for line in lines.split(|b| *b == b'\n') {
                let start = next;
                next += line.len() + 1;
                let line = line.trim_ascii();
                if line.is_empty() {
                    continue;
                }
                if line.starts_with(b"{\"@end\"") {
                    self.ended = true;
                    continue;
                }
                if line.starts_with(b"{\"@error\"") {
                    let value: Value = serde_json::from_slice(line).unwrap_or_default();
                    let error = super::rows::gateway_error(&value["@error"].to_string());
                    if rows.is_empty() {
                        self.finished = true;
                        return Err(error);
                    }
                    self.failed = Some(error);
                    return Ok(Some(Lines { text: lines, rows }));
                }
                rows.push(start..next - 1);
            }
            if !rows.is_empty() {
                return Ok(Some(Lines { text: lines, rows }));
            }
        }
    }
}

/// The lines of a batch, each one the JSON of a row
pub(crate) struct Lines {
    text: Vec<u8>,
    rows: Vec<std::ops::Range<usize>>,
}

impl Lines {
    pub fn decode<T: serde::de::DeserializeOwned>(&self) -> std::result::Result<Vec<T>, Undecoded> {
        let mut rows = Vec::with_capacity(self.rows.len());
        for line in &self.rows {
            rows.push(serde_json::from_slice(&self.text[line.clone()]).map_err(|e| {
                if e.is_data() {
                    Undecoded::Type(e)
                } else {
                    Undecoded::Transport(Box::new(Error::transport(Transport::Http, format!("a line of the stream is not JSON: {e}"))))
                }
            })?);
        }
        Ok(rows)
    }
}

/// query.stream: its batches as the query.rows of its id arrive, then its answer
pub(crate) struct SocketRows {
    pub id: i64,
    pub key: usize,
    pub rows: mpsc::UnboundedReceiver<Vec<Value>>,
    pub answer: oneshot::Receiver<RpcMessage>,
    pub result: Option<RpcMessage>,
}

impl SocketRows {
    pub async fn next(&mut self) -> Result<Option<Vec<Value>>> {
        loop {
            if let Ok(batch) = self.rows.try_recv() {
                return Ok(Some(batch));
            }
            if let Some(result) = self.result.take() {
                return match result.error {
                    Some(error) => Err(super::socket::rpc_error(error)),
                    None => Ok(None),
                };
            }
            tokio::select! {
                batch = self.rows.recv() => if let Some(batch) = batch { return Ok(Some(batch)) },
                // every query.rows came before its answer, on the same socket
                answer = &mut self.answer => {
                    self.result = Some(answer.unwrap_or_else(|_| RpcMessage::closed("the connection was closed")));
                }
            }
        }
    }

    pub fn answered(&self) -> bool {
        self.result.is_some()
    }
}
