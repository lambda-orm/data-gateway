#![allow(clippy::result_large_err)]
//! The results straight from the bytes of the answer into the type of the program.

use lambdaorm_gateway::{Client, ErrorCode, Options, Result};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Deserialize, Debug, PartialEq)]
struct Row {
    id: i64,
    name: Option<String>,
}

/// A client whose gateway answers a body; `length` says one that is not its own to cut it
async fn answering(kind: &str, body: &str, length: usize) -> Client {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let answer = format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}");
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buffer = [0; 4096];
        let _ = socket.read(&mut buffer).await;
        socket.write_all(answer.as_bytes()).await.unwrap();
    });
    Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap()
}

async fn execute<T: DeserializeOwned>(body: &str) -> Result<T> {
    answering("application/json", body, body.len()).await.execute_as("Q", json!({}), None).await
}

#[tokio::test]
async fn a_result_decodes_into_its_type() {
    let body = r#" [{"id":1,"name":"ñ\u00e1 \"x\""},{"id":2,"name":null}] "#;
    let expected = vec![Row { id: 1, name: Some("ñá \"x\"".into()) }, Row { id: 2, name: None }];
    assert_eq!(execute::<Vec<Row>>(body).await.unwrap(), expected);
    assert_eq!(execute::<Value>(body).await.unwrap(), serde_json::from_str::<Value>(body).unwrap());
    assert_eq!(execute::<Option<Row>>("null").await.unwrap(), None);
    assert_eq!(execute::<Option<Row>>(" \n").await.unwrap(), None);
    assert_eq!(execute::<f64>("3").await.unwrap(), 3.0);
}

#[tokio::test]
async fn one_of_another_type_is_internal_and_what_is_not_json_of_the_transport() {
    let e = execute::<Vec<Row>>(r#"[{"id":"one"}]"#).await.unwrap_err();
    assert_eq!((e.code, e.operation.as_deref()), (ErrorCode::Internal, Some("execute")), "{e}");
    for body in ["<html>", r#"[{"id":1}"#, r#"[{"id":1}] x"#] {
        let e = execute::<Vec<Row>>(body).await.unwrap_err();
        assert_eq!((e.code, e.operation.as_deref()), (ErrorCode::Transport, Some("execute")), "{e}");
    }
    let e = answering("application/json", r#"[{"id":1}"#, 500).await.execute("Q", json!({}), None).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Transport, "{e}");
}

async fn stream<T: DeserializeOwned>(body: &str) -> Result<Vec<T>> {
    let gw = answering("application/x-ndjson", body, body.len()).await;
    let mut stream = gw.stream("Q", json!({}), None).await?;
    let mut all = Vec::new();
    while let Some(rows) = stream.next_batch_as().await? {
        all.extend(rows);
    }
    Ok(all)
}

#[tokio::test]
async fn the_rows_of_a_stream_decode_into_their_type() {
    let body = "{\"id\":1}\r\n\n  {\"id\":2,\"name\":\"ñ\"}\n{\"@end\":{\"rows\":2}}\n";
    assert_eq!(stream::<Row>(body).await.unwrap(), vec![Row { id: 1, name: None }, Row { id: 2, name: Some("ñ".into()) }]);
    assert_eq!(stream::<Value>(body).await.unwrap(), vec![json!({"id":1}), json!({"id":2,"name":"ñ"})]);
    assert_eq!(stream::<Row>("{\"id\":\"x\"}\n{\"@end\":{}}\n").await.unwrap_err().code, ErrorCode::Internal);
    assert_eq!(stream::<Row>("{\"id\":\n{\"@end\":{}}\n").await.unwrap_err().code, ErrorCode::Transport);
    assert_eq!(stream::<Row>("{\"id\":1}\n").await.unwrap_err().code, ErrorCode::Transport);
    let e = stream::<Row>("{\"id\":1}\n{\"@error\":{\"error\":\"X\",\"message\":\"bad\",\"status\":400}}\n").await.unwrap_err();
    assert_eq!((e.status, e.operation.as_deref()), (400, Some("stream")));
}
