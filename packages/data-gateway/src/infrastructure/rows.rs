//! The answers in the binary format of the rows ([`crate::application::rows`]), for the clients that ask for it.

use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, HeaderValue, header};
use axum::response::Response;
use h3lp::Value;
use tokio::sync::mpsc;

use crate::application::operations::Batch;
use crate::application::rows;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::infrastructure::web::{empty, error_response};

/// The media type of the format
pub const MEDIA_TYPE: &str = "application/vnd.lambdaorm.rows";

/// The pieces ready that the connection has not taken yet
const PIECES_AHEAD: usize = 8;

/// Whether the client takes the format
pub fn accepted(headers: &HeaderMap) -> bool {
    headers
        .get(header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|accept| accept.contains(MEDIA_TYPE))
}

fn response(body: Body) -> Response {
    let mut response = Response::new(body);
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(MEDIA_TYPE));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::VARY, HeaderValue::from_static("Accept"));
    response
}

/// The answer of a query in the format. A small one goes whole; a large one, in pieces while they are encoded.
pub fn answer(result: GatewayResult<Value>) -> Response {
    let value = match result {
        Ok(value) if value.is_null() => return empty(204),
        Ok(value) => value,
        Err(error) => return error_response(&error),
    };
    if !rows::larger_than(&value, rows::SMALL) {
        return match rows::whole(&value) {
            Ok(bytes) => response(Body::from(bytes)),
            Err(e) => error_response(&GatewayError::internal(format!("the answer could not be encoded: {e}"))),
        };
    }
    let (sender, mut receiver) = mpsc::channel::<Bytes>(PIECES_AHEAD);
    tokio::task::spawn_blocking(move || {
        rows::in_pieces(&value, |piece| sender.blocking_send(Bytes::from(piece)).is_ok());
        // the client does not wait for the memory to be given back
        drop(sender);
        drop(value);
    });
    response(Body::from_stream(futures::stream::poll_fn(move |cx| {
        receiver
            .poll_recv(cx)
            .map(|piece| piece.map(Ok::<_, std::convert::Infallible>))
    })))
}

/// The answer of a read in streaming: its batches as they come, then its end or its error. An error before the first
/// batch is the usual answer.
pub async fn stream(batches: GatewayResult<mpsc::Receiver<GatewayResult<Batch>>>) -> Response {
    let mut batches = match batches {
        Ok(batches) => batches,
        Err(error) => return error_response(&error),
    };
    let first = match batches.recv().await {
        Some(Err(error)) => return error_response(&error),
        Some(Ok(batch)) => batch.lines,
        None => Vec::new(),
    };
    let start = [rows::start(), first].concat();
    response(Body::from_stream(futures::stream::unfold(
        (Some(start), Some(batches)),
        |(start, batches)| async move {
            if let Some(start) = start {
                return Some((Ok::<_, std::convert::Infallible>(Bytes::from(start)), (None, batches)));
            }
            let mut batches = batches?;
            Some(match batches.recv().await {
                Some(Ok(batch)) => (Ok(Bytes::from(batch.lines)), (None, Some(batches))),
                Some(Err(error)) => (Ok(Bytes::from(rows::end(Some(&error)))), (None, None)),
                None => (Ok(Bytes::from(rows::end(None))), (None, None)),
            })
        },
    )))
}
