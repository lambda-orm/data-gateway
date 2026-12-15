//! The state of the gateway (docs/GATEWAY_STATE.md): a schema of λORM of its own, inside the gateway (not a
//! workspace), on the source `state.source` says: SQLite in the volume for one replica, a database every replica shares
//! (PostgreSQL…) for several. Not served on any transport and without authorization: only the gateway reads and writes
//! it. Its tables start with `dg_`; on start, `push` creates what is missing (it never removes anything).

use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use futures::future::BoxFuture;
use lambdaorm::{Orm, QueryOptions};
use lambdaorm_base::Schema;
use serde_json::{Value, json};

use crate::application::access::{AccessStore, ConfigChange};
use crate::application::admin::UiStateStore;
use crate::application::catalog::StoredAccessItem;
use crate::application::schemas::{iso_of_ms, ms_of_iso};
use crate::application::sessions::{Session, SessionStore};
use crate::domain::auth::{Choice, Principal};
use crate::domain::error::{GatewayError, GatewayResult};

/// The stage of the schema of the state
const STAGE: &str = "state";

/// The domain and the mapping of the state; the source is added by `system_schema`
const SYSTEM_SCHEMA: &str = r#"
domain:
  entities:
    - name: Sessions
      primaryKey: [id]
      uniqueKey: [tokenHash]
      indexes:
        - { name: byCredential, fields: [credential] }
      properties:
        - { name: id, type: string, length: 64, required: true }
        - { name: tokenHash, type: string, length: 128, required: true }
        - { name: credential, type: string, length: 200, required: true }
        - { name: principal, type: text }
        - { name: createdAt, type: string, length: 30, required: true }
        - { name: lastSeenAt, type: string, length: 30, required: true }
        - { name: expiresAt, type: string, length: 30, required: true }
        - { name: ip, type: string, length: 100 }
        - { name: client, type: text }
        - { name: activity, type: text }
        - { name: choices, type: text }
        - { name: revokedAt, type: string, length: 30 }
        - { name: revokedBy, type: string, length: 200 }
    - name: SessionConnections
      primaryKey: [sessionId, replica]
      properties:
        - { name: sessionId, type: string, length: 64, required: true }
        - { name: replica, type: string, length: 64, required: true }
        - { name: seenAt, type: string, length: 30, required: true }
    - name: UiStates
      primaryKey: [credential]
      properties:
        - { name: credential, type: string, length: 200, required: true }
        - { name: state, type: text }
        - { name: updatedAt, type: string, length: 30, required: true }
    - name: AccessItems
      primaryKey: [kind, name]
      properties:
        - { name: kind, type: string, length: 20, required: true }
        - { name: name, type: string, length: 300, required: true }
        - { name: config, type: text }
        - { name: updatedAt, type: string, length: 30, required: true }
        - { name: updatedBy, type: string, length: 200, required: true }
    - name: ConfigChanges
      primaryKey: [id]
      indexes:
        - { name: byArea, fields: [area, at] }
      properties:
        - { name: id, type: string, length: 64, required: true }
        - { name: area, type: string, length: 40, required: true }
        - { name: key, type: string, length: 300, required: true }
        - { name: before, type: text }
        - { name: after, type: text }
        - { name: by, type: string, length: 200, required: true }
        - { name: at, type: string, length: 30, required: true }
        - { name: reason, type: string, length: 1000 }
    - name: StateVersions
      primaryKey: [area]
      properties:
        - { name: area, type: string, length: 40, required: true }
        - { name: version, type: integer, required: true }
infrastructure:
  mappings:
    - name: state
      entities:
        - { name: Sessions, mapping: dg_sessions }
        - { name: SessionConnections, mapping: dg_session_connections }
        - { name: UiStates, mapping: dg_ui_states }
        - { name: AccessItems, mapping: dg_access_items }
        - { name: ConfigChanges, mapping: dg_config_changes }
        - { name: StateVersions, mapping: dg_state_versions }
"#;

/// The domain and the mapping of the state, as the administration shows them (without its source)
pub fn system_schema_text() -> String {
    SYSTEM_SCHEMA.trim_start().to_owned()
}

/// The schema of the state on a source: its dialect (as λORM names it: SQLjs, PostgreSQL, MySQL…) and its connection;
/// `dir`, where λORM keeps what it knows of the tables (to know what `push` has to add)
pub fn system_schema(dialect: &str, connection: Value, dir: &str) -> GatewayResult<Schema> {
    let mut raw: Value = serde_yaml_ng::from_str(SYSTEM_SCHEMA)
        .map_err(|e| GatewayError::internal(format!("the schema of the state: {e}")))?;
    let connection = match (dialect, connection) {
        ("PostgreSQL", Value::String(url)) => json!({ "connectionString": url }),
        ("MySQL" | "MariaDB", Value::String(url)) => json!({ "uri": url }),
        (_, connection) => connection,
    };
    raw["infrastructure"]["sources"] =
        json!([{ "name": STAGE, "dialect": dialect, "mapping": STAGE, "connection": connection }]);
    raw["infrastructure"]["stages"] = json!([{ "name": STAGE, "sources": [{ "name": STAGE }] }]);
    raw["infrastructure"]["paths"] = json!({ "state": dir });
    serde_json::from_value(raw).map_err(|e| GatewayError::internal(format!("the schema of the state: {e}")))
}

/// The λORM of the state, started and with its tables pushed
pub struct OrmState {
    orm: Orm,
    options: QueryOptions,
    /// where it is, for the log (never a secret)
    pub described: String,
}

impl std::fmt::Debug for OrmState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OrmState")
            .field("described", &self.described)
            .finish_non_exhaustive()
    }
}

impl OrmState {
    /// Connects, pushes what is missing, and is ready; `dir` (absolute), where λORM keeps the model of its tables;
    /// `described` says where it is (for the log)
    pub async fn start(dialect: &str, connection: Value, dir: &str, described: String) -> GatewayResult<Self> {
        let schema = system_schema(dialect, connection, dir)?;
        let orm = tokio::task::spawn_blocking(move || {
            let mut orm = Orm::new();
            orm.init_schema(schema).map(|_| orm)
        })
        .await
        .map_err(|e| GatewayError::internal(format!("the state could not be loaded: {e}")))??;
        Box::pin(orm.start()).await?;
        let options = QueryOptions::stage(STAGE);
        Box::pin(orm.push(&options)).await?;
        Ok(OrmState {
            orm,
            options,
            described,
        })
    }

    /// Runs a query of the state; its errors are 503: without its state, the gateway can't answer
    pub async fn execute(&self, query: &str, data: Value) -> GatewayResult<Value> {
        let unavailable =
            |e: String| GatewayError::unavailable(format!("the state of the gateway ({}): {e}", self.described));
        let data: h3lp::Value = serde_json::from_value(data).map_err(|e| unavailable(e.to_string()))?;
        let result = Box::pin(self.orm.execute(query, data, &self.options))
            .await
            .map_err(|e| unavailable(e.to_string()))?;
        serde_json::to_value(&result).map_err(|e| unavailable(e.to_string()))
    }

    /// The rows of a read
    pub async fn rows(&self, query: &str, data: Value) -> GatewayResult<Vec<Value>> {
        Ok(match self.execute(query, data).await? {
            Value::Array(rows) => rows,
            Value::Null => Vec::new(),
            other => vec![other],
        })
    }

    pub async fn end(&self) {
        let _ = self.orm.end().await;
    }
}

/// The state of the UI of each credential in the state of the gateway: it survives a restart, every replica sees it
pub struct OrmUiStates {
    state: Arc<OrmState>,
}

impl OrmUiStates {
    pub fn new(state: Arc<OrmState>) -> Self {
        OrmUiStates { state }
    }
}

impl UiStateStore for OrmUiStates {
    fn read<'a>(&'a self, credential: &'a str) -> BoxFuture<'a, GatewayResult<Option<(Value, String)>>> {
        Box::pin(async move {
            let rows = self
                .state
                .rows(
                    "UiStates.filter(p => p.credential == credential)",
                    json!({ "credential": credential }),
                )
                .await?;
            Ok(rows.first().and_then(|row| {
                let state = parsed(&row["state"])?;
                Some((state, row["updatedAt"].as_str().unwrap_or_default().to_owned()))
            }))
        })
    }
    fn write<'a>(&'a self, credential: &'a str, state: &'a Value, at: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            let data = json!({ "credential": credential, "state": json_text(state), "updatedAt": at });
            let exists = !self
                .state
                .rows(
                    "UiStates.filter(p => p.credential == credential).map(p => p.credential)",
                    json!({ "credential": credential }),
                )
                .await?
                .is_empty();
            let query = if exists {
                "UiStates.update(p => { state: state, updatedAt: updatedAt }).filter(p => p.credential == credential)"
            } else {
                "UiStates.insert()"
            };
            self.state.execute(query, data).await.map(|_| ())
        })
    }
    fn remove<'a>(&'a self, credential: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.state
                .execute(
                    "UiStates.delete().filter(p => p.credential == credential)",
                    json!({ "credential": credential }),
                )
                .await
                .map(|_| ())
        })
    }
}

/// The users and the roles of the administration in the state, their changes and the version of the authorization:
/// every replica on the same database sees the same
pub struct OrmAccessStore {
    state: Arc<OrmState>,
}

impl OrmAccessStore {
    pub fn new(state: Arc<OrmState>) -> Self {
        OrmAccessStore { state }
    }

    /// The version of the authorization, one more
    async fn bump(&self) -> GatewayResult<()> {
        let rows = self
            .state
            .rows("StateVersions.filter(p => p.area == area)", json!({ "area": "roles" }))
            .await?;
        match rows.first().and_then(|r| r["version"].as_i64()) {
            Some(version) => {
                self.state
                    .execute(
                        "StateVersions.update(p => { version: version }).filter(p => p.area == area)",
                        json!({ "area": "roles", "version": version + 1 }),
                    )
                    .await?;
            }
            None => {
                self.state
                    .execute("StateVersions.insert()", json!({ "area": "roles", "version": 1 }))
                    .await?;
            }
        }
        Ok(())
    }

    async fn record(&self, change: &ConfigChange) -> GatewayResult<()> {
        let text = |v: &Option<Value>| v.as_ref().map(json_text).unwrap_or(Value::Null);
        self.state
            .execute(
                "ConfigChanges.insert()",
                json!({
                    "id": change.id, "area": change.area, "key": change.key, "before": text(&change.before),
                    "after": text(&change.after), "by": change.by, "at": change.at, "reason": change.reason
                }),
            )
            .await
            .map(|_| ())
    }
}

impl AccessStore for OrmAccessStore {
    fn items(&self) -> BoxFuture<'_, GatewayResult<Vec<StoredAccessItem>>> {
        Box::pin(async move {
            let rows = self.state.rows("AccessItems", json!({})).await?;
            Ok(rows
                .iter()
                .filter_map(|row| {
                    Some(StoredAccessItem {
                        kind: row["kind"].as_str()?.to_owned(),
                        name: row["name"].as_str()?.to_owned(),
                        config: parsed(&row["config"]).unwrap_or(Value::Null),
                        updated_at: row["updatedAt"].as_str().unwrap_or_default().to_owned(),
                        updated_by: row["updatedBy"].as_str().unwrap_or_default().to_owned(),
                    })
                })
                .collect())
        })
    }
    fn put<'a>(&'a self, item: &'a StoredAccessItem, change: &'a ConfigChange) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            let data = json!({
                "kind": item.kind, "name": item.name,
                "config": if item.config.is_null() { Value::Null } else { json_text(&item.config) },
                "updatedAt": item.updated_at, "updatedBy": item.updated_by
            });
            let exists = !self
                .state
                .rows(
                    "AccessItems.filter(p => p.kind == kind && p.name == name).map(p => p.name)",
                    data.clone(),
                )
                .await?
                .is_empty();
            let query = if exists {
                "AccessItems.update(p => { config: config, updatedAt: updatedAt, updatedBy: updatedBy }).filter(p => p.kind == kind && p.name == name)"
            } else {
                "AccessItems.insert()"
            };
            self.state.execute(query, data).await?;
            self.record(change).await?;
            self.bump().await
        })
    }
    fn remove<'a>(
        &'a self,
        kind: &'a str,
        name: &'a str,
        change: &'a ConfigChange,
    ) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move {
            let data = json!({ "kind": kind, "name": name });
            let existed = !self
                .state
                .rows(
                    "AccessItems.filter(p => p.kind == kind && p.name == name).map(p => p.name)",
                    data.clone(),
                )
                .await?
                .is_empty();
            self.state
                .execute(
                    "AccessItems.delete().filter(p => p.kind == kind && p.name == name)",
                    data,
                )
                .await?;
            self.record(change).await?;
            self.bump().await?;
            Ok(existed)
        })
    }
    fn changes(&self, limit: usize) -> BoxFuture<'_, GatewayResult<Vec<ConfigChange>>> {
        Box::pin(async move {
            let rows = self
                .state
                .rows(
                    "ConfigChanges.sort(p => desc(p.at)).page(1, limit)",
                    json!({ "limit": limit }),
                )
                .await?;
            Ok(rows
                .iter()
                .filter_map(|row| {
                    let text = |key: &str| row[key].as_str().map(str::to_owned);
                    Some(ConfigChange {
                        id: text("id")?,
                        area: text("area")?,
                        key: text("key")?,
                        before: parsed(&row["before"]),
                        after: parsed(&row["after"]),
                        by: text("by").unwrap_or_default(),
                        at: text("at").unwrap_or_default(),
                        reason: text("reason"),
                    })
                })
                .collect())
        })
    }
    fn version(&self) -> BoxFuture<'_, GatewayResult<i64>> {
        Box::pin(async move {
            let rows = self
                .state
                .rows("StateVersions.filter(p => p.area == area)", json!({ "area": "roles" }))
                .await?;
            Ok(rows.first().and_then(|r| r["version"].as_i64()).unwrap_or(0))
        })
    }
}

/// The sessions of management in the state: shared by every replica on the same database
pub struct OrmSessionStore {
    state: Arc<OrmState>,
}

impl OrmSessionStore {
    pub fn new(state: Arc<OrmState>) -> Self {
        OrmSessionStore { state }
    }
}

/// A text of JSON as a value; none, or not JSON, None
fn parsed(value: &Value) -> Option<Value> {
    value
        .as_str()
        .filter(|s| !s.is_empty())
        .and_then(|s| serde_json::from_str(s).ok())
}

fn json_text(value: &impl serde::Serialize) -> Value {
    serde_json::to_string(value).map(Value::from).unwrap_or(Value::Null)
}

fn time_of(row: &Value, key: &str) -> Option<i64> {
    row.get(key).and_then(Value::as_str).and_then(ms_of_iso)
}

fn session_of(row: &Value) -> Option<Session> {
    let text = |key: &str| row.get(key).and_then(Value::as_str).map(str::to_owned);
    Some(Session {
        id: text("id")?,
        credential: text("credential")?,
        principal: parsed(&row["principal"])
            .and_then(|p| serde_json::from_value(p).ok())
            .unwrap_or_default(),
        created_at: time_of(row, "createdAt")?,
        last_seen_at: time_of(row, "lastSeenAt")?,
        expires_at: time_of(row, "expiresAt")?,
        choices: parsed(&row["choices"])
            .and_then(|c| serde_json::from_value::<BTreeMap<String, Choice>>(c).ok())
            .unwrap_or_default(),
        ip: text("ip"),
        client: parsed(&row["client"]),
        activity: parsed(&row["activity"]),
        revoked_at: time_of(row, "revokedAt"),
        revoked_by: text("revokedBy"),
    })
}

impl SessionStore for OrmSessionStore {
    fn described(&self) -> String {
        format!("the state of the gateway ({})", self.state.described)
    }
    fn create<'a>(&'a self, session: &'a Session, token_hash: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            let opt = |v: &Option<Value>| v.as_ref().map(json_text).unwrap_or(Value::Null);
            self.state
                .execute(
                    "Sessions.insert()",
                    json!({
                        "id": session.id, "tokenHash": token_hash, "credential": session.credential,
                        "principal": json_text(&session.principal), "createdAt": iso_of_ms(session.created_at),
                        "lastSeenAt": iso_of_ms(session.last_seen_at), "expiresAt": iso_of_ms(session.expires_at),
                        "ip": session.ip, "client": opt(&session.client), "activity": opt(&session.activity),
                        "choices": json_text(&session.choices), "revokedAt": null, "revokedBy": null
                    }),
                )
                .await
                .map(|_| ())
        })
    }
    fn by_token_hash<'a>(&'a self, token_hash: &'a str) -> BoxFuture<'a, GatewayResult<Option<Session>>> {
        Box::pin(async move {
            let rows = self
                .state
                .rows(
                    "Sessions.filter(p => p.tokenHash == tokenHash)",
                    json!({ "tokenHash": token_hash }),
                )
                .await?;
            Ok(rows.first().and_then(session_of))
        })
    }
    fn by_id<'a>(&'a self, id: &'a str) -> BoxFuture<'a, GatewayResult<Option<Session>>> {
        Box::pin(async move {
            let rows = self
                .state
                .rows("Sessions.filter(p => p.id == id)", json!({ "id": id }))
                .await?;
            Ok(rows.first().and_then(session_of))
        })
    }
    fn active<'a>(&'a self, credential: Option<&'a str>) -> BoxFuture<'a, GatewayResult<Vec<Session>>> {
        Box::pin(async move {
            let rows = match credential {
                Some(credential) => {
                    self.state
                        .rows(
                            "Sessions.filter(p => p.revokedAt == null && p.credential == credential)",
                            json!({ "credential": credential }),
                        )
                        .await?
                }
                None => {
                    self.state
                        .rows("Sessions.filter(p => p.revokedAt == null)", json!({}))
                        .await?
                }
            };
            Ok(rows.iter().filter_map(session_of).collect())
        })
    }
    fn touch<'a>(&'a self, id: &'a str, at: i64, ip: Option<&'a str>) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            match ip {
                Some(ip) => {
                    self.state
                        .execute(
                            "Sessions.update(p => ({ lastSeenAt: at, ip: ip })).filter(p => p.id == id)",
                            json!({ "id": id, "at": iso_of_ms(at), "ip": ip }),
                        )
                        .await?
                }
                None => {
                    self.state
                        .execute(
                            "Sessions.update(p => ({ lastSeenAt: at })).filter(p => p.id == id)",
                            json!({ "id": id, "at": iso_of_ms(at) }),
                        )
                        .await?
                }
            };
            Ok(())
        })
    }
    fn revoke<'a>(&'a self, id: &'a str, by: &'a str, at: i64) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.state
                .execute(
                    "Sessions.update(p => ({ revokedAt: at, revokedBy: by })).filter(p => p.id == id && p.revokedAt == null)",
                    json!({ "id": id, "by": by, "at": iso_of_ms(at) }),
                )
                .await
                .map(|_| ())
        })
    }
    fn set_activity<'a>(&'a self, id: &'a str, activity: &'a Value) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.state
                .execute(
                    "Sessions.update(p => ({ activity: activity })).filter(p => p.id == id)",
                    json!({ "id": id, "activity": json_text(activity) }),
                )
                .await
                .map(|_| ())
        })
    }
    fn set_choices<'a>(
        &'a self,
        id: &'a str,
        choices: &'a BTreeMap<String, Choice>,
    ) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.state
                .execute(
                    "Sessions.update(p => ({ choices: choices })).filter(p => p.id == id)",
                    json!({ "id": id, "choices": json_text(choices) }),
                )
                .await
                .map(|_| ())
        })
    }
    fn renew<'a>(&'a self, id: &'a str, principal: &'a Principal, expires_at: i64) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.state
                .execute(
                    "Sessions.update(p => ({ principal: principal, expiresAt: expiresAt })).filter(p => p.id == id)",
                    json!({ "id": id, "principal": json_text(principal), "expiresAt": iso_of_ms(expires_at) }),
                )
                .await
                .map(|_| ())
        })
    }
    fn mark_connected<'a>(&'a self, replica: &'a str, ids: &'a [String], at: i64) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.state
                .execute(
                    "SessionConnections.delete().filter(p => p.replica == replica)",
                    json!({ "replica": replica }),
                )
                .await?;
            for id in ids {
                self.state
                    .execute(
                        "SessionConnections.insert()",
                        json!({ "sessionId": id, "replica": replica, "seenAt": iso_of_ms(at) }),
                    )
                    .await?;
            }
            Ok(())
        })
    }
    fn connected_since(&self, since: i64) -> BoxFuture<'_, GatewayResult<HashSet<String>>> {
        Box::pin(async move {
            let rows = self
                .state
                .rows(
                    "SessionConnections.filter(p => p.seenAt >= since).map(p => p.sessionId)",
                    json!({ "since": iso_of_ms(since) }),
                )
                .await?;
            Ok(rows
                .iter()
                .filter_map(|r| r.get("sessionId").and_then(Value::as_str).map(str::to_owned))
                .collect())
        })
    }
    fn purge(&self, ended_before: i64) -> BoxFuture<'_, GatewayResult<()>> {
        Box::pin(async move {
            let before = json!({ "before": iso_of_ms(ended_before) });
            self.state
                .execute(
                    "Sessions.delete().filter(p => p.revokedAt < before || p.expiresAt < before)",
                    before.clone(),
                )
                .await?;
            self.state
                .execute("SessionConnections.delete().filter(p => p.seenAt < before)", before)
                .await?;
            Ok(())
        })
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// a folder of its own for each test, in the temporary one
    pub fn test_dir() -> String {
        let dir = std::env::temp_dir().join(format!("dg-state-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.to_string_lossy().into_owned()
    }

    async fn memory() -> OrmState {
        OrmState::start("SQLjs", json!({}), &test_dir(), "memory".into())
            .await
            .expect("the state")
    }

    #[tokio::test]
    async fn the_authorization_in_the_state() {
        let store = OrmAccessStore::new(Arc::new(memory().await));
        assert_eq!(store.version().await.unwrap(), 0);
        let item = StoredAccessItem {
            kind: "user".into(),
            name: "ana".into(),
            config: json!({ "roles": ["northwind.shop.reader"] }),
            updated_at: "2026-12-15T10:00:00.000Z".into(),
            updated_by: "root".into(),
        };
        let change = |id: &str, at: &str| ConfigChange {
            id: id.into(),
            area: "roles".into(),
            key: "user:ana".into(),
            before: None,
            after: Some(json!({ "roles": [] })),
            by: "root".into(),
            at: at.into(),
            reason: Some("why".into()),
        };
        store
            .put(&item, &change("c1", "2026-12-15T10:00:00.000Z"))
            .await
            .unwrap();
        let mut changed = item.clone();
        changed.config = Value::Null;
        store
            .put(&changed, &change("c2", "2026-12-15T10:01:00.000Z"))
            .await
            .unwrap();
        assert_eq!(store.items().await.unwrap(), vec![changed]);
        assert_eq!(store.version().await.unwrap(), 2);
        // another item stays when one is removed
        let mut role = item.clone();
        role.kind = "role".into();
        role.name = "northwind.shop".into();
        role.config = json!({ "actions": [] });
        store
            .put(&role, &change("c2b", "2026-12-15T10:01:30.000Z"))
            .await
            .unwrap();
        assert!(
            store
                .remove("user", "ana", &change("c3", "2026-12-15T10:02:00.000Z"))
                .await
                .unwrap()
        );
        assert_eq!(store.items().await.unwrap(), vec![role]);
        let changes = store.changes(2).await.unwrap();
        assert_eq!(
            changes.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(),
            vec!["c3", "c2b"]
        );
        assert_eq!(changes[0].reason.as_deref(), Some("why"));
        assert_eq!(store.version().await.unwrap(), 4);
    }

    #[tokio::test]
    async fn the_state_of_the_ui_in_the_state() {
        let ui = OrmUiStates::new(Arc::new(memory().await));
        assert_eq!(ui.read("ana").await.unwrap(), None);
        let tabs = json!({ "tabs": [{ "id": "t1", "query": "Countries" }] });
        ui.write("ana", &tabs, "2026-12-15T10:00:00.000Z").await.unwrap();
        assert_eq!(
            ui.read("ana").await.unwrap(),
            Some((tabs, "2026-12-15T10:00:00.000Z".to_owned()))
        );
        let other = json!({ "tabs": [] });
        ui.write("ana", &other, "2026-12-15T11:00:00.000Z").await.unwrap();
        assert_eq!(
            ui.read("ana").await.unwrap(),
            Some((other, "2026-12-15T11:00:00.000Z".to_owned()))
        );
        assert_eq!(ui.read("bob").await.unwrap(), None);
        // another credential's state stays when one is removed
        ui.write("bob", &json!({ "tabs": ["b"] }), "2026-12-15T12:00:00.000Z")
            .await
            .unwrap();
        ui.remove("ana").await.unwrap();
        assert_eq!(ui.read("ana").await.unwrap(), None);
        assert!(ui.read("bob").await.unwrap().is_some());
    }

    #[tokio::test]
    async fn sessions_in_the_state() {
        let state = memory().await;
        state
            .execute(
                "Sessions.insert()",
                json!({ "id": "s1", "tokenHash": "h1", "credential": "ana", "principal": "{}", "createdAt": "2026-12-10T10:00:00.000Z",
                    "lastSeenAt": "2026-12-10T10:00:00.000Z", "expiresAt": "2026-12-10T22:00:00.000Z" }),
            )
            .await
            .expect("insert");
        let rows = state
            .rows(
                "Sessions.filter(p => p.tokenHash == tokenHash)",
                json!({ "tokenHash": "h1" }),
            )
            .await
            .expect("by token");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["credential"], "ana");
        state
            .execute(
                "Sessions.update(p => ({ lastSeenAt: at, ip: ip })).filter(p => p.id == id)",
                json!({ "id": "s1", "at": "2026-12-10T10:05:00.000Z", "ip": "10.0.0.1" }),
            )
            .await
            .expect("touch");
        state
            .execute(
                "Sessions.update(p => ({ revokedAt: at, revokedBy: by })).filter(p => p.id == id && p.revokedAt == null)",
                json!({ "id": "s1", "at": "2026-12-10T10:06:00.000Z", "by": "admin" }),
            )
            .await
            .expect("revoke");
        let rows = state
            .rows("Sessions.filter(p => p.id == id)", json!({ "id": "s1" }))
            .await
            .expect("by id");
        assert_eq!(rows[0]["ip"], "10.0.0.1");
        assert_eq!(rows[0]["revokedBy"], "admin");
        let live = state
            .rows("Sessions.filter(p => p.revokedAt == null)", json!({}))
            .await
            .expect("live");
        assert!(live.is_empty());
        state
            .execute(
                "SessionConnections.insert()",
                json!({ "sessionId": "s1", "replica": "r1", "seenAt": "2026-12-10T10:06:00.000Z" }),
            )
            .await
            .expect("connected");
        let seen = state
            .rows(
                "SessionConnections.filter(p => p.seenAt >= since).map(p => p.sessionId)",
                json!({ "since": "2026-12-10T10:05:00.000Z" }),
            )
            .await
            .expect("seen");
        assert_eq!(seen[0]["sessionId"], "s1");
        state
            .execute(
                "Sessions.delete().filter(p => p.revokedAt < before)",
                json!({ "before": "2026-12-11T00:00:00.000Z" }),
            )
            .await
            .expect("purge");
        assert!(
            state
                .rows("Sessions.filter(p => p.id == id)", json!({ "id": "s1" }))
                .await
                .expect("gone")
                .is_empty()
        );
        state.end().await;
    }

    #[tokio::test]
    async fn a_file_survives_a_restart() {
        let dir = test_dir();
        let file = format!("{dir}/state.sqlite");
        let first = OrmState::start("SQLjs", json!({ "file": file }), &dir, "file".into())
            .await
            .unwrap();
        first
            .execute(
                "SessionConnections.insert()",
                json!({ "sessionId": "s1", "replica": "r1", "seenAt": "2026-12-10T10:00:00.000Z" }),
            )
            .await
            .unwrap();
        first.end().await;
        // another start on the same file: the tables are there (push creates nothing), and so is the row
        let second = OrmState::start("SQLjs", json!({ "file": file }), &dir, "file".into())
            .await
            .unwrap();
        let rows = second
            .rows(
                "SessionConnections.filter(p => p.replica == replica)",
                json!({ "replica": "r1" }),
            )
            .await
            .unwrap();
        assert_eq!(rows.len(), 1);
        second.end().await;
        let _ = std::fs::remove_dir_all(dir);
    }
}
