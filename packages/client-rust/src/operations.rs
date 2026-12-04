//! The operations of the common API (`docs/DATA_GATEWAY_CLIENTS_PLAN.md` §3) and how each transport calls them: the
//! route of the REST API, the method of the JSON-RPC API and the tool of the MCP server of the schema.

use serde_json::{json, Map, Value};

pub(crate) type Args = Map<String, Value>;

/// An object of JSON without the values not given (null), as `JSON.stringify` drops undefined
fn obj(pairs: &[(&str, Option<&Value>)]) -> Value {
    let mut out = Map::new();
    for (key, value) in pairs {
        if let Some(value) = value {
            if !value.is_null() {
                out.insert((*key).to_string(), (*value).clone());
            }
        }
    }
    Value::Object(out)
}

/// The data of a query: an empty object when none is given
fn data_of(a: &Args) -> Value {
    match a.get("data") {
        None | Some(Value::Null) => json!({}),
        Some(v) => v.clone(),
    }
}

fn s<'a>(a: &'a Args, key: &str) -> &'a str {
    a.get(key).and_then(Value::as_str).unwrap_or("")
}

fn enc(text: &str) -> String {
    // a segment of a path: everything but the unreserved characters
    let mut out = String::new();
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn query_escape(text: &str) -> String {
    url::form_urlencoded::byte_serialize(text.as_bytes()).collect()
}

pub(crate) struct RestRoute {
    pub method: &'static str,
    pub path: String,
    pub body: Option<Value>,
}

fn get(path: impl Into<String>) -> Option<RestRoute> {
    Some(RestRoute { method: "GET", path: path.into(), body: None })
}

fn post(path: impl Into<String>, body: Value) -> Option<RestRoute> {
    Some(RestRoute { method: "POST", path: path.into(), body: Some(body) })
}

/// The request of the REST API of an operation, or None when it has none
pub(crate) fn rest(operation: &str, a: &Args) -> Option<RestRoute> {
    let data = data_of(a);
    match operation {
        "execute" => post("/execute", obj(&[("query", a.get("query")), ("data", Some(&data)), ("options", a.get("options"))])),
        "executeScript" => post("/script", obj(&[("script", a.get("script")), ("data", Some(&data)), ("options", a.get("options"))])),
        "executeQueued" => post(
            "/execute-queued",
            obj(&[
                ("topic", a.get("topic")),
                ("query", a.get("query")),
                ("data", Some(&data)),
                ("chunk", a.get("chunk")),
                ("options", a.get("options")),
            ]),
        ),
        "plan" => post("/plan", obj(&[("query", a.get("query")), ("options", a.get("options"))])),
        "metadata" | "model" | "parameters" | "constraints" => post(format!("/{operation}"), obj(&[("query", a.get("query"))])),
        "schema" => get("/schema"),
        "schemaVersion" => get("/schema/version"),
        "domain" => get("/domain"),
        "entities" => get("/entities"),
        "entity" => get(format!("/entities/{}", enc(s(a, "entity")))),
        "search" => get(format!("/search?q={}", query_escape(s(a, "text")))),
        "describe" => {
            let names: Vec<String> = a
                .get("entities")
                .and_then(Value::as_array)
                .map(|list| list.iter().filter_map(Value::as_str).map(query_escape).collect())
                .unwrap_or_default();
            get(format!("/describe?entities={}", names.join(",")))
        }
        "enums" => get("/enums"),
        "enum" => get(format!("/enums/{}", enc(s(a, "enum")))),
        "sources" => get("/sources"),
        "source" => get(format!("/sources/{}", enc(s(a, "source")))),
        "mappings" => get("/mappings"),
        "mapping" => get(format!("/mappings/{}", enc(s(a, "mapping")))),
        "entityMapping" => get(format!("/mappings/{}/{}", enc(s(a, "mapping")), enc(s(a, "entity")))),
        "stages" => get("/stages"),
        "stage" => get(format!("/stages/{}", enc(s(a, "stage")))),
        "views" => get("/views"),
        "stageExists" => get(format!("/stages/{}/exists", enc(s(a, "stage")))),
        "stageExport" => get(format!("/stages/{}/export", enc(s(a, "stage")))),
        "stageImport" => post(format!("/stages/{}/import", enc(s(a, "stage"))), a.get("data").cloned().unwrap_or(Value::Null)),
        "version" => get("/version"),
        "health" => get("/health"),
        "whoami" => get("/whoami"),
        "queries" => get("/queries"),
        "query" => post(format!("/queries/{}", enc(s(a, "name"))), obj(&[("data", Some(&data)), ("options", a.get("options"))])),
        "approval" => get(format!("/approvals/{}", enc(s(a, "id")))),
        _ => None,
    }
}

/// A method (or a tool) and its params
pub(crate) struct RpcRoute {
    pub method: String,
    pub params: Value,
}

fn with(method: &str, a: &Args, keys: &[&str]) -> Option<RpcRoute> {
    let pairs: Vec<(&str, Option<&Value>)> = keys.iter().map(|k| (*k, a.get(*k))).collect();
    Some(RpcRoute { method: method.to_string(), params: obj(&pairs) })
}

fn fixed(method: &str) -> Option<RpcRoute> {
    Some(RpcRoute { method: method.to_string(), params: json!({}) })
}

fn route(method: &str, params: Value) -> Option<RpcRoute> {
    Some(RpcRoute { method: method.to_string(), params })
}

/// The method of the JSON-RPC API (WebSocket) of an operation
pub(crate) fn rpc(operation: &str, a: &Args) -> Option<RpcRoute> {
    let data = data_of(a);
    match operation {
        "execute" => route("query.execute", obj(&[("query", a.get("query")), ("data", Some(&data)), ("options", a.get("options"))])),
        "executeScript" => route("query.script", obj(&[("script", a.get("script")), ("data", Some(&data)), ("options", a.get("options"))])),
        "executeQueued" => route(
            "query.executeQueued",
            obj(&[
                ("topic", a.get("topic")),
                ("query", a.get("query")),
                ("data", Some(&data)),
                ("chunk", a.get("chunk")),
                ("options", a.get("options")),
                ("notify", Some(&Value::Bool(true))),
            ]),
        ),
        "plan" => with("query.plan", a, &["query", "options"]),
        "metadata" => with("query.metadata", a, &["query"]),
        "model" => with("query.model", a, &["query"]),
        "parameters" => with("query.parameters", a, &["query"]),
        "constraints" => with("query.constraints", a, &["query"]),
        "schema" => fixed("schema.schema"),
        "schemaVersion" => fixed("schema.version"),
        "domain" => fixed("schema.domain"),
        "entities" => fixed("schema.entities"),
        "entity" => with("schema.entity", a, &["entity"]),
        "search" => with("schema.search", a, &["text"]),
        "describe" => with("schema.describe", a, &["entities"]),
        "enums" => fixed("schema.enums"),
        "enum" => with("schema.enum", a, &["enum"]),
        "sources" => fixed("schema.sources"),
        "source" => with("schema.source", a, &["source"]),
        "mappings" => fixed("schema.mappings"),
        "mapping" => with("schema.mapping", a, &["mapping"]),
        "entityMapping" => with("schema.entityMapping", a, &["mapping", "entity"]),
        "stages" => fixed("schema.stages"),
        "stage" => with("schema.stage", a, &["stage"]),
        "views" => fixed("schema.views"),
        "stageExists" => with("stage.exists", a, &["stage"]),
        "stageExport" => with("stage.export", a, &["stage"]),
        "stageImport" => with("stage.import", a, &["stage", "data"]),
        "version" => fixed("general.version"),
        "health" => fixed("general.health"),
        "queries" => fixed("queries.list"),
        "query" => route("queries.execute", obj(&[("name", a.get("name")), ("data", Some(&data)), ("options", a.get("options"))])),
        "approval" => with("approvals.status", a, &["id"]),
        "subscribeEntity" => with("subscribe.entity", a, &["entity"]),
        "subscribeQuery" => {
            if s(a, "name").is_empty() {
                route("subscribe.query", obj(&[("query", a.get("query")), ("data", Some(&data))]))
            } else {
                route("subscribe.query", obj(&[("name", a.get("name")), ("data", Some(&data))]))
            }
        }
        "unsubscribe" => with("unsubscribe", a, &["subscription"]),
        _ => None,
    }
}

/// The tool of the MCP server of an operation
pub(crate) fn mcp(operation: &str, a: &Args) -> Option<RpcRoute> {
    let data = data_of(a);
    match operation {
        "execute" => route("orm_execute", obj(&[("query", a.get("query")), ("data", Some(&data)), ("options", a.get("options"))])),
        "executeScript" => {
            route("orm_execute_script", obj(&[("script", a.get("script")), ("data", Some(&data)), ("options", a.get("options"))]))
        }
        "executeQueued" => route(
            "orm_execute_queued",
            obj(&[
                ("topic", a.get("topic")),
                ("query", a.get("query")),
                ("data", Some(&data)),
                ("chunk", a.get("chunk")),
                ("options", a.get("options")),
            ]),
        ),
        "plan" => with("orm_plan", a, &["query", "options"]),
        "metadata" => with("orm_metadata", a, &["query"]),
        "model" => with("orm_model", a, &["query"]),
        "parameters" => with("orm_parameters", a, &["query"]),
        "constraints" => with("orm_constraints", a, &["query"]),
        "schema" => fixed("schema_get"),
        "schemaVersion" => fixed("schema_version"),
        "domain" => fixed("schema_domain"),
        "entities" => fixed("schema_entities"),
        "entity" => with("schema_entities", a, &["entity"]),
        "search" => with("schema_search", a, &["text"]),
        "describe" => with("schema_describe", a, &["entities"]),
        "enums" => fixed("schema_enums"),
        "enum" => with("schema_enums", a, &["enum"]),
        "sources" => fixed("schema_sources"),
        "source" => with("schema_sources", a, &["source"]),
        "mappings" => fixed("schema_mappings"),
        "mapping" => with("schema_mappings", a, &["mapping"]),
        "entityMapping" => with("schema_mappings", a, &["mapping", "entity"]),
        "stages" => fixed("schema_stages"),
        "stage" => with("schema_stages", a, &["stage"]),
        "views" => fixed("schema_views"),
        "stageExists" => with("stage_exists", a, &["stage"]),
        "stageExport" => with("stage_export", a, &["stage"]),
        "stageImport" => with("stage_import", a, &["stage", "data"]),
        "version" => fixed("gateway_version"),
        "health" => fixed("gateway_health"),
        // a named query is the tool query_<name>, its parameters as its arguments
        // the tool query_[<namespace>__]<query>: a tool name has no dot
        "query" => route(&format!("query_{}", s(a, "name").replace('.', "__")), if data.is_object() { data } else { json!({}) }),
        "approval" => with("approval_status", a, &["id"]),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(v: Value) -> Args {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn the_routes_of_an_operation() {
        let a = args(json!({ "query": "Orders", "data": null }));
        let r = rest("execute", &a).unwrap();
        assert_eq!((r.method, r.path.as_str()), ("POST", "/execute"));
        assert_eq!(r.body.unwrap(), json!({ "query": "Orders", "data": {} }));
        assert_eq!(rpc("execute", &a).unwrap().method, "query.execute");
        assert_eq!(mcp("execute", &a).unwrap().method, "orm_execute");
        let a = args(json!({ "entity": "Order Details" }));
        assert_eq!(rest("entity", &a).unwrap().path, "/entities/Order%20Details");
        assert_eq!(mcp("entity", &a).unwrap().params, json!({ "entity": "Order Details" }));
        let a = args(json!({ "text": "a b&c" }));
        assert_eq!(rest("search", &a).unwrap().path, "/search?q=a+b%26c");
        let a = args(json!({ "name": "byCountry", "data": { "country": "Spain" } }));
        let tool = mcp("query", &a).unwrap();
        assert_eq!((tool.method.as_str(), tool.params), ("query_byCountry", json!({ "country": "Spain" })));
        assert!(rest("subscribeEntity", &a).is_none());
        assert!(mcp("whoami", &a).is_none());
        assert!(rpc("whoami", &a).is_none());
    }
}
