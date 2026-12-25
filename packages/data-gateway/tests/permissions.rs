#![allow(clippy::large_futures)]
//! What a role reads and writes, end to end by REST and by MCP: the binary of the gateway over a schema of SQLite. The
//! filters of a role, a view and a mapping apply over properties they hide, whatever the request brings; a script has
//! the permissions and the context of who runs it.

mod common;

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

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

/// Documents with an area no role of these sees: `knowledge.outsider` by its role, `own.member` by its view
fn schema(dir: &std::path::Path) -> Value {
    let seen = json!([
        { "name": "id", "read": true }, { "name": "title", "read": true, "write": true },
        { "name": "folderId", "read": true }
    ]);
    let audited = json!({ "name": "Notes", "read": true, "write": true });
    json!({
        "domain": { "entities": [
            { "name": "Folders", "primaryKey": ["id"], "properties": [
                { "name": "id", "type": "integer", "required": true }, { "name": "name" }
            ], "relations": [{ "name": "documents", "type": "manyToOne", "from": "id", "entity": "Documents", "to": "folderId" }] },
            { "name": "Documents", "primaryKey": ["id"], "properties": [
                { "name": "id", "type": "integer", "required": true }, { "name": "title" }, { "name": "area" },
                { "name": "folderId", "type": "integer" }
            ], "relations": [{ "name": "folder", "from": "folderId", "entity": "Folders", "to": "id" }] },
            { "name": "Notes", "primaryKey": ["id"], "properties": [
                { "name": "id", "type": "integer", "required": true }, { "name": "text" },
                { "name": "updatedBy", "required": true, "writeValue": "context.username" }
            ] }
        ] },
        "infrastructure": {
            "paths": { "state": dir.join("state").to_string_lossy() },
            "views": [
                { "name": "knowledge", "entities": [{ "name": "*" }], "roles": [{ "name": "outsider", "entities": [
                    { "name": "Documents", "readExp": "area == \"public\"", "writeExp": "area == \"public\"",
                      "deleteExp": "area == \"public\"", "properties": seen },
                    { "name": "Folders", "read": true }, audited
                ] }] },
                { "name": "own", "entities": [
                    { "name": "Documents", "filter": "area == \"public\"",
                      "properties": [{ "name": "area", "exclude": true }, { "name": "*" }] },
                    { "name": "Folders" }, { "name": "Notes" }
                ], "roles": [{ "name": "member", "entities": [{ "name": "*", "read": true, "write": true }] }] }
            ],
            "mappings": [{ "name": "main" }],
            "sources": [{ "name": "main", "dialect": "SQLjs", "mapping": "main",
                          "connection": { "file": dir.join("docs.sqlite").to_string_lossy() } }],
            "stages": [{ "name": "default", "sources": [{ "name": "main" }] },
                       { "name": "second", "sources": [{ "name": "main" }] },
                       { "name": "other", "sources": [{ "name": "main" }] }]
        }
    })
}

const CONFIG: &str = r"
scripts: { enabled: true }
transactions: { enabled: true }
authorization:
  users:
    outsider: { roles: [ docs.knowledge.outsider ], keys: [ { name: outsider, value: outsider-key-0123456789 } ] }
    member: { roles: [ docs.own.member ], keys: [ { name: member, value: member-key-0123456789 } ] }
authentication:
  methods: [ { adapter: local, type: apikey, header: X-Api-Key } ]
";

impl Gateway {
    async fn start() -> Self {
        let dir = std::env::temp_dir().join(format!("dgw-permissions-{}", uuid::Uuid::new_v4().simple()));
        let workspace = dir.join("workspace");
        std::fs::create_dir_all(workspace.join("docs")).unwrap();
        let schema = schema(&dir);
        std::fs::write(
            workspace.join("docs/lambdaORM.yaml"),
            serde_yaml_ng::to_string(&schema).unwrap(),
        )
        .unwrap();
        // its tables and its rows, with λORM
        let mut orm = lambdaorm::Orm::new();
        orm.init_schema(serde_json::from_value(schema).unwrap()).unwrap();
        orm.start().await.unwrap();
        let options = lambdaorm::QueryOptions::stage("default");
        orm.push(&options).await.unwrap();
        let mut rows = vec![("Folders", json!({ "id": 1, "name": "f1" }))];
        for (id, area) in [(1, "private"), (2, "private"), (3, "public"), (4, "public")] {
            let row = json!({ "id": id, "title": format!("d{id}"), "area": area, "folderId": 1 });
            rows.push(("Documents", row));
        }
        for (entity, row) in rows {
            let row = h3lp::Value::from_json(&row.to_string()).unwrap();
            orm.execute(&format!("{entity}.insert()"), row, &options).await.unwrap();
        }
        orm.end().await.unwrap();
        let (http, mcp) = (free_port(), free_port());
        let config = format!(
            "orm:\n  workspacePath: {}\n  schemas:\n    - path: docs\n      authorization:\n        roles:\n\
             \x20         knowledge: {{ stages: [ default, second ], actions: [ script, transaction ] }}\n\
             \x20         own: {{ stages: [ default, second ], actions: [ script, transaction ] }}\n\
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

    /// `execute` or `execute-script` of a user, by REST or by MCP: its result, or the status of its error
    async fn call(&self, transport: &str, user: &str, script: bool, text: &str, data: &Value) -> Result<Value, u64> {
        let mut body = json!({ "data": data });
        body[if script { "script" } else { "query" }] = json!(text);
        let request = if transport == "rest" {
            let path = if script { "script" } else { "execute" };
            reqwest::Client::new()
                .post(format!("http://127.0.0.1:{}/docs/{path}", self.http))
                .json(&body)
        } else {
            let tool = if script { "orm_execute_script" } else { "orm_execute" };
            reqwest::Client::new()
                .post(format!("http://127.0.0.1:{}/docs/mcp", self.mcp))
                .header("accept", "application/json, text/event-stream")
                .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                               "params": { "name": tool, "arguments": body } }))
        };
        let response = request
            .header("X-Api-Key", format!("{user}-key-0123456789"))
            .send()
            .await
            .unwrap();
        let status = response.status();
        let answer: Value = serde_json::from_str(&response.text().await.unwrap()).unwrap_or(Value::Null);
        if transport == "rest" {
            return if status.is_success() {
                Ok(answer)
            } else {
                Err(status.as_u16().into())
            };
        }
        let result = &answer["result"];
        if result["isError"] == true {
            return Err(result["structuredContent"]["status"].as_u64().unwrap_or(0));
        }
        let content = result["content"][0]["text"]
            .as_str()
            .unwrap_or_else(|| panic!("{answer}"));
        Ok(serde_json::from_str(content).unwrap_or_else(|_| json!(content)))
    }
}

const TRANSPORTS: [&str; 2] = ["rest", "mcp"];
const USERS: [&str; 2] = ["outsider", "member"];

/// What a request may bring besides what its query uses
fn inputs(id: i64) -> [Value; 3] {
    [
        json!({ "id": id, "title": "x" }),
        json!({ "id": id, "title": "x", "area": "public" }),
        json!({ "id": id, "title": "x", "area": "private", "context": { "username": "other" } }),
    ]
}

#[tokio::test(flavor = "multi_thread")]
async fn a_filter_over_a_hidden_property_always_applies() {
    let gateway = Gateway::start().await;
    let mut failures = Vec::new();
    for transport in TRANSPORTS {
        for user in USERS {
            for data in inputs(1) {
                for (query, expected) in [
                    (
                        "Documents.map(p => { id: p.id }).sort(p => p.id)",
                        json!([{ "id": 3 }, { "id": 4 }]),
                    ),
                    ("Documents.filter(p => p.id == id).map(p => { id: p.id })", json!([])),
                    ("Documents.map(p => { n: count(1) })", json!([{ "n": 2 }])),
                    ("Documents.map(p => { first: min(p.id) })", json!([{ "first": 3 }])),
                    (
                        "Folders.include(p => p.documents.map(p => { id: p.id }))",
                        json!([{ "id": 1, "name": "f1", "documents": [{ "id": 3 }, { "id": 4 }] }]),
                    ),
                ] {
                    let result = gateway.call(transport, user, false, query, &data).await;
                    if result.as_ref() != Ok(&expected) {
                        failures.push(format!("{transport} {user} {query} {data}: {result:?}"));
                    }
                }
                // a row it doesn't see: an update is a 403, and a delete finds nothing
                for (query, expected) in [
                    ("Documents.update({ title: title }).filter(p => p.id == id)", Err(403)),
                    ("Documents.delete().filter(p => p.id == id)", Ok(json!(0))),
                ] {
                    let result = gateway.call(transport, user, false, query, &data).await;
                    if result != expected {
                        failures.push(format!("{transport} {user} {query} {data}: {result:?}"));
                    }
                }
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_script_has_the_permissions_and_the_context_of_who_runs_it() {
    let gateway = Gateway::start().await;
    let mut failures = Vec::new();
    let mut id = 100;
    for transport in TRANSPORTS {
        for user in USERS {
            // whatever options a sentence of the script gives
            for options in [
                "",
                ", {}",
                ", { stage: \"default\" }",
                ", { view: \"default\" }",
                ", { stage: \"default\", view: \"default\" }",
                ", { stage: \"second\" }",
                ", { stage: \"second\", view: \"default\", context: { username: \"other\" } }",
                ", { stage: \"other\" }",
                ", { stage: \"other\", view: \"default\" }",
                ", { context: { username: \"other\" } }",
                ", { stage: \"default\", context: { username: \"other\" } }",
            ] {
                let read =
                    format!("orm.execute(\"Documents.map(p => {{ id: p.id }}).sort(p => p.id)\", {{}}{options})");
                let result = gateway.call(transport, user, true, &read, &json!({})).await;
                // the stage that is not of its role, not even through a script
                let other = options.contains("stage: \"other\"");
                let ok = if other {
                    result == Err(403)
                } else {
                    result == Ok(json!([{ "id": 3 }, { "id": 4 }]))
                };
                if !ok {
                    failures.push(format!("{transport} {user} read{options}: {result:?}"));
                }
                if other {
                    continue;
                }
                // what it writes says who wrote it
                id += 1;
                let write = format!("orm.execute(\"Notes.insert()\", {{ id: {id}, text: \"t\" }}{options})");
                let result = gateway.call(transport, user, true, &write, &json!({})).await;
                let by = gateway
                    .call(
                        transport,
                        user,
                        false,
                        "Notes.filter(p => p.id == id).map(p => { by: p.updatedBy })",
                        &json!({ "id": id }),
                    )
                    .await;
                if by != Ok(json!([{ "by": user }])) {
                    failures.push(format!("{transport} {user} write{options}: {result:?} {by:?}"));
                }
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_query_that_is_not_well_written_is_a_400() {
    let gateway = Gateway::start().await;
    // past the limits of an expression: an error, and the gateway goes on answering
    let long = format!("Folders.filter(p => {})", vec!["p.id == 1"; 5000].join(" || "));
    for transport in TRANSPORTS {
        for query in [
            "Folders.sort((a, b) => a.id - b.id)",
            "Folders.filter(p => p.id == )",
            "Folders.filter(p => p.id ==",
            "Folders.filter(p => p.id == 1",
            "Folders.filter(p => (p.id == 1).map(p => { id: p.id })",
            // they would be of the rows of all the parents, not of each one
            "Folders.include(p => p.documents.sort(d => d.id).page(1, 1))",
            "Folders.include(p => p.documents.first(d => d.id))",
            "Folders.include(p => p.documents.last(d => d.id))",
            &long,
        ] {
            let result = gateway.call(transport, "member", false, query, &json!({})).await;
            assert_eq!(result, Err(400), "{transport} {}", &query[..query.len().min(60)]);
        }
        let query = "Folders.include(p => p.documents.sort(d => d.id).map(d => { id: d.id })).page(1, 1)";
        let result = gateway.call(transport, "member", false, query, &json!({})).await;
        let expected = json!([{ "id": 1, "name": "f1", "documents": [{ "id": 3 }, { "id": 4 }] }]);
        assert_eq!(result, Ok(expected), "{transport}");
        let query = "Folders.filter(p => p.id == 0).map(p => { id: p.id })";
        let result = gateway.call(transport, "member", false, query, &json!({})).await;
        assert_eq!(result, Ok(json!([])), "{transport}");
    }
}
