use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::connection::{self, Options, Target, Transport};
use crate::error::{Error, ErrorCode, Result, Suggestion};
use crate::operations::Args;
use crate::transport::{Channel, Listener, Undecoded};

/// An object of JSON as the gateway answers it: an entity, a mapping, a plan, …
pub type Object = Map<String, Value>;

/// The options of a query (QueryOptions of λORM). The stage of the connection ([`Options::stage`], `?stage=`) fills
/// `stage` when it is empty.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chunk_size: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub try_all_can: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context: Option<Object>,
    /// A query across sources: the rows it can bring to sort or group in memory
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_rows: Option<u32>,
    /// A read keeps the properties whose value is null (λORM ≥ 5 leaves them out, includes too)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub include_null: Option<bool>,
    /// A read keeps the properties whose value is `""` or `[]` (an include without rows)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub include_empty: Option<bool>,
    /// Only for [`Client::stream`]: the rows of each batch (1 to 10 000; the gateway's default when none)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch_size: Option<u32>,
}

/// The options of a script: those of a query, and its limits.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptOptions {
    #[serde(flatten)]
    pub query: QueryOptions,
    /// In milliseconds: past it the loops of the script stop and its transaction rolls back
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout: Option<u64>,
    /// Of all the loops of the script together
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_iterations: Option<u64>,
}

/// The version of the gateway or of the schema.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct VersionInfo {
    pub version: String,
}

/// What the gateway answers to health.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Health {
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub time: String,
    #[serde(default)]
    pub uptime: f64,
}

/// What [`GeneralOperations::ping`] answers: "pong" (and the time of the gateway, but not on MCP).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Pong {
    #[serde(default)]
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
}

/// The state of a schema of the gateway ([`GeneralOperations::schemas`]).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SchemaState {
    pub path: String,
    #[serde(default)]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub restarts: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// A property whose value is the key of a file of a storage (`docs/FILES_AND_PANELS.md`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileProperty {
    pub entity: String,
    pub property: String,
    #[serde(default)]
    pub storage: String,
    #[serde(default)]
    pub max_bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub types: Option<Vec<String>>,
}

/// What to upload ([`FileOperations::upload`]): its name (for the extension of its key), its type (MIME) and its
/// size in bytes.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct FileUploadRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    pub size: u64,
}

/// A URL signed to upload a file: a request with that method and those headers to the URL, with the bytes as its
/// body; then keep `key` in the property with an update.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileUpload {
    pub key: String,
    pub url: String,
    #[serde(default)]
    pub method: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub headers: Option<HashMap<String, String>>,
    #[serde(default)]
    pub expires_at: String,
}

/// A URL signed to read the file a row names.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileUrl {
    pub url: String,
    #[serde(default)]
    pub expires_at: String,
}

/// The credential of the connection and what it can do (REST only).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Whoami {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub schema: String,
    #[serde(default)]
    pub scripts: bool,
    /// The rest of what the gateway answers (roles, context, …)
    #[serde(flatten)]
    pub other: Object,
}

/// A source of the schema: its name and its dialect.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Source {
    pub name: String,
    #[serde(default)]
    pub dialect: String,
}

/// What [`SchemaOperations::search`] answers: one line per match; `more` beyond 40, `did_you_mean` when nothing
/// matches.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainSearch {
    #[serde(default)]
    pub matches: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub more: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub did_you_mean: Option<Vec<String>>,
}

/// What [`SchemaOperations::describe`] answers: two lines per entity, the names that don't exist apart.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescribedEntities {
    #[serde(default)]
    pub entities: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub not_found: Option<Vec<Suggestion>>,
}

/// A query of the projects of the application (`[<namespace>.]<query>`) of the schema: its parameters and its model, never its text.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct NamedQuery {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub parameters: Vec<Object>,
    #[serde(default)]
    pub model: Vec<Object>,
    #[serde(default)]
    pub writes: bool,
}

/// The state of a write that waits for a person to approve it: pending, approved, done (with its result), failed,
/// rejected (with the reason) or expired.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub id: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default)]
    pub expires_at: String,
}

/// What a write that waits for a person answers at once: nothing changed yet; [`Client::approval`] tells its state.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalPending {
    pub approval: String,
    pub status: String,
    #[serde(default)]
    pub expires_at: String,
    #[serde(default)]
    pub message: String,
}

/// Whether the result of `execute`, `query` or `execute_script` is a write that waits for approval.
pub fn is_approval_pending(result: &Value) -> Option<ApprovalPending> {
    let object = result.as_object()?;
    let id = object.get("approval")?.as_str()?;
    if id.is_empty() || object.get("status")?.as_str()? != "pending" {
        return None;
    }
    let text = |key: &str| object.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    Some(ApprovalPending { approval: id.to_string(), status: "pending".into(), expires_at: text("expiresAt"), message: text("message") })
}

/// The notifications of the gateway (WebSocket only).
pub mod events {
    pub const QUEUE_COMPLETED: &str = "queue.completed";
    pub const QUEUE_FAILED: &str = "queue.failed";
    pub const SCHEMA_STATUS_CHANGED: &str = "schema.statusChanged";
    pub const DATA_CHANGED: &str = "data.changed";
    pub const QUERY_CHANGED: &str = "query.changed";
    pub const SUBSCRIPTION_FAILED: &str = "subscription.failed";
}

/// What a subscription follows: an entity, a query (with its data) or a named query (with its data).
#[derive(Debug, Clone, PartialEq)]
pub enum SubscribeTarget {
    Entity(String),
    Query { query: String, data: Value },
    Name { name: String, data: Value },
}

/// A notification of a subscription: `kind` is `data.changed`, `query.changed` or `subscription.failed`, `params`
/// all of it (action, keys and count of a write of the entity; the result of the query again).
#[derive(Debug, Clone, PartialEq)]
pub struct Event {
    pub kind: String,
    pub subscription: String,
    pub params: Object,
}

struct Shared {
    channel: Channel,
    target: Arc<Target>,
}

/// A connection to one schema of a Data Gateway, by the transport its connection string names. The same API on the
/// five transports (`docs/DATA_GATEWAY_CLIENTS_PLAN.md` §3); an operation that fails returns an [`Error`]. It can be
/// cloned and used from several tasks: the clones share the connection.
#[derive(Clone)]
pub struct Client {
    shared: Arc<Shared>,
}

pub(crate) fn to_value(data: impl Serialize, what: &str) -> Result<Value> {
    serde_json::to_value(data).map_err(|e| Error::new(ErrorCode::Invalid, format!("{what} is not JSON: {e}")))
}

pub(crate) fn args(pairs: Vec<(&str, Value)>) -> Args {
    pairs.into_iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| (k.to_string(), v)).collect()
}

impl Client {
    /// Connects to a schema of a Data Gateway. The scheme of the URL chooses the transport: `http(s)://` REST,
    /// `ws(s)://` JSON-RPC over WebSocket, `mcp+http(s)://` MCP Streamable HTTP, `mcp+sse(s)://` MCP HTTP+SSE
    /// (legacy), `mcp+ws(s)://` MCP over WebSocket. An empty URL is `DATA_GATEWAY_URL`.
    pub async fn connect(connection: &str, options: Options) -> Result<Client> {
        let target = Arc::new(connection::parse(connection, options)?);
        let http = reqwest::Client::builder().build().map_err(|e| Error::transport(target.transport, format!("the HTTP client: {e}")))?;
        let channel = Channel::open(target.clone(), http).await?;
        Ok(Client { shared: Arc::new(Shared { channel, target }) })
    }

    /// The transport of the connection: http, ws, mcp+http, mcp+sse or mcp+ws.
    pub fn transport(&self) -> Transport {
        self.shared.target.transport
    }

    /// Closes the connection (the socket, the MCP session).
    pub async fn close(&self) {
        self.shared.channel.close().await
    }

    /// One operation of the common API on the transport: its result as JSON
    pub(crate) async fn call(&self, operation: &str, a: Args) -> Result<Value> {
        self.call_as(operation, a).await
    }

    /// An operation with its result decoded into T
    pub(crate) async fn call_as<T: DeserializeOwned>(&self, operation: &str, a: Args) -> Result<T> {
        let labelled = |mut e: Error| {
            e.operation.get_or_insert_with(|| operation.to_string());
            e.transport.get_or_insert(self.transport());
            e
        };
        let answer = self.shared.channel.call(operation, &a).await.map_err(labelled)?;
        answer.decode().map_err(|e| {
            labelled(match e {
                Undecoded::Transport(e) => *e,
                Undecoded::Type(e) => Error::new(ErrorCode::Internal, format!("the result of {operation} doesn't decode: {e}")),
            })
        })
    }

    fn options(&self, options: Option<Value>) -> Value {
        let mut options = options.unwrap_or(Value::Null);
        if let Some(stage) = &self.shared.target.stage {
            let has_stage = options.get("stage").and_then(Value::as_str).is_some_and(|s| !s.is_empty());
            if !has_stage {
                if !options.is_object() {
                    options = json!({});
                }
                options["stage"] = Value::String(stage.clone());
            }
        }
        if options.as_object().is_some_and(Map::is_empty) {
            return Value::Null;
        }
        options
    }

    /// The stage of the connection (Options::stage or ?stage=), if any
    pub(crate) fn default_stage(&self) -> Option<&str> {
        self.shared.target.stage.as_deref()
    }

    pub(crate) fn channel(&self) -> &Channel {
        &self.shared.channel
    }

    pub(crate) fn query_options(&self, options: Option<&QueryOptions>) -> Result<Value> {
        Ok(self.options(options.map(|o| to_value(o, "the options")).transpose()?))
    }

    fn script_options(&self, options: Option<&ScriptOptions>) -> Result<Value> {
        Ok(self.options(options.map(|o| to_value(o, "the options")).transpose()?))
    }

    /// Runs a query, the text of a λORM expression with its variables in `data`: its rows, or what an insert,
    /// update or delete answers, as JSON. [`Client::execute_as`] decodes it into a type.
    pub async fn execute(&self, query: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<Value> {
        self.execute_as(query, data, options).await
    }

    /// Runs a query and decodes its result into T (a struct that derives `Deserialize`, a `Vec` of them, …).
    pub async fn execute_as<T: DeserializeOwned>(&self, query: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<T> {
        let a = args(vec![("query", json!(query)), ("data", to_value(data, "the data")?), ("options", self.query_options(options)?)]);
        self.call_as("execute", a).await
    }

    /// Runs a script of λORM in one transaction (the gateway needs `scripts.enabled`): the value of its last
    /// statement.
    pub async fn execute_script(&self, script: &str, data: impl Serialize, options: Option<&ScriptOptions>) -> Result<Value> {
        self.execute_script_as(script, data, options).await
    }

    /// Runs a script and decodes its result into T.
    pub async fn execute_script_as<T: DeserializeOwned>(
        &self,
        script: &str,
        data: impl Serialize,
        options: Option<&ScriptOptions>,
    ) -> Result<T> {
        let a = args(vec![("script", json!(script)), ("data", to_value(data, "the data")?), ("options", self.script_options(options)?)]);
        self.call_as("executeScript", a).await
    }

    /// Queues a query to the topic: the gateway runs it in the background (on ws, the notifications
    /// `queue.completed` and `queue.failed` tell when). `chunk` None is the default of the gateway.
    pub async fn execute_queued(
        &self,
        query: &str,
        topic: &str,
        data: impl Serialize,
        chunk: Option<u32>,
        options: Option<&QueryOptions>,
    ) -> Result<Value> {
        let a = args(vec![
            ("query", json!(query)),
            ("topic", json!(topic)),
            ("data", to_value(data, "the data")?),
            ("chunk", chunk.map(Value::from).unwrap_or(Value::Null)),
            ("options", self.query_options(options)?),
        ]);
        self.call("executeQueued", a).await
    }

    /// The sentences a query would run, on which source and dialect, without running it.
    pub async fn plan(&self, query: &str, options: Option<&QueryOptions>) -> Result<Object> {
        self.call_as("plan", args(vec![("query", json!(query)), ("options", self.query_options(options)?)])).await
    }

    /// What a query reads and returns.
    pub async fn metadata(&self, query: &str) -> Result<Object> {
        self.call_as("metadata", args(vec![("query", json!(query))])).await
    }

    /// The properties a query returns, with their types.
    pub async fn model(&self, query: &str) -> Result<Vec<Object>> {
        self.call_as("model", args(vec![("query", json!(query))])).await
    }

    /// The variables a query needs, with their types.
    pub async fn parameters(&self, query: &str) -> Result<Vec<Object>> {
        self.call_as("parameters", args(vec![("query", json!(query))])).await
    }

    /// The constraints a write checks.
    pub async fn constraints(&self, query: &str) -> Result<Object> {
        self.call_as("constraints", args(vec![("query", json!(query))])).await
    }

    /// The queries of the projects of the application (`[<namespace>.]<query>`) of the schema that this credential can use (REST and WebSocket; on MCP
    /// they are the tools `query_[<namespace>__]<query>`).
    pub async fn queries(&self) -> Result<Vec<NamedQuery>> {
        self.call_as("queries", Args::new()).await
    }

    /// Runs a query of the projects of the application (`[<namespace>.]<query>`) by its name, with its parameters: every transport.
    pub async fn query(&self, name: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<Value> {
        self.query_as(name, data, options).await
    }

    /// Runs a named query and decodes its result into T.
    pub async fn query_as<T: DeserializeOwned>(&self, name: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<T> {
        let a = args(vec![("name", json!(name)), ("data", to_value(data, "the data")?), ("options", self.query_options(options)?)]);
        self.call_as("query", a).await
    }

    /// The state now of a write that waits for a person to approve it (see [`is_approval_pending`]).
    pub async fn approval(&self, id: &str) -> Result<Approval> {
        self.call_as("approval", args(vec![("id", json!(id))])).await
    }

    /// Who the credential is and what it can do (REST; WebSocket and MCP with a gateway ≥ 9.6).
    pub async fn whoami(&self) -> Result<Whoami> {
        self.call_as("whoami", Args::new()).await
    }

    /// The schema as the gateway loaded it.
    pub fn schema(&self) -> SchemaOperations<'_> {
        SchemaOperations { c: self }
    }

    /// The data of a stage.
    pub fn stage(&self) -> StageOperations<'_> {
        StageOperations { c: self }
    }

    /// The gateway.
    pub fn general(&self) -> GeneralOperations<'_> {
        GeneralOperations { c: self }
    }

    /// The files of some properties (REST and WebSocket).
    pub fn files(&self) -> FileOperations<'_> {
        FileOperations { c: self }
    }

    /// Listens to a notification of the gateway (ws only): `queue.completed` / `queue.failed` when an
    /// `execute_queued` of this connection ends, `schema.statusChanged`. The listener runs on the task that reads the
    /// socket: it must not block. Answers what stops listening.
    pub fn on(&self, event: &str, listener: impl Fn(Value) + Send + Sync + 'static) -> Result<Off> {
        let key = self.shared.channel.on(event, Arc::new(listener)).ok_or_else(|| {
            let mut e = Error::new(
                ErrorCode::Unsupported,
                format!("notifications are not available on {}: use a ws:// connection", self.transport()),
            )
            .on(self.transport());
            e.operation = Some("on".into());
            e
        })?;
        Ok(Off { shared: self.shared.clone(), keys: vec![(event.to_string(), key)] })
    }

    /// Follows the writes of the schema (ws only, `docs/SUBSCRIPTIONS.md`): those of an entity (each write: the
    /// action, the keys its view sees, the count) or the result of a query, a named one too (its result now, and
    /// again when it changes). The listener gets the events of this subscription only, on the task that reads the
    /// socket.
    pub async fn subscribe(&self, to: SubscribeTarget, listener: impl Fn(Event) + Send + Sync + 'static) -> Result<Subscription> {
        if !matches!(self.shared.channel, Channel::WebSocket(_)) {
            return Err(Error::unsupported(self.transport(), "subscribeEntity"));
        }
        // the listeners go first: an event may arrive right behind the answer that says the id of the subscription
        struct Early {
            id: Option<String>,
            events: Vec<Event>,
        }
        let early = Arc::new(Mutex::new(Early { id: None, events: vec![] }));
        // keeps the order: the early events before the later ones
        let deliver = Arc::new(Mutex::new(()));
        let listener: Arc<dyn Fn(Event) + Send + Sync> = Arc::new(listener);
        let mut keys = vec![];
        for kind in [events::DATA_CHANGED, events::QUERY_CHANGED, events::SUBSCRIPTION_FAILED] {
            let (early, deliver, listener) = (early.clone(), deliver.clone(), listener.clone());
            let on: Listener = Arc::new(move |params: Value| {
                let Value::Object(params) = params else { return };
                let id = params.get("subscription").and_then(Value::as_str).unwrap_or("").to_string();
                let event = Event { kind: kind.to_string(), subscription: id.clone(), params };
                let mine = {
                    let mut state = early.lock().unwrap();
                    match &state.id {
                        None => {
                            state.events.push(event);
                            return;
                        }
                        Some(known) => *known == id,
                    }
                };
                if mine {
                    let _order = deliver.lock().unwrap();
                    listener(event);
                }
            });
            keys.push((kind.to_string(), self.shared.channel.on(kind, on).expect("a WebSocket has notifications")));
        }
        let off = Off { shared: self.shared.clone(), keys };
        let (operation, a) = match &to {
            SubscribeTarget::Entity(entity) => ("subscribeEntity", args(vec![("entity", json!(entity))])),
            SubscribeTarget::Query { query, data } => ("subscribeQuery", args(vec![("query", json!(query)), ("data", data.clone())])),
            SubscribeTarget::Name { name, data } => ("subscribeQuery", args(vec![("name", json!(name)), ("data", data.clone())])),
        };
        #[derive(Deserialize)]
        struct Started {
            subscription: String,
            #[serde(default)]
            result: Value,
        }
        let started: Started = match self.call_as(operation, a).await {
            Ok(started) => started,
            Err(e) => {
                off.off();
                return Err(e);
            }
        };
        {
            // the later events wait for the early ones (a listener takes `early` and then `deliver`, never both)
            let _order = deliver.lock().unwrap();
            let pending = {
                let mut state = early.lock().unwrap();
                state.id = Some(started.subscription.clone());
                std::mem::take(&mut state.events)
            };
            for event in pending.into_iter().filter(|e| e.subscription == started.subscription) {
                listener(event);
            }
        }
        Ok(Subscription { id: started.subscription, result: started.result, client: self.clone(), off })
    }
}

/// What stops listening to a notification ([`Client::on`]).
pub struct Off {
    shared: Arc<Shared>,
    keys: Vec<(String, usize)>,
}

impl Off {
    /// Stops listening.
    pub fn off(&self) {
        for (event, key) in &self.keys {
            self.shared.channel.off(event, *key);
        }
    }
}

/// A subscription started: its id, and for a query its result now.
pub struct Subscription {
    pub id: String,
    pub result: Value,
    client: Client,
    off: Off,
}

impl Subscription {
    /// Ends the subscription.
    pub async fn unsubscribe(&self) -> Result<()> {
        self.off.off();
        self.client.call("unsubscribe", args(vec![("subscription", json!(self.id))])).await.map(|_| ())
    }
}

/// The schema as the gateway loaded it. A name that doesn't exist fails with [`ErrorCode::NotFound`].
pub struct SchemaOperations<'a> {
    c: &'a Client,
}

impl SchemaOperations<'_> {
    /// The whole schema.
    pub async fn get(&self) -> Result<Object> {
        self.c.call_as("schema", Args::new()).await
    }
    /// The version of the schema.
    pub async fn version(&self) -> Result<VersionInfo> {
        self.c.call_as("schemaVersion", Args::new()).await
    }
    /// The domain of the schema: its entities and enums.
    pub async fn domain(&self) -> Result<Object> {
        self.c.call_as("domain", Args::new()).await
    }
    pub async fn entities(&self) -> Result<Vec<Object>> {
        self.c.call_as("entities", Args::new()).await
    }
    pub async fn entity(&self, entity: &str) -> Result<Object> {
        self.c.call_as("entity", args(vec![("entity", json!(entity))])).await
    }
    /// The entities, properties and relations whose name contains the text, as compact lines.
    pub async fn search(&self, text: &str) -> Result<DomainSearch> {
        self.c.call_as("search", args(vec![("text", json!(text))])).await
    }
    /// Some entities, two lines each; the names that don't exist apart, with the closest ones.
    pub async fn describe(&self, entities: &[&str]) -> Result<DescribedEntities> {
        self.c.call_as("describe", args(vec![("entities", json!(entities))])).await
    }
    pub async fn enums(&self) -> Result<Vec<Object>> {
        self.c.call_as("enums", Args::new()).await
    }
    pub async fn enum_(&self, name: &str) -> Result<Object> {
        self.c.call_as("enum", args(vec![("enum", json!(name))])).await
    }
    pub async fn sources(&self) -> Result<Vec<Source>> {
        self.c.call_as("sources", Args::new()).await
    }
    pub async fn source(&self, source: &str) -> Result<Source> {
        self.c.call_as("source", args(vec![("source", json!(source))])).await
    }
    pub async fn mappings(&self) -> Result<Vec<Object>> {
        self.c.call_as("mappings", Args::new()).await
    }
    pub async fn mapping(&self, mapping: &str) -> Result<Object> {
        self.c.call_as("mapping", args(vec![("mapping", json!(mapping))])).await
    }
    pub async fn entity_mapping(&self, mapping: &str, entity: &str) -> Result<Object> {
        self.c.call_as("entityMapping", args(vec![("mapping", json!(mapping)), ("entity", json!(entity))])).await
    }
    pub async fn stages(&self) -> Result<Vec<Object>> {
        self.c.call_as("stages", Args::new()).await
    }
    pub async fn stage(&self, stage: &str) -> Result<Object> {
        self.c.call_as("stage", args(vec![("stage", json!(stage))])).await
    }
    /// The views of the schema the credential can use.
    pub async fn views(&self) -> Result<Vec<String>> {
        self.c.call_as("views", Args::new()).await
    }
    /// The declarations of TypeScript of the domain (REST and WebSocket).
    pub async fn typings(&self) -> Result<String> {
        self.c.call_as("typings", Args::new()).await
    }
}

/// The data of a stage.
pub struct StageOperations<'a> {
    c: &'a Client,
}

impl StageOperations<'_> {
    pub async fn exists(&self, stage: &str) -> Result<bool> {
        #[derive(Deserialize)]
        struct Exists {
            exists: bool,
        }
        let answer: Exists = self.c.call_as("stageExists", args(vec![("stage", json!(stage))])).await?;
        Ok(answer.exists)
    }
    /// The data of the stage (SchemaData of λORM).
    pub async fn export(&self, stage: &str) -> Result<Object> {
        self.c.call_as("stageExport", args(vec![("stage", json!(stage))])).await
    }
    /// Loads data (SchemaData of λORM, as `export` gives it) into the stage.
    pub async fn import(&self, stage: &str, data: impl Serialize) -> Result<()> {
        self.c.call("stageImport", args(vec![("stage", json!(stage)), ("data", to_value(data, "the data")?)])).await.map(|_| ())
    }
}

/// The gateway.
pub struct GeneralOperations<'a> {
    c: &'a Client,
}

impl GeneralOperations<'_> {
    pub async fn version(&self) -> Result<VersionInfo> {
        self.c.call_as("version", Args::new()).await
    }
    pub async fn health(&self) -> Result<Health> {
        self.c.call_as("health", Args::new()).await
    }
    /// That the gateway answers, without checking the schema (on MCP, MCP's own ping).
    pub async fn ping(&self) -> Result<Pong> {
        self.c.call_as("ping", Args::new()).await
    }
    /// The schemas of the gateway and their state: on a connection to its root (a URL without a schema), REST and
    /// WebSocket.
    pub async fn schemas(&self) -> Result<Vec<SchemaState>> {
        self.c.call_as("schemas", Args::new()).await
    }
}

/// The files of some properties (`files.properties` of the gateway, `docs/FILES_AND_PANELS.md`): the gateway signs
/// short-lived URLs, the bytes go between the caller and the storage. REST and WebSocket.
pub struct FileOperations<'a> {
    c: &'a Client,
}

impl FileOperations<'_> {
    /// The properties that keep files that the credential sees.
    pub async fn list(&self) -> Result<Vec<FileProperty>> {
        self.c.call_as("files", Args::new()).await
    }
    /// A URL to upload a file to the property (write on its entity; its type and size within what its storage takes).
    pub async fn upload(&self, entity: &str, property: &str, file: &FileUploadRequest) -> Result<FileUpload> {
        let a = args(vec![
            ("entity", json!(entity)),
            ("property", json!(property)),
            ("name", json!(file.name.as_deref().filter(|n| !n.is_empty()))),
            ("type", json!(file.kind.as_deref().filter(|t| !t.is_empty()))),
            ("size", json!(file.size)),
        ]);
        self.c.call_as("fileUpload", a).await
    }
    /// A URL to read the file of the key that a row of the entity keeps in the property.
    pub async fn url(&self, entity: &str, property: &str, key: &str) -> Result<FileUrl> {
        self.c.call_as("fileUrl", args(vec![("entity", json!(entity)), ("property", json!(property)), ("key", json!(key))])).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_approval_pending() {
        let pending = is_approval_pending(&json!({ "approval": "a1", "status": "pending", "expiresAt": "x" })).unwrap();
        assert_eq!(pending.approval, "a1");
        assert!(is_approval_pending(&json!({ "approval": "a1", "status": "done" })).is_none());
        assert!(is_approval_pending(&json!([1])).is_none());
    }

    #[test]
    fn the_options_leave_out_what_is_not_given() {
        let o =
            ScriptOptions { query: QueryOptions { stage: Some("s".into()), ..Default::default() }, timeout: Some(5), max_iterations: None };
        assert_eq!(serde_json::to_value(&o).unwrap(), json!({ "stage": "s", "timeout": 5 }));
    }
}
