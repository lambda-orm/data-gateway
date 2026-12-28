//! A connection opened once, to see if it works (the Test of the form of a source in the IDE): the one of a source that
//! may not be in any schema yet, with the pools of λORM. A pool alone does not always talk to the server (MongoDB's
//! client and an API connect when they are used), so after taking a connection it asks something that does: `SELECT 1`
//! of a database, `ping` of MongoDB, a TCP connection to the host of an API (REST or gRPC). Its pool is closed after.

use std::sync::Arc;
use std::time::{Duration, Instant};

use h3lp::Value;
use lambdaorm::connection::Connections;
use lambdaorm::connection::infrastructure::default_pool_factories;
use lambdaorm_base::{Dialect, Source};

/// What a test of a connection found
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ConnectionProbe {
    pub ok: bool,
    pub ms: u64,
    pub error: Option<String>,
    /// what is worth knowing when it is ok (an SQLite file that doesn't exist yet)
    pub note: Option<String>,
}

fn millis(start: Instant) -> u64 {
    u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX)
}

/// Opens a connection of `source` (its connection already with its variables solved, as λORM loads it) and asks the
/// server something, in at most `timeout`
pub async fn probe(source: &Source, timeout: Duration) -> ConnectionProbe {
    let start = Instant::now();
    let Some(dialect) = source.dialect else {
        return failed(start, "the dialect is required".into());
    };
    // SQLite creates its file when it opens it: a test doesn't create files
    if dialect == Dialect::SQLjs
        && let Some(file) = sqlite_file(&source.connection)
        && !std::path::Path::new(&file).exists()
    {
        return ConnectionProbe {
            ok: true,
            ms: millis(start),
            error: None,
            note: Some(format!(
                "the file {file} doesn't exist yet: λORM creates it when it first uses it"
            )),
        };
    }
    let expressions = Arc::new(expr3::Expressions::new());
    let Some(factory) = default_pool_factories(&expressions)
        .into_iter()
        .find(|(d, _)| *d == dialect)
        .map(|(_, f)| f)
    else {
        return failed(
            start,
            format!("the dialect {} has no connections in λORM", dialect.as_str()),
        );
    };
    let connections = Connections::default();
    connections.add_dialect(dialect.as_str(), factory);
    let result = match connections.load(source) {
        Ok(()) => match tokio::time::timeout(timeout, open(&connections, source, dialect)).await {
            Ok(result) => result,
            Err(_) => Err(format!("no answer in {} ms", timeout.as_millis())),
        },
        Err(e) => Err(e.to_string()),
    };
    let ms = millis(start);
    // its pool, closed off the answer (a pool that never connected closes at once)
    let _ = tokio::time::timeout(Duration::from_secs(5), connections.end()).await;
    match result {
        Ok(()) => ConnectionProbe {
            ok: true,
            ms,
            error: None,
            note: None,
        },
        Err(error) => ConnectionProbe {
            ok: false,
            ms,
            error: Some(error),
            note: None,
        },
    }
}

fn failed(start: Instant, error: String) -> ConnectionProbe {
    ConnectionProbe {
        ok: false,
        ms: millis(start),
        error: Some(error),
        note: None,
    }
}

/// The file of an SQLite source; `None` in memory
fn sqlite_file(connection: &Value) -> Option<String> {
    let file = match connection {
        Value::String(text) => Some(text.to_string()),
        Value::Object(_) => connection.get("file").and_then(Value::as_str).map(str::to_owned),
        _ => None,
    };
    file.filter(|f| !f.is_empty() && f != ":memory:")
}

async fn open(connections: &Connections, source: &Source, dialect: Dialect) -> Result<(), String> {
    let mut connection = connections.acquire(&source.name).await.map_err(|e| e.to_string())?;
    let asked = match dialect {
        Dialect::MongoDB | Dialect::FerretDB | Dialect::CosmosDB => mongo_ping(&source.connection).await,
        // a server of MCP by stdio is a program that λORM starts when it is used
        _ if dialect.as_str() == "Mcp" && text(&source.connection, "command").is_some() => Ok(()),
        _ if !takes_sql(dialect) => reach(dialect, &source.connection).await,
        Dialect::Oracle => connection
            .execute_sentence("SELECT 1 FROM DUAL")
            .await
            .map(|_| ())
            .map_err(|e| e.to_string()),
        _ => connection
            .execute_sentence("SELECT 1")
            .await
            .map(|_| ())
            .map_err(|e| e.to_string()),
    };
    let released = connections.release(connection).await.map_err(|e| e.to_string());
    asked.and(released)
}

fn text(connection: &Value, key: &str) -> Option<String> {
    connection
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .filter(|t| !t.is_empty())
}

/// MongoDB's client connects when it is used: a `ping` to the database of the connection
async fn mongo_ping(connection: &Value) -> Result<(), String> {
    let url = match connection {
        Value::String(url) => url.to_string(),
        _ => text(connection, "url").ok_or("the connection has no url")?,
    };
    let client = mongodb::Client::with_uri_str(&url).await.map_err(|e| e.to_string())?;
    let database = text(connection, "database").unwrap_or_else(|| "admin".to_owned());
    let answer = client
        .database(&database)
        .run_command(mongodb::bson::doc! { "ping": 1 })
        .await
        .map(|_| ())
        .map_err(|e| e.to_string());
    client.shutdown().await;
    answer
}

/// Whether `SELECT 1` is a question for it
fn takes_sql(dialect: Dialect) -> bool {
    matches!(
        dialect.as_str(),
        "PostgreSQL"
            | "MySQL"
            | "MariaDB"
            | "SqlServer"
            | "Oracle"
            | "OracleADW"
            | "SQLjs"
            | "SQLite"
            | "SqlLite"
            | "LibSQL"
            | "H2"
            | "CrateDB"
            | "Greenplum"
            | "TimescaleDB"
            | "GreptimeDB"
            | "AuroraPostgreSQL"
            | "AuroraMySQL"
            | "CloudSqlPostgreSQL"
            | "CloudSqlMySQL"
    )
}

/// An API or a store that isn't asked in SQL is reached when its host takes a TCP connection: what it answers depends on
/// its plan
async fn reach(dialect: Dialect, connection: &Value) -> Result<(), String> {
    let (host, port) = address(dialect, connection)?;
    tokio::net::TcpStream::connect((host.as_str(), port))
        .await
        .map(|_| ())
        .map_err(|e| format!("{host}:{port}: {e}"))
}

/// Where it is: its url, its endpoint, its first contact point, or its host and port
fn address(dialect: Dialect, connection: &Value) -> Result<(String, u16), String> {
    let name = dialect.as_str();
    let default = match name {
        "Redis" | "Valkey" => Some(6379),
        "Cassandra" | "ScyllaDB" => Some(9042),
        _ => None,
    };
    let of = |address: &str| {
        let full = if address.contains("://") {
            address.to_owned()
        } else {
            format!("tcp://{address}")
        };
        let parsed = reqwest::Url::parse(&full).map_err(|e| format!("the url is not valid: {e}"))?;
        let port = parsed.port().or(default);
        match (parsed.host_str(), port) {
            (Some(host), Some(port)) => Ok((host.trim_matches(['[', ']']).to_owned(), port)),
            _ => host_and_port(address),
        }
    };
    let first = || match connection.get("contactPoints") {
        Some(Value::List(points)) => points.first().and_then(Value::as_str).map(str::to_owned),
        _ => None,
    };
    if let Some(address) = text(connection, "url")
        .or_else(|| text(connection, "endpoint"))
        .or_else(first)
    {
        return of(&address);
    }
    if let Some(region) = text(connection, "region").filter(|_| name == "DynamoDB") {
        return Ok((format!("dynamodb.{region}.amazonaws.com"), 443));
    }
    let default = default.ok_or("the connection has no url")?;
    let port = match connection.get("port") {
        None | Some(Value::Null) => default,
        Some(port) => {
            let port = port.to_js_string();
            port.trim()
                .parse()
                .map_err(|_| format!("the port `{port}` is not a number"))?
        }
    };
    Ok((text(connection, "host").unwrap_or_else(|| "127.0.0.1".into()), port))
}

/// The host and port of the URL of an API (gRPC may come without its scheme: host:50051)
fn host_and_port(url: &str) -> Result<(String, u16), String> {
    let full = if url.contains("://") {
        url.to_owned()
    } else {
        format!("http://{url}")
    };
    let parsed = reqwest::Url::parse(&full).map_err(|e| format!("the url is not valid: {e}"))?;
    let host = parsed.host_str().ok_or("the url has no host")?.to_owned();
    let port = parsed.port_or_known_default().ok_or("the url has no port")?;
    Ok((host.trim_start_matches('[').trim_end_matches(']').to_owned(), port))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(dialect: Dialect, connection: serde_json::Value) -> Source {
        Source {
            name: "test".into(),
            dialect: Some(dialect),
            mapping: None,
            connection: serde_json::from_value(connection).unwrap(),
            ..Source::default()
        }
    }

    #[test]
    fn where_a_store_is() {
        let of =
            |dialect: Dialect, connection: serde_json::Value| address(dialect, &source(dialect, connection).connection);
        let at = |host: &str, port: u16| Ok((host.to_owned(), port));
        let json = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();
        assert_eq!(of(Dialect::Redis, json("{}")), at("127.0.0.1", 6379));
        assert_eq!(
            of(Dialect::Redis, json(r#"{"host":"cache","port":6380}"#)),
            at("cache", 6380)
        );
        assert_eq!(
            of(Dialect::Redis, json(r#"{"host":"cache","port":"6381"}"#)),
            at("cache", 6381)
        );
        assert!(of(Dialect::Redis, json(r#"{"port":"x"}"#)).is_err());
        assert_eq!(
            of(Dialect::Redis, json(r#"{"url":"redis://u:p@cache/1"}"#)),
            at("cache", 6379)
        );
        assert_eq!(
            of(Dialect::Redis, json(r#"{"url":"redis://cache:7000"}"#)),
            at("cache", 7000)
        );
        assert_eq!(
            of(Dialect::Cassandra, json(r#"{"contactPoints":["node1"]}"#)),
            at("node1", 9042)
        );
        assert_eq!(
            of(Dialect::Cassandra, json(r#"{"contactPoints":["node1:80"]}"#)),
            at("node1", 80)
        );
        assert_eq!(
            of(Dialect::Prometheus, json(r#"{"url":"http://prom:9090"}"#)),
            at("prom", 9090)
        );
        assert_eq!(
            of(Dialect::DynamoDB, json(r#"{"region":"eu-west-1"}"#)),
            at("dynamodb.eu-west-1.amazonaws.com", 443)
        );
        assert!(of(Dialect::Prometheus, json("{}")).is_err());
    }

    #[test]
    fn hosts_of_apis() {
        assert_eq!(
            host_and_port("https://api.example.com/v1").unwrap(),
            ("api.example.com".into(), 443)
        );
        assert_eq!(host_and_port("localhost:50051").unwrap(), ("localhost".into(), 50051));
        assert_eq!(host_and_port("http://[::1]:8080").unwrap(), ("::1".into(), 8080));
        assert!(host_and_port("http://").is_err());
    }

    #[tokio::test]
    async fn sqlite_opens_and_a_missing_file_is_not_created() {
        let dir = std::env::temp_dir().join(format!("dg-probe-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("data.sqlite");
        let timeout = Duration::from_secs(5);
        let missing = probe(&source(Dialect::SQLjs, serde_json::json!({ "file": file })), timeout).await;
        assert!(missing.ok, "{missing:?}");
        assert!(missing.note.unwrap().contains("doesn't exist yet"));
        assert!(!file.exists());
        std::fs::write(&file, b"").unwrap();
        let found = probe(&source(Dialect::SQLjs, serde_json::json!({ "file": file })), timeout).await;
        assert_eq!((found.ok, found.error, found.note), (true, None, None));
        let memory = probe(
            &source(Dialect::SQLjs, serde_json::json!({ "file": ":memory:" })),
            timeout,
        )
        .await;
        assert!(memory.ok, "{memory:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn what_does_not_answer_fails_with_why() {
        let timeout = Duration::from_secs(5);
        // a port nobody listens on
        let refused = probe(
            &source(
                Dialect::PostgreSQL,
                serde_json::json!({ "host": "127.0.0.1", "port": 1, "user": "x", "database": "x" }),
            ),
            timeout,
        )
        .await;
        assert!(!refused.ok);
        assert!(refused.error.is_some());
        let api = probe(
            &source(Dialect::Http, serde_json::json!({ "url": "http://127.0.0.1:1/api" })),
            timeout,
        )
        .await;
        assert!(!api.ok);
        assert!(api.error.unwrap().contains("127.0.0.1:1"));
        let unset = probe(
            &source(Dialect::PostgreSQL, serde_json::json!("${DG_PROBE_UNSET_VARIABLE}")),
            timeout,
        )
        .await;
        assert!(
            unset.error.unwrap().contains("DG_PROBE_UNSET_VARIABLE"),
            "the variable it needs"
        );
        let without = Source {
            dialect: None,
            ..source(Dialect::MySQL, serde_json::json!({}))
        };
        assert!(!probe(&without, timeout).await.ok);
    }

    #[tokio::test]
    async fn a_listening_api_is_reached() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let dir = std::env::temp_dir().join(format!("dg-probe-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let proto = dir.join("y.proto");
        std::fs::write(
            &proto,
            "syntax = \"proto3\";\npackage x;\nmessage Empty {}\nservice Y { rpc Get (Empty) returns (Empty); }\n",
        )
        .unwrap();
        let grpc = serde_json::json!({ "url": format!("127.0.0.1:{port}"), "proto": proto, "service": "x.Y" });
        let found = probe(&source(Dialect::Grpc, grpc), Duration::from_secs(5)).await;
        assert!(found.ok, "{found:?}");
        let http = serde_json::json!({ "url": format!("http://127.0.0.1:{port}/api") });
        let found = probe(&source(Dialect::Http, http), Duration::from_secs(5)).await;
        assert!(found.ok, "{found:?}");
        // without its proto, λORM says so
        let without = serde_json::json!({ "url": format!("127.0.0.1:{port}") });
        let error = probe(&source(Dialect::Grpc, without), Duration::from_secs(5))
            .await
            .error;
        assert!(error.unwrap().contains("proto"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
