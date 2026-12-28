#![allow(clippy::large_futures)]
//! The backups of a source and their restores, end to end: the binary of the gateway over two databases of SQLite, by
//! REST and by MCP. Who may do what, what a restore brings back, and what the answers never say.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use reqwest::Method;
use serde_json::{Value, json};

use common::{all_open, free_port};

const CONFIG: &str = r"
mcp: { workWrites: true }
authorization:
  users:
    owner: { roles: [ shop.default.owner ], keys: [ { name: owner, value: owner-key-0123456789 } ] }
    keeper: { roles: [ shop.keeper ], keys: [ { name: keeper, value: keeper-key-0123456789 } ] }
    reader: { roles: [ shop.reader ], keys: [ { name: reader, value: reader-key-0123456789 } ] }
authentication:
  methods: [ { adapter: local, type: apikey, header: X-Api-Key } ]
";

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

fn schema(dir: &Path) -> Value {
    let source = |name: &str, backup: Option<Value>| {
        let mut connection = json!({ "file": dir.join(format!("{name}.sqlite")).to_string_lossy() });
        // of the source, with a variable of the .env; the one of main, in its connection as in 9.45
        if let Some(backup) = backup.clone().filter(|_| name == "main") {
            connection["backup"] = backup;
        }
        let mut source = json!({ "name": name, "dialect": "SQLjs", "mapping": "main", "connection": connection });
        if let Some(backup) = backup.filter(|_| name != "main") {
            source["backup"] = backup;
        }
        source
    };
    let stage = |name: &str, source: &str| json!({ "name": name, "sources": [{ "name": source }] });
    json!({
        "domain": { "entities": [
            { "name": "Products", "primaryKey": ["id"], "properties": [
                { "name": "id", "type": "integer", "required": true }, { "name": "name" }
            ] }
        ] },
        "infrastructure": {
            "paths": { "state": dir.join("state").to_string_lossy() },
            "views": [{ "name": "keeper", "entities": [{ "name": "*" }] }, { "name": "reader", "entities": [{ "name": "*" }] }],
            "mappings": [{ "name": "main" }],
            "sources": [
                source("main", Some(json!({ "type": "file", "path": dir.join("backups").to_string_lossy() }))),
                source("copy", None),
                source("other", Some(json!({ "type": "file", "path": "${OTHER_BACKUPS}" })))
            ],
            "stages": [
                stage("default", "main"), stage("copy", "copy"),
                { "name": "both", "sources": [{ "name": "main" }, { "name": "other" }] }
            ]
        }
    })
}

impl Gateway {
    async fn start() -> Self {
        let dir = std::env::temp_dir().join(format!("dgw-backups-{}", uuid::Uuid::new_v4().simple()));
        let workspace = dir.join("workspace");
        std::fs::create_dir_all(workspace.join("shop")).unwrap();
        let schema = schema(&dir);
        let yaml = serde_yaml_ng::to_string(&schema).unwrap();
        std::fs::write(workspace.join("shop/lambdaORM.yaml"), yaml).unwrap();
        let env = format!("OTHER_BACKUPS={}\n", dir.join("backups").display());
        std::fs::write(workspace.join("shop/.env"), env).unwrap();
        let mut orm = lambdaorm::Orm::new();
        orm.init_schema(serde_json::from_value(schema).unwrap()).unwrap();
        orm.start().await.unwrap();
        let options = lambdaorm::QueryOptions::stage("default");
        orm.push(&options).await.unwrap();
        for id in 0..20 {
            let row = h3lp::Value::from_json(&json!({ "id": id, "name": format!("p{id}") }).to_string()).unwrap();
            orm.execute("Products.insert()", row, &options).await.unwrap();
        }
        orm.end().await.unwrap();
        let (http, mcp) = (free_port(), free_port());
        let config = format!(
            "orm:\n  workspacePath: {}\n  schemas:\n    - path: shop\n      authorization:\n        roles:\n\
             \x20         keeper: {{ stages: [ default ], actions: [ backup, restore ] }}\n\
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
            if let Ok(r) = reqwest::get(format!("http://127.0.0.1:{http}/shop/health")).await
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

    async fn rest(&self, user: &str, method: Method, path: &str, body: Option<Value>) -> (u16, Value) {
        let mut request = reqwest::Client::new()
            .request(method, format!("http://127.0.0.1:{}/shop{path}", self.http))
            .header("X-Api-Key", format!("{user}-key-0123456789"));
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        let status = response.status().as_u16();
        let text = response.text().await.unwrap();
        (status, serde_json::from_str(&text).unwrap_or(json!(text)))
    }

    async fn rpc(&self, user: &str, method: &str, params: Value) -> Value {
        let response = reqwest::Client::new()
            .post(format!("http://127.0.0.1:{}/shop/mcp", self.mcp))
            .header("X-Api-Key", format!("{user}-key-0123456789"))
            .header("accept", "application/json, text/event-stream")
            .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }))
            .send()
            .await
            .unwrap();
        let answer: Value = serde_json::from_str(&response.text().await.unwrap()).unwrap();
        answer["result"].clone()
    }

    async fn tool(&self, user: &str, name: &str, arguments: Value) -> Value {
        self.rpc(user, "tools/call", json!({ "name": name, "arguments": arguments }))
            .await
    }

    /// Asks how one goes until it ends
    async fn ended(&self, path: &str) -> Value {
        for _ in 0..200 {
            let (status, found) = self.rest("owner", Method::GET, path, None).await;
            assert_eq!(status, 200, "{found}");
            if !["running", "stopping", "cancelling"].contains(&found["state"].as_str().unwrap()) {
                return found;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("{path} didn't end")
    }

    async fn count(&self, stage: &str) -> Value {
        let body = json!({ "query": "Products.map(p => { n: count(1) })", "options": { "stage": stage } });
        self.rest("owner", Method::POST, "/execute", Some(body)).await.1
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_backup_and_its_restore_by_rest() {
    let g = Gateway::start().await;
    let backups = "/sources/main/backups";
    let (status, started) = g.rest("owner", Method::POST, backups, None).await;
    assert_eq!((status, &started["kind"]), (202, &json!("backup")), "{started}");
    let id = started["id"].as_str().unwrap().to_owned();
    let done = g.ended(&format!("{backups}/{id}")).await;
    assert_eq!(
        (&done["state"], &done["rows"]),
        (&json!("completed"), &json!(20)),
        "{done}"
    );
    let (_, listed) = g.rest("owner", Method::GET, backups, None).await;
    assert_eq!(listed["backups"][0]["id"], json!(id), "{listed}");
    assert_eq!(listed["destination"]["type"], "file");
    // it ended: neither stopped nor cancelled nor resumed; and one that isn't there
    for action in ["stop", "cancel", "resume"] {
        let (status, answer) = g
            .rest("owner", Method::POST, &format!("{backups}/{id}/{action}"), None)
            .await;
        assert_eq!(
            (status, &answer["error"]),
            (409, &json!("ConflictError")),
            "{action}: {answer}"
        );
    }
    assert_eq!(
        g.rest("owner", Method::GET, &format!("{backups}/nope"), None).await.0,
        404
    );
    assert_eq!(
        g.rest("owner", Method::POST, "/sources/nope/backups", None).await.0,
        404
    );
    // a source that doesn't say where they go: nothing to list, and it doesn't start
    let (status, copy) = g.rest("owner", Method::GET, "/sources/copy/backups", None).await;
    assert_eq!((status, &copy["destination"]), (200, &Value::Null));
    let (status, answer) = g.rest("owner", Method::POST, "/sources/copy/backups", None).await;
    assert_eq!(status, 400, "{answer}");

    // in the other source, empty
    let restore = format!("{backups}/{id}/restore");
    let body = json!({ "target": "copy" });
    let (status, answer) = g.rest("owner", Method::POST, &restore, Some(body)).await;
    assert_eq!((status, &answer["source"]), (202, &json!("copy")), "{answer}");
    assert_eq!(
        g.ended(&format!("/sources/copy/restores/{id}")).await["state"],
        "completed"
    );
    assert_eq!(g.count("copy").await, json!([{ "n": 20 }]));

    // over what there is: only with replace
    let delete = json!({ "query": "Products.delete().filter(p => p.id > 4)" });
    assert_eq!(g.rest("owner", Method::POST, "/execute", Some(delete)).await.0, 200);
    let (status, answer) = g.rest("owner", Method::POST, &restore, None).await;
    assert_eq!(status, 409, "{answer}");
    assert_eq!(g.count("default").await, json!([{ "n": 5 }]));
    let (status, answer) = g
        .rest("owner", Method::POST, &restore, Some(json!({ "replace": true })))
        .await;
    assert_eq!(status, 202, "{answer}");
    assert_eq!(
        g.ended(&format!("/sources/main/restores/{id}")).await["state"],
        "completed"
    );
    assert_eq!(g.count("default").await, json!([{ "n": 20 }]));

    let (status, answer) = g.rest("owner", Method::DELETE, &format!("{backups}/{id}"), None).await;
    assert_eq!((status, &answer["deleted"]), (200, &json!(true)), "{answer}");
    assert_eq!(
        g.rest("owner", Method::GET, &format!("{backups}/{id}"), None).await.0,
        404
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn each_role_does_what_its_actions_say() {
    let g = Gateway::start().await;
    let backups = "/sources/main/backups";
    for (method, path) in [(Method::GET, backups), (Method::POST, backups)] {
        assert_eq!(g.rest("reader", method, path, None).await.0, 403);
    }
    // backup and restore, in its stage: the source of another stage is not its own
    let (status, started) = g.rest("keeper", Method::POST, backups, None).await;
    assert_eq!(status, 202, "{started}");
    let id = started["id"].as_str().unwrap().to_owned();
    g.ended(&format!("{backups}/{id}")).await;
    assert_eq!(
        g.rest("keeper", Method::GET, "/sources/copy/backups", None).await.0,
        403
    );
    let restore = format!("{backups}/{id}/restore");
    let elsewhere = json!({ "target": "copy" });
    assert_eq!(g.rest("keeper", Method::POST, &restore, Some(elsewhere)).await.0, 403);
    // what loses data needs destructive too
    let replace = json!({ "replace": true });
    assert_eq!(g.rest("keeper", Method::POST, &restore, Some(replace)).await.0, 403);
    assert_eq!(
        g.rest("keeper", Method::DELETE, &format!("{backups}/{id}"), None)
            .await
            .0,
        403
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_tools_and_the_swagger() {
    let g = Gateway::start().await;
    let names = async |user: &str| -> Vec<String> {
        let listed = g.rpc(user, "tools/list", json!({})).await;
        let tools = listed["tools"].as_array().unwrap().iter();
        tools
            .filter_map(|t| t["name"].as_str())
            .filter(|n| n.contains("backup_"))
            .map(str::to_owned)
            .collect()
    };
    assert_eq!(names("owner").await.len(), 15);
    assert!(names("reader").await.is_empty());
    let started = g.tool("owner", "backup_start", json!({ "source": "main" })).await;
    let id = started["structuredContent"]["id"]
        .as_str()
        .unwrap_or_else(|| panic!("{started}"))
        .to_owned();
    g.ended(&format!("/sources/main/backups/{id}")).await;
    let args = json!({ "source": "main", "id": id });
    let found = g.tool("owner", "backup_get", args.clone()).await;
    assert_eq!(found["structuredContent"]["state"], "completed", "{found}");
    let restored = g.tool("owner", "backup_restore", args).await;
    assert_eq!(restored["structuredContent"]["status"], 409, "{restored}");
    let refused = g.tool("reader", "backup_list", json!({ "source": "main" })).await;
    assert_ne!(refused["structuredContent"]["source"], "main", "{refused}");

    let swagger = reqwest::get(format!("http://127.0.0.1:{}/openapi.json", g.http))
        .await
        .unwrap();
    let swagger: Value = serde_json::from_str(&swagger.text().await.unwrap()).unwrap();
    for (path, method) in [
        ("/sources/{source}/backups", "get"),
        ("/sources/{source}/backups", "post"),
        ("/sources/{source}/backups/{id}", "get"),
        ("/sources/{source}/backups/{id}", "delete"),
        ("/sources/{source}/backups/{id}/stop", "post"),
        ("/sources/{source}/backups/{id}/resume", "post"),
        ("/sources/{source}/backups/{id}/cancel", "post"),
        ("/sources/{source}/backups/{id}/restore", "post"),
        ("/sources/{source}/restores/{id}", "get"),
        ("/sources/{source}/restores/{id}/cancel", "post"),
        ("/stages/{stage}/backups", "get"),
        ("/stages/{stage}/backups", "post"),
        ("/stages/{stage}/backups/{id}", "get"),
        ("/stages/{stage}/backups/{id}", "delete"),
        ("/stages/{stage}/backups/{id}/stop", "post"),
        ("/stages/{stage}/backups/{id}/resume", "post"),
        ("/stages/{stage}/backups/{id}/cancel", "post"),
    ] {
        assert!(swagger["paths"][path][method].is_object(), "{method} {path}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stage_with_all_its_sources() {
    let g = Gateway::start().await;
    let backups = "/stages/both/backups";
    let (status, started) = g.rest("owner", Method::POST, backups, None).await;
    assert_eq!((status, &started["stage"]), (202, &json!("both")), "{started}");
    assert_eq!(started["sources"].as_array().unwrap().len(), 2);
    let id = started["id"].as_str().unwrap().to_owned();
    let done = g.ended(&format!("{backups}/{id}")).await;
    assert_eq!(
        (&done["state"], &done["rows"]),
        (&json!("completed"), &json!(20)),
        "{done}"
    );
    let (_, listed) = g.rest("owner", Method::GET, backups, None).await;
    assert_eq!(listed["backups"][0]["id"], json!(id), "{listed}");
    // in each source it is one more, with the same id
    let (_, of_source) = g
        .rest("owner", Method::GET, &format!("/sources/other/backups/{id}"), None)
        .await;
    assert_eq!(of_source["stage"], "both", "{of_source}");
    // where it goes is of the source, by a variable of the .env
    let (_, other) = g.rest("owner", Method::GET, "/sources/other/backups", None).await;
    assert_eq!(
        other["destination"]["place"],
        json!(g.dir.join("backups").to_string_lossy()),
        "{other}"
    );
    for action in ["stop", "cancel", "resume"] {
        let (status, answer) = g
            .rest("owner", Method::POST, &format!("{backups}/{id}/{action}"), None)
            .await;
        assert_eq!(
            (status, &answer["error"]),
            (409, &json!("ConflictError")),
            "{action}: {answer}"
        );
    }
    assert_eq!(g.rest("owner", Method::POST, "/stages/nope/backups", None).await.0, 404);
    // the source of copy doesn't say where they go: it doesn't start
    let (status, answer) = g.rest("owner", Method::POST, "/stages/copy/backups", None).await;
    assert_eq!(status, 400, "{answer}");
    // by its tools
    let args = json!({ "stage": "both", "id": id });
    let found = g.tool("owner", "stage_backup_get", args.clone()).await;
    assert_eq!(found["structuredContent"]["state"], "completed", "{found}");
    let deleted = g.tool("owner", "stage_backup_delete", args).await;
    assert_eq!(deleted["structuredContent"]["deleted"], true, "{deleted}");
    assert_eq!(
        g.rest("owner", Method::GET, &format!("{backups}/{id}"), None).await.0,
        404
    );

    // a role: its own stages, and only with its actions
    assert_eq!(
        g.rest("reader", Method::POST, "/stages/default/backups", None).await.0,
        403
    );
    assert_eq!(g.rest("keeper", Method::POST, backups, None).await.0, 403);
    let (status, own) = g.rest("keeper", Method::POST, "/stages/default/backups", None).await;
    assert_eq!(status, 202, "{own}");
    let own = format!("/stages/default/backups/{}", own["id"].as_str().unwrap());
    g.ended(&own).await;
    assert_eq!(g.rest("keeper", Method::DELETE, &own, None).await.0, 403);
}
