#![allow(clippy::large_futures)]
//! The variables of the gateway in a vault (docs/SETTINGS.md), end to end: against one that answers as HashiCorp's does.

mod common;

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::{HeaderMap, Method, StatusCode, Uri};
use serde_json::{Value, json};

use common::{all_open, free_port};

const KEY: &str = "owner-key-0123456789";

struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// `secret/gw`, for who enters with the AppRole `gateway` or the token `of-ana`
#[derive(Clone)]
struct FakeVault {
    data: Arc<Mutex<Value>>,
    /// the token of the last login; and how many there were
    login: Arc<Mutex<(String, u32)>>,
}

impl FakeVault {
    async fn serve(data: Value) -> (Self, String) {
        let own = FakeVault {
            data: Arc::new(Mutex::new(data)),
            login: Arc::default(),
        };
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let vault = own.clone();
        let answer = move |method: Method, uri: Uri, headers: HeaderMap, body: axum::body::Bytes| {
            let vault = vault.clone();
            async move {
                let (status, body) = vault.answer(&method, uri.path(), &headers, &body);
                (status, axum::Json(body))
            }
        };
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().fallback(answer)).await });
        (own, url)
    }

    fn answer(&self, method: &Method, path: &str, headers: &HeaderMap, body: &[u8]) -> (StatusCode, Value) {
        let refused = (StatusCode::FORBIDDEN, json!({ "errors": ["permission denied"] }));
        let mut login = self.login.lock().unwrap();
        if *method == Method::POST && path == "/v1/auth/approle/login" {
            let body: Value = serde_json::from_slice(body).unwrap();
            if body != json!({ "role_id": "gateway", "secret_id": "of-the-role" }) {
                return (
                    StatusCode::BAD_REQUEST,
                    json!({ "errors": ["invalid role or secret ID"] }),
                );
            }
            login.1 += 1;
            login.0 = format!("session-{}", login.1);
            return (
                StatusCode::OK,
                json!({ "auth": { "client_token": login.0, "lease_duration": 3600 } }),
            );
        }
        let token = headers.get("x-vault-token").and_then(|t| t.to_str().ok()).unwrap_or("");
        if token.is_empty() || (token != "of-ana" && token != login.0) {
            return refused;
        }
        match path {
            "/v1/secret/data/gw" => {
                let created = "2026-12-31T10:00:00Z";
                let data = self.data.lock().unwrap().clone();
                (
                    StatusCode::OK,
                    json!({ "data": { "data": data, "metadata": { "created_time": created } } }),
                )
            }
            "/v1/auth/token/renew-self" => (StatusCode::OK, json!({})),
            _ => (StatusCode::NOT_FOUND, json!({ "errors": [] })),
        }
    }
}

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

impl Lab {
    /// A gateway whose schema and whose user need variables
    fn new() -> Self {
        let lab = Lab {
            dir: std::env::temp_dir().join(format!("dgw-vault-{}", uuid::Uuid::new_v4().simple())),
            http: free_port(),
            management: free_port(),
        };
        let place = lab.dir.join("repository/schemas/shop");
        std::fs::create_dir_all(&place).unwrap();
        let dir = lab.dir.display();
        std::fs::write(
            place.join("lambdaORM.yaml"),
            format!(
                "domain:
  entities:
    - {{ name: Products, primaryKey: [ id ], properties: [ {{ name: id, type: integer, required: true }} ] }}
infrastructure:
  paths: {{ state: {dir}/state }}
  mappings: [ {{ name: main }} ]
  sources: [ {{ name: main, dialect: SQLjs, mapping: main, connection: {{ file: $SHOP_FILE }} }} ]
  stages: [ {{ name: default, sources: [ {{ name: main }} ] }} ]
"
            ),
        )
        .unwrap();
        lab.write_config("");
        lab
    }

    fn write_config(&self, more: &str) {
        let text = format!(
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
        );
        std::fs::write(self.dir.join("repository/data-gateway.config.yaml"), text).unwrap();
    }

    fn variables(&self) -> Value {
        json!({ "OWNER_KEY": KEY, "SHOP_FILE": self.dir.join("shop.sqlite").to_string_lossy() })
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.dir.join("gateway.log")).unwrap_or_default()
    }

    /// It starts from the repository, a directory that only the variables of the vault say where it is
    fn spawn(&self, environment: &[(&str, &str)]) -> Running {
        let log = std::fs::File::create(self.dir.join("gateway.log")).unwrap();
        Running(
            Command::new(env!("CARGO_BIN_EXE_data-gateway"))
                .env(
                    "DATA_GATEWAY_CONFIG_PATH",
                    self.dir.join("gateway/config/data-gateway.config.yaml"),
                )
                .env("DATA_GATEWAY_REPOSITORY_TYPE", "directory")
                .env("DATA_GATEWAY_REPOSITORY_PATH", self.dir.join("repository"))
                .env_remove("OWNER_KEY")
                .envs(environment.iter().copied())
                .stdout(log.try_clone().unwrap())
                .stderr(Stdio::from(log))
                .spawn()
                .unwrap(),
        )
    }

    async fn start(&self, environment: &[(&str, &str)]) -> Running {
        let mut running = self.spawn(environment);
        let until = Instant::now() + Duration::from_secs(30);
        while !all_open(&[self.http, self.management]) {
            let ended = running.0.try_wait().unwrap();
            assert!(ended.is_none() && Instant::now() < until, "{}", self.log());
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        running
    }

    async fn send(&self, method: Method, path: &str, body: Value) -> (u16, Value) {
        let base = format!("http://127.0.0.1:{}", self.management);
        let client = reqwest::Client::new();
        let session = client.post(format!("{base}/sessions")).header("X-Api-Key", KEY);
        let session: Value = session.send().await.unwrap().json().await.unwrap();
        let request = client
            .request(method, format!("{base}/admin/settings{path}"))
            .header("X-Api-Key", KEY)
            .header("X-Data-Gateway-Session", session["token"].as_str().unwrap_or_default())
            .json(&body);
        let answer = request.send().await.unwrap();
        (answer.status().as_u16(), answer.json().await.unwrap_or_default())
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_vault_of_the_environment_gives_every_variable() {
    let lab = Lab::new();
    // also the one the repository needs
    lab.write_config("repository: { type: directory, path: $NOT_USED }\n");
    let mut data = lab.variables();
    data["CONFIG_FOLDER"] = "x".into();
    let (vault, url) = FakeVault::serve(data).await;
    let environment = [
        ("DATA_GATEWAY_VAULT_URL", url.as_str()),
        ("DATA_GATEWAY_VAULT_PATH", "gw"),
        ("DATA_GATEWAY_VAULT_AUTH", "approle"),
        ("DATA_GATEWAY_VAULT_ROLE_ID", "gateway"),
        ("DATA_GATEWAY_VAULT_SECRET_ID", "of-the-role"),
        ("DATA_GATEWAY_VAULT_REFRESH", "5s"),
        // the one of the vault wins
        ("SHOP_FILE", "/nowhere/shop.sqlite"),
    ];
    let running = lab.start(&environment).await;
    let (_, read) = lab.send(Method::GET, "/variables", Value::Null).await;
    let from = |name: &str| {
        let list = read["variables"].as_array().unwrap();
        list.iter().find(|v| v["name"] == name).unwrap()["from"].clone()
    };
    assert_eq!(
        (from("OWNER_KEY"), from("SHOP_FILE")),
        (json!("vault"), json!("vault")),
        "{read}"
    );
    assert_eq!(read["unused"], json!(["CONFIG_FOLDER"]));
    let (_, own) = lab.send(Method::GET, "/vault", Value::Null).await;
    assert_eq!(
        (
            &own["environment"],
            &own["state"]["variables"],
            &own["vault"]["secretId"]
        ),
        (&json!(true), &json!(3), &json!("$DATA_GATEWAY_VAULT_SECRET_ID")),
        "{own}"
    );
    assert!(!own.to_string().contains("of-the-role"), "{own}");
    let (status, _) = lab.send(Method::PUT, "/vault", json!({})).await;
    assert_eq!(status, 409);

    // one that is rotated loads the schema again; its token was ended meanwhile, and it enters again
    vault.login.lock().unwrap().0 = "ended".into();
    vault.data.lock().unwrap()["SHOP_FILE"] = lab.dir.join("other.sqlite").to_string_lossy().into();
    let until = Instant::now() + Duration::from_secs(20);
    while !lab.log().contains("the deployment changed SHOP_FILE") {
        assert!(Instant::now() < until, "{}", lab.log());
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(vault.login.lock().unwrap().1, 2);
    assert!(!lab.log().contains("of-the-role") && !lab.log().contains(KEY));
    drop(running);
}

#[tokio::test(flavor = "multi_thread")]
async fn without_its_vault_it_does_not_start() {
    let lab = Lab::new();
    let (_vault, url) = FakeVault::serve(lab.variables()).await;
    let mut environment = [
        ("DATA_GATEWAY_VAULT_URL", url.as_str()),
        ("DATA_GATEWAY_VAULT_PATH", "gw"),
        ("DATA_GATEWAY_VAULT_TOKEN", "hunter2"),
    ];
    let mut refused = lab.spawn(&environment);
    assert!(!refused.0.wait().unwrap().success());
    assert!(
        lab.log().contains("refuses its credential") && !lab.log().contains("hunter2"),
        "{}",
        lab.log()
    );
    environment[1].1 = "other";
    environment[2].1 = "of-ana";
    let mut empty = lab.spawn(&environment);
    assert!(!empty.0.wait().unwrap().success());
    assert!(lab.log().contains("there is nothing in that path"), "{}", lab.log());
    // one that doesn't answer is asked again
    environment[0].1 = "http://127.0.0.1:1";
    let _waiting = lab.spawn(&environment);
    let until = Instant::now() + Duration::from_secs(10);
    while !lab.log().contains("asked again in 2 s") {
        assert!(Instant::now() < until, "{}", lab.log());
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_vault_of_the_configuration() {
    let lab = Lab::new();
    let (_vault, url) = FakeVault::serve(lab.variables()).await;
    // the repository says which vault it is, and the environment has only its credential
    let own = json!({ "type": "hashicorp", "url": url, "path": "gw", "token": "$VAULT_TOKEN" });
    lab.write_config(&format!("vault: {own}\n"));
    let running = lab.start(&[("VAULT_TOKEN", "of-ana")]).await;
    let (_, read) = lab.send(Method::GET, "/vault", Value::Null).await;
    assert_eq!((&read["vault"], &read["environment"]), (&own, &json!(false)), "{read}");
    // the test says the names; without the vault nothing has a value, so it isn't removed; a wrong one neither set
    let (_, tested) = lab.send(Method::POST, "/vault/test", own.clone()).await;
    assert_eq!(tested, json!({ "ok": true, "variables": ["OWNER_KEY", "SHOP_FILE"] }));
    let mut wrong = own.clone();
    wrong["token"] = "$NOT_THERE_FOR_SURE".into();
    let (_, tested) = lab.send(Method::POST, "/vault/test", wrong.clone()).await;
    assert!(
        tested["error"].as_str().unwrap().contains("not in the vault"),
        "{tested}"
    );
    let (status, _) = lab.send(Method::PUT, "/vault", wrong).await;
    assert_eq!(status, 422);
    let (status, removed) = lab.send(Method::DELETE, "/vault", Value::Null).await;
    assert_eq!(status, 409, "{removed}");
    assert!(
        removed["message"].as_str().unwrap().contains("OWNER_KEY, SHOP_FILE"),
        "{removed}"
    );
    let (_, read) = lab.send(Method::GET, "/vault", Value::Null).await;
    assert_eq!(
        (&read["vault"], &read["state"]["variables"]),
        (&own, &json!(2)),
        "{read}"
    );
    drop(running);
}

// ─── the vaults of the clouds ───────────────────────────────────────────────

/// AWS Secrets Manager, Azure Key Vault and Google Secret Manager, with the identity each one gives to its machines. What
/// was asked, to see what isn't asked twice
#[derive(Clone)]
struct Cloud {
    variables: Value,
    asked: Arc<Mutex<Vec<String>>>,
}

impl Cloud {
    async fn serve(variables: Value) -> (Self, String) {
        let cloud = Cloud {
            variables,
            asked: Arc::default(),
        };
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let (own, base) = (cloud.clone(), url.clone());
        let answer = move |uri: Uri, headers: HeaderMap, body: axum::body::Bytes| {
            let answer = own.answer(&base, &uri, &headers, &String::from_utf8_lossy(&body));
            async move { answer }
        };
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().fallback(answer)).await });
        (cloud, url)
    }

    fn answer(&self, base: &str, uri: &Uri, headers: &HeaderMap, body: &str) -> (StatusCode, String) {
        use base64::Engine;
        let path = uri.path();
        self.asked.lock().unwrap().push(path.to_owned());
        let header = |name: &str| headers.get(name).and_then(|h| h.to_str().ok()).unwrap_or("");
        let refused = (StatusCode::UNAUTHORIZED, String::new());
        let ok = |value: Value| (StatusCode::OK, value.to_string());
        let token = |value: &str| ok(json!({ "access_token": value, "expires_in": "3600" }));
        let names: Vec<&String> = self.variables.as_object().unwrap().keys().collect();
        match path {
            // the identities
            "/latest/api/token" => return (StatusCode::OK, "imds".into()),
            "/latest/meta-data/iam/security-credentials/" if header("x-aws-ec2-metadata-token") == "imds" => {
                return (StatusCode::OK, "gateway-role".into());
            }
            "/latest/meta-data/iam/security-credentials/gateway-role" => {
                return ok(json!({ "AccessKeyId": "AK", "SecretAccessKey": "SK", "Token": "of-the-role" }));
            }
            "/metadata/identity/oauth2/token" if header("metadata") == "true" => return token("azure"),
            "/acme/oauth2/v2.0/token" if body.contains("client_secret=of-the-app") => return token("azure"),
            "/computeMetadata/v1/instance/service-accounts/default/token" if header("metadata-flavor") == "Google" => {
                return token("google");
            }
            _ => {}
        }
        if header("x-amz-target") == "secretsmanager.GetSecretValue" {
            let signed = header("authorization");
            let is_signed = signed.starts_with("AWS4-HMAC-SHA256 Credential=AK/")
                && signed.contains("/eu-west-1/secretsmanager/aws4_request")
                && header("x-amz-security-token") == "of-the-role";
            return if is_signed && body == r#"{"SecretId":"gw/production"}"# {
                ok(json!({ "SecretString": self.variables.to_string(), "CreatedDate": 1_767_225_600.5 }))
            } else {
                (
                    StatusCode::BAD_REQUEST,
                    json!({ "__type": "AccessDeniedException" }).to_string(),
                )
            };
        }
        if let Some(name) = path.strip_prefix("/secrets") {
            if header("authorization") != "Bearer azure" {
                return refused;
            }
            let own = |name: &str| format!("gw-{}", name.replace('_', "-"));
            if name.is_empty() {
                // a page for each secret, and one of another gateway
                let at: usize = uri
                    .query()
                    .unwrap()
                    .split("page=")
                    .nth(1)
                    .map_or(0, |p| p.parse().unwrap());
                let name = names.get(at).map_or("other-KEY".to_owned(), |n| own(n));
                let next = (at < names.len()).then(|| format!("{base}/secrets?page={}", at + 1));
                return ok(json!({ "value": [ { "id": format!("{base}/secrets/{name}"),
                    "attributes": { "enabled": true, "updated": 1_767_225_600 } } ], "nextLink": next }));
            }
            let found = names.iter().find(|n| own(n) == name[1..]).unwrap();
            return ok(json!({ "value": self.variables[*found], "attributes": { "updated": 1_767_225_600 } }));
        }
        if let Some(name) = path.strip_prefix("/v1/projects/acme/secrets") {
            if header("authorization") != "Bearer google" {
                return refused;
            }
            if name.is_empty() {
                let secrets: Vec<Value> = names
                    .iter()
                    .map(|n| json!({ "name": format!("projects/1/secrets/{n}") }))
                    .collect();
                return ok(json!({ "secrets": secrets }));
            }
            let name = name[1..].strip_suffix("/versions/latest:access").unwrap();
            let value = match name {
                // every variable in one secret, by lines
                "all" => names
                    .iter()
                    .map(|n| format!("{n}={}\n", self.variables[*n].as_str().unwrap()))
                    .collect(),
                name => self.variables[name].as_str().unwrap().to_owned(),
            };
            let data = base64::engine::general_purpose::STANDARD.encode(value);
            return ok(json!({ "payload": { "data": data } }));
        }
        (StatusCode::NOT_FOUND, String::new())
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_vaults_of_the_clouds_with_the_identity_of_the_machine() {
    let lab = Lab::new();
    let (cloud, url) = Cloud::serve(lab.variables()).await;
    let host = url.strip_prefix("http://").unwrap();
    // no credential at all in the deployment
    let machine = [
        ("AWS_EC2_METADATA_SERVICE_ENDPOINT", url.as_str()),
        ("AZURE_POD_IDENTITY_AUTHORITY_HOST", url.as_str()),
        ("AZURE_AUTHORITY_HOST", url.as_str()),
        ("GCE_METADATA_HOST", host),
        ("DATA_GATEWAY_VAULT_AUTH", "identity"),
        ("DATA_GATEWAY_VAULT_REFRESH", "5s"),
    ];
    let aws = [
        ("DATA_GATEWAY_VAULT_TYPE", "aws-secrets-manager"),
        ("DATA_GATEWAY_VAULT_REGION", "eu-west-1"),
        ("DATA_GATEWAY_VAULT_PATH", "gw/production"),
        ("DATA_GATEWAY_VAULT_ENDPOINT", url.as_str()),
    ];
    let running = lab.start(&[&machine[..], &aws[..]].concat()).await;
    let (_, own) = lab.send(Method::GET, "/vault", Value::Null).await;
    assert_eq!(own["state"]["variables"], 2, "{own}");

    // the others, tested from this one: they are given as the tab does
    let azure = json!({ "type": "azure-key-vault", "url": url, "prefix": "gw-", "auth": "identity" });
    let google = json!({ "type": "google-secret-manager", "project": "acme", "endpoint": url, "auth": "identity" });
    let mut one_secret = google.clone();
    one_secret["path"] = "all".into();
    for given in [&azure, &google, &one_secret] {
        let (_, tested) = lab.send(Method::POST, "/vault/test", given.clone()).await;
        assert_eq!(
            tested,
            json!({ "ok": true, "variables": ["OWNER_KEY", "SHOP_FILE"] }),
            "{given}"
        );
    }
    // the identity isn't given to who isn't the cloud
    let mut elsewhere = azure.clone();
    elsewhere["url"] = "https://vault.evil.com".into();
    let (_, tested) = lab.send(Method::POST, "/vault/test", elsewhere).await;
    assert!(
        tested["error"].as_str().unwrap().contains("not of the cloud"),
        "{tested}"
    );
    drop(running);

    // Azure with an application, that is read again without asking for the secrets that didn't change
    let azure = [
        ("DATA_GATEWAY_VAULT_TYPE", "azure-key-vault"),
        ("DATA_GATEWAY_VAULT_URL", url.as_str()),
        ("DATA_GATEWAY_VAULT_PREFIX", "gw-"),
        ("DATA_GATEWAY_VAULT_AUTH", "credential"),
        ("DATA_GATEWAY_VAULT_TENANT_ID", "acme"),
        ("DATA_GATEWAY_VAULT_CLIENT_ID", "gateway"),
        // a variable that says another one
        ("DATA_GATEWAY_VAULT_CLIENT_SECRET", "$APP_SECRET"),
        ("APP_SECRET", "of-the-app"),
    ];
    cloud.asked.lock().unwrap().clear();
    let running = lab.start(&[&machine[..], &azure[..]].concat()).await;
    tokio::time::sleep(Duration::from_millis(6500)).await;
    let asked = cloud.asked.lock().unwrap().clone();
    let times = |path: &str| asked.iter().filter(|p| *p == path).count();
    assert_eq!(
        (times("/secrets/gw-OWNER-KEY"), times("/acme/oauth2/v2.0/token")),
        (1, 1),
        "{asked:?}"
    );
    assert!(times("/secrets") >= 6, "{asked:?}");
    drop(running);
}
