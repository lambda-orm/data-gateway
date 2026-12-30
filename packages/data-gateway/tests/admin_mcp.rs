//! The MCP of management by its three transports: they answer the same, need its session and end with it.

mod common;

use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use common::{all_open, free_port};
use futures::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

const LIMIT: Duration = Duration::from_secs(10);

struct Gateway {
    dir: std::path::PathBuf,
    child: Child,
    port: u16,
}

impl Drop for Gateway {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

impl Gateway {
    async fn start() -> Self {
        let port = free_port();
        let http = free_port();
        let dir = std::env::temp_dir().join(format!("dg-admin-mcp-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("workspace/docs")).unwrap();
        std::fs::write(
            dir.join("workspace/docs/lambdaORM.yaml"),
            format!(
                "domain: {{ entities: [{{ name: Items, primaryKey: [id], properties: [{{ name: id, type: integer }}] }}] }}\n\
                 infrastructure:\n  mappings: [{{ name: main }}]\n  sources: [{{ name: main, dialect: SQLjs, mapping: main, connection: {{ file: {} }} }}]\n  stages: [{{ name: default, sources: [{{ name: main }}] }}]\n",
                dir.join("docs.sqlite").display()
            ),
        )
        .unwrap();
        let config = format!(
            "orm: {{ workspacePath: {}, schemas: [{{ path: docs }}] }}\nauthentication: {{ methods: [ {{ adapter: local, type: apikey, header: X-Api-Key }} ] }}\n\
             authorization: {{ users: {{ root: {{ roles: [ admin ], keys: [ {{ name: root, value: root-key-0123456789 }} ] }} }} }}\n\
             transports: {{ http: {{ port: {http} }}, management: {{ port: {port}, basePath: /manage, maxConnections: 2 }} }}\n",
            dir.join("workspace").display()
        );
        std::fs::write(dir.join("config.yaml"), config).unwrap();
        let log = std::fs::File::create(dir.join("gateway.log")).unwrap();
        let child = Command::new(env!("CARGO_BIN_EXE_data-gateway"))
            .env("DATA_GATEWAY_CONFIG_PATH", dir.join("config.yaml"))
            .stdout(log.try_clone().unwrap())
            .stderr(Stdio::from(log))
            .spawn()
            .unwrap();
        let mut gateway = Gateway { dir, child, port };
        let until = Instant::now() + Duration::from_secs(30);
        while !all_open(&[port]) {
            assert!(
                Instant::now() < until && gateway.child.try_wait().unwrap().is_none(),
                "the gateway didn't start: {}",
                gateway.log()
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        gateway
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.dir.join("gateway.log")).unwrap_or_default()
    }

    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}/manage{path}", self.port)
    }

    async fn login(&self) -> String {
        let response = reqwest::Client::new()
            .post(self.url("/sessions"))
            .header("X-Api-Key", "root-key-0123456789")
            .json(&json!({}))
            .send()
            .await
            .unwrap();
        let body: Value = response.json().await.unwrap();
        body["token"]
            .as_str()
            .unwrap_or_else(|| panic!("no token in {body}: {}", self.log()))
            .to_owned()
    }

    async fn logout(&self, token: &str) {
        let response = reqwest::Client::new()
            .delete(self.url("/sessions/current"))
            .header("X-Data-Gateway-Session", token)
            .send()
            .await
            .unwrap();
        assert!(response.status().is_success());
    }

    async fn post(&self, path: &str, token: &str, body: &Value) -> (u16, Value) {
        let response = reqwest::Client::new()
            .post(self.url(path))
            .header("X-Data-Gateway-Session", token)
            .json(body)
            .send()
            .await
            .unwrap();
        (response.status().as_u16(), response.json().await.unwrap_or(Value::Null))
    }

    fn socket(&self, protocols: Option<String>) -> tokio_tungstenite::tungstenite::handshake::client::Request {
        let mut request = format!("ws://127.0.0.1:{}/manage/admin/mcp", self.port)
            .into_client_request()
            .unwrap();
        if let Some(protocols) = protocols {
            request
                .headers_mut()
                .insert("sec-websocket-protocol", protocols.parse().unwrap());
        }
        request
    }
}

fn ask(id: u32, method: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": {} })
}

/// The next event of a stream: its name and its data
async fn event(stream: &mut reqwest::Response, buffer: &mut String) -> Option<(String, String)> {
    loop {
        if let Some(end) = buffer.find("\n\n") {
            let block: String = buffer.drain(..end + 2).collect();
            let of = |field: &str| block.lines().find_map(|l| l.strip_prefix(field)).map(str::to_owned);
            if let (Some(name), Some(data)) = (of("event: "), of("data: ")) {
                return Some((name, data));
            }
            continue;
        }
        let chunk = tokio::time::timeout(LIMIT, stream.chunk())
            .await
            .expect("an event")
            .ok()??;
        buffer.push_str(std::str::from_utf8(&chunk).unwrap());
    }
}

/// The next message of a socket, but its pings
async fn received<S>(socket: &mut S) -> Message
where
    S: futures::Stream<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + Unpin,
{
    loop {
        let message = tokio::time::timeout(LIMIT, socket.next()).await.expect("a message");
        match message.expect("the socket open").unwrap() {
            Message::Ping(_) => {}
            other => return other,
        }
    }
}

#[tokio::test]
async fn the_three_transports_answer_the_same_and_end_with_the_session() {
    let gateway = Gateway::start().await;
    let token = gateway.login().await;
    let (status, tools) = gateway.post("/admin/mcp", &token, &ask(1, "tools/list")).await;
    assert_eq!(status, 200);
    assert!(!tools["result"]["tools"].as_array().unwrap().is_empty());

    // without a session, or with one that isn't: refused before anything opens
    assert_eq!(gateway.post("/admin/messages", "no", &ask(1, "ping")).await.0, 401);
    assert_eq!(reqwest::get(gateway.url("/admin/sse")).await.unwrap().status(), 401);
    for protocols in [None, Some("lambdaorm, lambdaorm.session.no".to_owned())] {
        let refused = connect_async(gateway.socket(protocols)).await.unwrap_err();
        assert!(refused.to_string().contains("401"), "{refused}");
    }

    // the WebSocket, its session as a browser gives it
    let (mut socket, answer) = connect_async(gateway.socket(Some(format!("lambdaorm, lambdaorm.session.{token}"))))
        .await
        .unwrap();
    assert_eq!(answer.headers()["sec-websocket-protocol"], "lambdaorm");
    socket
        .send(Message::text(ask(1, "tools/list").to_string()))
        .await
        .unwrap();
    let text = received(&mut socket).await;
    assert_eq!(serde_json::from_str::<Value>(text.to_text().unwrap()).unwrap(), tools);
    socket.send(Message::text("{")).await.unwrap();
    let text = received(&mut socket).await;
    assert!(text.to_text().unwrap().contains("-32700"));

    // HTTP+SSE: where to POST, and the answer in the stream
    let response = reqwest::Client::new()
        .get(gateway.url("/admin/sse"))
        .header("X-Data-Gateway-Session", &token)
        .send()
        .await
        .unwrap();
    assert_eq!(response.headers()["content-type"], "text/event-stream");
    let (mut stream, mut buffer) = (response, String::new());
    let (name, messages) = event(&mut stream, &mut buffer).await.unwrap();
    assert_eq!(name, "endpoint");
    let messages = messages
        .strip_prefix("/manage")
        .expect("under the base path")
        .to_owned();
    assert_eq!(gateway.post(&messages, &token, &ask(1, "tools/list")).await.0, 202);
    let (name, data) = event(&mut stream, &mut buffer).await.unwrap();
    assert_eq!(name, "message");
    assert_eq!(serde_json::from_str::<Value>(&data).unwrap(), tools);

    // another session doesn't write in it, and there is no room for a third connection (maxConnections)
    let other = gateway.login().await;
    assert_eq!(gateway.post(&messages, &other, &ask(2, "ping")).await.0, 404);
    let full = connect_async(gateway.socket(Some(format!("lambdaorm, lambdaorm.session.{other}")))).await;
    assert!(full.unwrap_err().to_string().contains("503"));

    // the session ends: so do both, and their room is free again
    gateway.logout(&token).await;
    let close = received(&mut socket).await;
    let Message::Close(Some(frame)) = close else {
        panic!("{close:?}")
    };
    assert_eq!(u16::from(frame.code), 4401);
    assert!(event(&mut stream, &mut buffer).await.is_none());
    drop((socket, stream));
    let until = Instant::now() + LIMIT;
    while connect_async(gateway.socket(Some(format!("lambdaorm, lambdaorm.session.{other}"))))
        .await
        .is_err()
    {
        assert!(Instant::now() < until, "the connections closed still count");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}
