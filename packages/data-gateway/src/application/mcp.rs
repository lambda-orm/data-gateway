//! The MCP server of one schema (orig: `application/mcp/dataGatewayMcpServer.ts`, `gatewayTools.ts`,
//! `namedQueryTools.ts`, `resultSerializer.ts`): its tools run the operations of the schema with the same rules as REST.
//! JSON-RPC 2.0 messages in, answers out; the transport (Streamable HTTP) only carries them.

use serde_json::{Map, Value, json};

use super::admin::AdminService;
use super::commands::CommandService;
use super::domain_text;
use super::operations::Ctx;
use super::schemas::ServedSchema;
use super::tool_examples::{DomainHint, attach, query_examples, schema_examples};
use super::tool_outputs::{Wrap, named_query, schema_tool, structured, work_tool};
use super::work_tools::{Work, is_work_tool, tools as work_tools};
use crate::domain::config::McpConfig;
use crate::domain::error::GatewayError;

pub(crate) const PROTOCOL_VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/// structuredContent duplicates the payload: only for small results, of a tool without an output schema (one with it
/// always has structuredContent, as MCP asks)
const STRUCTURED_CONTENT_MAX_BYTES: usize = 1024 * 1024;
/// Size of the description of the domain inside a tool description
const DOMAIN_DESCRIPTION_MAX_LENGTH: usize = 12_000;

const QUERY_LANGUAGE_SUMMARY: &str = "Queries are lambda expressions over the entities of the domain (not SQL):
- Entity.filter(p => <condition>).map(p => ({ alias: p.field, other: p.relation.field })).sort(p => desc(p.field)).page(1, 20)
- Conditions: == != > >= < <= && || !, between(p.price, 1, 9), in(p.id, [1, 2]), startsWith(p.name, 'A'), p.name.includes('text') (contains), like(p.name, 'A%'); variables (minPrice) come from \"data\".
- Relations are navigated with dots in filter/map: Products.filter(p => p.category.name == 'Beverages').
- Aggregates in map group by the other fields: Products.map(p => ({ category: p.category.name, total: count(1), top: max(p.price) })); having(p => ...) filters groups.
- first(p => ...) / last(p => ...) return one row; distinct(p => ...) removes duplicates; page(page, size) paginates (page from 1).
- include(p => p.relation) / include(p => [p.a, p.b.filter(q => ...).map(q => ...)]) adds related rows as nested arrays/objects.
- Functions: year(), month(), day(), today(), now(), addDay(), dayDiff(), upper(), lower(), concat(), substr(), round(), nvl(), isNull().
- Strings use quotes: p.country == 'France'; dates as 'YYYY-MM-DD' strings compared with p.orderDate >= '1997-01-01'.";

const WRITE_SUMMARY: &str = "- Writes (need the write permission): Entity.insert() with the entity in \"data\"; Orders.insert().include(p => p.details);
  Entity.update(p => ({ field: value })).filter(p => p.id == id); Entity.delete().filter(p => p.id == id); Entity.upsert().
  Writes answer the inserted id / affected rows.";

pub(crate) fn read_only() -> Value {
    json!({ "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false })
}

pub(crate) fn destructive() -> Value {
    json!({ "readOnlyHint": false, "destructiveHint": true, "idempotentHint": false, "openWorldHint": false })
}

fn query_schema() -> Value {
    json!({ "type": "string", "minLength": 1, "description": "λORM query (lambda expression), for example Products.filter(p => p.price > minPrice).sort(p => desc(p.price))" })
}

fn data_schema() -> Value {
    json!({ "type": "object", "description": "Values of the variables of the query (e.g. { \"minPrice\": 10 }); for insert / update / delete, the entity (and its includes)" })
}

fn options_schema() -> Value {
    json!({ "type": "object", "description": "Query options, e.g. { \"stage\": \"default\" }; a read leaves out the properties that are null, \"\" or [] unless { \"includeNull\": true } / { \"includeEmpty\": true }" })
}

fn name_schema(what: &str, required: bool) -> Value {
    let rest = if required { "" } else { "; without it, all of them" };
    json!({ "type": "string", "description": format!("Name of the {what}{rest}") })
}

/// One tool: its definition and who sees it
struct ToolSpec {
    name: &'static str,
    title: &'static str,
    description: String,
    properties: Value,
    required: &'static [&'static str],
    /// any of them makes the tool visible
    permissions: &'static [&'static str],
    annotations: Value,
}

/// The tools of the MCP of a schema, for the catalog of tools (tool_catalog.rs): name, title, the permissions that show
/// it (any of them) and whether it changes something
pub(crate) fn schema_tools() -> Vec<(&'static str, &'static str, &'static [&'static str], bool)> {
    specs(true, "")
        .into_iter()
        .map(|s| {
            let writes = s.annotations["readOnlyHint"] != true;
            (s.name, s.title, s.permissions, writes)
        })
        .collect()
}

/// The conditions of the configuration a tool of a schema also needs
pub(crate) fn schema_tool_requires(name: &str) -> Vec<&'static str> {
    let mut out = Vec::new();
    if FREE_QUERY_TOOLS.contains(&name) {
        out.push("freeQueries");
    }
    match name {
        "orm_execute_script" => out.push("scripts.enabled"),
        "orm_execute_queued" => out.push("a queue in the schema"),
        n if n.starts_with("transaction_") => out.push("transactions.enabled"),
        _ => {}
    }
    out
}

/// The domain of who calls as text for a model, cut at a length with a pointer to the schema tools
fn describe_domain(domain: &Value) -> String {
    let entities: Vec<&Value> = domain
        .get("entities")
        .and_then(Value::as_array)
        .map(|all| {
            all.iter()
                .filter(|e| e.get("abstract") != Some(&Value::Bool(true)))
                .collect()
        })
        .unwrap_or_default();
    let names: Vec<String> = entities
        .iter()
        .filter_map(|e| e.get("name").and_then(Value::as_str).map(str::to_owned))
        .collect();
    let described = domain_text::describe(domain, &names);
    let lines: Vec<&str> = described["entities"]
        .as_array()
        .map(|l| l.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let mut parts = vec![format!(
        "Domain (entities, properties: type, relations):\n{}",
        lines.join("\n")
    )];
    if let Some(enums) = domain.get("enums").and_then(Value::as_array).filter(|e| !e.is_empty()) {
        let text: Vec<String> = enums
            .iter()
            .map(|e| {
                let values: Vec<String> = e
                    .get("values")
                    .and_then(Value::as_array)
                    .map(|vs| {
                        vs.iter()
                            .map(|v| format!("{}={}", v["name"].as_str().unwrap_or_default(), v["value"]))
                            .collect()
                    })
                    .unwrap_or_default();
                format!("- {}: {}", e["name"].as_str().unwrap_or_default(), values.join(", "))
            })
            .collect();
        parts.push(format!("Enums:\n{}", text.join("\n")));
    }
    let text = parts.join("\n\n");
    if text.len() <= DOMAIN_DESCRIPTION_MAX_LENGTH {
        return text;
    }
    let preamble = format!(
        "Domain: {} entities, too many to describe here. Find what a question needs with schema_search {{ text }} (entities, properties and relations by name) and read them with schema_describe {{ entities: [...] }} (properties and relations, compact) before writing the query.\nEntities: ",
        entities.len()
    );
    let all = names.join(", ");
    if preamble.len() + all.len() <= DOMAIN_DESCRIPTION_MAX_LENGTH {
        return preamble + &all;
    }
    let room = DOMAIN_DESCRIPTION_MAX_LENGTH.saturating_sub(preamble.len());
    let cut = all[..room.min(all.len())].rfind(", ").unwrap_or(0);
    format!(
        "{preamble}{}… (schema_search finds the rest)",
        if cut > 0 {
            format!("{}, ", &all[..cut])
        } else {
            String::new()
        }
    )
}

fn transaction_schema() -> Value {
    json!({ "type": "string", "description": "The id of an interactive transaction (transaction_begin): the query sees what it wrote, and is undone with it" })
}

fn specs(can_write: bool, domain: &str) -> Vec<ToolSpec> {
    let execute_description = [
        if can_write {
            "Runs a λORM query and returns its rows (select) or the affected rows / ids (insert, update, delete, upsert)."
        } else {
            "Runs a λORM read query (select) and returns its rows. This credential can only read: writes are refused."
        },
        "Read lambdaorm://guide/expressions for the full language; use orm_plan to check a query without running it.",
        QUERY_LANGUAGE_SUMMARY,
        if can_write { WRITE_SUMMARY } else { "" },
        domain,
    ]
    .iter()
    .filter(|s| !s.is_empty())
    .copied()
    .collect::<Vec<_>>()
    .join("\n\n");
    let describe = |name: &'static str, title: &'static str, description: &str| ToolSpec {
        name,
        title,
        description: description.to_owned(),
        properties: json!({ "query": query_schema(), "options": options_schema() }),
        required: &["query"],
        permissions: &["read"],
        annotations: read_only(),
    };
    let plain = |name: &'static str, title: &'static str, description: &str, properties: Value| ToolSpec {
        name,
        title,
        description: description.to_owned(),
        properties,
        required: &[],
        permissions: &["read"],
        annotations: read_only(),
    };
    vec![
        ToolSpec {
            name: "orm_execute",
            title: "Execute query",
            description: execute_description,
            properties: json!({ "query": query_schema(), "data": data_schema(), "options": options_schema(), "transaction": transaction_schema() }),
            required: &["query"],
            permissions: &["read", "write"],
            annotations: if can_write { destructive() } else { read_only() },
        },
        ToolSpec {
            name: "orm_execute_script",
            title: "Execute script",
            description: "Runs a 3xpr script on the server with access to orm (e.g. several queries and logic between them). The last expression is the result. Disabled unless scripts.enabled; limited in length, time and iterations.".into(),
            properties: json!({ "script": { "type": "string", "minLength": 1, "description": "The script" }, "data": { "type": "object", "description": "Variables of the script" }, "options": options_schema(), "transaction": transaction_schema() }),
            required: &["script"],
            permissions: &["script"],
            annotations: destructive(),
        },
        ToolSpec {
            name: "orm_call",
            title: "Call a procedure",
            description: "Calls a procedure or a function of a database that the schema declares (its procedures), in the source of the stage: { out, outList, rows, value }.".into(),
            properties: json!({
                "name": { "type": "string", "minLength": 1, "description": "The name of the procedure in the schema" },
                "parameters": { "type": ["object", "array"], "description": "Its parameters: { name: value }, or a list in the order the schema declares them" },
                "options": options_schema()
            }),
            required: &["name"],
            permissions: &["call"],
            annotations: destructive(),
        },
        ToolSpec {
            name: "transaction_begin",
            title: "Begin a transaction",
            description: "Begins an interactive transaction: orm_execute and orm_execute_script with its id (transaction) see what it wrote, until transaction_commit or transaction_rollback. The gateway rolls it back when it is idle (expiresAt). Disabled unless transactions.enabled.".into(),
            properties: json!({ "stage": name_schema("stage", false), "view": name_schema("view", false) }),
            required: &[],
            permissions: &["transaction"],
            annotations: json!({ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }),
        },
        ToolSpec {
            name: "transaction_commit",
            title: "Commit a transaction",
            description: "Makes what an interactive transaction wrote durable, and ends it.".into(),
            properties: json!({ "id": transaction_schema() }),
            required: &["id"],
            permissions: &["transaction"],
            annotations: destructive(),
        },
        ToolSpec {
            name: "transaction_rollback",
            title: "Roll back a transaction",
            description: "Undoes what an interactive transaction wrote, and ends it.".into(),
            properties: json!({ "id": transaction_schema() }),
            required: &["id"],
            permissions: &["transaction"],
            annotations: json!({ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }),
        },
        describe("orm_plan", "Query plan", "Returns the sentences (SQL or the database equivalent) a query would run, without running it: use it to check a query."),
        ToolSpec {
            permissions: &["metadata.read"],
            ..describe(
                "orm_metadata",
                "Query metadata",
                "Returns the whole metadata of a query (needs metadata.read): for each sentence, its source, its mapping, the sentence it runs, its clauses as written and as resolved, the filters of the mapping and the view, and how each field is read and written (readExp, writeExp, the mask of the view); and its model, parameters and constraints.",
            )
        },
        describe("orm_model", "Query model", "Returns the fields (and their types) a query returns."),
        describe("orm_parameters", "Query parameters", "Returns the parameters (variables) a query needs, with their types."),
        describe("orm_constraints", "Query constraints", "Returns the constraints a write query checks."),
        plain("queries_list", "Named queries", "Returns the named queries of the projects this credential can run (each is also a tool query_<name>), with their parameters.", json!({})),
        plain("schema_typings", "Typings", "Returns the TypeScript declarations of the domain (its entities and enums): a compact model of the schema.", json!({})),
        plain("schema_get", "Schema", "Returns the schema: version and domain.", json!({})),
        plain("schema_version", "Schema version", "Returns the version of the schema.", json!({})),
        plain("schema_domain", "Domain", "Returns the domain as JSON: entities (properties, relations, keys, constraints) and enums. Large for a big schema: to write a query, schema_search and schema_describe give the part it needs.", json!({})),
        plain("schema_entities", "Entities", "Returns the entities as JSON (the same as REST /entities), or one entity with its properties and relations. All of them is large for a big schema: to write a query, schema_search and schema_describe are compact.", json!({ "entity": name_schema("entity", false) })),
        ToolSpec {
            required: &["text"],
            ..plain("schema_search", "Search the schema", "Finds entities, properties and relations whose name contains a text (case-insensitive), compact: `Entity.property: type (pk, required)`, `Entity.relation → Target[]`, or a whole entity when its name matches. `Areas.name` searches only in Areas. When nothing contains it, the closest names (didYouMean).", json!({ "text": { "type": "string", "minLength": 1, "description": "Part of a name: area, status, Devices.location" } }))
        },
        ToolSpec {
            required: &["entities"],
            ..plain("schema_describe", "Describe entities", "Describes some entities compactly, two lines each: properties (type, pk, required, enum) and relations (`relation → Target[]` when it is a list). What to read before writing a query over them.", json!({ "entities": { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": 30, "description": "Names of the entities" } }))
        },
        plain("schema_enums", "Enums", "Returns the enums, or one enum with its values.", json!({ "enum": name_schema("enum", false) })),
        plain("schema_sources", "Sources", "Returns the data sources (name, dialect and the mapping of their entities), or one of them.", json!({ "source": name_schema("source", false) })),
        plain("schema_mappings", "Mappings", "Returns the mappings (entity → table / collection), a mapping, or the mapping of one entity.", json!({ "mapping": name_schema("mapping", false), "entity": { "type": "string", "description": "Name of the entity (with mapping)" } })),
        plain("schema_views", "Views", "Returns the names of the views.", json!({})),
        plain("schema_stages", "Stages", "Returns the stages (which source serves each entity), or one stage.", json!({ "stage": name_schema("stage", false) })),
        ToolSpec {
            required: &["stage"],
            ..plain("stage_exists", "Stage exists", "Says whether the tables / collections of a stage exist in its sources.", json!({ "stage": name_schema("stage", true) }))
        },
        ToolSpec {
            required: &["stage"],
            // listed to whoever reads, as the Node gateway does: the call checks stage.export
            permissions: &["read"],
            ..plain("stage_export", "Stage export", "Exports all the data of a stage (every entity). Can be large.", json!({ "stage": name_schema("stage", true) }))
        },
        ToolSpec {
            name: "stage_import",
            title: "Stage import",
            description: "Imports data (as stage_export returns it) into a stage.".into(),
            properties: json!({ "stage": name_schema("stage", true), "data": { "type": "object", "description": "The data, as stage_export returns it: { \"entities\": [{ \"entity\": \"Countries\", \"rows\": [...] }] }, each row with its composite children" } }),
            required: &["stage", "data"],
            permissions: &["stage.import"],
            annotations: destructive(),
        },
        plain("gateway_whoami", "Who am I", "Returns who this credential is in the schema: its name, permissions, roles, view and stage.", json!({})),
        plain("gateway_ping", "Ping", "Answers pong: the gateway and the schema are up.", json!({})),
        plain("gateway_version", "Gateway version", "Returns the version of the data-gateway.", json!({})),
        plain("gateway_health", "Gateway health", "Returns the health of the data-gateway (uptime).", json!({})),
    ]
}

/// The tools without free queries: an agent has only the named queries and the tools of the schema
const FREE_QUERY_TOOLS: &[&str] = &[
    "orm_execute",
    "orm_execute_script",
    "orm_execute_queued",
    "orm_plan",
    "transaction_begin",
    "transaction_commit",
    "transaction_rollback",
];

fn allowed(config: &McpConfig, free_queries: bool, name: &str) -> bool {
    let matches = |pattern: &String| match pattern.strip_suffix('*') {
        Some(prefix) => name.starts_with(prefix),
        None => pattern == name,
    };
    if !free_queries && FREE_QUERY_TOOLS.contains(&name) {
        return false;
    }
    if !config.tools.include.is_empty() && !config.tools.include.iter().any(matches) {
        return false;
    }
    !config.tools.exclude.iter().any(matches)
}

/// `query_[<namespace>__]<query>` of a query of the projects
fn tool_of_query(name: &str) -> String {
    format!("query_{}", name.replace('.', "__"))
}

fn json_type(kind: &str) -> &'static str {
    match kind {
        "integer" => "integer",
        "decimal" | "number" => "number",
        "boolean" => "boolean",
        "object" => "object",
        k if k.ends_with("[]") => "array",
        _ => "string",
    }
}

/// What a tool answers: the value as JSON in a text (as REST gives it: the clients read it) and, for a tool with an output
/// schema (wrap), always its structuredContent in that shape; for one without, the value itself when it is a small object
pub(crate) fn success(result: Value, wrap: Option<Wrap>) -> Value {
    let text = result.to_string();
    let small = text.len() < STRUCTURED_CONTENT_MAX_BYTES;
    let mut out = json!({ "content": [{ "type": "text", "text": text }], "isError": false });
    match wrap {
        Some(wrap) => out["structuredContent"] = structured(wrap, result),
        None if result.is_object() && small => out["structuredContent"] = result,
        None => {}
    }
    out
}

/// How the value of a tool of a schema becomes its structuredContent: a named query (query_…) as the rows of a query
fn wrap_of(name: &str) -> Option<Wrap> {
    schema_tool(name)
        .or_else(|| work_tool(name))
        .map(|o| o.wrap)
        .or_else(|| name.starts_with("query_").then_some(Wrap::Rows("row")))
}

pub(crate) fn failure(error: &GatewayError) -> Value {
    let mut structured = Map::new();
    structured.insert("error".into(), Value::from(error.name.as_str()));
    structured.insert("status".into(), Value::from(error.status));
    if let Some(code) = &error.code {
        structured.insert("code".into(), Value::from(code.as_str()));
    }
    error.classification(&mut structured);
    structured.insert("message".into(), Value::from(error.message.as_str()));
    if let Some(details) = &error.details {
        structured.insert("details".into(), details.clone());
    }
    let hint = if error.name == "TooManyRowsError" {
        let max = error
            .details
            .as_ref()
            .and_then(|d| d.get("maxRows"))
            .map_or("n".to_owned(), Value::to_string);
        format!(" Use .page(1, {max}) (or a smaller page), aggregate with map/count, or filter the query more.")
    } else {
        String::new()
    };
    json!({ "content": [{ "type": "text", "text": format!("{}: {}{hint}", error.name, error.message) }], "structuredContent": Value::Object(structured), "isError": true })
}

/// Cuts an array result longer than max_rows and tells the model how to ask for less
fn limit_rows(result: Value, max_rows: u64) -> Value {
    match result {
        Value::Array(mut rows) if max_rows > 0 && rows.len() as u64 > max_rows => {
            let total = rows.len();
            rows.truncate(max_rows as usize);
            json!({ "rows": rows, "truncated": true, "returned": max_rows, "total": total,
                "hint": format!("The result was cut to {max_rows} rows. Use .page(1, {max_rows}) (or a smaller page), aggregate with map/count, or filter the query more.") })
        }
        other => other,
    }
}

/// The prompts of the MCP of a schema: start, the way in for an agent that knows nothing of λORM
fn prompts() -> Value {
    json!([{
        "name": "start",
        "title": "Start working on this schema",
        "description": "What λORM and the gateway are, the first calls, the query language and where the rest is (lambdaorm://guide/start), with the entities of this schema and, if given, the task",
        "arguments": [{ "name": "task", "description": "What the agent has to do (optional)", "required": false }]
    }])
}

/// The prompt start: the guide to begin, the names of the entities of the schema (so none is guessed) and the task
pub(crate) fn start_prompt(domain: &Value, task: &str) -> Value {
    let guide = super::docs::page("guide/start").map(|p| p.text).unwrap_or_default();
    let mut names: Vec<&str> = domain
        .get("entities")
        .and_then(Value::as_array)
        .map(|all| {
            all.iter()
                .filter(|e| e.get("abstract") != Some(&Value::Bool(true)))
                .filter_map(|e| e.get("name").and_then(Value::as_str))
                .collect()
        })
        .unwrap_or_default();
    names.sort_unstable();
    let total = names.len();
    let shown = names.iter().take(400).copied().collect::<Vec<_>>().join(", ");
    let entities = match total {
        0 => "This schema has no entities your view can read yet.".to_owned(),
        n if n > 400 => {
            format!("The entities of this schema ({n}; the first 400, search the rest with schema_search): {shown}.")
        }
        n => format!("The entities of this schema ({n}): {shown}."),
    };
    let task = task.trim();
    let ask = if task.is_empty() {
        "Read the guide above, call gateway_whoami, and say in a few lines what you can do here and what you need to know to start.".to_owned()
    } else {
        format!(
            "Your task: {task}\n\nFollow the guide above: find the names with schema_search / schema_describe, check queries with orm_plan, and say what you ran and changed."
        )
    };
    json!({
        "description": "Start working on this schema",
        "messages": [{
            "role": "user",
            "content": { "type": "text", "text": format!("{guide}\n\n---\n\n{entities}\n\n{ask}") }
        }]
    })
}

pub(crate) fn rpc_result(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

pub fn rpc_failure(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// The MCP server of a schema for one caller
pub struct McpServer<'a> {
    pub schema: &'a ServedSchema,
    pub config: &'a McpConfig,
    pub uptime: f64,
    /// the code of management, for the tools of work (docs/AI_MCP_TOOL_WORK.md); none: they aren't offered
    pub admin: Option<&'a AdminService>,
    pub commands: Option<&'a std::sync::Arc<CommandService>>,
}

impl McpServer<'_> {
    /// The tools of work this caller sees: by its permissions in the schema (the ones management checks), the filter
    /// of tools, and the ones that write only with mcp.workWrites
    fn work(&self, ctx: &Ctx) -> Option<(Work<'_>, Vec<&'static str>)> {
        let (admin, commands) = (self.admin?, self.commands?);
        let has = admin.permissions_in(&ctx.principal, Some(&self.schema.path));
        let visible = work_tools()
            .into_iter()
            .filter(|t| !t.writes || self.config.work_writes)
            .filter(|t| t.permissions.is_empty() || t.permissions.iter().any(|p| has.contains(*p)))
            .filter(|t| allowed(self.config, true, t.name))
            .map(|t| t.name)
            .collect();
        Some((
            Work {
                admin,
                commands,
                schema: self.schema,
            },
            visible,
        ))
    }

    fn instructions() -> &'static str {
        "λORM data gateway of one schema. Before anything else read lambdaorm://guide/start (docs_read, or resources/read; or the prompt start): what this is, the first calls, the query language (lambda expressions over the entities of the domain, not SQL) and where the rest of the documentation is. Never guess names: find entities with schema_search and read them with schema_describe."
    }

    fn tools(&self, ctx: &Ctx) -> Result<Vec<Value>, GatewayError> {
        let scope = self.schema.scope(ctx)?;
        let has = |p: &str| scope.permissions.iter().any(|q| q == p);
        let model = self.schema.domain(ctx).unwrap_or_default();
        let hint = DomainHint::of(&model);
        let domain = describe_domain(&model);
        let free = self.schema.settings.free_queries;
        let mut tools: Vec<Value> = specs(has("write"), &domain)
            .into_iter()
            .filter(|s| s.permissions.iter().any(|p| has(p)) && allowed(self.config, free, s.name))
            .filter(|s| !s.name.starts_with("transaction_") || self.schema.settings.transactions.enabled)
            .map(|s| {
                let mut annotations = s.annotations;
                annotations["title"] = Value::from(s.title);
                let mut input = json!({ "type": "object", "properties": s.properties, "required": s.required, "additionalProperties": false });
                attach(&mut input, schema_examples(s.name, hint.as_ref(), has("write")));
                let mut tool = json!({ "name": s.name, "title": s.title, "description": s.description, "inputSchema": input, "annotations": annotations });
                if let Some(output) = schema_tool(s.name) {
                    tool["outputSchema"] = output.schema;
                }
                tool
            })
            .collect();
        if let Some((_, visible)) = self.work(ctx) {
            for t in work_tools().into_iter().filter(|t| visible.contains(&t.name)) {
                let mut annotations = t.annotations;
                annotations["title"] = Value::from(t.title);
                let mut input = json!({ "type": "object", "properties": t.properties, "required": t.required, "additionalProperties": false });
                attach(&mut input, t.examples);
                let mut tool = json!({ "name": t.name, "title": t.title, "description": t.description, "inputSchema": input, "annotations": annotations });
                if let Some(output) = work_tool(t.name) {
                    tool["outputSchema"] = output.schema;
                }
                tools.push(tool);
            }
        }
        if let Ok(Value::Array(queries)) = self.schema.queries(ctx) {
            for q in queries {
                let name = q["name"].as_str().unwrap_or_default();
                let tool = tool_of_query(name);
                if !allowed(self.config, true, &tool) {
                    continue;
                }
                let writes = q["writes"].as_bool().unwrap_or(false);
                if !has(if writes { "write" } else { "read" }) {
                    continue;
                }
                let mut properties = Map::new();
                let mut required = Vec::new();
                for p in q["parameters"].as_array().into_iter().flatten() {
                    let Some(pname) = p["name"].as_str() else {
                        continue;
                    };
                    properties.insert(
                        pname.into(),
                        json!({ "type": json_type(p["type"].as_str().unwrap_or("string")) }),
                    );
                    required.push(Value::from(pname));
                }
                let description = q["description"]
                    .as_str()
                    .map_or_else(|| format!("The query {name} of the projects"), str::to_owned);
                let examples = query_examples(name, &properties);
                let mut input = json!({ "type": "object", "properties": properties, "required": required, "additionalProperties": false });
                attach(&mut input, examples);
                tools.push(json!({
                    "name": tool, "title": name, "description": description,
                    "inputSchema": input,
                    "outputSchema": named_query(&q["model"]).schema,
                    "annotations": if writes { destructive() } else { read_only() }
                }));
            }
        }
        Ok(tools)
    }

    async fn call(&self, ctx: &Ctx, name: &str, args: &Value) -> Result<Value, GatewayError> {
        let s = self.schema;
        let text = |key: &str| args.get(key).and_then(Value::as_str);
        let required = |key: &str| {
            text(key)
                .filter(|t| !t.is_empty())
                .ok_or_else(|| GatewayError::bad_request(format!("{key} is required")))
        };
        if is_work_tool(name) {
            return match self.work(ctx) {
                Some((work, visible)) if visible.contains(&name) => work.call(ctx, name, args).await,
                _ => Err(GatewayError::not_found(format!(
                    "unknown tool \"{name}\" (the tools of work need management, the permissions for them in the schema and, the ones that write, mcp.workWrites)"
                ))),
            };
        }
        let free = s.settings.free_queries;
        if !allowed(self.config, free, name) {
            return Err(GatewayError::not_found(format!("unknown tool \"{name}\"")));
        }
        let max_rows = s.settings.mcp_max_rows;
        Ok(match name {
            // in an interactive transaction: args.transaction, its id
            "orm_execute" => match text("transaction").filter(|t| !t.is_empty()) {
                Some(id) => limit_rows(s.execute_in(ctx, id, args).await?, max_rows),
                None => limit_rows(s.execute(ctx, args).await?, max_rows),
            },
            "orm_execute_script" => match text("transaction").filter(|t| !t.is_empty()) {
                Some(id) => limit_rows(s.script_in(ctx, id, args).await?, max_rows),
                None => limit_rows(s.script(ctx, args).await?, max_rows),
            },
            "orm_call" => s.call(ctx, required("name")?, args).await?,
            "transaction_begin" => s.begin(ctx, args).await?,
            "transaction_commit" => s.commit(ctx, required("id")?).await?,
            "transaction_rollback" => s.rollback(ctx, required("id")?).await?,
            "queries_list" => s.queries(ctx)?,
            "schema_typings" => Value::String(s.typings(ctx)?),
            "gateway_whoami" => s.whoami(ctx),
            "gateway_ping" => s.ping(),
            "orm_plan" | "orm_metadata" | "orm_model" | "orm_parameters" | "orm_constraints" => {
                s.describe_query(ctx, &name["orm_".len()..], args)?
            }
            "schema_get" => s.schema(ctx)?,
            "schema_version" => s.schema_version(ctx)?,
            "schema_domain" => s.domain(ctx)?,
            "schema_entities" => match text("entity") {
                Some(e) => s.entity(ctx, e)?,
                None => s.entities(ctx)?,
            },
            "schema_search" => s.search(ctx, required("text")?)?,
            "schema_describe" => {
                let names: Vec<String> = args
                    .get("entities")
                    .and_then(Value::as_array)
                    .map(|l| l.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect())
                    .unwrap_or_default();
                s.describe(ctx, &names)?
            }
            "schema_enums" => match text("enum") {
                Some(e) => s.enum_(ctx, e)?,
                None => s.enums(ctx)?,
            },
            "schema_sources" => match text("source") {
                Some(e) => s.source(ctx, e)?,
                None => s.sources(ctx)?,
            },
            "schema_mappings" => match (text("mapping"), text("entity")) {
                (Some(m), Some(e)) => s.entity_mapping(ctx, m, e)?,
                (Some(m), None) => s.mapping(ctx, m)?,
                _ => s.mappings(ctx)?,
            },
            "schema_views" => s.views(ctx)?,
            "schema_stages" => match text("stage") {
                Some(e) => s.stage(ctx, e)?,
                None => s.stages(ctx)?,
            },
            "stage_exists" => s.stage_exists(ctx, required("stage")?)?,
            "stage_export" => s.stage_export(ctx, required("stage")?).await?,
            "stage_import" => {
                s.stage_import(ctx, required("stage")?, args.get("data").unwrap_or(&Value::Null))
                    .await?;
                json!({ "imported": true })
            }
            "gateway_version" => s.version(),
            "gateway_health" => s.health(self.uptime),
            other => {
                let queries = s.queries(ctx)?;
                let found = queries
                    .as_array()
                    .and_then(|all| {
                        all.iter()
                            .find(|q| q["name"].as_str().is_some_and(|n| tool_of_query(n) == other))
                    })
                    .and_then(|q| q["name"].as_str().map(str::to_owned));
                let Some(query) = found else {
                    return Err(GatewayError::not_found(format!("unknown tool \"{other}\"")));
                };
                let body = json!({ "data": args });
                limit_rows(s.query(ctx, &query, &body).await?, max_rows)
            }
        })
    }

    fn resource(&self, ctx: &Ctx, uri: &str) -> Result<Value, GatewayError> {
        if let Some(page) = super::docs::read(uri).filter(|_| uri.starts_with("lambdaorm://")) {
            return Ok(page);
        }
        if uri == "lambdaorm://schema/domain" {
            return Ok(
                json!({ "uri": uri, "mimeType": "application/json", "text": self.schema.domain(ctx)?.to_string() }),
            );
        }
        if let Some(entity) = uri.strip_prefix("lambdaorm://entities/") {
            let entity = self.schema.entity(ctx, entity)?;
            return Ok(json!({ "uri": uri, "mimeType": "application/json", "text": entity.to_string() }));
        }
        Err(GatewayError::rpc(-32602, format!("unknown resource \"{uri}\"")))
    }

    /// One JSON-RPC message: its answer, or none for a notification
    pub async fn handle(&self, ctx: &Ctx, message: &Value) -> Option<Value> {
        let method = message.get("method").and_then(Value::as_str);
        let id = message.get("id").cloned();
        let Some(method) = method else {
            // an answer of the client (to a request of the server: none here)
            return None;
        };
        let id = id?;
        let params = message.get("params").cloned().unwrap_or(Value::Null);
        let answer = match method {
            "initialize" => {
                let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or_default();
                let version = if PROTOCOL_VERSIONS.contains(&asked) { asked } else { PROTOCOL_VERSIONS[1] };
                Ok(json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": { "listChanged": false }, "resources": { "listChanged": false }, "prompts": { "listChanged": false } },
                    "serverInfo": { "name": self.config.name, "version": env!("CARGO_PKG_VERSION") },
                    "instructions": Self::instructions()
                }))
            }
            "ping" => Ok(json!({})),
            "tools/list" => self.tools(ctx).map(|tools| json!({ "tools": tools })),
            "tools/call" => {
                let name = params.get("name").and_then(Value::as_str).unwrap_or_default();
                let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                Ok(match self.call(ctx, name, &args).await {
                    Ok(result) => success(result, wrap_of(name)),
                    Err(error) if error.status == 404 && error.message.starts_with("unknown tool") => {
                        return Some(rpc_failure(&id, -32602, &error.message));
                    }
                    Err(error) => failure(&error),
                })
            }
            "resources/list" => self.schema.domain(ctx).map(|_| {
                let mut resources = vec![json!({ "uri": "lambdaorm://schema/domain", "name": "domain", "description": "The domain of the schema: entities (properties, relations), enums", "mimeType": "application/json" })];
                resources.extend(super::docs::resources());
                json!({ "resources": resources })
            }),
            "resources/templates/list" => Ok(json!({ "resourceTemplates": [
                { "uriTemplate": "lambdaorm://entities/{entity}", "name": "entity", "description": "One entity of the domain with its properties and relations", "mimeType": "application/json" }
            ]})),
            "resources/read" => {
                let uri = params.get("uri").and_then(Value::as_str).unwrap_or_default();
                self.resource(ctx, uri).map(|content| json!({ "contents": [content] }))
            }
            "prompts/list" => Ok(json!({ "prompts": prompts() })),
            "prompts/get" => {
                let name = params.get("name").and_then(Value::as_str).unwrap_or_default();
                let arguments = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                if name != "start" {
                    return Some(rpc_failure(&id, -32602, &format!("unknown prompt \"{name}\"")));
                }
                let domain = self.schema.domain(ctx).unwrap_or_default();
                let task = arguments.get("task").and_then(Value::as_str).unwrap_or_default();
                Ok(start_prompt(&domain, task))
            }
            "logging/setLevel" => Ok(json!({})),
            other => return Some(rpc_failure(&id, -32601, &format!("method \"{other}\" not found"))),
        };
        Some(match answer {
            Ok(result) => rpc_result(&id, result),
            Err(error) => {
                let mut response = json!({ "jsonrpc": "2.0", "id": id, "error": error.rpc_error() });
                if error.rpc_code.is_none() {
                    response["error"]["code"] = Value::from(-32603);
                }
                response
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_prompt_start() {
        let domain = json!({ "entities": [
            { "name": "Orders" }, { "name": "Base", "abstract": true }, { "name": "Customers" }
        ]});
        let prompt = start_prompt(&domain, "count the orders");
        let text = prompt["messages"][0]["content"]["text"].as_str().unwrap();
        assert!(text.starts_with("# Start here"));
        assert!(text.contains("The entities of this schema (2): Customers, Orders."));
        assert!(text.contains("Your task: count the orders"));
        assert_eq!(prompts()[0]["name"], "start");
    }

    #[test]
    fn tool_filters() {
        let config = McpConfig {
            name: "x".into(),
            tools: crate::domain::config::ToolFilter {
                include: vec![],
                exclude: vec!["stage_*".into()],
            },
            max_rows: 0,
            free_queries: true,
            admin_writes: false,
            work_writes: false,
        };
        assert!(allowed(&config, true, "orm_execute"));
        assert!(!allowed(&config, false, "orm_execute"));
        assert!(!allowed(&config, true, "stage_import"));
        assert_eq!(tool_of_query("crm.customerByName"), "query_crm__customerByName");
    }

    #[test]
    fn every_operation_of_a_schema_is_a_tool() {
        // every example of every tool fits its input schema: only its properties, its required ones
        let hint = DomainHint {
            entity: "Countries".into(),
            key: "code".into(),
            text: "name".into(),
            relation: Some(("currency".into(), "Currencies".into())),
            enumeration: Some("Status".into()),
        };
        for spec in specs(true, "") {
            let examples = schema_examples(spec.name, Some(&hint), true);
            assert!(!examples.is_empty(), "{} has no examples", spec.name);
            for e in examples {
                let given = e.request.as_object().unwrap();
                for key in given.keys() {
                    assert!(
                        spec.properties.get(key).is_some(),
                        "{} / {}: {key} isn't a property",
                        spec.name,
                        e.name
                    );
                }
                for key in spec.required {
                    assert!(given.contains_key(*key), "{} / {}: lacks {key}", spec.name, e.name);
                }
            }
        }
        let names: Vec<&str> = specs(true, "").iter().map(|s| s.name).collect();
        for tool in [
            "orm_execute",
            "orm_execute_script",
            "orm_call",
            "transaction_begin",
            "transaction_commit",
            "transaction_rollback",
            "orm_plan",
            "queries_list",
            "schema_typings",
            "gateway_whoami",
            "gateway_ping",
            "stage_import",
        ] {
            assert!(names.contains(&tool), "{tool}");
        }
        let execute = specs(true, "").into_iter().find(|s| s.name == "orm_execute").unwrap();
        assert!(execute.properties.get("transaction").is_some());
        let call = specs(true, "").into_iter().find(|s| s.name == "orm_call").unwrap();
        assert_eq!(call.permissions, &["call"]);
    }

    #[test]
    fn every_tool_says_what_it_answers() {
        for spec in specs(true, "") {
            let output = schema_tool(spec.name).unwrap_or_else(|| panic!("{} has no output schema", spec.name));
            crate::application::tool_outputs::tests::check(spec.name, &output);
        }
        // a value that is not an object still goes as structuredContent, and the text keeps it as it is
        let answer = success(json!([{ "code": "ARG" }]), wrap_of("orm_execute"));
        assert_eq!(answer["structuredContent"], json!({ "rows": [{ "code": "ARG" }] }));
        assert_eq!(answer["content"][0]["text"], "[{\"code\":\"ARG\"}]");
        assert_eq!(wrap_of("query_crm__customerByName"), Some(Wrap::Rows("row")));
        assert!(success(json!([1]), None).get("structuredContent").is_none());
        // the tools of work too, and their lists go under a key
        for tool in work_tools() {
            let output = work_tool(tool.name).unwrap_or_else(|| panic!("{} has no output schema", tool.name));
            crate::application::tool_outputs::tests::check(tool.name, &output);
        }
        let jobs = success(json!([{ "id": "j1" }]), wrap_of("job_list"));
        assert_eq!(jobs["structuredContent"], json!({ "jobs": [{ "id": "j1" }] }));
        assert_eq!(wrap_of("workbench_list"), Some(Wrap::Object));
    }

    #[test]
    fn rows_are_cut() {
        let cut = limit_rows(json!([1, 2, 3]), 2);
        assert_eq!(cut["rows"], json!([1, 2]));
        assert_eq!(cut["total"], 3);
        assert_eq!(limit_rows(json!([1]), 2), json!([1]));
    }
}
