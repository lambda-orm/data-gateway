//! The answers in the binary format of the rows ([`crate::application::rows`]), for the clients that ask for it.

use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, HeaderValue, header};
use axum::response::Response;
use futures::StreamExt;
use h3lp::Value;
use lambdaorm::connection::PartEncoder;
use std::sync::Arc;
use tokio::sync::mpsc;

use crate::application::operations::{Batch, Ctx};
use crate::application::rows;
use crate::application::schemas::ServedSchema;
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
        rows::in_pieces(value, |piece| sender.blocking_send(Bytes::from(piece)).is_ok());
    });
    response(Body::from_stream(futures::stream::poll_fn(move |cx| {
        receiver
            .poll_recv(cx)
            .map(|piece| piece.map(Ok::<_, std::convert::Infallible>))
    })))
}

/// Runs a query and answers it in the format. The parts of a large read go out as soon as they are encoded; the rows are
/// not kept, and the connection to the database does not wait for a slow client: what waits are the encoded parts.
pub async fn execute(schema: Arc<ServedSchema>, ctx: Ctx, body: serde_json::Value) -> Response {
    let (out, mut parts) = mpsc::unbounded_channel();
    let encode: PartEncoder = Arc::new(|part| rows::batch(&part).map_err(|e| lambdaorm::Error::Other(e.to_string())));
    let mut run = Box::pin(async move { schema.execute_in_parts(&ctx, &body, Some((encode, out))).await });
    // most of them end here, without another task
    let first = tokio::select! {
        biased;
        result = &mut run => match parts.try_recv() {
            Err(_) => return answer(result),
            Ok(first) => return large(first, parts, Running::Ended(Box::new(result))),
        },
        Some(first) = parts.recv() => first,
    };
    let run = opentelemetry::trace::FutureExt::with_context(run, opentelemetry::Context::current());
    let task = match crate::infrastructure::log::TRACE.try_with(Clone::clone) {
        Ok(trace) => tokio::spawn(crate::infrastructure::log::TRACE.scope(trace, run)),
        Err(_) => tokio::spawn(run),
    };
    large(first, parts, Running::Task(Task(task)))
}

/// The task of a read, that ends when nobody waits for its answer
struct Task(tokio::task::JoinHandle<GatewayResult<Value>>);

impl Drop for Task {
    fn drop(&mut self) {
        self.0.abort();
    }
}

enum Running {
    Task(Task),
    Ended(Box<GatewayResult<Value>>),
}

impl Running {
    /// What goes after the parts: the rest of the rows and the end, or the error
    async fn end(self) -> Vec<u8> {
        let result = match self {
            Running::Ended(result) => *result,
            Running::Task(mut task) => (&mut task.0)
                .await
                .unwrap_or_else(|e| Err(GatewayError::internal(format!("the read failed: {e}")))),
        };
        let encoded = result.and_then(|rest| match rest.as_list() {
            Some([]) | None => Ok(Vec::new()),
            Some(rest) => {
                rows::batch(rest).map_err(|e| GatewayError::internal(format!("the answer could not be encoded: {e}")))
            }
        });
        match encoded {
            Ok(rest) => [rest, rows::end(None)].concat(),
            Err(error) => rows::end(Some(&error)),
        }
    }
}

/// The answer of a read whose rows go out by parts
fn large(first: Vec<u8>, parts: mpsc::UnboundedReceiver<Vec<u8>>, running: Running) -> Response {
    let start = [rows::start(), first].concat();
    response(Body::from_stream(
        futures::stream::unfold(
            (Some(start), parts, Some(running)),
            |(start, mut parts, running)| async move {
                let piece = match start {
                    Some(start) => start,
                    None => match parts.recv().await {
                        Some(part) => part,
                        None => return Some((running?.end().await, (None, parts, None))),
                    },
                };
                Some((piece, (None, parts, running)))
            },
        )
        .map(|piece| Ok::<_, std::convert::Infallible>(Bytes::from(piece))),
    ))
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
