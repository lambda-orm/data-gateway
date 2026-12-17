//! The examples of the tools of the MCPs (that of a schema and that of the administration): requests a client offers to
//! fill in, each with its name and what it shows. They go in the input schema of each tool twice: `examples` (JSON Schema:
//! the requests only, each a valid instance) and `x-examples` (`[{ name, description, request }]`, what a person picks
//! from). They name the entities and fields of the schema they are listed for; nothing in the gateway relies on them.

use serde_json::{Map, Value, json};

/// One example of a tool: its name, what it shows and its request (the arguments of tools/call)
pub struct Example {
    pub name: String,
    pub description: String,
    pub request: Value,
}

fn example(name: &str, description: impl Into<String>, request: Value) -> Example {
    Example {
        name: name.into(),
        description: description.into(),
        request,
    }
}

/// Puts the examples in an input schema: `examples` (the requests) and `x-examples` (with their names)
pub fn attach(input: &mut Value, examples: Vec<Example>) {
    if examples.is_empty() {
        return;
    }
    input["examples"] = Value::Array(examples.iter().map(|e| e.request.clone()).collect());
    input["x-examples"] = Value::Array(
        examples
            .into_iter()
            .map(|e| json!({ "name": e.name, "description": e.description, "request": e.request }))
            .collect(),
    );
}

/// What the examples of a schema name: an entity of its domain, its key, a text field, a relation and its target, an enum
#[derive(Default, Clone)]
pub struct DomainHint {
    pub entity: String,
    pub key: String,
    pub text: String,
    pub relation: Option<(String, String)>,
    pub enumeration: Option<String>,
}

impl DomainHint {
    /// From the domain as the schema gives it (entities with properties, primaryKey, relations; enums): its first entity
    /// that isn't abstract, or none when it has none
    pub fn of(domain: &Value) -> Option<Self> {
        let entity = domain.get("entities")?.as_array()?.iter().find(|e| {
            e.get("abstract") != Some(&Value::Bool(true)) && e.get("name").and_then(Value::as_str).is_some()
        })?;
        let name = entity["name"].as_str()?.to_owned();
        let properties = entity
            .get("properties")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let key = entity
            .get("primaryKey")
            .and_then(Value::as_array)
            .and_then(|k| k.first())
            .and_then(Value::as_str)
            .or_else(|| properties.first().and_then(|p| p["name"].as_str()))
            .unwrap_or("id")
            .to_owned();
        // a text field of its own (not inherited, not its key), else its key
        let text = properties
            .iter()
            .find(|p| p["type"] == "string" && p.get("inheritedFrom").is_none() && p["name"] != key.as_str())
            .and_then(|p| p["name"].as_str())
            .unwrap_or(&key)
            .to_owned();
        let relation = entity.get("relations").and_then(Value::as_array).and_then(|rs| {
            rs.iter()
                .find_map(|r| Some((r["name"].as_str()?.to_owned(), r["entity"].as_str()?.to_owned())))
        });
        let enumeration = domain
            .get("enums")
            .and_then(Value::as_array)
            .and_then(|es| es.iter().find_map(|e| e["name"].as_str().map(str::to_owned)));
        Some(Self {
            entity: name,
            key,
            text,
            relation,
            enumeration,
        })
    }

    fn fields(&self) -> String {
        if self.text == self.key {
            format!("{{ {k}: p.{k} }}", k = self.key)
        } else {
            format!("{{ {k}: p.{k}, {t}: p.{t} }}", k = self.key, t = self.text)
        }
    }
}

/// The examples of a tool of the MCP of a schema
pub fn schema_examples(tool: &str, hint: Option<&DomainHint>, can_write: bool) -> Vec<Example> {
    let none = || vec![example("No arguments", "It takes none", json!({}))];
    let Some(h) = hint else {
        return match tool {
            "orm_execute"
            | "orm_execute_script"
            | "orm_plan"
            | "orm_metadata"
            | "orm_model"
            | "orm_parameters"
            | "orm_constraints"
            | "orm_call"
            | "transaction_commit"
            | "transaction_rollback"
            | "schema_search"
            | "schema_describe"
            | "stage_exists"
            | "stage_export"
            | "stage_import" => Vec::new(),
            _ => none(),
        };
    };
    let e = &h.entity;
    let page = format!("{e}.page(1, 10)");
    let count = format!("{e}.map(p => {{ count: count(1) }})");
    let fields = format!("{e}.map(p => {}).sort(p => p.{}).page(1, 10)", h.fields(), h.text);
    let filtered = format!("{e}.filter(p => startsWith(p.{}, text)).page(1, 10)", h.text);
    let included = h
        .relation
        .as_ref()
        .map(|(r, _)| format!("{e}.include(p => p.{r}).page(1, 5)"));
    let stage = |verb: &str| {
        vec![example(
            "Stage default",
            format!("{verb} the stage default"),
            json!({ "stage": "default" }),
        )]
    };
    match tool {
        "orm_execute" => {
            let mut out = vec![
                example(
                    "First page",
                    format!("The first 10 rows of {e}"),
                    json!({ "query": page }),
                ),
                example("Count", format!("How many rows {e} has"), json!({ "query": count })),
                example(
                    "Some fields, sorted",
                    format!("{} of {e}, sorted by {}", h.fields(), h.text),
                    json!({ "query": fields }),
                ),
                example(
                    "Filter with a parameter",
                    format!("The rows of {e} whose {} starts with a text given in data", h.text),
                    json!({ "query": filtered, "data": { "text": "A" } }),
                ),
            ];
            if let (Some(q), Some((r, target))) = (&included, &h.relation) {
                out.push(example(
                    "With a relation",
                    format!("{e} with its {r} ({target})"),
                    json!({ "query": q }),
                ));
            }
            if can_write {
                out.push(example(
                    "Read in a transaction",
                    "A query inside an interactive transaction (the id transaction_begin gave): it sees what the transaction wrote",
                    json!({ "query": page, "transaction": "<the id of transaction_begin>" }),
                ));
            }
            out
        }
        "orm_execute_script" => vec![
            example(
                "One query",
                format!("A script that runs a query of {e}"),
                json!({ "script": format!("orm.execute(\"{page}\")") }),
            ),
            example(
                "A query with data",
                "Its variables (data) given to the query",
                json!({ "script": format!("orm.execute(\"{filtered}\", {{ text: text }})"), "data": { "text": "A" } }),
            ),
        ],
        "orm_call" => vec![
            example(
                "By name",
                "A procedure the schema declares, its parameters by name (replace both with one of the schema)",
                json!({ "name": "<procedure>", "parameters": { "id": 1 } }),
            ),
            example(
                "In order",
                "Its parameters in the order the schema declares them",
                json!({ "name": "<procedure>", "parameters": [1] }),
            ),
        ],
        "transaction_begin" => vec![
            example("Default", "In the stage and view it works with", json!({})),
            example("A stage", "In the stage default", json!({ "stage": "default" })),
        ],
        "transaction_commit" | "transaction_rollback" => vec![example(
            "A transaction",
            "The id transaction_begin gave",
            json!({ "id": "<the id of transaction_begin>" }),
        )],
        "orm_plan" => vec![
            example(
                "A page",
                format!("The sentences of a page of {e}"),
                json!({ "query": page }),
            ),
            example(
                "A filter",
                "The sentences of a query with a parameter (it isn't run: no data needed)",
                json!({ "query": filtered }),
            ),
            example("Count", "The sentences of an aggregate", json!({ "query": count })),
        ],
        "orm_metadata" => {
            let mut out = vec![example(
                "A page",
                format!("The metadata of a page of {e}"),
                json!({ "query": page }),
            )];
            if let Some(q) = &included {
                out.push(example(
                    "With a relation",
                    "The metadata of a query with an include: one sentence each",
                    json!({ "query": q }),
                ));
            }
            out
        }
        "orm_model" => vec![
            example(
                "Some fields",
                "The fields (and types) a map returns",
                json!({ "query": fields }),
            ),
            example("Count", "The fields of an aggregate", json!({ "query": count })),
            example("Every field", format!("The fields of {e}"), json!({ "query": page })),
        ],
        "orm_parameters" => vec![
            example(
                "A parameter",
                "The parameters (variables) a query needs",
                json!({ "query": filtered }),
            ),
            example("None", "A query without parameters", json!({ "query": page })),
        ],
        "orm_constraints" => vec![
            example(
                "Insert",
                format!("What an insert of {e} checks"),
                json!({ "query": format!("{e}.insert()") }),
            ),
            example(
                "Update",
                format!("What an update of {e} checks"),
                json!({ "query": format!("{e}.update()") }),
            ),
        ],
        "schema_entities" => vec![
            example("Every entity", "All of them (large in a big schema)", json!({})),
            example(
                "One entity",
                format!("{e}, with its properties and relations"),
                json!({ "entity": e }),
            ),
        ],
        "schema_search" => vec![
            example(
                "A name",
                "Entities, properties and relations whose name contains a text",
                json!({ "text": e.chars().take(4).collect::<String>() }),
            ),
            example(
                "In an entity",
                format!("Only in {e}"),
                json!({ "text": format!("{e}.{}", h.text) }),
            ),
        ],
        "schema_describe" => {
            let mut out = vec![example(
                "One entity",
                format!("{e}, compact"),
                json!({ "entities": [e] }),
            )];
            if let Some((r, target)) = &h.relation {
                out.push(example(
                    "And a related one",
                    format!("{e} and {target} (its {r})"),
                    json!({ "entities": [e, target] }),
                ));
            }
            out
        }
        "schema_enums" => {
            let mut out = vec![example("Every enum", "All of them", json!({}))];
            if let Some(n) = &h.enumeration {
                out.push(example(
                    "One enum",
                    format!("{n}, with its values"),
                    json!({ "enum": n }),
                ));
            }
            out
        }
        "schema_mappings" => vec![
            example("Every mapping", "All of them", json!({})),
            example(
                "Of an entity",
                format!("Where {e} is, in each mapping"),
                json!({ "entity": e }),
            ),
        ],
        "schema_stages" => vec![
            example("Every stage", "All of them", json!({})),
            example("One stage", "The stage default", json!({ "stage": "default" })),
        ],
        "stage_exists" => stage("Whether the tables of"),
        "stage_export" => stage("Every row of"),
        "stage_import" => vec![example(
            "Stage default",
            format!("Rows of {e} into the stage default (data as stage_export gives it)"),
            json!({ "stage": "default", "data": Value::Object(Map::from_iter([(e.clone(), json!([]))])) }),
        )],
        _ => none(),
    }
}

/// The example of a named query: each parameter with a value of its type
pub fn query_examples(name: &str, parameters: &Map<String, Value>) -> Vec<Example> {
    let request: Map<String, Value> = parameters
        .iter()
        .map(|(k, schema)| {
            let value = match schema["type"].as_str() {
                Some("integer" | "number") => json!(1),
                Some("boolean") => json!(true),
                Some("object") => json!({}),
                Some("array") => json!([]),
                _ => json!("A"),
            };
            (k.clone(), value)
        })
        .collect();
    let description = if request.is_empty() {
        format!("The query {name}, it takes no parameters")
    } else {
        format!("The query {name} with a value for each parameter")
    };
    vec![example("Run it", description, Value::Object(request))]
}

/// The examples of a tool of the MCP of the administration, over a schema of the gateway and an entity of it
pub fn admin_examples(tool: &str, schema: &str, entity: Option<&str>) -> Vec<Example> {
    let s = schema;
    let e = entity.unwrap_or("<entity>");
    let just = |what: &str| {
        vec![example(
            "This schema",
            format!("{what} of the schema {}", if s.is_empty() { "at the root" } else { s }),
            json!({ "schema": s }),
        )]
    };
    match tool {
        "admin_me" | "admin_workspaces" | "admin_expressions" => {
            vec![example("No arguments", "It takes none", json!({}))]
        }
        "admin_workspace_create" => vec![
            example(
                "Empty",
                "A new schema from the template",
                json!({ "path": "sandbox/v1" }),
            ),
            example(
                "A copy",
                format!("A new schema that copies {s}"),
                json!({ "path": "sandbox/v1", "copyOf": s, "name": "Sandbox", "description": "A copy to try changes" }),
            ),
        ],
        "admin_workspace_remove" => vec![example(
            "A schema",
            "Its route twice: the second one confirms",
            json!({ "schema": "sandbox/v1", "confirm": "sandbox/v1" }),
        )],
        "admin_schema_get" => just("The lambdaORM.yaml"),
        "admin_schema_put" => vec![example(
            "The whole file",
            "Its text and the version admin_schema_get gave (it fails if it changed since)",
            json!({ "schema": s, "text": "<the lambdaORM.yaml>", "version": "<the version of admin_schema_get>" }),
        )],
        "admin_schema_patch" => vec![
            example(
                "Set a description",
                format!("The description of {e}"),
                json!({ "schema": s, "op": "set", "at": ["domain", "entities", e, "description"], "value": "What it is" }),
            ),
            example(
                "Add a property",
                format!("A property notes in {e}"),
                json!({ "schema": s, "op": "add", "at": ["domain", "entities", e, "properties"], "value": { "name": "notes", "type": "string", "length": 500 } }),
            ),
            example(
                "Remove a property",
                format!("The property notes of {e}"),
                json!({ "schema": s, "op": "remove", "at": ["domain", "entities", e, "properties", "notes"] }),
            ),
            example(
                "Rename",
                format!("{e} gets another name, and what names it follows"),
                json!({ "schema": s, "op": "rename", "at": ["domain", "entities", e], "to": format!("{e}2") }),
            ),
        ],
        "admin_references" => vec![example(
            "An entity",
            format!("What names {e}"),
            json!({ "schema": s, "at": ["domain", "entities", e] }),
        )],
        "admin_variables" => just("The variables (.env)"),
        "admin_variables_set" => vec![
            example(
                "Set",
                "Sets a variable",
                json!({ "schema": s, "set": { "MY_VARIABLE": "value" } }),
            ),
            example(
                "Remove",
                "Removes a variable",
                json!({ "schema": s, "remove": ["MY_VARIABLE"] }),
            ),
        ],
        "admin_files" => vec![
            example(
                "The root",
                "The files and folders of its workspace",
                json!({ "schema": s }),
            ),
            example("Its data", "The files of data/", json!({ "schema": s, "dir": "data" })),
            example("Its code", "The files of src/", json!({ "schema": s, "dir": "src" })),
        ],
        "admin_file_content" => vec![
            example(
                "A file of data/",
                "Its text (only data/ and src/ are read; admin_files lists them)",
                json!({ "schema": s, "path": "data/<a file>" }),
            ),
            example(
                "A file of src/",
                "Its text",
                json!({ "schema": s, "path": "src/<a file>" }),
            ),
        ],
        "admin_commands" | "admin_jobs" => just(if tool == "admin_commands" {
            "The commands"
        } else {
            "The jobs"
        }),
        "admin_command_preview" => vec![
            example(
                "Push",
                "What push would run on the databases (the DDL)",
                json!({ "schema": s, "command": "push" }),
            ),
            example(
                "Push an entity",
                format!("Only {e}"),
                json!({ "schema": s, "command": "push", "entities": [e] }),
            ),
            example("Drop", "What drop would run", json!({ "schema": s, "command": "drop" })),
        ],
        "admin_command_run" => vec![
            example(
                "Version",
                "A command that changes nothing",
                json!({ "schema": s, "command": "version" }),
            ),
            example(
                "Fetch",
                "How the databases differ from the model",
                json!({ "schema": s, "command": "fetch" }),
            ),
            example(
                "A previewed push",
                "Exactly what admin_command_preview showed",
                json!({ "schema": s, "command": "push", "previewId": "<the previewId of admin_command_preview>" }),
            ),
        ],
        "admin_job" => vec![example(
            "A job",
            "The id admin_command_run gave",
            json!({ "schema": s, "id": "<the id of a job>" }),
        )],
        "admin_build" => vec![
            example(
                "Model in TypeScript",
                "The model of the domain for Node",
                json!({ "schema": s, "language": "node", "model": true }),
            ),
            example(
                "Model and repositories in Python",
                "Its model and its repositories",
                json!({ "schema": s, "language": "python", "model": true, "repositories": true }),
            ),
            example(
                "Java with JPA",
                "Its model with JPA annotations",
                json!({ "schema": s, "language": "java", "model": true, "jpa": true }),
            ),
        ],
        "admin_structure" => vec![
            example("Every source", "The tables of every source", json!({ "schema": s })),
            example(
                "A stage",
                "The tables of the sources of the stage default",
                json!({ "schema": s, "stage": "default" }),
            ),
        ],
        "admin_sources_check" => vec![
            example("Every source", "Opens a connection of each", json!({ "schema": s })),
            example(
                "A stage, quick",
                "Those of the stage default, 5 s at most",
                json!({ "schema": s, "stage": "default", "timeout": 5000 }),
            ),
        ],
        "admin_connection_test" => vec![
            example(
                "A variable",
                "PostgreSQL with the connection a variable of the schema has",
                json!({ "schema": s, "dialect": "PostgreSQL", "connection": "${CNN_POSTGRES}" }),
            ),
            example(
                "An object",
                "PostgreSQL with its fields",
                json!({ "schema": s, "dialect": "PostgreSQL", "connection": { "host": "localhost", "port": 5432, "user": "test", "password": "${PASSWORD}", "database": "test" } }),
            ),
            example(
                "SQLite",
                "A file of SQLjs",
                json!({ "schema": s, "dialect": "SQLjs", "connection": "data/test.sqlite" }),
            ),
        ],
        "admin_validate" => vec![example(
            "A small schema",
            "A lambdaORM.yaml with one entity",
            json!({ "text": "domain:\n  entities:\n    - name: Notes\n      primaryKey: [id]\n      properties:\n        - { name: id, type: integer, required: true }\n        - { name: text, type: string, length: 500 }\n" }),
        )],
        "admin_expression_check" => vec![
            example(
                "An expression",
                "Whether it is valid and its type",
                json!({ "expression": "concat('Hello ', 'world')" }),
            ),
            example(
                "In a context",
                "As it would be written in a source of a stage",
                json!({ "expression": "upper(name)", "context": "stageSource" }),
            ),
        ],
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn domain() -> Value {
        json!({
            "entities": [
                { "name": "Audited", "abstract": true },
                {
                    "name": "Countries", "primaryKey": ["code"],
                    "properties": [
                        { "name": "createdBy", "type": "string", "inheritedFrom": "Audited" },
                        { "name": "code", "type": "string" },
                        { "name": "name", "type": "string" }
                    ],
                    "relations": [{ "name": "currency", "entity": "Currencies" }]
                }
            ],
            "enums": [{ "name": "Status" }]
        })
    }

    #[test]
    fn hint_names_its_first_entity() {
        let h = DomainHint::of(&domain()).unwrap();
        assert_eq!(
            (h.entity.as_str(), h.key.as_str(), h.text.as_str()),
            ("Countries", "code", "name")
        );
        assert_eq!(h.relation, Some(("currency".into(), "Currencies".into())));
        assert_eq!(h.enumeration.as_deref(), Some("Status"));
        assert!(DomainHint::of(&json!({ "entities": [] })).is_none());
    }

    #[test]
    fn attach_puts_both_lists() {
        let mut input = json!({ "type": "object" });
        attach(
            &mut input,
            schema_examples("orm_execute", DomainHint::of(&domain()).as_ref(), false),
        );
        assert_eq!(input["examples"][0], json!({ "query": "Countries.page(1, 10)" }));
        assert_eq!(input["x-examples"][0]["name"], "First page");
        assert_eq!(input["x-examples"].as_array().unwrap().len(), 5);
    }
}
