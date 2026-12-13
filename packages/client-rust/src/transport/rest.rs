use std::sync::Arc;

use serde_json::Value;

use super::{cause_of, within, ErrorBody};
use crate::connection::{Target, Transport};
use crate::error::{Error, Result};
use crate::operations::{self, Args};

/// The REST API: each operation a request under the route of the schema
pub(crate) struct Rest {
    target: Arc<Target>,
    http: reqwest::Client,
}

impl Rest {
    /// POST /execute with Accept: application/x-ndjson: within the timeout of the connection, its headers; then its
    /// rows as they come
    pub async fn stream(&self, body: Value) -> Result<super::stream::Rows> {
        let url = format!("{}/execute", self.target.url);
        let response = within(&self.target, "stream", async {
            let mut request = self.http.post(&url).header("Accept", "application/x-ndjson").header("Content-Type", "application/json");
            for (name, value) in self.target.headers_now().await? {
                request = request.header(name, value);
            }
            request
                .body(body.to_string())
                .send()
                .await
                .map_err(|e| Error::transport(Transport::Http, format!("POST {url}: {}", cause_of(&e))))
        })
        .await?;
        let status = response.status().as_u16();
        let ndjson =
            response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.contains("ndjson"));
        if (200..300).contains(&status) && ndjson {
            return Ok(super::stream::Rows::Rest(super::stream::NdjsonRows::new(response)));
        }
        let text = response.text().await.unwrap_or_default();
        if (200..300).contains(&status) {
            return Err(Error::transport(Transport::Http, "POST /execute did not answer NDJSON: a gateway older than 8.2"));
        }
        let body: ErrorBody = serde_json::from_str(text.trim()).unwrap_or_default();
        let message = body.message.filter(|m| !m.is_empty()).unwrap_or_else(|| text.trim().to_string());
        Err(Error::gateway(Transport::Http, status, body.error, body.code.as_ref(), message, body.suggestions.unwrap_or_default())
            .with_fault(body.category, body.entity, body.action))
    }

    pub fn new(target: Arc<Target>, http: reqwest::Client) -> Rest {
        Rest { target, http }
    }

    pub async fn call(&self, operation: &str, a: &Args) -> Result<Value> {
        let route = operations::rest(operation, a).ok_or_else(|| Error::unsupported(Transport::Http, operation))?;
        within(&self.target, operation, async {
            let url = format!("{}{}", self.target.url, route.path);
            let method = reqwest::Method::from_bytes(route.method.as_bytes()).expect("a method of HTTP");
            let mut request = self.http.request(method, &url).header("Accept", "application/json");
            for (name, value) in self.target.headers_now().await? {
                request = request.header(name, value);
            }
            if let Some(body) = &route.body {
                request = request.header("Content-Type", "application/json").body(body.to_string());
            }
            if let Some(id) = a.get("transaction").and_then(Value::as_str) {
                request = request.header(operations::TRANSACTION_HEADER, id);
            }
            let what = format!("{} {url}", route.method);
            let response = request.send().await.map_err(|e| Error::transport(Transport::Http, format!("{what}: {}", cause_of(&e))))?;
            let status = response.status().as_u16();
            let plain_text = response
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.starts_with("text/plain"));
            let text = response.text().await.map_err(|e| Error::transport(Transport::Http, format!("{what}: {}", cause_of(&e))))?;
            if status == 204 {
                return Ok(Value::Null);
            }
            let trimmed = text.trim();
            if (200..300).contains(&status) {
                if trimmed.is_empty() {
                    return Ok(Value::Null);
                }
                // typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
                if plain_text {
                    return Ok(Value::String(text));
                }
                return serde_json::from_str(trimmed).map_err(|_| {
                    Error::transport(Transport::Http, format!("{} {} answered something that is not JSON", route.method, route.path))
                });
            }
            let body: ErrorBody = serde_json::from_str(trimmed).unwrap_or_default();
            let message =
                body.message.filter(|m| !m.is_empty()).or_else(|| (!trimmed.is_empty()).then(|| trimmed.to_string())).unwrap_or_else(
                    || reqwest::StatusCode::from_u16(status).ok().and_then(|s| s.canonical_reason()).unwrap_or("error").to_string(),
                );
            Err(Error::gateway(Transport::Http, status, body.error, body.code.as_ref(), message, body.suggestions.unwrap_or_default())
                .with_fault(body.category, body.entity, body.action))
        })
        .await
    }
}
