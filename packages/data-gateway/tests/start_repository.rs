#![allow(clippy::large_futures)]
//! A gateway that starts from the configuration of a repository of git (docs/SETTINGS.md), end to end.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use common::{all_open, free_port};

struct Lab {
    dir: PathBuf,
    http: u16,
    management: u16,
}

impl Drop for Lab {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .args(["-c", "user.name=ana", "-c", "user.email=ana@localhost"])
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
}

impl Lab {
    /// A repository with the configuration in `gateways/shop`, and a gateway without files
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("dgw-start-{}", uuid::Uuid::new_v4().simple()));
        let lab = Lab {
            dir,
            http: free_port(),
            management: free_port(),
        };
        std::fs::create_dir_all(lab.dir.join("repository")).unwrap();
        git(&lab.dir.join("repository"), &["init", "--quiet", "--bare"]);
        let schema = lab.work().join("schemas/shop");
        std::fs::create_dir_all(&schema).unwrap();
        git(&lab.dir.join("work"), &["init", "--quiet"]);
        let dir = lab.dir.display();
        std::fs::write(
            schema.join("lambdaORM.yaml"),
            format!(
                "domain:
  entities:
    - {{ name: Products, primaryKey: [ id ], properties: [ {{ name: id, type: integer, required: true }} ] }}
infrastructure:
  paths: {{ state: {dir}/state }}
  mappings: [ {{ name: main }} ]
  sources: [ {{ name: main, dialect: SQLjs, mapping: main, connection: {{ file: \"{dir}/shop.sqlite\" }} }} ]
  stages: [ {{ name: default, sources: [ {{ name: main }} ] }} ]
"
            ),
        )
        .unwrap();
        lab.write_config("");
        lab.push();
        lab
    }

    /// The folder of the gateway in the clone of who writes the repository
    fn work(&self) -> PathBuf {
        self.dir.join("work/gateways/shop")
    }

    fn file(&self) -> PathBuf {
        self.dir.join("gateway/config/data-gateway.config.yaml")
    }

    fn config(&self, more: &str) -> String {
        format!(
            "orm: {{ workspacePath: {}/gateway/workspace, schemas: [ {{ path: shop }} ] }}
transports: {{ http: {{ port: {} }}, management: {{ port: {} }} }}
authorization:
  roles: {{ admin: {{ actions: [ '*' ] }} }}
  users: {{ owner: {{ roles: [ admin, shop.default.owner ], keys: [ {{ name: owner, value: $OWNER_KEY }} ] }} }}
authentication: {{ methods: [ {{ adapter: local, type: apikey, header: X-Api-Key }} ] }}
{more}",
            self.dir.display(),
            self.http,
            self.management
        )
    }

    fn write_config(&self, more: &str) {
        std::fs::write(self.work().join("data-gateway.config.yaml"), self.config(more)).unwrap();
    }

    fn url(&self) -> String {
        format!("file://{}", self.dir.join("repository").display())
    }

    fn push(&self) {
        let work = self.dir.join("work");
        git(&work, &["add", "--all"]);
        git(&work, &["commit", "--quiet", "-m", "a change"]);
        git(&work, &["push", "--quiet", &self.url(), "HEAD:main"]);
    }

    fn spawn(&self, environment: &[(&str, &str)]) -> Running {
        let log = std::fs::File::create(self.dir.join("gateway.log")).unwrap();
        Running(
            Command::new(env!("CARGO_BIN_EXE_data-gateway"))
                .env("DATA_GATEWAY_CONFIG_PATH", self.file())
                .env("OWNER_KEY", "owner-key-0123456789")
                .envs(environment.iter().copied())
                .stdout(log.try_clone().unwrap())
                .stderr(Stdio::from(log))
                .spawn()
                .unwrap(),
        )
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.dir.join("gateway.log")).unwrap_or_default()
    }

    /// Starts it, and waits until it serves the shop
    async fn start(&self, environment: &[(&str, &str)]) -> Running {
        let mut running = self.spawn(environment);
        let until = Instant::now() + Duration::from_secs(30);
        loop {
            if let Ok(r) = reqwest::get(format!("http://127.0.0.1:{}/shop/health", self.http)).await
                && r.status().is_success()
                && all_open(&[self.management])
            {
                return running;
            }
            let ended = running.0.try_wait().unwrap();
            assert!(
                ended.is_none() && Instant::now() < until,
                "the gateway didn't start: {}",
                self.log()
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    async fn send(&self, method: reqwest::Method, path: &str, body: Value) -> (u16, Value) {
        let base = format!("http://127.0.0.1:{}", self.management);
        let client = reqwest::Client::new();
        let key = "owner-key-0123456789";
        let session = client
            .post(format!("{base}/sessions"))
            .header("X-Api-Key", key)
            .send()
            .await
            .unwrap();
        let session: Value = serde_json::from_str(&session.text().await.unwrap()).unwrap();
        let response = client
            .request(method, format!("{base}/admin/settings{path}"))
            .header("X-Api-Key", key)
            .header("X-Data-Gateway-Session", session["token"].as_str().unwrap_or_default())
            .header("Content-Type", "application/json")
            .body(if body.is_null() {
                String::new()
            } else {
                body.to_string()
            })
            .send()
            .await
            .unwrap();
        let status = response.status().as_u16();
        (
            status,
            serde_json::from_str(&response.text().await.unwrap()).unwrap_or_default(),
        )
    }

    /// Where the configuration came from
    async fn started(&self) -> Value {
        let (status, body) = self.send(reqwest::Method::GET, "", Value::Null).await;
        assert_eq!(status, 200, "{body}");
        body["repository"]["started"].clone()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn it_starts_from_the_repository_of_its_environment() {
    let lab = Lab::new();
    let url = lab.url();
    let environment = [
        ("DATA_GATEWAY_REPOSITORY_URL", url.as_str()),
        ("DATA_GATEWAY_REPOSITORY_FOLDER", "gateways/shop"),
    ];
    // without a file: everything comes from the repository
    assert!(!lab.file().exists());
    let running = lab.start(&environment).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    assert!(lab.dir.join("gateway/workspace/shop/lambdaORM.yaml").exists());
    let (_, read) = lab.send(reqwest::Method::GET, "/repository", Value::Null).await;
    assert_eq!(
        (&read["environment"], &read["repository"]["folder"]),
        (&json!(true), &json!("gateways/shop"))
    );
    // the deployment gives it: it isn't changed here
    let put = lab
        .send(reqwest::Method::PUT, "/repository", json!({ "url": url }))
        .await;
    assert_eq!(put.0, 409, "{}", put.1);
    // the test says what there is in the folder
    for (folder, config, schemas) in [
        ("gateways/shop", true, json!(["shop"])),
        ("gateways/other", false, json!([])),
    ] {
        let (_, found) = lab
            .send(
                reqwest::Method::POST,
                "/repository/test",
                json!({ "url": url, "folder": folder }),
            )
            .await;
        assert_eq!(
            found,
            json!({ "ok": true, "branch": true, "config": config, "schemas": schemas })
        );
    }
    drop(running);

    // what is pushed is there at the next start
    lab.write_config("# second\n");
    lab.push();
    let running = lab.start(&environment).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    assert!(std::fs::read_to_string(lab.file()).unwrap().contains("# second"));
    drop(running);
}

#[tokio::test(flavor = "multi_thread")]
async fn it_starts_with_its_copy_when_the_repository_is_of_no_use() {
    let lab = Lab::new();
    let url = lab.url();
    let environment = [
        ("DATA_GATEWAY_REPOSITORY_URL", url.as_str()),
        ("DATA_GATEWAY_REPOSITORY_FOLDER", "gateways/shop"),
    ];
    drop(lab.start(&environment).await);

    // a configuration it wouldn't start with: the last good one, and nothing is written
    let good = std::fs::read_to_string(lab.file()).unwrap();
    std::fs::write(
        lab.work().join("data-gateway.config.yaml"),
        good.replace("path: shop", "path: nobody"),
    )
    .unwrap();
    lab.push();
    let running = lab.start(&environment).await;
    let started = lab.started().await;
    assert_eq!(started["from"], "copy", "{started}");
    assert!(started["reason"].as_str().unwrap().contains("nobody"), "{started}");
    assert_eq!(std::fs::read_to_string(lab.file()).unwrap(), good);
    drop(running);

    // what was changed here and not pushed isn't lost
    lab.write_config("# third\n");
    lab.push();
    std::fs::write(lab.file(), lab.config("# mine\n")).unwrap();
    let running = lab.start(&environment).await;
    let started = lab.started().await;
    assert!(
        started["reason"].as_str().unwrap_or_default().contains("push them"),
        "{started}"
    );
    assert!(std::fs::read_to_string(lab.file()).unwrap().contains("# mine"));
    drop(running);

    // the repository doesn't answer: the copy; without one, it says why and ends
    std::fs::rename(lab.dir.join("repository"), lab.dir.join("away")).unwrap();
    let running = lab.start(&environment).await;
    assert_eq!(lab.started().await["from"], "copy");
    drop(running);
    std::fs::remove_dir_all(lab.dir.join("gateway")).unwrap();
    let mut running = lab.spawn(&environment);
    assert!(!running.0.wait().unwrap().success());
    assert!(
        lab.log().contains("the configuration of the repository"),
        "{}",
        lab.log()
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn it_starts_from_the_repository_of_its_file() {
    let lab = Lab::new();
    std::fs::create_dir_all(lab.file().parent().unwrap()).unwrap();
    let shop = lab.dir.join("gateway/workspace/shop");
    std::fs::create_dir_all(&shop).unwrap();
    std::fs::copy(
        lab.work().join("schemas/shop/lambdaORM.yaml"),
        shop.join("lambdaORM.yaml"),
    )
    .unwrap();
    let repository = |on: bool| {
        format!(
            "repository: {{ url: \"{}\", folder: gateways/shop, loadOnStart: {on} }}\n",
            lab.url()
        )
    };

    // one that doesn't say it starts as always
    std::fs::write(lab.file(), lab.config(&repository(false))).unwrap();
    let running = lab.start(&[]).await;
    assert_eq!(lab.started().await, Value::Null);
    drop(running);

    // the first time, what there is here isn't in the repository: it is not replaced
    std::fs::write(lab.file(), lab.config(&repository(true))).unwrap();
    let running = lab.start(&[]).await;
    assert_eq!(lab.started().await["from"], "copy");
    let (status, pushed) = lab
        .send(reqwest::Method::POST, "/push", json!({ "replace": true }))
        .await;
    assert_eq!(status, 200, "{pushed}");
    drop(running);
    let running = lab.start(&[]).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    drop(running);

    // from then on it follows it
    let work = lab.dir.join("work");
    git(&work, &["fetch", "--quiet", &lab.url(), "main"]);
    git(&work, &["reset", "--quiet", "--hard", "FETCH_HEAD"]);
    lab.write_config(&(repository(true) + "# followed\n"));
    lab.push();
    let running = lab.start(&[]).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    assert!(std::fs::read_to_string(lab.file()).unwrap().contains("# followed"));
    drop(running);
}

/// A Spring Cloud Config server with the files of a folder: as text it puts its values in the variables, as the real one
async fn spring_server(root: PathBuf) -> String {
    use axum::http::{HeaderMap, StatusCode, Uri};
    let serve = move |uri: Uri, headers: HeaderMap| {
        let root = root.clone();
        async move {
            // ana:secret
            if headers
                .get("authorization")
                .is_none_or(|a| a != "Basic YW5hOnNlY3JldA==")
            {
                return (StatusCode::UNAUTHORIZED, Vec::new());
            }
            let Some(path) = uri.path().strip_prefix("/gateway/production/feature(_)a/") else {
                return (StatusCode::NOT_FOUND, Vec::new());
            };
            let Ok(content) = std::fs::read(root.join(path.replace("%20", " "))) else {
                return (StatusCode::NOT_FOUND, Vec::new());
            };
            if headers.get("accept").is_some_and(|a| a == "application/octet-stream") {
                return (StatusCode::OK, content);
            }
            let text = String::from_utf8_lossy(&content).replace("$OWNER_KEY", "of-the-server");
            (StatusCode::OK, text.into_bytes())
        }
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, axum::Router::new().fallback(serve)).await });
    url
}

#[tokio::test(flavor = "multi_thread")]
async fn it_starts_from_spring_cloud_config() {
    let lab = Lab::new();
    let url = spring_server(lab.dir.join("work")).await;
    let projects = lab.work().join("schemas/shop/workbench/projects");
    std::fs::create_dir_all(&projects).unwrap();
    std::fs::write(projects.join("1 Sales.yaml"), "name: Sales\n").unwrap();
    let environment = [
        ("DATA_GATEWAY_REPOSITORY_TYPE", "spring-cloud-config"),
        ("DATA_GATEWAY_REPOSITORY_URL", url.as_str()),
        ("DATA_GATEWAY_REPOSITORY_APPLICATION", "gateway"),
        ("DATA_GATEWAY_REPOSITORY_PROFILE", "production"),
        ("DATA_GATEWAY_REPOSITORY_LABEL", "feature/a"),
        ("DATA_GATEWAY_REPOSITORY_FOLDER", "gateways/shop"),
        ("DATA_GATEWAY_REPOSITORY_USERNAME", "ana"),
        ("DATA_GATEWAY_REPOSITORY_PASSWORD", "secret"),
    ];
    // without the index, the configuration and the schemas it names
    let running = lab.start(&environment).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    let sales = lab.dir.join("gateway/workspace/shop/workbench/projects/1 Sales.yaml");
    assert!(!sales.exists());
    assert!(std::fs::read_to_string(lab.file()).unwrap().contains("$OWNER_KEY"));
    let (status, refused) = lab.send(reqwest::Method::POST, "/push", json!({})).await;
    assert_eq!(status, 409, "{refused}");
    assert!(refused["message"].as_str().unwrap().contains("only read"), "{refused}");
    drop(running);
    // with it, every file
    std::fs::write(
        lab.work().join("data-gateway.files.json"),
        json!({ "files": ["data-gateway.config.yaml", "schemas/shop/lambdaORM.yaml", "schemas/shop/workbench/projects/1 Sales.yaml"] }).to_string(),
    )
    .unwrap();
    let running = lab.start(&environment).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    assert_eq!(std::fs::read_to_string(&sales).unwrap(), "name: Sales\n");
    drop(running);
    // a credential it refuses: its copy
    let mut wrong = environment;
    wrong[7].1 = "other";
    let running = lab.start(&wrong).await;
    let started = lab.started().await;
    assert!(
        started["reason"].as_str().unwrap_or_default().contains("credential"),
        "{started}"
    );
    drop(running);
}

#[tokio::test(flavor = "multi_thread")]
async fn it_starts_from_a_directory_compressed_and_encrypted() {
    let lab = Lab::new();
    let place = lab.work();
    let path = place.to_string_lossy().into_owned();
    std::fs::write(place.join("schemas/README.md"), "of the people").unwrap();
    let plain = [
        ("DATA_GATEWAY_REPOSITORY_TYPE", "directory"),
        ("DATA_GATEWAY_REPOSITORY_PATH", path.as_str()),
    ];
    let running = lab.start(&plain).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    let (_, key) = lab.send(reqwest::Method::POST, "/repository/key", Value::Null).await;
    let key = key["key"].as_str().unwrap().to_owned();
    drop(running);

    // it is asked to be compressed and encrypted: a push without other changes does it
    let sealed = [
        plain[0],
        plain[1],
        ("DATA_GATEWAY_REPOSITORY_COMPRESS", "true"),
        ("DATA_GATEWAY_REPOSITORY_ENCRYPT", "true"),
        ("DATA_GATEWAY_REPOSITORY_ENCRYPTION_KEY", key.as_str()),
    ];
    let running = lab.start(&sealed).await;
    let (_, written) = lab.send(reqwest::Method::GET, "/repository", Value::Null).await;
    assert!(!written.to_string().contains(&key), "{written}");
    let (_, preview) = lab.send(reqwest::Method::POST, "/push/preview", Value::Null).await;
    assert_eq!(
        (&preview["changes"], &preview["rewrites"]),
        (&json!([]), &json!(true)),
        "{preview}"
    );
    let (status, pushed) = lab.send(reqwest::Method::POST, "/push", json!({})).await;
    assert_eq!(status, 200, "{pushed}");
    assert!(pushed["commit"].is_string(), "{pushed}");
    let (_, again) = lab.send(reqwest::Method::POST, "/push", json!({})).await;
    assert_eq!(again["commit"], Value::Null);
    assert!(place.join("schemas/shop/lambdaORM.yaml.zst.age").exists());
    assert!(!place.join("schemas/shop/lambdaORM.yaml").exists());
    assert!(!place.join("data-gateway.config.yaml").exists());
    assert!(place.join("schemas/README.md").exists());
    drop(running);

    // a gateway without files starts from them; without the key, it doesn't
    std::fs::remove_dir_all(lab.dir.join("gateway")).unwrap();
    let mut running = lab.spawn(&plain);
    assert!(!running.0.wait().unwrap().success());
    assert!(lab.log().contains("encryptionKey"), "{}", lab.log());
    let running = lab.start(&sealed).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    drop(running);
}
