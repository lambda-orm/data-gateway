//! The schemas of known products (Keycloak, Grafana, Odoo…) that `lambdaorm-schemas` has in the binary (docs/LAMBDAORM_SCHEMAS.md): the list of
//! them, what one has for each dialect, and its entities as the wizard of a source takes them (`source_import`), chosen
//! by their tables and columns as those of a database. No database is read.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use lambdaorm::{Orm, QueryOptions};
use lambdaorm_base::{Dialect, app_queries};
use lambdaorm_schemas::{KnownMock, KnownSchema, KnownSchemaFilter, KnownSchemas, MOCK_DIALECT};
use serde_json::{Value, json};

use super::AdminService;
use super::openapi::Api;
use super::source_import::{Selection, entity_prefix, free_name, list, name_of, names, text_at, validation};
use crate::application::yaml_merge::schema_of;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

/// The dialect as the sources of a schema are written: SQLite is `SQLjs`
fn dialect_name(dialect: &str) -> &str {
    match Dialect::parse(dialect) {
        Some(Dialect::SQLite | Dialect::SqlLite | Dialect::SQLjs) => "SQLjs",
        Some(d) => d.as_str(),
        None => dialect,
    }
}

/// One name or a list of them (`from`, `to` of a relation), each one as it is called now; `None`: one is not taken
fn renamed(value: &Value, columns: &BTreeMap<String, String>) -> Option<Value> {
    match value {
        Value::String(name) => columns.get(name).map(|n| Value::from(n.clone())),
        Value::Array(all) => all
            .iter()
            .map(|v| renamed(v, columns))
            .collect::<Option<Vec<_>>>()
            .map(Value::from),
        _ => None,
    }
}

/// A known schema in one of its dialects
pub(super) struct KnownSource {
    pub known: KnownSchema,
    pub dialect: String,
    stage: String,
    schema: Value,
    mapping: Value,
    /// its sample data: a SQLite the gateway makes (`known_mock`), not a database of the product
    pub mock: bool,
}

/// What is taken of a known schema, by the names it will have
#[derive(Default)]
pub(super) struct Taken {
    pub entities: Vec<Value>,
    pub mapped: Vec<Value>,
    pub enums: Vec<Value>,
    /// the relations left out: they go to what is not chosen
    pub dropped: usize,
    /// by the name of each entity in the known schema, the one it has now
    pub names: BTreeMap<String, String>,
}

async fn read_known(name: &str, version: Option<&str>) -> GatewayResult<(KnownSchema, Value)> {
    let (name, version) = (name.to_owned(), version.map(str::to_owned));
    // up to 1 MB of YAML, compressed
    tokio::task::spawn_blocking(move || {
        let known_schemas = KnownSchemas::new();
        let schema = known_schemas
            .get_schema(&name, version.as_deref())
            .map_err(|e| GatewayError::not_found(e.to_string()))?;
        let filter = KnownSchemaFilter {
            name: Some(name),
            version: version.clone(),
            ..KnownSchemaFilter::default()
        };
        // by version: without one, the newest
        let known = known_schemas
            .list_schemas(&filter)
            .pop()
            .ok_or_else(|| GatewayError::internal("known schema"))?;
        let schema = serde_json::to_value(&schema).map_err(|e| GatewayError::internal(e.to_string()))?;
        Ok((known, schema))
    })
    .await
    .map_err(|e| GatewayError::internal(format!("the known schema could not be read: {e}")))?
}

/// The sample data of a known schema, with its schema on SQLite
async fn read_mock(name: &str, version: Option<&str>) -> GatewayResult<KnownMock> {
    let (name, version) = (name.to_owned(), version.map(str::to_owned));
    tokio::task::spawn_blocking(move || {
        KnownSchemas::new()
            .get_mock(&name, version.as_deref())
            .map_err(|e| GatewayError::not_found(e.to_string()))
    })
    .await
    .map_err(|e| GatewayError::internal(format!("the sample data could not be read: {e}")))?
}

fn has_mock(known: &KnownSchema) -> bool {
    known.dialects.iter().any(|d| d == MOCK_DIALECT)
}

/// The SQLite of the sample data of a known schema, in the data/ of the workspace: the same for all its sources
pub(super) fn mock_file(workspace: &Path, known: &KnownSchema) -> PathBuf {
    let (data, _, _) = AdminService::roots(workspace);
    let name: String = format!("{}-{}", known.name, known.version)
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || "._-".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    workspace.join(data).join("mock").join(format!("{name}.sqlite"))
}

/// The connection a public source has in its schema (a database, an API or an MCP server anyone can use): written there, not
/// in a variable of the environment
fn public_connection<'a>(schema: &'a Value, dialect: &str) -> Option<&'a Value> {
    list(schema, "/infrastructure/sources")
        .iter()
        .filter(|s| text_at(s, "dialect").is_some_and(|d| dialect_name(d) == dialect))
        .filter_map(|s| s.get("connection"))
        .find(|c| c.as_object().is_some_and(|c| !c.is_empty()) && !c.to_string().contains("${"))
}

/// The stages of a known schema: each one is a dialect, with its source and its mapping
fn dialects(schema: &Value) -> Vec<(String, String, Value)> {
    let sources = list(schema, "/infrastructure/sources");
    let mappings = list(schema, "/infrastructure/mappings");
    list(schema, "/infrastructure/stages")
        .iter()
        .filter_map(|stage| {
            let rule = list(stage, "/sources").first()?;
            let source = sources.iter().find(|s| name_of(s) == name_of(rule))?;
            let mapping = mappings
                .iter()
                .find(|m| Some(name_of(m)) == text_at(source, "mapping"))?;
            Some((
                name_of(stage).to_owned(),
                dialect_name(text_at(source, "dialect")?).to_owned(),
                mapping.clone(),
            ))
        })
        .collect()
}

impl KnownSource {
    /// `{ name, version?, dialect? }`: without a version the newest, without a dialect the main one of the product; `Mock`
    /// is its sample data
    pub async fn of(known: &Value) -> GatewayResult<Self> {
        let name = text_at(known, "name").ok_or_else(|| validation("known is { name, version, dialect }"))?;
        let wanted = text_at(known, "dialect");
        let mock = wanted.is_some_and(|w| w.eq_ignore_ascii_case(MOCK_DIALECT));
        let (known_schema, schema) = if mock {
            let mock = read_mock(name, text_at(known, "version")).await?;
            let schema = serde_json::to_value(mock.schema()).map_err(|e| GatewayError::internal(e.to_string()))?;
            (mock.known().clone(), schema)
        } else {
            read_known(name, text_at(known, "version")).await?
        };
        let all = dialects(&schema);
        let names: Vec<String> = all.iter().map(|(_, d, _)| d.clone()).collect();
        let (stage, dialect, mapping) = all
            .into_iter()
            .find(|(_, d, _)| mock || wanted.is_none_or(|w| dialect_name(w).eq_ignore_ascii_case(d)))
            .ok_or_else(|| {
                validation(format!(
                    "{} {} is not known on {}; it is on {}",
                    known_schema.name,
                    known_schema.version,
                    wanted.unwrap_or("any dialect"),
                    names.join(", ")
                ))
            })?;
        Ok(KnownSource {
            known: known_schema,
            dialect,
            stage,
            schema,
            mapping,
            mock,
        })
    }

    /// The entities of an API, from its OpenAPI document (`openapi`), chosen as those of a known schema
    pub fn api(api: Api) -> GatewayResult<Self> {
        let known = json!({ "name": api.title, "version": api.version, "category": "", "description": api.title });
        let mapping = api.schema["infrastructure"]["mappings"][0].clone();
        Ok(KnownSource {
            known: serde_json::from_value(known).map_err(|e| GatewayError::internal(e.to_string()))?,
            dialect: Dialect::Http.as_str().to_owned(),
            stage: "default".into(),
            schema: api.schema,
            mapping,
            mock: false,
        })
    }

    fn mapped(&self, entity: &str) -> Option<&Value> {
        list(&self.mapping, "/entities").iter().find(|e| name_of(e) == entity)
    }

    /// Of an entity: its table, and by property its column
    fn names_of(&self, entity: &Value) -> (String, HashMap<String, String>) {
        let row = self.mapped(name_of(entity));
        let table = row
            .and_then(|r| text_at(r, "mapping"))
            .unwrap_or(name_of(entity))
            .to_owned();
        let rows = row.map_or(&[][..], |r| list(r, "/properties"));
        let columns = list(entity, "/properties")
            .iter()
            .map(|p| {
                let row = rows.iter().find(|r| name_of(r) == name_of(p));
                let column = row.and_then(|r| text_at(r, "mapping")).unwrap_or(name_of(p));
                (name_of(p).to_owned(), column.to_owned())
            })
            .collect();
        (table, columns)
    }

    /// Its tables, as the wizard shows those of a database
    pub fn tables(&self) -> Vec<Value> {
        list(&self.schema, "/domain/entities")
            .iter()
            .map(|entity| {
                let (table, columns) = self.names_of(entity);
                let rows = self.mapped(name_of(entity)).map_or(&[][..], |r| list(r, "/properties"));
                let key = list(entity, "/primaryKey");
                let properties: Vec<Value> = list(entity, "/properties")
                    .iter()
                    .map(|p| {
                        let mut out = json!({
                            "name": name_of(p), "mapping": columns[name_of(p)], "type": text_at(p, "type").unwrap_or("string")
                        });
                        for key in ["length", "required", "autoIncrement"] {
                            if let Some(v) = p.get(key) {
                                out[key] = v.clone();
                            }
                        }
                        if let Some(db_type) =
                            rows.iter().find(|r| name_of(r) == name_of(p)).and_then(|r| text_at(r, "dbType"))
                        {
                            out["dbType"] = Value::from(db_type);
                        }
                        if key.iter().any(|k| k.as_str() == Some(name_of(p))) {
                            out["primaryKey"] = Value::Bool(true);
                        }
                        out
                    })
                    .collect();
                let mut out = json!({ "name": name_of(entity), "mapping": table, "properties": properties });
                for key in ["primaryKey", "uniqueKey", "indexes", "relations", "view"] {
                    if let Some(v) = entity.get(key) {
                        out[key] = v.clone();
                    }
                }
                out
            })
            .collect()
    }

    /// The entities of the tables chosen, with the columns chosen (the primary key goes always), by the names given; the
    /// enums they use, but the ones the schema (`present`) has already the same
    pub fn take(&self, selection: &Selection, present: &[Value]) -> GatewayResult<Taken> {
        let chosen: BTreeSet<&str> = selection.tables.iter().map(String::as_str).collect();
        let given = |key: &str| {
            selection
                .names
                .as_ref()
                .and_then(|n| n.get(key))
                .map(|n| n.trim())
                .filter(|n| !n.is_empty())
                .map(str::to_owned)
        };
        // of each entity taken: its name now, and by property the name it has now
        let mut taken: BTreeMap<String, (String, BTreeMap<String, String>)> = BTreeMap::new();
        let mut found: BTreeSet<String> = BTreeSet::new();
        for entity in list(&self.schema, "/domain/entities") {
            let (table, columns) = self.names_of(entity);
            if !chosen.contains(table.as_str()) {
                continue;
            }
            let picked = selection.columns.as_ref().and_then(|c| c.get(&table));
            let key = list(entity, "/primaryKey");
            // the route of a list of an API needs its parameters
            let route = self
                .mapped(name_of(entity))
                .and_then(|m| m.pointer("/http/list").or_else(|| m.pointer("/mcp/list")))
                .and_then(Value::as_str)
                .unwrap_or_default();
            let properties = list(entity, "/properties")
                .iter()
                .map(name_of)
                .filter(|p| {
                    picked.is_none_or(|c| c.contains(&columns[*p]))
                        || key.iter().any(|k| k.as_str() == Some(p))
                        || route.contains(&format!("{{{}}}", columns[*p]))
                })
                .map(|p| {
                    let name = given(&format!("{table}.{}", columns[p])).unwrap_or_else(|| p.to_owned());
                    (p.to_owned(), name)
                })
                .collect();
            let name = given(&table).unwrap_or_else(|| name_of(entity).to_owned());
            taken.insert(name_of(entity).to_owned(), (name, properties));
            found.insert(table);
        }
        let unknown: Vec<&str> = chosen.iter().filter(|t| !found.contains(**t)).copied().collect();
        if !unknown.is_empty() {
            return Err(validation(format!(
                "{} {} has no table {}",
                self.known.name,
                self.known.version,
                unknown.join(", ")
            )));
        }
        let mut out = Taken::default();
        let mut enums: BTreeMap<String, String> = BTreeMap::new();
        for entity in list(&self.schema, "/domain/entities") {
            let Some((name, columns)) = taken.get(name_of(entity)) else {
                continue;
            };
            let mut next = entity.clone();
            next["name"] = Value::from(name.clone());
            let mut properties = Vec::new();
            for property in list(entity, "/properties") {
                let Some(renamed) = columns.get(name_of(property)) else {
                    continue;
                };
                let mut property = property.clone();
                property["name"] = Value::from(renamed.clone());
                if let Some(used) = text_at(&property, "enum").map(str::to_owned) {
                    let named = match enums.get(&used) {
                        Some(named) => named.clone(),
                        None => {
                            let named = self.take_enum(&used, present, &mut out.enums);
                            enums.insert(used, named.clone());
                            named
                        }
                    };
                    property["enum"] = Value::from(named);
                }
                properties.push(property);
            }
            next["properties"] = Value::from(properties);
            for key in ["primaryKey", "uniqueKey"] {
                if let Some(fields) = entity.get(key) {
                    match renamed(fields, columns) {
                        Some(fields) => next[key] = fields,
                        None => {
                            next.as_object_mut().expect("an entity").remove(key);
                        }
                    }
                }
            }
            if let Some(indexes) = next.get_mut("indexes").and_then(Value::as_array_mut) {
                indexes.retain_mut(|index| match renamed(&index["fields"], columns) {
                    Some(fields) => {
                        index["fields"] = fields;
                        true
                    }
                    None => false,
                });
            }
            if let Some(relations) = next.get_mut("relations").and_then(Value::as_array_mut) {
                let before = relations.len();
                relations.retain_mut(|relation| {
                    let Some((entity, theirs)) = relation["entity"].as_str().and_then(|e| taken.get(e)) else {
                        return false;
                    };
                    let (Some(from), Some(to)) =
                        (renamed(&relation["from"], columns), renamed(&relation["to"], theirs))
                    else {
                        return false;
                    };
                    relation["from"] = from;
                    relation["to"] = to;
                    relation["entity"] = Value::from(entity.clone());
                    true
                });
                out.dropped += before - relations.len();
            }
            for key in ["indexes", "relations"] {
                if next.get(key).and_then(Value::as_array).is_some_and(Vec::is_empty) {
                    next.as_object_mut().expect("an entity").remove(key);
                }
            }
            out.names.insert(name_of(entity).to_owned(), name.clone());
            out.entities.push(next);
            out.mapped.push(self.map_entity(entity, name, columns));
        }
        Ok(out)
    }

    /// The row of an entity in the mapping: its table, and what is written of each column (its name, when it is not the
    /// one of the property)
    fn map_entity(&self, entity: &Value, name: &str, taken: &BTreeMap<String, String>) -> Value {
        let (table, columns) = self.names_of(entity);
        let rows = self.mapped(name_of(entity)).map_or(&[][..], |r| list(r, "/properties"));
        let properties: Vec<Value> = list(entity, "/properties")
            .iter()
            .filter_map(|p| {
                let renamed = taken.get(name_of(p))?;
                let mut row = rows
                    .iter()
                    .find(|r| name_of(r) == name_of(p))
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                row["name"] = Value::from(renamed.clone());
                let column = &columns[name_of(p)];
                if column == renamed {
                    row.as_object_mut().expect("a row").remove("mapping");
                } else {
                    row["mapping"] = Value::from(column.clone());
                }
                (row.as_object().is_some_and(|r| r.len() > 1)).then_some(row)
            })
            .collect();
        let mut out = json!({ "name": name, "mapping": table });
        // the routes of an API, or the tools of an MCP server
        for calls in ["http", "mcp"] {
            let Some(said) = self.mapped(name_of(entity)).and_then(|m| m.get(calls)) else {
                continue;
            };
            // what it says of its properties, by their names now; one that is not taken is not sent
            let mut said = said.clone();
            for key in ["filters", "params"] {
                if let Some(all) = said.get(key).and_then(Value::as_array) {
                    let all: Vec<Value> = all.iter().filter_map(|p| renamed(p, taken)).collect();
                    if all.is_empty() {
                        said.as_object_mut().expect("an object").remove(key);
                    } else {
                        said[key] = Value::from(all);
                    }
                }
            }
            if said.as_object().is_some_and(|s| !s.is_empty()) {
                out[calls] = said;
            }
        }
        if !properties.is_empty() {
            out["properties"] = Value::from(properties);
        }
        out
    }

    /// An enum used: the one of the schema when it is the same, else added (with another name if it has one that differs)
    fn take_enum(&self, name: &str, present: &[Value], added: &mut Vec<Value>) -> String {
        let Some(found) = list(&self.schema, "/domain/enums").iter().find(|e| name_of(e) == name) else {
            return name.to_owned();
        };
        // compared as λORM reads them: the text of the schema leaves out what is empty
        let read = |e: &Value| serde_json::from_value::<lambdaorm_base::Enum>(e.clone()).ok();
        if present.iter().any(|e| name_of(e) == name && read(e) == read(found)) {
            return name.to_owned();
        }
        let names: BTreeSet<String> = present
            .iter()
            .chain(added.iter())
            .map(|e| name_of(e).to_owned())
            .collect();
        let free = free_name(name, &names);
        let mut found = found.clone();
        found["name"] = Value::from(free.clone());
        added.push(found);
        free
    }
}

impl AdminService {
    /// The known schemas, by category, name and version. They are public: any credential of the administration sees them
    pub fn known_schemas(&self) -> Value {
        json!({ "schemas": KnownSchemas::new().list_schemas(&KnownSchemaFilter::default()) })
    }

    /// One of them: its dialects, with the entities of each one and, of a public source, its `connection`; `mock`, when it
    /// has sample data
    pub async fn known_schema(&self, name: &str, version: Option<&str>) -> GatewayResult<Value> {
        let (known, schema) = read_known(name, version).await?;
        let entities = list(&schema, "/domain/entities").len();
        let dialects: Vec<Value> = dialects(&schema)
            .iter()
            .map(|(_, dialect, _)| {
                let mut out = json!({ "dialect": dialect, "entities": entities });
                if let Some(connection) = public_connection(&schema, dialect) {
                    out["connection"] = connection.clone();
                }
                out
            })
            .collect();
        let mut out = serde_json::to_value(&known).map_err(|e| GatewayError::internal(e.to_string()))?;
        out["dialects"] = Value::from(dialects);
        if has_mock(&known) {
            out["mock"] = json!({ "entities": entities });
        }
        Ok(out)
    }

    /// Makes the SQLite with the sample data of a known schema (`{ known: { name, version? } }`) in the data/ of the
    /// workspace, for the source the wizard writes: `{ connection, created }`. One that is there stays as it is
    pub async fn known_mock(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.write", path)?;
        let workspace = self.schema(path)?.workspace.clone();
        let known = &body["known"];
        let name = text_at(known, "name").ok_or_else(|| validation("known is { name, version }"))?;
        let mock = read_mock(name, text_at(known, "version")).await?;
        let file = mock_file(&workspace, mock.known());
        let connection = json!({ "file": file.to_string_lossy() });
        if file.exists() {
            return Ok(json!({ "connection": connection, "created": false }));
        }
        let failed =
            |e: &dyn std::fmt::Display| GatewayError::internal(format!("the sample data could not be written: {e}"));
        let folder = file.parent().unwrap_or(&workspace);
        std::fs::create_dir_all(folder).map_err(|e| failed(&e))?;
        // whole or not at all: another one may ask for it meanwhile
        let making = folder.join(format!(".{}.tmp", uuid::Uuid::new_v4().simple()));
        Box::pin(mock.write(&making)).await.map_err(|e| failed(&e))?;
        if let Err(e) = std::fs::rename(&making, &file) {
            let _ = std::fs::remove_file(&making);
            return Err(failed(&e));
        }
        super::tracing_info(&format!(
            "admin: \"{}\" made the sample data of {} {} for /{path}",
            principal.name,
            mock.known().name,
            mock.known().version
        ));
        Ok(json!({ "connection": connection, "created": true }))
    }

    /// What the wizard shows to choose of a known schema (the answer of `wizard_structure`)
    pub(super) async fn known_structure(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        // the entities of a product are public, but the wizard is of who changes the sources
        self.wizard_target(principal, body, "infrastructure.write")?;
        let source = KnownSource::of(&body["known"]).await?;
        Ok(json!({
            "source": source.known.name, "dialect": source.dialect, "mapping": source.known.name, "stage": source.stage,
            "readAt": crate::application::schemas::now_iso(), "entities": source.tables()
        }))
    }
}

/// A query with its entities by the names they have now (`names`, by the ones of the known schema). `Err`: the entity it
/// uses that is not chosen, though the schema may have another one called the same. Only the names of entities: not a
/// member (`p.Users`), a key (`Users:`) nor a text.
fn with_entities(query: &str, all: &BTreeSet<String>, names: &BTreeMap<String, String>) -> Result<String, String> {
    let mut out = String::with_capacity(query.len());
    let mut rest = query;
    let mut before = ' ';
    while let Some(c) = rest.chars().next() {
        let size = if c.is_alphanumeric() || c == '_' {
            rest.find(|c: char| !(c.is_alphanumeric() || c == '_'))
                .unwrap_or(rest.len())
        } else if "\"'`".contains(c) {
            // a text, to its closing quote (one after \ is part of it)
            let mut escaped = false;
            let end = rest.char_indices().skip(1).find(|(_, x)| {
                let closes = *x == c && !escaped;
                escaped = *x == '\\' && !escaped;
                closes
            });
            end.map_or(rest.len(), |(i, x)| i + x.len_utf8())
        } else {
            c.len_utf8()
        };
        let (token, after) = rest.split_at(size);
        if before != '.' && all.contains(token) && !after.trim_start().starts_with(':') {
            out.push_str(names.get(token).ok_or_else(|| token.to_owned())?);
        } else {
            out.push_str(token);
        }
        if !c.is_whitespace() {
            before = token.chars().last().unwrap_or(c);
        }
        rest = after;
    }
    Ok(out)
}

/// The full name of a query, as it is called: what its signature says before its parameters
fn called(element: &Value) -> &str {
    let signature = text_at(element, "signature").unwrap_or(name_of(element));
    signature.split('(').next().unwrap_or(signature).trim()
}

/// Each query of a project (in its folders too) with `ok`, and why not in `error`
fn mark(elements: &mut [Value], why: &impl Fn(&mut Value) -> Option<String>) {
    for element in elements {
        if let Some(content) = element.get_mut("content").and_then(Value::as_array_mut) {
            mark(content, why);
            continue;
        }
        let error = why(element);
        element["ok"] = Value::Bool(error.is_none());
        if let Some(error) = error {
            element["error"] = Value::from(error);
        }
    }
}

impl AdminService {
    /// The project of a known schema on the entities and properties chosen (the body of `wizard_preview`): every query is
    /// planned on the schema as it would be, on the stage and the dialect of the source. One whose plan can't be made (an
    /// entity, a property or a relation it uses is not chosen, or has another name) is not `ok`, with why. Nothing is
    /// written, and no database is read.
    pub async fn known_project(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        let preview = self.wizard_preview(principal, body).await?;
        let source = KnownSource::of(body.get("known").unwrap_or(&Value::Null)).await?;
        let mut schema = Self::parsed(preview["text"].as_str().unwrap_or_default())?;
        let present = names(list(&schema, "/application/projects"));
        // the projects are in files, and no connection is opened: a plan needs neither
        if let Some(schema) = schema.as_object_mut() {
            schema.remove("application");
        }
        if let Some(sources) = schema
            .pointer_mut("/infrastructure/sources")
            .and_then(Value::as_array_mut)
        {
            for source in sources {
                source["connection"] = json!({ "host": "127.0.0.1" });
            }
        }
        // what the schema names already can't be named again
        let taken: BTreeSet<String> = match body.get("schema").and_then(Value::as_str) {
            Some(path) => self
                .schema(&super::workspaces::normalize_path(path))?
                .orm()
                .map(|orm| {
                    app_queries(&orm.state().schema)
                        .into_iter()
                        .map(|q| q.full_name)
                        .collect()
                })
                .unwrap_or_default(),
            None => BTreeSet::new(),
        };
        let prefix = entity_prefix(body)?;
        let mut taken_names = source.take(&Selection::of(body)?, &[])?.names;
        for name in taken_names.values_mut() {
            name.insert_str(0, &prefix);
        }
        let stage = preview["stage"].as_str().unwrap_or_default().to_owned();
        tokio::task::spawn_blocking(move || {
            let project = list(&source.schema, "/application/projects")
                .first()
                .cloned()
                .unwrap_or_default();
            let mut content = list(&project, "/content").to_vec();
            let schema = schema_of(&schema).map_err(|e| validation(format!("the schema can't be read: {e}")))?;
            let mut orm = Orm::new();
            orm.init_schema(schema)?;
            let options = QueryOptions::stage(stage.as_str());
            let known = names(list(&source.schema, "/domain/entities"));
            mark(&mut content, &|query| {
                if taken.contains(called(query)) {
                    return Some(format!("the schema has {} already", called(query)));
                }
                let body = match with_entities(text_at(query, "body").unwrap_or_default(), &known, &taken_names) {
                    Ok(body) => body,
                    Err(entity) => return Some(format!("the entity {entity} is not chosen")),
                };
                query["body"] = Value::from(body.clone());
                orm.plan(&body, &options).err().map(|e| e.to_string())
            });
            // the name of a project is an identifier
            let name: String = match name_of(&project) {
                "" => source.known.name.as_str(),
                name => name,
            }
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
            .collect();
            let mut out = json!({ "name": free_name(&name, &present), "content": content });
            if let Some(description) = text_at(&project, "description") {
                out["description"] = Value::from(description);
            }
            Ok(out)
        })
        .await
        .map_err(|e| GatewayError::internal(format!("the project could not be planned: {e}")))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn selection(body: &Value) -> Selection {
        Selection::of(body).unwrap()
    }

    #[test]
    fn queries_follow_the_names_of_their_entities() {
        let all = BTreeSet::from(["Users".to_owned(), "Realms".to_owned()]);
        let names = BTreeMap::from([("Users".to_owned(), "KcUsers".to_owned())]);
        let query =
            r#"Users.filter(p => p.name == "Users \"Realms\"" && p.Realms.id > 1).map(p => { Realms: p.Users })"#;
        assert_eq!(with_entities(query, &all, &names).unwrap(), format!("Kc{query}"));
        assert_eq!(
            with_entities("Realms.map(p => p.id)", &all, &names),
            Err("Realms".to_owned())
        );
        assert_eq!(
            with_entities("UsersOld.filter(p => p.é == 'ñ')", &all, &names).unwrap(),
            "UsersOld.filter(p => p.é == 'ñ')"
        );
    }

    #[test]
    fn a_public_source_says_its_connection() {
        let schema = json!({ "infrastructure": { "sources": [
            { "name": "rfam", "dialect": "MySQL", "connection": { "host": "db.example.org", "user": "reader" } },
            { "name": "own", "dialect": "PostgreSQL", "connection": "${CNX_OWN}" },
            { "name": "part", "dialect": "Http", "connection": { "url": "https://x", "headers": { "key": "${KEY}" } } }
        ] } });
        assert_eq!(public_connection(&schema, "MySQL").unwrap()["host"], "db.example.org");
        assert_eq!(public_connection(&schema, "PostgreSQL"), None);
        assert_eq!(public_connection(&schema, "Http"), None);
        assert_eq!(public_connection(&schema, "Oracle"), None);
    }

    #[tokio::test]
    async fn the_tools_of_an_mcp_server_go_with_its_entities() {
        let source = KnownSource::of(&json!({ "name": "gitea_mcp" })).await.unwrap();
        let tables: Vec<Value> = source.tables().iter().map(|t| t["mapping"].clone()).collect();
        let taken = source.take(&selection(&json!({ "entities": tables })), &[]).unwrap();
        for entity in list(&source.mapping, "/entities") {
            let mapped = taken.mapped.iter().find(|m| name_of(m) == name_of(entity)).unwrap();
            assert_eq!(mapped.get("mcp"), entity.get("mcp"), "{}", name_of(entity));
        }
        assert!(taken.mapped.iter().any(|m| m.get("mcp").is_some()));
    }

    #[tokio::test]
    async fn every_known_schema_can_be_taken_whole() {
        // one by category is enough: each is read, taken and read again as λORM does
        let mut seen = BTreeSet::new();
        for known in KnownSchemas::new().list_schemas(&KnownSchemaFilter::default()) {
            if !seen.insert(known.category.clone()) {
                continue;
            }
            let (_, schema) = read_known(&known.name, Some(&known.version)).await.unwrap();
            let mut wanted: Vec<String> = dialects(&schema).into_iter().map(|(_, dialect, _)| dialect).collect();
            if has_mock(&known) {
                wanted.push(MOCK_DIALECT.to_owned());
            }
            for dialect in wanted {
                let asked = json!({ "name": known.name, "version": known.version, "dialect": dialect });
                let source = KnownSource::of(&asked).await.unwrap();
                let tables: Vec<Value> = source.tables().iter().map(|t| t["mapping"].clone()).collect();
                let taken = source.take(&selection(&json!({ "entities": tables })), &[]).unwrap();
                assert_eq!(taken.entities.len(), tables.len(), "{asked}");
                assert_eq!(taken.dropped, 0, "{asked}");
                assert_eq!(taken.enums.len(), {
                    let used: BTreeSet<&str> = taken
                        .entities
                        .iter()
                        .flat_map(|e| list(e, "/properties"))
                        .filter_map(|p| text_at(p, "enum"))
                        .collect();
                    used.len()
                });
            }
        }
        assert!(seen.len() > 60, "{}", seen.len());
    }

    #[tokio::test]
    async fn some_tables_and_columns_by_other_names() {
        let source = KnownSource::of(&json!({ "name": "keycloak", "dialect": "MySQL" }))
            .await
            .unwrap();
        assert_eq!(source.dialect, "MySQL");
        let tables = source.tables();
        let table = |name: &str| tables.iter().find(|t| t["name"] == name).unwrap();
        let users = table("Users")["mapping"].as_str().unwrap();
        let attributes = table("UserAttributes")["mapping"].as_str().unwrap();
        let taken = source
            .take(
                &selection(&json!({
                    "entities": [users, attributes],
                    "columns": { users: ["USERNAME", "EMAIL"] },
                    "names": { users: "People", format!("{users}.EMAIL"): "mail" }
                })),
                &[],
            )
            .unwrap();
        let entity = taken.entities.iter().find(|e| e["name"] == "People").unwrap();
        let mut names: Vec<&str> = list(entity, "/properties").iter().map(name_of).collect();
        names.sort_unstable();
        // the primary key goes though it was not chosen
        assert_eq!(names, ["id", "mail", "username"]);
        let mapped = taken.mapped.iter().find(|e| e["name"] == "People").unwrap();
        assert_eq!(mapped["mapping"], users);
        let mail = list(mapped, "/properties")
            .iter()
            .find(|p| p["name"] == "mail")
            .unwrap();
        assert_eq!(mail["mapping"], "EMAIL");
        // the relation of its attributes follows its name; the ones to what is not chosen are out
        let other = taken.entities.iter().find(|e| e["name"] == "UserAttributes").unwrap();
        assert!(
            list(other, "/relations").iter().all(|r| r["entity"] == "People"),
            "{other}"
        );
        assert!(!list(other, "/relations").is_empty(), "{other}");
        let missing = source.take(&selection(&json!({ "entities": ["nothing"] })), &[]);
        assert_eq!(missing.err().unwrap().status, 400);
        // what isn't known is said
        assert_eq!(
            KnownSource::of(&json!({ "name": "nothing" }))
                .await
                .err()
                .unwrap()
                .status,
            404
        );
        let wrong = json!({ "name": "keycloak", "dialect": "Oracle" });
        assert_eq!(KnownSource::of(&wrong).await.err().unwrap().status, 400);
    }
}
