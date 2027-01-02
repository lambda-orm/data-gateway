//! The output schemas of the tools of the MCPs (that of a schema and that of the administration): what each tool
//! answers, with the description of each field and examples, so that an agent knows what it will get before it calls.
//! They go in `tools/list` as `outputSchema`, and the answer of a tool that declares one always carries
//! `structuredContent` in its shape (MCP 2025-06-18 and later).
//!
//! The text content keeps the value as the gateway gives it over REST (the clients read it); `structuredContent` is that
//! value as an object: a value that is not one goes under a key of its own (`{ rows }`, `{ fields }`, `{ typings }`…),
//! because an output schema describes an object. The schemas are open (never `additionalProperties: false`) and
//! require only what is always there: λORM adds fields as it grows, and a client that validates must not fail on them.

use serde_json::{Map, Value, json};

/// How the value of a tool becomes its `structuredContent`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Wrap {
    /// An object as it is
    Object,
    /// An object as it is; any other value under this key
    Key(&'static str),
    /// The result of a query: a list of rows → `{ rows }`, a list cut at mcp.maxRows as it is (`{ rows, truncated, … }`),
    /// any other value under this key (`row` for a query, `value` for a script)
    Rows(&'static str),
}

/// The output of a tool: its schema and how its value is wrapped
pub struct Output {
    pub wrap: Wrap,
    pub schema: Value,
}

/// The `structuredContent` of a value of a tool
pub fn structured(wrap: Wrap, result: Value) -> Value {
    match (wrap, result) {
        (Wrap::Object | Wrap::Key(_), object @ Value::Object(_)) => object,
        (Wrap::Object, other) => json!({ "value": other }),
        (Wrap::Key(key), other) => single(key, other),
        (Wrap::Rows(_), Value::Array(rows)) => json!({ "rows": rows }),
        (Wrap::Rows(key), Value::Object(object)) => {
            // what limit_rows makes of a list longer than mcp.maxRows
            if object.get("truncated") == Some(&Value::Bool(true)) && object.get("rows").is_some_and(Value::is_array) {
                Value::Object(object)
            } else {
                single(key, Value::Object(object))
            }
        }
        (Wrap::Rows(key), other) => single(key, other),
    }
}

fn single(key: &str, value: Value) -> Value {
    let mut out = Map::new();
    out.insert(key.to_owned(), value);
    Value::Object(out)
}

// ─── the pieces of a schema ──────────────────────────────────────────────────

fn text(description: &str) -> Value {
    json!({ "type": "string", "description": description })
}

fn integer(description: &str) -> Value {
    json!({ "type": "integer", "description": description })
}

fn number(description: &str) -> Value {
    json!({ "type": "number", "description": description })
}

fn boolean(description: &str) -> Value {
    json!({ "type": "boolean", "description": description })
}

fn any(description: &str) -> Value {
    json!({ "description": description })
}

fn texts(description: &str) -> Value {
    json!({ "type": "array", "items": { "type": "string" }, "description": description })
}

fn list(description: &str, items: Value) -> Value {
    json!({ "type": "array", "items": items, "description": description })
}

fn object(description: &str, properties: Value, required: &[&str]) -> Value {
    let mut out = json!({ "type": "object", "description": description, "properties": properties });
    if !required.is_empty() {
        out["required"] = json!(required);
    }
    out
}

/// A definition the schemas share, written in place: no `$ref` / `$defs`, so that any client (an agent, the IDE) reads
/// every field without resolving references
fn reference(name: &str) -> Value {
    def(name)
}

/// The output schema of a tool: an object, with its examples (instances of it)
fn output(description: &str, properties: Value, required: &[&str], examples: Value) -> Value {
    let mut out = object(description, properties, required);
    out["examples"] = examples;
    out
}

/// An answer that is the whole list (under `key`) or one item of it, when the tool is asked for one by its name: one
/// object with both, the list and the fields of an item (no anyOf: every field in sight, none required)
fn one_or_all(description: &str, key: &str, items: &[&str], examples: Value) -> Value {
    let mut properties = Map::new();
    properties.insert(
        key.to_owned(),
        list("All of them (asked without a name)", def(items[0])),
    );
    for item in items {
        if let Some(Value::Object(fields)) = def(item).get("properties") {
            for (name, field) in fields {
                properties.entry(name.clone()).or_insert_with(|| field.clone());
            }
        }
    }
    let mut out = json!({ "type": "object", "description": description, "properties": properties });
    out["examples"] = examples;
    out
}

/// A shared definition as the whole output of a tool, with its own description and examples
fn defined(name: &str, description: &str, examples: Value) -> Value {
    let mut out = def(name);
    out["description"] = Value::from(description);
    out["examples"] = examples;
    out
}

/// The definitions the schemas share
fn def(name: &str) -> Value {
    match name {
        "property" => object(
            "A property of an entity",
            json!({
                "name": text("Its name"),
                "type": text("Its type: string, integer, decimal, boolean, date, dateTime, time, json, …"),
                "description": text("What it is"),
                "length": integer("The length of a string"),
                "required": boolean("It can't be null"),
                "default": text("The expression of its value when it is not given"),
                "readValue": text("The expression its value is read with"),
                "writeValue": text("The expression its value is written with (now(), context.username)"),
                "enum": text("The enum of its values"),
                "inheritedFrom": text("The entity it comes from (extends)"),
                "mapping": text("Its column or field (in a mapping)"),
                "dbType": text("The type of its column (in a mapping)")
            }),
            &["name", "type"],
        ),
        "relation" => object(
            "A relation of an entity with another",
            json!({
                "name": text("Its name: what include and the dots of a query navigate"),
                "type": text("oneToMany (a list of the other), manyToOne or oneToOne"),
                "from": text("The property of this entity"),
                "entity": text("The other entity"),
                "to": text("The property of the other entity"),
                "target": text("The relation of the other entity that goes back"),
                "weak": boolean("The other entity doesn't depend on this one"),
                "description": text("What it is")
            }),
            &["name", "entity"],
        ),
        "constraint" => object(
            "A rule a write checks",
            json!({ "message": text("What it says when it fails"), "condition": text("The expression that must be true") }),
            &["message", "condition"],
        ),
        "entity" => object(
            "An entity of the domain",
            json!({
                "name": text("Its name: what a query starts with (Countries.filter(…))"),
                "description": text("What it is"),
                "extends": text("The entity it inherits from"),
                "abstract": boolean("Only to be inherited: it isn't queried"),
                "primaryKey": texts("The properties of its key"),
                "uniqueKey": texts("The properties of its unique key"),
                "properties": list("Its properties", reference("property")),
                "relations": list("Its relations", reference("relation")),
                "indexes": list("Its indexes", object("An index", json!({ "name": text("Its name"), "fields": texts("Its properties") }), &[])),
                "dependents": list("The relations of other entities that point to it", object("A dependent", json!({ "entity": text("The entity"), "relation": reference("relation") }), &[])),
                "constraints": list("The rules its writes check", reference("constraint")),
                "mapping": text("Its table or collection (in a mapping)")
            }),
            &["name"],
        ),
        "enum" => object(
            "An enum of the domain",
            json!({
                "name": text("Its name"),
                "description": text("What it is"),
                "values": list("Its values", object("A value", json!({ "name": text("Its name"), "value": any("The value stored"), "description": text("What it means") }), &["name"]))
            }),
            &["name", "values"],
        ),
        "source" => object(
            "A data source (never its connection)",
            json!({
                "name": text("Its name"),
                "dialect": text("PostgreSQL, MySQL, MariaDB, SqlServer, Oracle, MongoDB, SQLjs, …"),
                "mapping": text("The mapping of its entities"),
                "capabilities": object("What its engine can do", json!({
                    "transactions": boolean("Transactions"), "locks": boolean("Locks"), "joins": boolean("Joins"), "sequences": boolean("Sequences")
                }), &[]),
                "entities": texts("The entities the stage of the credential reads from it")
            }),
            &["name"],
        ),
        "mapping" => object(
            "A mapping: where the entities are stored in a source",
            json!({ "name": text("Its name"), "entities": list("Its entities, each with its table or collection (mapping) and its columns", reference("entity")) }),
            &["name"],
        ),
        "stage" => object(
            "A stage: which source serves each entity",
            json!({
                "name": text("Its name"),
                "sources": list("Its sources, in order: the first whose condition holds serves the sentence", object("A source of the stage", json!({
                    "name": text("The source"),
                    "condition": text("When it serves (entity.in([…])); none: always")
                }), &["name"]))
            }),
            &["name", "sources"],
        ),
        "field" => object(
            "A field a query returns",
            json!({
                "name": text("Its name"),
                "type": text("Its type (an entity, or Entity[] for a list, when it is an include)"),
                "required": boolean("It is never null"),
                "enum": text("The enum of its values"),
                "children": list("The fields of an include, each in this same shape", json!({ "type": "object" }))
            }),
            &["name", "type"],
        ),
        "parameter" => object(
            "A parameter (variable) of a query: it comes from data",
            json!({
                "name": text("Its name"),
                "type": text("Its type (any when the query doesn't fix it)"),
                "children": list("The parameters of an include, each in this same shape", json!({ "type": "object" }))
            }),
            &["name", "type"],
        ),
        "plan" => object(
            "A sentence a query runs",
            json!({
                "entity": text("Its entity"),
                "dialect": text("The dialect of its source"),
                "source": text("The source it runs in"),
                "sentence": text("The sentence (SQL, or the database equivalent)"),
                "children": list("The sentences of its includes, each in this same shape", json!({ "type": "object" }))
            }),
            &["entity", "dialect", "source", "sentence"],
        ),
        "issue" => object(
            "A problem of a lambdaORM.yaml",
            json!({ "severity": text("error or warning"), "message": text("What is wrong"), "line": integer("Its line"), "column": integer("Its column") }),
            &["severity", "message"],
        ),
        "job" => object(
            "A job of a command",
            json!({
                "id": text("Its id (admin_job)"),
                "schema": text("The schema"),
                "command": text("The command"),
                "stage": text("Its stage"),
                "source": text("Only this source"),
                "entities": texts("Only these entities"),
                "status": { "type": "string", "enum": ["running", "done", "failed"], "description": "running, done or failed" },
                "credential": text("Who started it"),
                "startedAt": text("When it started (ISO 8601)"),
                "finishedAt": text("When it ended (ISO 8601)"),
            "by": text("Who asked for it"),
            "elapsedMs": integer("How long it took (ms), without the pauses between stopping and resuming it"),
                "result": any("What it answered (only admin_job): the sentences run, the rows of an export, …"),
                "error": object("Why it failed", json!({ "name": text("The error"), "message": text("What happened"), "status": integer("Its HTTP status") }), &[]),
                "file": text("Where an export was saved in the workspace")
            }),
            &["id", "schema", "command", "status", "credential", "startedAt"],
        ),
        other => panic!("no definition {other}"),
    }
}

fn backup_status() -> Value {
    object(
        "A backup or a restore",
        json!({
            "id": text("Its id"),
            "kind": { "type": "string", "enum": ["backup", "restore"], "description": "What it is" },
            "source": text("The source (of a restore: the one it is restored in)"),
            "dialect": text("Its dialect"),
            "stage": text("The stage, when it is part of the backup of one: the other sources have the same id"),
            "state": { "type": "string", "enum": ["running", "stopping", "stopped", "cancelling", "cancelled", "completed", "failed"], "description": "How it is" },
            "startedAt": text("When it started (ISO 8601)"),
            "finishedAt": text("When it ended (ISO 8601)"),
            "by": text("Who asked for it"),
            "elapsedMs": integer("How long it took (ms), without the pauses between stopping and resuming it"),
            "objects": integer("The tables, collections, views… it has"),
            "objectsDone": integer("Those done"),
            "current": text("The one it is on"),
            "rows": integer("The rows done"),
            "estimatedRows": integer("What the database estimates: it may be less than what there is"),
            "bytes": integer("What it takes where it is kept, compressed"),
            "consistent": boolean("All of it is of one instant"),
            "encrypted": boolean("It is encrypted: it is restored with its private key"),
            "compression": { "type": "object", "description": "How it is compressed", "properties": { "algorithm": { "type": "string", "enum": ["none", "gzip", "zstd"] }, "level": { "type": "integer" } } },
            "encryption": { "type": "object", "description": "With what it is encrypted, and in keys the SHA256 of each public key: the private one of any of them opens it", "properties": { "algorithm": { "type": "string" }, "keys": { "type": "array", "items": { "type": "string" } } } },
            "signature": { "type": "string", "enum": ["valid", "invalid", "untrusted"], "description": "What its signature says: valid (made by who its destination knows, and nobody changed it), invalid or untrusted; none: it isn't signed" },
            "error": text("Why it failed"),
            "warnings": texts("What didn't make it fail: something of the database that isn't copied, a listener that failed")
        }),
        &[
            "id",
            "kind",
            "source",
            "dialect",
            "state",
            "startedAt",
            "objects",
            "objectsDone",
            "rows",
            "estimatedRows",
            "bytes",
            "consistent",
        ],
    )
}

fn backup_example() -> Value {
    json!({
        "id": "20261228T101500Z-1a2b3c4d", "kind": "backup", "source": "main", "dialect": "PostgreSQL",
        "state": "completed", "startedAt": "2026-12-28T10:15:00Z", "finishedAt": "2026-12-28T10:15:09Z",
        "objects": 12, "objectsDone": 12, "rows": 48210, "estimatedRows": 48210, "bytes": 1830214, "consistent": true, "encrypted": false,
        "compression": { "algorithm": "zstd", "level": 3 }
    })
}

fn stage_backup_status() -> Value {
    object(
        "The backup of a stage",
        json!({
            "id": text("Its id, the same in all its sources"),
            "stage": text("The stage"),
            "state": { "type": "string", "enum": ["running", "stopping", "stopped", "cancelling", "cancelled", "completed", "failed"], "description": "How it is (completed: every source is)" },
            "startedAt": text("When it started (ISO 8601)"),
            "finishedAt": text("When the last one ended (ISO 8601)"),
            "objects": integer("The tables, collections, views… of all its sources"),
            "objectsDone": integer("Those done"),
            "rows": integer("The rows done"),
            "estimatedRows": integer("What the databases estimate: it may be less than what there is"),
            "bytes": integer("What it takes where it is kept, compressed"),
            "error": text("Why its sources failed"),
            "warnings": texts("What didn't make it fail: a source without its copy, a listener that failed"),
            "sources": list("How each source goes", backup_status()),
            "skipped": list("The sources of the stage that have no backup", object(
                "A source that isn't copied",
                json!({ "source": text("The source"), "reason": text("Why") }),
                &["source", "reason"],
            ))
        }),
        &[
            "id",
            "stage",
            "state",
            "startedAt",
            "objects",
            "objectsDone",
            "rows",
            "estimatedRows",
            "bytes",
            "sources",
            "skipped",
        ],
    )
}

fn stage_backup_example() -> Value {
    let mut source = backup_example();
    source["stage"] = Value::from("default");
    json!({
        "id": "20261228T101500Z-1a2b3c4d", "stage": "default", "state": "completed",
        "startedAt": "2026-12-28T10:15:00Z", "finishedAt": "2026-12-28T10:15:09Z",
        "objects": 12, "objectsDone": 12, "rows": 48210, "estimatedRows": 48210, "bytes": 1830214,
        "sources": [source], "skipped": [{ "source": "rates", "reason": "a source of Http has no backup" }]
    })
}

// ─── the tools of a schema ───────────────────────────────────────────────────

const ROWS_NOTE: &str = "The text content has the value as REST answers it (a list of rows, an object or a number); structuredContent wraps it in an object.";

fn rows_properties(single: &str, row: Value) -> Value {
    let mut properties = json!({
        "rows": list("The rows of a select (map, include and first/last shape them: first/last give a list of one)", row),
        "truncated": boolean("true when the select had more rows than mcp.maxRows: rows has only the first ones"),
        "returned": integer("How many rows came (truncated)"),
        "total": integer("How many rows the select had (truncated)"),
        "hint": text("How to ask for less (truncated): page, aggregate or filter")
    });
    properties[single] = if single == "row" {
        any(
            "A write: insert / upsert give the entity written with its generated id (and its includes); update / delete the number of rows affected",
        )
    } else {
        any("The value of the last statement of the script (null when it has none), when it isn't a list")
    };
    properties
}

fn a_row() -> Value {
    json!({ "type": "object", "description": "A row: its properties as the query maps them; a read leaves out those that are null, \"\" or [] (options includeNull / includeEmpty)" })
}

/// The output of a tool of the MCP of a schema; none for a name that isn't one
pub fn schema_tool(name: &str) -> Option<Output> {
    let (wrap, schema) = match name {
        "orm_execute" => (
            Wrap::Rows("row"),
            output(
                &format!("The result of the query: the rows of a select, or what a write answers. {ROWS_NOTE}"),
                rows_properties("row", a_row()),
                &[],
                json!([
                    { "rows": [{ "code": "ARG", "name": "Argentina" }, { "code": "ESP", "name": "Spain" }] },
                    { "rows": [{ "count": 250 }] },
                    { "rows": [{ "code": "ALB" }, { "code": "ARG" }], "truncated": true, "returned": 2, "total": 250, "hint": "The result was cut to 2 rows. Use .page(1, 2) (or a smaller page), aggregate with map/count, or filter the query more." },
                    { "row": { "id": 9, "name": "Beverages" } },
                    { "row": 1 }
                ]),
            ),
        ),
        "orm_execute_script" => (
            Wrap::Rows("value"),
            output(
                &format!(
                    "The value of the last statement of the script: a list as rows (cut at mcp.maxRows), anything else as value. {ROWS_NOTE}"
                ),
                rows_properties("value", json!({ "description": "An item of the list" })),
                &[],
                json!([
                    { "value": { "orders": 12, "total": 1534.5 } },
                    { "rows": [{ "id": 1, "name": "Beverages" }] },
                    { "value": null }
                ]),
            ),
        ),
        "orm_call" => (
            Wrap::Object,
            output(
                "What the procedure or function answered",
                json!({
                    "out": object("Its out and inout parameters, by name", json!({}), &[]),
                    "outList": list("Its out and inout parameters by position (one per parameter declared; null for the in ones)", json!({})),
                    "rows": list("The rows it returned", a_row()),
                    "value": any("The value a function returns")
                }),
                &["out", "outList", "rows"],
                json!([
                    { "out": { "total": 42 }, "outList": [null, 42], "rows": [] },
                    { "out": {}, "outList": [], "rows": [], "value": "2026-12-17" }
                ]),
            ),
        ),
        "transaction_begin" => (
            Wrap::Object,
            output(
                "The interactive transaction begun",
                json!({
                    "id": text("Its id: pass it as transaction to orm_execute / orm_execute_script, and to transaction_commit or transaction_rollback"),
                    "stage": text("Its stage: every query in it runs in this one"),
                    "view": text("Its view"),
                    "expiresAt": text("When the gateway rolls it back if it is still open (ISO 8601)")
                }),
                &["id", "stage", "view", "expiresAt"],
                json!([{ "id": "5b0c1e9e-3f43-4a52-9a5e-0d7c1a2b3c4d", "stage": "default", "view": "default", "expiresAt": "2026-12-17T12:45:00.000Z" }]),
            ),
        ),
        "transaction_commit" => (
            Wrap::Object,
            output(
                "The transaction committed (it ended)",
                json!({ "id": text("Its id"), "committed": boolean("Always true") }),
                &["id", "committed"],
                json!([{ "id": "5b0c1e9e-3f43-4a52-9a5e-0d7c1a2b3c4d", "committed": true }]),
            ),
        ),
        "transaction_rollback" => (
            Wrap::Object,
            output(
                "The transaction rolled back (it ended)",
                json!({ "id": text("Its id"), "rolledBack": boolean("Always true") }),
                &["id", "rolledBack"],
                json!([{ "id": "5b0c1e9e-3f43-4a52-9a5e-0d7c1a2b3c4d", "rolledBack": true }]),
            ),
        ),
        "orm_plan" => (
            Wrap::Object,
            defined(
                "plan",
                "The sentence the query would run (with those of its includes in children), without running it",
                json!([
                    { "entity": "Countries", "dialect": "PostgreSQL", "source": "common", "sentence": "SELECT c.code AS \"code\", c.name AS \"name\" FROM cmn_countries c ORDER BY c.code asc OFFSET 0 LIMIT 10" },
                    { "entity": "Countries", "dialect": "PostgreSQL", "source": "common", "sentence": "SELECT …", "children": [{ "entity": "Currencies", "dialect": "PostgreSQL", "source": "common", "sentence": "SELECT … WHERE c.code IN ($1)" }] }
                ]),
            ),
        ),
        "orm_metadata" => (
            Wrap::Object,
            output(
                "The whole metadata of the query: the sentence of its main entity, and those of its includes in children",
                json!({
                    "name": text("The kind of sentence: select, insert, update, delete, …"),
                    "entity": text("Its entity"),
                    "alias": text("The alias of its entity in the sentence"),
                    "stage": text("The stage it runs in"),
                    "view": text("The view (and role) it runs with"),
                    "source": object("The source it runs in", json!({ "name": text("Its name"), "dialect": text("Its dialect"), "mapping": text("Its mapping") }), &[]),
                    "mapping": object("Where its entity is", json!({ "name": text("The mapping"), "entity": text("The entity"), "table": text("Its table or collection") }), &[]),
                    "sentence": text("The sentence it runs (SQL or the database equivalent)"),
                    "columns": list("The columns it returns", object("A column", json!({ "name": text("Its name"), "type": text("Its type") }), &[])),
                    "parameters": list("Its parameters", json!({ "type": "object" })),
                    "constraints": list("The rules a write checks", json!({ "type": "object" })),
                    "clauses": list("Its clauses as written and resolved", object("A clause", json!({ "name": text("filter, map, sort, page, include, …"), "expression": text("Its expression") }), &[])),
                    "fields": list("How each field is read and written", object("A field", json!({
                        "name": text("Its name"), "type": text("Its type"), "required": boolean("Never null"),
                        "property": text("Entity.property it comes from"), "column": text("Its column"), "dbType": text("The type of its column"),
                        "expression": text("How it is read"), "readExp": text("The readExp of the property"), "writeExp": text("The writeExp of the property"), "mask": text("The mask of the view")
                    }), &[])),
                    "children": list("The sentences of its includes, each in this shape", json!({ "type": "object" }))
                }),
                &["entity"],
                json!([{
                    "name": "select", "entity": "Currencies", "alias": "c", "stage": "default", "view": "default.owner",
                    "source": { "name": "common", "dialect": "PostgreSQL", "mapping": "common" },
                    "mapping": { "name": "common", "entity": "Currencies", "table": "cmn_currencies" },
                    "sentence": "SELECT c.code AS \"code\" FROM cmn_currencies c ORDER BY c.code asc OFFSET 0 LIMIT 2",
                    "columns": [{ "name": "code", "type": "string" }], "parameters": [], "constraints": [],
                    "clauses": [{ "name": "map", "expression": "c => { code: c.code }" }, { "name": "page", "expression": "1, 2" }],
                    "fields": [{ "name": "code", "type": "string", "required": true, "property": "Currencies.code", "column": "code", "dbType": "char(3)", "expression": "c.code" }]
                }]),
            ),
        ),
        "orm_model" => (
            Wrap::Key("fields"),
            output(
                "The fields a query returns, in fields (the text content has the list alone)",
                json!({ "fields": list("Its fields, in order", reference("field")) }),
                &["fields"],
                json!([
                    { "fields": [{ "name": "code", "type": "string", "required": true }, { "name": "alpha2", "type": "string", "required": true }] },
                    { "fields": [{ "name": "code", "type": "string", "required": true }, { "name": "currency", "type": "Currencies", "children": [{ "name": "name", "type": "string", "required": true }] }] }
                ]),
            ),
        ),
        "orm_parameters" => (
            Wrap::Key("parameters"),
            output(
                "The parameters (variables) a query needs, in parameters (the text content has the list alone): give them in data",
                json!({ "parameters": list("Its parameters", reference("parameter")) }),
                &["parameters"],
                json!([{ "parameters": [{ "name": "text", "type": "string" }] }, { "parameters": [] }]),
            ),
        ),
        "orm_constraints" => (
            Wrap::Object,
            output(
                "The rules a write query checks before it writes",
                json!({
                    "entity": text("Its entity"),
                    "constraints": list("Its rules", json!({ "type": "object", "properties": { "message": text("What it says when it fails"), "condition": text("The expression that must be true") }, "required": ["message", "condition"] })),
                    "children": list("Those of its includes, each in this shape", json!({ "type": "object" }))
                }),
                &["entity", "constraints"],
                json!([{ "entity": "Countries", "constraints": [
                    { "message": "alpha2 is two capital letters (ISO 3166-1 alpha-2)", "condition": "isNull(alpha2) || test(alpha2,\"^[A-Z]{2}$\")" },
                    { "message": "Cannot be null property name in entity Countries", "condition": "isNotNull(name)" }
                ] }]),
            ),
        ),
        "queries_list" => (
            Wrap::Key("queries"),
            output(
                "The named queries this credential can run, in queries (the text content has the list alone); each is also a tool query_<name> (dots as __)",
                json!({ "queries": list("The named queries", object("A named query", json!({
                        "name": text("Its full name [namespace.]query"),
                        "description": text("What it does"),
                        "signature": text("Its signature: name(parameter:type):Entity"),
                        "entity": text("The entity it reads or writes"),
                        "writes": boolean("It writes (needs write)"),
                        "reads": texts("The entities it reads"),
                        "parameters": list("Its parameters: its tool takes them as arguments", reference("parameter")),
                        "model": list("The fields it returns", reference("field"))
                    }), &["name", "writes", "parameters", "model"])) }),
                &["queries"],
                json!([{ "queries": [{
                        "name": "crm.customerByLikeName", "description": "customers by Name", "signature": "crm.customerByLikeName(name:string):Customers",
                        "entity": "Customers", "writes": false, "reads": ["Customers"],
                        "parameters": [{ "name": "name", "type": "any" }],
                        "model": [{ "name": "name", "type": "string", "required": true }, { "name": "email", "type": "string" }]
                    }] }]),
            ),
        ),
        "schema_typings" => (
            Wrap::Key("typings"),
            output(
                "The TypeScript declarations of the domain, in typings (the text content has the text alone)",
                json!({ "typings": text("The declarations: an interface per entity, a type per enum") }),
                &["typings"],
                json!([{ "typings": "export interface Countries {\n\tcode: string\n\tname: string\n\tcurrency?: Currencies\n}\n" }]),
            ),
        ),
        "schema_get" => (
            Wrap::Object,
            output(
                "The schema: its version and the domain the credential sees",
                json!({
                    "version": text("The version of the schema"),
                    "domain": object("Its domain", json!({ "entities": list("Its entities", reference("entity")), "enums": list("Its enums", reference("enum")) }), &[])
                }),
                &["version", "domain"],
                json!([{ "version": "1.0.0", "domain": { "entities": [{ "name": "Currencies", "primaryKey": ["code"], "properties": [{ "name": "code", "type": "string", "required": true }] }], "enums": [] } }]),
            ),
        ),
        "schema_version" => (
            Wrap::Object,
            output(
                "The version of the schema",
                json!({ "version": text("Its version") }),
                &["version"],
                json!([{ "version": "1.0.0" }]),
            ),
        ),
        "schema_domain" => (
            Wrap::Object,
            output(
                "The domain the credential sees: its entities and enums",
                json!({ "entities": list("Its entities", reference("entity")), "enums": list("Its enums", reference("enum")) }),
                &[],
                json!([{ "entities": [{ "name": "Currencies", "primaryKey": ["code"], "properties": [{ "name": "code", "type": "string", "required": true }, { "name": "name", "type": "string", "required": true }], "relations": [{ "name": "countries", "type": "manyToOne", "from": "code", "entity": "Countries", "to": "currencyCode" }] }], "enums": [{ "name": "Status", "values": [{ "name": "active", "value": "active" }] }] }]),
            ),
        ),
        "schema_entities" => (
            Wrap::Key("entities"),
            one_or_all(
                "Every entity, in entities (the text content has the list alone); or the entity asked for, as it is",
                "entities",
                &["entity"],
                json!([
                    { "entities": [{ "name": "Currencies", "primaryKey": ["code"], "properties": [{ "name": "code", "type": "string", "required": true }] }] },
                    { "name": "Currencies", "description": "A currency (ISO 4217)", "primaryKey": ["code"], "properties": [{ "name": "code", "type": "string", "length": 3, "required": true }, { "name": "minorUnits", "type": "integer", "required": true }], "relations": [{ "name": "countries", "type": "manyToOne", "from": "code", "entity": "Countries", "to": "currencyCode", "weak": true }] }
                ]),
            ),
        ),
        "schema_search" => (
            Wrap::Object,
            output(
                "What matches the text, compact",
                json!({
                    "matches": texts("Each match: `Entity.property: type (pk, required)`, `Entity.relation → Target[]`, or a whole entity when its name matches"),
                    "didYouMean": texts("The closest names, when nothing contains the text"),
                    "more": integer("How many matches were left out (too many)"),
                    "hint": text("How to narrow it (too many)")
                }),
                &["matches"],
                json!([
                    { "matches": ["Countries.alpha2: string (required)"] },
                    { "matches": [], "didYouMean": ["Countries"] }
                ]),
            ),
        ),
        "schema_describe" => (
            Wrap::Object,
            output(
                "The entities asked for, compact",
                json!({
                    "entities": texts("Each entity in two lines: `- Entity: property: type (pk, required); …` and `relations: relation → Target[]; …`"),
                    "notFound": list("The names that are no entity", object("A name not found", json!({ "name": text("The name asked for"), "didYouMean": texts("The closest entities") }), &["name"]))
                }),
                &["entities"],
                json!([
                    { "entities": ["- Currencies: code: string (pk); name: string (required); symbol: string\n  relations: countries → Countries[]"] },
                    { "entities": [], "notFound": [{ "name": "Country", "didYouMean": ["Countries"] }] }
                ]),
            ),
        ),
        "schema_enums" => (
            Wrap::Key("enums"),
            one_or_all(
                "Every enum, in enums (the text content has the list alone); or the enum asked for, as it is",
                "enums",
                &["enum"],
                json!([
                    { "enums": [{ "name": "ValueType", "values": [{ "name": "number", "value": "number" }, { "name": "string", "value": "string" }] }] },
                    { "name": "ValueType", "description": "Type of a value", "values": [{ "name": "number", "value": "number", "description": "A number" }] }
                ]),
            ),
        ),
        "schema_sources" => (
            Wrap::Key("sources"),
            one_or_all(
                "Every source, in sources (the text content has the list alone); or the source asked for, as it is",
                "sources",
                &["source"],
                json!([
                    { "sources": [{ "name": "common", "dialect": "PostgreSQL", "mapping": "common", "capabilities": { "transactions": true, "locks": true, "joins": true, "sequences": true }, "entities": ["Countries", "Currencies"] }] },
                    { "name": "documents", "dialect": "MongoDB", "mapping": "documents", "capabilities": { "transactions": false, "locks": false, "joins": false, "sequences": false }, "entities": ["Quotes"] }
                ]),
            ),
        ),
        "schema_mappings" => (
            Wrap::Key("mappings"),
            one_or_all(
                "Every mapping, in mappings (the text content has the list alone); the mapping asked for; or, with mapping and entity, the entity in it with its table (mapping) and columns",
                "mappings",
                &["mapping", "entity"],
                json!([
                    { "mappings": [{ "name": "common", "entities": [{ "name": "Currencies", "mapping": "cmn_currencies" }] }] },
                    { "name": "Currencies", "mapping": "cmn_currencies", "primaryKey": ["code"], "properties": [{ "name": "code", "type": "string", "mapping": "code", "dbType": "char(3)" }, { "name": "minorUnits", "type": "integer", "mapping": "minor_units", "dbType": "smallint" }] }
                ]),
            ),
        ),
        "schema_views" => (
            Wrap::Key("views"),
            output(
                "The names of the views, in views (the text content has the list alone); who works in a view sees only it",
                json!({ "views": texts("The views (view.role)") }),
                &["views"],
                json!([{ "views": ["default.owner", "catalog.auditor", "catalog.operator"] }]),
            ),
        ),
        "schema_stages" => (
            Wrap::Key("stages"),
            one_or_all(
                "Every stage, in stages (the text content has the list alone); or the stage asked for, as it is",
                "stages",
                &["stage"],
                json!([
                    { "stages": [{ "name": "default", "sources": [{ "name": "common", "condition": "entity.in([\"Countries\",\"Currencies\"])" }, { "name": "main" }] }] },
                    { "name": "default", "sources": [{ "name": "main" }] }
                ]),
            ),
        ),
        "stage_exists" => (
            Wrap::Object,
            output(
                "Whether the tables / collections of the stage exist",
                json!({ "exists": boolean("They exist in its sources") }),
                &["exists"],
                json!([{ "exists": true }]),
            ),
        ),
        "stage_export" => (
            Wrap::Object,
            output(
                "All the data of the stage, entity by entity (what stage_import takes)",
                json!({ "entities": list("Each entity with its rows", object("The rows of an entity", json!({ "entity": text("The entity"), "rows": list("Its rows", a_row()) }), &["entity", "rows"])) }),
                &["entities"],
                json!([{ "entities": [{ "entity": "Currencies", "rows": [{ "code": "EUR", "name": "Euro", "minorUnits": 2 }] }] }]),
            ),
        ),
        "stage_import" => (
            Wrap::Object,
            output(
                "The data was imported",
                json!({ "imported": boolean("Always true") }),
                &["imported"],
                json!([{ "imported": true }]),
            ),
        ),
        "gateway_whoami" => (
            Wrap::Object,
            output(
                "Who the credential is in the schema",
                json!({
                    "name": text("Its name"),
                    "schema": text("The route of the schema"),
                    "permissions": texts("What it may do: read, write, script, call, transaction, metadata.read, stage.export, …"),
                    "scripts": boolean("The gateway runs scripts (scripts.enabled)"),
                    "roles": texts("Its roles in the schema"),
                    "view": text("The view it works in"),
                    "views": texts("The views it may choose (options.view)"),
                    "stage": text("The stage it works in"),
                    "stages": texts("The stages it may choose (options.stage)"),
                    "access": { "type": "object", "description": "By entity (* for all), whether it reads and writes it", "additionalProperties": { "type": "object", "properties": { "read": boolean("Reads it"), "write": boolean("Writes it") } } },
                    "maxRows": integer("The most rows a read of its role returns"),
                    "refused": text("Why it has no scope in the schema")
                }),
                &["name", "schema", "permissions", "scripts"],
                json!([{ "name": "reader", "schema": "acme", "permissions": ["read", "metadata.read"], "scripts": true, "roles": ["acme.catalog.auditor"], "view": "catalog", "views": ["catalog"], "stage": "default", "stages": ["default"], "access": { "Countries": { "read": true, "write": false } } }]),
            ),
        ),
        "gateway_ping" => (
            Wrap::Object,
            output(
                "The gateway and the schema are up",
                json!({ "message": text("pong"), "time": text("Its time (ISO 8601)") }),
                &["message", "time"],
                json!([{ "message": "pong", "time": "2026-12-17T12:40:34.946Z" }]),
            ),
        ),
        "gateway_version" => (
            Wrap::Object,
            output(
                "The version of the data-gateway",
                json!({ "version": text("Its version") }),
                &["version"],
                json!([{ "version": "9.18.0" }]),
            ),
        ),
        "gateway_health" => (
            Wrap::Object,
            output(
                "The health of the data-gateway",
                json!({ "message": text("OK when the schema is ready, else its status (starting, error, …)"), "time": text("Its time (ISO 8601)"), "uptime": number("Seconds since it started") }),
                &["message", "time", "uptime"],
                json!([{ "message": "OK", "time": "2026-12-17T12:40:34.945Z", "uptime": 8673.86 }]),
            ),
        ),
        _ => return None,
    };
    Some(Output { wrap, schema })
}

/// The JSON Schema of a field of the model of a query (as orm_model gives it): a row may lack it or have it null
fn field_schema(field: &Value) -> Value {
    let kind = field["type"].as_str().unwrap_or("any");
    let children = field.get("children").and_then(Value::as_array);
    let nested = || {
        let mut properties = Map::new();
        for child in children.into_iter().flatten() {
            if let Some(name) = child["name"].as_str() {
                properties.insert(name.to_owned(), field_schema(child));
            }
        }
        json!({ "type": "object", "properties": properties })
    };
    let mut schema = match kind {
        "string" => json!({ "type": ["string", "null"] }),
        "date" | "dateTime" | "time" => {
            json!({ "type": ["string", "null"], "description": format!("{kind} (ISO 8601)") })
        }
        "integer" => json!({ "type": ["integer", "null"] }),
        "decimal" | "number" => json!({ "type": ["number", "null"] }),
        "boolean" => json!({ "type": ["boolean", "null"] }),
        k if k.ends_with("[]") && children.is_some() => {
            json!({ "type": ["array", "null"], "items": nested(), "description": format!("The {} of the include", &k[..k.len() - 2]) })
        }
        _ if children.is_some() => {
            let mut one = nested();
            one["type"] = json!(["object", "null"]);
            one["description"] = Value::from(format!("The {kind} of the include"));
            one
        }
        _ => json!({}),
    };
    if let Some(e) = field["enum"].as_str() {
        schema["description"] = Value::from(format!("A value of the enum {e}"));
    }
    schema
}

/// The output of the tool of a named query, from its model (the fields it returns)
pub fn named_query(model: &Value) -> Output {
    let mut properties = Map::new();
    for field in model.as_array().into_iter().flatten() {
        if let Some(name) = field["name"].as_str() {
            properties.insert(name.to_owned(), field_schema(field));
        }
    }
    let row = json!({ "type": "object", "description": "A row; a read leaves out the properties that are null, \"\" or []", "properties": properties });
    Output {
        wrap: Wrap::Rows("row"),
        schema: output(
            &format!("The result of the query: its rows, or what its write answers. {ROWS_NOTE}"),
            rows_properties("row", row),
            &[],
            json!([{ "rows": [] }]),
        ),
    }
}

// ─── the tools of the administration ─────────────────────────────────────────

/// The output of a tool of the MCP of management; none for a name that isn't one
pub fn admin_tool(name: &str) -> Option<Output> {
    let (wrap, schema) = match name {
        "admin_me" => (
            Wrap::Object,
            output(
                "Who the credential is in management",
                json!({
                    "name": text("Its name"),
                    "permissions": texts("Its permissions"),
                    "roles": list("Its roles of the administration", object("A role", json!({ "name": text("Its name"), "actions": texts("What it may do"), "unknown": boolean("The gateway has no such role") }), &["name", "actions"])),
                    "schemas": list("By schema, its roles there", object("A schema", json!({
                        "path": text("The route of the schema"),
                        "roles": list("Its roles in it", object("A role", json!({ "name": text("view.role"), "stages": texts("Its stages"), "actions": texts("What it may do"), "maxRows": integer("The most rows a read returns") }), &["name"]))
                    }), &["path", "roles"])),
                    "via": text("How it authenticated (adapter)"),
                    "context": object("The keys of its context", json!({}), &[])
                }),
                &["name", "permissions", "roles", "schemas"],
                json!([{ "name": "owner", "permissions": [], "roles": [{ "name": "gateway_admin", "actions": ["schema.admin", "config.read"] }], "schemas": [{ "path": "northwind", "roles": [{ "name": "default.owner", "stages": ["default"], "actions": ["read", "write"] }] }] }]),
            ),
        ),
        "admin_workspaces" => (
            Wrap::Key("workspaces"),
            output(
                "The schemas the credential sees, in workspaces (the text content has the list alone)",
                json!({ "workspaces": list("The schemas", object("A schema", json!({
                    "path": text("Its route (its workspace)"),
                    "status": text("starting, ready, error, stopped, …"),
                    "reason": text("Why it is not ready"),
                    "since": text("Since when it is in that status (ISO 8601)"),
                    "restarts": integer("How many times it was loaded again"),
                    "pending": text("A change waiting to be loaded"),
                    "version": text("The version of its lambdaORM.yaml")
                }), &["path", "status", "since", "restarts"])) }),
                &["workspaces"],
                json!([{ "workspaces": [{ "path": "northwind", "status": "ready", "since": "2026-12-17T09:00:00.000Z", "restarts": 0, "version": "3f6c…" }] }]),
            ),
        ),
        "admin_workspace_create" => (
            Wrap::Object,
            output(
                "The workspace created, already served",
                json!({ "path": text("Its route"), "version": text("The version of its lambdaORM.yaml"), "status": text("Its status") }),
                &["path", "version", "status"],
                json!([{ "path": "iot/v1", "version": "9a1b…", "status": "ready" }]),
            ),
        ),
        "admin_workspace_remove" => (
            Wrap::Object,
            output(
                "The workspace removed: moved to .trash",
                json!({ "path": text("Its route"), "trash": text("Where it is now") }),
                &["path", "trash"],
                json!([{ "path": "iot/v1", "trash": ".trash/iot-v1-2026-12-17T12-30-00-000Z" }]),
            ),
        ),
        "admin_schema_get" => (
            Wrap::Object,
            output(
                "The lambdaORM.yaml of the schema (only its sections the credential reads, without config.read)",
                json!({ "text": text("The YAML"), "version": text("Its version: give it to admin_schema_put") }),
                &["text", "version"],
                json!([{ "text": "domain:\n  entities:\n    - name: Orders\n", "version": "3f6c…" }]),
            ),
        ),
        "admin_schema_put" => (
            Wrap::Object,
            output(
                "The lambdaORM.yaml written; the schema reloaded",
                json!({ "version": text("Its new version"), "issues": list("Its problems (none: it was written)", reference("issue")) }),
                &["version", "issues"],
                json!([{ "version": "7d2e…", "issues": [] }]),
            ),
        ),
        "admin_schema_patch" => (
            Wrap::Object,
            output(
                "The change applied to the lambdaORM.yaml; the schema reloaded",
                json!({
                    "version": text("Its new version"),
                    "references": texts("Where the element is referred to (rename: the ones renamed too)"),
                    "added": integer("Lines added"),
                    "removed": integer("Lines removed"),
                    "issues": list("Its problems (none: it was written)", reference("issue"))
                }),
                &["version", "issues"],
                json!([{ "version": "7d2e…", "references": ["domain/entities/OrderDetails/relations/order"], "added": 6, "removed": 0, "issues": [] }]),
            ),
        ),
        "admin_references" => (
            Wrap::Object,
            output(
                "Where the element is referred to",
                json!({ "references": texts("Each place, as a path of names (domain/entities/Orders/relations/customer)") }),
                &["references"],
                json!([{ "references": ["domain/entities/Orders/relations/customer", "infrastructure/mappings/main/entities/Customers"] }]),
            ),
        ),
        "admin_variables" | "admin_variables_set" => (
            Wrap::Object,
            output(
                "The variables of the schema: those its lambdaORM.yaml names and those its .env defines (never their values)",
                json!({ "variables": list("The variables", object("A variable", json!({
                    "name": text("Its name"),
                    "defined": boolean("The .env defines it"),
                    "used": boolean("The lambdaORM.yaml names it"),
                    "usedBy": texts("The sources whose connection names it")
                }), &["name", "defined", "used", "usedBy"])) }),
                &["variables"],
                json!([{ "variables": [{ "name": "NORTHWIND_DB", "defined": true, "used": true, "usedBy": ["main"] }] }]),
            ),
        ),
        "admin_files" => (
            Wrap::Object,
            output(
                "The files under the folder (recursive), and where the data, the code and the model are",
                json!({
                    "roots": object("The folders of the workspace", json!({ "data": text("Its data"), "src": text("Its code"), "model": text("The model of its code") }), &["data", "src", "model"]),
                    "files": list("The files and folders", object("A file", json!({ "path": text("Its path in the workspace"), "dir": boolean("A folder"), "modified": text("When it changed (ISO 8601)") }), &["path", "dir"]))
                }),
                &["roots", "files"],
                json!([{ "roots": { "data": "data", "src": "src", "model": "src/domain" }, "files": [{ "path": "data/export-default.json", "dir": false, "modified": "2026-12-17T10:00:00.000Z" }] }]),
            ),
        ),
        "admin_file_content" => (
            Wrap::Object,
            output(
                "The text of the file",
                json!({ "path": text("Its path"), "text": text("Its text"), "version": text("Its version"), "modified": text("When it changed (ISO 8601)") }),
                &["path", "text", "version"],
                json!([{ "path": "src/domain/model.ts", "text": "export interface Orders { … }", "version": "aa01…", "modified": "2026-12-17T10:00:00.000Z" }]),
            ),
        ),
        "admin_commands" => (
            Wrap::Object,
            output(
                "The commands of the schema",
                json!({
                    "stages": texts("Its stages"),
                    "can": { "type": "object", "description": "By command (fetch, push, migrate, seed, …), whether the credential may run it", "additionalProperties": { "type": "boolean" } },
                    "running": reference("job")
                }),
                &["stages", "can"],
                json!([{ "stages": ["default"], "can": { "fetch": true, "push": false, "export": true } }]),
            ),
        ),
        "admin_command_preview" => (
            Wrap::Object,
            output(
                "What the command would run, and the id to run exactly that (admin_command_run with previewId)",
                json!({
                    "previewId": text("Give it to admin_command_run"),
                    "command": text("The command"),
                    "stage": text("Its stage"),
                    "expiresAt": text("Until when it can be run (ISO 8601)"),
                    "source": text("Only this source"),
                    "entities": texts("Only these entities"),
                    "sentences": list("The sentences it would run, by source", json!({ "type": "object", "properties": { "source": text("The source"), "sentences": list("Its sentences", json!({})) } })),
                    "destructive": list("Those that lose data (push, migrate: run them with allowDestructive)", json!({ "type": "object" })),
                    "version": text("migrate back: the version it goes to"),
                    "migrations": list("migrate back: the migrations undone", json!({ "type": "object" })),
                    "files": list("pull, introspect: the files it would write", json!({})),
                    "rows": { "type": "object", "description": "import, seed: the rows by entity", "additionalProperties": { "type": "integer" } },
                    "data": any("What else the command would do")
                }),
                &["previewId", "command", "stage", "expiresAt"],
                json!([{ "previewId": "b7e2…", "command": "push", "stage": "default", "expiresAt": "2026-12-17T12:45:00.000Z", "sentences": [{ "source": "main", "sentences": ["ALTER TABLE orders ADD COLUMN notes text"] }], "destructive": [] }]),
            ),
        ),
        "admin_command_run" => (Wrap::Object, {
            let mut run = defined(
                "job",
                "The job of the command (ask admin_job for its result); the command version answers at once { version, schema }",
                json!([
                    { "id": "4c1d…", "schema": "northwind", "command": "push", "stage": "default", "status": "running", "credential": "owner", "startedAt": "2026-12-17T12:30:00.000Z" },
                    { "version": "0.1.12", "schema": "northwind" }
                ]),
            );
            run["properties"]["version"] = text("The version of λORM (the command version)");
            // a job, or { version, schema }: neither one's fields required
            if let Some(o) = run.as_object_mut() {
                o.remove("required");
            }
            run
        }),
        "admin_jobs" => (
            Wrap::Key("jobs"),
            output(
                "The jobs of the schema, the newest first and without their result, in jobs (the text content has the list alone)",
                json!({ "jobs": list("The jobs", reference("job")) }),
                &["jobs"],
                json!([{ "jobs": [{ "id": "4c1d…", "schema": "northwind", "command": "export", "stage": "default", "status": "done", "credential": "owner", "startedAt": "2026-12-17T12:30:00.000Z", "finishedAt": "2026-12-17T12:30:02.000Z" }] }]),
            ),
        ),
        "admin_job" => (
            Wrap::Object,
            defined(
                "job",
                "The job, with its result when it ended",
                json!([{ "id": "4c1d…", "schema": "northwind", "command": "push", "stage": "default", "status": "done", "credential": "owner", "startedAt": "2026-12-17T12:30:00.000Z", "finishedAt": "2026-12-17T12:30:01.000Z", "result": [{ "source": "main", "sentence": "ALTER TABLE …" }] }]),
            ),
        ),
        "admin_build" => (
            Wrap::Object,
            output(
                "The code of the domain for the language",
                json!({
                    "language": text("The language"),
                    "base": text("The folder of the code in the workspace"),
                    "files": list("The files", object("A file", json!({
                        "path": text("Its path"), "bytes": integer("Its size"), "written": boolean("It was written in the workspace (write)"), "content": text("Its text")
                    }), &["path", "bytes"]))
                }),
                &["language", "base", "files"],
                json!([{ "language": "node", "base": "src/node/domain", "files": [{ "path": "model.ts", "bytes": 812, "content": "export interface Orders { … }" }] }]),
            ),
        ),
        "admin_structure" => (
            Wrap::Object,
            output(
                "The tables or collections of the sources of the stage, as they are in the databases",
                json!({
                    "stage": text("The stage read"),
                    "source": text("Only this source"),
                    "readAt": text("When they were read (ISO 8601)"),
                    "mappings": list("By mapping, its entities as the databases have them", json!({ "type": "object", "properties": { "name": text("The mapping"), "entities": list("Its tables or collections", json!({ "type": "object" })) } }))
                }),
                &["stage", "mappings", "readAt"],
                json!([{ "stage": "default", "readAt": "2026-12-17T12:30:00.000Z", "mappings": [{ "name": "main", "entities": [{ "name": "Orders", "mapping": "orders", "properties": [{ "name": "id", "mapping": "id", "dbType": "integer" }] }] }] }]),
            ),
        ),
        "admin_sources_check" => (
            Wrap::Object,
            output(
                "Which connections opened",
                json!({ "checks": list("One per source", object("A check", json!({ "source": text("The source"), "ok": boolean("It opened"), "ms": integer("How long it took"), "error": text("Why not") }), &["source", "ok", "ms"])) }),
                &["checks"],
                json!([{ "checks": [{ "source": "main", "ok": true, "ms": 12 }, { "source": "documents", "ok": false, "ms": 10000, "error": "timeout" }] }]),
            ),
        ),
        "admin_connection_test" => (
            Wrap::Object,
            output(
                "Whether the connection opened",
                json!({ "ok": boolean("It opened"), "ms": integer("How long it took"), "dialect": text("The dialect"), "error": text("Why not"), "note": text("What else to know (a variable only in the .env, …)") }),
                &["ok", "ms", "dialect"],
                json!([{ "ok": true, "ms": 8, "dialect": "PostgreSQL" }, { "ok": false, "ms": 0, "dialect": "MySQL", "error": "connection refused" }]),
            ),
        ),
        "admin_validate" => (
            Wrap::Object,
            output(
                "Whether the lambdaORM.yaml is valid",
                json!({ "valid": boolean("It has no errors"), "issues": list("Its problems", reference("issue")) }),
                &["valid", "issues"],
                json!([{ "valid": true, "issues": [] }, { "valid": false, "issues": [{ "severity": "error", "message": "mapping values are not allowed here", "line": 4, "column": 12 }] }]),
            ),
        ),
        "admin_expressions" => (
            Wrap::Object,
            output(
                "The language of the expressions",
                json!({
                    "functions": list("Its functions", object("A function", json!({
                        "name": text("Its name"), "description": text("What it does"), "returnType": text("What it returns"),
                        "params": list("Its parameters", object("A parameter", json!({ "name": text("Its name"), "type": text("Its type"), "multiple": boolean("It takes several") }), &["name", "type"]))
                    }), &["name", "params", "returnType"])),
                    "operators": list("Its operators, in the same shape as the functions", json!({ "type": "object" })),
                    "constants": texts("Its constants"),
                    "contexts": { "type": "object", "description": "By context (stageSource, …), the variables an expression there may use", "additionalProperties": { "type": "array", "items": { "type": "object", "properties": { "name": text("Its name"), "type": text("Its type"), "description": text("What it is") } } } }
                }),
                &["functions", "operators", "constants", "contexts"],
                json!([{ "functions": [{ "name": "upper", "params": [{ "name": "value", "type": "string" }], "returnType": "string" }], "operators": [{ "name": "==", "params": [{ "name": "a", "type": "any" }, { "name": "b", "type": "any" }], "returnType": "boolean" }], "constants": ["true", "false", "null"], "contexts": { "stageSource": [{ "name": "entity", "type": "string", "description": "the entity of the sentence (Products)" }] } }]),
            ),
        ),
        "admin_expression_check" => (
            Wrap::Object,
            output(
                "Whether the expression is right",
                json!({ "valid": boolean("It parses and uses only the variables of its context"), "variables": texts("The variables it uses"), "unknown": texts("Those its context doesn't have"), "error": text("Why it doesn't parse") }),
                &["valid", "variables", "unknown"],
                json!([{ "valid": true, "variables": ["entity"], "unknown": [] }, { "valid": false, "variables": ["table"], "unknown": ["table"] }]),
            ),
        ),
        _ => return None,
    };
    Some(Output { wrap, schema })
}

/// The outputs of the tools of work of the MCP of a schema (work_tools.rs): the ones that answer as a tool of
/// management answer as it
#[allow(clippy::too_many_lines)]
pub fn work_tool(name: &str) -> Option<Output> {
    let same = |admin: &str, description: &str| {
        admin_tool(admin).map(|mut o| {
            o.schema["description"] = Value::from(description);
            o
        })
    };
    let item = || {
        json!({
            "id": text("Its id"),
            "schema": text("The schema"),
            "kind": { "type": "string", "enum": ["folder", "query", "diagram", "panel", "performanceTest"], "description": "folder, query (a script is a query in mode script), diagram, panel or performanceTest" },
            "name": text("Its name"),
            "parentId": text("The id of its folder (none: at the top)"),
            "description": text("What it is"),
            "version": text("Its version: give it to workbench_save to change it"),
            "createdAt": text("When it was created (ISO 8601)"),
            "updatedAt": text("When it was last changed (ISO 8601)")
        })
    };
    let (wrap, schema) = match name {
        "docs_search" => (
            Wrap::Object,
            output(
                "The pages that best match, the best first",
                json!({
                    "results": list("The pages", object("A page", json!({
                        "uri": text("Its URI: read it with docs_read"),
                        "title": text("Its title"),
                        "description": text("What it is about"),
                        "score": number("How well it matches"),
                        "snippets": texts("The lines where the words are")
                    }), &["uri", "title", "snippets"])),
                    "total": integer("How many pages match")
                }),
                &["results", "total"],
                json!([{ "results": [{ "uri": "lambdaorm://docs/schema/SchemaDefinition", "title": "Definition", "description": "This page is the reference of the schema file (lambdaORM.yaml):", "score": 61.2, "snippets": ["#### Target relation", "| target    | Name of the inverse relation created in the related entity. | | |"] }], "total": 14 }]),
            ),
        ),
        "docs_read" => (
            Wrap::Object,
            output(
                "One page of the documentation",
                json!({ "uri": text("Its URI"), "title": text("Its title"), "mimeType": text("text/markdown"), "text": text("The page (Markdown)") }),
                &["uri", "title", "text"],
                json!([{ "uri": "lambdaorm://guide/work", "title": "Working on a schema through its MCP", "mimeType": "text/markdown", "text": "# Working on a schema through its MCP\n…" }]),
            ),
        ),
        "workbench_list" => {
            let mut fields = item();
            fields["folder"] = text("The path of its folder: CRM/Presales (empty: the top)");
            fields["mode"] = text("A query: query or script");
            (
                Wrap::Object,
                output(
                    "The items of the workbench of the schema, without their content",
                    json!({
                        "version": text("The version of the whole workbench"),
                        "items": list("The items", object("An item", fields, &["id", "kind", "name", "folder"])),
                        "problems": list("Files of the workbench that couldn't be read", object("A problem", json!({ "file": text("The file"), "message": text("What is wrong") }), &[]))
                    }),
                    &["version", "items"],
                    json!([{ "version": "9a1f…", "items": [
                        { "id": "f1", "kind": "folder", "name": "Presales", "folder": "CRM", "parentId": "f0" },
                        { "id": "89061a42", "kind": "diagram", "name": "Presales", "folder": "CRM/Presales", "parentId": "f1", "description": "Leads, opportunities, activities and quotes", "version": "1c2d…" },
                        { "id": "q1", "kind": "query", "mode": "script", "name": "Count countries", "folder": "", "version": "4e5f…" }
                    ] }]),
                ),
            )
        }
        "workbench_get" => {
            let mut fields = item();
            for (key, field) in [
                ("mode", text("A query: query or script")),
                ("query", text("A query: the λORM query")),
                ("script", text("A query in mode script: the 3xpr script")),
                ("data", text("A query: the values of its variables (a JSON text)")),
                ("options", text("A query: its options (a JSON text)")),
                (
                    "wizard",
                    object("A query: the state of the query wizard that wrote it", json!({}), &[]),
                ),
                ("entities", texts("A diagram: its entities (boxes)")),
                (
                    "positions",
                    object(
                        "A diagram: where each box was left, by entity ({ x, y })",
                        json!({}),
                        &[],
                    ),
                ),
                (
                    "bends",
                    object("A diagram: the bends of the lines moved by hand", json!({}), &[]),
                ),
                ("compact", boolean("A diagram: compact boxes")),
                ("detail", text("A diagram: all, keys, pk or name")),
                (
                    "relationNames",
                    boolean("A diagram: the names of the relations on their lines"),
                ),
                ("descriptions", boolean("A diagram: the descriptions on hover")),
                (
                    "hiddenFields",
                    object("A diagram: the fields each box hides, by entity", json!({}), &[]),
                ),
                ("stage", text("A diagram of a stage: the stage")),
                ("stageView", text("A diagram of a stage: how it is shown")),
                (
                    "cards",
                    list(
                        "A panel: its cards",
                        object(
                            "A card",
                            json!({ "id": text("Its id"), "title": text("Its title"), "query": text("Its query"), "data": text("Its variables (a JSON text)"), "form": text("number, table, bar, line, pie…"), "label": text("The column of its labels"), "at": object("Its place in the page of 12 columns", json!({}), &[]), "refresh": integer("Its own seconds between two refreshes") }),
                            &["id", "query"],
                        ),
                    ),
                ),
                (
                    "variables",
                    list(
                        "A panel: its filters",
                        object("A filter: name, type, value…", json!({}), &[]),
                    ),
                ),
                ("refresh", integer("A panel: seconds between two refreshes")),
                ("definition", text("A performance test: its text, a YAML")),
            ] {
                fields[key] = field;
            }
            (
                Wrap::Object,
                output(
                    "One item of the workbench, whole",
                    fields,
                    &["id", "schema", "kind", "name"],
                    json!([
                        { "id": "89061a42", "schema": "acme", "kind": "diagram", "name": "Presales", "parentId": "f1", "entities": ["Leads", "Opportunities", "Quotes"], "detail": "keys", "relationNames": true, "version": "1c2d…" },
                        { "id": "q1", "schema": "acme", "kind": "query", "name": "Countries by text", "mode": "query", "query": "Countries.filter(p => startsWith(p.name, text))", "script": "", "data": "{ \"text\": \"A\" }", "options": "{}", "version": "4e5f…" }
                    ]),
                ),
            )
        }
        "workbench_save" => (
            Wrap::Object,
            output(
                "The items saved (with the folders created for them) and their new versions; the IDE shows them",
                json!({ "items": list("The items saved", object("An item saved", json!({ "id": text("Its id"), "version": text("Its new version") }), &["id"])) }),
                &["items"],
                json!([{ "items": [{ "id": "f9", "version": "" }, { "id": "d3", "version": "7a8b…" }] }]),
            ),
        ),
        "workbench_remove" => (
            Wrap::Object,
            output(
                "The items removed (a folder with what it held)",
                json!({ "removed": texts("Their ids") }),
                &["removed"],
                json!([{ "removed": ["d3"] }]),
            ),
        ),
        "model_get" => {
            return same(
                "admin_schema_get",
                "The lambdaORM.yaml of the schema as it is written, and its version",
            );
        }
        "model_patch" => {
            return same(
                "admin_schema_patch",
                "The change applied to the lambdaORM.yaml; the schema reloaded",
            );
        }
        "model_references" => {
            return same(
                "admin_references",
                "Where the element is referred to in the lambdaORM.yaml",
            );
        }
        "model_validate" => {
            return same(
                "admin_validate",
                "The problems of the lambdaORM.yaml (none: it is valid)",
            );
        }
        "model_history" => (
            Wrap::Object,
            output(
                "The changes of the schema, the newest first",
                json!({
                    "items": list("The changes", object("A change", json!({
                        "id": text("Its id (a ULID: by time); the cursor of the next page"),
                        "time": text("When (ISO 8601)"),
                        "schema": text("The schema"),
                        "actor": object("Who: its credential, and what its context says of it", json!({ "credential": text("The credential") }), &[]),
                        "kind": text("schema.patch, schema.write, schema.file, env.set, …"),
                        "target": text("What changed: domain/entities/Orders"),
                        "op": text("set, add, remove, rename"),
                        "before": any("What it was"),
                        "after": any("What it is"),
                        "diff": any("The difference"),
                        "result": text("ok"),
                        "version": any("The versions")
                    }), &["id", "time", "kind"])),
                    "nextCursor": text("The cursor of the next page (none: no more)")
                }),
                &["items"],
                json!([{ "items": [{ "id": "01KCQ…", "time": "2026-12-17T10:00:00Z", "schema": "acme", "actor": { "credential": "claude" }, "kind": "schema.patch", "target": "domain/entities/Orders/properties", "op": "add", "after": { "name": "notes", "type": "string" }, "result": "ok" }] }]),
            ),
        ),
        "model_agents_view" => (
            Wrap::Object,
            output(
                "Whether the view was added; when it was, the change as model_patch gives it",
                json!({
                    "added": { "type": "boolean", "description": "false: the schema has a view agents already, kept as it is" },
                    "message": text("Why nothing was added"),
                    "version": text("The version of the lambdaORM.yaml after the change"),
                    "removed": integer("Lines removed (0)")
                }),
                &["added"],
                json!([{ "added": true, "version": "9f2c…", "references": [], "removed": 0, "issues": [] }, { "added": false, "message": "the schema has a view agents already: kept as it is" }]),
            ),
        ),
        "model_review" => (
            Wrap::Object,
            output(
                "The findings of the domain, the worse first",
                json!({
                    "summary": object("How many of each severity", json!({ "error": integer("Errors"), "warning": integer("Warnings"), "info": integer("Infos") }), &["error", "warning", "info"]),
                    "findings": list("The findings", object("A finding", json!({
                        "severity": { "type": "string", "enum": ["error", "warning", "info"], "description": "error: it is wrong; warning: likely wrong; info: worth a look" },
                        "rule": text("What was checked: relationEntity, relationFrom, relationTo, unknownEnum, primaryKey, emptyEnum, entityDescription, propertyDescription, stringLength, inverseRelation, unusedEnum, piiUnmarked"),
                        "at": texts("Where, as a path of names (model_patch, model_references)"),
                        "message": text("What was found")
                    }), &["severity", "rule", "at", "message"]))
                }),
                &["summary", "findings"],
                json!([{ "summary": { "error": 1, "warning": 0, "info": 1 }, "findings": [
                    { "severity": "error", "rule": "relationTo", "at": ["domain", "entities", "Orders", "relations", "customer"], "message": "Orders.customer: to code is not a property of Customers" },
                    { "severity": "info", "rule": "entityDescription", "at": ["domain", "entities", "Lines"], "message": "Lines has no description" }
                ] }]),
            ),
        ),
        "project_list" => (
            Wrap::Object,
            output(
                "The projects of the application",
                json!({ "projects": list("The projects", object("A project", json!({ "name": text("Its name"), "file": text("Its file in the workspace"), "inline": boolean("It is written in the lambdaORM.yaml") }), &["name", "inline"])) }),
                &["projects"],
                json!([{ "projects": [{ "name": "base", "file": "projects/base.yaml", "inline": false }] }]),
            ),
        ),
        "project_get" => (
            Wrap::Object,
            output(
                "The file of a project as it is written",
                json!({ "name": text("The project"), "file": text("Its file"), "text": text("Its YAML"), "version": text("Its version") }),
                &["name", "file", "text", "version"],
                json!([{ "name": "base", "file": "projects/base.yaml", "text": "name: base\ncontent:\n  - name: fullname\n    type: dialectFunction\n", "version": "5b6c…" }]),
            ),
        ),
        "project_create" => (
            Wrap::Object,
            output(
                "The project created",
                json!({ "name": text("Its name"), "file": text("Its file"), "version": text("Its version") }),
                &["name", "file", "version"],
                json!([{ "name": "crm", "file": "projects/crm.yaml", "version": "0a1b…" }]),
            ),
        ),
        "project_element_save" | "project_element_rename" | "project_element_remove" => (
            Wrap::Object,
            output(
                "The project changed",
                json!({
                    "project": text("The project"),
                    "file": text("Its file"),
                    "version": text("Its new version"),
                    "element": text("The element (rename, remove)"),
                    "called": text("rename: the new name in the calls of its tests"),
                    "tests": list("The results of the tests of a function saved or renamed", object("A result", json!({}), &[]))
                }),
                &["project", "file", "version"],
                json!([{ "project": "crm", "file": "projects/crm.yaml", "version": "2c3d…" }]),
            ),
        ),
        "project_function_test" => (
            Wrap::Key("results"),
            output(
                "The results of the tests, by function and dialect (the text content has the list alone)",
                json!({ "results": list("The results", object("The tests of a function in a dialect", json!({
                    "function": text("The function (project.name)"),
                    "dialect": text("The dialect (3xpr for an expression function)"),
                    "passed": boolean("Every test passed"),
                    "date": text("When (ISO 8601)"),
                    "error": text("Why it failed"),
                    "tests": list("Each test", object("A test", json!({ "name": text("Its name"), "passed": boolean("It passed"), "result": any("What it gave"), "error": text("Why it failed") }), &["name", "passed"]))
                }), &["function", "dialect", "passed", "tests"])) }),
                &["results"],
                json!([{ "results": [{ "function": "base.distance", "dialect": "3xpr", "passed": true, "date": "2026-12-17T10:00:00Z", "tests": [{ "name": "first", "passed": true, "result": 10044.94 }] }] }]),
            ),
        ),
        "command_list" => {
            return same(
                "admin_commands",
                "The commands on the databases of the schema, its stages and which the credential may run",
            );
        }
        "command_preview" => {
            return same(
                "admin_command_preview",
                "What the command would run, and the previewId to run it",
            );
        }
        "command_run" => return same("admin_command_run", "The job of the command (follow it with job_get)"),
        "job_list" => {
            return same(
                "admin_jobs",
                "The jobs of the schema (the text content has the list alone)",
            );
        }
        "job_get" => return same("admin_job", "A job of a command, with its result when it ended"),
        "export_storages" => (
            Wrap::Object,
            output(
                "The storages the files of a query can go to",
                json!({ "storages": list("Each one", object("A storage", json!({
                    "name": text("Its name"), "type": text("file, ftp or s3"), "description": { "type": ["string", "null"], "description": "What it is" }, "paths": texts("The names of its paths"),
                    "encryption": { "type": ["object", "null"], "description": "{ encrypts, required, default } (null: what it keeps isn't encrypted)" }, "pathEncryption": { "type": "object", "description": "The same, of each path" },
                    "compression": { "type": ["object", "null"], "description": "{ algorithm, level }" }, "pathCompression": { "type": "object", "description": "The same, of each path" }
                }), &["name", "type", "paths"])) }),
                &["storages"],
                json!([{ "storages": [{ "name": "archive", "type": "s3", "description": null, "paths": ["daily"], "encryption": null, "pathEncryption": { "daily": null }, "compression": { "algorithm": "gzip", "level": 1 }, "pathCompression": { "daily": { "algorithm": "gzip", "level": 1 } } }] }]),
            ),
        ),
        "export_query" => (
            Wrap::Object,
            output(
                "What the query left in the storage",
                json!({
                    "place": text("Where its files are: storage, path, folder and schema"), "files": texts("Their names, in order"), "rows": integer("How many rows they have"),
                    "bytes": integer("What they take, compressed"), "stopped": boolean("It was stopped before its end"),
                    "compression": { "type": "object", "description": "{ algorithm, level }" }, "encrypted": boolean("They are opened with age and a private key"), "elapsedMs": integer("How long it took (ms)")
                }),
                &[
                    "place",
                    "files",
                    "rows",
                    "bytes",
                    "stopped",
                    "compression",
                    "encrypted",
                    "elapsedMs",
                ],
                json!([{ "place": "archive/daily/shop/exports", "files": ["Orders-1a2b3c4d_1.jsonl.gz", "Orders-1a2b3c4d_2.jsonl.gz"], "rows": 150_000, "bytes": 8_040_884, "stopped": false, "compression": { "algorithm": "gzip", "level": 1 }, "encrypted": false, "elapsedMs": 412 }]),
            ),
        ),
        "backup_list" => (
            Wrap::Object,
            output(
                "The backups of the source and its restores",
                json!({
                    "source": text("The source"),
                    "destination": { "type": ["object", "null"], "description": "Where its backups go: { type, place, encryption: { encrypts, required, default }, compression: { algorithm, level } } (null: the source doesn't say it; encryption null: they are neither encrypted nor signed)" },
                    "backups": list("The last one first", backup_status()),
                    "restores": list("The restores in this source this gateway remembers", backup_status())
                }),
                &["source", "destination", "backups", "restores"],
                json!([{ "source": "main", "destination": { "type": "s3", "place": "s3://backups/shop", "encryption": { "encrypts": true, "required": false, "default": true }, "compression": { "algorithm": "zstd", "level": 3 } }, "backups": [backup_example()], "restores": [] }]),
            ),
        ),
        "backup_delete" => (
            Wrap::Object,
            output(
                "The backup deleted",
                json!({ "id": text("Its id"), "source": text("Its source"), "deleted": boolean("It is no longer there") }),
                &["id", "source", "deleted"],
                json!([{ "id": "20261228T101500Z-1a2b3c4d", "source": "main", "deleted": true }]),
            ),
        ),
        "stage_backup_list" => (
            Wrap::Object,
            output(
                "The backups of the stage",
                json!({ "stage": text("The stage"), "encryption": { "type": ["object", "null"], "description": "{ encrypts, required, default }: whether all its sources can be encrypted, whether one has to, and whether they are when nobody says it (null: none says it)" }, "compression": { "type": ["object", "null"], "description": "{ algorithm, level } of all its sources (null: they aren't the same)" }, "backups": list("The last one first", stage_backup_status()) }),
                &["stage", "encryption", "compression", "backups"],
                json!([{ "stage": "default", "encryption": null, "compression": { "algorithm": "gzip", "level": 1 }, "backups": [stage_backup_example()] }]),
            ),
        ),
        "stage_backup_delete" => (
            Wrap::Object,
            output(
                "The backup deleted",
                json!({ "id": text("Its id"), "stage": text("Its stage"), "deleted": boolean("It is no longer there") }),
                &["id", "stage", "deleted"],
                json!([{ "id": "20261228T101500Z-1a2b3c4d", "stage": "default", "deleted": true }]),
            ),
        ),
        "stage_backup_get"
        | "stage_backup_start"
        | "stage_backup_stop"
        | "stage_backup_resume"
        | "stage_backup_cancel" => {
            let mut status = stage_backup_status();
            status["description"] = Value::from("How the backup of the stage goes");
            status["examples"] = json!([stage_backup_example()]);
            (Wrap::Object, status)
        }
        "backup_get" | "backup_start" | "backup_stop" | "backup_resume" | "backup_cancel" | "backup_restore" => {
            let mut status = backup_status();
            status["description"] = Value::from("How the backup or the restore goes");
            status["examples"] = json!([backup_example()]);
            (Wrap::Object, status)
        }
        _ => return None,
    };
    Some(Output { wrap, schema })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Enough of JSON Schema to check the examples of the output schemas: type, properties, required, items, enum,
    /// anyOf, allOf, additionalProperties (a schema) and $ref to #/$defs
    pub(crate) fn conforms(root: &Value, schema: &Value, value: &Value, at: &str) -> Result<(), String> {
        if let Some(r) = schema.get("$ref").and_then(Value::as_str) {
            let name = r.strip_prefix("#/$defs/").ok_or_else(|| format!("{at}: $ref {r}"))?;
            let target = root
                .get("$defs")
                .and_then(|d| d.get(name))
                .ok_or_else(|| format!("{at}: no $defs/{name}"))?;
            return conforms(root, target, value, at);
        }
        if let Some(kind) = schema.get("type") {
            let kinds: Vec<&str> = match kind {
                Value::String(k) => vec![k.as_str()],
                Value::Array(ks) => ks.iter().filter_map(Value::as_str).collect(),
                _ => vec![],
            };
            let is = |k: &str| match k {
                "object" => value.is_object(),
                "array" => value.is_array(),
                "string" => value.is_string(),
                "integer" => value.is_i64() || value.is_u64(),
                "number" => value.is_number(),
                "boolean" => value.is_boolean(),
                "null" => value.is_null(),
                _ => false,
            };
            if !kinds.iter().any(|k| is(k)) {
                return Err(format!("{at}: {value} is not {kinds:?}"));
            }
        }
        if let Some(options) = schema.get("enum").and_then(Value::as_array)
            && !options.contains(value)
        {
            return Err(format!("{at}: {value} not in the enum"));
        }
        for part in schema.get("allOf").and_then(Value::as_array).into_iter().flatten() {
            conforms(root, part, value, at)?;
        }
        if let Some(choices) = schema.get("anyOf").and_then(Value::as_array) {
            let errors: Vec<String> = choices
                .iter()
                .filter_map(|c| conforms(root, c, value, at).err())
                .collect();
            if errors.len() == choices.len() {
                return Err(format!("{at}: none of anyOf ({})", errors.join(" | ")));
            }
        }
        if let Value::Object(object) = value {
            for key in schema.get("required").and_then(Value::as_array).into_iter().flatten() {
                let key = key.as_str().unwrap_or_default();
                if !object.contains_key(key) {
                    return Err(format!("{at}: lacks {key}"));
                }
            }
            let properties = schema.get("properties").and_then(Value::as_object);
            for (key, item) in object {
                match properties.and_then(|p| p.get(key)) {
                    Some(property) => conforms(root, property, item, &format!("{at}.{key}"))?,
                    None => {
                        if let Some(rest) = schema.get("additionalProperties").filter(|r| r.is_object()) {
                            conforms(root, rest, item, &format!("{at}.{key}"))?;
                        }
                    }
                }
            }
        }
        if let (Value::Array(items), Some(item_schema)) = (value, schema.get("items")) {
            for (i, item) in items.iter().enumerate() {
                conforms(root, item_schema, item, &format!("{at}[{i}]"))?;
            }
        }
        Ok(())
    }

    /// An output schema as MCP wants it: an object, described, never closed, with examples that fit it
    pub(crate) fn check(name: &str, output: &Output) {
        let schema = &output.schema;
        assert_eq!(schema["type"], "object", "{name}: an output schema is an object");
        assert!(
            schema["description"].as_str().is_some_and(|d| !d.is_empty()),
            "{name}: no description"
        );
        assert!(
            !schema.to_string().contains("\"additionalProperties\":false"),
            "{name}: closed"
        );
        // flat, so that any client reads every field: properties in sight, no references nor combinations
        assert!(
            schema["properties"].as_object().is_some_and(|p| !p.is_empty()),
            "{name}: no properties"
        );
        for word in ["$ref", "$defs", "anyOf", "allOf", "oneOf"] {
            assert!(!schema.to_string().contains(&format!("\"{word}\"")), "{name}: {word}");
        }
        let examples = schema["examples"]
            .as_array()
            .unwrap_or_else(|| panic!("{name}: no examples"));
        assert!(!examples.is_empty(), "{name}: no examples");
        for example in examples {
            conforms(schema, schema, example, name).unwrap_or_else(|e| panic!("{e}"));
        }
    }

    #[test]
    fn the_check_refuses_what_doesnt_fit() {
        let output = schema_tool("transaction_commit").unwrap();
        assert!(conforms(&output.schema, &output.schema, &json!({ "id": "x" }), "t").is_err());
        assert!(
            conforms(
                &output.schema,
                &output.schema,
                &json!({ "id": 1, "committed": true }),
                "t"
            )
            .is_err()
        );
        let output = schema_tool("schema_stages").unwrap();
        assert!(
            conforms(
                &output.schema,
                &output.schema,
                &json!({ "stages": [{ "sources": [] }] }),
                "t"
            )
            .is_err()
        );
    }

    #[test]
    fn values_become_objects() {
        assert_eq!(
            structured(Wrap::Rows("row"), json!([{ "a": 1 }])),
            json!({ "rows": [{ "a": 1 }] })
        );
        assert_eq!(structured(Wrap::Rows("row"), json!(3)), json!({ "row": 3 }));
        assert_eq!(
            structured(Wrap::Rows("row"), json!({ "id": 7 })),
            json!({ "row": { "id": 7 } })
        );
        assert_eq!(structured(Wrap::Rows("value"), Value::Null), json!({ "value": null }));
        let cut = json!({ "rows": [1], "truncated": true, "returned": 1, "total": 2, "hint": "h" });
        assert_eq!(structured(Wrap::Rows("row"), cut.clone()), cut);
        assert_eq!(structured(Wrap::Key("fields"), json!([])), json!({ "fields": [] }));
        assert_eq!(
            structured(Wrap::Key("entities"), json!({ "name": "A" })),
            json!({ "name": "A" })
        );
        assert_eq!(structured(Wrap::Object, json!({ "v": 1 })), json!({ "v": 1 }));
    }

    #[test]
    fn what_the_gateway_answers_fits_the_schemas() {
        // answers as the gateway gives them (2026-12-17), wrapped as structuredContent
        let answers = [
            (
                "gateway_ping",
                json!({ "message": "pong", "time": "2026-12-17T12:40:34.946Z" }),
            ),
            (
                "orm_model",
                json!([{ "name": "code", "type": "string", "required": true }]),
            ),
            ("orm_parameters", json!([{ "name": "text", "type": "string" }])),
            ("orm_execute", json!([{ "code": "ALL" }])),
            ("orm_execute", json!(1)),
            ("schema_views", json!(["default.owner", "catalog.admin"])),
            ("stage_exists", json!({ "exists": false })),
            ("schema_typings", json!("export interface A {}")),
            (
                "schema_entities",
                json!({ "name": "Currencies", "properties": [{ "name": "code", "type": "string", "required": true }], "primaryKey": ["code"], "hadDefaults": true }),
            ),
            ("schema_entities", json!([{ "name": "Currencies", "properties": [] }])),
            (
                "schema_mappings",
                json!({ "name": "Currencies", "mapping": "cmn_currencies", "properties": [{ "name": "code", "type": "string", "mapping": "code", "dbType": "char(3)" }] }),
            ),
            (
                "schema_stages",
                json!({ "name": "ddl", "sources": [{ "name": "commonOwner", "condition": "entity.in([\"Countries\"])" }, { "name": "iotLocationOwner" }] }),
            ),
            (
                "gateway_whoami",
                json!({ "name": "claude", "permissions": ["read"], "schema": "acme", "scripts": true, "view": "default", "views": ["default"], "stage": "default", "stages": ["default", "ddl"], "roles": ["acme.default"], "access": { "*": { "read": true, "write": true } } }),
            ),
        ];
        for (name, value) in answers {
            let output = schema_tool(name).unwrap();
            let content = structured(output.wrap, value);
            conforms(&output.schema, &output.schema, &content, name).unwrap_or_else(|e| panic!("{e}"));
        }
    }

    #[test]
    fn a_named_query_describes_its_rows() {
        let model = json!([
            { "name": "name", "type": "string", "required": true },
            { "name": "country", "type": "Countries", "children": [{ "name": "code", "type": "string", "required": true }] },
            { "name": "locations", "type": "Locations[]", "children": [{ "name": "id", "type": "string" }] }
        ]);
        let output = named_query(&model);
        check("query", &output);
        let row = &output.schema["properties"]["rows"]["items"]["properties"];
        assert_eq!(row["country"]["properties"]["code"]["type"], json!(["string", "null"]));
        assert_eq!(
            row["locations"]["items"]["properties"]["id"]["type"],
            json!(["string", "null"])
        );
        let content = structured(
            output.wrap,
            json!([{ "name": "Ana", "country": { "code": "ESP" }, "locations": [{ "id": "x" }] }]),
        );
        conforms(&output.schema, &output.schema, &content, "query").unwrap();
    }
}
