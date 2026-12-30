//! Everything the gateway does for one schema (orig: `application/ports/input/dataGatewayPort.ts` and its use cases).
//! Transports (REST, WebSocket, MCP) only call these; each operation is authorized with who calls: its role of λORM
//! (`options.view`), its stage, its permissions; what the role reads and writes, entity by entity, λORM checks.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use lambdaorm::query::QueryPlan;
use lambdaorm::query::cross_source::CrossSource;
use lambdaorm::{Orm, QueryOptions, ScriptOptions};
use lambdaorm_base::domain::model::{SentenceAction, SentenceCategory, SentenceInfo};
use lambdaorm_base::{EntityAccess, SentenceType, ViewAccess};
use serde_json::{Map, Value, json};
use tokio::sync::mpsc;

use super::domain_text;
use super::limits::{Size, too_many_queries};
use super::schemas::{ServedSchema, now_iso};
use crate::domain::auth::{Principal, RoleLimits, choose_grant, choose_stage, is_owner, stages_of, with_implied};
use crate::domain::capabilities;
use crate::domain::error::{GatewayError, GatewayResult, refuses_the_credential};

/// the most rows of a batch of a read in streaming (options.batchSize)
const BATCH_SIZE_MAX: u64 = 10_000;
/// the most answers of the keys of the context kept
const CONTEXT_KEPT_MAX: usize = 10_000;

/// What a future gives, or None when the deadline passes before
async fn by<T>(deadline: Option<tokio::time::Instant>, future: impl std::future::Future<Output = T>) -> Option<T> {
    match deadline {
        Some(at) => tokio::time::timeout_at(at, future).await.ok(),
        None => Some(future.await),
    }
}

/// Who asks and through which transport
#[derive(Clone, Debug)]
pub struct Ctx {
    pub principal: Principal,
    pub transport: &'static str,
}

/// A request resolved in its schema: its λORM, the options λORM runs it with and what who calls may do
pub struct Resolved {
    pub orm: Arc<Orm>,
    pub options: QueryOptions,
    pub scope: Scope,
}

/// Where who calls works in a schema, and what it may do there (orig: `ScopeInfo`)
#[derive(Clone, Debug)]
pub struct Scope {
    pub view: String,
    pub views: Vec<String>,
    pub stage: String,
    pub stages: Vec<String>,
    pub permissions: Vec<String>,
    /// by entity ('*': every entity), what its role reads and writes
    pub access: BTreeMap<String, (bool, bool)>,
    pub roles: Vec<String>,
    pub limits: RoleLimits,
}

impl Scope {
    pub fn to_json(&self) -> Value {
        let access: Map<String, Value> = self
            .access
            .iter()
            .map(|(k, (r, w))| (k.clone(), json!({ "read": r, "write": w })))
            .collect();
        let mut out = json!({
            "view": self.view, "views": self.views, "stage": self.stage, "stages": self.stages,
            "permissions": self.permissions, "access": access, "roles": self.roles
        });
        self.limits.write(&mut out);
        out
    }

    pub fn can(&self, entity: &str, write: bool) -> bool {
        self.access
            .get(entity)
            .or_else(|| self.access.get("*"))
            .is_some_and(|(r, w)| if write { *w } else { *r || *w })
    }
}

impl Resolved {
    pub fn require(&self, ctx: &Ctx, permission: &str) -> GatewayResult<()> {
        if self.scope.permissions.iter().any(|p| p == permission) {
            Ok(())
        } else {
            Err(GatewayError::lacks(&ctx.principal.name, permission))
        }
    }

    /// A query built by λORM for this scope. A refusal of its role (AuthorizationError) for what who calls has no
    /// permission at all (a write with a credential that only reads) is the ForbiddenError of that permission, as the
    /// gateway checks it before λORM; one within its permission (a row out of its writeExp) stays λORM's.
    pub fn build(&self, ctx: &Ctx, query: &str) -> GatewayResult<Arc<lambdaorm::Query>> {
        match self.orm.build(query, &self.options) {
            Ok(built) => Ok(built),
            Err(lambdaorm::Error::Base(lambdaorm_base::Error::Authorization(refused))) => {
                let permission = if refused.action == "read" { "read" } else { "write" };
                self.require(ctx, permission)?;
                Err(lambdaorm::Error::Base(lambdaorm_base::Error::Authorization(refused)).into())
            }
            // a field of a relation of another source (p.country.name) can't be a JOIN: what λORM runs in its place
            Err(error) => match across_sources(&self.orm, query, &self.options) {
                Ok(Some(split)) => Ok(self.orm.build(&split.query, &self.options)?),
                _ => Err(error.into()),
            },
        }
    }

    fn plan(&self, query: &str) -> lambdaorm::Result<QueryPlan> {
        plan_of(&self.orm, query, &self.options)
    }
}

/// A query with fields of relations of another source as λORM runs it: its filters by them as an `in` of the keys
/// of a query before, its map, sort and having in memory over an include. None: the query has none
fn across_sources(orm: &Orm, query: &str, options: &QueryOptions) -> lambdaorm::Result<Option<AcrossSources>> {
    let cross = CrossSource {
        state: orm.state(),
        exp: orm.expressions(),
    };
    let mut split = AcrossSources {
        query: query.to_owned(),
        before: Vec::new(),
        in_memory: None,
    };
    if let Some(plan) = cross.filter_plan(query, options)? {
        // the keys are not known yet: one of each, only to have the shape of the query
        let keys = plan.steps.iter().map(|_| vec![h3lp::Value::Null]).collect();
        split.query = plan.solve(keys, &h3lp::Value::Null)?.0;
        split.before = plan.steps.into_iter().map(|step| step.pre_query).collect();
    }
    if let Some(plan) = cross.plan(&split.query, options)? {
        split.query = plan.fetch;
        split.in_memory = Some(plan.in_memory);
    }
    let found = !split.before.is_empty() || split.in_memory.is_some();
    Ok(found.then_some(split))
}

/// The plan of a query; across sources, the sentence of each one and what runs in memory after them
fn plan_of(orm: &Orm, query: &str, options: &QueryOptions) -> lambdaorm::Result<QueryPlan> {
    let Some(split) = across_sources(orm, query, options)? else {
        return orm.plan(query, options);
    };
    let mut plan = orm.plan(&split.query, options)?;
    for before in &split.before {
        plan.children.get_or_insert_default().push(orm.plan(before, options)?);
    }
    plan.in_memory = split.in_memory;
    Ok(plan)
}

/// λORM leaves out a source without a connection, and nothing can be planned on it. The same schema with a connection
/// that is never opened in those sources, only to plan; None: every source has its own.
fn with_every_source(orm: &Orm) -> lambdaorm::Result<Option<Orm>> {
    let state = orm.state();
    let mut schema = (*state.schema).clone();
    let Some(infrastructure) = schema.infrastructure.as_mut() else {
        return Ok(None);
    };
    let mut disconnected = false;
    for source in infrastructure.sources.iter_mut().flatten() {
        if h3lp::validator::is_empty(&source.connection) {
            source.connection = serde_json::from_value(json!({ "host": "127.0.0.1" }))
                .map_err(|e| lambdaorm::Error::Other(e.to_string()))?;
            disconnected = true;
        }
    }
    if !disconnected {
        return Ok(None);
    }
    infrastructure.observability = None;
    // where the results of the tests of the functions are: without them they would be blocked
    let base = state.schema_path.as_deref().and_then(std::path::Path::parent);
    if let Some(base) = base {
        let paths = infrastructure.paths.get_or_insert_default();
        let kept = paths.state.as_deref().filter(|s| !s.is_empty()).unwrap_or("orm_state");
        paths.state = Some(base.join(kept).to_string_lossy().into_owned());
    }
    let mut planner = Orm::new();
    planner.init_schema(schema)?;
    Ok(Some(planner))
}

/// Every query of the projects planned on a stage, without its database: `{ query, project, passed, error? }`. The
/// schema is what is checked, not a role: what a role may not read is no error of the query.
pub fn check_queries(orm: &Orm, stage: Option<&str>) -> lambdaorm::Result<Vec<Value>> {
    let stand_in = with_every_source(orm)?;
    let orm = stand_in.as_ref().unwrap_or(orm);
    let options = QueryOptions {
        stage: stage.map(str::to_owned),
        ..QueryOptions::default()
    };
    Ok(lambdaorm_base::app_queries(&orm.state().schema)
        .into_iter()
        .map(|info| {
            let error = plan_of(orm, info.element.body.as_deref().unwrap_or_default(), &options).err();
            let mut report = json!({ "query": info.full_name, "project": info.project, "passed": error.is_none() });
            if let Some(error) = error {
                report["error"] = Value::from(error.to_string());
            }
            report
        })
        .collect())
}

/// A query across sources, split as λORM runs it
struct AcrossSources {
    /// what runs on the source of its entity
    query: String,
    /// the queries that run before, on the other sources: the keys of its filters
    before: Vec<String>,
    /// what runs in memory after them
    in_memory: Option<Vec<String>>,
}

/// a text of the body, required
pub fn required_text<'a>(body: &'a Value, name: &str) -> GatewayResult<&'a str> {
    body.get(name)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| GatewayError::bad_request(format!("{name} is required (a string)")))
}

fn to_h3(value: Option<&Value>) -> GatewayResult<h3lp::Value> {
    match value {
        None | Some(Value::Null) => Ok(h3lp::Value::object(h3lp::Map::new())),
        Some(v) => serde_json::from_value(v.clone()).map_err(|e| GatewayError::bad_request(format!("data: {e}"))),
    }
}

/// How the rows of a large read are encoded, and where they go
pub type Parts = (lambdaorm::connection::PartEncoder, mpsc::UnboundedSender<Vec<u8>>);

/// A batch of a read in streaming, already as text: each row its JSON on a line (NDJSON); serialized and freed off the
/// threads of the runtime, so a transport only writes it
#[derive(Debug)]
pub struct Batch {
    pub rows: usize,
    /// a row per line, each line ended by \n (the JSON of a row never has a raw \n); or the batch in the binary format
    /// of the rows, when it was asked for ([`super::rows`])
    pub lines: Vec<u8>,
    /// not rows: an event of the trace (`options.trace`), its line `{"@trace":{…}}`
    pub trace: Option<Value>,
}

impl Batch {
    pub(super) async fn of(rows: Vec<h3lp::Value>) -> GatewayResult<Batch> {
        tokio::task::spawn_blocking(move || {
            let mut lines = Vec::new();
            for row in &rows {
                serde_json::to_writer(&mut lines, row)?;
                lines.push(b'\n');
            }
            Ok::<_, serde_json::Error>(Batch {
                rows: rows.len(),
                lines,
                trace: None,
            })
        })
        .await
        .map_err(|e| GatewayError::internal(format!("a batch could not be serialized: {e}")))?
        .map_err(|e| GatewayError::internal(format!("a batch could not be serialized: {e}")))
    }

    /// The rows in the binary format ([`super::rows`])
    async fn binary(rows: Vec<h3lp::Value>) -> GatewayResult<Batch> {
        let failed = |e: String| GatewayError::internal(format!("a batch could not be encoded: {e}"));
        tokio::task::spawn_blocking(move || {
            Ok(Batch {
                rows: rows.len(),
                lines: super::rows::batch(&rows).map_err(|e| failed(e.to_string()))?,
                trace: None,
            })
        })
        .await
        .map_err(|e| failed(e.to_string()))?
    }

    /// An event of the trace of a read in streaming (`options.trace`): a line `{"@trace":{…}}`
    fn trace(event: &lambdaorm::trace::TraceEvent) -> Batch {
        let event = serde_json::to_value(event).unwrap_or(Value::Null);
        let mut lines = json!({ "@trace": event }).to_string().into_bytes();
        lines.push(b'\n');
        Batch {
            rows: 0,
            lines,
            trace: Some(event),
        }
    }

    /// The rows as a JSON array: `[row,row…]`
    pub fn array(&self) -> String {
        let mut out = String::with_capacity(self.lines.len() + 2);
        out.push('[');
        let text = String::from_utf8_lossy(&self.lines);
        for (i, line) in text.lines().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(line);
        }
        out.push(']');
        out
    }
}

/// The error of a query that took more than the `timeout` of its role
fn role_timeout(ms: u64) -> GatewayError {
    GatewayError::new(
        504,
        "TimeoutError",
        format!("the query took more than {ms} ms (timeout of the role)"),
    )
    .with_details(json!({ "timeout": ms }))
}

/// An execute with `options.trace`: `{ result, trace }`, the spans of what λORM did (docs/TRACE.md); when it fails, its
/// error with the trace in its details
async fn execute_traced(r: &Resolved, query: &str, data: h3lp::Value) -> GatewayResult<h3lp::Value> {
    let (result, spans) = Box::pin(r.orm.execute_traced(query, data, &r.options, None)).await;
    let trace = serde_json::to_value(&spans).unwrap_or(Value::Null);
    match result {
        Ok(value) => {
            let mut answer = h3lp::Map::new();
            answer.insert("result".into(), value);
            answer.insert("trace".into(), to_h3(Some(&trace))?);
            Ok(h3lp::Value::object(answer))
        }
        Err(error) => {
            let mut error: GatewayError = error.into();
            match &mut error.details {
                Some(Value::Object(details)) => {
                    details.insert("trace".into(), trace);
                }
                Some(_) => {}
                None => error.details = Some(json!({ "trace": trace })),
            }
            Err(error)
        }
    }
}

/// A result of λORM as JSON, off the threads of the runtime: converting a large one and freeing it take long
async fn json_off(value: h3lp::Value) -> GatewayResult<Value> {
    tokio::task::spawn_blocking(move || json_of(&value))
        .await
        .map_err(|e| GatewayError::internal(format!("the answer could not be serialized: {e}")))?
}

/// A result of λORM as the text of its JSON (pretty: indented), off the threads of the runtime, where it is also freed
pub async fn rows_to_bytes(value: h3lp::Value, pretty: bool) -> GatewayResult<Vec<u8>> {
    tokio::task::spawn_blocking(move || {
        if pretty {
            serde_json::to_vec_pretty(&value)
        } else {
            serde_json::to_vec(&value)
        }
    })
    .await
    .map_err(|e| GatewayError::internal(format!("the answer could not be serialized: {e}")))?
    .map_err(|e| GatewayError::internal(format!("the answer could not be serialized: {e}")))
}

fn json_of<T: serde::Serialize + ?Sized>(value: &T) -> GatewayResult<Value> {
    serde_json::to_value(value).map_err(|e| GatewayError::internal(format!("the answer could not be serialized: {e}")))
}

fn full_access() -> BTreeMap<String, (bool, bool)> {
    BTreeMap::from([("*".to_owned(), (true, true))])
}

fn access_of(view: Option<&ViewAccess>) -> BTreeMap<String, (bool, bool)> {
    match view.and_then(|v| v.entities.as_ref()) {
        None => full_access(),
        Some(entities) => entities
            .iter()
            .map(|(name, e): (&String, &EntityAccess)| (name.clone(), (e.read, e.write)))
            .collect(),
    }
}

impl ServedSchema {
    /// The role and the stage of a request, and the options λORM runs it with (orig: `resolveScope`)
    pub fn resolve(&self, ctx: &Ctx, asked: Option<&Value>) -> GatewayResult<Resolved> {
        let orm = self.orm()?;
        let mut options: QueryOptions = match asked {
            None | Some(Value::Null) => QueryOptions::default(),
            Some(v) => {
                serde_json::from_value(v.clone()).map_err(|e| GatewayError::bad_request(format!("options: {e}")))?
            }
        };
        let state = orm.state();
        let views = state.get_schema_view_roles();
        let grants = self
            .catalog
            .grants_of(&ctx.principal, &self.path, self.settings.view.as_deref(), &views);
        let choice = ctx.principal.choices.get(&self.path);
        let grant = choose_grant(
            &ctx.principal.name,
            &grants,
            &self.path,
            options.view.as_deref(),
            choice.and_then(|c| c.view.as_deref()),
        )?;
        let schema_stages: Vec<String> = state.get_schema_stages().iter().map(|s| s.name.clone()).collect();
        let stages = stages_of(grant, self.settings.stage.as_deref(), &schema_stages);
        let stage = choose_stage(
            options.stage.as_deref().or(choice.and_then(|c| c.stage.as_deref())),
            &stages,
            &ctx.principal.name,
        )?;
        let access = match grant.own {
            Some((read, write)) => BTreeMap::from([("*".to_owned(), (read, write))]),
            None if is_owner(&grant.view) => full_access(),
            // a role of a view the schema doesn't have (the agents', before model_agents_view): reads nothing, but
            // keeps what the gateway gives it (the security agent adds the view)
            None if !views
                .iter()
                .any(|v| v.view == grant.view.split('.').next().unwrap_or_default()) =>
            {
                BTreeMap::new()
            }
            None => access_of(state.views().access(Some(&grant.view))?),
        };
        let mut permissions = with_implied(&grant.actions);
        if access.values().any(|(r, _)| *r) {
            permissions.insert("read".into());
        }
        if access.values().any(|(_, w)| *w) {
            permissions.insert("write".into());
        }
        // the limits are of the user: those of all its roles in the schema, whichever it works with
        let limits = grants
            .iter()
            .map(|g| g.limits)
            .reduce(RoleLimits::least_restrictive)
            .unwrap_or_default();
        // who asks may ask for less than its role, never for more
        let least = |asked: Option<u64>, of_role: Option<u64>| match (asked, of_role) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };
        options.view = (!is_owner(&grant.view)).then(|| grant.view.clone());
        options.stage = Some(stage.clone());
        // the context is of the identity, never of the request
        options.context = Some(Value::Object(identity_context(&ctx.principal)));
        options.actor = Some(Value::Object(ctx.principal.actor.clone()));
        options.max_rows = least(options.max_rows, limits.max_rows);
        options.max_total_rows = least(options.max_total_rows, limits.max_total_rows);
        let scope = Scope {
            view: grant.view.clone(),
            views: grants.iter().map(|g| g.view.clone()).collect(),
            stage,
            stages,
            permissions: permissions.into_iter().collect(),
            access,
            roles: vec![grant.role.clone()],
            limits,
        };
        Ok(Resolved { orm, options, scope })
    }

    fn read(&self, ctx: &Ctx) -> GatewayResult<Resolved> {
        let r = self.resolve(ctx, None)?;
        r.require(ctx, "read")?;
        Ok(r)
    }

    /// Counts a query of who calls against its `maxQueriesPerMinute`
    fn admit(&self, ctx: &Ctx, r: &Resolved) -> GatewayResult<()> {
        let Some(max) = r.scope.limits.max_queries_per_minute else {
            return Ok(());
        };
        self.catalog
            .queries
            .admit(&self.path, &ctx.principal.name, max, Instant::now())
            .map_err(|wait| too_many_queries(max, wait))
    }

    /// [`Self::timed`], with the timeout of the role when it is shorter
    async fn timed_as<T>(
        &self,
        r: &Resolved,
        future: impl std::future::Future<Output = GatewayResult<T>>,
    ) -> GatewayResult<T> {
        match r.scope.limits.timeout.filter(|ms| *ms < self.settings.timeout_ms) {
            None => self.timed(future).await,
            Some(ms) => tokio::time::timeout(Duration::from_millis(ms), future)
                .await
                .unwrap_or_else(|_| Err(role_timeout(ms))),
        }
    }

    async fn timed<T>(&self, future: impl std::future::Future<Output = GatewayResult<T>>) -> GatewayResult<T> {
        let ms = self.settings.timeout_ms;
        match tokio::time::timeout(Duration::from_millis(ms), future).await {
            Ok(result) => result,
            Err(_) => Err(GatewayError::new(
                504,
                "TimeoutError",
                format!("the request took more than server.timeout ({ms} ms)"),
            )),
        }
    }

    pub fn version(&self) -> Value {
        json!({ "version": env!("CARGO_PKG_VERSION") })
    }

    pub fn health(&self, uptime: f64) -> Value {
        let state = self.state();
        json!({ "message": if state.status == "ready" { "OK" } else { state.status.as_str() }, "time": now_iso(), "uptime": uptime })
    }

    /// Who the caller is in this schema: its name, its permissions, the view and the stage of its scope (or why it
    /// has none: refused)
    pub fn whoami(&self, ctx: &Ctx) -> Value {
        let (scope, refused) = match self.scope(ctx) {
            Ok(scope) => (Some(scope), None),
            Err(error) => (None, Some(error.message)),
        };
        let mut out = json!({
            "name": ctx.principal.name,
            "permissions": scope.as_ref().map_or_else(|| json!(ctx.principal.permissions), |s| json!(s.permissions)),
            "schema": self.path,
            "scripts": self.settings.scripts.enabled
        });
        if let Some(scope) = scope {
            let s = scope.to_json();
            let keys = ["view", "views", "stage", "stages", "roles", "access"];
            for key in keys.into_iter().chain(RoleLimits::KEYS) {
                if let Some(v) = s.get(key) {
                    out[key] = v.clone();
                }
            }
        }
        if let Some(refused) = refused {
            out["refused"] = Value::from(refused);
        }
        out
    }

    pub fn ping(&self) -> Value {
        json!({ "message": "pong", "time": now_iso() })
    }

    pub fn scope(&self, ctx: &Ctx) -> GatewayResult<Scope> {
        Ok(self.resolve(ctx, None)?.scope)
    }

    // ─── queries ─────────────────────────────────────────────────────────────

    /// plan, metadata, model, parameters, constraints: need read
    pub fn describe_query(&self, ctx: &Ctx, what: &str, body: &Value) -> GatewayResult<Value> {
        let query = required_text(body, "query")?;
        let r = self.resolve(ctx, body.get("options"))?;
        // the metadata says how each datum is stored and protected (the mapping, the masks and filters of the view):
        // a permission of its own, for reads and writes alike (describing a write writes nothing)
        r.require(ctx, if what == "metadata" { "metadata.read" } else { "read" })?;
        let orm = &r.orm;
        match what {
            "plan" => json_of(&r.plan(query)?),
            "metadata" => json_of(&orm.describe(query, &r.options)?),
            "model" => json_of(&orm.model(query, &r.options)?),
            "parameters" => json_of(&orm.parameters(query, &r.options)?),
            "constraints" => json_of(&orm.constraints(query, &r.options)?),
            other => Err(GatewayError::not_found(format!("no {other} of a query"))),
        }
    }

    /// Who calls with the keys of the context it chose in `options.context` (docs/DATA_GATEWAY_AUTHORIZATION.md §3.6):
    /// only those the schema declares (`authorization.context`), never one its identity has, and only when the query
    /// of the key says the value is of who calls (some row); 403 if not. None: who calls as it is.
    pub async fn with_context(&self, ctx: &Ctx, options: Option<&Value>) -> GatewayResult<Option<Ctx>> {
        let keys = &self.settings.context_keys;
        let Some(Value::Object(asked)) = options.and_then(|o| o.get("context")) else {
            return Ok(None);
        };
        if keys.is_empty() {
            return Ok(None);
        }
        let identity = ctx.principal.context.clone().unwrap_or_default();
        let mut chosen = Map::new();
        for (key, value) in asked {
            let Some(config) = keys.get(key) else { continue };
            if identity.contains_key(key) || value.is_null() {
                continue;
            }
            let shown = match value {
                Value::Number(n) => n.to_string(),
                Value::String(s) if !s.is_empty() => s.clone(),
                _ => {
                    return Err(GatewayError::new(
                        400,
                        "ValidationError",
                        format!("the context {key} must be a text or a number"),
                    ));
                }
            };
            if !self
                .context_allowed(ctx, &identity, key, value, config, options)
                .await?
            {
                return Err(GatewayError::forbidden(format!(
                    "\"{}\" may not use the context {key} = {shown}",
                    ctx.principal.name
                )));
            }
            chosen.insert(key.clone(), value.clone());
        }
        if chosen.is_empty() {
            return Ok(None);
        }
        let mut principal = ctx.principal.clone();
        let mut context = identity;
        context.extend(chosen);
        principal.context = Some(context);
        Ok(Some(Ctx {
            principal,
            transport: ctx.transport,
        }))
    }

    /// Whether the value of a key is of who calls: its query, as default.owner in the stage of the request with the
    /// context of the identity, gives some row; kept ttl seconds by stage, user, key, value and that context
    async fn context_allowed(
        &self,
        ctx: &Ctx,
        identity: &Map<String, Value>,
        key: &str,
        value: &Value,
        config: &super::schemas::ContextKey,
        options: Option<&Value>,
    ) -> GatewayResult<bool> {
        let stage = self.resolve(ctx, options)?.options.stage;
        let id = json!([stage, ctx.principal.name, key, value, identity]).to_string();
        let now = std::time::Instant::now();
        if let Some((ok, until)) = self.context_kept.lock().ok().and_then(|kept| kept.get(&id).copied())
            && until > now
        {
            return Ok(ok);
        }
        let orm = self.orm()?;
        let options = QueryOptions {
            stage,
            context: Some(Value::Object(identity.clone())),
            ..QueryOptions::default()
        };
        let data = to_h3(Some(&json!({ "value": value })))?;
        let rows = self
            .timed(async { Ok(Box::pin(orm.execute(&config.query, data, &options)).await?) })
            .await?;
        let ok = match &rows {
            h3lp::Value::List(list) => !list.is_empty(),
            h3lp::Value::Null => false,
            _ => true,
        };
        if config.ttl_secs > 0
            && let Ok(mut kept) = self.context_kept.lock()
        {
            if kept.len() >= CONTEXT_KEPT_MAX {
                kept.retain(|_, (_, until)| *until > now);
                if kept.len() >= CONTEXT_KEPT_MAX {
                    kept.clear();
                }
            }
            kept.insert(id, (ok, now + Duration::from_secs(config.ttl_secs)));
        }
        Ok(ok)
    }

    /// A query: one that only selects needs read; one that writes, write
    pub async fn execute(&self, ctx: &Ctx, body: &Value) -> GatewayResult<Value> {
        json_off(self.execute_rows(ctx, body).await?).await
    }

    /// What execute answers, as λORM gives it: a transport that writes it as text serializes it once
    /// ([`rows_to_bytes`]), without a tree of serde_json in between
    pub async fn execute_rows(&self, ctx: &Ctx, body: &Value) -> GatewayResult<h3lp::Value> {
        self.execute_in_parts(ctx, body, None).await
    }

    /// [`Self::execute_rows`], with the rows of a large read encoded by parts while they come from the database: the
    /// parts go out in order by the channel of `parts`, and the answer is the rows that did not. An error can come
    /// after some parts.
    pub async fn execute_in_parts(&self, ctx: &Ctx, body: &Value, parts: Option<Parts>) -> GatewayResult<h3lp::Value> {
        self.run_query(ctx, body, parts, true).await
    }

    /// [`Self::execute`] of the gateway itself for who calls (a notice of a change): not one of its queries per minute
    pub(super) async fn execute_uncounted(&self, ctx: &Ctx, body: &Value) -> GatewayResult<Value> {
        json_off(self.run_query(ctx, body, None, false).await?).await
    }

    async fn run_query(
        &self,
        ctx: &Ctx,
        body: &Value,
        parts: Option<Parts>,
        counted: bool,
    ) -> GatewayResult<h3lp::Value> {
        let chosen = self.with_context(ctx, body.get("options")).await?;
        let ctx = chosen.as_ref().unwrap_or(ctx);
        let query = required_text(body, "query")?;
        let r = self.resolve(ctx, body.get("options"))?;
        let built = r.build(ctx, query)?;
        r.require(
            ctx,
            if built.kind == SentenceType::Dql {
                "read"
            } else {
                "write"
            },
        )?;
        let data = to_h3(body.get("data"))?;
        if counted {
            self.admit(ctx, &r)?;
        }
        // the answer of a write is not measured: what it did is done
        let size = (built.kind == SentenceType::Dql).then(|| Size::new(&r.scope.limits));
        let parts = parts.map(|(encode, out)| match &size {
            Some(size) => (size.measured(&encode), out),
            None => (encode, out),
        });
        let started = Instant::now();
        let run = async |r: &Resolved, data: h3lp::Value| {
            if r.options.trace == Some(true) {
                self.timed_as(r, execute_traced(r, query, data)).await
            } else {
                self.timed_as(r, async {
                    Ok(match &parts {
                        Some((encode, out)) => {
                            let read = r
                                .orm
                                .execute_in_parts(query, data, &r.options, Arc::clone(encode), out.clone());
                            Box::pin(read).await?
                        }
                        None => Box::pin(r.orm.execute(query, data, &r.options)).await?,
                    })
                })
                .await
            }
        };
        let to_run_again = (built.kind == SentenceType::Dql).then(|| data.clone());
        let mut result = run(&r, data).await;
        // the password of the database was rotated: it is read again now. A read is run again with it; a write isn't (it
        // may have changed something in another source)
        if let Err(error) = &result
            && refuses_the_credential(error)
        {
            self.follow_secrets().await;
            if let Some(data) = to_run_again
                && let Ok(again) = self.resolve(ctx, body.get("options"))
                && !Arc::ptr_eq(&again.orm, &r.orm)
            {
                result = run(&again, data).await;
            }
        }
        if built.kind != SentenceType::Dql {
            self.audit(
                ctx,
                "execute",
                Some(&built),
                query,
                body,
                started,
                rows_of(&result),
                &[],
            );
        }
        match size {
            Some(size) => size.check(result.map_err(|e| size.error(e))?).await,
            None => result,
        }
    }

    /// A read in streaming: its batches in a channel of one (it reads what the transport sends); a write is 422
    pub async fn stream(&self, ctx: &Ctx, body: &Value) -> GatewayResult<mpsc::Receiver<GatewayResult<Batch>>> {
        self.stream_as(ctx, body, false).await
    }

    /// [`Self::stream`], its batches as NDJSON or in the binary format of the rows ([`super::rows`])
    pub async fn stream_as(
        &self,
        ctx: &Ctx,
        body: &Value,
        binary: bool,
    ) -> GatewayResult<mpsc::Receiver<GatewayResult<Batch>>> {
        let chosen = self.with_context(ctx, body.get("options")).await?;
        let ctx = chosen.as_ref().unwrap_or(ctx);
        let query = required_text(body, "query")?.to_owned();
        let r = self.resolve(ctx, body.get("options"))?;
        let built = r.build(ctx, &query)?;
        if built.kind != SentenceType::Dql {
            return Err(GatewayError::new(
                422,
                "StreamNotSupportedError",
                "a read in streaming runs a query that only selects",
            ));
        }
        r.require(ctx, "read")?;
        let data = to_h3(body.get("data"))?;
        let batch = match body.pointer("/options/batchSize") {
            None | Some(Value::Null) => None,
            Some(size) => match size.as_u64().filter(|n| (1..=BATCH_SIZE_MAX).contains(n)) {
                Some(n) => Some(n as usize),
                None => {
                    return Err(GatewayError::new(
                        400,
                        "ValidationError",
                        format!("options.batchSize is a number of rows from 1 to {BATCH_SIZE_MAX}"),
                    ));
                }
            },
        };
        self.admit(ctx, &r)?;
        let size = Size::new(&r.scope.limits);
        let limit = r.scope.limits.timeout;
        let deadline = limit.map(|ms| tokio::time::Instant::now() + Duration::from_millis(ms));
        let (sender, receiver) = mpsc::channel::<GatewayResult<Batch>>(1);
        // only with options.trace: without it, nothing more than before
        let trace_sender = (r.options.trace == Some(true)).then(|| sender.clone());
        // each batch is serialized in a task of its own while λORM reads the next one: STREAM_AHEAD batches in flight
        // at most, sent in their order
        let (pending, mut serialized) = mpsc::channel::<tokio::task::JoinHandle<GatewayResult<Batch>>>(STREAM_AHEAD);
        tokio::spawn(async move {
            while let Some(task) = serialized.recv().await {
                let item = task
                    .await
                    .unwrap_or_else(|e| Err(GatewayError::new(500, "Error", format!("a batch failed: {e}"))));
                let failed = item.is_err();
                if sender.send(item).await.is_err() || failed {
                    return;
                }
            }
        });
        // options.trace: its events go as lines of their own, as they happen (docs/TRACE.md)
        let tracer = trace_sender.map(|sender| {
            let (events, mut received) = mpsc::unbounded_channel::<lambdaorm::trace::TraceEvent>();
            tokio::spawn(async move {
                while let Some(event) = received.recv().await {
                    if sender.send(Ok(Batch::trace(&event))).await.is_err() {
                        return;
                    }
                }
            });
            lambdaorm::trace::Tracer::with_sink(events)
        });
        let Resolved { orm, options, .. } = r;
        // the read goes on in a task of its own: under the span of its request (L73) and with its trace in the log
        let cx = opentelemetry::Context::current();
        let trace = crate::infrastructure::log::TRACE.try_with(Clone::clone).ok();
        let reading = async move {
            let read = async {
                let opened = by(deadline, Box::pin(orm.execute_stream(&query, data, &options, batch))).await;
                let mut stream = match opened.map(|o| o.map_err(GatewayError::from)) {
                    Some(Ok(stream)) => stream,
                    failed => {
                        let mut error = match failed {
                            Some(Err(error)) => error,
                            _ => role_timeout(limit.unwrap_or_default()),
                        };
                        if error.message.contains("across sources") {
                            error.status = 422;
                            error.name = "StreamNotSupportedError".into();
                        }
                        let message = error.message.clone();
                        let _ = pending.send(tokio::spawn(async move { Err(error) })).await;
                        return Err(message);
                    }
                };
                let mut total = 0usize;
                loop {
                    let rows = match by(deadline, stream.next()).await {
                        Some(None) => break,
                        Some(Some(Ok(rows))) => size.add(&rows).map(|()| rows),
                        Some(Some(Err(error))) => Err(error.into()),
                        None => Err(role_timeout(limit.unwrap_or_default())),
                    };
                    let (task, failed) = match rows {
                        Ok(rows) => {
                            total += rows.len();
                            let task = if binary {
                                tokio::spawn(Batch::binary(rows))
                            } else {
                                tokio::spawn(Batch::of(rows))
                            };
                            (task, None)
                        }
                        Err(error) => {
                            let message = error.message.clone();
                            (tokio::spawn(async move { Err(error) }), Some(message))
                        }
                    };
                    if pending.send(task).await.is_err() {
                        let _ = stream.close().await;
                        return Ok(total);
                    }
                    if let Some(message) = failed {
                        let _ = stream.close().await;
                        return Err(message);
                    }
                }
                Ok(total)
            };
            match tracer {
                Some(tracer) => {
                    let root = lambdaorm::trace::span(
                        "execute",
                        || vec![("expression", query.clone().into()), ("stream", true.into())],
                        read,
                        |rows: &usize| vec![("rows", (*rows).into())],
                    );
                    let _ = tracer.run(root).await;
                }
                None => {
                    let _ = read.await;
                }
            }
        };
        let reading = opentelemetry::trace::FutureExt::with_context(reading, cx);
        match trace {
            Some(trace) => tokio::spawn(crate::infrastructure::log::TRACE.scope(trace, reading)),
            None => tokio::spawn(reading),
        };
        Ok(receiver)
    }

    /// Calls a procedure or a function of a database the schema declares (G3, L10 of λORM), in the source its stage
    /// says: `{ parameters: { name: value } | [values], options: { stage, view } }` → `{ out, outList, rows, value }`;
    /// needs call
    pub async fn call(&self, ctx: &Ctx, name: &str, body: &Value) -> GatewayResult<Value> {
        let chosen = self.with_context(ctx, body.get("options")).await?;
        let ctx = chosen.as_ref().unwrap_or(ctx);
        let r = self.resolve(ctx, body.get("options"))?;
        r.require(ctx, "call")?;
        let parameters = body
            .get("parameters")
            .cloned()
            .unwrap_or(Value::Object(serde_json::Map::new()));
        if !parameters.is_object() && !parameters.is_array() {
            return Err(GatewayError::bad_request(
                "parameters is an object ({ name: value }) or a list (in the order the schema declares them)",
            ));
        }
        self.admit(ctx, &r)?;
        let called = self
            .timed_as(&r, async {
                let called = r.orm.call(name, &parameters, &r.options).await?;
                let mut out = json!({ "out": called.out, "outList": called.out_list, "rows": called.rows });
                if let Some(value) = called.value {
                    out["value"] = value;
                }
                Ok(out)
            })
            .await?;
        Size::new(&r.scope.limits).check_done(called).await
    }

    /// A 3xpr script with access to orm: needs script, and scripts.enabled
    pub async fn script(&self, ctx: &Ctx, body: &Value) -> GatewayResult<Value> {
        let chosen = self.with_context(ctx, body.get("options")).await?;
        let ctx = chosen.as_ref().unwrap_or(ctx);
        let scripts = &self.settings.scripts;
        if !scripts.enabled {
            return Err(GatewayError::forbidden(
                "scripts are disabled in this gateway (scripts.enabled)",
            ));
        }
        let script = required_text(body, "script")?;
        if script.len() > scripts.max_length {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                format!("the script is longer than scripts.maxLength ({})", scripts.max_length),
            ));
        }
        let r = self.resolve(ctx, body.get("options"))?;
        r.require(ctx, "script")?;
        let data = to_h3(body.get("data"))?;
        // its timeout and maxIterations, never more than the limits of the gateway; its rollback (a test of the script)
        let asked = body.get("options");
        let number = |key: &str| asked.and_then(|o| o.get(key)).and_then(Value::as_u64);
        let most = r.scope.limits.timeout.unwrap_or(u64::MAX);
        let options = ScriptOptions {
            stages: Some(r.scope.stages.clone()),
            query: r.options.clone(),
            timeout: Some(
                number("timeout")
                    .map_or(scripts.timeout_ms, |ms| ms.min(scripts.timeout_ms))
                    .min(most),
            ),
            max_iterations: Some(
                number("maxIterations").map_or(scripts.max_iterations, |n| n.min(scripts.max_iterations)),
            ),
            rollback: asked.and_then(|o| o.get("rollback")).and_then(Value::as_bool),
        };
        self.admit(ctx, &r)?;
        let started = Instant::now();
        let result = self
            .timed_as(&r, async {
                let result = Box::pin(r.orm.execute_script(script, data, &options)).await?;
                json_of(&result)
            })
            .await;
        self.audit(
            ctx,
            "executeScript",
            None,
            script,
            body,
            started,
            result.as_ref().map(|_| None),
            &[],
        );
        Size::new(&r.scope.limits).check_done(result?).await
    }

    // ─── interactive transactions (G1) ──────────────────────────────────────────────────────────────────────────

    /// Begins an interactive transaction in the stage and view of `body` (as the options of a query): needs
    /// `transactions.enabled` and the action `transaction`; `{ id, expiresAt }`
    pub async fn begin(&self, ctx: &Ctx, body: &Value) -> GatewayResult<Value> {
        let config = &self.settings.transactions;
        if !config.enabled {
            return Err(GatewayError::forbidden(
                "interactive transactions are disabled in this gateway (transactions.enabled)",
            ));
        }
        let r = self.resolve(ctx, Some(body.get("options").unwrap_or(body)))?;
        r.require(ctx, "transaction")?;
        let owner = ctx.principal.name.clone();
        let (total, mine) = self.transactions.counts(&owner);
        if total >= config.max_total || mine >= config.max_per_credential {
            return Err(GatewayError::new(
                429,
                "TooManyTransactionsError",
                format!(
                    "too many interactive transactions open (transactions.maxTotal {}, maxPerCredential {})",
                    config.max_total, config.max_per_credential
                ),
            ));
        }
        let id = uuid::Uuid::new_v4().to_string();
        let tx = r.orm.begin_owned(&r.options);
        let open = Arc::new(super::transactions::OpenTransaction::new(
            id.clone(),
            tx,
            owner,
            r.scope.stage.clone(),
            r.scope.view.clone(),
        ));
        self.transactions.insert(open);
        let idle = Duration::from_millis(config.idle_timeout_ms);
        let life = Duration::from_millis(config.max_lifetime_ms);
        self.transactions.sweep(idle, life);
        let expires = std::time::SystemTime::now() + life;
        let expires_ms = expires
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
            .unwrap_or_default();
        Ok(
            json!({ "id": id, "stage": r.scope.stage, "view": r.scope.view, "expiresAt": super::schemas::iso_of_ms(expires_ms) }),
        )
    }

    /// An open transaction of who calls (for another credential it doesn't exist); with options, of its stage and view
    fn transaction_of(
        &self,
        ctx: &Ctx,
        id: &str,
        body: Option<&Value>,
    ) -> GatewayResult<Arc<super::transactions::OpenTransaction>> {
        let open = self
            .transactions
            .get(id)
            .filter(|t| t.owner == ctx.principal.name)
            .ok_or_else(|| {
                GatewayError::not_found(format!(
                    "transaction {id} not found (it ended, expired or is not yours)"
                ))
            })?;
        if let Some(options) = body.and_then(|b| b.get("options")) {
            for (key, fixed) in [("stage", &open.stage), ("view", &open.view)] {
                if let Some(other) = options.get(key).and_then(Value::as_str)
                    && other != fixed
                {
                    return Err(GatewayError::bad_request(format!(
                        "the transaction {id} is in the {key} {fixed}, not {other}: its stage and view are those of its begin"
                    )));
                }
            }
        }
        open.touch();
        Ok(open)
    }

    /// A query in an open transaction: one at a time (a second one meanwhile, 409)
    pub async fn execute_in(&self, ctx: &Ctx, id: &str, body: &Value) -> GatewayResult<Value> {
        json_off(self.execute_rows_in(ctx, id, body).await?).await
    }

    /// The same, its result as λORM gives it
    pub async fn execute_rows_in(&self, ctx: &Ctx, id: &str, body: &Value) -> GatewayResult<h3lp::Value> {
        let open = self.transaction_of(ctx, id, Some(body))?;
        let _busy = open.busy.try_lock().map_err(|_| {
            GatewayError::new(
                409,
                "TransactionBusyError",
                format!("the transaction {id} is running another statement"),
            )
        })?;
        let query = required_text(body, "query")?;
        let data = to_h3(body.get("data"))?;
        // what it does, for the audit (a read is not audited)
        let r = self.resolve(ctx, Some(&json!({ "stage": open.stage, "view": open.view })))?;
        let built = r.build(ctx, query).ok();
        self.admit(ctx, &r)?;
        let started = Instant::now();
        let result = self
            .timed_as(&r, async { Ok(Box::pin(open.tx.execute(query, data, None)).await?) })
            .await;
        if built.as_ref().is_none_or(|b| b.kind != SentenceType::Dql) {
            let transaction = [("transaction", Value::from(id))];
            self.audit(
                ctx,
                "execute",
                built.as_deref(),
                query,
                body,
                started,
                rows_of(&result),
                &transaction,
            );
        }
        let result = result?;
        open.touch();
        if built.is_none_or(|b| b.kind != SentenceType::Dql) {
            return Ok(result);
        }
        Size::new(&r.scope.limits).check(result).await
    }

    /// A script in an open transaction: it needs scripts.enabled and the action script too
    pub async fn script_in(&self, ctx: &Ctx, id: &str, body: &Value) -> GatewayResult<Value> {
        let scripts = &self.settings.scripts;
        if !scripts.enabled {
            return Err(GatewayError::forbidden(
                "scripts are disabled in this gateway (scripts.enabled)",
            ));
        }
        let open = self.transaction_of(ctx, id, Some(body))?;
        let script = required_text(body, "script")?;
        if script.len() > scripts.max_length {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                format!("the script is longer than scripts.maxLength ({})", scripts.max_length),
            ));
        }
        let r = self.resolve(ctx, Some(&json!({ "stage": open.stage, "view": open.view })))?;
        r.require(ctx, "script")?;
        let _busy = open.busy.try_lock().map_err(|_| {
            GatewayError::new(
                409,
                "TransactionBusyError",
                format!("the transaction {id} is running another statement"),
            )
        })?;
        let data = to_h3(body.get("data"))?;
        let options = ScriptOptions {
            stages: Some(r.scope.stages.clone()),
            query: open.tx.options().clone(),
            timeout: Some(scripts.timeout_ms.min(r.scope.limits.timeout.unwrap_or(u64::MAX))),
            max_iterations: Some(scripts.max_iterations),
            rollback: None,
        };
        self.admit(ctx, &r)?;
        let started = Instant::now();
        let result = Box::pin(open.tx.execute_script(script, data, &options))
            .await
            .map_err(GatewayError::from);
        let transaction = [("transaction", Value::from(id))];
        self.audit(
            ctx,
            "executeScript",
            None,
            script,
            body,
            started,
            result.as_ref().map(|_| None),
            &transaction,
        );
        let result = result?;
        open.touch();
        Size::new(&r.scope.limits).check_done(json_of(&result)?).await
    }

    /// Confirms an open transaction (it ends: also when the commit fails, then rolled back)
    pub async fn commit(&self, ctx: &Ctx, id: &str) -> GatewayResult<Value> {
        let open = self.transaction_of(ctx, id, None)?;
        self.transactions.remove(id);
        let _busy = open.busy.lock().await;
        if let Err(error) = open.tx.commit().await {
            let _ = open.tx.rollback().await;
            return Err(error.into());
        }
        Ok(json!({ "id": id, "committed": true }))
    }

    /// Rolls back an open transaction (it ends)
    pub async fn rollback(&self, ctx: &Ctx, id: &str) -> GatewayResult<Value> {
        let open = self.transaction_of(ctx, id, None)?;
        self.transactions.remove(id);
        let _busy = open.busy.lock().await;
        open.tx.rollback().await?;
        Ok(json!({ "id": id, "rolledBack": true }))
    }

    /// The queries of the projects who calls can use
    pub fn queries(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        let schema = &r.orm.state().schema;
        let mut out = Vec::new();
        for info in lambdaorm_base::app_queries(schema) {
            let body = info.element.body.clone().unwrap_or_default();
            let built = match r.orm.build(&body, &r.options) {
                Ok(built) => Some(built),
                // one on an entity its view excludes is not listed
                Err(lambdaorm::Error::Base(error)) if error.is_view_error() => continue,
                Err(_) => None,
            };
            let writes = built.as_ref().is_some_and(|q| q.kind != SentenceType::Dql);
            if built.as_ref().is_some_and(|q| !r.scope.can(&q.entity, writes)) {
                continue;
            }
            let mut item = json!({
                "name": info.full_name,
                "parameters": r.orm.parameters(&body, &r.options).ok().map_or(Value::Array(vec![]), |p| json_of(&p).unwrap_or_default()),
                "model": r.orm.model(&body, &r.options).ok().map_or(Value::Array(vec![]), |m| json_of(&m).unwrap_or_default()),
                "writes": writes,
                "reads": built.as_ref().map(|q| vec![q.entity.clone()]).unwrap_or_default(),
            });
            if let Some(description) = &info.element.description {
                item["description"] = Value::from(description.as_str());
            }
            if let Some(signature) = &info.element.signature {
                item["signature"] = Value::from(signature.as_str());
            }
            if let Some(q) = &built {
                item["entity"] = Value::from(q.entity.as_str());
            }
            out.push(item);
        }
        Ok(Value::Array(out))
    }

    /// One query of the projects, by its full name `[<namespace>.]<query>`
    pub async fn query(&self, ctx: &Ctx, name: &str, body: &Value) -> GatewayResult<Value> {
        json_off(self.query_rows(ctx, name, body).await?).await
    }

    /// What a named query answers, as λORM gives it (see [`ServedSchema::execute_rows`])
    pub async fn query_rows(&self, ctx: &Ctx, name: &str, body: &Value) -> GatewayResult<h3lp::Value> {
        self.run_named(ctx, name, body, true).await
    }

    /// [`Self::query`] of the gateway itself for who calls: not one of its queries per minute
    pub(super) async fn query_uncounted(&self, ctx: &Ctx, name: &str, body: &Value) -> GatewayResult<Value> {
        json_off(self.run_named(ctx, name, body, false).await?).await
    }

    async fn run_named(&self, ctx: &Ctx, name: &str, body: &Value, counted: bool) -> GatewayResult<h3lp::Value> {
        let chosen = self.with_context(ctx, body.get("options")).await?;
        let ctx = chosen.as_ref().unwrap_or(ctx);
        let r = self.resolve(ctx, body.get("options"))?;
        let schema = Arc::clone(&r.orm.state().schema);
        let Some(info) = lambdaorm_base::app_queries(&schema)
            .into_iter()
            .find(|q| q.full_name == name)
        else {
            let names: Vec<String> = lambdaorm_base::app_queries(&schema)
                .into_iter()
                .map(|q| q.full_name)
                .collect();
            let near = lambdaorm_base::shared::suggest::closest_names(name, &names);
            let hint = if near.is_empty() {
                String::new()
            } else {
                format!("; did you mean {}?", near.join(", "))
            };
            return Err(GatewayError::not_found(format!(
                "no query \"{name}\" in the projects{hint}"
            )));
        };
        let body_text = info.element.body.clone().unwrap_or_default();
        let built = r.build(ctx, &body_text)?;
        r.require(
            ctx,
            if built.kind == SentenceType::Dql {
                "read"
            } else {
                "write"
            },
        )?;
        let data = to_h3(body.get("data"))?;
        let options = ScriptOptions {
            stages: Some(r.scope.stages.clone()),
            query: r.options.clone(),
            ..ScriptOptions::default()
        };
        if counted {
            self.admit(ctx, &r)?;
        }
        let started = Instant::now();
        let result = self
            .timed_as(&r, async {
                Ok(Box::pin(r.orm.execute_query_by_name(name, data, &options)).await?)
            })
            .await;
        if built.kind != SentenceType::Dql {
            let named = [("name", Value::from(name))];
            self.audit(
                ctx,
                "execute",
                Some(&built),
                &body_text,
                body,
                started,
                rows_of(&result),
                &named,
            );
            return result;
        }
        Size::new(&r.scope.limits).check(result?).await
    }

    // ─── the schema ──────────────────────────────────────────────────────────

    fn visible(scope: &Scope, entity: &Value) -> bool {
        entity.get("abstract").and_then(Value::as_bool).unwrap_or(false)
            || entity
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|n| scope.can(n, false))
    }

    fn view_of(r: &Resolved) -> Option<&str> {
        r.options.view.as_deref()
    }

    /// The domain of who calls: of its view, with the entities it may read or write
    pub fn domain(&self, ctx: &Ctx) -> GatewayResult<Value> {
        self.domain_in(ctx, None)
    }

    /// The domain of who calls in a view it may use (`?view=` of `GET /entities`, a `view.role` or a view): the
    /// entities and properties it has, with those its role may read or write; None, the view of the connection. A
    /// client that works in a view (an EntityManager of JPA) reads by it what it can include.
    pub fn domain_in(&self, ctx: &Ctx, view: Option<&str>) -> GatewayResult<Value> {
        let r = match view {
            None => self.read(ctx)?,
            Some(view) => {
                let r = self.resolve(ctx, Some(&json!({ "view": view })))?;
                r.require(ctx, "read")?;
                r
            }
        };
        let mut domain = json_of(&r.orm.state().get_schema_domain(Self::view_of(&r))?)?;
        if let Some(Value::Array(entities)) = domain.get_mut("entities") {
            entities.retain(|e| Self::visible(&r.scope, e));
        }
        Ok(domain)
    }

    pub fn schema(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let domain = self.domain(ctx)?;
        let orm = self.orm()?;
        Ok(json!({ "version": orm.state().get_schema_version(), "domain": domain }))
    }

    pub fn schema_version(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        Ok(json!({ "version": r.orm.state().get_schema_version() }))
    }

    pub fn typings(&self, ctx: &Ctx) -> GatewayResult<String> {
        Ok(domain_text::typings(&self.domain(ctx)?))
    }

    pub fn search(&self, ctx: &Ctx, text: &str) -> GatewayResult<Value> {
        Ok(domain_text::search(&self.domain(ctx)?, text, 40))
    }

    pub fn describe(&self, ctx: &Ctx, names: &[String]) -> GatewayResult<Value> {
        Ok(domain_text::describe(&self.domain(ctx)?, names))
    }

    pub fn entities(&self, ctx: &Ctx) -> GatewayResult<Value> {
        self.entities_in(ctx, None)
    }

    /// The entities of the domain of a view (`domain_in`)
    pub fn entities_in(&self, ctx: &Ctx, view: Option<&str>) -> GatewayResult<Value> {
        Ok(self
            .domain_in(ctx, view)?
            .get("entities")
            .cloned()
            .unwrap_or(Value::Array(vec![])))
    }

    pub fn entity(&self, ctx: &Ctx, name: &str) -> GatewayResult<Value> {
        self.entity_in(ctx, name, None)
    }

    /// An entity of the domain of a view (`domain_in`)
    pub fn entity_in(&self, ctx: &Ctx, name: &str, view: Option<&str>) -> GatewayResult<Value> {
        let entities = self.entities_in(ctx, view)?;
        entities
            .as_array()
            .and_then(|all| all.iter().find(|e| e.get("name").and_then(Value::as_str) == Some(name)))
            .cloned()
            .ok_or_else(|| GatewayError::not_found(format!("entity {name} not found")))
    }

    /// The sources: their name, dialect and the mapping of their entities (what a client maps its classes by, as the
    /// provider of JPA does with `/mappings/{mapping}/{entity}`), what their engine can do (G5) and the entities the
    /// stage of who calls reads from each; never their connection
    pub fn sources(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        let state = r.orm.state();
        let model = state.model();
        let names = self.entity_names(ctx)?;
        let mut read_from: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for entity in names {
            let info = SentenceInfo {
                entity: entity.clone(),
                action: SentenceAction::Select,
                category: SentenceCategory::Select,
                kind: SentenceType::Dql,
                read: true,
                write: false,
                ddl: false,
                dml: false,
            };
            if let Ok(source) = state.get_source(&info, Some(&r.scope.stage)) {
                read_from.entry(source).or_default().push(entity);
            }
        }
        let sources: Vec<Value> = state
            .get_schema_sources()
            .into_iter()
            .map(|(name, dialect)| {
                let mapping = model
                    .sources
                    .iter()
                    .find(|s| s.name == name)
                    .and_then(|s| s.mapping.clone());
                let capabilities = capabilities::of(dialect.as_ref().map(|d| d.as_str()));
                let entities = read_from.remove(&name).unwrap_or_default();
                json!({
                    "name": name, "dialect": dialect, "mapping": mapping,
                    "capabilities": capabilities, "entities": entities
                })
            })
            .collect();
        Ok(Value::Array(sources))
    }

    /// The names of the entities of the domain of who calls
    fn entity_names(&self, ctx: &Ctx) -> GatewayResult<Vec<String>> {
        Ok(self
            .entities(ctx)?
            .as_array()
            .map(|all| {
                all.iter()
                    .filter_map(|e| e.get("name").and_then(Value::as_str).map(str::to_string))
                    .collect()
            })
            .unwrap_or_default())
    }

    pub fn source(&self, ctx: &Ctx, name: &str) -> GatewayResult<Value> {
        find_named(self.sources(ctx)?, "source", name)
    }

    pub fn enums(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        json_of(r.orm.state().get_schema_enums())
    }

    pub fn enum_(&self, ctx: &Ctx, name: &str) -> GatewayResult<Value> {
        find_named(self.enums(ctx)?, "enum", name)
    }

    /// The mappings, with only the entities of the view of who calls
    pub fn mappings(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        let mut mappings = json_of(r.orm.state().get_schema_mappings())?;
        let restricted = Self::view_of(&r).is_some() || !r.scope.access.contains_key("*");
        if restricted {
            let entities = self.entities(ctx)?;
            let names: Vec<&str> = entities
                .as_array()
                .map(|all| {
                    all.iter()
                        .filter_map(|e| e.get("name").and_then(Value::as_str))
                        .collect()
                })
                .unwrap_or_default();
            for mapping in mappings.as_array_mut().into_iter().flatten() {
                if let Some(Value::Array(list)) = mapping.get_mut("entities") {
                    list.retain(|e| {
                        e.get("name")
                            .and_then(Value::as_str)
                            .is_some_and(|n| names.contains(&n))
                    });
                }
            }
        }
        Ok(mappings)
    }

    pub fn mapping(&self, ctx: &Ctx, name: &str) -> GatewayResult<Value> {
        find_named(self.mappings(ctx)?, "mapping", name)
    }

    pub fn entity_mapping(&self, ctx: &Ctx, mapping: &str, entity: &str) -> GatewayResult<Value> {
        let found = self.mapping(ctx, mapping)?;
        found
            .get("entities")
            .and_then(Value::as_array)
            .and_then(|all| {
                all.iter()
                    .find(|e| e.get("name").and_then(Value::as_str) == Some(entity))
            })
            .cloned()
            .ok_or_else(|| GatewayError::not_found(format!("entity mapping {mapping}.{entity} not found")))
    }

    pub fn stages(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        json_of(r.orm.state().get_schema_stages())
    }

    pub fn stage(&self, ctx: &Ctx, name: &str) -> GatewayResult<Value> {
        find_named(self.stages(ctx)?, "stage", name)
    }

    /// What each view of the schema does with the personal data and whether some property of the domain is marked
    /// `pii`: `{ views: [{ name, pii }], piiMarked }`, of the whole schema whatever the caller's view (for
    /// model_review: names and words, nothing of what a view lets see)
    pub fn views_pii(&self) -> GatewayResult<Value> {
        let orm = self.orm()?;
        let state = orm.state();
        let domain = &state.schema.domain;
        let marked = domain
            .entities
            .iter()
            .chain(domain.abstracts.iter().flatten())
            .flat_map(|e| e.properties.iter().flatten())
            .any(|p| p.pii.as_deref().is_some_and(|p| !p.is_empty()));
        let views: Vec<Value> = state
            .schema
            .infrastructure
            .iter()
            .flat_map(lambdaorm_base::schema::domain::model::InfrastructureSchema::views)
            .map(|v| json!({ "name": v.name, "pii": v.pii }))
            .collect();
        Ok(json!({ "views": views, "piiMarked": marked }))
    }

    /// who has a view sees only it
    pub fn views(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.read(ctx)?;
        match Self::view_of(&r) {
            Some(view) => Ok(json!([view])),
            None => json_of(&r.orm.state().get_schema_views()),
        }
    }

    // ─── stages ──────────────────────────────────────────────────────────────

    fn in_stage(&self, ctx: &Ctx, stage: &str, permission: &str) -> GatewayResult<Resolved> {
        let r = self.resolve(ctx, Some(&json!({ "stage": stage })))?;
        r.require(ctx, permission)?;
        Ok(r)
    }

    pub fn stage_exists(&self, ctx: &Ctx, stage: &str) -> GatewayResult<Value> {
        let r = self.in_stage(ctx, stage, "read")?;
        Ok(json!({ "exists": r.orm.stage_exists(stage) }))
    }

    pub async fn stage_export(&self, ctx: &Ctx, stage: &str) -> GatewayResult<Value> {
        let r = self.in_stage(ctx, stage, "stage.export")?;
        self.timed(async { json_of(&Box::pin(r.orm.stage_export(&r.options)).await?) })
            .await
    }

    pub async fn stage_import(&self, ctx: &Ctx, stage: &str, data: &Value) -> GatewayResult<()> {
        let r = self.in_stage(ctx, stage, "stage.import")?;
        let entities: Vec<Value> = data
            .as_object()
            .and_then(|d| d.get("entities"))
            .and_then(Value::as_array)
            .map(|list| list.iter().filter_map(|e| e.get("entity").cloned()).collect())
            .unwrap_or_default();
        let parsed =
            serde_json::from_value(data.clone()).map_err(|e| GatewayError::bad_request(format!("data: {e}")))?;
        let started = Instant::now();
        let result = self
            .timed(async {
                Box::pin(r.orm.stage_import(&parsed, &r.options)).await?;
                Ok(())
            })
            .await;
        let extra = [("stage", Value::from(stage)), ("entities", Value::Array(entities))];
        self.audit(
            ctx,
            "stageImport",
            None,
            "",
            &json!({ "data": data }),
            started,
            result.as_ref().map(|()| None),
            &extra,
        );
        result
    }

    /// An entry of the audit of an operation that writes or may write (docs/DATA_GATEWAY.md §8.1): who (the name of
    /// the credential, never its secret), where, what (its actions and entities, the expression), its rows, its time
    /// and its result; its `data` only with `audit.includeData`. Linked to the trace of its request.
    #[allow(clippy::too_many_arguments)]
    fn audit(
        &self,
        ctx: &Ctx,
        operation: &str,
        built: Option<&lambdaorm::Query>,
        text: &str,
        body: &Value,
        started: Instant,
        result: Result<Option<i64>, &GatewayError>,
        extra: &[(&str, Value)],
    ) {
        if !crate::infrastructure::log::auditing() {
            return;
        }
        let mut entry = serde_json::Map::new();
        entry.insert("schema".into(), Value::from(self.path.clone()));
        entry.insert("transport".into(), Value::from(ctx.transport));
        entry.insert("credential".into(), Value::from(ctx.principal.name.clone()));
        entry.insert("operation".into(), Value::from(operation));
        if let Some(built) = built {
            let (mut actions, mut entities) = (Vec::new(), Vec::new());
            what_it_does(built, &mut actions, &mut entities);
            entry.insert("actions".into(), Value::from(actions));
            entry.insert("entities".into(), Value::from(entities));
        }
        if !text.is_empty() {
            entry.insert("query".into(), Value::from(text));
        }
        for (key, value) in extra {
            entry.insert((*key).into(), value.clone());
        }
        let ms = started.elapsed().as_secs_f64() * 1000.0;
        entry.insert("durationMs".into(), Value::from((ms * 1000.0).round() / 1000.0));
        match result {
            Ok(rows) => {
                if let Some(rows) = rows {
                    entry.insert("rows".into(), Value::from(rows));
                }
                entry.insert("result".into(), Value::from("ok"));
            }
            Err(error) => {
                entry.insert("result".into(), Value::from("error"));
                entry.insert(
                    "error".into(),
                    Value::from(format!("{}: {}", error.name, error.message)),
                );
            }
        }
        if crate::infrastructure::log::audit_data()
            && let Some(data) = body.get("data").filter(|d| !d.is_null())
        {
            entry.insert("data".into(), data.clone());
        }
        crate::infrastructure::log::audit(entry);
    }
}

/// The actions and the entities of a query and of its includes, once each
fn what_it_does(query: &lambdaorm::Query, actions: &mut Vec<String>, entities: &mut Vec<String>) {
    let action = query.action.as_str().to_owned();
    if !actions.contains(&action) {
        actions.push(action);
    }
    if !query.entity.is_empty() && !entities.contains(&query.entity) {
        entities.push(query.entity.clone());
    }
    for include in &query.includes {
        what_it_does(&include.query, actions, entities);
    }
}

/// The rows a result says (a list: its length; a number: the rows written), for the audit
fn rows_of(result: &GatewayResult<h3lp::Value>) -> Result<Option<i64>, &GatewayError> {
    match result {
        Ok(h3lp::Value::List(list)) => Ok(Some(list.len() as i64)),
        Ok(h3lp::Value::Int(n)) => Ok(Some(*n)),
        Ok(_) => Ok(None),
        Err(error) => Err(error),
    }
}

fn find_named(list: Value, kind: &str, name: &str) -> GatewayResult<Value> {
    list.as_array()
        .and_then(|all| all.iter().find(|e| e.get("name").and_then(Value::as_str) == Some(name)))
        .cloned()
        .ok_or_else(|| GatewayError::not_found(format!("{kind} {name} not found")))
}

/// The batches of a read in streaming serialized (or being serialized) ahead of the one being sent.
const STREAM_AHEAD: usize = 2;

/// The context of λORM of a request: the one of its identity, with `username` (the name of the user) unless the identity
/// already says it, so a `default: context.username` or `writeValue: context.username` of the schema (an audited
/// `createdBy` / `updatedBy`) is filled with who calls.
fn identity_context(principal: &crate::domain::auth::Principal) -> serde_json::Map<String, Value> {
    let mut context = principal.context.clone().unwrap_or_default();
    if !principal.name.is_empty() && !context.contains_key("username") {
        context.insert("username".into(), Value::String(principal.name.clone()));
    }
    context
}

#[cfg(test)]
mod identity_context_tests {
    use super::identity_context;
    use crate::domain::auth::Principal;
    use serde_json::{Value, json};

    fn principal(name: &str, context: Option<Value>) -> Principal {
        Principal {
            name: name.into(),
            context: context.and_then(|c| c.as_object().cloned()),
            ..Default::default()
        }
    }

    #[test]
    fn the_context_says_the_name_of_the_user() {
        let c = identity_context(&principal("agent-admin", None));
        assert_eq!(c.get("username"), Some(&json!("agent-admin")));
    }

    #[test]
    fn the_context_of_the_identity_is_kept_and_its_own_username_wins() {
        let c = identity_context(&principal(
            "ana",
            Some(json!({ "companyId": 12, "username": "ana@shop" })),
        ));
        assert_eq!(c.get("companyId"), Some(&json!(12)));
        assert_eq!(c.get("username"), Some(&json!("ana@shop")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Orders in sales and Customers in crm, each source with a mapping of its own
    fn resolved() -> Resolved {
        let mut orm = Orm::new();
        let schema = json!({
            "domain": { "entities": [
                { "name": "Customers", "primaryKey": ["id"], "properties": [{ "name": "id", "type": "integer", "required": true }, { "name": "name" }] },
                { "name": "Orders", "primaryKey": ["id"],
                  "properties": [{ "name": "id", "type": "integer", "required": true }, { "name": "customerId", "type": "integer" }, { "name": "status" }],
                  "relations": [{ "name": "customer", "from": "customerId", "entity": "Customers", "to": "id" }] }
            ] },
            "infrastructure": {
                "mappings": [
                    { "name": "sales", "entities": [{ "name": "Orders", "mapping": "sales_orders" }] },
                    { "name": "crm", "entities": [{ "name": "Customers", "mapping": "crm_customers" }] }
                ],
                "sources": [
                    { "name": "sales", "dialect": "PostgreSQL", "mapping": "sales", "connection": {} },
                    { "name": "crm", "dialect": "PostgreSQL", "mapping": "crm", "connection": {} }
                ],
                "stages": [{ "name": "default", "sources": [{ "name": "sales", "condition": "entity == \"Orders\"" }, { "name": "crm" }] }]
            }
        });
        orm.init_schema(serde_json::from_value(schema).unwrap()).unwrap();
        Resolved {
            orm: Arc::new(orm),
            options: QueryOptions::stage("default"),
            scope: Scope {
                view: String::new(),
                views: vec![],
                stage: "default".into(),
                stages: vec![],
                permissions: vec![],
                access: BTreeMap::new(),
                roles: vec![],
                limits: RoleLimits::default(),
            },
        }
    }

    #[test]
    fn a_query_with_a_field_of_another_source_is_built_as_lambdaorm_runs_it() {
        let r = resolved();
        let ctx = Ctx {
            principal: Principal::default(),
            transport: "test",
        };
        for (query, kind) in [
            (
                "Orders.map(p => ({ id: p.id, who: p.customer.name }))",
                SentenceType::Dql,
            ),
            (
                "Orders.filter(p => p.customer.name == name).map(p => ({ id: p.id }))",
                SentenceType::Dql,
            ),
            (
                "Orders.filter(p => p.customer.name == name).map(p => ({ who: p.customer.name, n: count(p.id) }))",
                SentenceType::Dql,
            ),
            (
                "Orders.update(p => ({ status: status })).filter(p => p.customer.name == name)",
                SentenceType::Dml,
            ),
        ] {
            assert!(
                r.orm.build(query, &r.options).is_err(),
                "a JOIN to another source: {query}"
            );
            assert_eq!(r.build(&ctx, query).unwrap().kind, kind, "{query}");
        }
        // a name that doesn't exist is still the error of the query
        let error = r.build(&ctx, "Orders.map(p => ({ who: p.customer.nme }))").unwrap_err();
        assert!(error.message.contains("did you mean name?"), "{}", error.message);
    }

    #[test]
    fn every_query_of_the_projects_is_checked() {
        let mut orm = Orm::new();
        let query = |name: &str, body: &str| json!({ "name": name, "type": "query", "signature": format!("shop.{name}()"), "body": body });
        let mut schema = serde_json::to_value(&*resolved().orm.state().schema).unwrap();
        // one of them disconnected: a plan needs no connection
        schema["infrastructure"]["sources"][0]
            .as_object_mut()
            .unwrap()
            .remove("connection");
        schema["application"] = json!({ "projects": [{ "name": "Shop", "content": [
            query("across", "Orders.filter(p => p.customer.name == name).map(p => ({ who: p.customer.name }))"),
            query("create", "Orders.insert()"),
            { "name": "More", "type": "folder", "content": [
                query("noProperty", "Orders.map(p => ({ s: p.state }))"),
                query("noEntity", "Invoices.map(p => p.id)")
            ] }
        ] }] });
        orm.init_schema(serde_json::from_value(schema).unwrap()).unwrap();
        let checked = check_queries(&orm, Some("default")).unwrap();
        let passed: Vec<_> = checked
            .iter()
            .map(|q| (q["query"].as_str().unwrap(), q["passed"] == true))
            .collect();
        assert_eq!(
            passed,
            [
                ("shop.across", true),
                ("shop.create", true),
                ("shop.noProperty", false),
                ("shop.noEntity", false)
            ],
            "{checked:?}"
        );
        assert!(
            checked[3]["error"].as_str().unwrap().contains("Invoices"),
            "{checked:?}"
        );
        assert_eq!(checked[2]["project"], "Shop");
    }

    #[test]
    fn the_plan_across_sources_gives_the_sentence_of_each_one() {
        let r = resolved();
        let query = "Orders.filter(p => p.customer.name == name).map(p => ({ who: p.customer.name })).sort(p => p.who)";
        let plan = r.plan(query).unwrap();
        let text = serde_json::to_string(&plan).unwrap();
        assert!(!text.contains("JOIN"), "{text}");
        assert_eq!(plan.source, "sales");
        let sources: Vec<String> = plan.children.unwrap().into_iter().map(|c| c.source).collect();
        assert_eq!(sources, ["crm", "crm"]);
        assert_eq!(plan.in_memory.unwrap(), ["map", "sort"]);
    }
}
