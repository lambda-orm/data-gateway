//! The commands of λORM on a stage, run by the gateway as jobs (orig: `application/admin/commandService.ts`;
//! docs/CLI.md §3.2): what `dgw push`, `drop`, `migrate`… and the panel of commands of the IDE use.
//!
//! One at a time per schema (another one answers 409 `BusyError` with the job running). The ones that change the
//! databases first show what they would do (the preview: the sentences by source, the rows of each entity); running one
//! needs that `previewId`, valid for a while and only for the same `lambdaORM.yaml`. A job is asked for by its id (its
//! result) and told on the events of management (`job.started`, `job.finished`); its record, without its result, stays
//! in `orm_state/jobs/` of the workspace.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use lambdaorm::stage::pull::PullOptions;
use lambdaorm::{AppTestOptions, Orm, Query, QueryOptions};
use serde::Serialize;
use serde_json::{Value, json};

use super::admin::version_of;
use super::operations::check_queries;
use super::operations::{Ctx, Resolved};
use super::schemas::{Directory, GatewayEvent, SCHEMA_FILE, ServedSchema, load_orm, now_iso};
use super::yaml_merge;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::line_diff::line_diff;

/// The commands the gateway runs
pub const COMMANDS: &[&str] = &[
    "version",
    "fetch",
    "export",
    "push",
    "drop",
    "import",
    "migrations",
    "migrate",
    "seed",
    "pull",
    "introspect",
    "incorporate",
    "test",
    "generate",
];

/// The ones that change the databases: they run only the preview they were shown
pub const PREVIEWED: &[&str] = &[
    "push",
    "drop",
    "import",
    "migrate",
    "seed",
    "pull",
    "introspect",
    "incorporate",
    "generate",
];

/// The ones that write the lambdaORM.yaml (only what changed, keeping its comments)
const CHANGE_THE_SCHEMA: &[&str] = &["pull", "introspect", "incorporate"];

/// The ones that run on one source or some entities of the stage
const SCOPED: &[&str] = &["fetch", "push", "drop", "pull", "introspect", "incorporate"];

/// The action of a role of the schema each one needs
fn permission(command: &str) -> &'static str {
    match command {
        "export" => "stage.export",
        "push" | "drop" | "migrate" => "ddl",
        "import" | "seed" => "stage.import",
        "pull" | "introspect" | "incorporate" | "test" | "generate" => "config.write",
        _ => "read",
    }
}

/// What else it needs: incorporate also pushes and imports
fn also(command: &str) -> &'static [&'static str] {
    if command == "incorporate" {
        &["ddl", "stage.import"]
    } else if command == "generate" {
        // the schema a client generated (G10): its DDL too; only the owner role runs it (generate::require_owner)
        &["ddl"]
    } else {
        &[]
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub schema: String,
    pub command: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entities: Option<Vec<String>>,
    /// running, done or failed
    pub status: String,
    pub credential: String,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<String>,
    /// what it answered (the rows of an export, the sentences run…): only when one job is asked for
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<Value>,
    /// an export saved in the workspace: where
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
}

impl Job {
    fn without_result(&self) -> Job {
        Job {
            result: None,
            ..self.clone()
        }
    }
}

struct Preview {
    schema: String,
    command: String,
    stage: String,
    /// the lambdaORM.yaml it was made with: another one, and it must be seen again
    schema_version: String,
    data: Option<Value>,
    /// the version migrate goes back to
    version: Option<String>,
    source: Option<String>,
    entities: Option<Vec<String>>,
    /// the lambdaORM.yaml it writes (pull, introspect, incorporate)
    text: Option<String>,
    /// the root entity of the data of introspect and incorporate
    name: Option<String>,
    /// the columns, names and tablePrefix of a pull
    pull: Option<PullSelection>,
    expires: Instant,
}

/// columns, names and tablePrefix of a pull (by the names of the database): only pull takes them
#[derive(Clone, Default)]
struct PullSelection {
    columns: Option<HashMap<String, Vec<String>>>,
    names: Option<HashMap<String, String>>,
    table_prefix: Option<String>,
    /// keep the entities, properties and relations the databases don't have
    keep: bool,
}

fn pull_selection_of(command: &str, body: &Value) -> GatewayResult<Option<PullSelection>> {
    let given = |key: &str| body.get(key).filter(|v| !v.is_null()).cloned();
    let (columns, names, prefix) = (given("columns"), given("names"), given("tablePrefix"));
    let keep = match given("keep") {
        None => false,
        Some(Value::Bool(keep)) => keep,
        Some(_) => return Err(validation("keep is true or false")),
    };
    if columns.is_none() && names.is_none() && prefix.is_none() && !keep {
        return Ok(None);
    }
    if command != "pull" {
        return Err(validation("columns, names, tablePrefix and keep are of pull"));
    }
    Ok(Some(PullSelection {
        columns: columns.map(serde_json::from_value).transpose().map_err(|_| {
            validation("columns is, by table, the list of its columns to take ({ customers: [tax_id] })")
        })?,
        names: names.map(serde_json::from_value).transpose().map_err(|_| {
            validation("names is the name of a new entity (by its table) or property (by table.column)")
        })?,
        table_prefix: match prefix {
            None => None,
            Some(Value::String(p)) if !p.is_empty() => Some(p),
            Some(_) => {
                return Err(validation(
                    "tablePrefix is the text left out of the name of a new entity",
                ));
            }
        },
        keep,
    }))
}

fn pull_options(query: &QueryOptions, selection: Option<&PullSelection>) -> PullOptions {
    let selection = selection.cloned().unwrap_or_default();
    PullOptions {
        query: query.clone(),
        write: false,
        columns: selection.columns,
        names: selection.names,
        table_prefix: selection.table_prefix,
        remove_entities: !selection.keep,
        remove_properties: !selection.keep,
        remove_relations: !selection.keep,
    }
}

/// The data introspect and incorporate read the entities from, and the name of its root entity
fn introspected(body: &Value) -> GatewayResult<(h3lp::Value, String)> {
    let data = body
        .get("data")
        .filter(|d| d.is_object() || d.is_array())
        .ok_or_else(|| validation("data is what to read the entities from (an object or a list of them)"))?;
    let name = body
        .get("name")
        .and_then(Value::as_str)
        .filter(|n| !n.is_empty())
        .ok_or_else(|| validation("name is the name of the entity of the data"))?;
    let data = h3lp::Value::from_json(&data.to_string()).map_err(|e| validation(format!("data: {e}")))?;
    Ok((data, name.to_owned()))
}

/// The description of each source and of each stage is of the file, λORM doesn't have it: the schema it gives has none,
/// and writing it would take it out
fn keep_descriptions(current: &str, new_schema: &mut Value) {
    let before: Value = serde_yaml_ng::from_str(current).unwrap_or(Value::Null);
    for list in ["sources", "stages"] {
        let Some(items) = new_schema
            .pointer_mut(&format!("/infrastructure/{list}"))
            .and_then(Value::as_array_mut)
        else {
            continue;
        };
        for old in before["infrastructure"][list].as_array().into_iter().flatten() {
            if let Some(description) = old.get("description")
                && let Some(item) = items.iter_mut().find(|s| s["name"] == old["name"])
            {
                item["description"] = description.clone();
            }
        }
    }
}

/// What a command that writes the lambdaORM.yaml carries from its preview
struct Written {
    text: String,
    /// the version of the file it was made from
    expected: String,
    name: Option<String>,
    pull: Option<PullSelection>,
}

/// One source and some entities of the stage, as a request names them
#[derive(Clone, Default)]
struct Scope {
    source: Option<String>,
    entities: Option<Vec<String>>,
}

fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

fn scope_of(command: &str, body: &Value) -> GatewayResult<Scope> {
    let source = body.get("source").filter(|v| !v.is_null());
    let entities = body.get("entities").filter(|v| !v.is_null());
    if source.is_none() && entities.is_none() {
        return Ok(Scope::default());
    }
    if !SCOPED.contains(&command) {
        return Err(validation(format!(
            "{command} runs on the whole stage: no source nor entities ({} take them)",
            SCOPED.join(", ")
        )));
    }
    let source = match source {
        None => None,
        Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
        Some(_) => return Err(validation("source is the name of a source of the stage")),
    };
    let entities = match entities {
        None => None,
        Some(Value::Array(list)) if !list.is_empty() => Some(
            list.iter()
                .map(|v| v.as_str().filter(|s| !s.is_empty()).map(str::to_owned))
                .collect::<Option<Vec<_>>>()
                .ok_or_else(|| validation("entities is a list of names of entities"))?,
        ),
        Some(_) => return Err(validation("entities is a list of names of entities")),
    };
    Ok(Scope { source, entities })
}

/// The sentences of a plan, by source: what a preview shows
fn sentences_of(queries: &[Query]) -> Value {
    let mut by_source: Vec<(String, Vec<Value>)> = Vec::new();
    for q in queries {
        let sentence = json!({
            "entity": q.entity,
            "action": serde_json::to_value(q.action).unwrap_or(Value::Null),
            "sentence": q.sentence,
            "destructive": q.destructive,
        });
        match by_source.iter_mut().find(|(s, _)| *s == q.source) {
            Some((_, list)) => list.push(sentence),
            None => by_source.push((q.source.clone(), vec![sentence])),
        }
    }
    Value::Array(
        by_source
            .into_iter()
            .map(|(source, sentences)| json!({ "source": source, "sentences": sentences }))
            .collect(),
    )
}

/// The sentences that can lose data: what has to be allowed (allowDestructive) to run them
fn destructive_of(queries: &[Query]) -> Value {
    Value::Array(
        queries
            .iter()
            .filter_map(|q| {
                q.destructive
                    .as_ref()
                    .map(|reason| json!({ "source": q.source, "sentence": q.sentence, "reason": reason }))
            })
            .collect(),
    )
}

/// The rows of each entity of an export: what an import writes
fn rows_per_entity(data: &Value) -> Value {
    let mut out = serde_json::Map::new();
    for e in data.get("entities").and_then(Value::as_array).into_iter().flatten() {
        let name = e
            .get("entity")
            .or_else(|| e.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("?");
        out.insert(
            name.to_owned(),
            Value::from(e.get("rows").and_then(Value::as_array).map(Vec::len).unwrap_or(0)),
        );
    }
    Value::Object(out)
}

fn json_of<T: Serialize>(value: &T) -> GatewayResult<Value> {
    serde_json::to_value(value).map_err(|e| GatewayError::internal(format!("the result could not be serialized: {e}")))
}

/// What each sentence run answered (λORM's ExecuteResult, whose fields are read where its type is known)
macro_rules! results_of {
    ($results:expr) => {
        Value::Array(
            $results
                .iter()
                .map(|r| {
                    json!({
                        "description": r.description,
                        "result": r.result.as_ref().and_then(|v| serde_json::to_value(v).ok()),
                        "error": r.error.as_ref().map(ToString::to_string),
                    })
                })
                .collect(),
        )
    };
}

pub struct CommandService {
    directory: Arc<Directory>,
    jobs: Mutex<Vec<Job>>,
    previews: Mutex<HashMap<String, Preview>>,
    sequence: AtomicU64,
    preview_ttl: Duration,
    keep_jobs: usize,
    timeout: Duration,
}

impl std::fmt::Debug for CommandService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CommandService").finish_non_exhaustive()
    }
}

impl CommandService {
    pub fn new(directory: Arc<Directory>) -> Self {
        CommandService {
            directory,
            jobs: Mutex::new(Vec::new()),
            previews: Mutex::new(HashMap::new()),
            sequence: AtomicU64::new(0),
            preview_ttl: Duration::from_secs(600),
            keep_jobs: 100,
            // they create tables, export whole databases
            timeout: Duration::from_secs(1800),
        }
    }

    fn schema(&self, path: &str) -> GatewayResult<Arc<ServedSchema>> {
        self.directory.find(path).ok_or_else(|| {
            GatewayError::not_found(format!("no schema \"{}\"", if path.is_empty() { "/" } else { path }))
        })
    }

    fn ctx(principal: &Principal) -> Ctx {
        Ctx {
            principal: principal.clone(),
            transport: "management",
        }
    }

    /// Its λORM and its options in a stage (none: the default of its role), if its role there may run the command
    fn resolved(schema: &ServedSchema, ctx: &Ctx, stage: Option<&str>, command: &str) -> GatewayResult<Resolved> {
        let asked = stage.map(|s| json!({ "stage": s }));
        let r = schema.resolve(ctx, asked.as_ref())?;
        r.require(ctx, permission(command))?;
        for other in also(command) {
            r.require(ctx, other)?;
        }
        Ok(r)
    }

    fn file_version(schema: &ServedSchema) -> String {
        std::fs::read(schema.workspace.join(SCHEMA_FILE))
            .map(|c| version_of(&c))
            .unwrap_or_default()
    }

    fn running(&self, path: &str) -> Option<Job> {
        self.jobs
            .lock()
            .expect("jobs")
            .iter()
            .find(|j| j.schema == path && j.status == "running")
            .cloned()
    }

    fn stages(schema: &ServedSchema) -> Vec<String> {
        schema
            .orm()
            .map(|o| o.state().get_schema_stages().iter().map(|s| s.name.clone()).collect())
            .unwrap_or_default()
    }

    /// What the panel of commands needs: the stages, what this credential may run and the job running
    pub fn summary(&self, principal: &Principal, path: &str) -> GatewayResult<Value> {
        let schema = self.schema(path)?;
        let ctx = Self::ctx(principal);
        let mut can = serde_json::Map::new();
        for command in COMMANDS {
            let allowed = Self::resolved(&schema, &ctx, None, command).is_ok();
            can.insert((*command).to_owned(), Value::Bool(allowed));
        }
        let mut out = json!({ "stages": Self::stages(&schema), "can": can });
        if let Some(job) = self.running(path) {
            out["running"] = json_of(&job.without_result())?;
        }
        Ok(out)
    }

    fn options(r: &Resolved, scope: &Scope) -> QueryOptions {
        QueryOptions {
            sources: scope.source.clone().map(|s| vec![s]),
            entities: scope.entities.clone(),
            ..r.options.clone()
        }
    }

    /// What a command that changes the databases would do, and the id to run exactly that
    pub async fn preview(
        &self,
        principal: &Principal,
        path: &str,
        command: &str,
        body: &Value,
    ) -> GatewayResult<Value> {
        if !PREVIEWED.contains(&command) {
            return Err(validation(format!(
                "{command} has no preview ({})",
                PREVIEWED.join(", ")
            )));
        }
        let schema = self.schema(path)?;
        let ctx = Self::ctx(principal);
        let scope = scope_of(command, body)?;
        let stage = body.get("stage").and_then(Value::as_str).filter(|s| !s.is_empty());
        let r = Self::resolved(&schema, &ctx, stage, command)?;
        let stage = r.options.stage.clone().unwrap_or_default();
        let options = Self::options(&r, &scope);
        let pull = pull_selection_of(command, body)?;
        let mut data = None;
        let mut version = None;
        let mut text = None;
        let mut name = None;
        let mut generated_entities = None;
        let shown = match command {
            c if CHANGE_THE_SCHEMA.contains(&c) => {
                let file = schema.workspace.join(SCHEMA_FILE);
                let current = std::fs::read_to_string(&file).map_err(|_| {
                    GatewayError::not_found(format!("schema \"{}\" has no {SCHEMA_FILE}", schema.label()))
                })?;
                let mut shown = serde_json::Map::new();
                let mut new_schema = if command == "pull" {
                    json_of(&r.orm.pull_preview(&pull_options(&options, pull.as_ref())).await?)?
                } else {
                    let (given, root) = introspected(body)?;
                    let read = r.orm.introspect_preview(&given, &root, &options).await?;
                    shown.insert("rows".into(), rows_per_entity(&json_of(&read.data)?));
                    // the sentences of its push (incorporate runs them; introspect leaves them for a push)
                    shown.insert("sentences".into(), sentences_of(&read.queries));
                    data = body.get("data").cloned();
                    name = Some(root);
                    json_of(&read.schema)?
                };
                keep_descriptions(&current, &mut new_schema);
                let merged = yaml_merge::merge(&current, &new_schema);
                shown.insert("diff".into(), json_of(&line_diff(&current, &merged, 3))?);
                text = Some(merged);
                Value::Object(shown)
            }
            "push" => {
                let queries = r.orm.push_plan(&options).await?;
                json!({ "sentences": sentences_of(&queries), "destructive": destructive_of(&queries) })
            }
            "drop" => json!({ "sentences": sentences_of(&r.orm.drop_plan(&options).await?) }),
            "generate" => {
                super::generate::require_owner(&schema, principal)?;
                let current = std::fs::read_to_string(schema.workspace.join(SCHEMA_FILE)).map_err(|_| {
                    GatewayError::not_found(format!("schema \"{}\" has no {SCHEMA_FILE}", schema.label()))
                })?;
                let generated = super::generate::preview(&r.orm, &current, body, &options).await?;
                text = Some(generated.text);
                data = Some(json!({ "action": generated.action }));
                generated_entities = Some(generated.entities);
                generated.shown
            }
            "migrate" => {
                let to = body
                    .get("version")
                    .and_then(Value::as_str)
                    .filter(|v| !v.is_empty())
                    .ok_or_else(|| {
                        validation("version is the one to go back to (as the command migrations lists them)")
                    })?;
                version = Some(to.to_owned());
                let undone = Self::undone(&r.orm, &options, to).await?;
                json!({ "version": to, "migrations": undone })
            }
            "seed" => {
                let files: Vec<String> = r
                    .orm
                    .state()
                    .get_schema_stages()
                    .iter()
                    .find(|s| s.name == stage)
                    .and_then(|s| s.seed.clone())
                    .unwrap_or_default();
                json!({ "files": files })
            }
            _ => {
                let given = body
                    .get("data")
                    .filter(|d| d.is_object())
                    .ok_or_else(|| validation("data is an export of a stage ({ entities: [{ entity, rows }] })"))?;
                serde_json::from_value::<lambdaorm_base::SchemaData>(given.clone())
                    .map_err(|e| validation(format!("data is not an export of a stage: {e}")))?;
                data = Some(given.clone());
                json!({ "rows": rows_per_entity(given) })
            }
        };
        let id = format!(
            "{}-{}",
            uuid::Uuid::new_v4().simple(),
            self.sequence.fetch_add(1, Ordering::Relaxed)
        );
        let expires = Instant::now() + self.preview_ttl;
        {
            let mut previews = self.previews.lock().expect("previews");
            previews.retain(|_, p| p.expires > Instant::now());
            previews.insert(
                id.clone(),
                Preview {
                    schema: path.to_owned(),
                    command: command.to_owned(),
                    stage: stage.clone(),
                    schema_version: Self::file_version(&schema),
                    data,
                    version,
                    source: scope.source.clone(),
                    entities: generated_entities.or_else(|| scope.entities.clone()),
                    text,
                    name,
                    pull,
                    expires,
                },
            );
        }
        let expires_at = super::schemas::iso_of_ms(
            chrono_now_ms() + i64::try_from(self.preview_ttl.as_millis()).unwrap_or(i64::MAX),
        );
        let mut out = json!({ "previewId": id, "command": command, "stage": stage, "expiresAt": expires_at });
        if let Some(source) = &scope.source {
            out["source"] = Value::from(source.as_str());
        }
        if let Some(entities) = &scope.entities {
            out["entities"] = json!(entities);
        }
        if let (Value::Object(out), Value::Object(shown)) = (&mut out, shown) {
            out.extend(shown);
        }
        Ok(out)
    }

    /// The migrations applied after a version, the newest first, with the sentences that undo them
    async fn undone(orm: &Orm, options: &QueryOptions, version: &str) -> GatewayResult<Value> {
        let all = json_of(&orm.migrations(options).await?)?;
        Ok(Value::Array(
            all.as_array()
                .into_iter()
                .flatten()
                .filter(|m| {
                    m.get("status").and_then(Value::as_str) == Some("applied")
                        && m.get("version")
                            .map(|v| v.as_str().map(str::to_owned).unwrap_or_else(|| v.to_string()))
                            .is_some_and(|v| v.as_str() > version)
                })
                .map(|m| json!({ "version": m["version"], "source": m["source"], "undo": m["undo"] }))
                .collect(),
        ))
    }

    /// Starts a command: version answers at once; the others are a job (its id, to ask for it). One that changes the
    /// databases runs the preview it names, if the schema didn't change since.
    pub async fn run(
        self: &Arc<Self>,
        principal: &Principal,
        path: &str,
        command: &str,
        body: &Value,
    ) -> GatewayResult<(u16, Value)> {
        if !COMMANDS.contains(&command) {
            return Err(GatewayError::not_found(format!(
                "no command \"{command}\" ({})",
                COMMANDS.join(", ")
            )));
        }
        let schema = self.schema(path)?;
        let ctx = Self::ctx(principal);
        if command == "version" {
            Self::resolved(&schema, &ctx, None, "version")?;
            return Ok((200, json!({ "version": self.directory.version, "schema": path })));
        }
        let mut stage = body
            .get("stage")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let scope: Scope;
        let mut data = None;
        let mut version = None;
        let mut written = None;
        // before its preview is used: busy, the preview is still there to run once the other job finishes
        if let Some(running) = self.running(path) {
            return Err(busy(&schema, &running));
        }
        if PREVIEWED.contains(&command) {
            let preview = body
                .get("previewId")
                .and_then(Value::as_str)
                .and_then(|id| self.previews.lock().expect("previews").remove(id))
                .filter(|p| p.schema == path && p.command == command && p.expires > Instant::now())
                .ok_or_else(|| {
                    GatewayError::new(
                        409,
                        "PreviewRequiredError",
                        format!("{command} runs what its preview showed: ask for it first (POST …/commands/{command}/preview)"),
                    )
                })?;
            if preview.schema_version != Self::file_version(&schema) {
                return Err(GatewayError::new(
                    409,
                    "PreviewRequiredError",
                    format!("{SCHEMA_FILE} changed since the preview: see it again"),
                ));
            }
            stage = Some(preview.stage);
            scope = Scope {
                source: preview.source,
                entities: preview.entities,
            };
            data = preview.data;
            version = preview.version;
            written = preview.text.map(|text| Written {
                text,
                expected: preview.schema_version,
                name: preview.name,
                pull: preview.pull,
            });
        } else {
            scope = scope_of(command, body)?;
            if command == "test" {
                data = Some(json!({ "functions": body.get("functions"), "queries": body.get("queries") }));
            }
        }
        let r = Self::resolved(&schema, &ctx, stage.as_deref(), command)?;
        if command == "generate" {
            super::generate::require_owner(&schema, principal)?;
        }
        let allow_destructive = body.get("allowDestructive").and_then(Value::as_bool) == Some(true);
        if allow_destructive && ["push", "migrate"].contains(&command) {
            r.require(&ctx, "destructive")?;
        }
        let save = body.get("save").and_then(Value::as_bool) == Some(true) && command == "export";
        if save {
            r.require(&ctx, "workbench.write")?;
        }
        let job = {
            let mut jobs = self.jobs.lock().expect("jobs");
            if let Some(running) = jobs.iter().find(|j| j.schema == path && j.status == "running") {
                return Err(busy(&schema, running));
            }
            let started = now_iso();
            let job = Job {
                id: format!(
                    "{}-{}",
                    started
                        .chars()
                        .filter(char::is_ascii_digit)
                        .take(14)
                        .collect::<String>(),
                    self.sequence.fetch_add(1, Ordering::Relaxed) + 1
                ),
                schema: path.to_owned(),
                command: command.to_owned(),
                stage: r.options.stage.clone(),
                source: scope.source.clone(),
                entities: scope.entities.clone(),
                status: "running".into(),
                credential: principal.name.clone(),
                started_at: started,
                finished_at: None,
                result: None,
                error: None,
                file: None,
            };
            jobs.insert(0, job.clone());
            jobs.truncate(self.keep_jobs);
            job
        };
        self.tell(&schema, "job.started", &job);
        crate::infrastructure::log::info(&format!(
            "admin: \"{}\" runs {command}{} on {} ({})",
            principal.name,
            job.stage.as_deref().map(|s| format!(" {s}")).unwrap_or_default(),
            schema.label(),
            job.id
        ));
        let options = QueryOptions {
            allow_destructive: Some(allow_destructive),
            ..Self::options(&r, &scope)
        };
        let service = Arc::clone(self);
        let (orm, id, command_name) = (Arc::clone(&r.orm), job.id.clone(), command.to_owned());
        tokio::spawn(async move {
            let work = async {
                match written {
                    // the schema a client generated (G10): its lambdaORM.yaml, then its drop and/or push
                    Some(written) if command_name == "generate" => {
                        let action = data
                            .as_ref()
                            .and_then(|d| d["action"].as_str())
                            .unwrap_or("none")
                            .to_owned();
                        let entities = options.entities.clone().unwrap_or_default();
                        super::generate::run(&schema, &options, &action, &written.text, &written.expected, entities)
                            .await
                    }
                    Some(written) => Self::write_schema(&schema, &command_name, &options, data, written).await,
                    None => Self::work(&orm, &command_name, &options, data, version).await,
                }
            };
            let outcome = match tokio::time::timeout(service.timeout, work).await {
                Ok(outcome) => outcome,
                Err(_) => Err(GatewayError::new(
                    504,
                    "TimeoutError",
                    format!("{command_name} took longer than {} s", service.timeout.as_secs()),
                )),
            };
            service.finish(&schema, &id, outcome, save);
        });
        Ok((202, json_of(&job)?))
    }

    async fn work(
        shared: &Arc<Orm>,
        command: &str,
        options: &QueryOptions,
        data: Option<Value>,
        version: Option<String>,
    ) -> GatewayResult<Value> {
        let orm: &Orm = shared;
        match command {
            "fetch" => json_of(&orm.stage_fetch(options).await?),
            "export" => json_of(&Box::pin(orm.stage_export(options)).await?),
            "import" => {
                let data: lambdaorm_base::SchemaData = serde_json::from_value(data.unwrap_or(Value::Null))
                    .map_err(|e| validation(format!("data: {e}")))?;
                Box::pin(orm.stage_import(&data, options)).await?;
                Ok(json!({ "imported": rows_per_entity(&json_of(&data)?) }))
            }
            "push" => Ok(results_of!(Box::pin(orm.push(options)).await?)),
            "drop" => Ok(results_of!(Box::pin(orm.drop(options)).await?)),
            "migrations" => json_of(&orm.migrations(options).await?),
            "migrate" => Ok(results_of!(
                Box::pin(orm.migrate(&version.unwrap_or_default(), options)).await?
            )),
            "seed" => json_of(&Box::pin(orm.stage_seed(options)).await?),
            "test" => {
                let data = data.unwrap_or_default();
                let functions = data
                    .get("functions")
                    .filter(|f| !f.is_null())
                    .cloned()
                    .map(serde_json::from_value::<Vec<String>>)
                    .transpose()
                    .map_err(|_| validation("functions is a list of names of functions, namespaces or projects"))?;
                let tests = AppTestOptions {
                    functions,
                    stage: options.stage.clone(),
                };
                // first the functions: one is blocked, and so are its queries, until its tests pass
                let functions = json_of(&Box::pin(orm.execute_tests(&tests)).await?)?;
                if data["queries"] != true {
                    return Ok(functions);
                }
                let (orm, stage) = (Arc::clone(shared), options.stage.clone());
                let queries = tokio::task::spawn_blocking(move || check_queries(&orm, stage.as_deref()))
                    .await
                    .map_err(|e| GatewayError::internal(format!("the queries could not be checked: {e}")))??;
                Ok(json!({ "functions": functions, "queries": queries }))
            }
            other => Err(GatewayError::not_found(format!("no command \"{other}\""))),
        }
    }

    /// pull, introspect, incorporate: λORM runs them on a λORM of its own (pull leaves the stage's state as the model;
    /// introspect and incorporate push, incorporate imports), then the lambdaORM.yaml of the preview is written (only
    /// what changed, keeping its comments) if it is still the one it was made from, and the schema is served again
    async fn write_schema(
        schema: &ServedSchema,
        command: &str,
        options: &QueryOptions,
        data: Option<Value>,
        written: Written,
    ) -> GatewayResult<Value> {
        let file = schema.workspace.join(SCHEMA_FILE);
        let before = std::fs::read(&file).unwrap_or_default();
        let changed = || {
            GatewayError::new(
                409,
                "PreviewRequiredError",
                format!("{SCHEMA_FILE} changed since the preview: see it again"),
            )
        };
        if version_of(&before) != written.expected {
            return Err(changed());
        }
        let mut orm = load_orm(&schema.workspace).await?;
        let ran = match command {
            "pull" => Box::pin(orm.pull(&pull_options(options, written.pull.as_ref()))).await,
            _ => {
                let body = json!({ "data": data, "name": written.name });
                let (given, root) = introspected(&body)?;
                if command == "introspect" {
                    Box::pin(orm.introspect(&given, &root, options)).await
                } else {
                    Box::pin(orm.incorporate(&given, &root, options)).await
                }
            }
        };
        let _ = orm.end().await;
        let restore = |error: GatewayError| {
            // λORM writes the file itself (introspect): the one there was goes back
            let _ = std::fs::write(&file, &before);
            error
        };
        let results = ran.map_err(|e| restore(e.into()))?;
        std::fs::write(&file, written.text.as_bytes()).map_err(|e| restore(GatewayError::internal(e.to_string())))?;
        if let Err(error) = schema.load().await {
            let _ = std::fs::write(&file, &before);
            let _ = schema.load().await;
            return Err(error);
        }
        schema.workspace_changed("schema", &[SCHEMA_FILE.to_owned()]);
        let diff = line_diff(&String::from_utf8_lossy(&before), &written.text, 3);
        Ok(json!({
            "file": SCHEMA_FILE,
            "version": version_of(written.text.as_bytes()),
            "added": diff.added,
            "removed": diff.removed,
            "results": results_of!(results),
        }))
    }

    fn finish(&self, schema: &ServedSchema, id: &str, outcome: GatewayResult<Value>, save: bool) {
        let mut outcome = outcome;
        let mut file = None;
        if save && let Ok(result) = &outcome {
            let stamp = now_iso().replace([':', '.'], "-");
            let relative = format!("data/export-{stamp}.json");
            let target = schema.workspace.join(&relative);
            let written = std::fs::create_dir_all(schema.workspace.join("data"))
                .and_then(|()| std::fs::write(&target, serde_json::to_vec_pretty(result).unwrap_or_default()));
            match written {
                Ok(()) => file = Some(relative),
                Err(e) => outcome = Err(GatewayError::internal(format!("the export could not be saved: {e}"))),
            }
        }
        let job = {
            let mut jobs = self.jobs.lock().expect("jobs");
            let Some(job) = jobs.iter_mut().find(|j| j.id == id) else {
                return;
            };
            job.finished_at = Some(now_iso());
            job.file = file;
            match outcome {
                Ok(result) => {
                    job.status = "done".into();
                    job.result = Some(result);
                }
                Err(error) => {
                    job.status = "failed".into();
                    job.error = Some(json!({ "name": error.name, "message": error.message, "status": error.status }));
                }
            }
            job.without_result()
        };
        crate::infrastructure::log::info(&format!(
            "admin: {} on {} {}{} ({})",
            job.command,
            schema.label(),
            job.status,
            job.error
                .as_ref()
                .and_then(|e| e["message"].as_str())
                .map(|m| format!(": {m}"))
                .unwrap_or_default(),
            job.id
        ));
        // the record of what was run, next to the state of λORM (without the result: it may be data)
        let dir = schema.workspace.join("orm_state").join("jobs");
        let _ = std::fs::create_dir_all(&dir).and_then(|()| {
            std::fs::write(
                dir.join(format!("{}.json", job.id)),
                serde_json::to_vec_pretty(&job).unwrap_or_default(),
            )
        });
        self.tell(schema, "job.finished", &job);
    }

    fn tell(&self, schema: &ServedSchema, method: &str, job: &Job) {
        let _ = self.directory.events.send(GatewayEvent {
            method: method.into(),
            params: serde_json::to_value(job.without_result()).unwrap_or(Value::Null),
            path: schema.path.clone(),
        });
    }

    /// The jobs of a schema, the newest first (without their result)
    pub fn jobs(&self, principal: &Principal, path: &str) -> GatewayResult<Value> {
        let schema = self.schema(path)?;
        Self::resolved(&schema, &Self::ctx(principal), None, "version")?;
        let jobs: Vec<Job> = self
            .jobs
            .lock()
            .expect("jobs")
            .iter()
            .filter(|j| j.schema == path)
            .map(Job::without_result)
            .collect();
        json_of(&jobs)
    }

    /// A job with its result: only its own credential's, or with the action of its command
    pub fn job(&self, principal: &Principal, path: &str, id: &str) -> GatewayResult<Value> {
        let schema = self.schema(path)?;
        let job = self
            .jobs
            .lock()
            .expect("jobs")
            .iter()
            .find(|j| j.schema == path && j.id == id)
            .cloned()
            .ok_or_else(|| GatewayError::not_found(format!("no job \"{id}\" in \"{}\"", schema.label())))?;
        if job.credential != principal.name {
            Self::resolved(
                &schema,
                &Self::ctx(principal),
                job.stage.as_deref(),
                permission(&job.command),
            )?;
        }
        json_of(&job)
    }
}

fn busy(schema: &ServedSchema, running: &Job) -> GatewayError {
    GatewayError::new(
        409,
        "BusyError",
        format!(
            "schema \"{}\" is running {} ({}): one command at a time",
            schema.label(),
            running.command,
            running.id
        ),
    )
    .with_details(json!({ "running": running.without_result() }))
}

fn chrono_now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_description_of_a_source_and_of_a_stage_stays() {
        let text = "infrastructure:\n  sources:\n    - name: main\n      description: The shop\n    - name: other\n  \
                    stages:\n    - name: default\n      description: Production\n";
        let mut schema = json!({ "infrastructure": {
            "sources": [{ "name": "other" }, { "name": "main" }],
            "stages": [{ "name": "default" }, { "name": "test" }]
        } });
        keep_descriptions(text, &mut schema);
        assert_eq!(
            schema["infrastructure"],
            json!({
                "sources": [{ "name": "other" }, { "name": "main", "description": "The shop" }],
                "stages": [{ "name": "default", "description": "Production" }, { "name": "test" }]
            })
        );
        let mut empty = json!({ "domain": {} });
        keep_descriptions(text, &mut empty);
        assert_eq!(empty, json!({ "domain": {} }));
    }

    #[test]
    fn scopes_and_rows() {
        assert!(scope_of("push", &json!({ "source": "main", "entities": ["A"] })).is_ok());
        assert!(scope_of("seed", &json!({ "source": "main" })).is_err());
        assert!(scope_of("push", &json!({ "entities": [] })).is_err());
        assert_eq!(
            rows_per_entity(
                &json!({ "entities": [{ "entity": "A", "rows": [{}, {}] }, { "entity": "B", "rows": [] }] })
            ),
            json!({ "A": 2, "B": 0 })
        );
        assert_eq!(permission("migrate"), "ddl");
        assert_eq!(permission("seed"), "stage.import");
    }
}
