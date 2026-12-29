#![allow(clippy::result_large_err)]
//! The rows in the binary format of the gateway (docs/ROWS_FORMAT.md), written here byte by byte.

use lambdaorm_gateway::{Client, ErrorCode, Options, Result};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const START: &[u8] = b"LR\x01\x0a";
const KIND: &str = "application/vnd.lambdaorm.rows";

fn text(text: &str) -> Vec<u8> {
    [&[0x40 | text.len() as u8], text.as_bytes()].concat()
}

fn shape(number: u8, names: &[&str]) -> Vec<u8> {
    let mut bytes = vec![0x0c, number, names.len() as u8];
    for name in names {
        bytes.push(name.len() as u8);
        bytes.extend(name.as_bytes());
    }
    bytes
}

/// Two batches; in the first, two orders have the same customer
fn orders() -> (Vec<u8>, Value) {
    let customer = [vec![0x0e, 0], shape(1, &["id", "name"]), vec![0x0d, 1, 0x87], vec![0x05, 3, 0xc3, 0xb1, b'a']].concat();
    let first = [
        vec![0x11],
        shape(0, &["id", "total", "at", "day", "customer", "tags", "paid"]),
        [vec![0x0d, 0, 0x81, 0x04], 1.5_f64.to_le_bytes().to_vec(), vec![0x07, 0xa0, 0xce, 0xd7, 0xe9, 0xc9, 0x60, 0x08, 0x01]].concat(),
        customer,
        [vec![0x09, 2], text("a"), text("b"), vec![0x02]].concat(),
        // 300 and -2
        vec![0x0d, 0, 0x03, 0xd8, 0x04, 0x03, 0x03, 0x00, 0x00, 0x0f, 0, 0x09, 0, 0x01],
    ]
    .concat();
    let second = [vec![0x11], shape(0, &["id"]), vec![0x0d, 0, 0x85]].concat();
    let json = json!([
        { "id": 1, "total": 1.5, "at": "2022-07-30T10:15:54.000Z", "day": "1969-12-31",
          "customer": { "id": 7, "name": "ña" }, "tags": ["a", "b"], "paid": true },
        { "id": 300, "total": -2, "at": null, "day": null, "customer": { "id": 7, "name": "ña" }, "tags": [], "paid": false },
        { "id": 5 }
    ]);
    ([START, &first, &second].concat(), json)
}

#[derive(Deserialize, Debug, PartialEq)]
struct Customer {
    id: i32,
    name: String,
}

#[derive(Deserialize, Debug, PartialEq)]
struct Order {
    id: i64,
    #[serde(default)]
    total: f64,
    at: Option<String>,
    customer: Option<Box<Customer>>,
    #[serde(default)]
    tags: Vec<String>,
}

/// A client whose gateway answers these bytes in pieces of a size
async fn answering(kind: &str, body: Vec<u8>, piece: usize) -> Client {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let head = format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n");
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        socket.set_nodelay(true).unwrap();
        let mut buffer = [0; 4096];
        let read = socket.read(&mut buffer).await.unwrap();
        assert!(String::from_utf8_lossy(&buffer[..read]).contains("application/vnd.lambdaorm.rows"));
        socket.write_all(head.as_bytes()).await.unwrap();
        for piece in body.chunks(piece) {
            let chunk = [format!("{:x}\r\n", piece.len()).as_bytes(), piece, b"\r\n"].concat();
            socket.write_all(&chunk).await.unwrap();
            tokio::task::yield_now().await;
        }
        socket.write_all(b"0\r\n\r\n").await.unwrap();
    });
    Client::connect(&format!("http://127.0.0.1:{port}/northwind"), Options::new()).await.unwrap()
}

async fn execute<T: DeserializeOwned>(body: Vec<u8>) -> Result<T> {
    answering(KIND, body, usize::MAX).await.execute_as("Q", json!({}), None).await
}

async fn stream<T: DeserializeOwned>(body: Vec<u8>, piece: usize) -> (Vec<T>, Option<lambdaorm_gateway::Error>) {
    let client = answering(KIND, body, piece).await;
    let mut stream = client.stream("Q", json!({}), None).await.unwrap();
    let mut rows = Vec::new();
    loop {
        match stream.next_batch_as::<T>().await {
            Ok(Some(batch)) => rows.extend(batch),
            Ok(None) => return (rows, None),
            Err(e) => return (rows, Some(e)),
        }
    }
}

fn ended(mut body: Vec<u8>) -> Vec<u8> {
    body.push(0x0b);
    body
}

fn failed(mut body: Vec<u8>) -> Vec<u8> {
    body.push(0x10);
    let error = r#"{"status":400,"error":"X","code":"22012","message":"division by zero"}"#;
    body.extend([0x06, error.len() as u8]);
    body.extend(error.as_bytes());
    body
}

#[tokio::test]
async fn the_rows_are_the_ones_of_the_json() {
    let (body, expected) = orders();
    assert_eq!(execute::<Value>(ended(body.clone())).await.unwrap(), expected);
    let rows: Vec<Order> = execute(ended(body)).await.unwrap();
    assert_eq!(rows, serde_json::from_value::<Vec<Order>>(expected).unwrap());
    assert_eq!(rows[1].customer, rows[0].customer);
}

#[tokio::test]
async fn what_the_type_does_not_have_is_skipped() {
    #[derive(Deserialize, Debug, PartialEq)]
    struct Only {
        customer: Option<Customer>,
    }
    #[derive(Deserialize, Debug)]
    struct Id {
        id: i64,
    }
    let (body, _) = orders();
    let rows: Vec<Only> = execute(ended(body.clone())).await.unwrap();
    assert_eq!(rows[1], Only { customer: Some(Customer { id: 7, name: "ña".into() }) });
    let ids: Vec<Id> = execute(ended(body)).await.unwrap();
    assert_eq!(ids.iter().map(|r| r.id).collect::<Vec<_>>(), [1, 300, 5]);
}

#[tokio::test]
async fn a_customer_that_only_a_later_row_reads_is_found() {
    #[derive(Debug, PartialEq)]
    struct Second(Value);
    impl<'de> Deserialize<'de> for Second {
        fn deserialize<D: serde::Deserializer<'de>>(d: D) -> std::result::Result<Self, D::Error> {
            #[derive(Deserialize)]
            struct Rows(serde::de::IgnoredAny, Value, serde::de::IgnoredAny);
            Rows::deserialize(d).map(|r| Second(r.1))
        }
    }
    let (body, expected) = orders();
    assert_eq!(execute::<Second>(ended(body)).await.unwrap().0, expected[1]);
}

#[tokio::test]
async fn the_other_types_of_serde_are_as_in_json() {
    #[derive(Deserialize, Debug, PartialEq)]
    #[serde(rename_all = "lowercase")]
    enum Tag {
        A,
        B,
    }
    #[derive(Deserialize, Debug, PartialEq)]
    #[serde(transparent)]
    struct Id(u32);
    #[derive(Deserialize, Debug)]
    struct Row {
        id: Id,
        #[serde(default)]
        tags: Vec<Tag>,
        #[serde(flatten)]
        others: std::collections::HashMap<String, Value>,
        customer: Option<Box<serde_json::value::RawValue>>,
    }
    let (body, _) = orders();
    let rows: Vec<Row> = execute(ended(body)).await.unwrap();
    assert_eq!((&rows[0].id, &rows[0].tags), (&Id(1), &vec![Tag::A, Tag::B]));
    assert_eq!(rows[0].others["day"], "1969-12-31");
    assert_eq!(rows[1].customer.as_ref().unwrap().get(), r#"{"id":7,"name":"ña"}"#);
}

#[tokio::test]
async fn a_stream_is_the_same_whatever_the_pieces_it_comes_in() {
    let (body, expected) = orders();
    let length = body.len() + 1;
    for piece in (1..=12).chain([31, 64, length - 1, length]) {
        let (rows, error) = stream::<Value>(ended(body.clone()), piece).await;
        assert!(error.is_none(), "{piece}: {error:?}");
        assert_eq!(Value::Array(rows), expected, "in pieces of {piece}");
    }
}

#[tokio::test]
async fn an_error_after_some_rows_is_the_one_of_the_gateway() {
    let (body, expected) = orders();
    let error = execute::<Vec<Order>>(failed(body.clone())).await.unwrap_err();
    assert_eq!((error.status, error.message.as_str()), (400, "division by zero"));
    for piece in [1, 7, 4096] {
        let (rows, error) = stream::<Value>(failed(body.clone()), piece).await;
        assert_eq!(Value::Array(rows), expected);
        assert_eq!(error.unwrap().message, "division by zero");
    }
}

#[tokio::test]
async fn an_answer_that_is_cut_is_an_error_and_not_fewer_rows() {
    let (body, _) = orders();
    for length in 0..=body.len() {
        let error = execute::<Vec<Order>>(body[..length].to_vec()).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Transport, "{length} bytes: {error}");
        let (_, error) = stream::<Value>(body[..length].to_vec(), 4096).await;
        assert_eq!(error.expect("the stream was cut").code, ErrorCode::Transport, "{length} bytes");
    }
}

#[tokio::test]
async fn a_row_of_another_type_does_not_end_the_stream() {
    #[derive(Deserialize)]
    #[allow(dead_code)]
    struct Whole {
        total: f64,
        tags: Vec<String>,
        customer: Customer,
    }
    let (body, _) = orders();
    let error = execute::<Vec<Whole>>(ended(body.clone())).await.err().unwrap();
    assert_eq!(error.code, ErrorCode::Internal);
    assert!(error.message.contains("missing field"), "{error}");

    let client = answering(KIND, ended(body), usize::MAX).await;
    let mut stream = client.stream("Q", json!({}), None).await.unwrap();
    assert!(stream.next_batch_as::<Vec<u8>>().await.is_err());
    assert_eq!(stream.next_batch().await.unwrap(), Some(vec![json!({ "id": 5 })]));
    assert_eq!(stream.next_batch().await.unwrap(), None);
}

#[tokio::test]
async fn bytes_that_are_not_of_the_format_are_an_error() {
    let cases: [&[u8]; 7] = [
        b"LR\x02\x0a\x0b",
        b"[]",
        b"LR\x01\x0a\x0d\x03\x0b",
        b"LR\x01\x0a\x0f\x00\x0b",
        b"LR\x01\x0a\x20\x0b",
        // a text that is not UTF-8, and an object inside itself
        b"LR\x01\x0a\x05\x01\xff\x0b",
        b"LR\x01\x0a\x0c\x00\x01\x01a\x0e\x00\x0d\x00\x0f\x00\x0b",
    ];
    for body in cases {
        let error = execute::<Value>(body.to_vec()).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Transport, "{body:?}: {error}");
    }
}
