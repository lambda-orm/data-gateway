#![allow(clippy::large_futures)]
//! The settings of the gateway, end to end (docs/SETTINGS.md): the secrets its deployment leaves in files, its storages, and its configuration in a repository of git and in a `.zip`.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::Method;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use common::{all_open, free_port};

struct Gateway {
    dir: PathBuf,
    http: u16,
    management: u16,
    child: Child,
}

impl Drop for Gateway {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn schema(dir: &Path) -> String {
    format!(
        "# the shop
domain:
  entities:
    - {{ name: Products, primaryKey: [ id ], properties: [ {{ name: id, type: integer, required: true }}, {{ name: name }} ] }}
infrastructure:
  paths: {{ state: {}/state }}
  mappings: [ {{ name: main }} ]
  sources:
    - {{ name: main, dialect: SQLjs, mapping: main, connection: {{ file: \"${{SHOP_FILE}}\" }}, backup: {{ storage: disk, path: daily, folder: main/night }} }}
  stages: [ {{ name: default, sources: [ {{ name: main }} ] }} ]
",
        dir.display()
    )
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

impl Gateway {
    async fn start() -> Self {
        let dir = std::env::temp_dir().join(format!("dgw-settings-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("workspace/shop")).unwrap();
        std::fs::create_dir_all(dir.join("repository")).unwrap();
        git(&dir.join("repository"), &["init", "--quiet", "--bare"]);
        std::fs::write(dir.join("workspace/shop/lambdaORM.yaml"), schema(&dir)).unwrap();
        std::fs::write(dir.join("workspace/shop/.env"), "UNUSED=in-the-file\n").unwrap();
        std::fs::create_dir_all(dir.join("secrets")).unwrap();
        for (name, value) in [
            ("OWNER_KEY", "owner-key-0123456789\n".to_owned()),
            ("BACKUPS", dir.join("backups").to_string_lossy().into_owned()),
            ("SHOP_FILE", dir.join("shop.sqlite").to_string_lossy().into_owned()),
            ("NOBODY", "nothing uses it".to_owned()),
        ] {
            std::fs::write(dir.join("secrets").join(name), value).unwrap();
        }
        let (http, management) = (free_port(), free_port());
        let config = format!(
            "# the gateway of the tests
orm:
  workspacePath: {dir}/workspace
  schemas: [ {{ path: shop }} ]
storages:
  - {{ name: disk, type: file, path: $BACKUPS, paths: [ {{ name: daily, path: a/daily }} ] }}
transports:
  http: {{ port: {http} }}
  management: {{ port: {management} }}
authorization:
  roles:
    admin: {{ actions: [ roles, observability, persist, schema.admin, session.admin, settings ] }}
    storer: {{ actions: [ settings ] }}
  users:
    owner: {{ roles: [ admin, shop.default.owner ], keys: [ {{ name: owner, value: $OWNER_KEY }} ] }}
    storer: {{ roles: [ storer ], keys: [ {{ name: storer, value: $STORER_KEY }} ] }}
    reader: {{ roles: [ shop.default.owner ], keys: [ {{ name: reader, value: $READER_KEY }} ] }}
authentication:
  methods: [ {{ adapter: local, type: apikey, header: X-Api-Key }} ]
",
            dir = dir.display()
        );
        std::fs::write(dir.join("data-gateway.config.yaml"), config).unwrap();
        let log = std::fs::File::create(dir.join("gateway.log")).unwrap();
        let child = Command::new(env!("CARGO_BIN_EXE_data-gateway"))
            .env("DATA_GATEWAY_CONFIG_PATH", dir.join("data-gateway.config.yaml"))
            .env("DATA_GATEWAY_SECRETS_DIR", dir.join("secrets"))
            // the file wins: the environment can't change while it runs
            .env("SHOP_FILE", "/nowhere/shop.sqlite")
            .envs([
                ("STORER_KEY", "storer-key-0123456789"),
                ("READER_KEY", "reader-key-0123456789"),
            ])
            .stdout(log.try_clone().unwrap())
            .stderr(Stdio::from(log))
            .spawn()
            .unwrap();
        let gateway = Gateway {
            dir,
            http,
            management,
            child,
        };
        let until = Instant::now() + Duration::from_secs(30);
        loop {
            if let Ok(r) = reqwest::get(format!("http://127.0.0.1:{http}/shop/health")).await
                && r.status().is_success()
                && all_open(&[management])
            {
                return gateway;
            }
            assert!(Instant::now() < until, "the gateway didn't start: {}", gateway.log());
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.dir.join("gateway.log")).unwrap_or_default()
    }

    async fn send(&self, user: &str, method: Method, url: String, body: Vec<u8>) -> (u16, Vec<u8>) {
        let key = format!("{user}-key-0123456789");
        let mut request = reqwest::Client::new().request(method, &url).header("X-Api-Key", &key);
        if url.contains("/admin/") {
            let login = format!("http://127.0.0.1:{}/sessions", self.management);
            let session = reqwest::Client::new()
                .post(login)
                .header("X-Api-Key", &key)
                .send()
                .await
                .unwrap();
            let session: Value = session.json().await.unwrap();
            request = request.header("X-Data-Gateway-Session", session["token"].as_str().unwrap_or_default());
        }
        let response = request.body(body).send().await.unwrap();
        (response.status().as_u16(), response.bytes().await.unwrap().to_vec())
    }

    async fn admin(&self, user: &str, method: Method, path: &str, body: Value) -> (u16, Value) {
        let body = if body.is_null() {
            Vec::new()
        } else {
            body.to_string().into_bytes()
        };
        let (status, bytes) = self
            .send(
                user,
                method,
                format!("http://127.0.0.1:{}/admin{path}", self.management),
                body,
            )
            .await;
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn ok(&self, method: Method, path: &str, body: Value) -> Value {
        let (status, answer) = self.admin("owner", method, path, body).await;
        assert_eq!(status, 200, "{path}: {answer}\n{}", self.log());
        answer
    }

    fn config(&self) -> String {
        std::fs::read_to_string(self.dir.join("data-gateway.config.yaml")).unwrap()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_credentials_and_the_storages() {
    let g = Gateway::start().await;
    // the key of the owner, the file of the shop and the folder of the backups are only in the files of the deployment
    let url = format!("http://127.0.0.1:{}/shop/sources/main/backups", g.http);
    let (status, answer) = g.send("owner", Method::GET, url, Vec::new()).await;
    let answer: Value = serde_json::from_slice(&answer).unwrap();
    assert_eq!(status, 200, "{answer}");
    assert_eq!(answer["destination"]["type"], "file", "{answer}\n{}", g.log());
    let place = g.dir.join("backups/a/daily/main/night/shop");
    assert_eq!(answer["destination"]["place"], json!(place), "{answer}");

    let information = g.ok(Method::GET, "/settings", Value::Null).await;
    assert_eq!(
        (&information["writable"], &information["restart"]),
        (&json!(true), &json!([])),
        "{information}"
    );
    assert_eq!(information["secrets"], json!(g.dir.join("secrets")));
    let variables = g.ok(Method::GET, "/settings/variables", Value::Null).await;
    let of = |name: &str| {
        let list = variables["variables"].as_array().unwrap();
        let found = list.iter().find(|v| v["name"] == name).unwrap();
        (found["schema"].clone(), found["from"].clone(), found["restart"].clone())
    };
    assert_eq!(of("OWNER_KEY"), (Value::Null, json!("file"), json!(false)));
    assert_eq!(of("READER_KEY"), (Value::Null, json!("environment"), json!(false)));
    assert_eq!(of("SHOP_FILE"), (json!("shop"), json!("file"), json!(false)));
    assert_eq!(variables["unused"], json!(["NOBODY"]));
    assert!(!variables.to_string().contains("0123456789"));

    // a variable of the schema goes to its .env; one the deployment gives is changed there
    let set = json!({ "set": { "UNUSED": "again" } });
    g.ok(Method::PUT, "/workspaces/shop/variables", set).await;
    let env = || std::fs::read_to_string(g.dir.join("workspace/shop/.env")).unwrap();
    assert!(env().contains("again"));
    let set = json!({ "set": { "SHOP_FILE": "/other" } });
    let (status, answer) = g.admin("owner", Method::PUT, "/workspaces/shop/variables", set).await;
    assert_eq!(status, 409, "{answer}");
    assert!(!env().contains("SHOP_FILE"));

    // the storages: tested, written with the comments of the file, not taken from under a source
    let vault = json!({ "name": "vault", "type": "file", "path": g.dir.join("vault"), "paths": [{ "name": "p", "path": "p" }] });
    assert_eq!(g.ok(Method::POST, "/storages/test", vault.clone()).await["ok"], true);
    g.ok(Method::PUT, "/storages/vault", vault).await;
    assert!(g.config().starts_with("# the gateway of the tests") && g.config().contains("vault"));
    let plain = json!({ "name": "f", "type": "ftp", "host": "h", "password": "hunter2" });
    let (status, answer) = g.admin("owner", Method::PUT, "/storages/f", plain).await;
    assert_eq!(status, 422);
    assert!(!answer.to_string().contains("hunter2") && !g.config().contains("hunter2"));
    assert_eq!(
        g.admin("owner", Method::DELETE, "/storages/disk", Value::Null).await.0,
        409
    );
    g.ok(Method::DELETE, "/storages/vault", Value::Null).await;

    // who changes a schema sees the names to choose; not where they are, nor the settings
    let (status, seen) = g.admin("reader", Method::GET, "/storages", Value::Null).await;
    assert_eq!(status, 200, "{seen}");
    assert_eq!(seen["storages"][0]["storage"]["paths"], json!([{ "name": "daily" }]));
    assert!(!seen.to_string().contains("BACKUPS"));
    for (user, path) in [
        ("reader", "/settings"),
        ("reader", "/settings/variables"),
        ("storer", "/settings/config"),
        ("storer", "/settings/download"),
    ] {
        assert_eq!(
            g.admin(user, Method::GET, path, Value::Null).await.0,
            403,
            "{user} {path}"
        );
    }

    assert!(!g.log().contains("key-0123456789"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_secret_that_is_rotated() {
    let g = Gateway::start().await;
    let place = async || {
        let url = format!("http://127.0.0.1:{}/shop/sources/main/backups", g.http);
        let (_, answer) = g.send("owner", Method::GET, url, Vec::new()).await;
        let answer: Value = serde_json::from_slice(&answer).unwrap();
        answer["destination"]["place"].as_str().unwrap_or_default().to_owned()
    };
    let secret = |name: &str| g.dir.join("secrets").join(name);
    let until = async |wanted: &str| {
        let end = Instant::now() + Duration::from_secs(15);
        while !place().await.contains(wanted) {
            assert!(Instant::now() < end, "it is not {wanted}: {}", g.log());
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    };
    until("/backups/a/daily").await;
    // the one of the storage of its backups: the schema is loaded again, without starting the gateway
    std::fs::write(secret("BACKUPS"), g.dir.join("rotated").to_string_lossy().as_bytes()).unwrap();
    until("/rotated/a/daily").await;
    assert!(g.log().contains("the deployment changed BACKUPS"), "{}", g.log());

    // the ones it doesn't use don't load it again; one that is being written, or was removed, keeps its value
    std::fs::write(secret("NOBODY"), "other").unwrap();
    std::fs::write(secret("SHOP_FILE"), "").unwrap();
    std::fs::remove_file(secret("BACKUPS")).unwrap();
    // the key of a user is read when the gateway starts: it says that it waits
    std::fs::write(secret("OWNER_KEY"), "owner-key-9876543210").unwrap();
    tokio::time::sleep(Duration::from_secs(5)).await;
    assert_eq!(g.log().matches("the deployment changed").count(), 1, "{}", g.log());
    assert!(place().await.contains("/rotated/a/daily"));
    let variables = g.ok(Method::GET, "/settings/variables", Value::Null).await;
    let owner = variables["variables"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["name"] == "OWNER_KEY")
        .unwrap()
        .clone();
    assert_eq!((&owner["from"], &owner["restart"]), (&json!("file"), &json!(true)));
    assert!(owner["changed"].is_string());
}

/// A PostgreSQL that lets nobody in: it says who came. When the first of a pair comes, the deployment has just
/// rotated it to the second
async fn refusing_postgres(
    rotations: Vec<(&'static str, &'static str)>,
    file: PathBuf,
) -> (u16, Arc<Mutex<Vec<String>>>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let came = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&came);
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let (seen, file, rotations) = (Arc::clone(&seen), file.clone(), rotations.clone());
            tokio::spawn(async move {
                let text = loop {
                    let Ok(length) = socket.read_u32().await else { return };
                    let mut message = vec![0; length as usize - 4];
                    socket.read_exact(&mut message).await.unwrap();
                    // it asks for TLS first: no
                    if message == 80_877_103_u32.to_be_bytes() {
                        socket.write_all(b"N").await.unwrap();
                        continue;
                    }
                    break String::from_utf8_lossy(&message[4..]).into_owned();
                };
                let words: Vec<&str> = text.split('\0').collect();
                let at = words.iter().position(|w| *w == "user").unwrap();
                let user = words[at + 1].to_owned();
                if let Some((_, next)) = rotations.iter().find(|(from, _)| *from == user) {
                    std::fs::write(file, next).unwrap();
                }
                let fields = format!("SFATAL\0VFATAL\0C28P01\0Mpassword authentication failed for user \"{user}\"\0\0");
                seen.lock().unwrap().push(user);
                let mut answer = vec![b'E'];
                answer.extend((fields.len() as u32 + 4).to_be_bytes());
                answer.extend(fields.as_bytes());
                let _ = socket.write_all(&answer).await;
            });
        }
    });
    (port, came)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_database_that_refuses_the_password() {
    let g = Gateway::start().await;
    let user = g.dir.join("secrets/PG_USER");
    let (port, came) = refusing_postgres(vec![("one", "two"), ("two", "three")], user.clone()).await;
    std::fs::write(&user, "one").unwrap();
    let file = g.dir.join("workspace/shop/lambdaORM.yaml");
    let text = std::fs::read_to_string(&file)
        .unwrap()
        .replace("dialect: SQLjs", "dialect: PostgreSQL")
        .replace(
            "file: \"${SHOP_FILE}\"",
            &format!("host: 127.0.0.1, port: {port}, user: \"${{PG_USER}}\", password: x, database: shop"),
        );
    std::fs::write(&file, text).unwrap();
    // it loads the schema again
    let set = json!({ "set": { "UNUSED": "again" } });
    g.ok(Method::PUT, "/workspaces/shop/variables", set).await;
    came.lock().unwrap().clear();
    std::fs::write(&user, "one").unwrap();
    let execute = async |query: &str, data: Value| {
        let url = format!("http://127.0.0.1:{}/shop/execute", g.http);
        let body = json!({ "query": query, "data": data }).to_string().into_bytes();
        let (status, answer) = g.send("owner", Method::POST, url, body).await;
        (status, String::from_utf8_lossy(&answer).into_owned())
    };
    // a read: with the password that has just been rotated, in the same request
    let (status, answer) = execute("Products.map(p => p.name)", json!({})).await;
    assert_ne!(status, 200);
    let users = came.lock().unwrap().clone();
    assert!(
        users.contains(&"one".to_owned()) && users.contains(&"two".to_owned()),
        "{users:?} {answer}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_configuration_in_a_repository() {
    let g = Gateway::start().await;
    let bare = g.dir.join("repository");
    let repository = json!({ "url": format!("file://{}", bare.display()), "branch": "main", "folder": "gateways/a" });
    assert_eq!(
        g.ok(Method::POST, "/settings/repository/test", repository.clone())
            .await,
        json!({ "ok": true, "branch": false })
    );
    g.ok(Method::PUT, "/settings/repository", repository).await;
    // nothing to pull yet
    assert_eq!(
        g.admin("owner", Method::POST, "/settings/pull", Value::Null).await.0,
        409
    );
    let preview = g.ok(Method::POST, "/settings/push/preview", Value::Null).await;
    assert_eq!(
        (&preview["ahead"], &preview["credentials"]),
        (&json!(false), &json!([])),
        "{preview}"
    );
    let pushed = g
        .ok(Method::POST, "/settings/push", json!({ "message": "first" }))
        .await;
    let files = git(&bare, &["ls-tree", "-r", "--name-only", "main"]);
    assert_eq!(
        files,
        "gateways/a/data-gateway.config.yaml\ngateways/a/schemas/shop/lambdaORM.yaml"
    );
    assert_eq!(
        git(&bare, &["log", "-1", "--format=%H %an %s", "main"]),
        format!("{} owner first", pushed["commit"].as_str().unwrap())
    );
    assert_eq!(
        g.ok(Method::POST, "/settings/push", json!({})).await["commit"],
        Value::Null
    );

    // somebody changes the shop, adds a schema and a README
    let work = g.dir.join("work");
    git(
        &g.dir,
        &[
            "clone",
            "--quiet",
            "--branch",
            "main",
            &bare.to_string_lossy(),
            &work.to_string_lossy(),
        ],
    );
    let shop = work.join("gateways/a/schemas/shop/lambdaORM.yaml");
    std::fs::write(
        &shop,
        std::fs::read_to_string(&shop)
            .unwrap()
            .replace("name: name }", "name: name }, { name: price, type: decimal }"),
    )
    .unwrap();
    std::fs::create_dir_all(work.join("gateways/a/schemas/depot")).unwrap();
    let depot = schema(&g.dir)
        .replace("${SHOP_FILE}", "depot.sqlite")
        .replace("/state", "/state2");
    std::fs::write(work.join("gateways/a/schemas/depot/lambdaORM.yaml"), depot).unwrap();
    std::fs::write(work.join("gateways/a/README.md"), "of the people").unwrap();
    git(&work, &["add", "--all"]);
    git(
        &work,
        &[
            "-c",
            "user.name=ana",
            "-c",
            "user.email=ana@localhost",
            "commit",
            "--quiet",
            "-m",
            "second",
        ],
    );
    git(&work, &["push", "--quiet", "origin", "HEAD:main"]);

    // what this gateway doesn't have isn't lost by a push
    assert_eq!(
        g.ok(Method::POST, "/settings/push/preview", Value::Null).await["ahead"],
        true
    );
    assert_eq!(g.admin("owner", Method::POST, "/settings/push", json!({})).await.0, 409);
    let preview = g.ok(Method::POST, "/settings/pull", Value::Null).await;
    assert_eq!(
        (&preview["newSchemas"], &preview["problems"]),
        (&json!(["depot"]), &json!([])),
        "{preview}"
    );
    assert_eq!(preview["changes"].as_array().unwrap().len(), 2, "{preview}");
    assert!(!g.dir.join("workspace/depot").exists());
    let id = preview["id"].as_str().unwrap();
    assert_eq!(
        g.admin("storer", Method::POST, &format!("/settings/apply/{id}"), Value::Null)
            .await
            .0,
        403
    );
    let applied = g.ok(Method::POST, &format!("/settings/apply/{id}"), Value::Null).await;
    assert!(
        applied["schemas"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s["status"] == "ready"),
        "{applied}"
    );
    assert!(Path::new(applied["kept"].as_str().unwrap()).exists());
    let url = format!("http://127.0.0.1:{}/depot/health", g.http);
    assert_eq!(reqwest::get(url).await.unwrap().status(), 200);
    assert_eq!(
        g.admin("owner", Method::POST, &format!("/settings/apply/{id}"), Value::Null)
            .await
            .0,
        404
    );

    // and the README stays in the next push; a credential written in a file doesn't go
    let file = g.dir.join("workspace/shop/lambdaORM.yaml");
    let good = std::fs::read_to_string(&file).unwrap();
    std::fs::write(
        &file,
        good.replace("file: \"${SHOP_FILE}\"", "file: x, password: hunter2"),
    )
    .unwrap();
    let (status, answer) = g.admin("owner", Method::POST, "/settings/push", json!({})).await;
    assert_eq!(status, 422, "{answer}");
    assert!(answer.to_string().contains("password") && !answer.to_string().contains("hunter2"));
    std::fs::write(&file, good + "# more\n").unwrap();
    g.ok(Method::POST, "/settings/push", json!({})).await;
    assert!(git(&bare, &["ls-tree", "-r", "--name-only", "main"]).contains("gateways/a/README.md"));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_configuration_in_a_zip() {
    let g = Gateway::start().await;
    let url = |path: &str| format!("http://127.0.0.1:{}/admin/settings/{path}", g.management);
    let (status, zip) = g.send("owner", Method::GET, url("download"), Vec::new()).await;
    assert!(status == 200 && zip.starts_with(b"PK"));
    assert!(!String::from_utf8_lossy(&zip).contains(".env"));
    let upload = |body: Vec<u8>| async {
        let (status, answer) = g.send("owner", Method::POST, url("upload"), body).await;
        (status, serde_json::from_slice::<Value>(&answer).unwrap())
    };
    let (status, same) = upload(zip.clone()).await;
    assert_eq!((status, &same["changes"]), (200, &json!([])), "{same}");

    // the configuration alone: written, and what waits for the next start is said
    let changed = g
        .config()
        .replace("[ { name: daily", "[ { name: weekly, path: w }, { name: daily")
        + "mcp: { workWrites: true }\n";
    let changed = changed.replace("[ {{ name", "[ { name");
    let (_, preview) = upload(changed.clone().into_bytes()).await;
    assert_eq!(preview["changes"][0]["path"], "data-gateway.config.yaml", "{preview}");
    assert_eq!(preview["untouchedSchemas"], json!(["shop"]));
    let applied = g
        .ok(
            Method::POST,
            &format!("/settings/apply/{}", preview["id"].as_str().unwrap()),
            Value::Null,
        )
        .await;
    assert_eq!(applied["restart"], json!(["mcp"]), "{applied}");
    assert_eq!(g.config(), changed);
    let storages = g.ok(Method::GET, "/storages", Value::Null).await;
    assert_eq!(storages["storages"][0]["storage"]["paths"].as_array().unwrap().len(), 2);

    // one the gateway wouldn't start with: nothing changes
    for wrong in [
        "transports: { http: { port: nine } }\n".to_owned(),
        changed.replace("path: a/daily", "path: ../x"),
    ] {
        let (_, preview) = upload(wrong.into_bytes()).await;
        let (status, answer) = g
            .admin(
                "owner",
                Method::POST,
                &format!("/settings/apply/{}", preview["id"].as_str().unwrap()),
                Value::Null,
            )
            .await;
        assert_eq!(status, 422, "{answer}");
        assert_eq!(g.config(), changed);
    }
    assert_eq!(upload(b"PK nothing".to_vec()).await.0, 400);

    // the text, with the version it was read with
    let read = g.ok(Method::GET, "/settings/config", Value::Null).await;
    let text = format!("{}# edited\n", read["text"].as_str().unwrap());
    let stale = json!({ "text": text, "version": "x" });
    assert_eq!(g.admin("owner", Method::PUT, "/settings/config", stale).await.0, 412);
    g.ok(
        Method::PUT,
        "/settings/config",
        json!({ "text": text, "version": read["version"] }),
    )
    .await;
    assert!(g.config().ends_with("# edited\n"));
}
