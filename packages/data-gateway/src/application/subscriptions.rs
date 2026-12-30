//! The subscriptions of one connection (a WebSocket, an SSE stream) to the writes of its schema (docs/SUBSCRIPTIONS.md),
//! always with the identity of who subscribed: its permissions, its view and its context (orig:
//! `application/subscriptions/subscriptions.ts`).
//!
//! - To an entity: each write of it (action, keys, count), never the data; with keys, only those its view sees.
//! - To a query (or a named one): run again when something it reads is written, at most once per debounce, and its new
//!   result sent only when it changed.

use std::collections::{BTreeSet, HashMap};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use lambdaorm::execution::change::DataChange;
use lambdaorm_base::SentenceType;
use serde_json::{Map, Value, json};
use tokio::sync::{broadcast, mpsc};

use super::operations::Ctx;
use super::schemas::ServedSchema;
use crate::domain::error::{GatewayError, GatewayResult};

/// What a subscription tells its connection: `data.changed`, `query.changed`, `subscription.failed`, with its params
pub type Emit = mpsc::Sender<(&'static str, Value)>;

#[derive(Clone)]
enum Subscription {
    Entity {
        entity: String,
        primary_key: Vec<String>,
    },
    Query {
        /// the name of a query of the projects, or the text of one
        name: Option<String>,
        query: Option<String>,
        data: Value,
        reads: BTreeSet<String>,
        /// its last result as JSON: a new one is sent only when it differs
        last: String,
    },
}

#[derive(Default)]
struct State {
    sequence: u64,
    subscriptions: HashMap<String, Subscription>,
}

/// The subscriptions of a connection; they end when it is dropped
pub struct Subscriptions {
    schema: Arc<ServedSchema>,
    ctx: Arc<Ctx>,
    state: Arc<Mutex<State>>,
    max: usize,
    listener: tokio::task::JoinHandle<()>,
}

impl Drop for Subscriptions {
    fn drop(&mut self) {
        self.listener.abort();
    }
}

fn bad(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

/// The entities a query reads: its own and those of its includes
fn reads_of(query: &lambdaorm::Query, into: &mut BTreeSet<String>) {
    into.insert(query.entity.clone());
    for include in &query.includes {
        reads_of(&include.query, into);
    }
}

impl Subscriptions {
    /// The subscriptions of a connection of who calls (ctx), at most max, a query run again at most once per debounce
    pub fn new(schema: Arc<ServedSchema>, ctx: Ctx, emit: Emit, max: usize, debounce: Duration) -> Self {
        let ctx = Arc::new(ctx);
        let state = Arc::new(Mutex::new(State::default()));
        let listener = tokio::spawn(listen(
            Arc::clone(&schema),
            Arc::clone(&ctx),
            Arc::clone(&state),
            emit,
            debounce,
            schema.data_changes.subscribe(),
        ));
        Subscriptions {
            schema,
            ctx,
            state,
            max,
            listener,
        }
    }

    fn add(&self, subscription: Subscription) -> GatewayResult<String> {
        let mut state = self.state.lock().map_err(|_| GatewayError::internal("subscriptions"))?;
        if state.subscriptions.len() >= self.max {
            return Err(GatewayError::new(
                429,
                "TooManySubscriptionsError",
                format!("at most {} subscriptions on a connection", self.max),
            ));
        }
        state.sequence += 1;
        let id = format!("s{}", state.sequence);
        state.subscriptions.insert(id.clone(), subscription);
        Ok(id)
    }

    /// To the writes of an entity of its view: `{ subscription }`
    pub fn entity(&self, entity: Option<&Value>) -> GatewayResult<Value> {
        let entity = entity
            .and_then(Value::as_str)
            .filter(|e| !e.is_empty())
            .ok_or_else(|| bad("entity is required (the name of an entity)"))?;
        let ctx = &self.ctx;
        let r = self.schema.resolve(ctx, None)?;
        r.require(ctx, "read")?;
        if !r.scope.can(entity, false) {
            return Err(GatewayError::forbidden(format!(
                "\"{}\" may not read {entity}",
                ctx.principal.name
            )));
        }
        // an entity its view excludes is not there for it
        let found = self.schema.entity(ctx, entity)?;
        let primary_key = found
            .get("primaryKey")
            .and_then(Value::as_array)
            .map(|keys| keys.iter().filter_map(|k| k.as_str().map(str::to_owned)).collect())
            .unwrap_or_default();
        let subscription = self.add(Subscription::Entity {
            entity: entity.to_owned(),
            primary_key,
        })?;
        Ok(json!({ "subscription": subscription }))
    }

    /// To a query (`query` and `data`) or a named one (`name`): `{ subscription, result }`, its result now
    pub async fn query(&self, params: &Value) -> GatewayResult<Value> {
        let ctx = &self.ctx;
        let text = |key: &str| params.get(key).and_then(Value::as_str).filter(|t| !t.trim().is_empty());
        let data = params
            .get("data")
            .cloned()
            .filter(|d| !d.is_null())
            .unwrap_or_else(|| json!({}));
        let (name, query, reads) = if let Some(name) = text("name") {
            let queries = self.schema.queries(ctx)?;
            let info = queries
                .as_array()
                .and_then(|all| all.iter().find(|q| q["name"].as_str() == Some(name)))
                .ok_or_else(|| GatewayError::not_found(format!("query {name} not found (GET /queries lists them)")))?;
            if info["writes"].as_bool() == Some(true) {
                return Err(bad(format!("the query {name} writes: only a read can be subscribed")));
            }
            let reads = info["reads"]
                .as_array()
                .map(|list| list.iter().filter_map(|e| e.as_str().map(str::to_owned)).collect())
                .unwrap_or_default();
            (Some(name.to_owned()), None, reads)
        } else if let Some(query) = text("query") {
            let r = self.schema.resolve(ctx, None)?;
            let built = r.build(ctx, query)?;
            if built.kind != SentenceType::Dql {
                return Err(bad("the query writes: only a read can be subscribed"));
            }
            r.require(ctx, "read")?;
            let mut reads = BTreeSet::new();
            reads_of(&built, &mut reads);
            (None, Some(query.to_owned()), reads)
        } else {
            return Err(bad(
                "query (its text) or name (of a query of the projects: [<namespace>.]<query>) is required",
            ));
        };
        let result = run(&self.schema, ctx, name.as_deref(), query.as_deref(), &data, true).await?;
        let subscription = self.add(Subscription::Query {
            name,
            query,
            data,
            reads,
            last: result.to_string(),
        })?;
        Ok(json!({ "subscription": subscription, "result": result }))
    }

    pub fn unsubscribe(&self, subscription: Option<&Value>) -> GatewayResult<Value> {
        let id = subscription.and_then(Value::as_str).unwrap_or_default();
        let removed = self
            .state
            .lock()
            .ok()
            .and_then(|mut state| state.subscriptions.remove(id));
        match removed {
            Some(_) => Ok(json!({ "unsubscribed": true })),
            None => Err(GatewayError::not_found(format!(
                "no subscription \"{id}\" on this connection"
            ))),
        }
    }
}

/// A subscribed query, with the identity of who subscribed; counted among its queries per minute only when it asks for
/// it, not when a change runs it again
async fn run(
    schema: &ServedSchema,
    ctx: &Ctx,
    name: Option<&str>,
    query: Option<&str>,
    data: &Value,
    counted: bool,
) -> GatewayResult<Value> {
    match (name, query) {
        (Some(name), _) => {
            let body = json!({ "data": data });
            if counted {
                schema.query(ctx, name, &body).await
            } else {
                schema.query_uncounted(ctx, name, &body).await
            }
        }
        (None, Some(query)) => {
            let body = json!({ "query": query, "data": data });
            if counted {
                schema.execute(ctx, &body).await
            } else {
                schema.execute_uncounted(ctx, &body).await
            }
        }
        (None, None) => Ok(Value::Null),
    }
}

/// The writes of the schema, for the subscriptions of a connection: an entity is told at once, a query is run again
/// once the debounce after the first write passes (the writes meanwhile, together)
async fn listen(
    schema: Arc<ServedSchema>,
    ctx: Arc<Ctx>,
    state: Arc<Mutex<State>>,
    emit: Emit,
    debounce: Duration,
    mut changes: broadcast::Receiver<Arc<Vec<DataChange>>>,
) {
    let mut dirty: BTreeSet<String> = BTreeSet::new();
    let mut deadline: Option<tokio::time::Instant> = None;
    loop {
        let due = async {
            match deadline {
                Some(at) => tokio::time::sleep_until(at).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            received = changes.recv() => {
                let list = match received {
                    Ok(list) => list,
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                };
                let subscriptions: Vec<(String, Subscription)> = match state.lock() {
                    Ok(state) => state.subscriptions.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
                    Err(_) => break,
                };
                for (id, subscription) in subscriptions {
                    match subscription {
                        Subscription::Entity { entity, primary_key } => {
                            for change in list.iter().filter(|c| c.entity == entity) {
                                if let Some(params) = entity_changed(&schema, &ctx, &id, &primary_key, change).await
                                    && emit.send(("data.changed", params)).await.is_err()
                                {
                                    return;
                                }
                            }
                        }
                        Subscription::Query { reads, .. } => {
                            if list.iter().any(|c| reads.contains(&c.entity)) {
                                dirty.insert(id);
                                deadline.get_or_insert_with(|| tokio::time::Instant::now() + debounce);
                            }
                        }
                    }
                }
            }
            () = due => {
                deadline = None;
                for id in std::mem::take(&mut dirty) {
                    let Some(Subscription::Query { name, query, data, last, .. }) =
                        state.lock().ok().and_then(|s| s.subscriptions.get(&id).cloned())
                    else {
                        continue;
                    };
                    let told = match run(&schema, &ctx, name.as_deref(), query.as_deref(), &data, false).await {
                        Ok(result) => {
                            let text = result.to_string();
                            if text == last {
                                continue;
                            }
                            if let Ok(mut s) = state.lock()
                                && let Some(Subscription::Query { last, .. }) = s.subscriptions.get_mut(&id)
                            {
                                *last = text;
                            }
                            ("query.changed", json!({ "subscription": id, "result": result }))
                        }
                        Err(error) => (
                            "subscription.failed",
                            json!({ "subscription": id, "error": error.name, "message": error.message }),
                        ),
                    };
                    if emit.send(told).await.is_err() {
                        return;
                    }
                }
            }
        }
    }
}

/// The params of data.changed of a write of a subscribed entity: with keys, only those its view sees (read with its
/// identity); none when it sees none of them
async fn entity_changed(
    schema: &ServedSchema,
    ctx: &Ctx,
    subscription: &str,
    primary_key: &[String],
    change: &DataChange,
) -> Option<Value> {
    let mut keys: Vec<Value> = change
        .keys
        .as_ref()
        .map(|keys| keys.iter().filter_map(|k| serde_json::to_value(k).ok()).collect())
        .unwrap_or_default();
    if !keys.is_empty() && !primary_key.is_empty() {
        keys = visible(schema, ctx, &change.entity, primary_key, keys).await.ok()?;
        if keys.is_empty() {
            return None;
        }
    }
    let mut params = json!({ "subscription": subscription, "entity": change.entity, "action": change.action });
    if !keys.is_empty() {
        params["keys"] = Value::Array(keys);
    }
    if let Some(count) = change.count {
        params["count"] = Value::from(count);
    }
    Some(params)
}

/// The keys of a write that the view of who subscribed sees
async fn visible(
    schema: &ServedSchema,
    ctx: &Ctx,
    entity: &str,
    primary_key: &[String],
    keys: Vec<Value>,
) -> GatewayResult<Vec<Value>> {
    let mut data = Map::new();
    let mut conditions = Vec::new();
    for (i, key) in keys.iter().enumerate() {
        let parts: Vec<String> = primary_key
            .iter()
            .enumerate()
            .map(|(j, field)| {
                let variable = format!("k{i}_{j}");
                data.insert(variable.clone(), key.get(field).cloned().unwrap_or(Value::Null));
                format!("p.{field} == {variable}")
            })
            .collect();
        conditions.push(format!("({})", parts.join(" && ")));
    }
    let fields: Vec<String> = primary_key.iter().map(|f| format!("p.{f}")).collect();
    let query = format!(
        "{entity}.filter(p => {}).map(p => [{}])",
        conditions.join(" || "),
        fields.join(", ")
    );
    let rows = schema
        .execute_uncounted(ctx, &json!({ "query": query, "data": Value::Object(data) }))
        .await?;
    let id_of = |row: &Value| -> String {
        let values: Vec<&Value> = primary_key.iter().map(|f| row.get(f).unwrap_or(&Value::Null)).collect();
        json!(values).to_string()
    };
    let seen: BTreeSet<String> = rows.as_array().into_iter().flatten().map(id_of).collect();
    Ok(keys.into_iter().filter(|key| seen.contains(&id_of(key))).collect())
}
