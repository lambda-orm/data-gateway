//! The wizard of the IDE that makes a schema from a database, or adds to one that exists (docs/SOURCE.md §11): the
//! structure of a connection that is not saved yet, and the `lambdaORM.yaml` that the tables and columns chosen would
//! leave. Nothing is written here: a new schema is created with that text (`create`: `text`, `variables`), and one that
//! exists is written with the version it was read (`write_schema`).
//!
//! Only adds: what the schema has and the database doesn't stays (taking it out is of pull, in the view of the source).

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::time::Duration;

use lambdaorm::stage::pull::PullOptions;
use lambdaorm::{Orm, QueryOptions};
use lambdaorm_base::{Dialect, Source};
use serde_json::{Value, json};

use super::connections::connection_of;
use super::known_schemas::{KnownSource, mock_file};
use super::openapi;
use super::workspaces::normalize_path;
use super::{AdminService, tracing_info, version_of};
use crate::application::schemas::now_iso;
use crate::application::yaml_merge::{self, schema_of};
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::line_diff::line_diff;
use crate::domain::source_removal::listed;
use crate::infrastructure::loader::read_dot_env;

/// Reading a database (its tables, columns, keys, indexes and relations) takes at most this
const READ_TIMEOUT: Duration = Duration::from_secs(60);
const DEFAULT: &str = "default";

pub(super) fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

pub(super) fn text_at<'v>(value: &'v Value, key: &str) -> Option<&'v str> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
}

fn given<T: serde::de::DeserializeOwned>(body: &Value, key: &str, what: &str) -> GatewayResult<Option<T>> {
    match body.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => serde_json::from_value(v.clone())
            .map(Some)
            .map_err(|_| validation(format!("{key} is {what}"))),
    }
}

pub(super) fn list<'v>(value: &'v Value, pointer: &str) -> &'v [Value] {
    value
        .pointer(pointer)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

pub(super) fn name_of(value: &Value) -> &str {
    value.get("name").and_then(Value::as_str).unwrap_or_default()
}

pub(super) fn names(values: &[Value]) -> BTreeSet<String> {
    values.iter().map(|v| name_of(v).to_owned()).collect()
}

/// The list at `section.key` of a schema, made when it isn't there
fn list_mut<'v>(schema: &'v mut Value, section: &str, key: &str) -> &'v mut Vec<Value> {
    for (at, empty) in [(None, json!({})), (Some(section), json!([]))] {
        let parent = match at {
            None => &mut *schema,
            Some(section) => &mut schema[section],
        };
        let key = if at.is_none() { section } else { key };
        if parent.get(key).is_none_or(Value::is_null) {
            parent[key] = empty;
        }
    }
    schema[section][key].as_array_mut().expect("a list")
}

/// The source of the wizard: one of the schema, or a new one (a dialect and its connection)
struct Chosen {
    name: String,
    dialect: Dialect,
    /// as the lambdaORM.yaml has it (or will): its variables not solved
    connection: Value,
    is_new: bool,
}

/// Only the source is added, without entities: an engine that has no tables to read (a key-value store, metrics, an API)
fn only_source(body: &Value) -> bool {
    body.get("onlySource") == Some(&json!(true))
}

fn chosen(body: &Value, schema: &Value) -> GatewayResult<Chosen> {
    let source = body
        .get("source")
        .filter(|s| s.is_object())
        .ok_or_else(|| validation("source is { name, dialect, connection }, or { name } of one of the schema"))?;
    let name = text_at(source, "name").ok_or_else(|| validation("the source needs a name"))?;
    if !name.chars().all(|c| c.is_ascii_alphanumeric() || "_-".contains(c)) {
        return Err(validation(format!(
            "the name of the source \"{name}\" must be [a-zA-Z0-9_-]"
        )));
    }
    let saved = list(schema, "/infrastructure/sources")
        .iter()
        .find(|s| name_of(s).eq_ignore_ascii_case(name));
    let of_api = body.get("openapi").is_some_and(Value::is_object);
    let known = of_api || body.get("known").is_some_and(Value::is_object);
    let is_new = known || source.get("connection").is_some_and(|c| !c.is_null());
    let from = match (saved, is_new) {
        (Some(_), true) => return Err(validation(format!("the schema has a source \"{name}\" already"))),
        (None, false) => return Err(GatewayError::not_found(format!("the schema has no source {name}"))),
        (Some(saved), false) => saved,
        (None, true) => source,
    };
    let dialect = text_at(from, "dialect").ok_or_else(|| validation("dialect is required"))?;
    let dialect = Dialect::parse(dialect).ok_or_else(|| validation(format!("unknown dialect \"{dialect}\"")))?;
    if matches!(dialect.as_str(), "Http" | "Grpc" | "Mcp") && !known && !only_source(body) {
        return Err(validation(format!(
            "a source of {} is an API: it has no tables to read (a REST one, from its OpenAPI document: openapi)",
            dialect.as_str()
        )));
    }
    Ok(Chosen {
        name: if is_new { name } else { name_of(from) }.to_owned(),
        dialect,
        connection: from["connection"].clone(),
        is_new,
    })
}

/// An ORM only to read one source: its connection is solved in its pool, never in the schema it holds (what is
/// written comes from there)
async fn reader(schema: Value, source: &Chosen, variables: &BTreeMap<String, String>) -> GatewayResult<Orm> {
    let solved = Source {
        name: source.name.clone(),
        dialect: Some(source.dialect),
        mapping: None,
        connection: connection_of(source.dialect, &source.connection, variables)?,
        ..Source::default()
    };
    if matches!(source.dialect.as_str(), "SQLjs" | "SQLite" | "SqlLite" | "LibSQL")
        && let Some(file) = solved.connection.get("file").and_then(h3lp::Value::as_str)
        && file != ":memory:"
        && !std::path::Path::new(file).exists()
    {
        // SQLite would create it
        return Err(validation(format!("the file {file} doesn't exist")));
    }
    tokio::task::spawn_blocking(move || {
        let schema = schema_of(&schema).map_err(|e| validation(format!("the schema can't be read: {e}")))?;
        let mut orm = Orm::new();
        orm.init_schema(schema)?;
        orm.connections().load(&solved)?;
        Ok::<_, GatewayError>(orm)
    })
    .await
    .map_err(|e| GatewayError::internal(format!("the schema could not be read: {e}")))?
}

/// Runs a read of the database in at most READ_TIMEOUT, and closes its pool
async fn read<T>(orm: &Orm, work: impl Future<Output = lambdaorm::Result<T>>) -> GatewayResult<T> {
    let result = tokio::time::timeout(READ_TIMEOUT, work).await;
    let _ = tokio::time::timeout(Duration::from_secs(5), orm.end()).await;
    match result {
        Ok(Ok(found)) => Ok(found),
        // what the database says (it refused, a wrong password) is the answer, not a failure of the gateway
        Ok(Err(e)) => Err(GatewayError::new(
            422,
            "SourceReadError",
            format!("the database can't be read: {e}"),
        )),
        Err(_) => Err(GatewayError::new(
            504,
            "SourceReadError",
            format!("the database gave no answer in {} s", READ_TIMEOUT.as_secs()),
        )),
    }
}

/// The entities of an API, from its document (`openapi: { url }`, or `{ text }` of a file). The headers of the connection
/// go with the URL only when it is of the same server
async fn read_api(body: &Value, variables: &BTreeMap<String, String>) -> GatewayResult<openapi::Api> {
    let asked = &body["openapi"];
    if let Some(text) = text_at(asked, "text") {
        return parse_api(text.to_owned(), None).await;
    }
    let url = text_at(asked, "url").ok_or_else(|| validation("openapi is { url }, or { text } of the document"))?;
    let connection = match body
        .pointer("/source/connection")
        .filter(|c| !c.is_null() && **c != json!(""))
    {
        Some(connection) => {
            let solved = connection_of(Dialect::Http, connection, variables)?;
            serde_json::to_value(&solved).map_err(|e| GatewayError::internal(e.to_string()))?
        }
        None => Value::Null,
    };
    let headers: Vec<(String, String)> = connection
        .get("headers")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned())))
        .collect();
    let text = openapi::fetch(url, text_at(&connection, "url"), &headers).await?;
    parse_api(text, Some(url.to_owned())).await
}

/// A document may have megabytes
async fn parse_api(text: String, from: Option<String>) -> GatewayResult<openapi::Api> {
    tokio::task::spawn_blocking(move || openapi::read(&text, from.as_deref()))
        .await
        .map_err(|e| GatewayError::internal(format!("the OpenAPI document could not be read: {e}")))?
}

/// A schema with one source, for the ORM that reads it. Its connection stays as a text without variables: the real one
/// goes only to the pool
fn reading_schema(domain: Value, mapping: Value, source: &Chosen, stage: &str) -> Value {
    json!({
        "domain": domain,
        "infrastructure": {
            "mappings": [mapping],
            "sources": [{ "name": source.name, "dialect": source.dialect.as_str(), "mapping": name_of(&mapping), "connection": {} }],
            "stages": [{ "name": stage, "sources": [{ "name": source.name }] }]
        }
    })
}

/// What the name of every entity of a new source starts with (`entityPrefix`): those of another source may be called the same
pub(super) fn entity_prefix(body: &Value) -> GatewayResult<String> {
    let prefix = given::<String>(
        body,
        "entityPrefix",
        "the text the names of the new entities start with",
    )?
    .map(|p| p.trim().to_owned())
    .unwrap_or_default();
    let mut chars = prefix.chars();
    if chars.next().is_some_and(|c| !c.is_ascii_alphabetic() && c != '_')
        || chars.any(|c| !c.is_ascii_alphanumeric() && c != '_')
    {
        return Err(validation(format!(
            "entityPrefix \"{prefix}\" must be letters, digits and _, and not start with a digit"
        )));
    }
    Ok(prefix)
}

/// The prefix in the names of the entities, in the relations between them and in their rows of the mapping
fn prefix_entities(prefix: &str, entities: &mut [Value], mapped: &mut Value) {
    if prefix.is_empty() {
        return;
    }
    let own = names(entities);
    let rename = |value: &mut Value| {
        if let Some(name) = value.as_str().filter(|n| own.contains(*n)) {
            *value = Value::from(format!("{prefix}{name}"));
        }
    };
    for entity in entities {
        // without a mapping its table is its name
        rename(&mut entity["name"]);
        for relation in entity
            .get_mut("relations")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            rename(&mut relation["entity"]);
        }
    }
    for row in mapped.as_array_mut().into_iter().flatten() {
        if row.get("mapping").is_none_or(Value::is_null) {
            row["mapping"] = row["name"].clone();
        }
        rename(&mut row["name"]);
    }
}

fn condition_of(entities: &[String]) -> String {
    let quoted: Vec<String> = entities.iter().map(|n| format!("\"{n}\"")).collect();
    format!("entity.in([{}])", quoted.join(","))
}

/// The rule of the stage takes the new entities to the source. A source alone in its stage takes everything; with
/// others, the ones it has by name, before the one that takes the rest. What can't be done here is said.
fn route(stage: &mut Value, source: &str, entities: &[String], warnings: &mut Vec<String>) {
    let stage_name = name_of(stage).to_owned();
    if !stage["sources"].is_array() {
        stage["sources"] = json!([]);
    }
    let sources = stage["sources"].as_array_mut().expect("a list");
    let Some(rule) = sources.iter_mut().find(|s| name_of(s) == source) else {
        if sources.is_empty() {
            sources.push(json!({ "name": source }));
        } else {
            let rest = sources
                .iter()
                .position(|s| text_at(s, "condition").is_none())
                .unwrap_or(sources.len());
            sources.insert(rest, json!({ "name": source, "condition": condition_of(entities) }));
        }
        return;
    };
    let Some(condition) = text_at(rule, "condition") else {
        return;
    };
    if let Some(mut all) = listed(condition) {
        for entity in entities {
            if !all.contains(entity) {
                all.push(entity.clone());
            }
        }
        rule["condition"] = Value::from(condition_of(&all));
    } else if !entities.is_empty() {
        warnings.push(format!(
            "the condition of {source} in the stage {stage_name} is not entity.in([...]): add the new entities to it by hand"
        ));
    }
}

/// The relations to entities that are not in the schema (tables not chosen) are left out
fn drop_dangling_relations(entities: &mut [Value], known: &BTreeSet<String>) -> usize {
    let mut dropped = 0;
    for entity in entities {
        if let Some(relations) = entity.get_mut("relations").and_then(Value::as_array_mut) {
            let before = relations.len();
            relations.retain(|r| r["entity"].as_str().is_some_and(|e| known.contains(e)));
            dropped += before - relations.len();
        }
    }
    dropped
}

pub(super) fn free_name(wanted: &str, taken: &BTreeSet<String>) -> String {
    let mut name = wanted.to_owned();
    let mut n = 2;
    while taken.contains(&name) {
        name = format!("{wanted}{n}");
        n += 1;
    }
    name
}

/// What was chosen of the database, by its names
#[derive(Default)]
pub(super) struct Selection {
    pub tables: Vec<String>,
    pub columns: Option<HashMap<String, Vec<String>>>,
    pub names: Option<HashMap<String, String>>,
    table_prefix: Option<String>,
}

impl Selection {
    pub fn of(body: &Value) -> GatewayResult<Self> {
        let tables: Vec<String> = given(body, "entities", "the list of the tables to take")?.unwrap_or_default();
        if tables.is_empty() {
            return Err(validation("entities is the list of the tables to take: at least one"));
        }
        Ok(Selection {
            tables,
            columns: given(body, "columns", "by table, the list of its columns to take")?,
            names: given(
                body,
                "names",
                "the name of a new entity (by its table) or property (by table.column)",
            )?,
            table_prefix: given::<String>(body, "tablePrefix", "the text left out of the name of a new entity")?
                .filter(|p| !p.is_empty()),
        })
    }

    fn pull(self, stage: &str, source: &str) -> PullOptions {
        PullOptions {
            query: QueryOptions {
                stage: Some(stage.to_owned()),
                sources: Some(vec![source.to_owned()]),
                entities: Some(self.tables),
                ..QueryOptions::default()
            },
            write: false,
            remove_entities: false,
            remove_properties: false,
            remove_relations: false,
            columns: self.columns,
            names: self.names,
            table_prefix: self.table_prefix,
        }
    }
}

impl AdminService {
    /// The schema the wizard works on: the text of one that exists (with its version and its .env), or the one a new
    /// schema starts from. An unsaved connection makes the gateway connect where it is told: it needs the permission to
    /// change the sources, or to create schemas.
    pub(super) fn wizard_target(
        &self,
        principal: &Principal,
        body: &Value,
        section: &str,
    ) -> GatewayResult<(String, Option<String>, BTreeMap<String, String>)> {
        let mut variables: BTreeMap<String, String> = BTreeMap::new();
        let (text, version) = match body.get("schema") {
            None | Some(Value::Null) => {
                self.require_any(principal, &["schema.admin"], None)?;
                (self.starting_text(body)?, None)
            }
            Some(Value::String(path)) => {
                let path = normalize_path(path);
                self.require(principal, section, &path)?;
                let schema = self.schema(&path)?;
                let text = Self::read_file(&schema, &path)?;
                if let Ok(env) = std::fs::read_to_string(schema.workspace.join(".env")) {
                    variables.extend(read_dot_env(&env));
                }
                let version = version_of(text.as_bytes());
                (text, Some(version))
            }
            Some(_) => return Err(validation("schema is the route of a schema (none: a new one)")),
        };
        variables
            .extend(given::<BTreeMap<String, String>>(body, "variables", "{ NAME: \"value\" }")?.unwrap_or_default());
        Ok((text, version, variables))
    }

    /// The tables of a connection that is not saved yet (or of a source of the schema): what the wizard shows to choose
    pub async fn wizard_structure(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        if body.get("known").is_some_and(Value::is_object) {
            return self.known_structure(principal, body).await;
        }
        let (text, _, variables) = self.wizard_target(principal, body, "infrastructure.write")?;
        if body.get("openapi").is_some_and(Value::is_object) {
            tracing_info(&format!(
                "admin: \"{}\" reads the OpenAPI document of a source",
                principal.name
            ));
            let api = read_api(body, &variables).await?;
            let (url, warnings) = (api.url.clone(), api.warnings.clone());
            let source = KnownSource::api(api)?;
            let mut out = json!({
                "source": text_at(&body["source"], "name").unwrap_or_default(), "dialect": source.dialect,
                "mapping": DEFAULT, "stage": DEFAULT, "readAt": now_iso(), "entities": source.tables(),
                "title": source.known.name, "version": source.known.version, "warnings": warnings
            });
            if let Some(url) = url {
                out["url"] = Value::from(url);
            }
            return Ok(out);
        }
        let source = chosen(body, &Self::parsed(&text)?)?;
        tracing_info(&format!(
            "admin: \"{}\" reads the structure of a {} source (\"{}\")",
            principal.name,
            source.dialect.as_str(),
            source.name
        ));
        let schema = reading_schema(json!({ "entities": [] }), json!({ "name": DEFAULT }), &source, DEFAULT);
        let orm = reader(schema, &source, &variables).await?;
        let mappings = read(&orm, Box::pin(orm.stage_read(&QueryOptions::stage(DEFAULT)))).await?;
        let mapping = mappings
            .first()
            .map(serde_json::to_value)
            .transpose()
            .map_err(|e| GatewayError::internal(e.to_string()))?
            .unwrap_or_default();
        let mut out = json!({
            "source": source.name, "dialect": source.dialect.as_str(), "mapping": DEFAULT, "stage": DEFAULT,
            "readAt": now_iso(), "entities": list(&mapping, "/entities")
        });
        if let Some(db_schema) = mapping.get("dbSchema").filter(|s| !s.is_null()) {
            out["dbSchema"] = db_schema.clone();
        }
        Ok(out)
    }

    /// The `lambdaORM.yaml` with the tables and columns chosen, its source, its mapping and the rule of its stage:
    /// `{ text, version?, diff, entities, warnings }`. Nothing is written.
    pub async fn wizard_preview(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        let (text, version, variables) = self.wizard_target(principal, body, "config.write")?;
        let before = Self::parsed(&text)?;
        // a known schema: its entities are taken from it, and its source may have no connection yet
        let known = match body.get("known") {
            _ if body.get("openapi").is_some_and(Value::is_object) => {
                // reading its URL makes the gateway connect where it is told
                if let Some(path) = body.get("schema").and_then(Value::as_str) {
                    self.require(principal, "infrastructure.write", &normalize_path(path))?;
                }
                Some(KnownSource::api(read_api(body, &variables).await?)?)
            }
            Some(known) if known.is_object() => Some(KnownSource::of(known).await?),
            _ => None,
        };
        let mut body = body.clone();
        if let Some(known) = &known {
            body["source"]["dialect"] = Value::from(known.dialect.clone());
            if known.mock {
                let path = text_at(&body, "schema")
                    .ok_or_else(|| validation("the sample data is for a schema that exists"))?;
                let workspace = self.schema(&normalize_path(path))?.workspace.clone();
                let file = mock_file(&workspace, &known.known);
                body["source"]["connection"] = json!({ "file": file.to_string_lossy() });
            }
        }
        let body = &body;
        let source = chosen(body, &before)?;
        if source.is_new
            && let Some(path) = body.get("schema").and_then(Value::as_str)
        {
            self.require(principal, "infrastructure.write", &normalize_path(path))?;
        }
        let alone = only_source(body);
        if alone && (known.is_some() || !source.is_new) {
            return Err(validation(
                "onlySource is for a new source by its connection: not of a known product, nor with a document",
            ));
        }
        let selection = if alone {
            Selection::default()
        } else {
            Selection::of(body)?
        };
        let stages = names(list(&before, "/infrastructure/stages"));
        let stage = match text_at(body, "stage") {
            Some(stage) if stages.contains(stage) => stage.to_owned(),
            Some(stage) => return Err(validation(format!("unknown stage \"{stage}\""))),
            None => list(&before, "/infrastructure/stages")
                .first()
                .map_or(DEFAULT, name_of)
                .to_owned(),
        };
        let domain_before = names(list(&before, "/domain/entities"));
        let mut after = before.clone();
        let mapping_name;
        let added: Vec<Value>;
        let mut warnings: Vec<String> = Vec::new();
        let mut left_out = 0;
        if source.is_new {
            // read on an empty model: a table is never taken for an entity of another source
            let mappings = list(&before, "/infrastructure/mappings");
            let unused = version.is_none() && list(&before, "/infrastructure/sources").is_empty();
            mapping_name = if unused {
                mappings.first().map_or(DEFAULT, name_of).to_owned()
            } else {
                free_name(&source.name, &names(mappings))
            };
            let mut mapped: Value;
            let mut found: Vec<Value>;
            if alone {
                (found, mapped) = (Vec::new(), json!([]));
            } else if let Some(known) = &known {
                let taken = known.take(&selection, list(&before, "/domain/enums"))?;
                left_out = taken.dropped;
                found = taken.entities;
                mapped = Value::from(taken.mapped);
                if !taken.enums.is_empty() {
                    list_mut(&mut after, "domain", "enums").extend(taken.enums);
                }
            } else {
                let schema = reading_schema(
                    json!({ "entities": [] }),
                    json!({ "name": mapping_name }),
                    &source,
                    &stage,
                );
                let orm = reader(schema, &source, &variables).await?;
                let pulled = read(&orm, Box::pin(orm.pull_preview(&selection.pull(&stage, &source.name)))).await?;
                let pulled = serde_json::to_value(&pulled).map_err(|e| GatewayError::internal(e.to_string()))?;
                found = list(&pulled, "/domain/entities").to_vec();
                mapped = list(&pulled, "/infrastructure/mappings")
                    .first()
                    .map_or(Value::Null, |m| m["entities"].clone());
            }
            prefix_entities(&entity_prefix(body)?, &mut found, &mut mapped);
            added = found;
            let mappings = list_mut(&mut after, "infrastructure", "mappings");
            match mappings.iter_mut().find(|m| name_of(m) == mapping_name) {
                Some(mapping) => mapping["entities"] = mapped,
                None => mappings.push(json!({ "name": mapping_name, "entities": mapped })),
            }
            let mut written =
                json!({ "name": source.name, "dialect": source.dialect.as_str(), "mapping": mapping_name });
            // without a connection the source is disconnected: it is completed later
            if !source.connection.is_null() && source.connection != json!("") {
                written["connection"] = source.connection.clone();
            }
            if let Some(known) = &known {
                written["description"] = Value::from(known.known.description.clone());
            }
            list_mut(&mut after, "infrastructure", "sources").push(written);
            let clash: Vec<&str> = added
                .iter()
                .map(name_of)
                .filter(|n| domain_before.iter().any(|b| b.eq_ignore_ascii_case(n)))
                .collect();
            if !clash.is_empty() {
                return Err(clashes(&clash));
            }
            list_mut(&mut after, "domain", "entities").extend(added.iter().cloned());
        } else {
            let saved = list(&before, "/infrastructure/sources")
                .iter()
                .find(|s| name_of(s) == source.name)
                .cloned()
                .unwrap_or_default();
            mapping_name = text_at(&saved, "mapping").unwrap_or(&source.name).to_owned();
            let mappings = list(&before, "/infrastructure/mappings");
            let mapping = mappings
                .iter()
                .find(|m| name_of(m) == mapping_name)
                .cloned()
                .unwrap_or_else(|| json!({ "name": mapping_name }));
            let mut schema = reading_schema(before["domain"].clone(), mapping.clone(), &source, &stage);
            // the mapping may extend others
            schema["infrastructure"]["mappings"] = if mappings.is_empty() {
                json!([mapping])
            } else {
                Value::from(mappings.to_vec())
            };
            let orm = reader(schema, &source, &variables).await?;
            let found = read(&orm, Box::pin(orm.pull_preview(&selection.pull(&stage, &source.name)))).await?;
            let found = serde_json::to_value(&found).map_err(|e| GatewayError::internal(e.to_string()))?;
            // an entity only another source has must not change: the table needs another name
            let own = names(list(&mapping, "/entities"));
            let others: BTreeSet<String> = mappings
                .iter()
                .filter(|m| name_of(m) != mapping_name)
                .flat_map(|m| names(list(m, "/entities")))
                .filter(|n| !own.contains(n))
                .collect();
            let loaded =
                serde_json::to_value(&orm.state().original).map_err(|e| GatewayError::internal(e.to_string()))?;
            let was = |name: &str| {
                list(&loaded, "/domain/entities")
                    .iter()
                    .find(|e| name_of(e) == name)
                    .cloned()
            };
            let clash: Vec<&str> = list(&found, "/domain/entities")
                .iter()
                .filter(|e| others.contains(name_of(e)) && was(name_of(e)).as_ref() != Some(*e))
                .map(name_of)
                .collect();
            if !clash.is_empty() {
                return Err(clashes(&clash));
            }
            added = list(&found, "/domain/entities")
                .iter()
                .filter(|e| was(name_of(e)).as_ref() != Some(*e))
                .cloned()
                .collect();
            after["domain"]["entities"] = found["domain"]["entities"].clone();
            let mapped = list(&found, "/infrastructure/mappings").to_vec();
            *list_mut(&mut after, "infrastructure", "mappings") = mapped;
        }
        let known = names(list(&after, "/domain/entities"));
        let dropped = left_out + drop_dangling_relations(list_mut(&mut after, "domain", "entities"), &known);
        if dropped > 0 {
            warnings.push(format!(
                "{dropped} relation{} to tables that are not chosen {} left out",
                if dropped > 1 { "s" } else { "" },
                if dropped > 1 { "are" } else { "is" }
            ));
        }
        let new: Vec<String> = added
            .iter()
            .map(|e| name_of(e).to_owned())
            .filter(|n| !domain_before.contains(n))
            .collect();
        let stages = list_mut(&mut after, "infrastructure", "stages");
        if stages.is_empty() {
            stages.push(json!({ "name": stage, "sources": [] }));
        }
        if let Some(stage) = stages.iter_mut().find(|s| name_of(s) == stage) {
            route(stage, &source.name, &new, &mut warnings);
        }
        let merged = yaml_merge::merge(&text, &after);
        let issues = Self::issues(&merged);
        if !issues.is_empty() {
            return Err(Self::invalid(&issues));
        }
        let without_key: Vec<&str> = added
            .iter()
            .filter(|e| list(e, "/primaryKey").is_empty() && e["view"] != json!(true))
            .map(name_of)
            .collect();
        if !without_key.is_empty() {
            warnings.push(format!("without a primary key: {}", without_key.join(", ")));
        }
        let entities: Vec<Value> = added
            .iter()
            .map(|e| {
                json!({
                    "name": name_of(e), "new": new.iter().any(|n| n == name_of(e)),
                    "properties": list(e, "/properties").len()
                })
            })
            .collect();
        let mut out = json!({
            "text": merged, "stage": stage, "source": source.name, "mapping": mapping_name, "entities": entities,
            "warnings": warnings,
            "diff": line_diff(&text, &merged, 3)
        });
        if let Some(version) = version {
            out["version"] = Value::from(version);
        }
        Ok(out)
    }
}

fn clashes(names: &[&str]) -> GatewayError {
    validation(format!(
        "the schema has {} already, of another source: give the new ones a prefix, or another name",
        names.join(", ")
    ))
    .with_details(json!({ "entities": names }))
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::sync::Arc;

    use lambdaorm_base::app_queries;

    use super::*;
    use crate::application::admin::workspaces::Workspaces;
    use crate::application::catalog::Catalog;
    use crate::application::schemas::{Directory, ServedSchema};
    use crate::domain::config::{AdminConfig, SchemaConfig, read_config};
    use crate::infrastructure::loader::{SchemaDescriptor, settings_of};

    #[test]
    fn rules_take_the_new_entities() {
        let mut warnings = Vec::new();
        let entities = ["Rna".to_owned(), "Xrefs".to_owned()];
        let mut routed = |sources: Value| {
            let mut stage = json!({ "name": "default", "sources": sources });
            route(&mut stage, "rna", &entities, &mut warnings);
            stage["sources"].clone()
        };
        assert_eq!(routed(json!([])), json!([{ "name": "rna" }]));
        assert_eq!(routed(json!([{ "name": "rna" }])), json!([{ "name": "rna" }]));
        // before the one that takes the rest, after those with a condition
        let others = routed(json!([{ "name": "a", "condition": "entity.in([\"A\"])" }, { "name": "b" }]));
        assert_eq!(
            others[1],
            json!({ "name": "rna", "condition": "entity.in([\"Rna\",\"Xrefs\"])" })
        );
        assert_eq!(others[2]["name"], "b");
        let added = routed(json!([{ "name": "rna", "condition": "entity.in(['Rna', 'Genes'])" }]));
        assert_eq!(added[0]["condition"], "entity.in([\"Rna\",\"Genes\",\"Xrefs\"])");
        let kept = routed(json!([{ "name": "rna", "condition": "read" }]));
        assert_eq!(kept[0]["condition"], "read");
        assert_eq!(warnings.len(), 1);
    }

    async fn database(file: &Path, sentences: &[&str]) {
        std::fs::write(file, b"").unwrap();
        let source = Chosen {
            name: "db".into(),
            dialect: Dialect::SQLjs,
            connection: json!({ "file": file }),
            is_new: true,
        };
        let schema = reading_schema(json!({ "entities": [] }), json!({ "name": "db" }), &source, "default");
        let orm = reader(schema, &source, &BTreeMap::new()).await.unwrap();
        let mut connection = orm.connections().acquire("db").await.unwrap();
        for sentence in sentences {
            connection.execute_sentence(sentence).await.unwrap();
        }
        orm.connections().release(connection).await.unwrap();
        orm.end().await.unwrap();
    }

    /// The administration of a gateway without schemas, that creates them in `root`
    fn service(root: &Path) -> AdminService {
        let config = Arc::new(
            read_config("transports: { http: { port: 1 } }\n", &|_| None)
                .unwrap()
                .config,
        );
        let catalog = Arc::new(Catalog::new(&config, vec![]));
        let (events, _) = tokio::sync::broadcast::channel(16);
        let directory = Arc::new(Directory::new(vec![], events.clone()));
        let made = Arc::clone(&catalog);
        let make = move |path: &str, workspace: PathBuf| {
            let descriptor = SchemaDescriptor {
                path: path.to_owned(),
                workspace: workspace.clone(),
                overrides: SchemaConfig {
                    path: path.to_owned(),
                    ..SchemaConfig::default()
                },
            };
            Arc::new(ServedSchema::new(
                path.to_owned(),
                workspace,
                settings_of(&config, &descriptor),
                Arc::clone(&made),
                events.clone(),
            ))
        };
        AdminService::new(
            directory,
            catalog,
            AdminConfig {
                allow_anonymous: true,
                max_file_bytes: 1 << 20,
            },
        )
        .with_workspaces(Workspaces {
            root: root.to_path_buf(),
            make: Arc::new(make),
        })
    }

    #[tokio::test]
    async fn a_schema_from_a_database_and_more_tables_later() {
        let root = std::env::temp_dir().join(format!("dg-wizard-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("lab.sqlite");
        database(
            &file,
            &[
                "CREATE TABLE lab_genes (id INTEGER PRIMARY KEY, gene_name TEXT NOT NULL, secret TEXT)",
                "CREATE TABLE lab_exons (id INTEGER PRIMARY KEY, gene_id INTEGER, size INTEGER, \
                 CONSTRAINT fk_gene FOREIGN KEY (gene_id) REFERENCES lab_genes (id))",
                "INSERT INTO lab_genes VALUES (1, 'BRCA1', 'x')",
            ],
        )
        .await;
        let admin = service(&root);
        let who = Principal::default();
        let variables = json!({ "DG_WIZARD_LAB_CNX": json!({ "file": file }).to_string() });
        let source = json!({ "name": "lab", "dialect": "SQLjs", "connection": "${DG_WIZARD_LAB_CNX}" });

        // its tables, without a schema
        let read = admin
            .wizard_structure(&who, &json!({ "source": source, "variables": variables }))
            .await
            .unwrap();
        assert_eq!(names(list(&read, "/entities")).len(), 2, "{read}");
        // an engine without tables to read: only its source, with its mapping and its place in the stage; it isn't asked
        let cache = json!({ "name": "cache", "dialect": "Redis", "connection": { "host": "127.0.0.1", "port": 1 } });
        let alone = json!({ "path": "lab", "name": "Lab", "source": cache, "onlySource": true });
        let preview = admin.wizard_preview(&who, &alone).await.unwrap();
        assert_eq!(preview["entities"], json!([]));
        let written = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        assert_eq!(written["infrastructure"]["sources"][0]["dialect"], "Redis", "{preview}");
        assert_eq!(written["infrastructure"]["stages"][0]["sources"][0]["name"], "cache");
        let known = json!({ "path": "lab", "source": cache, "onlySource": true, "known": { "name": "gitea" } });
        assert!(admin.wizard_preview(&who, &known).await.is_err());

        // a missing variable, a missing file, an API: said, nothing created
        for wrong in [
            json!({ "source": source }),
            json!({ "source": { "name": "x", "dialect": "SQLjs", "connection": { "file": root.join("no.sqlite") } } }),
            json!({ "source": { "name": "x", "dialect": "Http", "connection": { "url": "http://x" } } }),
        ] {
            assert_eq!(admin.wizard_structure(&who, &wrong).await.unwrap_err().status, 400);
        }
        assert!(!root.join("no.sqlite").exists());

        // one table, without one of its columns: its relation to a table not chosen is left out
        let request = json!({
            "path": "lab", "name": "Lab", "source": source, "variables": variables, "entities": ["lab_exons"],
            "columns": { "lab_exons": ["id", "gene_id"] }, "tablePrefix": "lab_"
        });
        let preview = admin.wizard_preview(&who, &request).await.unwrap();
        assert!(!root.join("lab").exists());
        assert_eq!(
            preview["entities"],
            json!([{ "name": "Exons", "new": true, "properties": 2 }]),
            "{preview}"
        );
        let text = preview["text"].as_str().unwrap();
        assert!(!text.contains("lab.sqlite") && !text.contains("fkGene"), "{text}");
        assert!(preview["warnings"][0].as_str().unwrap().contains("not chosen"));

        // created with it, it answers at once: its variable is only in its .env
        let created = admin
            .create(&who, &json!({ "path": "lab", "text": text, "variables": variables }))
            .await
            .unwrap();
        assert_eq!(created["status"], "ready");
        let checks = admin.check_sources(&who, "lab", &json!({})).await.unwrap();
        assert_eq!(checks["checks"][0]["ok"], true, "{checks}");
        let state = admin.schema("lab").unwrap().orm().unwrap();
        assert!(
            !serde_json::to_string(state.state().schema.as_ref())
                .unwrap()
                .contains("lab.sqlite")
        );

        // another table of the same source: added, with the relation that now has where to go
        let more =
            json!({ "schema": "lab", "source": { "name": "lab" }, "entities": ["lab_genes"], "tablePrefix": "lab_" });
        let preview = admin.wizard_preview(&who, &more).await.unwrap();
        assert_eq!(preview["entities"][0]["name"], "Genes", "{preview}");
        assert_eq!(preview["version"], created["version"]);
        let text = preview["text"].as_str().unwrap();
        assert!(text.contains("Exons") && text.contains("Genes"));
        admin
            .write_schema(&who, "lab", Some(text), preview["version"].as_str())
            .await
            .unwrap();

        // another source, alone, takes no entity of the first one
        let mut second = alone.clone();
        second["schema"] = json!("lab");
        second.as_object_mut().unwrap().remove("path");
        let preview = admin.wizard_preview(&who, &second).await.unwrap();
        let after = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        assert_eq!(
            after["infrastructure"]["stages"][0]["sources"],
            json!([{ "name": "cache", "condition": "entity.in([])" }, { "name": "lab" }])
        );

        // the same tables from another source: another name, and its own rule in the stage
        let other = |names: Value| {
            json!({
                "schema": "lab", "variables": variables, "entities": ["lab_genes"], "tablePrefix": "lab_", "names": names,
                "source": { "name": "copy", "dialect": "SQLjs", "connection": "${DG_WIZARD_LAB_CNX}" }
            })
        };
        let clash = admin.wizard_preview(&who, &other(json!({}))).await.unwrap_err();
        assert_eq!((clash.status, clash.message.contains("Genes")), (400, true));
        let preview = admin
            .wizard_preview(&who, &other(json!({ "lab_genes": "CopiedGenes" })))
            .await
            .unwrap();
        let after = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        assert_eq!(
            after["infrastructure"]["stages"][0]["sources"],
            json!([{ "name": "copy", "condition": "entity.in([\"CopiedGenes\"])" }, { "name": "lab" }])
        );
        assert_eq!(preview["mapping"], "copy");
        // or a prefix for all of them: the relations and the mapping follow
        let mut prefixed = other(json!({}));
        prefixed["entities"] = json!(["lab_genes", "lab_exons"]);
        prefixed["entityPrefix"] = json!("Copy");
        let preview = admin.wizard_preview(&who, &prefixed).await.unwrap();
        let after = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        let entities = list(&after, "/domain/entities");
        let exons = entities.iter().find(|e| name_of(e) == "CopyExons").unwrap();
        assert_eq!(exons["relations"][0]["entity"], "CopyGenes", "{exons}");
        let mapping = list(&after, "/infrastructure/mappings")
            .iter()
            .find(|m| name_of(m) == "copy")
            .unwrap();
        assert!(
            list(mapping, "/entities")
                .iter()
                .any(|e| name_of(e) == "CopyGenes" && e["mapping"] == "lab_genes"),
            "{mapping}"
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn a_source_of_an_api_from_its_openapi_document() {
        use axum::http::HeaderMap;
        let document = json!({
            "openapi": "3.0.3", "info": { "title": "Shop API", "version": "1" }, "servers": [{ "url": "/v1" }],
            "paths": {
                "/customers": { "get": {
                    "parameters": [{ "name": "q", "in": "query", "schema": { "type": "string" } }, { "name": "status", "in": "query", "schema": { "type": "string" } }],
                    "responses": { "200": { "content": { "application/json": { "schema": { "type": "array", "items": { "$ref": "#/components/schemas/Customer" } } } } } } } },
                "/customers/{id}": { "get": { "responses": { "200": { "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Customer" } } } } } } }
            },
            "components": { "schemas": { "Customer": { "properties": {
                "id": { "type": "integer" }, "full_name": { "type": "string" }, "status": { "type": "string" }, "notes": { "type": "string" }
            } } } }
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let served = document.to_string();
        let app = axum::Router::new().route(
            "/openapi.json",
            axum::routing::get(move |headers: HeaderMap| async move {
                if headers.get("x-api-key").is_some_and(|k| k == "s3cret") {
                    (axum::http::StatusCode::OK, served)
                } else {
                    (axum::http::StatusCode::UNAUTHORIZED, String::new())
                }
            }),
        );
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let root = std::env::temp_dir().join(format!("dg-openapi-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let admin = service(&root);
        let who = Principal::default();
        admin.create(&who, &json!({ "path": "shop" })).await.unwrap();
        let connection = json!({ "url": format!("{base}/v1"), "headers": { "x-api-key": "${DG_SHOP_KEY}" } });
        let mut asked = json!({
            "schema": "shop", "source": { "name": "crm", "dialect": "Http", "connection": connection },
            "openapi": { "url": format!("{base}/openapi.json") }, "variables": { "DG_SHOP_KEY": "s3cret" }
        });
        let read = admin.wizard_structure(&who, &asked).await.unwrap();
        assert_eq!(
            (&read["title"], &read["url"]),
            (&json!("Shop API"), &json!(format!("{base}/v1")))
        );
        assert_eq!(read["entities"][0]["mapping"], "/customers");
        // the headers of the connection don't go to another server
        let mut other = asked.clone();
        other["source"]["connection"]["url"] = json!("http://api.example");
        let error = admin.wizard_structure(&who, &other).await.unwrap_err();
        assert_eq!(error.status, 422);
        assert!(error.message.contains("401"), "{}", error.message);

        // its properties renamed or left out, also in what is asked to the API
        asked["entities"] = json!(["/customers"]);
        asked["columns"] = json!({ "/customers": ["full_name", "status", "q"] });
        asked["names"] = json!({ "/customers": "Clients", "/customers.status": "state" });
        asked["entityPrefix"] = json!("Crm");
        let preview = admin.wizard_preview(&who, &asked).await.unwrap();
        let after = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        let mapping = list(&after, "/infrastructure/mappings")
            .iter()
            .flat_map(|m| list(m, "/entities"))
            .find(|e| name_of(e) == "CrmClients")
            .unwrap();
        assert_eq!(mapping["mapping"], "/customers");
        assert_eq!(
            (&mapping["http"]["filters"], &mapping["http"]["params"]),
            (&json!(["state"]), &json!(["q"]))
        );
        let entity = list(&after, "/domain/entities")
            .iter()
            .find(|e| name_of(e) == "CrmClients")
            .unwrap();
        assert_eq!(
            names(list(entity, "/properties")),
            ["fullName", "id", "q", "state"].map(str::to_owned).into()
        );
        let source = list(&after, "/infrastructure/sources")
            .iter()
            .find(|s| name_of(s) == "crm")
            .unwrap();
        assert_eq!(
            (&source["dialect"], &source["connection"]),
            (&json!("Http"), &connection)
        );
        assert!(!preview["text"].as_str().unwrap().contains("s3cret"));

        // the text of a file, without a connection
        let file = json!({ "schema": "shop", "source": { "name": "crm" }, "openapi": { "text": document.to_string() }, "entities": ["/customers"] });
        assert!(admin.wizard_preview(&who, &file).await.is_ok());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn a_source_of_the_sample_data_of_a_known_schema() {
        let root = std::env::temp_dir().join(format!("dg-mock-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let admin = service(&root);
        let who = Principal::default();
        admin.create(&who, &json!({ "path": "shop" })).await.unwrap();
        let one = admin.known_schema("keycloak", None).await.unwrap();
        assert!(one["mock"]["entities"].as_u64().unwrap() > 50, "{one}");
        // an IDE that doesn't know it isn't offered it as one more database
        assert!(list(&one, "/dialects").iter().all(|d| d["dialect"] != "Mock"), "{one}");

        let known = json!({ "name": "keycloak", "version": one["version"], "dialect": "Mock" });
        let mut asked = json!({ "schema": "shop", "source": { "name": "sso" }, "known": known, "entityPrefix": "Kc" });
        let read = admin.wizard_structure(&who, &asked).await.unwrap();
        assert_eq!(read["dialect"], "SQLjs");
        asked["entities"] = list(&read, "/entities").iter().map(|e| e["mapping"].clone()).collect();
        let project = admin.known_project(&who, &asked).await.unwrap();
        for query in list(&project, "/content").iter().flat_map(|f| list(f, "/content")) {
            assert_eq!(query["ok"], true, "{query}");
        }
        let preview = admin.wizard_preview(&who, &asked).await.unwrap();
        let made = admin.known_mock(&who, "shop", &asked).await.unwrap();
        assert_eq!(made["created"], true);
        let after = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        let source = list(&after, "/infrastructure/sources")
            .iter()
            .find(|s| name_of(s) == "sso")
            .unwrap();
        assert_eq!(source["connection"], made["connection"]);
        let file = std::path::PathBuf::from(made["connection"]["file"].as_str().unwrap());
        assert!(file.starts_with(root.join("shop")), "{}", file.display());
        assert_eq!(std::fs::read_dir(file.parent().unwrap()).unwrap().count(), 1);
        // again, for another source: the same one
        assert_eq!(admin.known_mock(&who, "shop", &asked).await.unwrap()["created"], false);

        // written, its rows are read by their new names
        admin
            .write_schema(&who, "shop", preview["text"].as_str(), preview["version"].as_str())
            .await
            .unwrap();
        let orm = admin.schema("shop").unwrap().orm().unwrap();
        let stage = QueryOptions::stage(preview["stage"].as_str().unwrap());
        let rows = orm
            .execute("KcUsers.map(p => { name: p.username })", h3lp::Value::Null, &stage)
            .await
            .unwrap();
        assert!(rows.to_json().contains("name"), "{}", rows.to_json());

        let nothing = json!({ "known": { "name": "nothing" } });
        assert_eq!(admin.known_mock(&who, "shop", &nothing).await.unwrap_err().status, 404);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn a_source_of_a_known_schema_without_its_connection() {
        let root = std::env::temp_dir().join(format!("dg-known-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let admin = service(&root);
        let who = Principal::default();
        let all = admin.known_schemas();
        assert!(list(&all, "/schemas").len() > 200);
        let one = admin.known_schema("keycloak", None).await.unwrap();
        assert_eq!(one["category"], "identity", "{one}");
        assert!(list(&one, "/dialects").iter().any(|d| d["dialect"] == "MySQL"), "{one}");
        assert_eq!(admin.known_schema("nothing", None).await.unwrap_err().status, 404);

        admin.create(&who, &json!({ "path": "shop" })).await.unwrap();
        let known = json!({ "name": "keycloak", "version": one["version"], "dialect": "PostgreSQL" });
        let asked = json!({ "schema": "shop", "source": { "name": "sso" }, "known": known });
        let read = admin.wizard_structure(&who, &asked).await.unwrap();
        assert!(list(&read, "/entities").len() > 50);
        let mut request = asked.clone();
        request["entities"] = json!(["user_entity", "user_attribute"]);
        let preview = admin.wizard_preview(&who, &request).await.unwrap();
        assert_eq!(list(&preview, "/entities").len(), 2, "{preview}");
        let after = AdminService::parsed(preview["text"].as_str().unwrap()).unwrap();
        let source = list(&after, "/infrastructure/sources")
            .iter()
            .find(|s| name_of(s) == "sso")
            .unwrap();
        assert!(source.get("connection").is_none(), "{source}");
        assert!(source["description"].as_str().unwrap().contains("Keycloak"));
        // its project on what was chosen: the queries that use something else are not ok, and say why
        let project = admin.known_project(&who, &request).await.unwrap();
        assert_eq!(project["name"], "Keycloak");
        let queries: Vec<&Value> = list(&project, "/content")
            .iter()
            .flat_map(|f| list(f, "/content"))
            .collect();
        let query = |name: &str| *queries.iter().find(|q| q["name"] == name).unwrap();
        assert_eq!(query("realms")["ok"], false, "{}", query("realms"));
        assert_eq!(query("realms")["error"], "the entity Realms is not chosen");
        let mut whole = request.clone();
        whole["entities"] = list(&read, "/entities").iter().map(|e| e["mapping"].clone()).collect();
        let project = admin.known_project(&who, &whole).await.unwrap();
        let queries: Vec<&Value> = list(&project, "/content")
            .iter()
            .flat_map(|f| list(f, "/content"))
            .collect();
        assert!(queries.len() >= 20);
        for query in &queries {
            assert_eq!(query["ok"], true, "{query}");
        }
        // with a prefix, their queries follow it; what the schema has by the same name is not taken for theirs
        let mut prefixed = whole.clone();
        prefixed["entityPrefix"] = json!("Kc");
        let preview_with = admin.wizard_preview(&who, &prefixed).await.unwrap();
        for entity in list(&preview_with, "/entities") {
            assert!(name_of(entity).starts_with("Kc"), "{entity}");
        }
        let project = admin.known_project(&who, &prefixed).await.unwrap();
        for query in list(&project, "/content").iter().flat_map(|f| list(f, "/content")) {
            assert_eq!(query["ok"], true, "{query}");
            assert!(query["body"].as_str().unwrap().contains("Kc"), "{query}");
        }
        prefixed["entityPrefix"] = json!("1 x");
        assert_eq!(admin.wizard_preview(&who, &prefixed).await.unwrap_err().status, 400);
        // all the entities, one of them without a property
        whole["columns"] = json!({ "realm": ["name"] });
        let project = admin.known_project(&who, &whole).await.unwrap();
        let queries: Vec<&Value> = list(&project, "/content")
            .iter()
            .flat_map(|f| list(f, "/content"))
            .collect();
        let query = |name: &str| *queries.iter().find(|q| q["name"] == name).unwrap();
        assert_eq!(query("realms")["ok"], false);
        assert_eq!(query("usersPerRealm")["ok"], true, "{}", query("usersPerRealm"));

        // a default the user wrote without quotes, as λORM takes it
        let text = "domain:\n  entities:\n    - name: Items\n      primaryKey: [id]\n      properties:\n        \
                    - { name: id, type: integer }\n        - { name: stock, type: integer, default: 0 }\n";
        admin
            .create(&who, &json!({ "path": "stock", "text": text }))
            .await
            .unwrap();
        let mut unquoted = request.clone();
        unquoted["schema"] = json!("stock");
        let project = admin.known_project(&who, &unquoted).await.unwrap();
        assert_eq!(project["name"], "Keycloak");

        // written, the schema serves though that source is disconnected
        admin
            .write_schema(&who, "shop", preview["text"].as_str(), preview["version"].as_str())
            .await
            .unwrap();
        let orm = admin.schema("shop").unwrap().orm().unwrap();
        assert!(orm.state().schema.domain.entities.len() >= 2);
        // the project created with its queries in one write
        let mut chosen = query("usersPerRealm").clone();
        chosen.as_object_mut().unwrap().remove("ok");
        let made =
            json!({ "name": "Keycloak", "content": [{ "name": "Realms", "type": "folder", "content": [chosen] }] });
        admin.create_project(&who, "shop", &made).await.unwrap();
        assert_eq!(
            app_queries(&admin.schema("shop").unwrap().orm().unwrap().state().schema).len(),
            1
        );
        let checks = admin.check_sources(&who, "shop", &json!({ "sources": ["sso"] })).await;
        assert!(
            checks.is_err() || checks.as_ref().unwrap()["checks"][0]["ok"] == false,
            "{checks:?}"
        );
        // the name is taken now
        assert_eq!(admin.wizard_preview(&who, &request).await.unwrap_err().status, 400);
        let _ = std::fs::remove_dir_all(&root);
    }
}
