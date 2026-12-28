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
storages:
  - { name: disk, type: file, path: $EXPORTS, compression: zstd, paths: [ { name: open, path: open, compression: none } ] }
  - name: safe
    type: file
    path: ${EXPORTS}/safe
    encryption: { recipients: $EXPORT_RECIPIENTS, signingKey: $EXPORT_SIGNING_KEY, required: true }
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
                source("chosen", Some(json!({ "type": "file", "path": dir.join("chosen").to_string_lossy(), "encrypt": false, "compression": "zstd", "encryption": {
                    "recipients": "${BACKUP_RECIPIENTS}", "signingKey": "${BACKUP_SIGNING_KEY}"
                } }))),
                source("safe", Some(json!({ "type": "file", "path": dir.join("safe").to_string_lossy(), "encryption": {
                    "recipients": "${BACKUP_RECIPIENTS}", "signingKey": "${BACKUP_SIGNING_KEY}", "required": true
                } }))),
                source("other", Some(json!({ "type": "file", "path": "${OTHER_BACKUPS}" })))
            ],
            "stages": [
                stage("default", "main"), stage("copy", "copy"), stage("safe", "safe"), stage("chosen", "chosen"),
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
        let keys = lambdaorm::backup::new_encryption_keys();
        std::fs::write(dir.join("private.key"), keys.identity.expose()).unwrap();
        let signing = lambdaorm::backup::new_signing_keys().unwrap().secret;
        let env = format!(
            "OTHER_BACKUPS={}\nBACKUP_RECIPIENTS={}\nBACKUP_SIGNING_KEY={}\n",
            dir.join("backups").display(),
            keys.recipient,
            signing.expose()
        );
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
        for stage in ["safe", "chosen"] {
            orm.push(&lambdaorm::QueryOptions::stage(stage)).await.unwrap();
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
            .env("EXPORTS", dir.join("exports"))
            .env("EXPORT_RECIPIENTS", &keys.recipient)
            .env("EXPORT_SIGNING_KEY", signing.expose())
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
    // the rows of a query to files
    let there = g.tool("owner", "export_storages", json!({})).await;
    assert_eq!(there["structuredContent"]["storages"][0]["name"], "disk", "{there}");
    let to = json!({ "storage": "disk", "path": "open" });
    let args = json!({ "query": "Products", "to": to, "name": "mcp", "split": { "rows": 15 } });
    let left = g.tool("owner", "export_query", args.clone()).await;
    let done = &left["structuredContent"];
    assert_eq!(
        (&done["rows"], done["files"].as_array().map(Vec::len)),
        (&json!(20), Some(2)),
        "{left}"
    );
    for name in done["files"].as_array().unwrap() {
        assert!(
            g.dir
                .join("exports/open/shop/exports")
                .join(name.as_str().unwrap())
                .is_file()
        );
    }
    let writes = g
        .tool(
            "owner",
            "export_query",
            json!({ "query": "Products.deleteAll()", "to": to }),
        )
        .await;
    assert_eq!(writes["structuredContent"]["status"], 422, "{writes}");
    let refused = g.tool("reader", "export_query", args).await;
    assert!(refused["structuredContent"]["files"].is_null(), "{refused}");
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
        ("/exports", "get"),
        ("/exports", "post"),
        ("/exports/{id}/stop", "post"),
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

#[tokio::test(flavor = "multi_thread")]
async fn an_encrypted_one_is_opened_only_with_its_private_key() {
    let g = Gateway::start().await;
    let key = std::fs::read_to_string(g.dir.join("private.key")).unwrap();
    let backups = "/sources/safe/backups";
    let (_, listed) = g.rest("owner", Method::GET, backups, None).await;
    assert_eq!(
        listed["destination"]["encryption"],
        json!({ "encrypts": true, "required": true, "default": true }),
        "{listed}"
    );
    let (_, plain) = g.rest("owner", Method::GET, "/sources/main/backups", None).await;
    assert_eq!(plain["destination"]["encryption"], Value::Null);
    let (_, stage) = g.rest("owner", Method::GET, "/stages/safe/backups", None).await;
    assert_eq!(stage["encryption"]["required"], true, "{stage}");

    let (status, answer) = g
        .rest("owner", Method::POST, backups, Some(json!({ "encrypt": false })))
        .await;
    assert_eq!(status, 409, "{answer}");
    let (status, started) = g.rest("owner", Method::POST, backups, None).await;
    assert_eq!(status, 202, "{started}");
    let id = started["id"].as_str().unwrap().to_owned();
    let done = g.ended(&format!("{backups}/{id}")).await;
    assert_eq!(
        (&done["state"], &done["encrypted"], &done["signature"]),
        (&json!("completed"), &json!(true), &json!("valid")),
        "{done}"
    );

    let restore = format!("{backups}/{id}/restore");
    let (status, answer) = g
        .rest("owner", Method::POST, &restore, Some(json!({ "target": "copy" })))
        .await;
    assert_eq!(status, 409, "{answer}");
    // an agent never gives it
    for more in [json!({ "identity": key }), json!({ "unsigned": true })] {
        let mut args = json!({ "source": "safe", "id": id, "target": "copy" });
        args.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let refused = g.tool("owner", "backup_restore", args).await.to_string();
        assert!(
            refused.contains("isn't taken by MCP") && !refused.contains(&key),
            "{refused}"
        );
    }
    let body = json!({ "target": "copy", "identity": key });
    let (status, answer) = g.rest("owner", Method::POST, &restore, Some(body)).await;
    assert_eq!(status, 202, "{answer}");
    let restored = g.ended(&format!("/sources/copy/restores/{id}")).await;
    assert_eq!(restored["state"], "completed", "{restored}");
    // neither the answers nor the log have it
    let log = std::fs::read_to_string(g.dir.join("gateway.log")).unwrap();
    assert!(log.contains("restores in"), "{log}");
    assert!(!log.contains("AGE-SECRET") && !log.contains("ed25519-secret"));
    assert!(!answer.to_string().contains("AGE-SECRET") && !restored.to_string().contains("AGE-SECRET"));

    // accepting one that nobody signed needs destructive
    let plain = "/sources/main/backups";
    let (_, started) = g.rest("keeper", Method::POST, plain, None).await;
    let id = started["id"].as_str().unwrap().to_owned();
    g.ended(&format!("{plain}/{id}")).await;
    let unsigned = json!({ "unsigned": true });
    assert_eq!(
        g.rest("keeper", Method::POST, &format!("{plain}/{id}/restore"), Some(unsigned))
            .await
            .0,
        403
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_source_says_whether_its_own_are_encrypted_and_each_backup_can_change_it() {
    let g = Gateway::start().await;
    let backups = "/sources/chosen/backups";
    let (_, listed) = g.rest("owner", Method::GET, backups, None).await;
    assert_eq!(
        listed["destination"]["encryption"],
        json!({ "encrypts": true, "required": false, "default": false }),
        "{listed}"
    );
    for (path, asked, encrypted) in [
        (backups, None, false),
        (backups, Some(json!({ "encrypt": true })), true),
        ("/stages/chosen/backups", None, false),
        ("/stages/chosen/backups", Some(json!({ "encrypt": true })), true),
    ] {
        let (status, started) = g.rest("owner", Method::POST, path, asked).await;
        assert_eq!(status, 202, "{started}");
        let id = started["id"].as_str().unwrap();
        g.ended(&format!("{path}/{id}")).await;
        let (_, done) = g.rest("owner", Method::GET, &format!("{backups}/{id}"), None).await;
        assert_eq!(
            (&done["encrypted"], &done["signature"]),
            (&json!(encrypted), &json!("valid")),
            "{path}: {done}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_backup_says_its_compression_and_the_keys_that_open_it() {
    let g = Gateway::start().await;
    let backups = "/sources/chosen/backups";
    let zstd = json!({ "algorithm": "zstd", "level": 3 });
    let (_, listed) = g.rest("owner", Method::GET, backups, None).await;
    assert_eq!(listed["destination"]["compression"], zstd, "{listed}");
    let (_, stage) = g.rest("owner", Method::GET, "/stages/chosen/backups", None).await;
    assert_eq!(stage["compression"], zstd, "{stage}");
    let gzip = json!({ "algorithm": "gzip", "level": 9 });
    for (path, asked, compression) in [
        (backups, json!({ "encrypt": true }), &zstd),
        (backups, json!({ "encrypt": true, "compression": gzip }), &gzip),
        (
            "/stages/chosen/backups",
            json!({ "compression": "none" }),
            &json!({ "algorithm": "none" }),
        ),
    ] {
        let encrypted = asked["encrypt"] == true;
        let (status, started) = g.rest("owner", Method::POST, path, Some(asked)).await;
        assert_eq!(status, 202, "{started}");
        let id = started["id"].as_str().unwrap();
        g.ended(&format!("{path}/{id}")).await;
        let (_, done) = g.rest("owner", Method::GET, &format!("{backups}/{id}"), None).await;
        assert_eq!(&done["compression"], compression, "{done}");
        assert!(done["by"] == "owner" && done["elapsedMs"].is_u64(), "{done}");
        let keys = done["encryption"]["keys"].as_array().map_or(0, Vec::len);
        assert_eq!(keys > 0, encrypted, "{done}");
        assert!(!encrypted || done["encryption"]["keys"][0].as_str().unwrap().starts_with("SHA256:"));
    }
    let (status, wrong) = g
        .rest("owner", Method::POST, backups, Some(json!({ "compression": "rar" })))
        .await;
    assert_eq!(status, 400, "{wrong}");
}

/// The events of a query to files
fn events(answer: &Value) -> Vec<Value> {
    let text = answer.as_str().unwrap_or_else(|| panic!("{answer}"));
    text.lines().map(|line| serde_json::from_str(line).unwrap()).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_rows_of_a_query_go_to_files_of_a_storage() {
    use lambdaorm::backup::{BackupIdentity, BackupStores, CompressionAlgorithm};
    let g = Gateway::start().await;
    let export = async |user: &str, body: Value| g.rest(user, Method::POST, "/exports", Some(body)).await;
    let query = "Products.sort(p => p.id)";
    let folder = g.dir.join("exports");

    // which ones there are, without where they are
    let (_, there) = g.rest("owner", Method::GET, "/exports", None).await;
    let names: Vec<&Value> = there["storages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| &s["name"])
        .collect();
    assert_eq!(names, ["disk", "safe"], "{there}");
    assert_eq!(there["storages"][0]["paths"], json!(["open"]));
    assert!(!there.to_string().contains("EXPORT"), "{there}");

    // several files, each with its rows, in order and without missing any
    let to = json!({ "storage": "disk", "path": "open", "folder": "monthly" });
    let body = json!({ "query": query, "to": to, "name": "Products_1", "split": { "rows": 8 } });
    let (status, answer) = export("owner", body.clone()).await;
    let all = events(&answer);
    let end = &all.last().unwrap()["@end"];
    assert_eq!(
        (status, &end["rows"], &end["stopped"]),
        (200, &json!(20), &json!(false)),
        "{answer}"
    );
    assert!(all[0]["@start"]["id"].is_string());
    let files: Vec<&str> = end["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f.as_str().unwrap())
        .collect();
    assert_eq!(files.len(), 3);
    assert_eq!(end["place"], "disk/open/monthly/shop/exports");
    let mut ids = Vec::new();
    for (i, (name, rows)) in files.iter().zip([8, 8, 4]).enumerate() {
        assert!(
            name.starts_with("Products_1-") && name.ends_with(&format!("_{}.jsonl", i + 1)),
            "{name}"
        );
        let text = std::fs::read_to_string(folder.join("open/monthly/shop/exports").join(name)).unwrap();
        assert_eq!(text.lines().count(), rows);
        ids.extend(
            text.lines()
                .map(|l| serde_json::from_str::<Value>(l).unwrap()["id"].as_i64().unwrap()),
        );
    }
    assert_eq!(ids, (0..20).collect::<Vec<i64>>());
    // again: others, never over them
    let (_, again) = export("owner", body).await;
    assert_ne!(events(&again).last().unwrap()["@end"]["files"], end["files"]);

    // one file, compressed and encrypted as the storage says
    let (_, answer) = export("owner", json!({ "query": query, "to": { "storage": "disk" } })).await;
    let end = events(&answer).pop().unwrap()["@end"].take();
    let name = end["files"][0].as_str().unwrap();
    assert!(name.ends_with(".jsonl.zst") && !name.contains('_'), "{name}");
    let (_, answer) = export("owner", json!({ "query": query, "to": { "storage": "safe" } })).await;
    let end = events(&answer).pop().unwrap()["@end"].take();
    let name = end["files"][0].as_str().unwrap();
    assert!(name.ends_with(".jsonl.gz.age") && end["encrypted"] == true, "{end}");
    let data = std::fs::read(folder.join("safe/shop/exports").join(name)).unwrap();
    let private = std::fs::read_to_string(g.dir.join("private.key")).unwrap();
    let keys = lambdaorm::backup::new_encryption_keys();
    let source: lambdaorm_base::Source = serde_json::from_value(
        json!({ "name": "x", "backup": { "type": "file", "path": "/", "encryption": { "recipients": keys.recipient, "signingKey": lambdaorm::backup::new_signing_keys().unwrap().secret.expose() } } }),
    )
    .unwrap();
    let stores = lambdaorm::backup::infrastructure::DefaultBackupStores;
    let opener = stores.protection(&source).unwrap().unwrap();
    let data = opener.decrypt(&BackupIdentity::new(private), &data).unwrap();
    let data = stores
        .compressor()
        .decompress(&data, CompressionAlgorithm::Gzip)
        .unwrap();
    assert_eq!(String::from_utf8(data).unwrap().lines().count(), 20);

    // what isn't done
    let to = json!({ "storage": "disk" });
    for (user, body, status) in [
        ("keeper", json!({ "query": query, "to": to }), 403),
        ("reader", json!({ "query": query, "to": to }), 403),
        ("owner", json!({ "query": "Products.deleteAll()", "to": to }), 422),
        ("owner", json!({ "query": query }), 400),
        ("owner", json!({ "query": query, "to": { "storage": "none" } }), 400),
        (
            "owner",
            json!({ "query": query, "to": { "storage": "disk", "folder": "../out" } }),
            400,
        ),
        ("owner", json!({ "query": query, "to": to, "name": "../out" }), 400),
        (
            "owner",
            json!({ "query": query, "to": { "storage": "safe" }, "encrypt": false }),
            409,
        ),
        ("owner", json!({ "query": query, "to": to, "encrypt": true }), 409),
    ] {
        let (got, answer) = export(user, body.clone()).await;
        assert_eq!(got, status, "{user} {body}: {answer}");
    }
    assert_eq!(g.rest("keeper", Method::GET, "/exports", None).await.0, 403);
    assert_eq!(g.rest("owner", Method::POST, "/exports/none/stop", None).await.0, 404);
    assert_eq!(g.count("default").await[0]["n"], 20);
}
