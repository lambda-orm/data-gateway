//! The MCP of management (`{basePath}/admin/mcp` on the `management` port): each endpoint of `/admin` is a tool, run
//! with the permissions of the credential (the same checks as REST). JSON-RPC 2.0 messages in, answers out.

use std::sync::Arc;

use serde_json::{Value, json};

use super::admin::AdminService;
use super::commands::{COMMANDS, CommandService};
use super::mcp::{PROTOCOL_VERSIONS, destructive, failure, read_only, rpc_failure, rpc_result, success};
use super::tool_examples::{admin_examples, attach};
use super::tool_outputs::admin_tool;
use crate::domain::auth::Principal;
use crate::domain::error::GatewayError;

/// The MCP server of management for one caller
pub struct AdminMcpServer<'a> {
    pub admin: &'a AdminService,
    pub commands: &'a Arc<CommandService>,
    /// mcp.adminWrites: the tools that write are offered
    pub writes: bool,
}

/// The tools that write: only with mcp.adminWrites (DATA_GATEWAY.md §11.6: an agent proposes a change, a person
/// applies it; a preview is a read)
const WRITES: &[&str] = &[
    "admin_workspace_create",
    "admin_workspace_remove",
    "admin_schema_put",
    "admin_schema_patch",
    "admin_variables_set",
    "admin_command_run",
    // it doesn't write, but it opens a connection to where it is told
    "admin_connection_test",
];

/// The permissions that let a credential use each tool of the MCP of management (any of them; none: any credential of
/// management), for the catalog of tools (tool_catalog.rs); each tool checks them again when it runs
pub(crate) fn tool_permissions(name: &str) -> &'static [&'static str] {
    const READ_SCHEMA: &[&str] = &["config.read", "domain.read", "infrastructure.read", "application.read"];
    match name {
        "admin_workspace_create" | "admin_workspace_remove" => &["schema.admin"],
        "admin_schema_get" | "admin_references" => READ_SCHEMA,
        "admin_schema_put" => &["config.write"],
        "admin_schema_patch" => &[
            "domain.write",
            "infrastructure.write",
            "application.write",
            "config.write",
        ],
        "admin_variables" | "admin_structure" | "admin_sources_check" => &["infrastructure.read"],
        "admin_variables_set" | "admin_connection_test" => &["infrastructure.write"],
        "admin_files" | "admin_file_content" => &["state.read", "sourceCode.read"],
        "admin_commands" | "admin_command_preview" | "admin_jobs" | "admin_job" => &["ddl", "config.read"],
        "admin_command_run" => &["ddl", "destructive", "config.write", "write"],
        "admin_build" => &["sourceCode.read"],
        "admin_validate" => &["config.read"],
        _ => &[],
    }
}

/// The tools of the MCP of management: name, title and whether it changes something (then it needs mcp.adminWrites)
pub(crate) fn admin_tools() -> Vec<(&'static str, &'static str, bool)> {
    tools()
        .into_iter()
        .map(|t| (t.name, t.title, WRITES.contains(&t.name)))
        .collect()
}

struct AdminTool {
    name: &'static str,
    title: &'static str,
    description: &'static str,
    properties: Value,
    required: &'static [&'static str],
    annotations: Value,
}

fn schema_arg() -> Value {
    json!({ "type": "string", "description": "The route of the schema (its workspace): northwind, iot/v1; empty for the one at the root" })
}

fn at_arg() -> Value {
    json!({ "type": "array", "items": { "type": "string" }, "description": "The path of names of the element: [\"domain\", \"entities\", \"Orders\"]" })
}

fn changes() -> Value {
    json!({ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false })
}

fn tools() -> Vec<AdminTool> {
    let schema_only = || json!({ "schema": schema_arg() });
    vec![
        AdminTool {
            name: "admin_me",
            title: "Who am I",
            description: "Who the credential is in management: its roles and what they let it do, by schema.",
            properties: json!({}),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_workspaces",
            title: "Workspaces",
            description: "The schemas of the gateway (their workspaces) the credential can see, with their state.",
            properties: json!({}),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_workspace_create",
            title: "Create a workspace",
            description: "A new workspace under orm.workspacePath, empty or a copy of another schema, served at once (schema.admin).",
            properties: json!({
                "path": { "type": "string", "description": "The route of the new schema, like iot/v1" },
                "copyOf": { "type": "string", "description": "The schema it copies (none: a template)" },
                "template": { "type": "string", "description": "The template when it copies none (empty)" },
                "name": { "type": "string" },
                "description": { "type": "string" }
            }),
            required: &["path"],
            annotations: changes(),
        },
        AdminTool {
            name: "admin_workspace_remove",
            title: "Remove a workspace",
            description: "Stops a schema and moves its workspace to .trash (schema.admin). confirm is its route again.",
            properties: json!({ "schema": schema_arg(), "confirm": { "type": "string", "description": "The route of the schema, to confirm" } }),
            required: &["schema", "confirm"],
            annotations: destructive(),
        },
        AdminTool {
            name: "admin_schema_get",
            title: "Schema",
            description: "The lambdaORM.yaml of a schema: { text, version } (version for admin_schema_put). A view in a file of its own is only its name and its file, unless complete.",
            properties: json!({
                "schema": schema_arg(),
                "complete": { "type": "boolean", "description": "With the views as they are in their files: to read them or for admin_schema_patch, not for admin_schema_put" }
            }),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_schema_put",
            title: "Write the schema",
            description: "Writes the whole lambdaORM.yaml of a schema, if it is still the version read (version) and stays valid; the schema reloads.",
            properties: json!({
                "schema": schema_arg(),
                "text": { "type": "string", "description": "The lambdaORM.yaml" },
                "version": { "type": "string", "description": "The version admin_schema_get gave" }
            }),
            required: &["text"],
            annotations: destructive(),
        },
        AdminTool {
            name: "admin_schema_patch",
            title: "Change the schema",
            description: "One change of one element of the lambdaORM.yaml ({ op: set|add|remove|rename, at, value?, to?, expected? }), keeping the rest of the file; only if it stays valid.",
            properties: json!({
                "schema": schema_arg(),
                "op": { "type": "string", "enum": ["set", "add", "remove", "rename"] },
                "at": at_arg(),
                "value": { "description": "set: the element as it will be; add: the new item (with its name)" },
                "to": { "type": "string", "description": "Its new name (rename)" },
                "expected": { "description": "What it was when read: the change fails if it is not" }
            }),
            required: &["op", "at"],
            annotations: destructive(),
        },
        AdminTool {
            name: "admin_references",
            title: "References",
            description: "Where an element of the schema is referred to (before renaming or removing it).",
            properties: json!({ "schema": schema_arg(), "at": at_arg() }),
            required: &["at"],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_variables",
            title: "Variables",
            description: "The variables of the .env of a schema: their names and whether they are set (never their values).",
            properties: schema_only(),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_variables_set",
            title: "Set variables",
            description: "Sets and removes variables of the .env of a schema and reloads it (infrastructure.write).",
            properties: json!({
                "schema": schema_arg(),
                "set": { "type": "object", "description": "{ NAME: value }" },
                "remove": { "type": "array", "items": { "type": "string" }, "description": "Names to remove" }
            }),
            required: &[],
            annotations: destructive(),
        },
        AdminTool {
            name: "admin_files",
            title: "Files",
            description: "The files of the workspace of a schema, in a folder.",
            properties: json!({ "schema": schema_arg(), "dir": { "type": "string", "description": "A folder of the workspace (none: its root)" } }),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_file_content",
            title: "File content",
            description: "The text of a file of the workspace of a schema.",
            properties: json!({ "schema": schema_arg(), "path": { "type": "string", "description": "The file, in the workspace" } }),
            required: &["path"],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_commands",
            title: "Commands",
            description: "The commands of a schema (fetch, push, migrate, seed, …) and what the credential can run.",
            properties: schema_only(),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_command_preview",
            title: "Preview a command",
            description: "What a command that changes the databases (push, drop, import, migrate, seed, pull, introspect, …) would run: its sentences, and a previewId to run exactly that.",
            properties: json!({
                "schema": schema_arg(),
                "command": { "type": "string", "enum": COMMANDS },
                "stage": { "type": "string" },
                "source": { "type": "string", "description": "Only the entities of this source" },
                "entities": { "type": "array", "items": { "type": "string" }, "description": "Only these entities" },
                "data": { "description": "The data to import (import)" }
            }),
            required: &["command"],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_command_run",
            title: "Run a command",
            description: "Runs a command of a schema; the ones that change the databases run only what their preview showed (previewId). It answers its job (admin_job).",
            properties: json!({
                "schema": schema_arg(),
                "command": { "type": "string", "enum": COMMANDS },
                "previewId": { "type": "string", "description": "What admin_command_preview gave (push, drop, import, migrate, seed, …)" },
                "stage": { "type": "string" },
                "source": { "type": "string" },
                "entities": { "type": "array", "items": { "type": "string" } },
                "allowDestructive": { "type": "boolean", "description": "push, migrate: also what loses data (the action destructive)" },
                "save": { "type": "boolean", "description": "export: also keep it in the workspace" },
                "functions": { "description": "test: the functions to test" },
                "queries": { "type": "boolean", "description": "test: also plan every query of the projects; the result is then { functions, queries }" }
            }),
            required: &["command"],
            annotations: destructive(),
        },
        AdminTool {
            name: "admin_jobs",
            title: "Jobs",
            description: "The jobs of the commands of a schema.",
            properties: schema_only(),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_job",
            title: "Job",
            description: "One job of a command: its state and its result.",
            properties: json!({ "schema": schema_arg(), "id": { "type": "string" } }),
            required: &["id"],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_build",
            title: "Build the code",
            description: "The code of the domain of a schema for a language (its model and repositories), as dgw build: the files, with their text (content).",
            properties: json!({
                "schema": schema_arg(),
                "language": { "type": "string", "enum": ["node", "go", "csharp", "java", "kotlin", "rust", "python"] },
                "model": { "type": "boolean" },
                "repositories": { "type": "boolean" },
                "view": { "type": "string" },
                "namespace": { "type": "string" },
                "jpa": { "type": "boolean" },
                "allRoles": { "type": "boolean", "description": "Each role of the view in its folder" },
                "write": { "type": "boolean", "description": "Also write them in the workspace" }
            }),
            required: &[],
            annotations: changes(),
        },
        AdminTool {
            name: "admin_structure",
            title: "Structure of the databases",
            description: "The tables or collections of the sources of a schema, as they are in the databases (infrastructure.read).",
            properties: json!({ "schema": schema_arg(), "source": { "type": "string" }, "stage": { "type": "string" } }),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_sources_check",
            title: "Check the connections",
            description: "Opens a connection of the sources of a schema (all those with a connection, those of a stage, or the ones given) with the pools it serves with: which opened, in how many ms, and why not (infrastructure.read).",
            properties: json!({
                "schema": schema_arg(),
                "stage": { "type": "string" },
                "sources": { "type": "array", "items": { "type": "string" } },
                "timeout": { "type": "integer", "description": "ms (10 000 by default, 60 000 at most)" }
            }),
            required: &[],
            annotations: json!({ "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": true }),
        },
        AdminTool {
            name: "admin_connection_test",
            title: "Test a connection",
            description: "Opens once a connection that is not saved (a dialect and its connection, ${VARIABLES} solved as in the schema) and closes it: { ok, ms, error?, note? } (infrastructure.write).",
            properties: json!({
                "schema": schema_arg(),
                "dialect": { "type": "string", "enum": ["PostgreSQL", "MySQL", "MariaDB", "SqlServer", "Oracle", "MongoDB", "SQLjs", "Http", "Grpc", "Mcp"] },
                "connection": { "description": "As in the source: an object, or \"${VARIABLE}\" (SQLjs: the path of its file)" },
                "name": { "type": "string", "description": "The name of the source (for the messages)" },
                "timeout": { "type": "integer", "description": "ms (10 000 by default, 60 000 at most)" }
            }),
            required: &["dialect", "connection"],
            annotations: json!({ "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": true }),
        },
        AdminTool {
            name: "admin_validate",
            title: "Validate a schema",
            description: "Validates the text of a lambdaORM.yaml without writing it: its errors and warnings.",
            properties: json!({ "text": { "type": "string" } }),
            required: &["text"],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_expressions",
            title: "Expression language",
            description: "The language of λORM: its functions, operators and their types.",
            properties: json!({}),
            required: &[],
            annotations: read_only(),
        },
        AdminTool {
            name: "admin_expression_check",
            title: "Check an expression",
            description: "Checks an expression of the schema (the condition of a stage on its source, …): it parses and uses only the variables of its context.",
            properties: json!({ "expression": { "type": "string" }, "context": { "type": "string", "description": "Where it goes: stageSource (admin_expressions lists the contexts)" } }),
            required: &["expression"],
            annotations: read_only(),
        },
    ]
}

impl AdminMcpServer<'_> {
    fn instructions() -> &'static str {
        "The management of a λORM data gateway: its schemas (workspaces), their lambdaORM.yaml, variables, commands on the databases (their preview: what they would run), jobs, the code of their domain and the structure of their sources. Each tool checks the permissions of the credential. Writes are tools only when the gateway allows them (mcp.adminWrites): otherwise propose the change and a person applies it."
    }

    async fn call(&self, who: &Principal, name: &str, args: &Value) -> Result<Value, GatewayError> {
        let text = |key: &str| args.get(key).and_then(Value::as_str);
        let required = |key: &str| {
            text(key)
                .filter(|t| !t.is_empty())
                .ok_or_else(|| GatewayError::bad_request(format!("{key} is required")))
        };
        if !self.writes && WRITES.contains(&name) {
            return Err(GatewayError::not_found(format!(
                "unknown tool \"{name}\" (the tools that write need mcp.adminWrites)"
            )));
        }
        if !self.writes && name == "admin_build" && args.get("write").and_then(Value::as_bool) == Some(true) {
            return Err(GatewayError::forbidden(
                "admin_build writes in the workspace only with mcp.adminWrites",
            ));
        }
        let schema = text("schema").unwrap_or_default().to_owned();
        let a = self.admin;
        Ok(match name {
            "admin_me" => a.me(who),
            "admin_workspaces" => a.workspaces(who)?,
            "admin_workspace_create" => a.create(who, args).await?,
            "admin_workspace_remove" => a.remove(who, &schema, text("confirm")).await?,
            "admin_schema_get" => {
                let complete = args.get("complete").and_then(Value::as_bool).unwrap_or(false);
                let (text, version) = a.read_schema(who, &schema, complete)?;
                json!({ "text": text, "version": version })
            }
            "admin_schema_put" => a.write_schema(who, &schema, text("text"), text("version")).await?,
            "admin_schema_patch" => a.patch_schema(who, &schema, args).await?,
            "admin_references" => a.references(who, &schema, args.get("at"))?,
            "admin_variables" => a.variables(who, &schema)?,
            "admin_variables_set" => a.set_variables(who, &schema, args).await?,
            "admin_files" => a.files(who, &schema, text("dir"))?,
            "admin_file_content" => a.file_content(who, &schema, text("path"))?,
            "admin_commands" => self.commands.summary(who, &schema)?,
            "admin_command_preview" => self.commands.preview(who, &schema, required("command")?, args).await?,
            "admin_command_run" => self.commands.run(who, &schema, required("command")?, args).await?.1,
            "admin_jobs" => self.commands.jobs(who, &schema)?,
            "admin_job" => self.commands.job(who, &schema, required("id")?)?,
            "admin_build" => a.build(who, &schema, args).await?.to_json(true),
            "admin_structure" => a.structure(who, &schema, text("source"), text("stage")).await?,
            "admin_sources_check" => a.check_sources(who, &schema, args).await?,
            "admin_connection_test" => a.test_connection(who, &schema, args).await?,
            "admin_validate" => a.validate(who, text("text"))?,
            "admin_expressions" => a.expression_language(who)?,
            "admin_expression_check" => a.check_expression(who, args)?,
            other => return Err(GatewayError::not_found(format!("unknown tool \"{other}\""))),
        })
    }

    /// The schema the examples of the tools name (the first one the credential reads, "" for none) and an entity of it
    fn example_target(&self, who: &Principal) -> (String, Option<String>) {
        let schema = self
            .admin
            .workspaces(who)
            .ok()
            .and_then(|all| all.as_array()?.first()?.get("path")?.as_str().map(str::to_owned))
            .unwrap_or_default();
        let entity = self.admin.read_schema(who, &schema, false).ok().and_then(|(text, _)| {
            let model: serde_yaml_ng::Value = serde_yaml_ng::from_str(&text).ok()?;
            let entities = model.get("domain")?.get("entities")?.as_sequence()?;
            entities
                .iter()
                .find(|e| e.get("abstract").and_then(serde_yaml_ng::Value::as_bool) != Some(true))?
                .get("name")?
                .as_str()
                .map(str::to_owned)
        });
        (schema, entity)
    }

    /// One JSON-RPC message: its answer, or none for a notification
    pub async fn handle(&self, who: &Principal, message: &Value) -> Option<Value> {
        let method = message.get("method").and_then(Value::as_str)?;
        let id = message.get("id").cloned()?;
        let params = message.get("params").cloned().unwrap_or(Value::Null);
        let answer = match method {
            "initialize" => {
                let asked = params
                    .get("protocolVersion")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let version = if PROTOCOL_VERSIONS.contains(&asked) {
                    asked
                } else {
                    PROTOCOL_VERSIONS[1]
                };
                json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": { "name": "data-gateway-management", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": Self::instructions()
                })
            }
            "ping" | "logging/setLevel" => json!({}),
            "tools/list" => {
                // what the examples name: the first schema this credential sees, and the first entity of its domain
                let (schema, entity) = self.example_target(who);
                let tools: Vec<Value> = tools()
                    .into_iter()
                    .filter(|t| self.writes || !WRITES.contains(&t.name))
                    .map(|t| {
                        let mut annotations = t.annotations;
                        annotations["title"] = Value::from(t.title);
                        let mut input = json!({ "type": "object", "properties": t.properties, "required": t.required });
                        attach(&mut input, admin_examples(t.name, &schema, entity.as_deref()));
                        let mut tool = json!({ "name": t.name, "title": t.title, "description": t.description, "inputSchema": input, "annotations": annotations });
                        if let Some(output) = admin_tool(t.name) {
                            tool["outputSchema"] = output.schema;
                        }
                        tool
                    })
                    .collect();
                json!({ "tools": tools })
            }
            "tools/call" => {
                let name = params.get("name").and_then(Value::as_str).unwrap_or_default();
                let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                match self.call(who, name, &args).await {
                    Ok(result) => success(result, admin_tool(name).map(|o| o.wrap)),
                    Err(error) if error.status == 404 && error.message.starts_with("unknown tool") => {
                        return Some(rpc_failure(&id, -32602, &error.message));
                    }
                    Err(error) => failure(&error),
                }
            }
            "resources/list" => json!({ "resources": [] }),
            "prompts/list" => json!({ "prompts": [] }),
            other => return Some(rpc_failure(&id, -32601, &format!("method \"{other}\" not found"))),
        };
        Some(rpc_result(&id, answer))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_endpoint_of_management_is_a_tool() {
        let names: Vec<&str> = tools().iter().map(|t| t.name).collect();
        assert_eq!(names.len(), 24);
        for name in [
            "admin_schema_patch",
            "admin_command_preview",
            "admin_command_run",
            "admin_build",
            "admin_structure",
        ] {
            assert!(names.contains(&name), "{name}");
        }
        let mut unique = names.clone();
        unique.sort_unstable();
        unique.dedup();
        assert_eq!(unique.len(), names.len());
        for write in WRITES {
            assert!(names.contains(write), "{write}");
        }
    }

    #[test]
    fn every_tool_says_what_it_answers() {
        for tool in tools() {
            let output = admin_tool(tool.name).unwrap_or_else(|| panic!("{} has no output schema", tool.name));
            crate::application::tool_outputs::tests::check(tool.name, &output);
        }
    }

    #[test]
    fn every_tool_has_examples_that_fit_its_schema() {
        for tool in tools() {
            let examples = admin_examples(tool.name, "northwind", Some("Orders"));
            assert!(!examples.is_empty(), "{} has no examples", tool.name);
            for e in examples {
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
    }
}
