//! A read in streaming (the gateway ≥ 8.2): [`Client::stream`].

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Value};

use crate::client::{Client, QueryOptions};
use crate::error::{Error, ErrorCode, Result};
use crate::transport::stream::Rows;
use crate::transport::Undecoded;

/// A read in streaming: its rows a batch at a time as the gateway reads them, without the whole result in memory on
/// either side. Dropping it (or [`RowStream::close`]) before its end stops the read in the gateway.
///
/// ```no_run
/// # async fn run(gw: lambdaorm_gateway::Client) -> lambdaorm_gateway::Result<()> {
/// use lambdaorm_gateway::QueryOptions;
/// let options = QueryOptions { batch_size: Some(500), ..Default::default() };
/// let mut stream = gw.stream("Orders.include(p => p.details)", serde_json::json!({}), Some(&options)).await?;
/// while let Some(batch) = stream.next_batch().await? {
///     println!("{} orders", batch.len());
/// }
/// # Ok(())
/// # }
/// ```
pub struct RowStream {
    client: Client,
    rows: Option<Rows>,
}

impl RowStream {
    /// The next batch, `None` at the end. An error after the first rows (the gateway's, with the same code as
    /// `execute`'s) comes here; a stream cut before its end is [`ErrorCode::Transport`].
    pub async fn next_batch(&mut self) -> Result<Option<Vec<Value>>> {
        self.next_batch_as().await
    }

    /// [`RowStream::next_batch`] with its rows decoded into T.
    pub async fn next_batch_as<T: DeserializeOwned>(&mut self) -> Result<Option<Vec<T>>> {
        let Some(rows) = self.rows.as_mut() else { return Ok(None) };
        let next = match rows {
            Rows::Binary(r) => r.next().await,
            Rows::Rest(r) => match r.next().await {
                Ok(lines) => lines.map(|lines| lines.decode()).transpose(),
                Err(e) => Err(Undecoded::Transport(Box::new(e))),
            },
            Rows::WebSocket(r) => match r.next().await {
                Ok(values) => values.map(|v| serde_json::from_value(Value::Array(v)).map_err(Undecoded::Type)).transpose(),
                Err(e) => Err(Undecoded::Transport(Box::new(e))),
            },
        };
        if matches!(next, Ok(None) | Err(Undecoded::Transport(_))) {
            self.finish();
        }
        next.map_err(|e| match e {
            Undecoded::Type(e) => {
                Error::new(ErrorCode::Internal, format!("a batch of the stream doesn't decode: {e}")).on(self.client.transport())
            }
            Undecoded::Transport(mut e) => {
                e.operation.get_or_insert_with(|| "stream".to_string());
                e.transport.get_or_insert(self.client.transport());
                *e
            }
        })
    }

    /// Stops the stream: before its end, the read in the gateway stops too.
    pub async fn close(mut self) {
        if let Some(Rows::WebSocket(r)) = self.rows.take() {
            if !r.answered() {
                self.client.channel().cancel_stream(r.id, r.key).await;
            } else {
                self.client.channel().stream_ended(r.key);
            }
        }
    }

    /// It ended (well or not): nothing to stop
    fn finish(&mut self) {
        if let Some(Rows::WebSocket(r)) = self.rows.take() {
            self.client.channel().stream_ended(r.key);
        }
    }
}

impl Drop for RowStream {
    fn drop(&mut self) {
        // REST: dropping the response drops the request. WebSocket: query.cancel, on the runtime if there is one
        if let Some(Rows::WebSocket(r)) = self.rows.take() {
            let client = self.client.clone();
            if let Ok(runtime) = tokio::runtime::Handle::try_current() {
                runtime.spawn(async move { client.channel().cancel_stream(r.id, r.key).await });
            } else {
                client.channel().stream_ended(r.key);
            }
        }
    }
}

impl Client {
    /// A read in streaming (the gateway ≥ 8.2): its rows in batches of `options.batch_size` as the gateway reads
    /// them. Only reads (a write is [`ErrorCode::Invalid`], `StreamNotSupportedError`), over `http(s)://` (NDJSON)
    /// and `ws(s)://` (`query.stream`); on MCP, [`ErrorCode::Unsupported`]. An error before the first row comes here.
    pub async fn stream(&self, query: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<RowStream> {
        let data = serde_json::to_value(data).map_err(|e| Error::new(ErrorCode::Invalid, format!("the data is not JSON: {e}")))?;
        let data = if data.is_null() { json!({}) } else { data };
        let mut params = json!({ "query": query, "data": data });
        let options = self.query_options(options)?;
        if !options.is_null() {
            params["options"] = options;
        }
        let rows = self.channel().stream(params).await.map_err(|mut e| {
            e.operation.get_or_insert_with(|| "stream".to_string());
            e.transport.get_or_insert(self.transport());
            e
        })?;
        Ok(RowStream { client: self.clone(), rows: Some(rows) })
    }
}
