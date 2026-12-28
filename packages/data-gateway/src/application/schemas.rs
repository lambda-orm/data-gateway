//! The schemas the gateway serves: each one a λORM (`lambdaorm::Orm`) loaded from its workspace, its state (starting,
//! ready, error) and the events the transports tell (orig: `application/runtime/schemaRouter.ts`, `supervisor.ts`).
//!
//! The Node gateway runs each schema in a worker; here every schema is an `Arc<Orm>` in the same process (λORM in Rust
//! has no event loop to protect), and a reload swaps it: the requests in flight finish with the one they took.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use std::time::Instant;

use lambdaorm::Orm;
use lambdaorm::execution::change::DataChange;
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::broadcast;

use super::catalog::Catalog;
use crate::domain::config::{AuthenticationConfig, ScriptsConfig, ToolFilter};
use crate::domain::error::{GatewayError, GatewayResult};

pub const SCHEMA_FILE: &str = "lambdaORM.yaml";

/// Now as ISO 8601 (UTC, ms), as JavaScript's `toISOString`
pub fn now_iso() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    iso_of_ms(now.as_millis() as i64)
}

/// epoch ms as ISO 8601 (UTC)
pub fn iso_of_ms(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // civil from days (Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{millis:03}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// ISO 8601 (UTC, as iso_of_ms writes it: `YYYY-MM-DDTHH:MM:SS[.mmm]Z`) as epoch ms; another text, None
pub fn ms_of_iso(iso: &str) -> Option<i64> {
    let b = iso.as_bytes();
    if b.len() < 20
        || b[4] != b'-'
        || b[7] != b'-'
        || b[10] != b'T'
        || b[13] != b':'
        || b[16] != b':'
        || !iso.ends_with('Z')
    {
        return None;
    }
    let num = |from: usize, to: usize| iso.get(from..to)?.parse::<i64>().ok();
    let (y, m, d) = (num(0, 4)?, num(5, 7)?, num(8, 10)?);
    let (h, min, sec) = (num(11, 13)?, num(14, 16)?, num(17, 19)?);
    let millis = match iso.get(19..iso.len() - 1)? {
        "" => 0,
        frac if frac.starts_with('.') && frac.len() >= 2 => {
            let digits = &frac[1..frac.len().min(4)];
            digits.parse::<i64>().ok()? * 10_i64.pow(3 - digits.len() as u32)
        }
        _ => return None,
    };
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || h > 23 || min > 59 || sec > 60 {
        return None;
    }
    // days from civil (Howard Hinnant)
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 86_400 + h * 3600 + min * 60 + sec) * 1000) + millis)
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

/// What a schema runs with, once schema → global is applied (orig: `SchemaSettings`)
#[derive(Clone, Debug)]
pub struct SchemaSettings {
    /// the transports that expose it (management always)
    pub transports: Vec<String>,
    pub scripts: ScriptsConfig,
    pub transactions: crate::domain::config::TransactionsConfig,
    /// the role of λORM of a caller without roles; none, default (the domain)
    pub view: Option<String>,
    /// the stage of a caller without one; none, the first of the schema
    pub stage: Option<String>,
    pub authentication: Option<AuthenticationConfig>,
    pub timeout_ms: u64,
    pub mcp_max_rows: u64,
    pub free_queries: bool,
    pub tools: ToolFilter,
    /// the keys of the context of λORM its clients choose (`orm.schemas[].authorization.context`)
    pub context_keys: BTreeMap<String, ContextKey>,
    /// its files: its own (`orm.schemas[].files`) or the global ones
    pub files: Arc<crate::domain::files::FilesConfig>,
    /// where the values of its variables are, and the storages of its backups
    pub environment: Arc<super::settings::Settings>,
}

/// A key of the context a client chooses in its requests: the query that says whether its value is of who calls (its
/// value in `value`, run as default.owner with the context of the identity) and the seconds its answer is kept
#[derive(Clone, Debug)]
pub struct ContextKey {
    pub query: String,
    pub ttl_secs: u64,
}

/// The state of a schema as `/schemas` and `schema.statusChanged` say it
#[derive(Clone, Debug, Serialize)]
pub struct SchemaState {
    pub path: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub since: String,
    pub restarts: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending: Option<String>,
}

/// A notification the transports tell: `schema.statusChanged`, `workspace.changed`
#[derive(Clone, Debug)]
pub struct GatewayEvent {
    pub method: String,
    pub params: Value,
    /// the schema it is about
    pub path: String,
}

pub struct ServedSchema {
    pub path: String,
    pub workspace: PathBuf,
    pub settings: SchemaSettings,
    pub catalog: Arc<Catalog>,
    state: RwLock<SchemaState>,
    orm: RwLock<Option<Arc<Orm>>>,
    events: broadcast::Sender<GatewayEvent>,
    /// the interactive transactions open in it (G1)
    pub transactions: Arc<super::transactions::Transactions>,
    /// the writes of its λORM after their commit (those of one together): what the subscriptions listen to
    pub data_changes: broadcast::Sender<Arc<Vec<DataChange>>>,
    /// the answers of the queries of the keys of the context its clients chose, until when each is kept
    pub context_kept: std::sync::Mutex<std::collections::HashMap<String, (bool, Instant)>>,
    /// the variables it was loaded with that the deployment gives, and their names: when they change, it is loaded again
    loaded_with: RwLock<(BTreeSet<String>, BTreeMap<String, String>)>,
    /// one reload for a change of its secrets, whoever sees it first
    following: tokio::sync::Mutex<()>,
    /// the backups of its sources: those running go on when it is loaded again
    backups: Arc<lambdaorm::backup::Backups>,
    /// the queries going to files of a storage
    pub exports: super::exports::Running,
}

impl std::fmt::Debug for ServedSchema {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ServedSchema")
            .field("path", &self.path)
            .finish_non_exhaustive()
    }
}

impl ServedSchema {
    pub fn new(
        path: String,
        workspace: PathBuf,
        settings: SchemaSettings,
        catalog: Arc<Catalog>,
        events: broadcast::Sender<GatewayEvent>,
    ) -> Self {
        let state = SchemaState {
            path: path.clone(),
            status: "starting".into(),
            reason: None,
            since: now_iso(),
            restarts: 0,
            pending: None,
        };
        let backups = super::backups::of_schema(&path, &events);
        ServedSchema {
            backups,
            exports: super::exports::Running::default(),
            path,
            workspace,
            settings,
            catalog,
            state: RwLock::new(state),
            orm: RwLock::new(None),
            events,
            transactions: Arc::default(),
            context_kept: std::sync::Mutex::default(),
            loaded_with: RwLock::default(),
            following: tokio::sync::Mutex::default(),
            data_changes: broadcast::channel(256).0,
        }
    }

    /// The route, as the logs and the messages say it
    pub fn label(&self) -> &str {
        if self.path.is_empty() { "/" } else { &self.path }
    }

    pub fn state(&self) -> SchemaState {
        self.state.read().expect("schema state").clone()
    }

    pub fn exposed_on(&self, transport: &str) -> bool {
        transport == "management" || self.settings.transports.iter().any(|t| t == transport)
    }

    /// Its λORM, when it is ready; else 503 with why
    pub fn orm(&self) -> GatewayResult<Arc<Orm>> {
        if let Some(orm) = self.orm.read().expect("schema orm").as_ref() {
            return Ok(Arc::clone(orm));
        }
        let state = self.state();
        Err(GatewayError::unavailable(format!(
            "the schema \"{}\" is {}{}",
            self.label(),
            state.status,
            state.reason.map(|r| format!(": {r}")).unwrap_or_default()
        )))
    }

    fn set_state(&self, status: &str, reason: Option<String>, pending: Option<String>) {
        let params = {
            let mut state = self.state.write().expect("schema state");
            if state.status != status {
                state.since = now_iso();
            }
            if status == "ready" && state.status != "starting" {
                state.restarts += 1;
            }
            state.status = status.to_owned();
            state.reason = reason;
            state.pending = pending;
            json!({ "path": state.path, "status": state.status, "reason": state.reason, "pending": state.pending })
        };
        let _ = self.events.send(GatewayEvent {
            method: "schema.statusChanged".into(),
            params,
            path: self.path.clone(),
        });
    }

    /// The secrets of the deployment that it uses, as they are now
    fn secrets_now(&self, names: &BTreeSet<String>) -> BTreeMap<String, String> {
        let mut values = self.settings.environment.secret_values();
        values.retain(|name, _| names.contains(name));
        values
    }

    fn remember_secrets(&self) {
        let text = std::fs::read_to_string(self.workspace.join("lambdaORM.yaml")).unwrap_or_default();
        let names = self.settings.environment.names_used(&text);
        let values = self.secrets_now(&names);
        *self.loaded_with.write().expect("schema secrets") = (names, values);
    }

    /// Loads it again if the deployment changed a secret it uses (a password that was rotated). One that is no longer
    /// there, or is being written, changes nothing: the value there was goes on.
    pub async fn follow_secrets(&self) {
        let _one = self.following.lock().await;
        let changed: Vec<String> = {
            let loaded = self.loaded_with.read().expect("schema secrets");
            let now = self.secrets_now(&loaded.0);
            if loaded.1.keys().any(|name| !now.contains_key(name)) {
                return;
            }
            now.into_iter()
                .filter(|(name, value)| loaded.1.get(name) != Some(value))
                .map(|(name, _)| name)
                .collect()
        };
        if changed.is_empty() {
            return;
        }
        let names = changed.join(", ");
        match self.load().await {
            Ok(()) => crate::infrastructure::log::info(&format!(
                "schema \"{}\" loaded again: the deployment changed {names}",
                self.label()
            )),
            Err(error) => crate::infrastructure::log::error(&format!(
                "schema \"{}\" was not loaded with the new {names}: {}",
                self.label(),
                error.message
            )),
        }
    }

    /// Loads (or reloads) its λORM from the workspace. A reload that fails keeps the one serving: its error is
    /// `pending`; a first load that fails leaves the schema in error.
    pub async fn load(&self) -> GatewayResult<()> {
        self.remember_secrets();
        let loaded = load_orm_with(self, Some(Arc::clone(&self.backups))).await;
        let serving = self.orm.read().expect("schema orm").is_some();
        match loaded {
            Ok(orm) => {
                let changes = self.data_changes.clone();
                orm.on_data_change(Arc::new(move |list: Vec<DataChange>| {
                    // nobody subscribed: nothing to send
                    let _ = changes.send(Arc::new(list));
                }));
                let old = self.orm.write().expect("schema orm").replace(Arc::new(orm));
                self.set_state("ready", None, None);
                if let Some(old) = old {
                    // the requests in flight finish with it; its pools close when the last one leaves
                    let backups = Arc::clone(&self.backups);
                    tokio::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                        super::backups::ended(&backups).await;
                        let _ = old.end().await;
                    });
                }
                Ok(())
            }
            Err(error) => {
                if serving {
                    self.set_state("ready", None, Some(error.message.clone()));
                } else {
                    self.set_state("error", Some(error.message.clone()), None);
                }
                Err(error)
            }
        }
    }

    /// Something of its workspace changed (`workspace.changed`): kind schema, env, files
    pub fn workspace_changed(&self, kind: &str, files: &[String]) {
        let _ = self.events.send(GatewayEvent {
            method: "workspace.changed".into(),
            params: json!({ "path": self.path, "kind": kind, "files": files, "at": now_iso() }),
            path: self.path.clone(),
        });
    }

    pub async fn stop(&self) {
        super::backups::stop_all(&self.backups).await;
        let orm = self.orm.write().expect("schema orm").take();
        if let Some(orm) = orm {
            let _ = orm.end().await;
        }
    }
}

/// The connections and the destinations of the backups that need a variable the environment of the gateway doesn't have,
/// with those of the schema as they are now (the secrets of the deployment, its .env): one set in management (the IDE, a
/// schema just created) is used without restarting the gateway. And the destinations that say a storage of the gateway. Only the pool gets the
/// values: the schema keeps what is written, so nothing that writes it shows them.
fn connect_with(orm: &Orm, context: &super::settings::LoadContext) -> Result<(), lambdaorm::Error> {
    let sources = orm
        .state()
        .schema
        .infrastructure
        .iter()
        .flat_map(lambdaorm_base::InfrastructureSchema::sources);
    for source in sources {
        let (Some(dialect), Ok(connection)) = (source.dialect, serde_json::to_value(&source.connection)) else {
            continue;
        };
        // a variable that is nowhere: λORM says which one when the source is used
        let connection = Some(connection)
            .filter(|c| c.to_string().contains('$'))
            .and_then(|c| super::admin::connections::connection_of(dialect, &c, &context.variables).ok());
        let written = source.backup.to_json();
        let backup = if written.contains('$') || written.contains("\"storage\"") {
            // a destination that is wrong doesn't keep the schema from being served
            context
                .destination(&source.backup)
                .map_err(|why| {
                    crate::infrastructure::log::warn(&format!("the backups of the source {}: {why}", source.name))
                })
                .ok()
        } else {
            None
        };
        if connection.is_some() || backup.is_some() {
            orm.connections().load(&lambdaorm_base::Source {
                connection: connection.unwrap_or_else(|| source.connection.clone()),
                backup: backup.unwrap_or_else(|| source.backup.clone()),
                ..source.clone()
            })?;
        }
    }
    Ok(())
}

/// The λORM of a schema apart from the one serving
pub(crate) async fn load_orm(schema: &ServedSchema) -> GatewayResult<Orm> {
    load_orm_with(schema, None).await
}

async fn load_orm_with(schema: &ServedSchema, backups: Option<Arc<lambdaorm::backup::Backups>>) -> GatewayResult<Orm> {
    let workspace = &schema.workspace;
    let context = schema.settings.environment.context(&schema.path, workspace);
    let source = workspace.to_string_lossy().into_owned();
    // loading reads and checks the schema (files, expressions): off the threads of the requests
    let orm = tokio::task::spawn_blocking(move || {
        let mut dependencies = lambdaorm::orm::infrastructure::default_dependencies();
        if let Some(backups) = backups {
            dependencies.backups = backups;
        }
        let mut orm = Orm::with_dependencies(dependencies);
        orm.init(&source)?;
        // a schema without `infrastructure.observability` is traced and measured as the gateway (L73): its spans
        // under the request's, its metrics with the gateway's
        let own = orm
            .state()
            .schema
            .infrastructure
            .as_ref()
            .is_some_and(|i| i.observability.is_some());
        if !own && let Some(config) = crate::infrastructure::telemetry::for_schema() {
            orm.observe_with(config);
        }
        connect_with(&orm, &context)?;
        Ok::<_, lambdaorm::Error>(orm)
    })
    .await
    .map_err(|e| GatewayError::internal(format!("the schema could not be loaded: {e}")))??;
    Box::pin(orm.start()).await?;
    Ok(orm)
}

/// Every schema served, the version of the gateway and its events
pub struct Directory {
    /// the schemas served: a workspace created or removed in management changes them
    schemas: RwLock<Vec<Arc<ServedSchema>>>,
    pub version: String,
    started: Instant,
    pub events: broadcast::Sender<GatewayEvent>,
}

impl std::fmt::Debug for Directory {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Directory")
            .field("schemas", &self.schemas)
            .finish_non_exhaustive()
    }
}

/// Why a new route can't be served next to the others
pub fn route_issue<'a>(existing: impl Iterator<Item = &'a str>, path: &str) -> Option<String> {
    for other in existing {
        if other == path {
            return Some(format!("there is a schema at \"{path}\" already"));
        }
        if other.is_empty() || path.is_empty() {
            return Some("a schema at the root is the only one of the gateway".into());
        }
        if other.starts_with(&format!("{path}/")) || path.starts_with(&format!("{other}/")) {
            return Some(format!(
                "the route \"{path}\" and \"{other}\": one is a prefix of the other"
            ));
        }
    }
    None
}

impl Directory {
    /// The secrets of the deployment, looked at every so often: a schema that uses one that changed is loaded again
    pub fn spawn_follow_secrets(self: &Arc<Self>, every: std::time::Duration) {
        let directory = Arc::downgrade(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(every).await;
                let Some(directory) = directory.upgrade() else {
                    return;
                };
                for schema in directory.all() {
                    schema.follow_secrets().await;
                }
            }
        });
    }

    pub fn new(schemas: Vec<Arc<ServedSchema>>, events: broadcast::Sender<GatewayEvent>) -> Self {
        Directory {
            schemas: RwLock::new(schemas),
            version: env!("CARGO_PKG_VERSION").to_owned(),
            started: Instant::now(),
            events,
        }
    }

    pub fn find(&self, path: &str) -> Option<Arc<ServedSchema>> {
        self.all().into_iter().find(|s| s.path == path)
    }

    /// The schemas served now
    pub fn all(&self) -> Vec<Arc<ServedSchema>> {
        self.schemas.read().expect("directory").clone()
    }

    pub fn exposed_on(&self, transport: &str) -> impl Iterator<Item = Arc<ServedSchema>> + use<> {
        let transport = transport.to_owned();
        self.all().into_iter().filter(move |s| s.exposed_on(&transport))
    }

    pub fn states(&self) -> Vec<SchemaState> {
        self.all().iter().map(|s| s.state()).collect()
    }

    /// A schema more, if its route is free and is not a prefix of another (nor another of it)
    pub fn add(&self, schema: Arc<ServedSchema>) -> GatewayResult<()> {
        let mut schemas = self.schemas.write().expect("directory");
        if let Some(issue) = route_issue(schemas.iter().map(|s| s.path.as_str()), &schema.path) {
            return Err(GatewayError::new(409, "ConflictError", issue));
        }
        schemas.push(schema);
        schemas.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(())
    }

    /// A schema less: no request finds it from now on
    pub fn remove(&self, path: &str) -> Option<Arc<ServedSchema>> {
        let mut schemas = self.schemas.write().expect("directory");
        let index = schemas.iter().position(|s| s.path == path)?;
        Some(schemas.remove(index))
    }

    pub fn version(&self) -> Value {
        json!({ "version": self.version })
    }

    pub fn uptime(&self) -> f64 {
        self.started.elapsed().as_secs_f64()
    }

    /// OK when every schema is ready, else DEGRADED
    pub fn health(&self) -> Value {
        let states = self.states();
        let ok = states.iter().all(|s| s.status == "ready");
        json!({ "message": if ok { "OK" } else { "DEGRADED" }, "time": now_iso(), "uptime": self.uptime(), "schemas": states })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_dates() {
        assert_eq!(iso_of_ms(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso_of_ms(1_764_000_000_123), "2025-11-24T16:00:00.123Z");
        assert_eq!(ms_of_iso("2025-11-24T16:00:00.123Z"), Some(1_764_000_000_123));
        assert_eq!(ms_of_iso("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(ms_of_iso("2024-02-29T23:59:59.5Z"), Some(1_709_251_199_500));
        for ms in [0, 951_782_400_000, 1_709_251_199_999, 4_102_444_800_001] {
            assert_eq!(ms_of_iso(&iso_of_ms(ms)), Some(ms));
        }
        assert_eq!(ms_of_iso("yesterday"), None);
    }
}
