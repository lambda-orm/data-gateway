#![allow(clippy::large_futures)]
//! The configuration in the places whose files are listed, end to end: SFTP against a server of SSH with a folder of the
//! disk, and Azure Blob and Google Cloud Storage against one that answers as their API does.

mod common;

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::{HeaderMap, Method, StatusCode, Uri};
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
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

type Environment = Vec<(&'static str, String)>;

impl Lab {
    /// A gateway with its configuration in its disk
    fn new() -> Self {
        let lab = Lab {
            dir: std::env::temp_dir().join(format!("dgw-places-{}", uuid::Uuid::new_v4().simple())),
            http: free_port(),
            management: free_port(),
        };
        let dir = lab.dir.display();
        let schema = lab.dir.join("gateway/workspace/shop");
        std::fs::create_dir_all(schema.join("workbench/projects")).unwrap();
        std::fs::create_dir_all(lab.dir.join("gateway/config")).unwrap();
        std::fs::write(schema.join("workbench/projects/1 Sales & more.yaml"), "name: Sales\n").unwrap();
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
        std::fs::write(
            lab.file(),
            format!(
                "orm: {{ workspacePath: {dir}/gateway/workspace, schemas: [ {{ path: shop }} ] }}
transports: {{ http: {{ port: {} }}, management: {{ port: {} }} }}
authorization:
  roles: {{ admin: {{ actions: [ '*' ] }} }}
  users: {{ owner: {{ roles: [ admin, shop.default.owner ], keys: [ {{ name: owner, value: $OWNER_KEY }} ] }} }}
authentication: {{ methods: [ {{ adapter: local, type: apikey, header: X-Api-Key }} ] }}
",
                lab.http, lab.management
            ),
        )
        .unwrap();
        lab
    }

    fn file(&self) -> PathBuf {
        self.dir.join("gateway/config/data-gateway.config.yaml")
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.dir.join("gateway.log")).unwrap_or_default()
    }

    async fn start(&self, environment: &Environment) -> Running {
        let log = std::fs::File::create(self.dir.join("gateway.log")).unwrap();
        let mut running = Running(
            Command::new(env!("CARGO_BIN_EXE_data-gateway"))
                .env("DATA_GATEWAY_CONFIG_PATH", self.file())
                .env("OWNER_KEY", KEY)
                .env("DATA_GATEWAY_REPOSITORY_FOLDER", "gateways/shop")
                .envs(environment.iter().map(|(k, v)| (k, v)))
                .stdout(log.try_clone().unwrap())
                .stderr(Stdio::from(log))
                .spawn()
                .unwrap(),
        );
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

    async fn push(&self) -> Value {
        let (status, pushed) = self.send(Method::POST, "/push", json!({})).await;
        assert_eq!(status, 200, "{pushed}");
        pushed
    }

    async fn started(&self) -> Value {
        self.send(Method::GET, "", Value::Null).await.1["repository"]["started"].clone()
    }

    /// Pushes to a place, changes it, and starts another gateway, without files, from it
    async fn goes_and_comes(&self, environment: &Environment) {
        let running = self.start(environment).await;
        // there was nothing: it goes on with its own
        assert!(self.started().await["reason"].is_string());
        assert!(self.push().await["commit"].is_string());
        assert_eq!(self.push().await["commit"], Value::Null);
        let projects = self.dir.join("gateway/workspace/shop/workbench/projects");
        std::fs::remove_file(projects.join("1 Sales & more.yaml")).unwrap();
        std::fs::write(projects.join("2 Purchasing.yaml"), "name: Purchasing\n").unwrap();
        let changes = self.push().await["changes"].clone();
        assert_eq!(changes.as_array().unwrap().len(), 2, "{changes}");
        drop(running);
        std::fs::remove_dir_all(self.dir.join("gateway")).unwrap();
        let running = self.start(environment).await;
        assert_eq!(self.started().await, json!({ "from": "repository" }), "{}", self.log());
        assert!(!projects.join("1 Sales & more.yaml").exists());
        assert_eq!(
            std::fs::read_to_string(projects.join("2 Purchasing.yaml")).unwrap(),
            "name: Purchasing\n"
        );
        drop(running);
    }
}

fn environment(of: &[(&'static str, &str)]) -> Environment {
    of.iter().map(|(k, v)| (*k, (*v).to_owned())).collect()
}

// ─── Azure and Google ───────────────────────────────────────────────────────

#[derive(Clone, Default)]
struct Blobs {
    files: Arc<Mutex<BTreeMap<String, Vec<u8>>>>,
    /// the public key of the service account of Google
    account: Arc<Vec<u8>>,
}

fn decoded(text: &str) -> String {
    let mut out = Vec::new();
    let mut bytes = text.bytes();
    while let Some(b) = bytes.next() {
        if b == b'%' {
            let hex = [bytes.next().unwrap(), bytes.next().unwrap()];
            out.push(u8::from_str_radix(std::str::from_utf8(&hex).unwrap(), 16).unwrap());
        } else {
            out.push(b);
        }
    }
    String::from_utf8(out).unwrap()
}

impl Blobs {
    async fn serve(self) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let answer = move |method: Method, uri: Uri, headers: HeaderMap, body: axum::body::Bytes| {
            let own = self.clone();
            async move { own.answer(&method, &uri, &headers, &body) }
        };
        tokio::spawn(async move { axum::serve(listener, axum::Router::new().fallback(answer)).await });
        url
    }

    /// A page of two names, and where the next one starts
    fn page(&self, prefix: &str, from: Option<&String>) -> (Vec<(String, usize)>, Option<String>) {
        let files = self.files.lock().unwrap();
        let mut names = files
            .iter()
            .filter(|(name, _)| name.starts_with(prefix) && from.is_none_or(|f| *name >= f))
            .map(|(name, content)| (name.clone(), content.len()));
        let page = names.by_ref().take(2).collect();
        (page, names.next().map(|(name, _)| name))
    }

    fn answer(&self, method: &Method, uri: &Uri, headers: &HeaderMap, body: &[u8]) -> (StatusCode, Vec<u8>) {
        let query: HashMap<String, String> = uri
            .query()
            .unwrap_or_default()
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(k, v)| (k.to_owned(), decoded(v)))
            .collect();
        let of = |name: &str| query.get(name).cloned().unwrap_or_default();
        let authorization = headers.get("authorization").and_then(|a| a.to_str().ok()).unwrap_or("");
        if uri.path() == "/token" {
            return self.token(&String::from_utf8_lossy(body));
        }
        if let Some(path) = uri.path().strip_prefix("/azure/conf") {
            let signed = authorization.starts_with("SharedKey acme:") && headers.contains_key("x-ms-date");
            if !signed && of("sig") != "a+b/c=" {
                return (StatusCode::FORBIDDEN, Vec::new());
            }
            if path.is_empty() {
                let (page, next) = self.page(&of("prefix"), query.get("marker"));
                let blobs: String = page
                    .iter()
                    .map(|(name, size)| {
                        let name = name.replace('&', "&amp;");
                        format!("<Blob><Name>{name}</Name><Properties><Content-Length>{size}</Content-Length></Properties></Blob>")
                    })
                    .collect();
                let next = next.unwrap_or_default().replace('&', "&amp;");
                let xml = format!(
                    "<EnumerationResults><Blobs>{blobs}</Blobs><NextMarker>{next}</NextMarker></EnumerationResults>"
                );
                return (StatusCode::OK, xml.into_bytes());
            }
            return self.file(method, &decoded(&path[1..]), body);
        }
        if authorization != "Bearer of-an-hour" {
            return (StatusCode::UNAUTHORIZED, Vec::new());
        }
        if uri.path() == "/upload/storage/v1/b/conf/o" {
            return self.file(&Method::PUT, &of("name"), body);
        }
        match uri.path().strip_prefix("/storage/v1/b/conf/o") {
            Some("") => {
                let (page, next) = self.page(&of("prefix"), query.get("pageToken"));
                let items: Vec<Value> = page
                    .iter()
                    .map(|(name, size)| json!({ "name": name, "size": size.to_string() }))
                    .collect();
                let mut list = json!({ "items": items });
                if let Some(next) = next {
                    list["nextPageToken"] = next.into();
                }
                (StatusCode::OK, list.to_string().into_bytes())
            }
            Some(name) => self.file(method, &decoded(&name[1..]), body),
            None => (StatusCode::NOT_FOUND, Vec::new()),
        }
    }

    fn file(&self, method: &Method, name: &str, body: &[u8]) -> (StatusCode, Vec<u8>) {
        let mut files = self.files.lock().unwrap();
        let there = files.get(name).cloned();
        if *method == Method::PUT {
            files.insert(name.to_owned(), body.to_vec());
            return (StatusCode::CREATED, Vec::new());
        }
        if *method == Method::DELETE {
            files.remove(name);
        }
        there.map_or((StatusCode::NOT_FOUND, Vec::new()), |content| (StatusCode::OK, content))
    }

    /// A token for who signs with the key of the service account
    fn token(&self, body: &str) -> (StatusCode, Vec<u8>) {
        let assertion = body.split("assertion=").nth(1).unwrap();
        let (unsigned, signature) = assertion.rsplit_once('.').unwrap();
        let claims = URL_SAFE_NO_PAD.decode(unsigned.split_once('.').unwrap().1).unwrap();
        let claims: Value = serde_json::from_slice(&claims).unwrap();
        let key = ring::signature::UnparsedPublicKey::new(&ring::signature::RSA_PKCS1_2048_8192_SHA256, &*self.account);
        let signed = key.verify(unsigned.as_bytes(), &URL_SAFE_NO_PAD.decode(signature).unwrap());
        if signed.is_err() || claims["iss"] != "gateway@acme.iam.gserviceaccount.com" {
            return (StatusCode::UNAUTHORIZED, Vec::new());
        }
        (StatusCode::OK, br#"{ "access_token": "of-an-hour" }"#.to_vec())
    }

    fn names(&self) -> Vec<String> {
        self.files.lock().unwrap().keys().cloned().collect()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn azure_blob_keeps_it() {
    let blobs = Blobs::default();
    let endpoint = format!("{}/azure", blobs.clone().serve().await);
    let common = [
        ("DATA_GATEWAY_REPOSITORY_TYPE", "azure-blob"),
        ("DATA_GATEWAY_REPOSITORY_ACCOUNT", "acme"),
        ("DATA_GATEWAY_REPOSITORY_CONTAINER", "conf"),
        ("DATA_GATEWAY_REPOSITORY_ENDPOINT", endpoint.as_str()),
    ];
    let key = STANDARD.encode("the key of the account");
    let mut with_key = environment(&common);
    with_key.push(("DATA_GATEWAY_REPOSITORY_ACCOUNT_KEY", key));
    Lab::new().goes_and_comes(&with_key).await;
    assert_eq!(
        blobs.names(),
        [
            "gateways/shop/data-gateway.config.yaml",
            "gateways/shop/schemas/shop/lambdaORM.yaml",
            "gateways/shop/schemas/shop/workbench/projects/2 Purchasing.yaml"
        ]
    );
    // with a token, compressed; one that is refused says so and not which one it is
    blobs.files.lock().unwrap().clear();
    let mut with_sas = environment(&common);
    with_sas.push(("DATA_GATEWAY_REPOSITORY_SAS_TOKEN", "?sp=rwdl&sig=a%2Bb%2Fc%3D".into()));
    with_sas.push(("DATA_GATEWAY_REPOSITORY_COMPRESS", "true".into()));
    let lab = Lab::new();
    lab.goes_and_comes(&with_sas).await;
    assert!(blobs.names().iter().all(|name| name.ends_with(".yaml.zst")));
    with_sas[4].1 = "sp=rwdl&sig=hunter2".into();
    let running = lab.start(&with_sas).await;
    let reason = lab.started().await["reason"].to_string();
    assert!(
        reason.contains("refuses its credential") && !reason.contains("hunter2"),
        "{reason}"
    );
    drop(running);
}

#[tokio::test(flavor = "multi_thread")]
async fn google_cloud_storage_keeps_it() {
    let pem = Command::new("openssl")
        .args([
            "genpkey",
            "-quiet",
            "-algorithm",
            "RSA",
            "-pkeyopt",
            "rsa_keygen_bits:2048",
        ])
        .output()
        .unwrap();
    assert!(pem.status.success(), "{}", String::from_utf8_lossy(&pem.stderr));
    let pem = String::from_utf8(pem.stdout).unwrap();
    let der: String = pem.lines().filter(|l| !l.starts_with("---")).collect();
    let pair = ring::signature::RsaKeyPair::from_pkcs8(&STANDARD.decode(der).unwrap()).unwrap();
    let blobs = Blobs {
        account: Arc::new(pair.public().as_ref().to_vec()),
        ..Blobs::default()
    };
    let endpoint = blobs.clone().serve().await;
    let key = json!({ "type": "service_account", "client_email": "gateway@acme.iam.gserviceaccount.com",
        "private_key_id": "k1", "private_key": pem, "token_uri": format!("{endpoint}/token") });
    let mut given = environment(&[
        ("DATA_GATEWAY_REPOSITORY_TYPE", "google-cloud-storage"),
        ("DATA_GATEWAY_REPOSITORY_BUCKET", "conf"),
        ("DATA_GATEWAY_REPOSITORY_ENDPOINT", endpoint.as_str()),
    ]);
    given.push(("DATA_GATEWAY_REPOSITORY_SERVICE_ACCOUNT_KEY", key.to_string()));
    // the index somebody left there goes on being of its files
    let index = "gateways/shop/data-gateway.files.json";
    blobs.files.lock().unwrap().insert(index.into(), b"{}".to_vec());
    Lab::new().goes_and_comes(&given).await;
    assert_eq!(blobs.names().len(), 4, "{:?}", blobs.names());
    let index: Value = serde_json::from_slice(&blobs.files.lock().unwrap()[index]).unwrap();
    assert_eq!(index["files"].as_array().unwrap().len(), 3, "{index}");
}

// ─── SFTP ───────────────────────────────────────────────────────────────────

mod ssh {
    use std::collections::HashMap;
    use std::io::{Read, Seek, SeekFrom, Write};
    use std::path::PathBuf;
    use std::sync::Arc;

    use russh::keys::{Algorithm, HashAlg, PrivateKey, PublicKey};
    use russh::server::{Auth, ChannelOpenHandle, Msg, Session, VerifiedPublicKey};
    use russh::{Channel, ChannelId};
    use russh_sftp::protocol::{
        Attrs, Data, File, FileAttributes, Handle, Name, OpenFlags, SftpHandle, SftpString, Status, StatusCode,
    };

    /// A server with a folder of the disk: it takes a password, or a key. Its fingerprint and its port
    pub async fn serve(root: PathBuf, client: PublicKey) -> (String, u16) {
        let key = PrivateKey::random(&mut russh::keys::key::safe_rng(), Algorithm::Ed25519).unwrap();
        let fingerprint = key.public_key().fingerprint(HashAlg::Sha256).to_string();
        let mut config = russh::server::Config::default();
        config.keys = vec![key];
        config.auth_rejection_time = std::time::Duration::from_millis(10);
        let config = Arc::new(config);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let one = One {
                    root: root.clone(),
                    client: client.clone(),
                    channels: HashMap::new(),
                };
                let config = Arc::clone(&config);
                tokio::spawn(async move {
                    if let Ok(session) = russh::server::run_stream(config, stream, one).await {
                        let _ = session.await;
                    }
                });
            }
        });
        (fingerprint, port)
    }

    struct One {
        root: PathBuf,
        client: PublicKey,
        channels: HashMap<ChannelId, Channel<Msg>>,
    }

    impl russh::server::Handler for One {
        type Error = russh::Error;

        async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, Self::Error> {
            Ok(if (user, password) == ("ana", "secret") {
                Auth::Accept
            } else {
                Auth::reject()
            })
        }

        async fn auth_publickey(&mut self, user: &str, key: VerifiedPublicKey<'_>) -> Result<Auth, Self::Error> {
            Ok(
                if user == "ana" && key.public_key.key_data() == self.client.key_data() {
                    Auth::Accept
                } else {
                    Auth::reject()
                },
            )
        }

        async fn channel_open_session(
            &mut self,
            channel: Channel<Msg>,
            reply: ChannelOpenHandle,
            _session: &mut Session,
        ) -> Result<(), Self::Error> {
            self.channels.insert(channel.id(), channel);
            reply.accept().await;
            Ok(())
        }

        async fn subsystem_request(
            &mut self,
            id: ChannelId,
            _name: &str,
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            let channel = self.channels.remove(&id).unwrap();
            session.channel_success(id)?;
            let disk = Disk {
                root: self.root.clone(),
                read: Vec::new(),
            };
            russh_sftp::server::run(channel.into_stream(), disk).await;
            Ok(())
        }
    }

    struct Disk {
        root: PathBuf,
        /// the folders that were already read
        read: Vec<PathBuf>,
    }

    fn ok(id: u32) -> Result<Status, StatusCode> {
        Ok(Status {
            id,
            status_code: StatusCode::Ok,
            error_message: String::new(),
            language_tag: String::new(),
        })
    }

    #[allow(clippy::needless_pass_by_value)]
    fn wrong(e: std::io::Error) -> StatusCode {
        match e.kind() {
            std::io::ErrorKind::NotFound => StatusCode::NoSuchFile,
            _ => StatusCode::Failure,
        }
    }

    impl Disk {
        fn at(&self, path: impl AsRef<[u8]>) -> PathBuf {
            self.root.join(std::str::from_utf8(path.as_ref()).unwrap())
        }
    }

    /// The handles are the paths
    impl russh_sftp::server::Handler for Disk {
        type Error = StatusCode;

        fn unimplemented(&self) -> Self::Error {
            StatusCode::OpUnsupported
        }

        async fn open(
            &mut self,
            id: u32,
            filename: SftpString,
            flags: OpenFlags,
            _attrs: FileAttributes,
        ) -> Result<Handle, Self::Error> {
            let path = self.at(&filename);
            if flags.contains(OpenFlags::WRITE) {
                std::fs::write(path, "").map_err(wrong)?;
            } else {
                std::fs::metadata(path).map_err(wrong)?;
            }
            Ok(Handle {
                id,
                handle: filename.into(),
            })
        }

        async fn close(&mut self, id: u32, _handle: SftpHandle) -> Result<Status, Self::Error> {
            ok(id)
        }

        async fn read(&mut self, id: u32, handle: SftpHandle, offset: u64, len: u32) -> Result<Data, Self::Error> {
            let mut file = std::fs::File::open(self.at(handle.as_bytes())).map_err(wrong)?;
            file.seek(SeekFrom::Start(offset)).map_err(wrong)?;
            let mut data = Vec::new();
            file.take(u64::from(len)).read_to_end(&mut data).map_err(wrong)?;
            if data.is_empty() {
                return Err(StatusCode::Eof);
            }
            Ok(Data { id, data })
        }

        async fn write(
            &mut self,
            id: u32,
            handle: SftpHandle,
            offset: u64,
            data: Vec<u8>,
        ) -> Result<Status, Self::Error> {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .open(self.at(handle.as_bytes()))
                .map_err(wrong)?;
            file.seek(SeekFrom::Start(offset)).map_err(wrong)?;
            file.write_all(&data).map_err(wrong)?;
            ok(id)
        }

        async fn stat(&mut self, id: u32, path: SftpString) -> Result<Attrs, Self::Error> {
            let attrs = FileAttributes::from(&std::fs::metadata(self.at(&path)).map_err(wrong)?);
            Ok(Attrs { id, attrs })
        }

        async fn opendir(&mut self, id: u32, path: SftpString) -> Result<Handle, Self::Error> {
            let folder = self.at(&path);
            std::fs::read_dir(&folder).map_err(wrong)?;
            self.read.retain(|read| *read != folder);
            Ok(Handle {
                id,
                handle: path.into(),
            })
        }

        async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Result<Name, Self::Error> {
            let folder = self.at(handle.as_bytes());
            if self.read.contains(&folder) {
                return Err(StatusCode::Eof);
            }
            let mut files = Vec::new();
            for entry in std::fs::read_dir(&folder).map_err(wrong)?.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                files.push(File::new(name, FileAttributes::from(&entry.metadata().map_err(wrong)?)));
            }
            self.read.push(folder);
            Ok(Name { id, files })
        }

        async fn mkdir(&mut self, id: u32, path: SftpString, _attrs: FileAttributes) -> Result<Status, Self::Error> {
            std::fs::create_dir(self.at(&path)).map_err(wrong)?;
            ok(id)
        }

        async fn remove(&mut self, id: u32, path: SftpString) -> Result<Status, Self::Error> {
            std::fs::remove_file(self.at(&path)).map_err(wrong)?;
            ok(id)
        }

        /// as the protocol says: not over one that is there
        async fn rename(&mut self, id: u32, from: SftpString, to: SftpString) -> Result<Status, Self::Error> {
            if self.at(&to).exists() {
                return Err(StatusCode::Failure);
            }
            std::fs::rename(self.at(&from), self.at(&to)).map_err(wrong)?;
            ok(id)
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn sftp_keeps_it() {
    let lab = Lab::new();
    let root = lab.dir.join("server");
    std::fs::create_dir_all(&root).unwrap();
    let key = lab.dir.join("key");
    let made = Command::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "a passphrase", "-f"])
        .arg(&key)
        .status()
        .unwrap();
    assert!(made.success());
    let public = std::fs::read_to_string(lab.dir.join("key.pub")).unwrap();
    let (fingerprint, port) = ssh::serve(root.clone(), public.parse().unwrap()).await;
    let mut given = environment(&[
        ("DATA_GATEWAY_REPOSITORY_TYPE", "sftp"),
        ("DATA_GATEWAY_REPOSITORY_HOST", "127.0.0.1"),
        ("DATA_GATEWAY_REPOSITORY_USER", "ana"),
        ("DATA_GATEWAY_REPOSITORY_PASSWORD", "secret"),
    ]);
    given.push(("DATA_GATEWAY_REPOSITORY_PORT", port.to_string()));
    // without the key of the server it says which one it has, and goes no further
    let running = lab.start(&given).await;
    let reason = lab.started().await["reason"].to_string();
    assert!(reason.contains(&fingerprint), "{reason}");
    drop(running);
    given.push(("DATA_GATEWAY_REPOSITORY_HOST_KEY", "SHA256:of-another".into()));
    let running = lab.start(&given).await;
    let reason = lab.started().await["reason"].to_string();
    assert!(reason.contains("not the one of hostKey"), "{reason}");
    drop(running);
    given.pop();
    given.push(("DATA_GATEWAY_REPOSITORY_HOST_KEY", fingerprint));
    lab.goes_and_comes(&given).await;
    let schema = root.join("gateways/shop/schemas/shop");
    assert!(schema.join("workbench/projects/2 Purchasing.yaml").exists());
    // nothing of what was half written
    let left: Vec<_> = std::fs::read_dir(&schema)
        .unwrap()
        .flatten()
        .map(|e| e.file_name())
        .collect();
    assert_eq!(left.len(), 2, "{left:?}");

    // with a key of SSH, encrypted with its passphrase
    given.retain(|(name, _)| *name != "DATA_GATEWAY_REPOSITORY_PASSWORD");
    given.push((
        "DATA_GATEWAY_REPOSITORY_PRIVATE_KEY",
        std::fs::read_to_string(&key).unwrap(),
    ));
    given.push(("DATA_GATEWAY_REPOSITORY_PASSPHRASE", "a passphrase".into()));
    let running = lab.start(&given).await;
    assert_eq!(lab.started().await, json!({ "from": "repository" }), "{}", lab.log());
    drop(running);
}
