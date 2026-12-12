//! MCP over Streamable HTTP (orig: `infrastructure/input/mcp/mcpHttpTransport.ts`): `POST {basePath}/{schema}/mcp`
//! with one JSON-RPC message, answered in JSON; stateless (no Mcp-Session-Id, no GET stream). A notification is 202.

use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::http::Method;
use axum::response::Response;
use serde_json::{Value, json};

use super::web::{Gateway, Req, empty, json_response, refusal_response};
use crate::application::mcp::{McpServer, rpc_failure};
use crate::application::operations::Ctx;
use crate::domain::config::TransportConfig;

pub const NAME: &str = "mcpHttp";

pub struct McpHttpTransport {
    pub config: TransportConfig,
    pub gateway: Arc<Gateway>,
}

impl std::fmt::Debug for McpHttpTransport {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("McpHttpTransport").finish_non_exhaustive()
    }
}

impl McpHttpTransport {
    pub fn new(config: TransportConfig, gateway: Arc<Gateway>) -> Arc<Self> {
        Arc::new(McpHttpTransport { config, gateway })
    }

    pub fn router(self: &Arc<Self>) -> Router {
        Router::new()
            .fallback(handle)
            .layer(axum::middleware::from_fn(crate::infrastructure::web::traced))
            .with_state(Arc::clone(self))
    }
}

async fn handle(State(t): State<Arc<McpHttpTransport>>, request: axum::extract::Request) -> Response {
    let req = match Req::read(request, t.gateway.config.server.request_body_size).await {
        Ok(req) => req,
        Err(response) => return response,
    };
    let base = t.config.base_path.as_str();
    let relative = req
        .path
        .strip_prefix(base)
        .unwrap_or("")
        .trim_end_matches('/')
        .to_owned();
    if req.method == Method::GET && (relative == "/health" || relative.is_empty() && base.is_empty()) {
        return json_response(200, &t.gateway.directory.health(), false);
    }
    let found = relative
        .strip_suffix("/mcp")
        .map(|prefix| {
            if prefix.is_empty() {
                "/".to_owned()
            } else {
                prefix.to_owned()
            }
        })
        .and_then(|prefix| {
            t.gateway
                .schema_of(NAME, &prefix)
                .filter(|(_, rest)| rest.is_empty() || *rest == "/")
                .map(|(s, _)| Arc::clone(&s))
        })
        .or_else(|| {
            // the only schema at the root: {basePath}/mcp
            (relative == "/mcp")
                .then(|| t.gateway.directory.exposed_on(NAME).find(|s| s.path.is_empty()))
                .flatten()
        });
    let Some(schema) = found else {
        return json_response(
            404,
            &json!({ "error": "Not Found", "message": format!("no MCP endpoint at {}", req.path) }),
            false,
        );
    };
    if req.method != Method::POST {
        // stateless: no stream to open (GET) and no session to end (DELETE)
        let mut response = json_response(
            405,
            &rpc_failure(
                &Value::Null,
                -32000,
                "Method not allowed: this endpoint is stateless, use POST",
            ),
            false,
        );
        response
            .headers_mut()
            .insert(axum::http::header::ALLOW, axum::http::HeaderValue::from_static("POST"));
        return response;
    }
    let principal = match t
        .gateway
        .authenticator(Some(&schema), &t.config)
        .authenticate(&req.headers)
        .await
    {
        Ok(p) => p.with_actor(&[("ip", req.ip())]),
        Err(refusal) => return refusal_response(&refusal),
    };
    let message: Value = match serde_json::from_slice(&req.body) {
        Ok(m) => m,
        Err(e) => {
            return json_response(
                400,
                &rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}")),
                false,
            );
        }
    };
    let ctx = Ctx {
        principal,
        transport: NAME,
    };
    let server = McpServer {
        schema: &schema,
        config: &t.gateway.config.mcp,
        uptime: t.gateway.directory.uptime(),
    };
    let messages = match message {
        Value::Array(list) => list,
        one => vec![one],
    };
    let mut answers = Vec::new();
    for message in &messages {
        let answer = match crate::infrastructure::web::meta_traceparent(message) {
            Some(traceparent) => {
                let trace = crate::domain::trace::TraceContext::under(Some(traceparent));
                crate::infrastructure::log::TRACE
                    .scope(trace, server.handle(&ctx, message))
                    .await
            }
            None => server.handle(&ctx, message).await,
        };
        if let Some(answer) = answer {
            answers.push(answer);
        }
    }
    match answers.len() {
        0 => empty(202),
        1 if messages.len() == 1 => json_response(200, &answers.remove(0), false),
        _ => json_response(200, &Value::Array(answers), false),
    }
}
