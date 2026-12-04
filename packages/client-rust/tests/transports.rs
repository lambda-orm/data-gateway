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
