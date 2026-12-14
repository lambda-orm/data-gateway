#![allow(clippy::result_large_err)]
//! The admin client over the MCP of management, against a fake gateway: the tool and arguments each method sends,
//! the shape it answers, and its errors.

use lambdaorm_gateway::admin::{AdminClient, AdminTransport, BuildRequest, NewWorkspace, RunRequest};
use lambdaorm_gateway::ErrorCode;
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::mpsc;

/// A request the fake gateway got
struct Got {
    method: String,
    path: String,
    session: Option<String>,
    body: Value,
}

/// A gateway that answers each request, in order, with a status and a body; it sends what it got
async fn gateway(answers: Vec<(u16, Value)>) -> (String, mpsc::UnboundedReceiver<Got>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        for (status, body) in answers {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut data = Vec::new();
            let mut buffer = [0; 8192];
            let (head, length) = loop {
                let n = socket.read(&mut buffer).await.unwrap();
                data.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&data).to_string();
                if let Some(end) = text.find("\r\n\r\n") {
                    let head = text[..end].to_string();
                    let length = head
                        .lines()
                        .find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    break (head, end + 4 + length);
                }
            };
            while data.len() < length {
                let n = socket.read(&mut buffer).await.unwrap();
                data.extend_from_slice(&buffer[..n]);
            }
            let start = head.len() + 4;
            let mut first = head.lines().next().unwrap().split(' ');
            let session = head.lines().find_map(|l| {
                let (name, value) = l.split_once(':')?;
                name.eq_ignore_ascii_case("x-data-gateway-session").then(|| value.trim().to_string())
            });
            let _ = tx.send(Got {
                method: first.next().unwrap().to_string(),
                path: first.next().unwrap().to_string(),
                session,
                body: serde_json::from_slice(&data[start..]).unwrap_or(Value::Null),
            });
            let text = body.to_string();
            let answer = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",
                text.len()
            );
            socket.write_all(answer.as_bytes()).await.unwrap();
        }
    });
    (format!("http://127.0.0.1:{port}/base"), rx)
}

/// The JSON-RPC answer of a tool that ran
fn ok(result: Value) -> (u16, Value) {
    (200, json!({ "jsonrpc": "2.0", "id": 1, "result": { "content": [{ "type": "text", "text": result.to_string() }], "isError": false } }))
}

fn admin(url: &str) -> AdminClient {
    AdminClient::new(url).unwrap().with_session("tok").with_transport(AdminTransport::Mcp)
}

#[tokio::test]
async fn a_method_calls_its_tool_and_answers_what_rest_answers() {
    let (url, mut got) = gateway(vec![
        ok(json!({ "text": "schema: {}", "version": "v1" })),
        ok(json!({ "version": "v2" })),
        ok(json!({ "path": "iot/v1", "version": "v1", "status": "running" })),
        ok(json!({ "trash": ".trash/iot" })),
        ok(json!({ "id": "j1", "schema": "iot", "command": "push", "status": "running", "startedAt": "now" })),
        ok(json!({ "language": "rust", "base": "src", "files": [{ "path": "model.rs", "bytes": 3, "content": "x" }] })),
    ])
    .await;
    let admin = admin(&url);

    let file = admin.read_schema("iot").await.unwrap();
    assert_eq!((file.text.as_str(), file.version.as_str()), ("schema: {}", "v1"));
    let g = got.recv().await.unwrap();
    assert_eq!((g.method.as_str(), g.path.as_str(), g.session.as_deref()), ("POST", "/base/admin/mcp", Some("tok")));
    assert_eq!(g.body["method"], "tools/call");
    assert_eq!(g.body["params"], json!({ "name": "admin_schema_get", "arguments": { "schema": "iot" } }));

    assert_eq!(admin.write_schema("iot", "schema: {}", "v1").await.unwrap(), "v2");
    let g = got.recv().await.unwrap();
    assert_eq!(
        g.body["params"],
        json!({ "name": "admin_schema_put", "arguments": { "schema": "iot", "text": "schema: {}", "version": "v1" } })
    );

    let created =
        admin.create_workspace(&NewWorkspace { path: "iot/v1".into(), copy_of: Some("iot".into()), ..Default::default() }).await.unwrap();
    assert_eq!(created.status, "running");
    let g = got.recv().await.unwrap();
    assert_eq!(g.body["params"], json!({ "name": "admin_workspace_create", "arguments": { "path": "iot/v1", "copyOf": "iot" } }));

    assert_eq!(admin.remove_workspace("iot", "iot").await.unwrap(), ".trash/iot");
    let g = got.recv().await.unwrap();
    assert_eq!(g.body["params"], json!({ "name": "admin_workspace_remove", "arguments": { "schema": "iot", "confirm": "iot" } }));

    let job = admin.run("iot", "push", &RunRequest { preview_id: Some("p1".into()), ..Default::default() }).await.unwrap();
    assert!(job.running());
    let g = got.recv().await.unwrap();
    assert_eq!(
        g.body["params"],
        json!({ "name": "admin_command_run", "arguments": { "schema": "iot", "command": "push", "previewId": "p1" } })
    );

    // the tool always gives the text of the files: without content, as REST, it is not there
    let built = admin.build("iot", &BuildRequest { language: Some("rust".into()), ..Default::default() }).await.unwrap();
    assert_eq!((built.files[0].path.as_str(), built.files[0].content.as_deref()), ("model.rs", None));
    let g = got.recv().await.unwrap();
    assert_eq!(g.body["params"], json!({ "name": "admin_build", "arguments": { "schema": "iot", "language": "rust" } }));
}

#[tokio::test]
async fn an_error_of_a_tool_has_its_code() {
    let failure = json!({
        "jsonrpc": "2.0", "id": 1,
        "result": {
            "content": [{ "type": "text", "text": "NotFoundError: schema nope not found" }],
            "structuredContent": { "error": "NotFoundError", "status": 404, "message": "schema nope not found" },
            "isError": true
        }
    });
    let (url, _got) = gateway(vec![(200, failure), (401, json!({ "error": "UnauthorizedError", "message": "no session" }))]).await;
    let e = admin(&url).variables("nope").await.unwrap_err();
    assert_eq!(
        (e.code, e.status, e.name.as_deref(), e.operation.as_deref()),
        (ErrorCode::NotFound, 404, Some("NotFoundError"), Some("variables"))
    );
    assert_eq!(e.message, "schema nope not found");
    let e = admin(&url).me().await.unwrap_err();
    assert_eq!((e.code, e.status, e.name.as_deref()), (ErrorCode::Unauthorized, 401, Some("UnauthorizedError")));
}

#[tokio::test]
async fn a_tool_that_writes_without_admin_writes_is_forbidden() {
    let unknown = json!({
        "jsonrpc": "2.0", "id": 1,
        "error": { "code": -32602, "message": "unknown tool \"admin_variables_set\" (the tools that write need mcp.adminWrites)" }
    });
    let (url, _got) = gateway(vec![(200, unknown)]).await;
    let e = admin(&url).set_variables("iot", &[("A", "1")], &[]).await.unwrap_err();
    assert_eq!((e.code, e.status, e.operation.as_deref()), (ErrorCode::Forbidden, 403, Some("setVariables")));
    assert!(e.message.contains("mcp.adminWrites"), "{e}");
}

#[tokio::test]
async fn a_method_without_a_tool_is_unsupported() {
    let e = admin("http://127.0.0.1:1").send::<Value>(reqwest::Method::GET, "/admin/workbench", None).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Unsupported);
    assert_eq!(e.message, "send is not available on mcp: the MCP of management has no tool for it");
}

#[tokio::test]
async fn the_sessions_stay_on_rest() {
    let (url, mut got) = gateway(vec![(200, json!({ "id": "s1" }))]).await;
    admin(&url).current().await.unwrap();
    let g = got.recv().await.unwrap();
    assert_eq!((g.method.as_str(), g.path.as_str()), ("GET", "/base/sessions/current"));
}

#[tokio::test]
async fn tools_and_call_tool_on_either_transport() {
    let list = json!({
        "jsonrpc": "2.0", "id": 1,
        "result": { "tools": [{ "name": "admin_me", "title": "Who am I", "description": "Who", "inputSchema": { "type": "object" }, "annotations": {} }] }
    });
    let (url, mut got) = gateway(vec![(200, list), ok(json!({ "ok": true, "ms": 3 }))]).await;
    // REST: tools and call_tool still go to the MCP of management
    let rest = AdminClient::new(&url).unwrap().with_session("tok");
    let tools = rest.tools().await.unwrap();
    assert_eq!((tools[0].name.as_str(), tools[0].input_schema["type"].as_str()), ("admin_me", Some("object")));
    let g = got.recv().await.unwrap();
    assert_eq!((g.path.as_str(), g.body["method"].as_str()), ("/base/admin/mcp", Some("tools/list")));

    let answer = rest.call_tool("admin_sources_check", json!({ "schema": "iot" })).await.unwrap();
    assert_eq!(answer, json!({ "ok": true, "ms": 3 }));
    let g = got.recv().await.unwrap();
    assert_eq!(g.body["params"], json!({ "name": "admin_sources_check", "arguments": { "schema": "iot" } }));
}

#[tokio::test]
async fn a_412_is_a_conflict_with_its_details_on_either_transport() {
    let changed = json!({
        "jsonrpc": "2.0", "id": 1,
        "result": {
            "content": [{ "type": "text", "text": "PreconditionError: the file changed" }],
            "structuredContent": { "error": "PreconditionError", "status": 412, "message": "the file changed", "details": { "version": "v2" } },
            "isError": true
        }
    });
    let rest = json!({ "error": "PreconditionError", "message": "the file changed", "details": { "version": "v2", "text": "a: 2\n" } });
    let (url, _got) = gateway(vec![(200, changed), (412, rest), (501, json!({ "error": "NotImplemented", "message": "not yet" }))]).await;
    let e = admin(&url).write_schema("crm", "a: 1\n", "v1").await.unwrap_err();
    assert_eq!((e.code, e.status), (ErrorCode::Conflict, 412));
    assert_eq!(e.details, Some(json!({ "version": "v2" })));
    let e = AdminClient::new(&url).unwrap().with_session("tok").write_schema("crm", "a: 1\n", "v1").await.unwrap_err();
    assert_eq!((e.code, e.status), (ErrorCode::Conflict, 412));
    assert_eq!(e.details, Some(json!({ "version": "v2", "text": "a: 2\n" })));
    let e = AdminClient::new(&url).unwrap().with_session("tok").me().await.unwrap_err();
    assert_eq!((e.code, e.status), (ErrorCode::Unsupported, 501));
}
