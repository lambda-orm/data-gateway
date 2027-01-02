//! The tools of work on a schema in its MCP (docs/AI_MCP_TOOL_WORK.md): what the IDE does with a connection, for an
//! agent that has only the MCP of the schema — its workbench (folders, queries, scripts, diagrams, panels), its model
//! (the lambdaORM.yaml: read, change, references, validate, history, review), its projects (named queries, functions
//! and their tests) and the commands on its databases (preview, run, jobs). The schema is the one of the endpoint.
//!
//! They run the code of management (`AdminService`, `CommandService`): the same permissions, versions (412) and audit
//! as REST and the IDE. The ones that write are offered only with `mcp.workWrites`.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

use serde_json::{Map, Value, json};

use super::admin::AdminService;
use super::commands::{COMMANDS, CommandService, PREVIEWED};
use super::mcp::{destructive, read_only};
use super::operations::Ctx;
use super::schemas::ServedSchema;
use super::tool_examples::Example;
use crate::domain::error::{GatewayError, GatewayResult};

/// One tool of work: its definition, who sees it and whether it writes
pub struct WorkTool {
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub properties: Value,
    pub required: &'static [&'static str],
    /// any of them (in the scope of the credential in the schema) makes the tool visible; none: every credential
    pub permissions: &'static [&'static str],
    /// it changes the workspace or the databases: only with mcp.workWrites
    pub writes: bool,
    pub annotations: Value,
    pub examples: Vec<Example>,
}

fn changes() -> Value {
    json!({ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false })
}

fn ex(name: &str, description: &str, request: Value) -> Example {
    Example {
        name: name.into(),
        description: description.into(),
        request,
    }
}

fn text(description: &str) -> Value {
    json!({ "type": "string", "description": description })
}

fn names(description: &str) -> Value {
    json!({ "type": "array", "items": { "type": "string" }, "description": description })
}

const KINDS: &[&str] = &["folder", "query", "diagram", "panel", "performanceTest"];

/// The tools of work, in the order tools/list gives them
#[allow(clippy::too_many_lines)]
pub fn tools() -> Vec<WorkTool> {
    let project = || text("The name of the project (application.projects of the lambdaORM.yaml)");
    let source = || text("The source of the schema (infrastructure.sources of the lambdaORM.yaml)");
    let stage = || text("The stage of the schema (infrastructure.stages of the lambdaORM.yaml)");
    let id = || text("The id of the backup (what starting it answered, or its list)");
    let compression = || json!({ "type": "object", "description": "How it is compressed (by default, as its destination says, or gzip)", "properties": { "algorithm": { "type": "string", "enum": ["none", "gzip", "zstd"] }, "level": { "type": "integer", "description": "gzip: 1 to 9; zstd: 1 to 19" } }, "required": ["algorithm"] });
    let encrypt = || json!({ "type": "boolean", "description": "Encrypted or not (by default it is when its destination has keys; one that requires it refuses false)" });
    let kind = || json!({ "type": "string", "enum": ["backup", "restore"], "description": "backup (by default), or the restore of that backup" });
    let folders = || names("The folders of the element inside the project, from the project down (none: at its top)");
    vec![
        // ─── documentation ───────────────────────────────────────────────────
        WorkTool {
            name: "docs_search",
            title: "Search the documentation",
            description: "Finds pages of the documentation of λORM and the gateway (guides for an agent; the query language, the lambdaORM.yaml, scripts, the gateway, the IDE), the best first, each with its URI and the lines where the words are. Read a page with docs_read (or resources/read). Start with lambdaorm://guide/start.",
            properties: json!({
                "text": text("What to look for: words (in English, as the documentation)"),
                "section": { "type": "string", "enum": ["guide", "queries", "schema", "usage", "data-gateway", "ide", "ai"], "description": "Only this section" },
                "limit": { "type": "integer", "minimum": 1, "maximum": 30, "description": "How many pages (8 by default)" }
            }),
            required: &["text"],
            permissions: &[],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex(
                    "Relations",
                    "How a relation and its target are written",
                    json!({ "text": "relation target" }),
                ),
                ex(
                    "Group by",
                    "Aggregations in the query language",
                    json!({ "text": "group count having", "section": "queries" }),
                ),
                ex(
                    "Push",
                    "How push changes the databases",
                    json!({ "text": "push", "section": "schema", "limit": 3 }),
                ),
            ],
        },
        WorkTool {
            name: "docs_read",
            title: "Read the documentation",
            description: "One page of the documentation, whole (Markdown), by its URI or name: lambdaorm://guide/start (read it first), lambdaorm://guide/work, lambdaorm://guide/schema, lambdaorm://guide/expressions, lambdaorm://guide/scripts, lambdaorm://docs/queries/Select, schema/SchemaDefinition, … (docs_search finds them).",
            properties: json!({ "uri": text("Its URI (lambdaorm://docs/queries/Select) or its name (queries/Select)") }),
            required: &["uri"],
            permissions: &[],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex(
                    "The guide",
                    "How to work on a schema through this MCP",
                    json!({ "uri": "lambdaorm://guide/work" }),
                ),
                ex(
                    "A page",
                    "The reference of the lambdaORM.yaml",
                    json!({ "uri": "schema/SchemaDefinition" }),
                ),
            ],
        },
        // ─── workbench ───────────────────────────────────────────────────────
        WorkTool {
            name: "workbench_list",
            title: "Workbench",
            description: "The items saved in the workbench of the schema (what the IDE shows in its tree): folders (one at the top is a project, kept in a file of its own), queries, scripts, diagrams, panels and performance tests, without their content: id, kind, mode, name, folder (its path), description, version. Read one whole with workbench_get.",
            properties: json!({
                "kind": { "type": "string", "enum": KINDS, "description": "Only this kind (a script is a query in mode script)" },
                "folder": text("Only what is under this folder, by its path: CRM/Presales")
            }),
            required: &[],
            permissions: &["read", "workbench.write"],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex("Everything", "Every item of the workbench", json!({})),
                ex("The diagrams", "Only the diagrams", json!({ "kind": "diagram" })),
                ex("A folder", "What is under the folder CRM", json!({ "folder": "CRM" })),
            ],
        },
        WorkTool {
            name: "workbench_get",
            title: "Workbench item",
            description: "One item of the workbench, whole: a query or script (mode, query, script, data, options), a diagram (entities, positions, detail, …), a panel (cards, refresh), a performance test (definition) or a folder. By its id, or by its path (folders and name: CRM/Presales/Presales), with kind when two kinds share the name.",
            properties: json!({
                "id": text("Its id"),
                "path": text("Its folders and its name: CRM/Presales/Presales"),
                "kind": { "type": "string", "enum": KINDS, "description": "Its kind, when a path names more than one" }
            }),
            required: &[],
            permissions: &["read", "workbench.write"],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex(
                    "By path",
                    "The diagram Presales of the folder CRM/Presales",
                    json!({ "path": "CRM/Presales/Presales", "kind": "diagram" }),
                ),
                ex(
                    "By id",
                    "An item by its id",
                    json!({ "id": "89061a42-8b50-4bd8-8d18-b150530f5a61" }),
                ),
            ],
        },
        WorkTool {
            name: "workbench_save",
            title: "Save in the workbench",
            description: "Creates or changes items of the workbench; the IDE shows them at once. Each item: kind (query, diagram, panel, performanceTest, folder), name, folder (its path, that begins with its project; the ones that don't exist are created) and, by kind: a query mode (query | script), query, script, data and options (objects or JSON texts); a diagram entities (the boxes; without positions the IDE lays them out), detail (all | keys | pk | name), relationNames, descriptions, compact; a panel (a dashboard) cards ({ id, title, query, form, … }), variables (its filters) and refresh; a performance test definition (its YAML: limits and steps that run queries saved here or of the projects). Without id it is new, unless one of the same kind and name is in that folder (then that one changes). To change one safely, give the version workbench_get read: another is a 412.",
            properties: json!({
                "items": {
                    "type": "array",
                    "minItems": 1,
                    "description": "The items",
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": text("Its id (none: new, or the one of the same kind and name in the folder)"),
                            "kind": { "type": "string", "enum": KINDS, "description": "Its kind" },
                            "name": text("Its name (a name of a file: no / nor a leading .)"),
                            "folder": text("Its folder, by its path: CRM/Presales (none: the top)"),
                            "description": text("What it is"),
                            "version": text("The version read (workbench_get): another is a 412"),
                            "mode": { "type": "string", "enum": ["query", "script"], "description": "A query: query or script" },
                            "query": text("A query: the λORM query"),
                            "script": text("A script: the 3xpr script"),
                            "data": { "type": ["object", "string"], "description": "A query: the values of its variables" },
                            "options": { "type": ["object", "string"], "description": "A query: its options" },
                            "entities": names("A diagram: its entities (boxes)"),
                            "detail": { "type": "string", "enum": ["all", "keys", "pk", "name"], "description": "A diagram: what each box shows" },
                            "relationNames": { "type": "boolean", "description": "A diagram: the names of the relations on their lines" },
                            "descriptions": { "type": "boolean", "description": "A diagram: the descriptions on hover" },
                            "compact": { "type": "boolean", "description": "A diagram: compact boxes" },
                            "cards": { "type": "array", "items": { "type": "object" }, "description": "A panel (a dashboard): its cards { id, title, query, data? (a JSON text: the values of its variables), form (number | gauge | table | bar | hbar | line | area | pie | donut | scatter | heatmap | treemap | funnel | radar | text), label? and values? (the columns of the labels and of the values), series? (a column: a series for each of its values), at? { x, y, w, h } (its place in a page of 12 columns, from 0), refresh? (seconds), emits? [{ variable, column }] (a click on a row gives the value of that column to the cards whose query uses the variable), options? }" },
                            "variables": { "type": "array", "items": { "type": "object" }, "description": "A panel: its filters { name (the variable of the queries), label?, type (text | number | date | boolean | list), value?, options?, query? (a list: the query that gives its options) }" },
                            "refresh": { "type": "integer", "description": "A panel: seconds between two refreshes of the cards without theirs" },
                            "definition": text("A performance test: its text, a YAML")
                        },
                        "required": ["kind", "name"]
                    }
                }
            }),
            required: &["items"],
            permissions: &["workbench.write"],
            writes: true,
            annotations: changes(),
            examples: vec![
                ex(
                    "A diagram",
                    "A diagram of three entities in the folder CRM/Customers",
                    json!({ "items": [{ "kind": "diagram", "name": "Customers and locations", "folder": "CRM/Customers", "entities": ["Customers", "Locations", "Countries"], "detail": "keys", "relationNames": true }] }),
                ),
                ex(
                    "A query",
                    "A saved query with a variable",
                    json!({ "items": [{ "kind": "query", "name": "Countries by text", "folder": "Catalog", "mode": "query", "query": "Countries.filter(p => startsWith(p.name, text)).page(1, 20)", "data": { "text": "A" } }] }),
                ),
                ex(
                    "A script",
                    "A saved script",
                    json!({ "items": [{ "kind": "query", "name": "Count countries", "mode": "script", "script": "rows = orm.execute('Countries.map(p => { count: count(1) })');\nrows[0].count" }] }),
                ),
            ],
        },
        WorkTool {
            name: "workbench_remove",
            title: "Remove from the workbench",
            description: "Removes items of the workbench of the schema by their ids (a folder with what it holds).",
            properties: json!({ "ids": { "type": "array", "items": { "type": "string" }, "minItems": 1, "description": "Their ids (workbench_list)" } }),
            required: &["ids"],
            permissions: &["workbench.write"],
            writes: true,
            annotations: destructive(),
            examples: vec![ex(
                "One item",
                "Removes one item",
                json!({ "ids": ["89061a42-8b50-4bd8-8d18-b150530f5a61"] }),
            )],
        },
        // ─── the model ───────────────────────────────────────────────────────
        WorkTool {
            name: "model_get",
            title: "Model",
            description: "The lambdaORM.yaml of the schema as it is written (its comments; the connections as ${VARIABLES}), and its version. A view in a file of its own has its content and its file here: model_patch changes it there, and a view with a new file (views/<name>.yaml) moves to it.",
            properties: json!({}),
            required: &[],
            permissions: &["config.read", "domain.read", "infrastructure.read", "application.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex("The model", "The lambdaORM.yaml", json!({}))],
        },
        WorkTool {
            name: "model_patch",
            title: "Change the model",
            description: "One change of one element of the lambdaORM.yaml, keeping the rest of the file (its comments): op set (the element as it will be), add (a new item, with its name), remove, rename (to). at is the path of names: [\"domain\", \"entities\", \"Orders\"], [\"domain\", \"entities\", \"Orders\", \"properties\", \"notes\"]. expected: what it was when read (412 if not). The schema reloads; a change that leaves it invalid is not saved. Check with model_references before renaming or removing. The databases change only with command_preview / command_run (push).",
            properties: json!({
                "op": { "type": "string", "enum": ["set", "add", "remove", "rename"], "description": "The change" },
                "at": names("The path of names of the element"),
                "value": { "description": "set: the element as it will be; add: the new item (with its name)" },
                "to": text("rename: its new name"),
                "expected": { "description": "What it was when read: the change fails (412) if it is not" }
            }),
            required: &["op", "at"],
            permissions: &[
                "domain.write",
                "infrastructure.write",
                "application.write",
                "config.write",
            ],
            writes: true,
            annotations: destructive(),
            examples: vec![
                ex(
                    "Add a property",
                    "A property notes in Orders",
                    json!({ "op": "add", "at": ["domain", "entities", "Orders", "properties"], "value": { "name": "notes", "type": "string", "length": 500, "description": "Free notes of the order" } }),
                ),
                ex(
                    "Describe an entity",
                    "Sets the description of Orders",
                    json!({ "op": "set", "at": ["domain", "entities", "Orders", "description"], "value": "An order of a customer" }),
                ),
                ex(
                    "Rename",
                    "Renames a property and what refers to it",
                    json!({ "op": "rename", "at": ["domain", "entities", "Orders", "properties", "notes"], "to": "remarks" }),
                ),
            ],
        },
        WorkTool {
            name: "model_references",
            title: "References in the model",
            description: "Where an element of the lambdaORM.yaml is referred to (relations, mappings, stages, indexes, …): what a rename or a removal touches.",
            properties: json!({ "at": names("The path of names of the element") }),
            required: &["at"],
            permissions: &["config.read", "domain.read", "infrastructure.read", "application.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex(
                "An entity",
                "Where Orders is referred to",
                json!({ "at": ["domain", "entities", "Orders"] }),
            )],
        },
        WorkTool {
            name: "model_validate",
            title: "Validate a model",
            description: "Validates the text of a lambdaORM.yaml without saving it: its errors (YAML, the shape of a schema).",
            properties: json!({ "text": text("The lambdaORM.yaml") }),
            required: &["text"],
            permissions: &["config.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex(
                "A schema",
                "A minimal schema",
                json!({ "text": "domain:\n  entities:\n    - name: Orders\n      primaryKey: [id]\n      properties:\n        - name: id\n          type: integer\n" }),
            )],
        },
        WorkTool {
            name: "model_history",
            title: "Model history",
            description: "The changes of the schema, the newest first: who, when, what (its diff), from the IDE, REST or an agent.",
            properties: json!({
                "since": text("From this time (ISO 8601)"),
                "target": text("Only what starts with this target (domain/entities/Orders)"),
                "kind": text("Only this kind: schema.patch, schema.write, env.set, …"),
                "limit": { "type": "integer", "minimum": 1, "maximum": 500, "description": "How many (50 by default)" },
                "cursor": text("The id after which it goes on (the last one of a page)")
            }),
            required: &[],
            permissions: &["config.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex("The last ones", "The last 20 changes", json!({ "limit": 20 })),
                ex(
                    "Of an entity",
                    "The changes of Orders",
                    json!({ "target": "domain/entities/Orders" }),
                ),
            ],
        },
        WorkTool {
            name: "model_review",
            title: "Review the model",
            description: "Findings of the domain, each with its place (at) and its severity: relations to entities or properties that don't exist (error), properties of enums that don't exist (error), entities without a primary key (warning), empty enums (warning), views that mask the personal data (pii) when no property is marked pii (warning), entities and properties without a description, relations without a target (the other entity has no way back), texts without a length, enums no property uses (info). Deterministic: a checklist for an evaluation of the model, not the whole of it.",
            properties: json!({
                "entities": names("Only these entities (none: all)"),
                "severity": { "type": "string", "enum": ["error", "warning", "info"], "description": "Only this severity and the worse ones" }
            }),
            required: &[],
            permissions: &["read", "config.read", "domain.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex("Everything", "Every finding", json!({})),
                ex(
                    "Errors and warnings",
                    "Only what is wrong or likely wrong",
                    json!({ "severity": "warning" }),
                ),
                ex(
                    "Some entities",
                    "The findings of two entities",
                    json!({ "entities": ["Customers", "Locations"] }),
                ),
            ],
        },
        WorkTool {
            name: "model_agents_view",
            title: "Add the view of the AI agents",
            description: "Adds to the lambdaORM.yaml the view agents: every entity, read only, the personal data masked (pii: mask), with one role per kind of agent (security, modeler, developer, performance, analyst). What each role may do besides reading the gateway gives (its roles agents.<role> and users agent-<role>). A schema that has a view agents keeps it as it is (added: false). Then mark the personal data of the domain with pii (model_patch), else the mask hides nothing: model_review warns.",
            properties: json!({}),
            required: &[],
            permissions: &["infrastructure.write"],
            writes: true,
            annotations: changes(),
            examples: vec![ex("Add it", "The view agents in the schema", json!({}))],
        },
        // ─── projects ────────────────────────────────────────────────────────
        WorkTool {
            name: "project_list",
            title: "Projects",
            description: "The projects of the application of the schema (application.projects): each with its file, or written in the lambdaORM.yaml (inline).",
            properties: json!({}),
            required: &[],
            permissions: &["config.read", "application.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex("The projects", "Every project", json!({}))],
        },
        WorkTool {
            name: "project_get",
            title: "Project",
            description: "The file of a project as it is written (its named queries, functions and their tests, folders) and its version.",
            properties: json!({ "name": project() }),
            required: &["name"],
            permissions: &["config.read", "application.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex("A project", "The project base", json!({ "name": "base" }))],
        },
        WorkTool {
            name: "project_create",
            title: "Create a project",
            description: "A new project of the application, in its own file (projects/<name>.yaml by default).",
            properties: json!({
                "name": text("Its name: an identifier (letters, digits, _)"),
                "file": text("Its file in the workspace (projects/<name>.yaml by default)")
            }),
            required: &["name"],
            permissions: &["application.write"],
            writes: true,
            annotations: changes(),
            examples: vec![ex("A project", "The project crm", json!({ "name": "crm" }))],
        },
        WorkTool {
            name: "project_element_save",
            title: "Save a project element",
            description: "Adds (replace false) or replaces (replace true) an element of a project: a named query { name, type: query, description, body: the λORM query } (it becomes the tool query_[<namespace>__]<name>), a function { name, type: expressionFunction (body: 3xpr) | dialectFunction (dialects: { base: … }), signature, description, tests: [{ name, execute, expected, tolerance }] }, a dashboard { name, type: dashboard, cards, variables?, refresh? } (as a panel of workbench_save) or a folder { name, type: folder, content }. A replaced one keeps its type; expected: what it was (412 if not).",
            properties: json!({
                "project": project(),
                "folders": folders(),
                "element": { "type": "object", "description": "The element (name, type, …)" },
                "replace": { "type": "boolean", "description": "Replace the one with that name (false: add a new one)" },
                "expected": { "description": "replace: the element as it was read (412 if it is not)" }
            }),
            required: &["project", "element"],
            permissions: &["application.write"],
            writes: true,
            annotations: changes(),
            examples: vec![
                ex(
                    "A named query",
                    "customersByCountry in the project crm",
                    json!({ "project": "crm", "element": { "name": "customersByCountry", "type": "query", "description": "The customers of a country", "body": "Customers.filter(p => p.countryCode == country).sort(p => p.name)" } }),
                ),
                ex(
                    "A function",
                    "A function with its test",
                    json!({ "project": "base", "element": { "name": "initials", "type": "expressionFunction", "signature": "initials(name: string):string", "description": "The first letter, upper", "body": "return upper(substr(name, 0, 1));", "tests": [{ "name": "first", "execute": "initials(\"ana\")", "expected": "A", "tolerance": 0 }] } }),
                ),
            ],
        },
        WorkTool {
            name: "project_element_rename",
            title: "Rename a project element",
            description: "Renames an element of a project; a query, script or function takes the new name in its signature and in the calls of its own tests.",
            properties: json!({
                "project": project(),
                "folders": folders(),
                "name": text("Its name"),
                "to": text("Its new name: an identifier (letters, digits, _)"),
                "expected": { "description": "The element as it was read (412 if it is not)" }
            }),
            required: &["project", "name", "to"],
            permissions: &["application.write"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "A query",
                "Renames a named query",
                json!({ "project": "crm", "name": "customersByCountry", "to": "customersOfCountry" }),
            )],
        },
        WorkTool {
            name: "project_element_remove",
            title: "Remove a project element",
            description: "Removes an element of a project (a folder with what it has).",
            properties: json!({
                "project": project(),
                "folders": folders(),
                "name": text("Its name"),
                "expected": { "description": "The element as it was read (412 if it is not)" }
            }),
            required: &["project", "name"],
            permissions: &["application.write"],
            writes: true,
            annotations: destructive(),
            examples: vec![ex(
                "A query",
                "Removes a named query",
                json!({ "project": "crm", "name": "customersByCountry" }),
            )],
        },
        WorkTool {
            name: "project_function_test",
            title: "Test functions",
            description: "Runs the tests of functions of the projects (a function is blocked until its tests pass): their results.",
            properties: json!({
                "functions": names("Functions, namespaces or projects (Crm.fullName, Crm); none: all"),
                "stage": text("The stage whose sources test the dialect functions")
            }),
            required: &[],
            permissions: &["application.write"],
            writes: true,
            annotations: changes(),
            examples: vec![
                ex("Every function", "The tests of every function", json!({})),
                ex(
                    "A project",
                    "The tests of the project base",
                    json!({ "functions": ["base"] }),
                ),
            ],
        },
        // ─── commands on the databases ───────────────────────────────────────
        WorkTool {
            name: "command_list",
            title: "Commands",
            description: "The commands on the databases of the schema (fetch, push, migrate, seed, export, …), its stages, which the credential may run and the job running.",
            properties: json!({}),
            required: &[],
            permissions: &["ddl", "config.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex("The commands", "What may be run", json!({}))],
        },
        WorkTool {
            name: "command_preview",
            title: "Preview a command",
            description: "What a command that changes the databases or the model would run (push: the DDL to reach the model; drop, import, migrate, seed, pull, introspect, incorporate, generate): its sentences, what loses data (destructive) and a previewId for command_run. Nothing is run. The commands that only read (fetch: how the databases differ from the model; version, export, migrations, test) have no preview: run them with command_run.",
            properties: json!({
                "command": { "type": "string", "enum": PREVIEWED, "description": "The command" },
                "stage": text("Its stage (the first by default)"),
                "source": text("Only the entities of this source"),
                "entities": names("Only these entities"),
                "data": { "description": "import: the data" }
            }),
            required: &["command"],
            permissions: &["ddl", "config.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex(
                    "Push",
                    "The DDL that takes the databases to the model",
                    json!({ "command": "push", "stage": "default" }),
                ),
                ex(
                    "Seed",
                    "The data the seed of a stage would insert",
                    json!({ "command": "seed", "stage": "default" }),
                ),
            ],
        },
        WorkTool {
            name: "command_run",
            title: "Run a command",
            description: "Runs a command on the databases. One that only reads runs at once (fetch: how the databases differ from the model; version, export, migrations, test). One that changes them runs exactly what its preview showed (previewId of command_preview), if the model didn't change since; what loses data only with allowDestructive. It answers its job: follow it with job_get.",
            properties: json!({
                "command": { "type": "string", "enum": COMMANDS, "description": "The command" },
                "previewId": text("What command_preview gave (push, migrate, seed, import, drop, …)"),
                "stage": text("Its stage"),
                "source": text("Only this source"),
                "entities": names("Only these entities"),
                "allowDestructive": { "type": "boolean", "description": "push, migrate: also what loses data" },
                "save": { "type": "boolean", "description": "export: also keep it in the workspace" },
                "functions": { "description": "test: the functions to test" },
                "queries": { "type": "boolean", "description": "test: also plan every query of the projects; the result is then { functions, queries }" }
            }),
            required: &["command"],
            permissions: &["ddl", "destructive", "write"],
            writes: true,
            annotations: destructive(),
            examples: vec![
                ex(
                    "Fetch",
                    "How the databases differ from the model (it only reads)",
                    json!({ "command": "fetch" }),
                ),
                ex(
                    "Push",
                    "Runs the push its preview showed",
                    json!({ "command": "push", "previewId": "<the previewId of command_preview>" }),
                ),
            ],
        },
        WorkTool {
            name: "job_list",
            title: "Jobs",
            description: "The jobs of the commands of the schema, the newest first (without their result).",
            properties: json!({}),
            required: &[],
            permissions: &["ddl", "config.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex("The jobs", "Every job", json!({}))],
        },
        WorkTool {
            name: "job_get",
            title: "Job",
            description: "One job of a command: its status (running, done, failed) and, when it ended, its result or its error.",
            properties: json!({ "id": text("Its id (command_run, job_list)") }),
            required: &["id"],
            permissions: &["ddl", "config.read"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex(
                "A job",
                "The job a command_run gave",
                json!({ "id": "<the id of the job>" }),
            )],
        },
        // ─── the rows of a query to files ────────────────────────────────────
        WorkTool {
            name: "export_storages",
            title: "Storages for the files of a query",
            description: "The storages of the gateway where export_query can leave the rows of a query, with their paths, whether what they keep is encrypted and how it is compressed. Never where they are.",
            properties: json!({}),
            required: &[],
            permissions: &["export"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex("The storages", "Every one, with its paths", json!({}))],
        },
        WorkTool {
            name: "export_query",
            title: "Query to files of a storage",
            description: "Runs a query that only selects and leaves its rows in files of a storage (export_storages), JSON Lines, in one or in several. For results too large to read here: the answer has the names of the files and how many rows, not the rows. It answers when it ends, and one that is no longer waited for stops, keeping the files written.",
            properties: json!({
                "query": text("The query, as in orm_execute. It can't write"),
                "data": { "type": "object", "description": "The values of its parameters" },
                "options": { "type": "object", "description": "As in orm_execute: stage, view…" },
                "to": { "type": "object", "description": "Where they go", "properties": { "storage": text("The storage"), "path": text("One of its paths, by its name"), "folder": text("A folder inside, relative") }, "required": ["storage"] },
                "name": text("The name of the files, without extension: letters, digits, - _ and . (the gateway adds eight characters: it never writes over another)"),
                "split": { "type": "object", "description": "When another file starts (none: only one, up to 128 MB before it is compressed)", "properties": { "rows": { "type": "integer", "minimum": 1 }, "bytes": { "type": "integer", "minimum": 1, "description": "Before they are compressed" } } },
                "encrypt": { "type": "boolean", "description": "Encrypted or not (by default, as the storage says; one that requires it refuses false)" },
                "compression": compression()
            }),
            required: &["query", "to"],
            permissions: &["export"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "Several files",
                "The orders, 100 000 in each file",
                json!({ "query": "Orders", "to": { "storage": "archive", "path": "daily" }, "name": "Orders", "split": { "rows": 100_000 } }),
            )],
        },
        // ─── backups ─────────────────────────────────────────────────────────
        WorkTool {
            name: "backup_list",
            title: "Backups",
            description: "The backups of a source of the schema, the last one first, where they go (destination: a folder of the gateway, an FTP or an S3; null: the source has no backup section) and the restores of this gateway. A stopped one can go on (backup_resume); a completed one can be restored (backup_restore).",
            properties: json!({ "source": source() }),
            required: &["source"],
            permissions: &["backup"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex(
                "The backups",
                "Those of the source main",
                json!({ "source": "main" }),
            )],
        },
        WorkTool {
            name: "backup_get",
            title: "Backup",
            description: "How a backup or a restore goes: its state (running, stopping, stopped, cancelling, cancelled, completed, failed), the objects (tables, collections) and rows done of the estimated, its bytes, whether all of it is of one instant (consistent), its error and its warnings (what of the database is not copied). Ask again while it runs.",
            properties: json!({ "source": source(), "id": id(), "kind": kind() }),
            required: &["source", "id"],
            permissions: &["backup"],
            writes: false,
            annotations: read_only(),
            examples: vec![
                ex(
                    "A backup",
                    "How it goes",
                    json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d" }),
                ),
                ex(
                    "A restore",
                    "How the restore of that backup in main goes",
                    json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d", "kind": "restore" }),
                ),
            ],
        },
        WorkTool {
            name: "backup_start",
            title: "Start a backup",
            description: "Starts the backup of a source (its structure and its data) where it says (its backup: { type: file | ftp | s3, … }) and answers at once with its id: follow it with backup_get. One at a time for a source.",
            properties: json!({
                "source": source(),
                "objects": names("Only these tables or collections, by their name in the database (none: every one)"),
                "encrypt": encrypt(),
                "compression": compression()
            }),
            required: &["source"],
            permissions: &["backup"],
            writes: true,
            annotations: changes(),
            examples: vec![
                ex("The whole source", "Everything main has", json!({ "source": "main" })),
                ex(
                    "Two tables",
                    "Only two tables",
                    json!({ "source": "main", "objects": ["orders", "customers"] }),
                ),
            ],
        },
        WorkTool {
            name: "backup_stop",
            title: "Stop a backup",
            description: "Stops a backup that runs, keeping the objects it finished: backup_resume goes on from there.",
            properties: json!({ "source": source(), "id": id() }),
            required: &["source", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "Stop",
                "Stops it",
                json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "backup_resume",
            title: "Resume a backup",
            description: "Goes on with a backup that was stopped or failed, from the last object it finished. What it copies now is of now: the backup is no longer of one instant (consistent: false). An encrypted one goes on while the gateway that started it runs; after that a person resumes it in the IDE, with its private key.",
            properties: json!({ "source": source(), "id": id() }),
            required: &["source", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "Resume",
                "Goes on with it",
                json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "backup_cancel",
            title: "Cancel a backup",
            description: "Cancels a backup that runs: nothing of it is kept. With kind restore (it needs the action restore), a restore: the database undoes what it can, and what it can't stays.",
            properties: json!({ "source": source(), "id": id(), "kind": kind() }),
            required: &["source", "id"],
            permissions: &["backup", "restore"],
            writes: true,
            annotations: destructive(),
            examples: vec![ex(
                "Cancel",
                "Cancels it",
                json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "backup_restore",
            title: "Restore a backup",
            description: "Restores a completed backup in its source, or in another of the same dialect (target), and answers at once: follow it with backup_get (kind restore, source: the target). If the database already has any of its objects it doesn't start, unless replace, which drops them first (it needs destructive): confirm it with the person before. An encrypted one (encrypted: true) is restored by a person in the IDE, with its private key: never ask for that key.",
            properties: json!({
                "source": source(),
                "id": id(),
                "target": text("The source it is restored in (none: its own)"),
                "replace": { "type": "boolean", "description": "Drop the objects of the backup the database already has, with their data" },
                "objects": names("Only these objects of the backup (none: every one)")
            }),
            required: &["source", "id"],
            permissions: &["restore"],
            writes: true,
            annotations: destructive(),
            examples: vec![
                ex(
                    "In another source",
                    "Restores it in an empty database",
                    json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d", "target": "copy" }),
                ),
                ex(
                    "Over what there is",
                    "Drops what the backup has and restores it",
                    json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d", "replace": true }),
                ),
            ],
        },
        WorkTool {
            name: "backup_delete",
            title: "Delete a backup",
            description: "Deletes a backup from where it is kept: it can't be restored any more (it needs backup and destructive).",
            properties: json!({ "source": source(), "id": id() }),
            required: &["source", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: destructive(),
            examples: vec![ex(
                "Delete",
                "Deletes it",
                json!({ "source": "main", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "stage_backup_list",
            title: "Backups of a stage",
            description: "The backups of a whole stage (stage_backup_start), the last one first, each with how each of its sources went. Those of a source alone are in backup_list.",
            properties: json!({ "stage": stage() }),
            required: &["stage"],
            permissions: &["backup"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex(
                "The backups",
                "Those of the stage default",
                json!({ "stage": "default" }),
            )],
        },
        WorkTool {
            name: "stage_backup_get",
            title: "Backup of a stage",
            description: "How the backup of a stage goes: its state (running, stopping, stopped, cancelling, cancelled, completed, failed), its totals, and in sources how each one goes. skipped: the sources of the stage that have no backup (an API), and why. Ask again while it runs.",
            properties: json!({ "stage": stage(), "id": id() }),
            required: &["stage", "id"],
            permissions: &["backup"],
            writes: false,
            annotations: read_only(),
            examples: vec![ex(
                "How it goes",
                "One of the stage default",
                json!({ "stage": "default", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "stage_backup_start",
            title: "Start the backup of a stage",
            description: "Starts the backup of every source of a stage in parallel, with the same id, and answers at once: follow it with stage_backup_get. They all start or none does: each source has to say where it goes (its backup: { type: file | ftp | s3, … }). Each source is of its own instant. One of its sources is restored with backup_restore and that id.",
            properties: json!({ "stage": stage(), "encrypt": encrypt(), "compression": compression() }),
            required: &["stage"],
            permissions: &["backup"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "The whole stage",
                "Every source of default",
                json!({ "stage": "default" }),
            )],
        },
        WorkTool {
            name: "stage_backup_stop",
            title: "Stop the backup of a stage",
            description: "Stops every source of the backup of a stage, keeping what each one finished: stage_backup_resume goes on from there.",
            properties: json!({ "stage": stage(), "id": id() }),
            required: &["stage", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "Stop",
                "Stops all its sources",
                json!({ "stage": "default", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "stage_backup_resume",
            title: "Resume the backup of a stage",
            description: "Goes on with the backup of a stage that was stopped or failed: the sources that were completed stay as they are, and the others go on in parallel.",
            properties: json!({ "stage": stage(), "id": id() }),
            required: &["stage", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: changes(),
            examples: vec![ex(
                "Resume",
                "Goes on with what is left",
                json!({ "stage": "default", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "stage_backup_cancel",
            title: "Cancel the backup of a stage",
            description: "Cancels the backup of a stage that runs: nothing of it is kept, neither of the sources that had finished.",
            properties: json!({ "stage": stage(), "id": id() }),
            required: &["stage", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: destructive(),
            examples: vec![ex(
                "Cancel",
                "Cancels all its sources",
                json!({ "stage": "default", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
        WorkTool {
            name: "stage_backup_delete",
            title: "Delete the backup of a stage",
            description: "Deletes the backup of a stage from where each of its sources is kept: none can be restored any more (it needs backup and destructive).",
            properties: json!({ "stage": stage(), "id": id() }),
            required: &["stage", "id"],
            permissions: &["backup"],
            writes: true,
            annotations: destructive(),
            examples: vec![ex(
                "Delete",
                "Deletes it in all its sources",
                json!({ "stage": "default", "id": "20261228T101500Z-1a2b3c4d" }),
            )],
        },
    ]
}

/// Whether a name is one of the tools of work
pub fn is_work_tool(name: &str) -> bool {
    tools().iter().any(|t| t.name == name)
}

/// Whether a tool of work writes
pub fn writes(name: &str) -> bool {
    tools().iter().any(|t| t.name == name && t.writes)
}

/// The tools of work of one schema for one caller
pub struct Work<'a> {
    pub admin: &'a AdminService,
    pub commands: &'a Arc<CommandService>,
    pub schema: &'a Arc<ServedSchema>,
}

fn str_of<'v>(args: &'v Value, key: &str) -> Option<&'v str> {
    args.get(key).and_then(Value::as_str).filter(|s| !s.is_empty())
}

fn required<'v>(args: &'v Value, key: &str) -> GatewayResult<&'v str> {
    str_of(args, key).ok_or_else(|| GatewayError::bad_request(format!("{key} is required")))
}

/// The names of a path of folders: CRM/Presales → [CRM, Presales]
fn split_path(path: &str) -> Vec<String> {
    path.split('/')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(str::to_owned)
        .collect()
}

/// The path of the folder of each item (its folders' names from the top), by id
fn folder_paths(items: &[Value]) -> HashMap<String, String> {
    let by_id: HashMap<&str, &Value> = items.iter().filter_map(|i| Some((i["id"].as_str()?, i))).collect();
    let mut out = HashMap::new();
    for item in items {
        let Some(id) = item["id"].as_str() else { continue };
        let mut parts = Vec::new();
        let mut seen = BTreeSet::new();
        let mut parent = item["parentId"].as_str();
        while let Some(p) = parent {
            if !seen.insert(p) {
                break;
            }
            let Some(folder) = by_id.get(p) else { break };
            parts.push(folder["name"].as_str().unwrap_or_default().to_owned());
            parent = folder["parentId"].as_str();
        }
        parts.reverse();
        out.insert(id.to_owned(), parts.join("/"));
    }
    out
}

impl Work<'_> {
    fn path(&self) -> &str {
        &self.schema.path
    }

    /// The items of the workbench of this schema
    fn items(&self, ctx: &Ctx) -> GatewayResult<(Vec<Value>, Value)> {
        let all = self.admin.workbench(&ctx.principal, Some(self.path()))?;
        let items = all["items"]
            .as_array()
            .map(|l| {
                l.iter()
                    .filter(|i| i["schema"].as_str() == Some(self.path()))
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        Ok((items, all))
    }

    pub async fn call(&self, ctx: &Ctx, name: &str, args: &Value) -> GatewayResult<Value> {
        let who = &ctx.principal;
        let path = self.path().to_owned();
        let a = self.admin;
        match name {
            "docs_search" => {
                let limit = args.get("limit").and_then(Value::as_u64).map_or(8, |l| l.clamp(1, 30));
                let limit = usize::try_from(limit).unwrap_or(8);
                Ok(super::docs::search(
                    required(args, "text")?,
                    str_of(args, "section"),
                    limit,
                ))
            }
            "docs_read" => {
                let uri = required(args, "uri")?;
                super::docs::read(uri).ok_or_else(|| {
                    GatewayError::not_found(format!("no page {uri} in the documentation (docs_search finds them)"))
                })
            }
            "workbench_list" => self.workbench_list(ctx, args),
            "workbench_get" => self.workbench_get(ctx, args),
            "workbench_save" => self.workbench_save(ctx, args),
            "workbench_remove" => self.workbench_remove(ctx, args),
            "model_get" => {
                let (text, version) = a.read_schema(who, &path, true)?;
                Ok(json!({ "text": text, "version": version }))
            }
            "model_patch" => {
                let mut patch = Map::new();
                for key in ["op", "at", "value", "to", "expected"] {
                    if let Some(v) = args.get(key) {
                        patch.insert(key.into(), v.clone());
                    }
                }
                a.patch_schema(who, &path, &Value::Object(patch)).await
            }
            "model_references" => a.references(who, &path, args.get("at")),
            "model_validate" => a.validate(who, str_of(args, "text")),
            "model_history" => {
                let mut query = BTreeMap::new();
                for key in ["since", "target", "kind", "cursor"] {
                    if let Some(v) = str_of(args, key) {
                        query.insert(key.to_owned(), v.to_owned());
                    }
                }
                if let Some(limit) = args.get("limit").and_then(Value::as_u64) {
                    query.insert("limit".to_owned(), limit.to_string());
                }
                a.history(who, &path, &query)
            }
            "model_review" => self.review(ctx, args),
            "model_agents_view" => a.add_agents_view(who, &path).await,
            "project_list" => a.projects(who, &path),
            "project_get" => a.project_content(who, &path, required(args, "name")?),
            "project_create" => a.create_project(who, &path, args).await,
            "project_element_save" => {
                let op = if args.get("replace").and_then(Value::as_bool) == Some(true) {
                    "set"
                } else {
                    "add"
                };
                a.save_project_element(who, &path, args, op).await
            }
            "project_element_rename" => a.change_project_element(who, &path, args, "rename").await,
            "project_element_remove" => a.change_project_element(who, &path, args, "remove").await,
            "project_function_test" => a.function_tests(who, &path, args).await,
            "command_list" => self.commands.summary(who, &path),
            "command_preview" => {
                self.commands
                    .preview(who, &path, required(args, "command")?, args)
                    .await
            }
            "command_run" => Ok(self.commands.run(who, &path, required(args, "command")?, args).await?.1),
            "job_list" => self.commands.jobs(who, &path),
            "job_get" => self.commands.job(who, &path, required(args, "id")?),
            "export_storages" => self.schema.export_storages(ctx),
            "export_query" => self.schema.export_whole(ctx, args).await,
            stage if stage.starts_with("stage_backup_") => {
                super::backups::refuse_for_agents(args)?;
                self.schema
                    .stage_backup(ctx, stage.trim_start_matches("stage_backup_"), args)
                    .await
            }
            backup if backup.starts_with("backup_") => {
                super::backups::refuse_for_agents(args)?;
                self.schema
                    .backup(ctx, backup.trim_start_matches("backup_"), args)
                    .await
            }
            other => Err(GatewayError::not_found(format!("unknown tool \"{other}\""))),
        }
    }

    fn workbench_list(&self, ctx: &Ctx, args: &Value) -> GatewayResult<Value> {
        let (items, all) = self.items(ctx)?;
        let paths = folder_paths(&items);
        let kind = str_of(args, "kind");
        let under = str_of(args, "folder").map(|f| split_path(f).join("/"));
        let listed: Vec<Value> = items
            .iter()
            .filter(|i| kind.is_none_or(|k| i["kind"].as_str() == Some(k)))
            .filter_map(|i| {
                let id = i["id"].as_str()?;
                let folder = paths.get(id).cloned().unwrap_or_default();
                if let Some(under) = &under
                    && folder != *under
                    && !folder.starts_with(&format!("{under}/"))
                {
                    return None;
                }
                let mut out = json!({ "id": id, "kind": i["kind"], "name": i["name"], "folder": folder });
                for key in ["mode", "description", "version", "parentId"] {
                    if let Some(v) = i.get(key).filter(|v| !v.is_null() && *v != "") {
                        out[key] = v.clone();
                    }
                }
                Some(out)
            })
            .collect();
        let mut out = json!({ "version": all["version"], "items": listed });
        if let Some(problems) = all.get("problems") {
            out["problems"] = problems.clone();
        }
        Ok(out)
    }

    fn workbench_get(&self, ctx: &Ctx, args: &Value) -> GatewayResult<Value> {
        let (items, _) = self.items(ctx)?;
        if let Some(id) = str_of(args, "id") {
            return items.into_iter().find(|i| i["id"].as_str() == Some(id)).ok_or_else(|| {
                GatewayError::not_found(format!("no item {id} in the workbench of \"{}\"", self.path()))
            });
        }
        let path = required(args, "path").map_err(|_| GatewayError::bad_request("id or path is required"))?;
        let mut parts = split_path(path);
        let name = parts.pop().unwrap_or_default();
        let folder = parts.join("/");
        let paths = folder_paths(&items);
        let kind = str_of(args, "kind");
        let found: Vec<Value> = items
            .into_iter()
            .filter(|i| i["name"].as_str() == Some(name.as_str()))
            .filter(|i| kind.is_none_or(|k| i["kind"].as_str() == Some(k)))
            .filter(|i| {
                i["id"]
                    .as_str()
                    .and_then(|id| paths.get(id))
                    .is_some_and(|f| *f == folder)
            })
            .collect();
        match found.len() {
            1 => Ok(found.into_iter().next().unwrap_or_default()),
            0 => Err(GatewayError::not_found(format!(
                "no item {path} in the workbench of \"{}\"",
                self.path()
            ))),
            _ => Err(GatewayError::bad_request(format!(
                "{path} names more than one item: say its kind ({})",
                found
                    .iter()
                    .filter_map(|i| i["kind"].as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            ))),
        }
    }

    fn workbench_save(&self, ctx: &Ctx, args: &Value) -> GatewayResult<Value> {
        let incoming = args
            .get("items")
            .and_then(Value::as_array)
            .filter(|l| !l.is_empty())
            .ok_or_else(|| GatewayError::bad_request("items is a list of items"))?;
        let (items, _) = self.items(ctx)?;
        let paths = folder_paths(&items);
        // the folders by their path, the ones created in this save too
        let mut folders: HashMap<String, String> = items
            .iter()
            .filter(|i| i["kind"] == "folder")
            .filter_map(|i| {
                let id = i["id"].as_str()?;
                let parent = paths.get(id).cloned().unwrap_or_default();
                let name = i["name"].as_str()?;
                Some((
                    if parent.is_empty() {
                        name.to_owned()
                    } else {
                        format!("{parent}/{name}")
                    },
                    id.to_owned(),
                ))
            })
            .collect();
        let mut out: Vec<Value> = Vec::new();
        let mut folder_of = |path: &str, out: &mut Vec<Value>| -> Option<String> {
            let parts = split_path(path);
            let mut parent: Option<String> = None;
            let mut so_far = String::new();
            for part in parts {
                so_far = if so_far.is_empty() {
                    part.clone()
                } else {
                    format!("{so_far}/{part}")
                };
                let id = match folders.get(&so_far) {
                    Some(id) => id.clone(),
                    None => {
                        let id = uuid::Uuid::new_v4().to_string();
                        let mut folder = json!({ "id": id, "schema": self.path(), "kind": "folder", "name": part });
                        if let Some(p) = &parent {
                            folder["parentId"] = Value::from(p.as_str());
                        }
                        out.push(folder);
                        folders.insert(so_far.clone(), id.clone());
                        id
                    }
                };
                parent = Some(id);
            }
            parent
        };
        for raw in incoming {
            let Some(given) = raw.as_object() else {
                return Err(GatewayError::bad_request("every item is an object"));
            };
            let mut item = given.clone();
            let kind = item.get("kind").and_then(Value::as_str).unwrap_or_default().to_owned();
            if !KINDS.contains(&kind.as_str()) {
                return Err(GatewayError::bad_request(format!(
                    "kind is one of {} (a script is a query in mode script)",
                    KINDS.join(", ")
                )));
            }
            let name = item.get("name").and_then(Value::as_str).unwrap_or_default().to_owned();
            if let Some(folder) = item.remove("folder")
                && let Some(folder) = folder.as_str()
            {
                match folder_of(folder, &mut out) {
                    Some(parent) => item.insert("parentId".into(), Value::from(parent)),
                    None => item.remove("parentId"),
                };
            }
            item.insert("schema".into(), Value::from(self.path()));
            if item.get("id").and_then(Value::as_str).is_none_or(str::is_empty) {
                // the one of the same kind and name in that folder, else a new one
                let parent = item.get("parentId").and_then(Value::as_str);
                let same = items.iter().find(|i| {
                    i["kind"].as_str() == Some(kind.as_str())
                        && i["name"].as_str() == Some(name.as_str())
                        && i["parentId"].as_str() == parent
                });
                let id = same
                    .and_then(|i| i["id"].as_str())
                    .map_or_else(|| uuid::Uuid::new_v4().to_string(), str::to_owned);
                item.insert("id".into(), Value::from(id));
            }
            if kind == "query" {
                for (key, default) in [("mode", "query"), ("query", ""), ("script", "")] {
                    item.entry(key).or_insert_with(|| Value::from(default));
                }
                // the IDE keeps data and options as JSON texts
                for key in ["data", "options"] {
                    let value = item.remove(key).unwrap_or_else(|| json!({}));
                    let text = match value {
                        Value::String(s) => s,
                        Value::Null => "{}".to_owned(),
                        other => serde_json::to_string_pretty(&other).unwrap_or_else(|_| "{}".into()),
                    };
                    item.insert(key.into(), Value::from(text));
                }
            }
            out.push(Value::Object(item));
        }
        self.admin.put_items(&ctx.principal, &json!({ "items": out }))
    }

    fn workbench_remove(&self, ctx: &Ctx, args: &Value) -> GatewayResult<Value> {
        let ids: Vec<String> = args
            .get("ids")
            .and_then(Value::as_array)
            .map(|l| l.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect())
            .unwrap_or_default();
        if ids.is_empty() {
            return Err(GatewayError::bad_request("ids is a list of ids"));
        }
        let (items, _) = self.items(ctx)?;
        let known: BTreeSet<&str> = items.iter().filter_map(|i| i["id"].as_str()).collect();
        let unknown: Vec<&str> = ids
            .iter()
            .map(String::as_str)
            .filter(|id| !known.contains(id))
            .collect();
        if !unknown.is_empty() {
            return Err(GatewayError::not_found(format!(
                "no item {} in the workbench of \"{}\"",
                unknown.join(", "),
                self.path()
            )));
        }
        self.admin.remove_items(&ctx.principal, &json!({ "ids": ids }))
    }

    fn review(&self, ctx: &Ctx, args: &Value) -> GatewayResult<Value> {
        let domain = self.schema.domain(ctx)?;
        let only: Option<BTreeSet<String>> = args
            .get("entities")
            .and_then(Value::as_array)
            .map(|l| l.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect());
        let worst = match str_of(args, "severity") {
            Some("error") => 0,
            Some("warning") => 1,
            _ => 2,
        };
        let views = self.schema.views_pii().unwrap_or(Value::Null);
        Ok(review_with_views(&domain, &views, only.as_ref(), worst))
    }
}

fn severity_rank(severity: &str) -> u8 {
    match severity {
        "error" => 0,
        "warning" => 1,
        _ => 2,
    }
}

/// The findings of a domain (as schema_domain gives it): only of some entities, and of a severity or worse
pub fn review(domain: &Value, only: Option<&BTreeSet<String>>, worst: u8) -> Value {
    review_with_views(domain, &Value::Null, only, worst)
}

/// The same, with the views of the schema (`{ views: [{ name, pii }], piiMarked }`, Operations::views_pii): one that
/// masks the personal data (pii) when no property says it is (all of the review only)
#[allow(clippy::too_many_lines)]
pub fn review_with_views(domain: &Value, views: &Value, only: Option<&BTreeSet<String>>, worst: u8) -> Value {
    let mut findings: Vec<Value> = Vec::new();
    let mut add = |severity: &str, rule: &str, at: Vec<String>, message: String| {
        if severity_rank(severity) <= worst {
            findings.push(json!({ "severity": severity, "rule": rule, "at": at, "message": message }));
        }
    };
    let entities: Vec<&Value> = domain["entities"]
        .as_array()
        .map(|l| l.iter().collect())
        .unwrap_or_default();
    let by_name: HashMap<&str, &Value> = entities
        .iter()
        .filter_map(|e| Some((e["name"].as_str()?, *e)))
        .collect();
    let props_of = |e: &Value| -> BTreeSet<String> {
        e["properties"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["name"].as_str().map(str::to_owned))
            .collect()
    };
    let enums: BTreeSet<&str> = domain["enums"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|e| e["name"].as_str())
        .collect();
    let mut used_enums: BTreeSet<String> = BTreeSet::new();
    let at = |parts: &[&str]| -> Vec<String> {
        let mut out = vec!["domain".to_owned(), "entities".to_owned()];
        out.extend(parts.iter().map(|p| (*p).to_owned()));
        out
    };
    for entity in &entities {
        let name = entity["name"].as_str().unwrap_or_default();
        let properties = entity["properties"].as_array().cloned().unwrap_or_default();
        for p in &properties {
            if let Some(e) = p["enum"].as_str() {
                used_enums.insert(e.to_owned());
            }
        }
        if only.is_some_and(|o| !o.contains(name)) || entity["abstract"] == true {
            continue;
        }
        let own = |p: &&Value| p.get("inheritedFrom").is_none();
        if entity["description"].as_str().is_none_or(str::is_empty) {
            add(
                "info",
                "entityDescription",
                at(&[name]),
                format!("{name} has no description"),
            );
        }
        if entity["primaryKey"].as_array().is_none_or(Vec::is_empty) {
            add(
                "warning",
                "primaryKey",
                at(&[name]),
                format!("{name} has no primary key"),
            );
        }
        let undescribed: Vec<&str> = properties
            .iter()
            .filter(own)
            .filter(|p| p["description"].as_str().is_none_or(str::is_empty))
            .filter_map(|p| p["name"].as_str())
            .collect();
        if !undescribed.is_empty() {
            add(
                "info",
                "propertyDescription",
                at(&[name, "properties"]),
                format!(
                    "{name}: {} without a description: {}",
                    undescribed.len(),
                    undescribed.join(", ")
                ),
            );
        }
        let unbounded: Vec<&str> = properties
            .iter()
            .filter(own)
            .filter(|p| p["type"] == "string" && p.get("length").is_none() && p.get("enum").is_none())
            .filter_map(|p| p["name"].as_str())
            .collect();
        if !unbounded.is_empty() {
            add(
                "info",
                "stringLength",
                at(&[name, "properties"]),
                format!("{name}: texts without a length: {}", unbounded.join(", ")),
            );
        }
        for p in properties.iter().filter(own) {
            if let Some(e) = p["enum"].as_str()
                && !enums.contains(e)
            {
                let pname = p["name"].as_str().unwrap_or_default();
                add(
                    "error",
                    "unknownEnum",
                    at(&[name, "properties", pname]),
                    format!("{name}.{pname}: the enum {e} doesn't exist"),
                );
            }
        }
        let own_props = props_of(entity);
        for r in entity["relations"].as_array().into_iter().flatten() {
            let rname = r["name"].as_str().unwrap_or_default();
            let place = at(&[name, "relations", rname]);
            let Some(target_name) = r["entity"].as_str() else {
                continue;
            };
            let Some(target) = by_name.get(target_name) else {
                add(
                    "error",
                    "relationEntity",
                    place,
                    format!("{name}.{rname}: the entity {target_name} doesn't exist"),
                );
                continue;
            };
            let simple = |s: &str| !s.contains(',');
            if let Some(from) = r["from"].as_str().filter(|f| simple(f))
                && !own_props.contains(from)
            {
                add(
                    "error",
                    "relationFrom",
                    place.clone(),
                    format!("{name}.{rname}: from {from} is not a property of {name}"),
                );
            }
            if let Some(to) = r["to"].as_str().filter(|t| simple(t))
                && !props_of(target).contains(to)
            {
                add(
                    "error",
                    "relationTo",
                    place.clone(),
                    format!("{name}.{rname}: to {to} is not a property of {target_name}"),
                );
            }
            // λORM gives the other entity the inverse relation named by target; without it, the other side can't
            // navigate back
            let has_inverse = r["target"].as_str().is_some_and(|t| !t.is_empty())
                || target["relations"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .any(|q| q["entity"].as_str() == Some(name) && q["from"] == r["to"] && q["to"] == r["from"]);
            if !has_inverse {
                add(
                    "info",
                    "inverseRelation",
                    place,
                    format!("{name}.{rname}: no target, {target_name} can't navigate back to {name}"),
                );
            }
        }
    }
    // the enums are of the whole domain: reviewed only when it is asked whole
    for e in domain["enums"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|_| only.is_none())
    {
        let ename = e["name"].as_str().unwrap_or_default();
        let place = vec!["domain".to_owned(), "enums".to_owned(), ename.to_owned()];
        if e["values"].as_array().is_none_or(Vec::is_empty) {
            add(
                "warning",
                "emptyEnum",
                place.clone(),
                format!("the enum {ename} has no values"),
            );
        }
        if !used_enums.contains(ename) {
            add(
                "info",
                "unusedEnum",
                place,
                format!("no property uses the enum {ename}"),
            );
        }
    }
    let marked = |list: &Value| {
        list.as_array().into_iter().flatten().any(|e| {
            e["properties"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|p| p.get("pii").is_some_and(|v| !v.is_null()))
        })
    };
    let pii_marked =
        views["piiMarked"].as_bool().unwrap_or(false) || marked(&domain["entities"]) || marked(&domain["abstracts"]);
    for view in views["views"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|_| only.is_none())
    {
        let vname = view["name"].as_str().unwrap_or_default();
        let pii = view["pii"].as_str().unwrap_or_default();
        if !pii.is_empty() && pii != "none" && !pii_marked {
            add(
                "warning",
                "piiUnmarked",
                vec!["infrastructure".to_owned(), "views".to_owned(), vname.to_owned()],
                format!(
                    "the view {vname} applies pii: {pii}, but no property of the domain says pii: it hides nothing (mark the personal data with pii)"
                ),
            );
        }
    }
    let mut summary = Map::new();
    for severity in ["error", "warning", "info"] {
        let n = findings.iter().filter(|f| f["severity"] == severity).count();
        summary.insert(severity.into(), Value::from(n));
    }
    findings.sort_by_key(|f| severity_rank(f["severity"].as_str().unwrap_or_default()));
    json!({ "summary": summary, "findings": findings })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_has_examples_that_fit_its_input() {
        let all = tools();
        let mut names: Vec<&str> = all.iter().map(|t| t.name).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), all.len(), "a tool twice");
        for tool in &all {
            assert!(!tool.examples.is_empty(), "{} has no examples", tool.name);
            for e in &tool.examples {
                let given = e.request.as_object().unwrap();
                for key in given.keys() {
                    assert!(
                        tool.properties.get(key).is_some(),
                        "{} / {}: {key} isn't a property",
                        tool.name,
                        e.name
                    );
                }
                for key in tool.required {
                    assert!(given.contains_key(*key), "{} / {}: lacks {key}", tool.name, e.name);
                }
            }
        }
        for write in [
            "workbench_save",
            "workbench_remove",
            "model_patch",
            "project_element_save",
            "command_run",
        ] {
            assert!(writes(write), "{write}");
        }
        for read in [
            "workbench_list",
            "model_get",
            "model_review",
            "command_preview",
            "job_get",
        ] {
            assert!(is_work_tool(read) && !writes(read), "{read}");
        }
    }

    #[test]
    fn folders_by_path() {
        let items = vec![
            json!({ "id": "a", "kind": "folder", "name": "CRM" }),
            json!({ "id": "b", "kind": "folder", "name": "Presales", "parentId": "a" }),
            json!({ "id": "c", "kind": "diagram", "name": "Presales", "parentId": "b" }),
            json!({ "id": "d", "kind": "query", "name": "Top" }),
        ];
        let paths = folder_paths(&items);
        assert_eq!(paths["c"], "CRM/Presales");
        assert_eq!(paths["b"], "CRM");
        assert_eq!(paths["d"], "");
        assert_eq!(split_path(" CRM / Presales/ "), vec!["CRM", "Presales"]);
    }

    #[test]
    fn a_review_finds_what_is_wrong() {
        let domain = json!({
            "entities": [
                { "name": "Orders", "description": "An order", "primaryKey": ["id"],
                  "properties": [
                      { "name": "id", "type": "integer", "description": "Its id" },
                      { "name": "customerId", "type": "string", "length": 5, "description": "Its customer" },
                      { "name": "notes", "type": "string" },
                      { "name": "status", "type": "string", "enum": "Nope", "description": "Its status" }
                  ],
                  "relations": [
                      { "name": "customer", "type": "oneToMany", "from": "customerId", "entity": "Customers", "to": "id" },
                      { "name": "lines", "type": "manyToOne", "from": "id", "entity": "Lines", "to": "orderId" }
                  ] },
                { "name": "Customers", "primaryKey": [],
                  "properties": [{ "name": "code", "type": "string", "length": 5, "description": "Its code" }] }
            ],
            "enums": [{ "name": "Unused", "values": [] }]
        });
        let all = review(&domain, None, 2);
        let rules: Vec<&str> = all["findings"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|f| f["rule"].as_str())
            .collect();
        for rule in [
            "unknownEnum",
            "relationEntity",
            "relationTo",
            "primaryKey",
            "emptyEnum",
            "entityDescription",
            "propertyDescription",
            "stringLength",
            "inverseRelation",
            "unusedEnum",
        ] {
            assert!(rules.contains(&rule), "{rule} in {rules:?}");
        }
        assert_eq!(all["findings"][0]["severity"], "error");
        let errors = review(&domain, None, 0);
        assert!(
            errors["findings"]
                .as_array()
                .unwrap()
                .iter()
                .all(|f| f["severity"] == "error")
        );
        assert_eq!(errors["summary"]["error"], all["summary"]["error"]);
        let one = review(&domain, Some(&BTreeSet::from(["Customers".to_owned()])), 2);
        assert!(
            one["findings"]
                .as_array()
                .unwrap()
                .iter()
                .all(|f| f["at"][2] == "Customers")
        );
    }
}
