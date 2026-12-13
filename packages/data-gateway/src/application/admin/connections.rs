//! The connections of the sources tested (the Test of the IDE, docs/SOURCE.md §10): the sources of a schema with the
//! pools it serves with (λORM's `check_connections`), and a connection that is not saved yet, opened once.
//!
//! Testing a connection that is not saved makes the gateway open a connection where it is told: it takes the permission
//! to change the sources (`infrastructure.write`) and a timeout (10 s by default, 60 s at most).

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use lambdaorm::CheckConnectionsOptions;
use lambdaorm_base::{Dialect, Source};
use serde_json::{Value, json};

use super::{AdminService, tracing_info};
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::infrastructure::connection_test::probe;
use crate::infrastructure::loader::read_dot_env;

const DEFAULT_TIMEOUT_MS: u64 = 10_000;
const MAX_TIMEOUT_MS: u64 = 60_000;

fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

/// The timeout asked (ms), within 1 ms and 60 s
fn timeout_of(body: &Value) -> GatewayResult<u64> {
    match body.get("timeout") {
        None | Some(Value::Null) => Ok(DEFAULT_TIMEOUT_MS),
        Some(v) => v
            .as_u64()
            .filter(|t| *t > 0)
            .map(|t| t.min(MAX_TIMEOUT_MS))
            .ok_or_else(|| validation("timeout is a number of milliseconds")),
    }
}

/// The names of the variables (`$NAME`, `${NAME}`) of a text
fn variables_in(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(i) = rest.find('$') {
        let after = &rest[i + 1..];
        let inner = after.strip_prefix('{').unwrap_or(after);
        let end = inner
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(inner.len());
        if end > 0 && !inner.starts_with(|c: char| c.is_ascii_digit()) {
            out.push(inner[..end].to_owned());
        }
        rest = &inner[end..];
    }
    out
}

fn unset_variables(names: &[String]) -> GatewayError {
    let many = names.len() > 1;
    validation(format!(
        "the connection needs the environment variable{} {}, which {} not set in the gateway",
        if many { "s" } else { "" },
        names.join(", "),
        if many { "are" } else { "is" }
    ))
}

/// A connection solved: its value, and the variables taken from the .env of the schema that the gateway doesn't have
/// in its environment yet
#[derive(Debug)]
pub struct Solved {
    pub connection: h3lp::Value,
    pub from_dot_env: Vec<String>,
}

/// The connection of a source as λORM loads it: its variables (`${NAME}`, `$NAME`) solved from the environment of the
/// gateway (its .env and orm.schemas[].env, read when it started) and then from the .env of the schema as it is now (a
/// variable just set in the IDE), a text of JSON parsed, the path of the file of SQLite as `{ file }`. A variable that is
/// not set says which one; the value itself is never in a message (it may have a password).
pub fn connection_of(
    dialect: Dialect,
    connection: &Value,
    dot_env: &BTreeMap<String, String>,
) -> GatewayResult<Solved> {
    let value: h3lp::Value =
        serde_json::from_value(connection.clone()).map_err(|e| validation(format!("connection: {e}")))?;
    if h3lp::validator::is_empty(&value) {
        return Err(validation("the connection is required"));
    }
    let from_dot_env = RefCell::new(BTreeSet::new());
    let replacer = |name: &str| {
        std::env::var(name)
            .ok()
            .or_else(|| {
                let value = dot_env.get(name).cloned();
                if value.is_some() {
                    from_dot_env.borrow_mut().insert(name.to_owned());
                }
                value
            })
            .map(h3lp::Value::from)
    };
    let solved = h3lp::utils::template(&value, &replacer, true);
    let done = |connection: h3lp::Value| {
        Ok(Solved {
            connection,
            from_dot_env: from_dot_env.borrow().iter().cloned().collect(),
        })
    };
    match &solved {
        h3lp::Value::String(text) => {
            let unset = variables_in(text);
            if !unset.is_empty() {
                return Err(unset_variables(&unset));
            }
            if let Some(parsed) = h3lp::utils::try_parse(text).filter(h3lp::Value::is_js_object_type) {
                done(parsed)
            } else if dialect == Dialect::SQLjs {
                let mut map = h3lp::Map::new();
                map.insert(std::sync::Arc::from("file"), solved.clone());
                done(h3lp::Value::object(map))
            } else {
                Err(validation(
                    "the connection of this dialect is an object (JSON), or a variable that has one",
                ))
            }
        }
        v if v.is_js_object_type() => {
            // a value of it that is still ${NAME}: its variable is not set
            let unset: Vec<String> = solved
                .to_json()
                .split("${")
                .skip(1)
                .filter_map(|p| p.split('}').next())
                .map(str::to_owned)
                .collect();
            if unset.is_empty() {
                done(solved)
            } else {
                Err(unset_variables(&unset))
            }
        }
        _ => Err(validation(
            "the connection is an object (JSON), or a variable that has one",
        )),
    }
}

impl AdminService {
    /// Opens a connection of each source of a schema (all those with a connection, those of a stage, or the ones
    /// given) with the pools the schema serves with: which opened, in how long, and why not
    pub async fn check_sources(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.read", path)?;
        let schema = self.schema(path)?;
        let orm = schema.orm()?;
        let sources = match body.get("sources") {
            None | Some(Value::Null) => None,
            Some(Value::Array(list)) => Some(
                list.iter()
                    .map(|s| s.as_str().map(str::to_owned))
                    .collect::<Option<Vec<_>>>()
                    .ok_or_else(|| validation("sources is a list of names"))?,
            ),
            Some(_) => return Err(validation("sources is a list of names")),
        };
        if let Some(sources) = &sources {
            let known: Vec<String> = orm
                .state()
                .schema
                .infrastructure
                .iter()
                .flat_map(lambdaorm_base::InfrastructureSchema::sources)
                .map(|s| s.name.clone())
                .collect();
            let unknown: Vec<&str> = sources
                .iter()
                .filter(|s| !known.contains(s))
                .map(String::as_str)
                .collect();
            if !unknown.is_empty() {
                return Err(GatewayError::not_found(format!(
                    "the schema has no source {}",
                    unknown.join(", ")
                )));
            }
        }
        let options = CheckConnectionsOptions {
            stage: body
                .get("stage")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_owned),
            sources,
            timeout: Some(timeout_of(body)?),
        };
        let checks = orm.check_connections(&options).await?;
        let checks = serde_json::to_value(&checks).map_err(|e| GatewayError::internal(e.to_string()))?;
        Ok(json!({ "checks": checks }))
    }

    /// Opens once a connection that is not saved (a dialect and its connection, as the form of a source has them), with
    /// its variables solved as λORM solves those of the schema, and closes it: whether it opened, in how long, and why
    /// not. Nothing of the schema changes.
    pub async fn test_connection(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.write", path)?;
        let schema = self.schema(path)?;
        let dialect_name = body
            .get("dialect")
            .and_then(Value::as_str)
            .filter(|d| !d.is_empty())
            .ok_or_else(|| validation("dialect is required"))?;
        let dialect = Dialect::parse(dialect_name).ok_or_else(|| {
            let all: Vec<&str> = Dialect::ALL.iter().map(|d| d.as_str()).collect();
            validation(format!("unknown dialect \"{dialect_name}\" ({})", all.join(", ")))
        })?;
        let timeout = timeout_of(body)?;
        let name = body
            .get("name")
            .and_then(Value::as_str)
            .filter(|n| !n.is_empty())
            .unwrap_or("test")
            .to_owned();
        tracing_info(&format!(
            "admin: \"{}\" tests a connection of {} for the source \"{name}\" of {}",
            principal.name,
            dialect.as_str(),
            schema.label()
        ));
        let dot_env: BTreeMap<String, String> = std::fs::read_to_string(schema.workspace.join(".env"))
            .map(|text| read_dot_env(&text).into_iter().collect())
            .unwrap_or_default();
        let solved = match connection_of(dialect, body.get("connection").unwrap_or(&Value::Null), &dot_env) {
            Ok(solved) => solved,
            // what is wrong with the connection is its answer too: the form shows it as the result of Test
            Err(error) if error.status == 400 => {
                return Ok(json!({ "ok": false, "ms": 0, "error": error.message, "dialect": dialect.as_str() }));
            }
            Err(error) => return Err(error),
        };
        let source = Source {
            name,
            dialect: Some(dialect),
            mapping: None,
            connection: solved.connection,
        };
        let found = probe(&source, Duration::from_millis(timeout)).await;
        let mut out = json!({ "ok": found.ok, "ms": found.ms, "dialect": dialect.as_str() });
        if let Some(error) = found.error {
            out["error"] = Value::from(error);
        }
        let mut notes: Vec<String> = found.note.into_iter().collect();
        if !solved.from_dot_env.is_empty() {
            notes.push(format!(
                "{} {} in the .env of the schema but not yet in the environment of the gateway: the schema takes {} when the gateway restarts",
                solved.from_dot_env.join(", "),
                if solved.from_dot_env.len() > 1 { "are" } else { "is" },
                if solved.from_dot_env.len() > 1 { "them" } else { "it" }
            ));
        }
        if !notes.is_empty() {
            out["note"] = Value::from(notes.join("; "));
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connections_as_lambdaorm_loads_them() {
        // SAFETY: a name only this test uses
        unsafe { std::env::set_var("DG_TEST_CONNECTION_PG", r#"{"host":"db","port":5432}"#) };
        let none = BTreeMap::new();
        let of = |dialect, connection: Value| connection_of(dialect, &connection, &none);
        let solved = of(Dialect::PostgreSQL, json!("${DG_TEST_CONNECTION_PG}")).unwrap();
        assert_eq!(solved.connection.get("host").and_then(h3lp::Value::as_str), Some("db"));
        assert!(solved.from_dot_env.is_empty());
        let object = of(Dialect::MySQL, json!({ "host": "x", "port": 3306 })).unwrap();
        assert!(object.connection.is_js_object_type());
        let file = of(Dialect::SQLjs, json!("data/shop.sqlite")).unwrap();
        assert_eq!(
            file.connection.get("file").and_then(h3lp::Value::as_str),
            Some("data/shop.sqlite")
        );
        // a variable only in the .env of the schema (set in the IDE): taken, and said
        let dot_env = BTreeMap::from([("DG_TEST_ONLY_IN_FILE".to_owned(), "secret".to_owned())]);
        let in_file = connection_of(
            Dialect::PostgreSQL,
            &json!({ "host": "db", "password": "${DG_TEST_ONLY_IN_FILE}" }),
            &dot_env,
        )
        .unwrap();
        assert_eq!(
            in_file.connection.get("password").and_then(h3lp::Value::as_str),
            Some("secret")
        );
        assert_eq!(in_file.from_dot_env, vec!["DG_TEST_ONLY_IN_FILE".to_owned()]);
        let unset = of(Dialect::PostgreSQL, json!("${DG_TEST_UNSET_A}")).unwrap_err();
        assert!(
            unset.message.contains("variable DG_TEST_UNSET_A, which is not set"),
            "{}",
            unset.message
        );
        let both = of(Dialect::PostgreSQL, json!("$DG_TEST_UNSET_A $DG_TEST_UNSET_B")).unwrap_err();
        assert!(
            both.message.contains("DG_TEST_UNSET_A, DG_TEST_UNSET_B, which are"),
            "{}",
            both.message
        );
        // a URL with its password is not echoed
        let url = of(Dialect::PostgreSQL, json!("postgres://u:secret@db/x")).unwrap_err();
        assert!(!url.message.contains("secret"));
        let inner = of(
            Dialect::PostgreSQL,
            json!({ "host": "db", "password": "${DG_TEST_UNSET_C}" }),
        )
        .unwrap_err();
        assert!(inner.message.contains("DG_TEST_UNSET_C"), "{}", inner.message);
        assert!(of(Dialect::PostgreSQL, json!(null)).is_err());
        assert!(of(Dialect::PostgreSQL, json!(3)).is_err());
    }

    #[test]
    fn timeouts() {
        assert_eq!(timeout_of(&json!({})).unwrap(), 10_000);
        assert_eq!(timeout_of(&json!({ "timeout": 500 })).unwrap(), 500);
        assert_eq!(timeout_of(&json!({ "timeout": 600_000 })).unwrap(), 60_000);
        assert!(timeout_of(&json!({ "timeout": 0 })).is_err());
        assert!(timeout_of(&json!({ "timeout": "1" })).is_err());
    }
}

#[cfg(test)]
mod flow {
    use std::collections::BTreeSet;
    use std::sync::Arc;

    use super::*;
    use crate::application::catalog::Catalog;
    use crate::application::schemas::{Directory, ServedSchema};
    use crate::domain::config::{AdminConfig, SchemaConfig, read_config};
    use crate::infrastructure::loader::{SchemaDescriptor, settings_of};

    const SCHEMA: &str = r#"domain:
  entities:
    - name: Products
      primaryKey: [id]
      properties:
        - { name: id, type: integer }
infrastructure:
  mappings:
    - name: shop
  sources:
    - { name: shop, dialect: SQLjs, mapping: shop, connection: "FILE" }
    - { name: closed, dialect: PostgreSQL, mapping: shop, connection: '{"host":"127.0.0.1","port":1,"user":"x","database":"x"}' }
  stages:
    - name: default
      sources: [{ name: shop }]
"#;

    #[tokio::test]
    async fn sources_checked_and_connections_tested() {
        let root = std::env::temp_dir().join(format!("dg-connections-{}", uuid::Uuid::new_v4().simple()));
        let workspace = root.join("shop");
        std::fs::create_dir_all(&workspace).unwrap();
        let file = root.join("shop.sqlite");
        std::fs::write(&file, b"").unwrap();
        std::fs::write(
            workspace.join("lambdaORM.yaml"),
            SCHEMA.replace("FILE", &file.to_string_lossy()),
        )
        .unwrap();
        let config = Arc::new(
            read_config("transports: { http: { port: 1 } }\n", &|_| None)
                .unwrap()
                .config,
        );
        let catalog = Arc::new(Catalog::new(&config, vec![]));
        let (events, _) = tokio::sync::broadcast::channel(16);
        let directory = Arc::new(Directory::new(vec![], events.clone()));
        let descriptor = SchemaDescriptor {
            path: "shop".into(),
            workspace: workspace.clone(),
            overrides: SchemaConfig {
                path: "shop".into(),
                ..SchemaConfig::default()
            },
        };
        let schema = Arc::new(ServedSchema::new(
            "shop".into(),
            workspace,
            settings_of(&config, &descriptor),
            Arc::clone(&catalog),
            events,
        ));
        schema.load().await.unwrap();
        directory.add(schema).unwrap();
        let admin = AdminService::new(
            directory,
            catalog,
            AdminConfig {
                allow_anonymous: true,
                max_file_bytes: 1 << 20,
            },
        );
        let who = Principal::default();

        // the sources of the schema, with its pools: all, those of a stage, the ones given
        let all = admin
            .check_sources(&who, "shop", &json!({ "timeout": 3000 }))
            .await
            .unwrap();
        let checks = all["checks"].as_array().unwrap();
        assert_eq!(checks.len(), 2, "{all}");
        let of = |name: &str| checks.iter().find(|c| c["source"] == name).unwrap().clone();
        assert_eq!(of("shop")["ok"], true);
        assert_eq!(of("closed")["ok"], false);
        assert!(of("closed")["error"].is_string());
        let stage = admin
            .check_sources(&who, "shop", &json!({ "stage": "default" }))
            .await
            .unwrap();
        assert_eq!(stage["checks"].as_array().unwrap().len(), 1);
        let unknown = admin
            .check_sources(&who, "shop", &json!({ "sources": ["nope"] }))
            .await
            .unwrap_err();
        assert_eq!(unknown.status, 404);

        // a connection not saved: opened once; what is wrong with it is its answer
        let tested = admin
            .test_connection(
                &who,
                "shop",
                &json!({ "dialect": "SQLjs", "connection": file.to_string_lossy() }),
            )
            .await
            .unwrap();
        assert_eq!(tested["ok"], true, "{tested}");
        let closed = admin
            .test_connection(
                &who,
                "shop",
                &json!({ "dialect": "MySQL", "connection": { "host": "127.0.0.1", "port": 1 }, "timeout": 3000 }),
            )
            .await
            .unwrap();
        assert_eq!(closed["ok"], false);
        let unset = admin
            .test_connection(
                &who,
                "shop",
                &json!({ "dialect": "PostgreSQL", "connection": "${DG_FLOW_UNSET}" }),
            )
            .await
            .unwrap();
        assert!(unset["error"].as_str().unwrap().contains("DG_FLOW_UNSET"));
        // a variable set in the IDE (the .env of the schema) is taken, and the answer says the schema needs a restart
        admin
            .set_variables(
                &who,
                "shop",
                &json!({ "set": { "DG_FLOW_FILE": file.to_string_lossy() } }),
            )
            .await
            .unwrap();
        let from_file = admin
            .test_connection(
                &who,
                "shop",
                &json!({ "dialect": "SQLjs", "connection": "${DG_FLOW_FILE}" }),
            )
            .await
            .unwrap();
        assert_eq!(from_file["ok"], true, "{from_file}");
        assert!(
            from_file["note"]
                .as_str()
                .unwrap()
                .contains("DG_FLOW_FILE is in the .env"),
            "{from_file}"
        );
        assert!(
            admin
                .test_connection(&who, "shop", &json!({ "dialect": "Nope", "connection": {} }))
                .await
                .is_err()
        );
        assert_eq!(
            admin
                .test_connection(&who, "other", &json!({ "dialect": "SQLjs", "connection": "x" }))
                .await
                .unwrap_err()
                .status,
            404
        );

        // reading the infrastructure lets check the sources, but testing any connection takes changing it
        let reader = Principal {
            name: "reader".into(),
            permissions: BTreeSet::from(["infrastructure.read".to_owned()]),
            roles: Some(vec![]),
            ..Principal::default()
        };
        assert!(
            admin
                .check_sources(&reader, "shop", &json!({ "sources": ["shop"] }))
                .await
                .is_ok()
        );
        let refused = admin
            .test_connection(&reader, "shop", &json!({ "dialect": "SQLjs", "connection": "x" }))
            .await
            .unwrap_err();
        assert_eq!(refused.status, 403);
        let _ = std::fs::remove_dir_all(&root);
    }
}
