#![allow(clippy::large_futures)]
//! OpenTelemetry of the gateway (L73, L74), end to end: the binary of the gateway, a schema of SQLite and a fake OTLP
//! receiver (http/json) that keeps what reaches /v1/traces, /v1/metrics and /v1/logs. Each test starts a gateway of
//! its own, configured only by the `OTEL_*` variables.

mod common;

use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};

use common::{all_open, free_port};

const TRACEPARENT: &str = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
const TRACE_ID: &str = "4bf92f3577b34da6a3ce929d0e0e4736";
const PARENT_ID: &str = "00f067aa0ba902b7";
/// OTLP/JSON: SPAN_KIND_SERVER, SPAN_KIND_CLIENT
const SERVER: i64 = 2;
const CLIENT: i64 = 3;

/// A fake OTLP receiver: an HTTP server in a thread of its own that keeps each request (its path and its body)
struct Receiver {
    endpoint: String,
    received: Arc<Mutex<Vec<(String, Value)>>>,
}

impl Receiver {
    fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let received: Arc<Mutex<Vec<(String, Value)>>> = Arc::default();
        let sink = Arc::clone(&received);
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).is_err() {
                    continue;
                }
                let path = line.split_whitespace().nth(1).unwrap_or_default().to_owned();
                let mut length = 0;
                loop {
                    let mut header = String::new();
                    if reader.read_line(&mut header).is_err() || header.trim().is_empty() {
                        break;
                    }
                    if let Some((name, value)) = header.split_once(':')
                        && name.trim().eq_ignore_ascii_case("content-length")
                    {
                        length = value.trim().parse().unwrap_or(0);
                    }
                }
                let mut body = vec![0; length];
                let _ = reader.read_exact(&mut body);
                let body = serde_json::from_slice(&body).unwrap_or(Value::Null);
                sink.lock().unwrap().push((path, body));
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                );
            }
        });
        Receiver { endpoint, received }
    }

    fn bodies(&self, path: &str) -> Vec<Value> {
        self.received
            .lock()
            .unwrap()
            .iter()
            .filter(|(p, _)| p == path)
            .map(|(_, b)| b.clone())
            .collect()
    }

    fn count(&self) -> usize {
        self.received.lock().unwrap().len()
    }

    /// Every span received, flat
    fn spans(&self) -> Vec<Value> {
        let mut spans = Vec::new();
        for body in self.bodies("/v1/traces") {
            for rs in body["resourceSpans"].as_array().into_iter().flatten() {
                for ss in rs["scopeSpans"].as_array().into_iter().flatten() {
                    spans.extend(ss["spans"].as_array().into_iter().flatten().cloned());
                }
            }
        }
        spans
    }

    /// The names of the metrics received
    fn metrics(&self) -> Vec<String> {
        let mut names = Vec::new();
        for body in self.bodies("/v1/metrics") {
            for rm in body["resourceMetrics"].as_array().into_iter().flatten() {
                for sm in rm["scopeMetrics"].as_array().into_iter().flatten() {
                    for m in sm["metrics"].as_array().into_iter().flatten() {
                        if let Some(name) = m["name"].as_str() {
                            names.push(name.to_owned());
                        }
                    }
                }
            }
        }
        names
    }

    /// Every log record received, flat
    fn logs(&self) -> Vec<Value> {
        let mut logs = Vec::new();
        for body in self.bodies("/v1/logs") {
            for rl in body["resourceLogs"].as_array().into_iter().flatten() {
                for sl in rl["scopeLogs"].as_array().into_iter().flatten() {
                    logs.extend(sl["logRecords"].as_array().into_iter().flatten().cloned());
                }
            }
        }
        logs
    }

    /// Waits until `found` finds something in what was received
    async fn wait<T>(&self, what: &str, found: impl Fn(&Self) -> Option<T>) -> T {
        let until = Instant::now() + Duration::from_secs(15);
        loop {
            if let Some(value) = found(self) {
                return value;
            }
            assert!(
                Instant::now() < until,
                "{what} never arrived: {:?}",
                self.received.lock().unwrap()
            );
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
}

fn attribute<'a>(span: &'a Value, key: &str) -> Option<&'a Value> {
    span["attributes"]
        .as_array()?
        .iter()
        .find(|a| a["key"] == key)
        .map(|a| &a["value"])
}

fn text<'a>(span: &'a Value, key: &str) -> Option<&'a str> {
    attribute(span, key)?["stringValue"].as_str()
}

/// A gateway of its own: its folder, its ports and its process
struct Gateway {
    dir: PathBuf,
    http: u16,
    ws: u16,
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
    json!({
        "domain": { "entities": [{
            "name": "Notes",
            "primaryKey": ["id"],
            "properties": [
                { "name": "id", "type": "integer", "required": true, "autoIncrement": true },
                { "name": "text", "required": true }
            ]
        }] },
        "infrastructure": {
            "paths": { "state": dir.join("state").to_string_lossy() },
            "mappings": [{ "name": "main" }],
            "sources": [{ "name": "main", "dialect": "SQLjs", "mapping": "main",
                          "connection": { "file": dir.join("notes.sqlite").to_string_lossy() } }],
            "stages": [{ "name": "default", "sources": [{ "name": "main" }] }]
        }
    })
}

impl Gateway {
    /// Starts it with these variables (and none of the `OTEL_*` of who runs the tests)
    async fn start(env: &[(&str, &str)]) -> Self {
        Self::start_with(env, "").await
    }

    /// … and more configuration (YAML at the root); its stdout in `stdout.log` of its folder
    async fn start_with(env: &[(&str, &str)], more: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("dgw-otel-{}", uuid::Uuid::new_v4().simple()));
        let workspace = dir.join("workspace");
        std::fs::create_dir_all(workspace.join("notes")).unwrap();
        let schema = schema(&dir);
        std::fs::write(
            workspace.join("notes/lambdaORM.yaml"),
            serde_yaml_ng::to_string(&schema).unwrap(),
        )
        .unwrap();
        // its tables, with λORM
        let mut orm = lambdaorm::Orm::new();
        orm.init_schema(serde_json::from_value(schema).unwrap()).unwrap();
        Box::pin(orm.start()).await.unwrap();
        Box::pin(orm.push(&lambdaorm::QueryOptions::stage("default")))
            .await
            .unwrap();
        orm.end().await.unwrap();
        let (http, ws, mcp) = (free_port(), free_port(), free_port());
        let config = format!(
            "orm:\n  workspacePath: {}\n  schemas:\n    - path: notes\naudit: {{ enabled: true }}\nscripts: {{ enabled: true }}\n\
             transports:\n  http: {{ port: {http} }}\n  webSocket: {{ port: {ws} }}\n  mcpHttp: {{ port: {mcp} }}\n{more}",
            workspace.display()
        );
        std::fs::write(dir.join("data-gateway.config.yaml"), config).unwrap();
        let mut command = Command::new(env!("CARGO_BIN_EXE_data-gateway"));
        for (key, _) in std::env::vars() {
            if key.starts_with("OTEL_") {
                command.env_remove(key);
            }
        }
        command
            .env("DATA_GATEWAY_CONFIG_PATH", dir.join("data-gateway.config.yaml"))
            .env("OTEL_BSP_SCHEDULE_DELAY", "100")
            .env("OTEL_BLRP_SCHEDULE_DELAY", "100")
            .env("OTEL_METRIC_EXPORT_INTERVAL", "300")
            .envs(env.iter().copied())
            .stdout(std::fs::File::create(dir.join("stdout.log")).unwrap())
            .stderr(Stdio::null());
        let child = command.spawn().unwrap();
        let gateway = Gateway {
            dir,
            http,
            ws,
            mcp,
            child,
        };
        let until = Instant::now() + Duration::from_secs(30);
        loop {
            if let Ok(r) = reqwest::get(gateway.url("/notes/health")).await
                && r.status().is_success()
                && all_open(&[gateway.ws, gateway.mcp])
            {
                break;
            }
            assert!(Instant::now() < until, "the gateway didn't start");
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        gateway
    }

    /// The JSON lines it wrote on stdout
    fn stdout(&self) -> Vec<Value> {
        std::fs::read_to_string(self.dir.join("stdout.log"))
            .unwrap_or_default()
            .lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}{path}", self.http)
    }

    async fn execute(&self, query: &str, traceparent: Option<&str>) -> reqwest::Response {
        let mut request = reqwest::Client::new()
            .post(self.url("/notes/execute"))
            .json(&json!({ "query": query }));
        if let Some(traceparent) = traceparent {
            request = request.header("traceparent", traceparent);
        }
        let response = request.send().await.unwrap();
        assert!(response.status().is_success(), "{query}: {}", response.status());
        response
    }
}

/// The span of λORM's sentence under `lambdaorm.execute` under the gateway's span `server`
fn sentence_under(spans: &[Value], server: &Value) -> Option<Value> {
    let execute = spans
        .iter()
        .find(|s| s["name"] == "lambdaorm.execute" && s["parentSpanId"] == server["spanId"])?;
    spans
        .iter()
        .find(|s| s["kind"] == CLIENT && s["parentSpanId"] == execute["spanId"])
        .cloned()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_with_a_traceparent_is_a_span_under_it_with_lambdaorms_below() {
    let receiver = Receiver::start();
    let gateway = Gateway::start(&[
        ("OTEL_EXPORTER_OTLP_ENDPOINT", &receiver.endpoint),
        ("OTEL_EXPORTER_OTLP_PROTOCOL", "http/json"),
        ("OTEL_SERVICE_NAME", "gateway-under-test"),
        ("OTEL_RESOURCE_ATTRIBUTES", "deployment.environment.name=test"),
    ])
    .await;
    let response = gateway
        .execute("Notes.insert(() => ({ text: 'secret' }))", Some(TRACEPARENT))
        .await;
    // the trace goes on: traceresponse has the trace of the caller and the gateway's span
    let traceresponse = response.headers()["traceresponse"].to_str().unwrap().to_owned();
    assert!(traceresponse.starts_with(&format!("00-{TRACE_ID}-")), "{traceresponse}");
    gateway
        .execute(
            "Notes.filter(p => p.text == 'secret').map(p => p.text)",
            Some(TRACEPARENT),
        )
        .await;

    let spans = receiver
        .wait("the spans of the two requests", |r| {
            // the one of a request ends after those below it: it can come in the next export
            let spans = r.spans();
            let count =
                |found: fn(&str) -> bool| spans.iter().filter(|s| s["name"].as_str().is_some_and(found)).count();
            (count(|n| n == "POST /{schema}/execute") == 2 && count(|n| n.starts_with("SELECT")) == 1).then_some(spans)
        })
        .await;
    let servers: Vec<&Value> = spans.iter().filter(|s| s["name"] == "POST /{schema}/execute").collect();
    assert_eq!(servers.len(), 2, "{spans:#?}");
    for server in &servers {
        assert_eq!(server["kind"], SERVER);
        assert_eq!(server["traceId"].as_str().unwrap().to_lowercase(), TRACE_ID);
        assert_eq!(server["parentSpanId"].as_str().unwrap().to_lowercase(), PARENT_ID);
        assert_eq!(text(server, "http.route"), Some("/{schema}/execute"));
        assert_eq!(text(server, "http.request.method"), Some("POST"));
        assert_eq!(
            attribute(server, "http.response.status_code").unwrap()["intValue"],
            "200"
        );
    }
    assert!(
        traceresponse.contains(servers[0]["spanId"].as_str().unwrap())
            || traceresponse.contains(servers[1]["spanId"].as_str().unwrap())
    );
    // under each: lambdaorm.execute and the sentence, with the attributes of the conventions and without values
    let sentences: Vec<Value> = servers.iter().filter_map(|s| sentence_under(&spans, s)).collect();
    assert_eq!(sentences.len(), 2, "{spans:#?}");
    let select = sentences
        .iter()
        .find(|s| text(s, "db.operation.name") == Some("SELECT"))
        .unwrap();
    assert_eq!(text(select, "db.system.name"), Some("sqlite"));
    assert_eq!(text(select, "db.collection.name"), Some("Notes"));
    assert_eq!(text(select, "db.query.summary"), Some("SELECT Notes"));
    let query_text = text(select, "db.query.text").unwrap();
    assert!(!query_text.contains("secret"), "{query_text}");
    let insert = sentences
        .iter()
        .find(|s| text(s, "db.operation.name") == Some("INSERT"))
        .unwrap();
    assert!(!insert.to_string().contains("secret"), "{insert}");
    // the resource
    let body = &receiver.bodies("/v1/traces")[0];
    let resource = body["resourceSpans"][0]["resource"].to_string();
    assert!(resource.contains("gateway-under-test") && resource.contains("deployment.environment.name"));

    // the metrics by OTLP
    receiver
        .wait("the metrics", |r| {
            let names = r.metrics();
            (names.iter().any(|n| n == "http.server.request.duration")
                && names.iter().any(|n| n == "db.client.operation.duration"))
            .then_some(())
        })
        .await;
    // the audit of the insert as a log record, in its trace
    let audit = receiver
        .wait("the audit", |r| {
            r.logs().into_iter().find(|l| l["eventName"] == "audit")
        })
        .await;
    assert_eq!(audit["traceId"].as_str().unwrap().to_lowercase(), TRACE_ID);
    assert!(audit.to_string().contains("insert"));
    // /metrics in the text of Prometheus, the same names
    let metrics = reqwest::get(gateway.url("/metrics"))
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(
        metrics.contains("http_server_request_duration_seconds_bucket"),
        "{metrics}"
    );
    assert!(
        metrics.contains("db_client_operation_duration_seconds_count"),
        "{metrics}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_of_a_websocket_and_a_call_of_mcp_are_spans_under_their_traceparent() {
    let receiver = Receiver::start();
    let gateway = Gateway::start(&[
        ("OTEL_EXPORTER_OTLP_ENDPOINT", &receiver.endpoint),
        ("OTEL_EXPORTER_OTLP_PROTOCOL", "http/json"),
    ])
    .await;
    // WebSocket: params._meta.traceparent
    let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}/notes", gateway.ws))
        .await
        .unwrap();
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "query.execute",
        "params": { "query": "Notes.map(p => p.text)", "_meta": { "traceparent": TRACEPARENT } } });
    socket
        .send(tokio_tungstenite::tungstenite::Message::Text(
            message.to_string().into(),
        ))
        .await
        .unwrap();
    let answer = socket.next().await.unwrap().unwrap();
    assert!(answer.to_text().unwrap().contains("\"result\""), "{answer}");
    // MCP: tools/call with _meta.traceparent
    let other = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
    let call = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call",
        "params": { "name": "orm_execute", "arguments": { "query": "Notes.map(p => p.id)" },
                    "_meta": { "traceparent": other } } });
    let answer: Value = reqwest::Client::new()
        .post(format!("http://127.0.0.1:{}/notes/mcp", gateway.mcp))
        .header("accept", "application/json, text/event-stream")
        .json(&call)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(answer["result"].is_object(), "{answer}");

    let spans = receiver
        .wait("the spans of the WebSocket and of MCP", |r| {
            let spans = r.spans();
            let ws = spans.iter().find(|s| s["name"] == "query.execute").cloned()?;
            let mcp = spans.iter().find(|s| s["name"] == "tools/call orm_execute").cloned()?;
            (sentence_under(&spans, &ws).is_some() && sentence_under(&spans, &mcp).is_some()).then_some(spans)
        })
        .await;
    let ws = spans.iter().find(|s| s["name"] == "query.execute").unwrap();
    assert_eq!(ws["kind"], SERVER);
    assert_eq!(ws["traceId"].as_str().unwrap().to_lowercase(), TRACE_ID);
    assert_eq!(ws["parentSpanId"].as_str().unwrap().to_lowercase(), PARENT_ID);
    assert_eq!(text(ws, "rpc.system"), Some("jsonrpc"));
    let mcp = spans.iter().find(|s| s["name"] == "tools/call orm_execute").unwrap();
    assert_eq!(
        mcp["traceId"].as_str().unwrap().to_lowercase(),
        "0af7651916cd43dd8448eb211c80319c"
    );
    assert_eq!(mcp["parentSpanId"].as_str().unwrap().to_lowercase(), "b7ad6b7169203331");
    assert_eq!(text(mcp, "gen_ai.tool.name"), Some("orm_execute"));
    assert_eq!(text(mcp, "mcp.method.name"), Some("tools/call"));
}

#[tokio::test(flavor = "multi_thread")]
async fn without_an_endpoint_or_with_the_sdk_disabled_nothing_is_exported() {
    let receiver = Receiver::start();
    // the SDK disabled, with an endpoint
    let disabled = Gateway::start(&[
        ("OTEL_EXPORTER_OTLP_ENDPOINT", &receiver.endpoint),
        ("OTEL_EXPORTER_OTLP_PROTOCOL", "http/json"),
        ("OTEL_SDK_DISABLED", "true"),
    ])
    .await;
    let response = disabled.execute("Notes.map(p => p.text)", Some(TRACEPARENT)).await;
    // the trace still goes on in traceresponse
    assert!(response.headers()["traceresponse"].to_str().unwrap().contains(TRACE_ID));
    let metrics = reqwest::get(disabled.url("/metrics"))
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(metrics.is_empty(), "{metrics}");
    // without an endpoint: nothing goes out, the metrics are read at /metrics
    let without = Gateway::start(&[]).await;
    without.execute("Notes.map(p => p.text)", Some(TRACEPARENT)).await;
    let metrics = reqwest::get(without.url("/metrics"))
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(metrics.contains("http_server_request_duration_seconds"), "{metrics}");
    tokio::time::sleep(Duration::from_millis(1500)).await;
    assert_eq!(receiver.count(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_receiver_that_is_down_doesnt_slow_the_queries() {
    // nothing listens there
    let down = format!("http://127.0.0.1:{}", free_port());
    let measure = |gateway: &Gateway| {
        let url = gateway.url("/notes/execute");
        async move {
            let client = reqwest::Client::new();
            let started = Instant::now();
            for _ in 0..30 {
                let r = client
                    .post(&url)
                    .header("traceparent", TRACEPARENT)
                    .json(&json!({ "query": "Notes.map(p => p.text)" }))
                    .send()
                    .await
                    .unwrap();
                assert!(r.status().is_success());
            }
            started.elapsed()
        }
    };
    let without = Gateway::start(&[("OTEL_SDK_DISABLED", "true")]).await;
    let _ = measure(&without).await;
    let base = measure(&without).await;
    drop(without);
    let with = Gateway::start(&[
        ("OTEL_EXPORTER_OTLP_ENDPOINT", &down),
        ("OTEL_EXPORTER_OTLP_PROTOCOL", "http/protobuf"),
    ])
    .await;
    let _ = measure(&with).await;
    let exporting = measure(&with).await;
    assert!(
        exporting < base * 3 + Duration::from_millis(300),
        "with the receiver down {exporting:?}, without telemetry {base:?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_log_in_the_log_data_model_and_the_audit_on_stdout() {
    let gateway = Gateway::start_with(&[], "logger: { format: json }\n").await;
    gateway
        .execute("Notes.insert(() => ({ text: 'secret' }))", Some(TRACEPARENT))
        .await;
    gateway.execute("Notes.map(p => p.text)", Some(TRACEPARENT)).await;
    let lines = gateway.stdout();
    // the lines of the log: the log data model of OpenTelemetry
    let started = lines
        .iter()
        .find(|l| l["Body"].as_str().is_some_and(|b| b.contains("serving")))
        .unwrap_or_else(|| panic!("{lines:#?}"));
    assert_eq!(started["SeverityText"], "INFO");
    assert_eq!(started["SeverityNumber"], 9);
    assert_eq!(started["Resource"]["service.name"], "data-gateway");
    assert!(started["Timestamp"].as_str().is_some_and(|t| t.len() >= 19));
    // the audit: only the write, with who, what and its trace; never its data
    let audits: Vec<&Value> = lines.iter().filter(|l| l["type"] == "audit").collect();
    assert_eq!(audits.len(), 1, "{lines:#?}");
    let audit = audits[0];
    assert_eq!(audit["schema"], "notes");
    assert_eq!(audit["transport"], "http");
    assert_eq!(audit["operation"], "execute");
    assert_eq!(audit["actions"], json!(["insert"]));
    assert_eq!(audit["entities"], json!(["Notes"]));
    assert_eq!(audit["result"], "ok");
    assert_eq!(audit["traceId"], TRACE_ID);
    assert!(audit.get("data").is_none());
}
