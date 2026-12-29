#![allow(clippy::large_futures)]
//! The limits of a role, end to end: the binary of the gateway over a schema of SQLite. The queries of a minute are of
//! each user, by every transport; the size of an answer is the same whatever its format.

mod common;

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use reqwest::StatusCode;
use serde_json::{Value, json};

use common::{all_open, free_port};

struct Gateway {
    dir: PathBuf,
    http: u16,
    mcp: u16,
    child: Child,
}

impl Drop for Gateway {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

const JSON: &str = "application/json";
const LINES: &str = "application/x-ndjson";
const BINARY: &str = "application/vnd.lambdaorm.rows";

const CONFIG: &str = r"
scripts: { enabled: true }
transactions: { enabled: true }
authorization:
  users:
    ana: { roles: [ docs.few.reader ], keys: [ { name: ana, value: ana-key-0123456789 } ] }
    leo: { roles: [ docs.few.reader ], keys: [ { name: leo, value: leo-key-0123456789 } ] }
    two: { roles: [ docs.fewer.reader, docs.few.reader ], keys: [ { name: two, value: two-key-0123456789 } ] }
    small: { roles: [ docs.small.reader ], keys: [ { name: small, value: small-key-0123456789 } ] }
    owner: { roles: [ docs.default ], keys: [ { name: owner, value: owner-key-0123456789 } ] }
authentication:
  methods: [ { adapter: local, type: apikey, header: X-Api-Key } ]
";

impl Gateway {
    async fn start() -> Self {
        let dir = std::env::temp_dir().join(format!("dgw-limits-{}", uuid::Uuid::new_v4().simple()));
        let workspace = dir.join("workspace");
        std::fs::create_dir_all(workspace.join("docs")).unwrap();
        let view = |name: &str| {
            json!({ "name": name, "entities": [{ "name": "*" }],
                    "roles": [{ "name": "reader", "entities": [{ "name": "*", "read": true, "write": true }] }] })
        };
        let schema = json!({
            "domain": { "entities": [{ "name": "Items", "primaryKey": ["id"], "properties": [
                { "name": "id", "type": "integer", "required": true }, { "name": "text", "length": 200 }
            ] }] },
            "application": { "projects": [{ "name": "app", "content": [
                { "name": "all", "type": "query", "signature": "all()", "body": "Items.sort(p => p.id)" },
                { "name": "howMany", "type": "query", "signature": "howMany()", "body": "Items.map(p => { n: count(1) })" }
            ] }] },
            "infrastructure": {
                "paths": { "state": dir.join("state").to_string_lossy() },
                "views": [view("few"), view("fewer"), view("small")],
                "mappings": [{ "name": "main" }],
                "sources": [{ "name": "main", "dialect": "SQLjs", "mapping": "main",
                              "connection": { "file": dir.join("docs.sqlite").to_string_lossy() } }],
                "stages": [{ "name": "default", "sources": [{ "name": "main" }] }]
            }
        });
        std::fs::write(
            workspace.join("docs/lambdaORM.yaml"),
            serde_yaml_ng::to_string(&schema).unwrap(),
        )
        .unwrap();
        let mut orm = lambdaorm::Orm::new();
        orm.init_schema(serde_json::from_value(schema).unwrap()).unwrap();
        orm.start().await.unwrap();
        let options = lambdaorm::QueryOptions::stage("default");
        orm.push(&options).await.unwrap();
        let rows: Vec<Value> = (1..=100)
            .map(|id| json!({ "id": id, "text": "x".repeat(100) }))
            .collect();
        let rows = h3lp::Value::from_json(&json!(rows).to_string()).unwrap();
        orm.execute("Items.bulkInsert()", rows, &options).await.unwrap();
        orm.end().await.unwrap();
        let (http, mcp) = (free_port(), free_port());
        let config = format!(
            "orm:\n  workspacePath: {}\n  schemas:\n    - path: docs\n      authorization:\n        roles:\n\
             \x20         few: {{ actions: [ script, transaction ], maxQueriesPerMinute: 4, maxRows: 10 }}\n\
             \x20         fewer: {{ maxQueriesPerMinute: 2, maxRows: 5, maxBytes: 1KB }}\n\
             \x20         small: {{ actions: [ script, transaction ], maxBytes: 2KB, timeout: 20s }}\n\
             transports:\n  http: {{ port: {http} }}\n  mcpHttp: {{ port: {mcp} }}\n{CONFIG}",
            workspace.display()
        );
        std::fs::write(dir.join("data-gateway.config.yaml"), config).unwrap();
        let log = std::fs::File::create(dir.join("gateway.log")).unwrap();
        let child = Command::new(env!("CARGO_BIN_EXE_data-gateway"))
            .env("DATA_GATEWAY_CONFIG_PATH", dir.join("data-gateway.config.yaml"))
            .stdout(log.try_clone().unwrap())
            .stderr(Stdio::from(log))
            .spawn()
            .unwrap();
        let gateway = Gateway { dir, http, mcp, child };
        let until = Instant::now() + Duration::from_secs(30);
        loop {
            if let Ok(r) = reqwest::get(format!("http://127.0.0.1:{http}/docs/health")).await
                && r.status().is_success()
                && all_open(&[mcp])
            {
                return gateway;
            }
            assert!(
                Instant::now() < until,
                "the gateway didn't start: {}",
                std::fs::read_to_string(gateway.dir.join("gateway.log")).unwrap_or_default()
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    async fn post(&self, user: &str, path: &str, accept: &str, body: &Value) -> reqwest::Response {
        reqwest::Client::new()
            .post(format!("http://127.0.0.1:{}/docs/{path}", self.http))
            .header("X-Api-Key", format!("{user}-key-0123456789"))
            .header("accept", accept)
            .json(body)
            .send()
            .await
            .unwrap()
    }

    /// The status of an operation by REST
    async fn status(&self, user: &str, path: &str, body: Value) -> StatusCode {
        let response = self.post(user, path, JSON, &body).await;
        let status = response.status();
        if !status.is_success() {
            // shown only when the test fails
            println!("{user} {path} {body}: {status} {}", response.text().await.unwrap());
        }
        status
    }

    async fn whoami(&self, user: &str) -> Value {
        let url = format!("http://127.0.0.1:{}/docs/whoami", self.http);
        let request = reqwest::Client::new()
            .get(url)
            .header("X-Api-Key", format!("{user}-key-0123456789"));
        serde_json::from_str(&request.send().await.unwrap().text().await.unwrap()).unwrap()
    }

    /// A tool by MCP: its structured error, or None
    async fn tool_error(&self, user: &str, query: &str) -> Option<Value> {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                           "params": { "name": "orm_execute", "arguments": { "query": query } } });
        let request = reqwest::Client::new()
            .post(format!("http://127.0.0.1:{}/docs/mcp", self.mcp))
            .header("accept", "application/json, text/event-stream")
            .header("X-Api-Key", format!("{user}-key-0123456789"))
            .json(&body);
        let answer: Value = serde_json::from_str(&request.send().await.unwrap().text().await.unwrap()).unwrap();
        (answer["result"]["isError"] == true).then(|| answer["result"]["structuredContent"].clone())
    }
}

fn query(text: &str) -> Value {
    json!({ "query": text })
}

#[tokio::test(flavor = "multi_thread")]
async fn a_user_has_its_queries_of_a_minute_by_every_transport() {
    let gateway = Gateway::start().await;
    let one = "Items.map(p => { n: count(1) })";
    // what isn't a query of the data doesn't count: neither who it is, nor a plan, nor a query that isn't valid
    for _ in 0..6 {
        assert_eq!(gateway.whoami("ana").await["maxQueriesPerMinute"], 4);
        let plan = gateway
            .post("ana", "plan", JSON, &query("Items.map(p => [p.id])"))
            .await;
        assert_eq!(plan.status(), 200, "{}", plan.text().await.unwrap());
        assert_ne!(gateway.status("ana", "execute", query("Nothing")).await, 429);
    }
    assert_eq!(gateway.status("ana", "execute", query(one)).await, 200);
    assert_eq!(gateway.post("ana", "execute", LINES, &query(one)).await.status(), 200);
    assert_eq!(gateway.status("ana", "queries/howMany", json!({})).await, 200);
    assert_eq!(gateway.tool_error("ana", one).await, None);
    // the fifth, by any of them
    for accept in [JSON, LINES, BINARY] {
        let response = gateway.post("ana", "execute", accept, &query(one)).await;
        assert_eq!(response.status(), 429, "{accept}");
        let wait: u64 = response.headers()["retry-after"].to_str().unwrap().parse().unwrap();
        assert!((50..=60).contains(&wait), "{wait}");
        let error: Value = serde_json::from_str(&response.text().await.unwrap()).unwrap();
        assert_eq!(error["error"], "TooManyQueriesError");
        assert_eq!(error["details"]["maxQueriesPerMinute"], 4);
    }
    for (path, body) in [
        ("queries/all", json!({})),
        ("script", json!({ "script": "1 + 1" })),
        (
            "execute",
            json!({ "query": "Items.insert()", "data": { "id": 900, "text": "x" } }),
        ),
    ] {
        assert_eq!(gateway.status("ana", path, body).await, 429, "{path}");
    }
    assert_eq!(gateway.tool_error("ana", one).await.unwrap()["status"], 429);
    // another user with the same role has its own; the owner has no limit
    assert_eq!(gateway.status("leo", "execute", query(one)).await, 200);
    for _ in 0..10 {
        assert_eq!(gateway.status("owner", "execute", query(one)).await, 200);
    }
    assert!(gateway.whoami("owner").await["maxQueriesPerMinute"].is_null());
}

#[tokio::test(flavor = "multi_thread")]
async fn of_several_roles_the_least_restrictive_limit_applies() {
    let gateway = Gateway::start().await;
    let who = gateway.whoami("two").await;
    assert_eq!((&who["maxQueriesPerMinute"], &who["maxRows"]), (&json!(4), &json!(10)));
    // one of them has no limit of size
    assert!(who["maxBytes"].is_null());
    // whichever role it works with, and in the same count
    let page = |n: u64, view: &str| json!({ "query": format!("Items.page(1, {n})"), "options": { "view": view } });
    for (n, view, expected) in [
        (10, "fewer.reader", 200),
        (10, "few.reader", 200),
        (11, "fewer.reader", 422),
        (1, "few.reader", 200),
        (1, "fewer.reader", 429),
        (1, "few.reader", 429),
    ] {
        assert_eq!(
            gateway.status("two", "execute", page(n, view)).await,
            expected,
            "{n} {view}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_has_its_size_in_every_format() {
    let gateway = Gateway::start().await;
    let who = gateway.whoami("small").await;
    assert_eq!((&who["maxBytes"], &who["timeout"]), (&json!(2048), &json!(20_000)));
    let (all, page) = ("Items.sort(p => p.id)", "Items.sort(p => p.id).page(1, 10)");
    for accept in [JSON, BINARY] {
        assert_eq!(
            gateway.post("small", "execute", accept, &query(page)).await.status(),
            200
        );
        let response = gateway.post("small", "execute", accept, &query(all)).await;
        assert_eq!(response.status(), 413, "{accept}");
        let error: Value = serde_json::from_str(&response.text().await.unwrap()).unwrap();
        assert_eq!(error["error"], "ResponseTooLargeError");
        assert_eq!(error["details"], json!({ "maxBytes": 2048 }));
    }
    // in streaming, the rows before it and then the error
    let body = json!({ "query": all, "options": { "batchSize": 5 } });
    let text = gateway
        .post("small", "execute", LINES, &body)
        .await
        .text()
        .await
        .unwrap();
    let last: Value = serde_json::from_str(text.lines().last().unwrap()).unwrap();
    assert_eq!(last["@error"]["error"], "ResponseTooLargeError", "{last}");
    assert!(
        (5..20).contains(&(text.lines().count() - 1)),
        "{}",
        text.lines().count()
    );
    assert_eq!(gateway.status("small", "queries/all", json!({})).await, 413);
    assert_eq!(gateway.tool_error("small", all).await.unwrap()["status"], 413);
    assert_eq!(gateway.tool_error("small", page).await, None);
    // a script says that it ran
    let script = json!({ "script": "orm.execute(\"Items.sort(p => p.id)\")" });
    let response = gateway.post("small", "script", JSON, &script).await;
    assert_eq!(response.status(), 413);
    assert!(response.text().await.unwrap().contains("it ran"));
    // in a transaction
    let begun = gateway
        .post("small", "transactions", JSON, &json!({}))
        .await
        .text()
        .await
        .unwrap();
    let id = serde_json::from_str::<Value>(&begun).unwrap()["id"]
        .as_str()
        .unwrap_or_else(|| panic!("{begun}"))
        .to_owned();
    for (text, expected) in [(page, 200), (all, 413)] {
        let request = reqwest::Client::new()
            .post(format!("http://127.0.0.1:{}/docs/execute", gateway.http))
            .header("X-Api-Key", "small-key-0123456789")
            .header("x-data-gateway-transaction", &id)
            .json(&query(text));
        assert_eq!(request.send().await.unwrap().status(), expected, "{text}");
    }
    // it ends, for the file of SQLite to be free
    let rollback = format!("transactions/{id}/rollback");
    assert_eq!(gateway.status("small", &rollback, json!({})).await, 200);
    // the owner has no limit
    assert_eq!(gateway.status("owner", "execute", query(all)).await, 200);
}
