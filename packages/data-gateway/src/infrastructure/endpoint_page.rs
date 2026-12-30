//! What a browser sees at the root of a transport (`GET {basePath}/` that accepts HTML): Swagger UI in `http`, and a
//! page of its own in `webSocket` (its methods, `assets/websocket-methods.yaml`), `mcpHttp` and `mcpWebSocket` (the
//! tools, the resources and the prompts of each schema), which runs them with the credential written in it. Nothing of
//! a schema is in the page: only its route and the credential it takes, as `/schemas` and `/openapi.json` tell.

use std::sync::LazyLock;

use axum::http::{HeaderMap, HeaderValue, header};
use axum::response::Response;
use serde_json::{Value, json};

use super::web::{Gateway, text_response};
use crate::domain::config::{AuthenticationConfig, TransportConfig};

const PAGE: &str = include_str!("../../assets/endpoint.html");

/// The methods of the WebSocket, by section
static METHODS: LazyLock<Value> = LazyLock::new(|| {
    let yaml: serde_yaml_ng::Value = serde_yaml_ng::from_str(include_str!("../../assets/websocket-methods.yaml"))
        .unwrap_or(serde_yaml_ng::Value::Null);
    serde_json::to_value(yaml).unwrap_or_default()
});

pub fn websocket_methods() -> &'static Value {
    &METHODS
}

/// A browser that opens an address asks for HTML; a client, curl and a health check don't
pub fn wants_html(headers: &HeaderMap) -> bool {
    headers
        .get_all(header::ACCEPT)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .any(|v| v.to_ascii_lowercase().contains("text/html"))
}

/// The credentials an authentication takes, in its order: `{ kind: apikey | bearer | basic | none, header? }`
fn credentials(config: &AuthenticationConfig) -> Vec<Value> {
    fn add(config: &AuthenticationConfig, out: &mut Vec<Value>) {
        let credential = match (config.adapter.as_str(), config.kind.as_deref()) {
            ("none", _) => json!({ "kind": "none" }),
            ("methods", _) => return config.methods.iter().for_each(|m| add(m, out)),
            ("jwt", _) | (_, Some("bearer")) => json!({ "kind": "bearer" }),
            (_, Some("basic")) => json!({ "kind": "basic" }),
            _ => json!({ "kind": "apikey", "header": config.header.as_deref().unwrap_or("x-api-key") }),
        };
        if !out.contains(&credential) {
            out.push(credential);
        }
    }
    let mut out = Vec::new();
    add(config, &mut out);
    out
}

/// The page of `webSocket`, `mcpHttp` or `mcpWebSocket`
pub fn page(gateway: &Gateway, transport: &str, config: &TransportConfig) -> Response {
    let mut schemas: Vec<Value> = gateway
        .directory
        .exposed_on(transport)
        .map(|s| {
            json!({
                "path": s.path,
                "label": if s.path.is_empty() { "/" } else { s.path.as_str() },
                "credentials": credentials(&gateway.authentication(Some(&s), config))
            })
        })
        .collect();
    let web_socket = transport == super::websocket::NAME;
    // the connection to the root, when no schema is there
    if web_socket && !schemas.iter().any(|s| s["path"] == "") {
        schemas.push(json!({
            "path": "", "label": "/ (the gateway)", "root": true,
            "credentials": credentials(&gateway.authentication(None, config))
        }));
    }
    let mut data = json!({
        "transport": transport,
        "page": if web_socket { "webSocket" } else { "mcp" },
        "version": gateway.directory.version,
        "legacySse": config.legacy_sse,
        "schemas": schemas
    });
    if web_socket {
        data["methods"] = websocket_methods().clone();
    }
    render(&data)
}

fn render(data: &Value) -> Response {
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    // inside a <script>: no "<" that could end it
    let data = data.to_string().replace('<', "\\u003c");
    let html = PAGE.replace("NONCE", &nonce).replace("CONFIG", &data);
    let mut response = text_response(200, "text/html; charset=utf-8", html);
    let policy = format!(
        "default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; connect-src 'self' ws: wss:; \
         base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    );
    let headers = response.headers_mut();
    if let Ok(policy) = HeaderValue::from_str(&policy) {
        headers.insert(header::CONTENT_SECURITY_POLICY, policy);
    }
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers.insert(header::VARY, HeaderValue::from_static("Accept"));
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::rpc;

    fn documented() -> Vec<String> {
        websocket_methods()
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|section| section["methods"].as_array().unwrap())
            .map(|m| m["method"].as_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn every_method_of_the_websocket_is_documented_once() {
        let documented = documented();
        // those of rpc.rs, and those the transport and the interactive transactions answer
        let others = [
            "general.whoami",
            "gateway.schemas",
            "query.stream",
            "query.cancel",
            "subscribe.entity",
            "subscribe.query",
            "unsubscribe",
            "transaction.begin",
            "transaction.commit",
            "transaction.rollback",
        ];
        for method in rpc::METHODS.iter().chain(&others) {
            assert_eq!(documented.iter().filter(|m| m == method).count(), 1, "{method}");
        }
        assert_eq!(documented.len(), rpc::METHODS.len() + others.len());
    }

    #[test]
    fn an_example_has_the_parameters_its_method_requires() {
        for section in websocket_methods().as_array().unwrap() {
            for method in section["methods"].as_array().unwrap() {
                let params = method["params"].as_array().cloned().unwrap_or_default();
                for required in params.iter().filter(|p| p["required"] == true) {
                    let name = required["name"].as_str().unwrap();
                    assert!(!method["example"][name].is_null(), "{} {name}", method["method"]);
                }
                for name in method["example"].as_object().into_iter().flatten().map(|(k, _)| k) {
                    assert!(
                        params.iter().any(|p| p["name"] == name.as_str()),
                        "{} {name}",
                        method["method"]
                    );
                }
            }
        }
    }

    #[test]
    fn html_only_for_a_browser() {
        let accept = |value: &'static str| HeaderMap::from_iter([(header::ACCEPT, HeaderValue::from_static(value))]);
        assert!(wants_html(&accept("text/html,application/xhtml+xml,*/*;q=0.8")));
        assert!(!wants_html(&accept("*/*")));
        assert!(!wants_html(&accept("application/json, text/event-stream")));
        assert!(!wants_html(&HeaderMap::new()));
    }

    #[test]
    fn the_credentials_of_each_method_once() {
        let config: AuthenticationConfig = serde_json::from_value(json!({ "methods": [
            { "adapter": "jwt", "issuer": "http://idp.test" }, { "adapter": "local", "type": "bearer" },
            { "adapter": "local", "type": "basic" }, { "adapter": "local", "header": "X-Key" }, { "adapter": "none" }
        ] }))
        .unwrap();
        assert_eq!(
            Value::Array(credentials(&config)),
            json!([{ "kind": "bearer" }, { "kind": "basic" }, { "kind": "apikey", "header": "X-Key" }, { "kind": "none" }])
        );
    }

    #[tokio::test]
    async fn what_the_page_carries_cannot_end_its_script() {
        let response = render(&json!({ "schemas": [{ "path": "</script><script>alert(1)</script>" }] }));
        assert!(response.headers().contains_key(header::CONTENT_SECURITY_POLICY));
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let html = String::from_utf8(body.to_vec()).unwrap();
        assert!(!html.contains("<script>alert"));
        assert!(html.contains("\\u003c/script>"));
        assert!(!html.contains("NONCE"));
    }
}
