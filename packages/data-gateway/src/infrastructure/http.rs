//! The REST API on its own port, for every schema exposed on it: under `{basePath}/{schema}` (or at `{basePath}` for the
//! only schema at the root); `{basePath}/schemas` lists them (orig: `infrastructure/input/http/httpTransport.ts`). As
//! management, the same routes plus the sessions (`/sessions`), the administration (`/admin`) and the WebSocket of
//! events (`/events`), for the data-gateway-ide: every request needs a session. No CORS: a browser reaches it through a
//! backend of its own origin.

use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::{FromRequestParts, State, WebSocketUpgrade};
use axum::http::{HeaderValue, Method, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Map, Value, json};

use super::admin_mcp_streams::{self, AdminMcpStreams};
use super::auth::Authenticator;
use super::endpoint_page;
use super::events;
use super::rows;
use super::telemetry;
use super::web::{
    Gateway, Req, answer, answer_rows, empty, error_response, execute_rows, json_response, percent_decode,
    refusal_response, text_response,
};
use crate::application::admin::AdminService;
use crate::application::operations::Ctx;
use crate::application::schemas::ServedSchema;
use crate::application::sessions::Authenticated;
use crate::domain::auth::{Principal, qualify};
use crate::domain::config::{AuthenticationConfig, TransportConfig};
use crate::domain::error::{GatewayError, GatewayResult};

pub(super) const SESSION_HEADER: &str = "x-data-gateway-session";

pub struct HttpTransport {
    /// http (the clients) or management (the data-gateway-ide)
    pub name: &'static str,
    pub config: TransportConfig,
    pub gateway: Arc<Gateway>,
    openapi: Value,
    /// the connections open of the MCP of management
    admin_mcp: Arc<AdminMcpStreams>,
}

impl std::fmt::Debug for HttpTransport {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("HttpTransport")
            .field("name", &self.name)
            .finish_non_exhaustive()
    }
}

/// The transports of this gateway as GET /transports tells them: an IDE finds there its WebSocket and MCP. `page`: what
/// a browser sees there; `publicUrl`, when it is configured: where who is outside reaches it
pub fn transports_info(gateway: &Gateway) -> Value {
    let t = &gateway.config.transports;
    let mut out = Vec::new();
    let mut add = |name: &str, config: &TransportConfig, rest: Value| {
        let mut info = json!({ "name": name, "port": config.port, "basePath": config.base_path, "page": "/" });
        if let Some(url) = public_url(name, config) {
            info["publicUrl"] = Value::from(url);
        }
        if let (Some(info), Value::Object(rest)) = (info.as_object_mut(), rest) {
            info.extend(rest);
        }
        out.push(info);
    };
    if let Some(c) = &t.http {
        // ssePath: the Server-Sent Events of its subscriptions (docs/SUBSCRIPTIONS.md §3)
        add(
            "http",
            c,
            json!({ "docs": "/openapi.json", "ssePath": "/{schema}/subscribe" }),
        );
    }
    if let Some(c) = &t.web_socket {
        add(
            "webSocket",
            c,
            json!({ "schemaPath": "/{schema}", "docs": "/asyncapi.json" }),
        );
    }
    if let Some(c) = &t.mcp_http {
        add(
            "mcpHttp",
            c,
            json!({ "schemaPath": "/{schema}/mcp", "legacySse": c.legacy_sse }),
        );
    }
    if let Some(c) = &t.mcp_web_socket {
        add("mcpWebSocket", c, json!({ "schemaPath": "/{schema}/mcp" }));
    }
    Value::Array(out)
}

/// The public URL of a transport with the scheme it is connected with (`ws(s)` in the WebSockets), whichever it was
/// written with
fn public_url(name: &str, config: &TransportConfig) -> Option<String> {
    let (scheme, rest) = config.public_url.as_deref()?.split_once("://")?;
    let secure = matches!(scheme, "https" | "wss");
    let scheme = match (name.ends_with("ebSocket"), secure) {
        (true, true) => "wss",
        (true, false) => "ws",
        (false, true) => "https",
        (false, false) => "http",
    };
    Some(format!("{scheme}://{rest}"))
}

fn openapi_of(gateway: &Gateway, transport: &'static str, config: &TransportConfig) -> Value {
    let yaml: serde_yaml_ng::Value =
        serde_yaml_ng::from_str(include_str!("../../assets/openapi.yaml")).unwrap_or(serde_yaml_ng::Value::Null);
    let mut document = serde_json::to_value(yaml).unwrap_or_default();
    document["info"]["version"] = Value::from(gateway.directory.version.as_str());
    let servers: Vec<Value> = gateway
        .directory
        .exposed_on(transport)
        .map(|s| {
            let url = format!("{}{}", config.base_path, if s.path.is_empty() { String::new() } else { format!("/{}", s.path) });
            json!({ "description": format!("schema {}", s.label()), "url": if url.is_empty() { "/".to_owned() } else { url } })
        })
        .collect();
    document["servers"] = Value::Array(servers);
    let schemas: Vec<_> = gateway.directory.exposed_on(transport).collect();
    let mut authentications: Vec<AuthenticationConfig> = schemas
        .iter()
        .map(|s| gateway.authentication(Some(s), config))
        .collect();
    if authentications.is_empty() {
        authentications.push(gateway.authentication(None, config));
    }
    with_security(&mut document, &authentications);
    document
}

/// The security of the OpenAPI document as the schemas served are configured: the schemes they use (a bearer token, an
/// API key in its header, basic), offered by Authorize, and any of them for every operation (the routes that need none
/// keep `security: []`). One that lets in who brings no credential adds the empty requirement.
fn with_security(document: &mut Value, authentications: &[AuthenticationConfig]) {
    fn add(config: &AuthenticationConfig, schemes: &mut Map<String, Value>, names: &mut Vec<String>) {
        let kind = match config.adapter.as_str() {
            "none" => return,
            "methods" => {
                return config.methods.iter().for_each(|m| add(m, schemes, names));
            }
            "jwt" => "bearer",
            _ => config.kind.as_deref().unwrap_or("apikey"),
        };
        let (name, scheme) = match kind {
            "bearer" => (
                "bearerAuth".to_owned(),
                json!({ "type": "http", "scheme": "bearer", "description": "The token (Authorization: Bearer <token>)" }),
            ),
            "basic" => (
                "basicAuth".to_owned(),
                json!({ "type": "http", "scheme": "basic", "description": "The user and the password (Authorization: Basic)" }),
            ),
            _ => {
                let header = config.header.as_deref().unwrap_or("x-api-key");
                let scheme = json!({ "type": "apiKey", "in": "header", "name": header, "description": format!("The API key, in the {header} header") });
                // the API keys of two schemas in different headers: a scheme for each header
                let name = match schemes.get("apiKeyAuth") {
                    Some(other) if *other != scheme => format!("apiKeyAuth_{header}"),
                    _ => "apiKeyAuth".to_owned(),
                };
                (name, scheme)
            }
        };
        if schemes.insert(name.clone(), scheme).is_none() {
            names.push(name);
        }
    }
    let mut schemes = Map::new();
    let mut names = Vec::new();
    for config in authentications {
        add(config, &mut schemes, &mut names);
    }
    let mut security: Vec<Value> = names.into_iter().map(|name| json!({ name: [] })).collect();
    if authentications.iter().any(AuthenticationConfig::admits_anonymous) {
        security.push(json!({}));
    }
    document["components"]["securitySchemes"] = Value::Object(schemes);
    document["security"] = Value::Array(security);
}

/// Swagger UI; with `?tag=subscriptions`, only the operations of that tag. It shows the events of a stream as they come
const SWAGGER_UI: &str = include_str!("../../assets/swagger.html");

impl HttpTransport {
    pub fn new(name: &'static str, config: TransportConfig, gateway: Arc<Gateway>) -> Arc<Self> {
        let openapi = openapi_of(&gateway, name, &config);
        Arc::new(HttpTransport {
            name,
            config,
            gateway,
            openapi,
            admin_mcp: Arc::default(),
        })
    }

    pub fn router(self: &Arc<Self>) -> Router {
        Router::new()
            .fallback(handle)
            .layer(axum::middleware::from_fn(crate::infrastructure::web::traced))
            .with_state(Arc::clone(self))
    }

    fn management(&self) -> bool {
        self.name == "management"
    }

    /// Who calls: management, its session; else the credential as the schema's authentication takes it
    async fn authenticate(
        &self,
        req: &Req,
        schema: Option<&ServedSchema>,
    ) -> Result<(Principal, Option<Authenticated>), Response> {
        if self.management() {
            let sessions = self.gateway.sessions.as_ref().expect("the sessions of management");
            return match sessions
                .authenticate(
                    req.header(SESSION_HEADER).map(str::trim),
                    req.ip().as_deref(),
                    &self.gateway.catalog,
                )
                .await
            {
                Ok(auth) => {
                    let principal = principal_of(&auth, req.ip());
                    Ok((principal, Some(auth)))
                }
                Err(error) => Err(error_response(&error)),
            };
        }
        let authenticator: Authenticator = self.gateway.authenticator(schema, &self.config);
        match authenticator.authenticate(&req.headers).await {
            Ok(principal) => Ok((principal.with_actor(&[("ip", req.ip())]), None)),
            Err(refusal) => Err(refusal_response(&refusal)),
        }
    }

    fn ctx(&self, principal: Principal) -> Ctx {
        Ctx {
            principal,
            transport: self.name,
        }
    }
}

/// Who calls management with a session: its credential, and what the history says of it
pub(super) fn principal_of(auth: &Authenticated, ip: Option<String>) -> Principal {
    let client = auth.session.client.as_ref().and_then(|c| {
        let app = c.get("app")?.as_str()?;
        Some(match c.get("version").and_then(Value::as_str) {
            Some(v) => format!("{app} {v}"),
            None => app.to_owned(),
        })
    });
    auth.principal.clone().with_actor(&[
        ("session", Some(auth.session.id.clone())),
        ("client", client),
        ("ip", auth.session.ip.clone().or(ip)),
    ])
}

async fn handle(State(t): State<Arc<HttpTransport>>, request: axum::extract::Request) -> Response {
    // the WebSockets of management, its events and its MCP: before the body is read
    let socket = request
        .uri()
        .path()
        .strip_prefix(t.config.base_path.as_str())
        .filter(|p| t.management() && matches!(*p, "/events" | "/admin/mcp"))
        .filter(|_| request.headers().contains_key(header::UPGRADE))
        .map(str::to_owned);
    if let Some(socket) = socket {
        let (mut parts, _) = request.into_parts();
        let ws = match WebSocketUpgrade::from_request_parts(&mut parts, &()).await {
            Ok(ws) => ws,
            Err(rejection) => return rejection.into_response(),
        };
        let peer = parts
            .extensions
            .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
            .map(|c| c.0);
        let gateway = Arc::clone(&t.gateway);
        return if socket == "/events" {
            events::upgrade(gateway, ws, &parts.headers, peer).await
        } else {
            admin_mcp_streams::upgrade(
                &t.admin_mcp,
                gateway,
                t.config.max_connections,
                ws,
                &parts.headers,
                peer,
            )
            .await
        };
    }
    let req = match Req::read(request, t.gateway.config.server.request_body_size).await {
        Ok(req) => req,
        Err(response) => return response,
    };
    let base = t.config.base_path.as_str();
    let Some(relative) = req.path.strip_prefix(base).map(str::to_owned) else {
        return not_a_route(&t, &req);
    };
    let relative = if relative.is_empty() { "/".to_owned() } else { relative };
    if !relative.starts_with('/') {
        return not_a_route(&t, &req);
    }
    if let Some(response) = general(&t, &req, &relative).await {
        telemetry::route(format!("{base}{}", telemetry::template(&segments_of(&relative))));
        return response;
    }
    let Some((schema, rest)) = t.gateway.schema_of(t.name, &relative) else {
        return not_a_route(&t, &req);
    };
    let rest = if rest.is_empty() { "/" } else { rest };
    // the route of its span and its metric: the schema as a parameter, never the concrete path
    let prefix = if schema.path.is_empty() {
        base.to_owned()
    } else {
        format!("{base}/{{schema}}")
    };
    let template = telemetry::template(&segments_of(rest));
    telemetry::route(if template == "/" && !schema.path.is_empty() {
        prefix
    } else {
        format!("{prefix}{template}")
    });
    schema_route(&t, &req, &schema, rest).await
}

/// The segments of a path (still encoded: a template doesn't need them decoded)
fn segments_of(path: &str) -> Vec<&str> {
    path.split('/').filter(|s| !s.is_empty()).collect()
}

fn not_a_route(t: &HttpTransport, req: &Req) -> Response {
    json_response(
        404,
        &json!({ "error": "NotFoundError", "message": format!("{} {} is not a route of this gateway; the schemas are at {}/schemas", req.method, req.path, t.config.base_path) }),
        false,
    )
}

/// The metrics in the text of Prometheus: the gateway's (`http.server.request.duration`) and λORM's, of every schema
/// (an SDK per process); empty with `observability.metrics.enabled: false` or `OTEL_SDK_DISABLED`
fn metrics() -> Response {
    text_response(
        200,
        "text/plain; version=0.0.4",
        telemetry::prometheus().unwrap_or_default(),
    )
}

/// The routes of the gateway itself, at its base path
async fn general(t: &Arc<HttpTransport>, req: &Req, relative: &str) -> Option<Response> {
    let g = &t.gateway;
    let get = req.method == Method::GET;
    let swagger = |document: String| {
        text_response(
            200,
            "text/html; charset=utf-8",
            SWAGGER_UI.replace("OPENAPI", &document),
        )
    };
    // the root in a browser; the document by a relative path: behind an ingress the base path may be another
    if get && relative == "/" && !t.management() && endpoint_page::wants_html(&req.headers) {
        let document = if req.path.ends_with('/') {
            "openapi.json".to_owned()
        } else {
            format!("{}/openapi.json", t.config.base_path)
        };
        return Some(swagger(document));
    }
    match relative {
        "/schemas" if get => {
            return Some(json_response(200, &json!(g.directory.states()), req.beautiful()));
        }
        "/transports" if get => {
            return Some(json_response(200, &transports_info(g), req.beautiful()));
        }
        "/observability" if get && t.management() => {
            let body = match &g.config.explore {
                Some(explore) => json!({ "explore": explore }),
                None => json!({}),
            };
            return Some(json_response(200, &body, false));
        }
        "/metrics" if get => return Some(metrics()),
        "/openapi.json" if get => return Some(json_response(200, &t.openapi, req.beautiful())),
        "/doc" | "/doc/" | "/api-docs" | "/api-docs/" if get => {
            return Some(swagger(format!("{}/openapi.json", t.config.base_path)));
        }
        _ => {}
    }
    if t.management() && (relative == "/sessions" || relative.starts_with("/sessions/")) {
        return Some(sessions(t, req, &relative["/sessions".len()..]).await);
    }
    if t.management() && (relative == "/admin" || relative.starts_with("/admin/")) {
        let (principal, auth) = match t.authenticate(req, None).await {
            Ok(who) => who,
            Err(response) => return Some(response),
        };
        // its MCP by the HTTP+SSE of 2024-11-05
        match (relative, &auth) {
            ("/admin/sse", Some(auth)) if get => {
                return Some(admin_mcp_streams::open(
                    &t.admin_mcp,
                    g,
                    auth,
                    &t.config.base_path,
                    t.config.max_connections,
                ));
            }
            ("/admin/messages", Some(auth)) if req.method == Method::POST => {
                return Some(admin_mcp_streams::message(&t.admin_mcp, g, auth, principal, req));
            }
            _ => {}
        }
        return Some(admin(t, req, &principal, &relative["/admin".len()..]).await);
    }
    // several schemas (or one under a route): the general routes at the base
    let root = g.directory.exposed_on(t.name).any(|s| s.path.is_empty());
    if !root && get {
        match relative {
            "/health" => return Some(json_response(200, &g.directory.health(), req.beautiful())),
            "/ping" => {
                return Some(json_response(
                    200,
                    &json!({ "message": "pong", "time": crate::application::schemas::now_iso() }),
                    false,
                ));
            }
            "/version" => return Some(json_response(200, &g.directory.version(), false)),
            _ => {}
        }
    }
    None
}

/// The routes of a schema
/// The header of a request in an interactive transaction (G1): its id
const TRANSACTION_HEADER: &str = "x-data-gateway-transaction";

async fn schema_route(t: &Arc<HttpTransport>, req: &Req, schema: &Arc<ServedSchema>, rest: &str) -> Response {
    let beautiful = req.beautiful();
    let segments: Vec<String> = rest
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .map(percent_decode)
        .collect();
    let seg: Vec<&str> = segments.iter().map(String::as_str).collect();
    let get = req.method == Method::GET;
    let post = req.method == Method::POST;
    // the open routes of the schema
    if get {
        match seg.as_slice() {
            ["version"] => return json_response(200, &schema.version(), beautiful),
            ["health"] => {
                return json_response(200, &schema.health(t.gateway.directory.uptime()), beautiful);
            }
            ["ping"] => return json_response(200, &schema.ping(), beautiful),
            ["metrics"] => return metrics(),
            _ => {}
        }
    }
    let (principal, _) = match t.authenticate(req, Some(schema)).await {
        Ok(who) => who,
        Err(response) => return response,
    };
    // listed among the sessions of management (a session of management itself is not)
    let what = format!("{} /{}", req.method, seg.join("/"));
    t.gateway
        .seen(
            &principal,
            t.name,
            &req.headers,
            req.ip(),
            super::web::Call {
                schema: Some(&schema.path),
                what: Some(what),
                app: None,
            },
        )
        .await;
    let ctx = t.ctx(principal);
    let body = || req.json();
    match (req.method.clone(), seg.as_slice()) {
        (Method::GET, ["whoami"]) => json_response(200, &schema.whoami(&ctx), beautiful),
        (Method::GET, ["typings"]) => match schema.typings(&ctx) {
            Ok(text) => text_response(200, "text/plain; charset=utf-8", text),
            Err(error) => error_response(&error),
        },
        (Method::POST, [what @ ("constraints" | "metadata" | "model" | "parameters" | "plan")]) => {
            answer(body().and_then(|b| schema.describe_query(&ctx, what, &b)), beautiful)
        }
        (Method::POST, ["execute"]) => {
            let b = match body() {
                Ok(b) => b,
                Err(e) => return error_response(&e),
            };
            // in an interactive transaction (G1): by its header
            if let Some(id) = req.header(TRANSACTION_HEADER) {
                if rows::accepted(&req.headers) {
                    return rows::answer(schema.execute_rows_in(&ctx, id, &b).await);
                }
                return answer(schema.execute_in(&ctx, id, &b).await, beautiful);
            }
            if req
                .header("accept")
                .is_some_and(|a| a.to_lowercase().contains("application/x-ndjson"))
            {
                // the events of a trace go only as lines
                if rows::accepted(&req.headers) && b.pointer("/options/trace") != Some(&Value::Bool(true)) {
                    return rows::stream(schema.stream_as(&ctx, &b, true).await).await;
                }
                return ndjson(schema.stream(&ctx, &b).await).await;
            }
            if rows::accepted(&req.headers) {
                return rows::execute(Arc::clone(schema), ctx, b).await;
            }
            execute_rows(req, schema, &ctx, &b).await
        }
        (Method::GET, ["queries"]) => answer(schema.queries(&ctx), beautiful),
        (Method::POST, ["queries", name]) => {
            let b = match body() {
                Ok(b) => b,
                Err(e) => return error_response(&e),
            };
            if rows::accepted(&req.headers) {
                return rows::answer(schema.query_rows(&ctx, name, &b).await);
            }
            answer_rows(req, schema.query_rows(&ctx, name, &b).await).await
        }
        // a procedure or a function the schema declares (G3)
        (Method::POST, ["call", name]) => match body() {
            Ok(b) => answer(schema.call(&ctx, name, &b).await, beautiful),
            Err(e) => error_response(&e),
        },
        (Method::POST, ["script"]) => match body() {
            Ok(b) => match req.header(TRANSACTION_HEADER) {
                Some(id) => answer(schema.script_in(&ctx, id, &b).await, beautiful),
                None => answer(schema.script(&ctx, &b).await, beautiful),
            },
            Err(e) => error_response(&e),
        },
        // the interactive transactions (G1)
        (Method::POST, ["transactions"]) => {
            let b = if req.body.is_empty() { Ok(json!({})) } else { body() };
            match b {
                Ok(b) => answer(schema.begin(&ctx, &b).await, beautiful),
                Err(e) => error_response(&e),
            }
        }
        (Method::POST, ["transactions", id, "commit"]) => answer(schema.commit(&ctx, id).await, beautiful),
        (Method::POST, ["transactions", id, "rollback"]) => answer(schema.rollback(&ctx, id).await, beautiful),
        (Method::POST, ["execute-queued"]) => error_response(&GatewayError::not_implemented("execute-queued (queue)")),
        (Method::GET, ["approvals", _]) => error_response(&GatewayError::not_implemented("approvals")),
        // the files of some properties (docs/FILES_AND_PANELS.md): URLs signed for the storage, never the bytes
        (Method::GET, ["files"]) => answer(schema.files(&ctx), beautiful),
        (Method::POST, ["files", entity, property, "upload"]) => {
            let b = if req.body.is_empty() { Ok(json!({})) } else { body() };
            answer(
                b.and_then(|b| schema.file_upload(&ctx, entity, property, &b)),
                beautiful,
            )
        }
        (Method::GET, ["files", entity, property, "url"]) => {
            let key = req.query.get("key").map_or("", String::as_str);
            answer(schema.file_url(&ctx, entity, property, key).await, beautiful)
        }
        // the rows of a query to files of a storage
        (Method::GET, ["exports"]) => answer(schema.export_storages(&ctx), beautiful),
        (Method::POST, ["exports"]) => match body() {
            Ok(b) => match schema.export(&ctx, &b).await {
                Ok(events) => events_response(events),
                Err(error) => error_response(&error),
            },
            Err(e) => error_response(&e),
        },
        (Method::POST, ["exports", id, "stop"]) => answer(schema.export_stop(&ctx, id), beautiful),
        (Method::GET, ["subscribe"]) => subscribe(schema, &ctx, req).await,
        (Method::GET, ["schema"]) => answer(schema.schema(&ctx), beautiful),
        (Method::GET, ["schema", "version"]) => answer(schema.schema_version(&ctx), beautiful),
        (Method::GET, ["domain"]) => answer(
            schema.domain_in(&ctx, req.query.get("view").map(String::as_str)),
            beautiful,
        ),
        (Method::GET, ["sources"]) => answer(schema.sources(&ctx), beautiful),
        (Method::GET, ["sources", name]) => answer(schema.source(&ctx, name), beautiful),
        // the backups of a source and their restores (docs/BACKUP.md)
        (method, ["sources", source, "backups", rest @ ..]) => {
            backups(t, req, schema, &ctx, &method, source, rest).await
        }
        (method, ["sources", source, "restores", rest @ ..]) => {
            restores(t, req, schema, &ctx, &method, source, rest).await
        }
        (Method::GET, ["entities"]) => answer(
            schema.entities_in(&ctx, req.query.get("view").map(String::as_str)),
            beautiful,
        ),
        (Method::GET, ["entities", name]) => answer(
            schema.entity_in(&ctx, name, req.query.get("view").map(String::as_str)),
            beautiful,
        ),
        (Method::GET, ["search"]) => match req.query.get("q").filter(|q| !q.trim().is_empty()) {
            Some(q) => answer(schema.search(&ctx, q), beautiful),
            None => error_response(&GatewayError::bad_request("the query string needs q (?q=…)")),
        },
        (Method::GET, ["describe"]) => match req.query.get("entities").filter(|q| !q.trim().is_empty()) {
            Some(names) => {
                let names: Vec<String> = names
                    .split(',')
                    .map(|p| p.trim().to_owned())
                    .filter(|p| !p.is_empty())
                    .collect();
                answer(schema.describe(&ctx, &names), beautiful)
            }
            None => error_response(&GatewayError::bad_request(
                "the query string needs entities (?entities=…)",
            )),
        },
        (Method::GET, ["enums"]) => answer(schema.enums(&ctx), beautiful),
        (Method::GET, ["enums", name]) => answer(schema.enum_(&ctx, name), beautiful),
        (Method::GET, ["mappings"]) => answer(schema.mappings(&ctx), beautiful),
        (Method::GET, ["mappings", name]) => answer(schema.mapping(&ctx, name), beautiful),
        (Method::GET, ["mappings", mapping, entity]) => answer(schema.entity_mapping(&ctx, mapping, entity), beautiful),
        (Method::GET, ["stages"]) => answer(schema.stages(&ctx), beautiful),
        (Method::GET, ["stages", name]) => answer(schema.stage(&ctx, name), beautiful),
        (Method::GET, ["views"]) => answer(schema.views(&ctx), beautiful),
        (method, ["stages", stage, "backups", rest @ ..]) => {
            stage_backups(t, req, schema, &ctx, &method, stage, rest).await
        }
        (Method::GET, ["stages", stage, "exists"]) => answer(schema.stage_exists(&ctx, stage), beautiful),
        (Method::GET, ["stages", stage, "export"]) => answer(schema.stage_export(&ctx, stage).await, beautiful),
        (Method::POST, ["stages", stage, "import"]) => {
            let b = match body() {
                Ok(b) => b,
                Err(e) => return error_response(&e),
            };
            answer(
                schema.stage_import(&ctx, stage, &b).await.map(|()| Value::Null),
                beautiful,
            )
        }
        _ => {
            let _ = (get, post);
            json_response(
                404,
                &json!({ "error": "NotFoundError", "message": format!("{} {} is not a route of this gateway; the schemas are at {}/schemas", req.method, req.path, t.config.base_path) }),
                false,
            )
        }
    }
}

/// The body of a request on the backups (it may have none), with its source or stage and the id of the route
fn backup_params(req: &Req, of: (&str, &str), more: &[(&str, &str)]) -> GatewayResult<Value> {
    let mut params = if req.body.is_empty() { json!({}) } else { req.json()? };
    let Some(map) = params.as_object_mut() else {
        return Err(GatewayError::bad_request("the body is an object"));
    };
    map.insert(of.0.to_owned(), Value::from(of.1));
    for (key, value) in more {
        map.insert((*key).to_owned(), Value::from(*value));
    }
    Ok(params)
}

/// What starts something answers 202, with how it goes
async fn backup_answer(
    req: &Req,
    schema: &Arc<ServedSchema>,
    ctx: &Ctx,
    operation: &str,
    params: GatewayResult<Value>,
) -> Response {
    let result = match params {
        Ok(params) => schema.backup(ctx, operation, &params).await,
        Err(error) => Err(error),
    };
    backup_response(req, operation, result)
}

fn backup_response(req: &Req, operation: &str, result: GatewayResult<Value>) -> Response {
    match result {
        Ok(status) if matches!(operation, "start" | "resume" | "restore") => {
            json_response(202, &status, req.beautiful())
        }
        other => answer(other, req.beautiful()),
    }
}

/// `/sources/{source}/backups`: list, start; `/{id}`: how it goes, delete, stop, resume, cancel, restore
async fn backups(
    t: &HttpTransport,
    req: &Req,
    schema: &Arc<ServedSchema>,
    ctx: &Ctx,
    method: &Method,
    source: &str,
    rest: &[&str],
) -> Response {
    let (operation, more) = match (method, rest) {
        (&Method::GET, []) => ("list", vec![]),
        (&Method::POST, []) => ("start", vec![]),
        (&Method::GET, [id]) => ("get", vec![("id", *id), ("kind", "backup")]),
        (&Method::DELETE, [id]) => ("delete", vec![("id", *id)]),
        (&Method::POST, [id, action @ ("stop" | "resume" | "cancel" | "restore")]) => {
            (*action, vec![("id", *id), ("kind", "backup")])
        }
        _ => return not_a_route(t, req),
    };
    backup_answer(
        req,
        schema,
        ctx,
        operation,
        backup_params(req, ("source", source), &more),
    )
    .await
}

/// `/stages/{stage}/backups`: list, start; `/{id}`: how it goes, delete, stop, resume, cancel. All its sources at once
async fn stage_backups(
    t: &HttpTransport,
    req: &Req,
    schema: &Arc<ServedSchema>,
    ctx: &Ctx,
    method: &Method,
    stage: &str,
    rest: &[&str],
) -> Response {
    let (operation, more) = match (method, rest) {
        (&Method::GET, []) => ("list", vec![]),
        (&Method::POST, []) => ("start", vec![]),
        (&Method::GET, [id]) => ("get", vec![("id", *id)]),
        (&Method::DELETE, [id]) => ("delete", vec![("id", *id)]),
        (&Method::POST, [id, action @ ("stop" | "resume" | "cancel")]) => (*action, vec![("id", *id)]),
        _ => return not_a_route(t, req),
    };
    let result = match backup_params(req, ("stage", stage), &more) {
        Ok(params) => schema.stage_backup(ctx, operation, &params).await,
        Err(error) => Err(error),
    };
    backup_response(req, operation, result)
}

/// `/sources/{source}/restores/{id}`: how the restore of a backup in this source goes; `/cancel`
async fn restores(
    t: &HttpTransport,
    req: &Req,
    schema: &Arc<ServedSchema>,
    ctx: &Ctx,
    method: &Method,
    source: &str,
    rest: &[&str],
) -> Response {
    let (operation, id) = match (method, rest) {
        (&Method::GET, [id]) => ("get", *id),
        (&Method::POST, [id, "cancel"]) => ("cancel", *id),
        _ => return not_a_route(t, req),
    };
    let more = [("id", id), ("kind", "restore")];
    backup_answer(
        req,
        schema,
        ctx,
        operation,
        backup_params(req, ("source", source), &more),
    )
    .await
}

/// How something goes, as NDJSON: an event a line
fn events_response(events: tokio::sync::mpsc::Receiver<Value>) -> Response {
    let lines = futures::stream::unfold(events, |mut events| async move {
        let event = events.recv().await?;
        Some((
            Ok::<_, std::io::Error>(axum::body::Bytes::from(format!("{event}\n"))),
            events,
        ))
    });
    ndjson_response(Body::from_stream(lines))
}

fn ndjson_response(body: Body) -> Response {
    let mut response = Response::new(body);
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/x-ndjson; charset=utf-8"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// A read in streaming as NDJSON: a row a line, then {"@end":{"rows":n}}; an error before the first batch is the usual
/// answer, after it the last line ({"@error": …})
async fn ndjson(
    stream: GatewayResult<tokio::sync::mpsc::Receiver<GatewayResult<crate::application::operations::Batch>>>,
) -> Response {
    let mut receiver = match stream {
        Ok(receiver) => receiver,
        Err(error) => return error_response(&error),
    };
    let first = match receiver.recv().await {
        Some(Ok(batch)) => Some(batch),
        Some(Err(error)) => return error_response(&error),
        None => None,
    };
    let stream = futures::stream::unfold(
        (receiver, first, 0usize, false),
        move |(mut receiver, pending, total, done)| async move {
            if done {
                return None;
            }
            let batch = match pending {
                Some(batch) => Some(Ok(batch)),
                None => receiver.recv().await,
            };
            match batch {
                Some(Ok(batch)) => Some((
                    Ok::<_, std::io::Error>(axum::body::Bytes::from(batch.lines)),
                    (receiver, None, total + batch.rows, false),
                )),
                Some(Err(error)) => {
                    let mut body = error.body();
                    body["status"] = Value::from(error.status);
                    let line = format!("{}\n", json!({ "@error": body }));
                    Some((Ok(axum::body::Bytes::from(line)), (receiver, None, total, true)))
                }
                None => {
                    let line = format!("{{\"@end\":{{\"rows\":{total}}}}}\n");
                    Some((Ok(axum::body::Bytes::from(line)), (receiver, None, total, true)))
                }
            }
        },
    );
    ndjson_response(Body::from_stream(stream))
}

/// {basePath}/sessions of management: the login with the credential, and with a session its own, its logout, the list
/// and the revocations
async fn sessions(t: &Arc<HttpTransport>, req: &Req, rest: &str) -> Response {
    let g = &t.gateway;
    let service = g.sessions.as_ref().expect("the sessions of management");
    let segments: Vec<String> = rest
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .map(percent_decode)
        .collect();
    let seg: Vec<&str> = segments.iter().map(String::as_str).collect();
    if req.method == Method::POST && seg.is_empty() {
        // the login: the credential as every transport takes it, never in the body
        let authenticator = g.authenticator(None, &t.config);
        let principal = match authenticator.authenticate(&req.headers).await {
            Ok(p) => p,
            Err(refusal) => {
                let name = if refusal.status == 401 {
                    "UnauthorizedError"
                } else {
                    "UnavailableError"
                };
                return json_response(
                    refusal.status,
                    &json!({ "error": name, "message": refusal.message }),
                    false,
                );
            }
        };
        let body = req.json().unwrap_or_default();
        let mut client = serde_json::Map::new();
        if let Some(raw) = body.get("client").and_then(Value::as_object) {
            for key in ["app", "version", "kind"] {
                if let Some(v) = raw
                    .get(key)
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                {
                    client.insert(key.into(), Value::from(v.chars().take(100).collect::<String>()));
                }
            }
        }
        if let Some(agent) = req.header("user-agent") {
            client.insert(
                "userAgent".into(),
                Value::from(agent.chars().take(300).collect::<String>()),
            );
        }
        let client = (!client.is_empty()).then_some(Value::Object(client));
        let (session, token) = match service.login(&principal, client, req.ip()).await {
            Ok(created) => created,
            Err(error) => return error_response(&error),
        };
        crate::infrastructure::log::info(&format!(
            "management: \"{}\" logged in (session {}{})",
            principal.name,
            session.id,
            req.ip().map(|ip| format!(", {ip}")).unwrap_or_default()
        ));
        return json_response(
            201,
            &json!({
                "id": session.id, "token": token, "credential": session.credential,
                "permissions": principal.permissions, "createdAt": crate::application::schemas::iso_of_ms(session.created_at),
                "idleTimeoutMs": service.idle_timeout_ms(), "expiresAt": crate::application::schemas::iso_of_ms(session.expires_at)
            }),
            false,
        );
    }
    let auth = match service
        .authenticate(
            req.header(SESSION_HEADER).map(str::trim),
            req.ip().as_deref(),
            &g.catalog,
        )
        .await
    {
        Ok(auth) => auth,
        Err(error) => return error_response(&error),
    };
    let result: GatewayResult<(u16, Value)> = match (req.method.clone(), seg.as_slice()) {
        (Method::GET, ["current"]) => Ok((200, service.current(&auth).await)),
        (Method::POST, ["current", "renew"]) => {
            // the new credential as the login takes it (a JWT refreshed at the identity provider)
            match g.authenticator(None, &t.config).authenticate(&req.headers).await {
                Ok(principal) => service.renew(&auth, &principal).await.map(|v| (200, v)),
                Err(refusal) => Err(GatewayError::new(
                    refusal.status,
                    if refusal.status == 401 {
                        "UnauthorizedError"
                    } else {
                        "UnavailableError"
                    },
                    refusal.message,
                )),
            }
        }
        (Method::PUT, ["current", "schemas", schema]) => {
            let schema = if *schema == "~" { "" } else { schema };
            let roles: Vec<String> = match g.directory.find(schema) {
                Some(s) => {
                    let views = s.orm().map(|o| o.state().get_schema_view_roles()).unwrap_or_default();
                    g.catalog
                        .grants_of(&auth.principal, schema, s.settings.view.as_deref(), &views)
                        .into_iter()
                        .map(|grant| grant.view)
                        .collect()
                }
                None => Vec::new(),
            };
            match req.json() {
                Ok(choice) => service
                    .choose(&auth, schema, &choice, &roles)
                    .await
                    .map(|choices| (200, json!({ "choices": choices }))),
                Err(error) => Err(error),
            }
        }
        (Method::DELETE, ["current"]) => service.logout(&auth).await.map(|()| (204, Value::Null)),
        (Method::GET, []) => service
            .list(&auth, req.query.get("all").is_some_and(|a| a == "true"))
            .await
            .map(|list| (200, list)),
        (Method::DELETE, []) => match req.query.get("credential").filter(|c| !c.is_empty()) {
            Some(credential) => service
                .revoke_credential(
                    &auth,
                    credential,
                    req.query.get("except").is_some_and(|e| e == "current"),
                )
                .await
                .map(|r| (200, r)),
            None => Err(GatewayError::bad_request(
                "say whose sessions: ?credential=name (&except=current)",
            )),
        },
        (Method::DELETE, [id]) => service.revoke(&auth, id).await.map(|()| (204, Value::Null)),
        _ => Err(GatewayError::not_found(format!(
            "{} {} is not a route of this gateway",
            req.method, req.path
        ))),
    };
    match result {
        Ok((204, _)) => empty(204),
        Ok((status, body)) => json_response(status, &body, false),
        Err(error) => error_response(&error),
    }
}

/// A route in a URL path segment: iot%2Fv1, and ~ for the schema at the root
fn schema_param(raw: &str) -> String {
    if raw == "~" { String::new() } else { raw.to_owned() }
}

/// {basePath}/admin of management
/// build.zip: the files of the code, by their path in the workspace
fn zip_response(path: &str, built: &crate::application::admin::Built) -> Response {
    let files: Vec<(String, Vec<u8>)> = built
        .files
        .iter()
        .map(|f| (f.path.clone(), f.content.clone()))
        .collect();
    match super::zip::zip_of(&files) {
        Ok(bytes) => {
            let name = if path.is_empty() {
                "root".to_owned()
            } else {
                path.replace('/', "_")
            };
            let mut response = Response::new(Body::from(bytes));
            let headers = response.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/zip"));
            if let Ok(value) = HeaderValue::from_str(&format!("attachment; filename=\"{name}-{}.zip\"", built.language))
            {
                headers.insert(header::CONTENT_DISPOSITION, value);
            }
            response
        }
        Err(e) => error_response(&GatewayError::internal(format!("the .zip could not be made: {e}"))),
    }
}

/// A call to the administration of the users and the roles: its body (`config` or the body itself) and its reason
/// (`reason` of the body or of the query)
async fn access_call<'a, F, Fut>(
    admin: &'a crate::application::admin::AdminService,
    req: &'a Req,
    call: F,
) -> GatewayResult<Value>
where
    F: FnOnce(&'a crate::application::access::AccessAdmin, Value, Option<String>) -> Fut,
    Fut: std::future::Future<Output = GatewayResult<Value>>,
{
    let access = admin.access()?;
    let body = if req.body.is_empty() { json!({}) } else { req.json()? };
    let reason = body
        .get("reason")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| req.query.get("reason").cloned());
    let config = body.get("config").cloned().unwrap_or(body);
    call(access, config, reason).await
}

/// `/admin/storages`: the storages of the gateway; `/{name}`: set, removed; `/test`: whether one answers
async fn storages(admin: &AdminService, req: &Req, who: &Principal, method: &Method, rest: &[&str]) -> Response {
    let result = match (method, rest) {
        (&Method::GET, []) => admin.storages(who),
        (&Method::POST, ["test"]) => match req.json() {
            Ok(body) => admin.test_storage(who, &body).await,
            Err(error) => Err(error),
        },
        (&Method::PUT, [name]) => match req.json() {
            Ok(body) => admin.put_storage(who, name, &body).await,
            Err(error) => Err(error),
        },
        (&Method::DELETE, [name]) => admin.remove_storage(who, name).await,
        _ => Err(GatewayError::not_found("no such route in /admin/storages")),
    };
    answer(result, false)
}

/// The configuration of the gateway, downloaded
fn config_zip(zip: Vec<u8>) -> Response {
    let headers = [
        (header::CONTENT_TYPE, "application/zip"),
        (
            header::CONTENT_DISPOSITION,
            "attachment; filename=\"data-gateway-config.zip\"",
        ),
        (header::CACHE_CONTROL, "no-store"),
    ];
    (headers, zip).into_response()
}

/// `/admin/settings`: its information; `config`, `variables`, `repository`; and `pull`, `push`, `download`, `upload`
async fn settings(admin: &AdminService, req: &Req, who: &Principal, method: &Method, rest: &[&str]) -> Response {
    let body = || req.json();
    let result = match (method, rest) {
        (&Method::GET, []) => admin.settings_information(who),
        (&Method::GET, ["config"]) => admin
            .settings_config(who)
            .map(|(text, version)| json!({ "text": text, "version": version })),
        (&Method::PUT, ["config"]) => match body() {
            Ok(b) => {
                let version = req.if_match().or_else(|| b["version"].as_str().map(str::to_owned));
                admin
                    .write_settings_config(who, b["text"].as_str(), version.as_deref())
                    .await
            }
            Err(error) => Err(error),
        },
        (&Method::GET, ["variables"]) => admin.settings_variables(who),
        (&Method::GET, ["repository"]) => admin.settings_repository(who),
        (&Method::PUT, ["repository"]) => match body() {
            Ok(b) => admin.put_settings_repository(who, &b).await,
            Err(error) => Err(error),
        },
        (&Method::DELETE, ["repository"]) => admin.put_settings_repository(who, &Value::Null).await,
        (&Method::POST, ["repository", "key"]) => admin.new_repository_key(who),
        (&Method::POST, ["repository", "test"]) => match body() {
            Ok(b) => admin.test_settings_repository(who, &b).await,
            Err(error) => Err(error),
        },
        (&Method::GET, ["vault"]) => admin.settings_vault(who),
        (&Method::PUT, ["vault"]) => match body() {
            Ok(b) => admin.put_settings_vault(who, &b).await,
            Err(error) => Err(error),
        },
        (&Method::DELETE, ["vault"]) => admin.put_settings_vault(who, &Value::Null).await,
        (&Method::POST, ["vault", "test"]) => match body() {
            Ok(b) => admin.test_settings_vault(who, &b).await,
            Err(error) => Err(error),
        },
        (&Method::GET, ["download"]) => match admin.download_config(who) {
            Ok(zip) => return config_zip(zip),
            Err(error) => Err(error),
        },
        (&Method::POST, ["upload"]) => admin.preview_upload(who, &req.body).await,
        (&Method::POST, ["pull"]) => admin.preview_pull(who).await,
        (&Method::POST, ["apply", id]) => admin.apply_config(who, id).await,
        (&Method::POST, ["push", "preview"]) => admin.preview_push(who).await,
        (&Method::POST, ["push"]) => match body() {
            Ok(b) => admin.push_config(who, &b).await,
            Err(error) => Err(error),
        },
        _ => Err(GatewayError::not_found("no such route in /admin/settings")),
    };
    answer(result, false)
}

async fn admin(t: &Arc<HttpTransport>, req: &Req, who: &Principal, rest: &str) -> Response {
    let admin = &t.gateway.admin;
    let segments: Vec<String> = rest
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .map(percent_decode)
        .collect();
    let seg: Vec<&str> = segments.iter().map(String::as_str).collect();
    let body = || req.json();
    // an answer with its version as its ETag (to write it back with If-Match)
    let versioned = |result: GatewayResult<Value>| match result {
        Ok(value) => {
            let mut response = json_response(200, &value, false);
            if let Some(v) = value["version"]
                .as_str()
                .and_then(|v| HeaderValue::from_str(&format!("\"{v}\"")).ok())
            {
                response.headers_mut().insert(header::ETAG, v);
            }
            response
        }
        Err(error) => error_response(&error),
    };
    let with_etag = |result: GatewayResult<(String, String)>| match result {
        Ok((text, version)) => {
            let mut response = json_response(200, &json!({ "text": text, "version": version }), false);
            if let Ok(v) = HeaderValue::from_str(&format!("\"{version}\"")) {
                response.headers_mut().insert(header::ETAG, v);
            }
            response
        }
        Err(error) => error_response(&error),
    };
    match (req.method.clone(), seg.as_slice()) {
        // the MCP of management: each endpoint of /admin a tool (stateless Streamable HTTP, as the MCP of a schema)
        (Method::POST, ["mcp"]) => {
            let message: Value = match serde_json::from_slice(&req.body) {
                Ok(m) => m,
                Err(e) => {
                    return json_response(
                        400,
                        &crate::application::mcp::rpc_failure(&Value::Null, -32700, &format!("Parse error: {e}")),
                        false,
                    );
                }
            };
            let server = crate::application::admin_mcp::AdminMcpServer {
                admin,
                commands: &t.gateway.commands,
                writes: t.gateway.config.mcp.admin_writes,
            };
            let messages = match message {
                Value::Array(list) => list,
                one => vec![one],
            };
            let mut answers = Vec::new();
            for message in &messages {
                if let Some(answer) = server.handle(who, message).await {
                    answers.push(answer);
                }
            }
            match answers.len() {
                0 => empty(202),
                1 if messages.len() == 1 => json_response(200, &answers.remove(0), false),
                _ => json_response(200, &Value::Array(answers), false),
            }
        }
        (Method::GET, []) => json_response(
            200,
            &json!({ "enabled": true, "can": admin.can(who, None), "mcp": ["http", "sse", "webSocket"] }),
            false,
        ),
        (Method::GET, ["me"]) => json_response(200, &admin.me(who), false),
        // the users, the roles and the permissions (docs/DATA_GATEWAY_AUTHORIZATION.md §8): those of the YAML and of
        // the state
        (Method::GET, ["state"]) => answer(admin.access().and_then(|a| a.state(who)), false),
        (Method::GET, ["access"]) => answer(
            admin
                .access()
                .and_then(|a| a.require(who))
                .map(|()| crate::application::access::describe_access(&t.gateway.config)),
            false,
        ),
        (Method::GET, ["scopes"]) => answer(admin.scopes(who).map(|s| json!(s)), false),
        (Method::GET, ["changes"]) => {
            let limit = req.query.get("limit").and_then(|l| l.parse().ok()).unwrap_or(100);
            answer(
                match admin.access() {
                    Ok(a) => a.changes(who, limit).await.map(|c| json!(c)),
                    Err(e) => Err(e),
                },
                false,
            )
        }
        (Method::GET, ["users"]) => answer(admin.access().and_then(|a| a.users(who)).map(|u| json!(u)), false),
        (Method::PUT, ["users", name]) => answer(
            access_call(admin, req, |a, b, reason| async move {
                a.put_user(who, name, &b, reason.as_deref()).await
            })
            .await,
            false,
        ),
        (Method::POST, ["users", name, "keys"]) => answer(
            access_call(admin, req, |a, b, reason| async move {
                a.create_key(who, name, b.get("name").and_then(Value::as_str), reason.as_deref())
                    .await
            })
            .await,
            false,
        ),
        (Method::DELETE, ["users", name]) => answer(
            access_call(admin, req, |a, _, reason| async move {
                a.remove(who, "user", name, reason.as_deref())
                    .await
                    .map(|()| json!({ "removed": name }))
            })
            .await,
            false,
        ),
        (Method::POST, ["users", name, "revert"]) => answer(
            access_call(admin, req, |a, _, reason| async move {
                a.revert(who, "user", name, reason.as_deref())
                    .await
                    .map(|()| json!({ "reverted": name }))
            })
            .await,
            false,
        ),
        // the roles of the administration
        (Method::GET, ["roles"]) => answer(admin.access().and_then(|a| a.roles(who, None)).map(|r| json!(r)), false),
        (Method::PUT, ["roles", name]) => answer(
            access_call(admin, req, |a, b, reason| async move {
                a.put_role(who, name, &b, reason.as_deref()).await
            })
            .await,
            false,
        ),
        (Method::DELETE, ["roles", name]) => answer(
            access_call(admin, req, |a, _, reason| async move {
                a.remove(who, "role", name, reason.as_deref())
                    .await
                    .map(|()| json!({ "removed": name }))
            })
            .await,
            false,
        ),
        (Method::POST, ["roles", name, "revert"]) => answer(
            access_call(admin, req, |a, _, reason| async move {
                a.revert(who, "role", name, reason.as_deref())
                    .await
                    .map(|()| json!({ "reverted": name }))
            })
            .await,
            false,
        ),
        // what the gateway adds to the roles of λORM of a schema (its route in one segment; the name, view.role)
        (Method::GET, ["schemas", schema, "roles"]) => answer(
            admin
                .access()
                .and_then(|a| a.roles(who, Some(&schema_param(schema))))
                .map(|r| json!(r)),
            false,
        ),
        (Method::PUT, ["schemas", schema, "roles", name]) => {
            let named = qualify(&schema_param(schema), name);
            answer(
                access_call(admin, req, |a, b, reason| async move {
                    a.put_role(who, &named, &b, reason.as_deref()).await
                })
                .await,
                false,
            )
        }
        (Method::DELETE, ["schemas", schema, "roles", name]) => {
            let named = qualify(&schema_param(schema), name);
            answer(
                access_call(admin, req, |a, _, reason| async move {
                    a.remove(who, "role", &named, reason.as_deref())
                        .await
                        .map(|()| json!({ "removed": named }))
                })
                .await,
                false,
            )
        }
        (Method::POST, ["schemas", schema, "roles", name, "revert"]) => {
            let named = qualify(&schema_param(schema), name);
            answer(
                access_call(admin, req, |a, _, reason| async move {
                    a.revert(who, "role", &named, reason.as_deref())
                        .await
                        .map(|()| json!({ "reverted": named }))
                })
                .await,
                false,
            )
        }
        // the settings of the gateway (docs/SETTINGS.md): its configuration, the storages, the repository, the variables
        (method, ["storages", rest @ ..]) => storages(admin, req, who, &method, rest).await,
        (method, ["settings", rest @ ..]) => settings(admin, req, who, &method, rest).await,
        (Method::GET, ["workspaces"]) => answer(admin.workspaces(who), false),
        (Method::POST, ["workspaces"]) => match body() {
            Ok(b) => match admin.create(who, &b).await {
                Ok(result) => json_response(201, &result, false),
                Err(error) => error_response(&error),
            },
            Err(error) => error_response(&error),
        },
        // the schemas of known products, and one of them (docs/LAMBDAORM_SCHEMAS.md)
        (Method::GET, ["known-schemas"]) => answer(Ok(admin.known_schemas()), false),
        (Method::GET, ["known-schemas", name]) => answer(
            admin
                .known_schema(name, req.query.get("version").map(String::as_str))
                .await,
            false,
        ),
        // the wizard: the tables of a connection, and the lambdaORM.yaml with the chosen ones (nothing is written)
        (Method::POST, ["schema-wizard", "structure"]) => match body() {
            Ok(b) => answer(admin.wizard_structure(who, &b).await, false),
            Err(error) => error_response(&error),
        },
        (Method::POST, ["schema-wizard", "preview"]) => match body() {
            Ok(b) => answer(admin.wizard_preview(who, &b).await, false),
            Err(error) => error_response(&error),
        },
        // the sample data of a known schema, in a SQLite of the workspace
        (Method::POST, ["workspaces", schema, "known-mock"]) => match body() {
            Ok(b) => answer(admin.known_mock(who, &schema_param(schema), &b).await, false),
            Err(error) => error_response(&error),
        },
        // the project of a known schema: each query planned on what was chosen
        (Method::POST, ["schema-wizard", "project"]) => match body() {
            Ok(b) => answer(admin.known_project(who, &b).await, false),
            Err(error) => error_response(&error),
        },
        (Method::DELETE, ["workspaces", schema]) => answer(
            admin
                .remove(who, &schema_param(schema), req.query.get("confirm").map(String::as_str))
                .await,
            false,
        ),
        (Method::POST, ["workspaces", schema, "agents-view"]) => {
            answer(admin.add_agents_view(who, &schema_param(schema)).await, false)
        }
        (Method::PATCH, ["workspaces", schema, "schema"]) => match body() {
            Ok(b) => match admin.patch_schema(who, &schema_param(schema), &b).await {
                Ok(result) => {
                    let mut response = json_response(200, &result, false);
                    if let Some(v) = result["version"]
                        .as_str()
                        .and_then(|v| HeaderValue::from_str(&format!("\"{v}\"")).ok())
                    {
                        response.headers_mut().insert(header::ETAG, v);
                    }
                    response
                }
                Err(error) => error_response(&error),
            },
            Err(error) => error_response(&error),
        },
        (Method::POST, ["workspaces", schema, "references"]) => answer(
            body().and_then(|b| admin.references(who, &schema_param(schema), b.get("at"))),
            false,
        ),
        (Method::PUT, ["workspaces", schema, "variables"]) => match body() {
            Ok(b) => answer(admin.set_variables(who, &schema_param(schema), &b).await, false),
            Err(error) => error_response(&error),
        },
        (Method::GET, ["workspaces", schema, "schema"]) => {
            // ?complete=true: with the views as they are in their files
            let complete = req.query.get("complete").is_some_and(|v| v == "true");
            with_etag(admin.read_schema(who, &schema_param(schema), complete))
        }
        (Method::PUT, ["workspaces", schema, "schema"]) => {
            let b = body().unwrap_or_default();
            let if_match = req
                .if_match()
                .or_else(|| b.get("version").and_then(Value::as_str).map(str::to_owned));
            match admin
                .write_schema(
                    who,
                    &schema_param(schema),
                    b.get("text").and_then(Value::as_str),
                    if_match.as_deref(),
                )
                .await
            {
                Ok(result) => {
                    let mut response = json_response(200, &result, false);
                    if let Some(v) = result["version"]
                        .as_str()
                        .and_then(|v| HeaderValue::from_str(&format!("\"{v}\"")).ok())
                    {
                        response.headers_mut().insert(header::ETAG, v);
                    }
                    response
                }
                Err(error) => error_response(&error),
            }
        }
        (Method::GET, ["workspaces", schema, "files"]) => answer(
            admin.files(who, &schema_param(schema), req.query.get("dir").map(String::as_str)),
            false,
        ),
        (Method::GET, ["workspaces", schema, "files", "content"]) => answer(
            admin.file_content(who, &schema_param(schema), req.query.get("path").map(String::as_str)),
            false,
        ),
        (Method::GET, ["workspaces", schema, "variables"]) => {
            answer(admin.variables(who, &schema_param(schema)), false)
        }
        (Method::GET, ["workspaces", schema, "commands"]) => {
            answer(t.gateway.commands.summary(who, &schema_param(schema)), false)
        }
        (Method::POST, ["workspaces", schema, "commands", command, "preview"]) => match body() {
            Ok(b) => answer(
                t.gateway
                    .commands
                    .preview(who, &schema_param(schema), command, &b)
                    .await,
                false,
            ),
            Err(error) => error_response(&error),
        },
        (Method::POST, ["workspaces", schema, "commands", command]) => {
            let b = body().unwrap_or_else(|_| json!({}));
            match t.gateway.commands.run(who, &schema_param(schema), command, &b).await {
                Ok((status, result)) => json_response(status, &result, false),
                Err(error) => error_response(&error),
            }
        }
        (Method::GET, ["workspaces", schema, "jobs"]) => {
            answer(t.gateway.commands.jobs(who, &schema_param(schema)), false)
        }
        (Method::GET, ["workspaces", schema, "jobs", id]) => {
            answer(t.gateway.commands.job(who, &schema_param(schema), id), false)
        }
        (Method::POST, ["workspaces", schema, "build"]) => {
            let b = body().unwrap_or_else(|_| json!({}));
            let content = b.get("content").and_then(Value::as_bool) == Some(true);
            answer(
                admin
                    .build(who, &schema_param(schema), &b)
                    .await
                    .map(|built| built.to_json(content)),
                false,
            )
        }
        (Method::GET, ["workspaces", schema, "build.zip"]) => {
            // model=false, repositories=false: only the other (as -m and -r of lambdaorm build)
            let asked = |key: &str| Value::Bool(req.query.get(key).is_none_or(|v| v != "false"));
            let b = json!({
                "language": req.query.get("language").map_or("node", String::as_str),
                "model": asked("model"),
                "repositories": asked("repositories"),
                "view": req.query.get("view"),
                "namespace": req.query.get("namespace"),
                "jpa": req.query.get("jpa").is_some_and(|v| v == "true"),
            });
            let path = schema_param(schema);
            match admin.build(who, &path, &b).await {
                Ok(built) => zip_response(&path, &built),
                Err(error) => error_response(&error),
            }
        }
        // the Test of the connections: those of the sources of the schema, and one that is not saved yet
        (Method::POST, ["workspaces", schema, "sources", "check"]) => {
            let b = body().unwrap_or_else(|_| json!({}));
            answer(admin.check_sources(who, &schema_param(schema), &b).await, false)
        }
        (Method::POST, ["workspaces", schema, "sources", "test"]) => match body() {
            Ok(b) => answer(admin.test_connection(who, &schema_param(schema), &b).await, false),
            Err(error) => error_response(&error),
        },
        // a source removed: what is only its own, and then what was chosen of it
        (Method::GET, ["workspaces", schema, "sources", source, "related"]) => {
            answer(admin.source_related(who, &schema_param(schema), source), false)
        }
        (Method::POST, ["workspaces", schema, "sources", source, "remove"]) => {
            let b = body().unwrap_or_default();
            answer(admin.remove_source(who, &schema_param(schema), source, &b).await, false)
        }
        (Method::GET, ["workspaces", schema, "sources", source, "structure"]) => answer(
            admin
                .structure(
                    who,
                    &schema_param(schema),
                    Some(source),
                    req.query.get("stage").map(String::as_str),
                )
                .await,
            false,
        ),
        // where the entities of a stage go: the view of a source, the diagram of a stage
        (Method::GET, ["workspaces", schema, "stages", stage, "routing"]) => {
            answer(admin.stage_routing(who, &schema_param(schema), stage), false)
        }
        (Method::GET, ["workspaces", schema, "structure"]) => answer(
            admin
                .structure(
                    who,
                    &schema_param(schema),
                    None,
                    req.query.get("stage").map(String::as_str),
                )
                .await,
            false,
        ),
        (Method::POST, ["validate"]) => answer(
            body().and_then(|b| admin.validate(who, b.get("text").and_then(Value::as_str))),
            false,
        ),
        (Method::GET, ["expressions"]) => answer(admin.expression_language(who), false),
        (Method::POST, ["expressions", "check"]) => answer(body().and_then(|b| admin.check_expression(who, &b)), false),
        (Method::GET, ["session"]) => answer(admin.session(who).await, false),
        (Method::PUT, ["session"]) => answer(
            match body() {
                Ok(b) => admin.save_session(who, &b).await,
                Err(e) => Err(e),
            },
            false,
        ),
        (Method::GET, ["workbench"]) => {
            let schema = req.query.get("schema").map(|s| schema_param(s));
            match admin.workbench(who, schema.as_deref()) {
                Ok(result) => {
                    let etag = format!("\"{}\"", result["version"].as_str().unwrap_or_default());
                    if req.header("if-none-match") == Some(etag.as_str()) {
                        return empty(304);
                    }
                    let mut response = json_response(200, &result, false);
                    if let Ok(v) = HeaderValue::from_str(&etag) {
                        response.headers_mut().insert(header::ETAG, v);
                    }
                    response
                }
                Err(error) => error_response(&error),
            }
        }
        // the projects of the application, each in its file next to the lambdaORM.yaml
        // the history of the schema: ?since=&target=&kind=&limit=&cursor=, the newest first
        (Method::GET, ["workspaces", schema, "history"]) => {
            answer(admin.history(who, &schema_param(schema), &req.query), false)
        }
        (Method::GET, ["workspaces", schema, "projects"]) => answer(admin.projects(who, &schema_param(schema)), false),
        (Method::POST, ["workspaces", schema, "projects"]) => match body() {
            Ok(b) => match admin.create_project(who, &schema_param(schema), &b).await {
                Ok(result) => json_response(201, &result, false),
                Err(error) => error_response(&error),
            },
            Err(error) => error_response(&error),
        },
        (Method::GET, ["workspaces", schema, "projects", name]) => {
            versioned(admin.project_content(who, &schema_param(schema), name))
        }
        (Method::PUT, ["workspaces", schema, "projects", name]) => {
            let b = body().unwrap_or_default();
            let if_match = req
                .if_match()
                .or_else(|| b.get("version").and_then(Value::as_str).map(str::to_owned));
            versioned(
                admin
                    .write_project(
                        who,
                        &schema_param(schema),
                        name,
                        b.get("text").and_then(Value::as_str),
                        if_match.as_deref(),
                    )
                    .await,
            )
        }
        // an element of a project: a function or a script saved only if its tests pass
        (Method::POST, ["workspaces", schema, "project-elements"]) => answer(
            match body() {
                Ok(b) => admin.save_project_element(who, &schema_param(schema), &b, "add").await,
                Err(e) => Err(e),
            },
            false,
        ),
        (Method::PUT, ["workspaces", schema, "project-elements"]) => answer(
            match body() {
                Ok(b) => admin.save_project_element(who, &schema_param(schema), &b, "set").await,
                Err(e) => Err(e),
            },
            false,
        ),
        (Method::POST, ["workspaces", schema, "project-elements", "rename"]) => answer(
            match body() {
                Ok(b) => {
                    admin
                        .change_project_element(who, &schema_param(schema), &b, "rename")
                        .await
                }
                Err(e) => Err(e),
            },
            false,
        ),
        (Method::DELETE, ["workspaces", schema, "project-elements"]) => answer(
            match body() {
                Ok(b) => {
                    admin
                        .change_project_element(who, &schema_param(schema), &b, "remove")
                        .await
                }
                Err(e) => Err(e),
            },
            false,
        ),
        (Method::POST, ["workspaces", schema, "function-tests"]) => answer(
            match body() {
                Ok(b) => admin.function_tests(who, &schema_param(schema), &b).await,
                Err(e) => Err(e),
            },
            false,
        ),
        (Method::GET, ["workspaces", schema, "project-file"]) => {
            versioned(admin.read_project_file(who, &schema_param(schema), req.query.get("file").map(String::as_str)))
        }
        (Method::PUT, ["workspaces", schema, "project-file"]) => {
            let b = body().unwrap_or_default();
            let if_match = req
                .if_match()
                .or_else(|| b.get("version").and_then(Value::as_str).map(str::to_owned));
            let file = req
                .query
                .get("file")
                .cloned()
                .or_else(|| b.get("file").and_then(Value::as_str).map(str::to_owned));
            versioned(
                admin
                    .write_project_file(
                        who,
                        &schema_param(schema),
                        file.as_deref(),
                        b.get("text").and_then(Value::as_str),
                        if_match.as_deref(),
                    )
                    .await,
            )
        }
        // the file of a view, with its roles (infrastructure.views[].file)
        (Method::GET, ["workspaces", schema, "view-file"]) => {
            versioned(admin.read_view_file(who, &schema_param(schema), req.query.get("file").map(String::as_str)))
        }
        (Method::PUT, ["workspaces", schema, "view-file"]) => {
            let b = body().unwrap_or_default();
            let if_match = req
                .if_match()
                .or_else(|| b.get("version").and_then(Value::as_str).map(str::to_owned));
            versioned(
                admin
                    .write_view_file(
                        who,
                        &schema_param(schema),
                        req.query.get("file").map(String::as_str),
                        b.get("text").and_then(Value::as_str),
                        if_match.as_deref(),
                    )
                    .await,
            )
        }
        (Method::PUT, ["workbench"]) => answer(body().and_then(|b| admin.put_items(who, &b)), false),
        // the reports of the performance tests: ?schema= and, to read them, &test=
        (Method::GET, ["workbench", "reports"]) => answer(
            admin.reports(
                who,
                &schema_param(req.query.get("schema").map_or("", String::as_str)),
                req.query.get("test").map_or("", String::as_str),
            ),
            false,
        ),
        (Method::PUT, ["workbench", "reports"]) => {
            let schema = schema_param(req.query.get("schema").map_or("", String::as_str));
            answer(body().and_then(|b| admin.put_report(who, &schema, &b)), false)
        }
        (Method::POST, ["workbench", "reports", "remove"]) => {
            let schema = schema_param(req.query.get("schema").map_or("", String::as_str));
            answer(body().and_then(|b| admin.remove_reports(who, &schema, &b)), false)
        }
        (Method::POST, ["workbench", "remove"]) => answer(body().and_then(|b| admin.remove_items(who, &b)), false),
        (method, path) => error_response(&GatewayError::not_implemented(&format!(
            "{method} /admin/{}",
            path.join("/")
        ))),
    }
}

/// GET /subscribe?entity=… | ?query=…&data=… | ?name=…&data=…: one subscription as Server-Sent Events
/// (docs/SUBSCRIPTIONS.md §3), with the identity of who asks: `subscribed` first, then what it tells; a comment every
/// 25 s keeps it open. It ends when the client closes it.
async fn subscribe(
    schema: &Arc<crate::application::schemas::ServedSchema>,
    ctx: &crate::application::operations::Ctx,
    req: &Req,
) -> Response {
    use futures::StreamExt;
    let (emit, told) = tokio::sync::mpsc::channel::<(&'static str, Value)>(64);
    let subscriptions = crate::application::subscriptions::Subscriptions::new(
        Arc::clone(schema),
        ctx.clone(),
        emit,
        1,
        std::time::Duration::from_millis(200),
    );
    let started = match req.query.get("entity") {
        Some(entity) => subscriptions.entity(Some(&Value::from(entity.as_str()))),
        None => {
            let data = match req.query.get("data") {
                None => Ok(json!({})),
                Some(text) => serde_json::from_str::<Value>(text)
                    .map_err(|_| GatewayError::new(400, "ValidationError", "data must be JSON")),
            };
            match data {
                Ok(data) => {
                    let mut params = json!({ "data": data });
                    for key in ["query", "name"] {
                        if let Some(value) = req.query.get(key) {
                            params[key] = Value::from(value.as_str());
                        }
                    }
                    subscriptions.query(&params).await
                }
                Err(error) => Err(error),
            }
        }
    };
    let started = match started {
        Ok(started) => started,
        Err(error) => return error_response(&error),
    };
    let event = |name: &str, data: &Value| axum::body::Bytes::from(format!("event: {name}\ndata: {data}\n\n"));
    let first = futures::stream::once(std::future::ready(Ok::<_, std::convert::Infallible>(event(
        "subscribed",
        &started,
    ))));
    // the subscriptions live as long as the stream: dropped with it when the client closes
    let rest = futures::stream::unfold((told, subscriptions), move |(mut told, subscriptions)| async move {
        let text = tokio::select! {
            item = told.recv() => item.map(|(name, data)| event(name, &data)),
            () = tokio::time::sleep(std::time::Duration::from_secs(25)) => Some(axum::body::Bytes::from(": keep-alive\n\n")),
        };
        text.map(|bytes| (Ok(bytes), (told, subscriptions)))
    });
    let mut response = Response::new(axum::body::Body::from_stream(first.chain(rest)));
    let headers = response.headers_mut();
    headers.insert(
        axum::http::header::CONTENT_TYPE,
        axum::http::HeaderValue::from_static("text/event-stream"),
    );
    headers.insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-cache"),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    fn security_of(authentications: Value) -> Value {
        let configs: Vec<AuthenticationConfig> = serde_json::from_value(authentications).unwrap();
        let mut document = json!({ "components": { "securitySchemes": { "old": {} }, "schemas": {} } });
        with_security(&mut document, &configs);
        document
    }

    #[test]
    fn openapi_offers_the_credentials_of_the_configuration() {
        let document = security_of(json!([{ "adapter": "local", "type": "apikey", "header": "X-Api-Key" }]));
        assert_eq!(
            document["components"]["securitySchemes"],
            json!({ "apiKeyAuth": { "type": "apiKey", "in": "header", "name": "X-Api-Key", "description": "The API key, in the X-Api-Key header" } })
        );
        assert_eq!(document["security"], json!([{ "apiKeyAuth": [] }]));
        assert_eq!(document["components"]["schemas"], json!({}));
    }

    #[test]
    fn openapi_offers_each_method_once_and_none_as_optional() {
        let document = security_of(json!([
            { "methods": [{ "adapter": "jwt", "issuer": "http://idp.test" }, { "adapter": "local", "type": "basic" }, { "adapter": "local" }] },
            { "adapter": "local", "type": "apikey" },
            { "adapter": "local", "type": "apikey", "header": "x-other" },
            { "adapter": "none" }
        ]));
        assert_eq!(
            document["security"],
            json!([{ "bearerAuth": [] }, { "basicAuth": [] }, { "apiKeyAuth": [] }, { "apiKeyAuth_x-other": [] }, {}])
        );
    }
}
