#![allow(clippy::result_large_err)]
//! The transports without a gateway: a connection refused, an answer that never comes, an operation a transport
//! doesn't have.

use std::time::Duration;

use lambdaorm_gateway::{Client, ErrorCode, Options, Transport};
use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// A port nobody listens on
async fn closed_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    listener.local_addr().unwrap().port()
}

#[tokio::test]
async fn a_connection_refused_is_a_transport_error() {
    let port = closed_port().await;
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap();
    let e = gw.execute("Products", json!({}), None).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Transport);
    assert_eq!(e.transport, Some(Transport::Http));
    assert_eq!(e.operation.as_deref(), Some("execute"));
    for scheme in ["ws", "mcp+http", "mcp+sse", "mcp+ws"] {
        let e = Client::connect(&format!("{scheme}://127.0.0.1:{port}/northwind"), Options::new()).await.err().unwrap();
        assert_eq!(e.code, ErrorCode::Transport, "{scheme}: {e}");
    }
}

#[tokio::test]
async fn an_answer_that_never_comes_is_a_timeout() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        // reads the request and never answers
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buffer = [0; 1024];
        let _ = socket.read(&mut buffer).await;
        tokio::time::sleep(Duration::from_secs(5)).await;
        let _ = socket.write_all(b"").await;
    });
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind?timeout=200"), Options::new()).await.unwrap();
    let e = gw.general().health().await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Timeout, "{e}");
}

#[tokio::test]
async fn an_error_of_the_gateway_has_its_code() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buffer = [0; 4096];
        let _ = socket.read(&mut buffer).await;
        let body = r#"{"error":"DbError","code":"23505","message":"duplicate key"}"#;
        let answer = format!(
            "HTTP/1.1 409 Conflict\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        socket.write_all(answer.as_bytes()).await.unwrap();
    });
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap();
    let e = gw.execute("Categories.insert()", json!({ "name": "x" }), None).await.unwrap_err();
    assert!(e.is(ErrorCode::Unique), "{e}");
    assert_eq!((e.status, e.name.as_deref(), e.db_code.as_deref()), (409, Some("DbError"), Some("23505")));
}

#[tokio::test]
async fn notifications_only_on_a_websocket() {
    let port = closed_port().await;
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap();
    assert_eq!(gw.on("queue.completed", |_| {}).err().unwrap().code, ErrorCode::Unsupported);
    let e = gw.subscribe(lambdaorm_gateway::SubscribeTarget::Entity("Orders".into()), |_| {}).await.err().unwrap();
    assert_eq!(e.code, ErrorCode::Unsupported);
}

#[tokio::test]
async fn a_text_plain_answer_is_a_string() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buffer = [0; 4096];
        let n = socket.read(&mut buffer).await.unwrap();
        assert!(String::from_utf8_lossy(&buffer[..n]).starts_with("GET /northwind/typings "));
        let body = "export interface Category {\n\tname: string\n}\n";
        let answer = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        socket.write_all(answer.as_bytes()).await.unwrap();
    });
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap();
    assert_eq!(gw.schema().typings().await.unwrap(), "export interface Category {\n\tname: string\n}\n");
}

/// A gateway that answers one request with this body as NDJSON, then closes
async fn ndjson(body: &'static str) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buffer = [0; 4096];
        let n = socket.read(&mut buffer).await.unwrap();
        assert!(String::from_utf8_lossy(&buffer[..n])
            .to_lowercase()
            .contains("accept: application/vnd.lambdaorm.rows, application/x-ndjson"));
        let head = "HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson; charset=utf-8\r\nConnection: close\r\n\r\n";
        socket.write_all(head.as_bytes()).await.unwrap();
        // in two pieces, the first one cut inside a line
        let (a, b) = body.split_at(body.len() / 2);
        socket.write_all(a.as_bytes()).await.unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
        socket.write_all(b.as_bytes()).await.unwrap();
    });
    port
}

async fn drain(port: u16) -> (Vec<serde_json::Value>, Option<lambdaorm_gateway::Error>) {
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap();
    let mut stream = gw.stream("Products.map(p => p.id)", json!({}), None).await.unwrap();
    let mut rows = Vec::new();
    loop {
        match stream.next_batch().await {
            Ok(Some(batch)) => rows.extend(batch),
            Ok(None) => return (rows, None),
            Err(e) => return (rows, Some(e)),
        }
    }
}

#[tokio::test]
async fn a_stream_gives_its_rows_its_error_and_a_cut() {
    let (rows, e) = drain(ndjson("{\"id\":1}\n{\"id\":2,\"n\":\"a\\nb\"}\n{\"id\":3}\n{\"@end\":{\"rows\":3}}\n").await).await;
    assert_eq!((rows.len(), rows[1]["n"].as_str()), (3, Some("a\nb")));
    assert!(e.is_none());
    let error_line = "{\"id\":1}\n{\"@error\":{\"error\":\"TooManyRowsError\",\"message\":\"more\",\"status\":422}}\n";
    let (rows, e) = drain(ndjson(error_line).await).await;
    let e = e.unwrap();
    assert_eq!(
        (rows.len(), e.code, e.name.as_deref(), e.operation.as_deref()),
        (1, ErrorCode::Invalid, Some("TooManyRowsError"), Some("stream"))
    );
    let (rows, e) = drain(ndjson("{\"id\":1}\n").await).await;
    assert_eq!((rows.len(), e.unwrap().code), (1, ErrorCode::Transport));
}

const TRACE: &str = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

/// A gateway that answers `[]` to each request over HTTP, and records the header `traceparent` of each one
async fn recording(requests: usize) -> (u16, tokio::sync::mpsc::UnboundedReceiver<Option<String>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
    tokio::spawn(async move {
        for _ in 0..requests {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buffer = [0; 8192];
            let n = socket.read(&mut buffer).await.unwrap();
            let request = String::from_utf8_lossy(&buffer[..n]).to_string();
            let trace = request.lines().find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("traceparent").then(|| value.trim().to_string())
            });
            tx.send(trace).unwrap();
            let answer = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n[]";
            socket.write_all(answer.as_bytes()).await.unwrap();
        }
    });
    (port, rx)
}

#[tokio::test]
async fn each_request_carries_the_traceparent_of_the_moment() {
    let (port, mut seen) = recording(4).await;
    let now = std::sync::Arc::new(std::sync::Mutex::new(Some(TRACE.to_string())));
    let current = now.clone();
    let options = Options::new().traceparent(move || current.lock().unwrap().clone());
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), options).await.unwrap();
    gw.execute("Products", json!({}), None).await.unwrap();
    assert_eq!(seen.recv().await.unwrap().as_deref(), Some(TRACE));
    *now.lock().unwrap() = None;
    gw.execute("Products", json!({}), None).await.unwrap();
    assert_eq!(seen.recv().await.unwrap(), None);
    *now.lock().unwrap() = Some(String::new());
    gw.execute("Products", json!({}), None).await.unwrap();
    assert_eq!(seen.recv().await.unwrap(), None);
    // not a valid header: nothing is sent, the request goes
    *now.lock().unwrap() = Some("bad\nvalue".into());
    gw.execute("Products", json!({}), None).await.unwrap();
    assert_eq!(seen.recv().await.unwrap(), None);
}

#[tokio::test]
async fn a_traceparent_that_panics_sends_none() {
    let (port, mut seen) = recording(1).await;
    let options = Options::new().traceparent(|| panic!("no span"));
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), options).await.unwrap();
    gw.execute("Products", json!({}), None).await.unwrap();
    assert_eq!(seen.recv().await.unwrap(), None);
}

#[tokio::test]
async fn over_a_websocket_the_traceparent_goes_in_the_handshake_and_the_meta() {
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
    use tokio_tungstenite::tungstenite::Message;

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (tx, mut seen) = tokio::sync::mpsc::unbounded_channel::<serde_json::Value>();
    tokio::spawn(async move {
        let (socket, _) = listener.accept().await.unwrap();
        let handshake = tx.clone();
        let mut ws = tokio_tungstenite::accept_hdr_async(socket, move |request: &Request, response: Response| {
            let trace = request.headers().get("traceparent").and_then(|v| v.to_str().ok()).map(str::to_string);
            handshake.send(json!(trace)).unwrap();
            Ok(response)
        })
        .await
        .unwrap();
        while let Some(Ok(message)) = ws.next().await {
            let Message::Text(text) = message else { continue };
            let request: serde_json::Value = serde_json::from_str(&text).unwrap();
            let answer = json!({ "jsonrpc": "2.0", "id": request["id"], "result": [] });
            tx.send(request).unwrap();
            ws.send(Message::text(answer.to_string())).await.unwrap();
        }
    });
    let options = Options::new().traceparent(|| Some(TRACE.to_string()));
    let gw = Client::connect(&format!("ws://127.0.0.1:{port}/northwind"), options).await.unwrap();
    assert_eq!(seen.recv().await.unwrap(), json!(TRACE));
    let data = json!({ "id": 1 });
    gw.execute("Products", data.clone(), None).await.unwrap();
    let request = seen.recv().await.unwrap();
    assert_eq!(request["params"]["_meta"]["traceparent"], json!(TRACE), "{request}");
    assert_eq!(data, json!({ "id": 1 }));
    gw.close().await;
}

#[cfg(feature = "opentelemetry")]
#[tokio::test]
async fn without_a_traceparent_the_active_span_of_opentelemetry() {
    use opentelemetry::trace::{FutureExt, SpanContext, SpanId, TraceContextExt, TraceFlags, TraceId, TraceState};
    let (port, mut seen) = recording(2).await;
    let gw = Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap();
    let span = SpanContext::new(
        TraceId::from_hex("4bf92f3577b34da6a3ce929d0e0e4736").unwrap(),
        SpanId::from_hex("00f067aa0ba902b7").unwrap(),
        TraceFlags::SAMPLED,
        true,
        TraceState::default(),
    );
    let cx = opentelemetry::Context::new().with_remote_span_context(span);
    gw.execute("Products", json!({}), None).with_context(cx).await.unwrap();
    assert_eq!(seen.recv().await.unwrap().as_deref(), Some("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"));
    gw.execute("Products", json!({}), None).await.unwrap();
    assert_eq!(seen.recv().await.unwrap(), None);
}
