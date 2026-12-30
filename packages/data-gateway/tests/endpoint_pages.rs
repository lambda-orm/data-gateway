//! What each transport answers at its root: a page to a browser, what it always answered to the rest; and what
//! `GET /transports` tells of it.

mod common;

use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use common::{all_open, free_port};
use serde_json::Value;

const BROWSER: &str = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

struct Gateway {
    dir: std::path::PathBuf,
    child: Child,
}

impl Drop for Gateway {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

async fn get(port: u16, path: &str, accept: &str) -> (u16, String, String) {
    let response = reqwest::Client::new()
        .get(format!("http://127.0.0.1:{port}{path}"))
        .header("accept", accept)
        .send()
        .await
        .unwrap();
    let kind = response
        .headers()
        .get("content-type")
        .map_or_else(String::new, |v| v.to_str().unwrap().to_owned());
    (response.status().as_u16(), kind, response.text().await.unwrap())
}

#[tokio::test]
async fn the_root_of_each_transport() {
    let dir = std::env::temp_dir().join(format!("dg-pages-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("workspace/docs")).unwrap();
    let schema = serde_json::json!({
        "domain": { "entities": [{ "name": "Items", "primaryKey": ["id"], "properties": [{ "name": "id", "type": "integer" }] }] },
        "infrastructure": {
            "mappings": [{ "name": "main" }],
            "sources": [{ "name": "main", "dialect": "SQLjs", "mapping": "main",
                          "connection": { "file": dir.join("docs.sqlite").to_string_lossy() } }],
            "stages": [{ "name": "default", "sources": [{ "name": "main" }] }]
        }
    });
    std::fs::write(
        dir.join("workspace/docs/lambdaORM.yaml"),
        serde_yaml_ng::to_string(&schema).unwrap(),
    )
    .unwrap();
    let ports: Vec<u16> = (0..5).map(|_| free_port()).collect();
    let [http, socket, mcp, mcp_socket, management] = ports[..] else {
        unreachable!()
    };
    let config = format!(
        "orm: {{ workspacePath: {}, schemas: [{{ path: docs }}] }}\nauthentication: {{ adapter: local, type: apikey, header: X-Lab }}\n\
         transports:\n  http: {{ port: {http}, basePath: /data, publicUrl: 'https://api.test/data/' }}\n\
         \x20 webSocket: {{ port: {socket}, publicUrl: 'https://ws.test' }}\n  mcpHttp: {{ port: {mcp} }}\n\
         \x20 mcpWebSocket: {{ port: {mcp_socket}, basePath: /agents }}\n  management: {{ port: {management} }}\n",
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
    let mut gateway = Gateway { dir, child };
    let until = Instant::now() + Duration::from_secs(30);
    while !all_open(&ports) {
        assert!(
            Instant::now() < until && gateway.child.try_wait().unwrap().is_none(),
            "the gateway didn't start: {}",
            std::fs::read_to_string(gateway.dir.join("gateway.log")).unwrap_or_default()
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    // Swagger, whose document is next to it
    let (status, kind, body) = get(http, "/data/", BROWSER).await;
    assert_eq!((status, kind.as_str()), (200, "text/html; charset=utf-8"));
    assert!(body.contains("DOCUMENT = 'openapi.json'"), "{body}");
    assert!(
        get(http, "/data", BROWSER)
            .await
            .2
            .contains("DOCUMENT = '/data/openapi.json'")
    );
    // the pages of its own, each with its transport and the credential it takes
    for (port, path, transport) in [
        (socket, "/", "webSocket"),
        (mcp, "/", "mcpHttp"),
        (mcp_socket, "/agents/", "mcpWebSocket"),
    ] {
        let (status, kind, body) = get(port, path, BROWSER).await;
        assert_eq!(
            (status, kind.as_str()),
            (200, "text/html; charset=utf-8"),
            "{transport}"
        );
        assert!(body.contains(&format!("\"transport\":\"{transport}\"")), "{transport}");
        assert!(body.contains("\"path\":\"docs\""), "{transport}");
    }
    assert!(get(socket, "/", BROWSER).await.2.contains("\"header\":\"X-Lab\""));

    // who is not a browser, as ever; management has no page
    assert_eq!(get(http, "/data/", "*/*").await.0, 404);
    assert_eq!(get(socket, "/", "*/*").await.0, 426);
    assert_eq!(get(mcp_socket, "/agents/", "*/*").await.0, 426);
    let (status, kind, _) = get(mcp, "/", "*/*").await;
    assert_eq!((status, kind.as_str()), (200, "application/json; charset=utf-8"));
    assert_eq!(get(management, "/", BROWSER).await.0, 404);

    let transports: Value = serde_json::from_str(&get(management, "/transports", "*/*").await.2).unwrap();
    let of = |name: &str| {
        transports
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["name"] == name)
            .unwrap()
    };
    assert_eq!(of("http")["publicUrl"], "https://api.test/data");
    assert_eq!(of("webSocket")["publicUrl"], "wss://ws.test");
    assert!(of("mcpHttp").get("publicUrl").is_none());
    assert!(transports.as_array().unwrap().iter().all(|t| t["page"] == "/"));
}
