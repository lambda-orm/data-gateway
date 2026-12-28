//! The workspaces created and removed in management, the `.env` edited and the `lambdaORM.yaml` changed one element at
//! a time (orig: `create`, `remove`, `setVariables`, `patchSchema`, `references` of `adminService.ts`): what
//! `dgw schema create|delete|set|add|remove|rename`, `dgw variables` and the forms of the IDE use. A change is written
//! keeping the comments and the style of the file (`yaml_merge`), and only if the schema still loads.

use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{Value, json};

use super::{AdminService, SCHEMA_FILE, ServedSchema, dot_env_names, tracing_info, version_of, write_atomic};
use crate::application::schemas::route_issue;
use crate::application::yaml_merge;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::schema_patch::{PatchError, SchemaPatch, apply_patch, references_of};

/// The routes the transports use: a schema can't be served there
const RESERVED_SEGMENTS: &[&str] = &[
    "health", "ping", "metrics", "version", "schemas", "mcp", "sse", "messages", "status", "doc", "api-docs",
    "swagger", "asyncapi", "ui", "whoami", "typings", "admin",
];

/// The schema of a new workspace (template `empty`), without views
pub const EMPTY_SCHEMA: &str = "# A schema of λORM: https://lambda-orm.github.io/wiki/schema/SchemaDefinition/
domain:
  entities: []
  enums: []
infrastructure:
  mappings:
    - name: default
  sources: []
  stages:
    - name: default
      sources: []
";

/// The schema of a new workspace: the empty one with the view of the AI agents (domain/agents.rs)
pub fn empty_schema() -> String {
    format!("{EMPTY_SCHEMA}  views:\n{}", crate::domain::agents::agents_view_yaml())
}

/// Builds the schema of a new workspace: its route and its folder, with the settings of the configuration
pub type SchemaMaker = Arc<dyn Fn(&str, PathBuf) -> Arc<ServedSchema> + Send + Sync>;

/// Where new workspaces go (orm.workspacePath) and how their schema is made
#[derive(Clone)]
pub struct Workspaces {
    pub root: PathBuf,
    pub make: SchemaMaker,
}

fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

/// iot/v1/ → iot/v1
pub fn normalize_path(path: &str) -> String {
    path.replace('\\', "/").trim_matches('/').to_owned()
}

pub(super) fn path_issues(path: &str) -> Vec<String> {
    let mut issues = Vec::new();
    if path.is_empty() {
        issues.push("a new schema needs a route (the root is for a gateway with one schema)".into());
    }
    for segment in path.split('/').filter(|_| !path.is_empty()) {
        if segment.is_empty() || !segment.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)) {
            issues.push(format!(
                "schema path \"{path}\": segment \"{segment}\" must be [a-zA-Z0-9_.-]"
            ));
        } else if RESERVED_SEGMENTS.contains(&segment) || segment.starts_with('.') {
            issues.push(format!("schema path \"{path}\": \"{segment}\" is reserved"));
        }
    }
    issues
}

/// The section of an element: an entity is domain, a source infrastructure, the name of the schema config
fn section_of(at: &[String], access: &str) -> String {
    let section = at
        .first()
        .map(String::as_str)
        .filter(|s| ["domain", "infrastructure", "application"].contains(s))
        .unwrap_or("config");
    format!("{section}.{access}")
}

/// A value as a line of .env: quoted when it has spaces, # or quotes
fn dot_env_value(value: &str) -> GatewayResult<String> {
    if value.contains(['\r', '\n']) {
        return Err(validation("a value of .env is one line"));
    }
    if !value.chars().any(|c| c.is_whitespace() || "#\"'".contains(c)) {
        return Ok(value.to_owned());
    }
    if !value.contains('\'') {
        return Ok(format!("'{value}'"));
    }
    if !value.contains('"') {
        return Ok(format!("\"{value}\""));
    }
    Err(validation("a value of .env can't have both ' and \""))
}

/// Names that are not of a variable are refused
fn check_variable_names<'n>(names: impl Iterator<Item = &'n str>) -> GatewayResult<()> {
    let bad: Vec<&str> = names
        .filter(|n| {
            !(n.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
                && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
        })
        .collect();
    if bad.is_empty() {
        Ok(())
    } else {
        Err(validation(format!("not names of variables: {}", bad.join(", "))))
    }
}

/// The variables of a request: `{ NAME: "value" }`
fn variables_of(given: Option<&Value>, key: &str) -> GatewayResult<Vec<(String, String)>> {
    let wrong = || validation(format!("{key} is {{ NAME: \"value\" }}"));
    let set: Vec<(String, String)> = match given {
        None | Some(Value::Null) => vec![],
        Some(Value::Object(map)) => map
            .iter()
            .map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_owned())))
            .collect::<Option<_>>()
            .ok_or_else(wrong)?,
        Some(_) => return Err(wrong()),
    };
    check_variable_names(set.iter().map(|(n, _)| n.as_str()))?;
    Ok(set)
}

/// The variables set, with their value, and the ones removed
type VariableChanges = (Vec<(String, String)>, Vec<String>);

/// What a request changes of some variables: `{ set: { NAME: "value" }, remove: [NAME] }`
pub(super) fn changes_of_variables(body: &Value) -> GatewayResult<VariableChanges> {
    let set = variables_of(body.get("set"), "set")?;
    let remove: Vec<String> = match body.get("remove") {
        None | Some(Value::Null) => vec![],
        Some(Value::Array(list)) => list
            .iter()
            .map(|v| v.as_str().map(str::to_owned))
            .collect::<Option<_>>()
            .ok_or_else(|| validation("remove is a list of names"))?,
        _ => return Err(validation("remove is a list of names")),
    };
    check_variable_names(remove.iter().map(String::as_str))?;
    Ok((set, remove))
}

fn line_name(line: &str) -> Option<String> {
    dot_env_names(line).into_iter().next()
}

/// The .env with variables set (its line replaced, or added at the end) and removed; the rest of it as it is
pub fn edit_dot_env(text: &str, set: &[(String, String)], remove: &[String]) -> GatewayResult<String> {
    let mut pending: Vec<(String, String)> = set.to_vec();
    let mut out: Vec<String> = Vec::new();
    for line in text.lines() {
        match line_name(line) {
            Some(name) if remove.contains(&name) => {}
            Some(name) if pending.iter().any(|(n, _)| *n == name) => {
                let index = pending.iter().position(|(n, _)| *n == name).unwrap_or_default();
                let (name, value) = pending.remove(index);
                out.push(format!("{name}={}", dot_env_value(&value)?));
            }
            _ => out.push(line.to_owned()),
        }
    }
    for (name, value) in pending {
        out.push(format!("{name}={}", dot_env_value(&value)?));
    }
    Ok(if out.is_empty() {
        String::new()
    } else {
        out.join("\n") + "\n"
    })
}

/// How many lines one text has that the other doesn't (each way)
pub(super) fn lines_changed(before: &str, after: &str) -> (usize, usize) {
    let mut counts: std::collections::HashMap<&str, i64> = std::collections::HashMap::new();
    for line in before.lines() {
        *counts.entry(line).or_default() -= 1;
    }
    for line in after.lines() {
        *counts.entry(line).or_default() += 1;
    }
    let added = counts.values().filter(|n| **n > 0).map(|n| *n as usize).sum();
    let removed = counts.values().filter(|n| **n < 0).map(|n| (-*n) as usize).sum();
    (added, removed)
}

impl AdminService {
    /// Where new workspaces go: without it (no orm.workspacePath) none is created here
    pub fn with_workspaces(mut self, workspaces: Workspaces) -> Self {
        self.workspaces = Some(workspaces);
        self
    }

    pub(super) fn read_file(schema: &ServedSchema, path: &str) -> GatewayResult<String> {
        std::fs::read_to_string(schema.workspace.join(SCHEMA_FILE))
            .map_err(|_| GatewayError::not_found(format!("schema \"{path}\" has no {SCHEMA_FILE}")))
    }

    pub(super) fn parsed(text: &str) -> GatewayResult<Value> {
        serde_yaml_ng::from_str::<Value>(text)
            .map(|v| if v.is_null() { json!({}) } else { v })
            .map_err(|e| GatewayError::new(422, "SchemaValidationError", format!("{SCHEMA_FILE} is not YAML: {e}")))
    }

    /// The lambdaORM.yaml a new schema starts from: the template empty or a copy, with its name and description
    pub(super) fn starting_text(&self, body: &Value) -> GatewayResult<String> {
        let mut text = match (body.get("copyOf"), body.get("template").and_then(Value::as_str)) {
            (Some(Value::String(from)), _) => {
                let from = normalize_path(from);
                Self::read_file(&*self.schema(&from)?, &from)?
            }
            (Some(_), _) => return Err(validation("copyOf is the route of a schema")),
            (None, None | Some("empty")) => empty_schema(),
            (None, Some(other)) => return Err(validation(format!("unknown template \"{other}\" (empty)"))),
        };
        // what the schema is, for people: on top of a new file, or over those of the copied one
        let about: Vec<(&str, String)> = ["name", "description"]
            .into_iter()
            .filter_map(|k| {
                body.get(k)
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .map(|v| (k, v.to_owned()))
            })
            .collect();
        if !about.is_empty() {
            let mut value = Self::parsed(&text)?;
            if about.iter().any(|(k, _)| value.get(*k).is_some()) {
                for (k, v) in &about {
                    value[*k] = Value::from(v.as_str());
                }
                text = yaml_merge::merge(&text, &value);
            } else {
                let lines: Vec<&str> = text.lines().collect();
                let top = lines.iter().take_while(|l| l.starts_with('#')).count();
                let mut head: serde_json::Map<String, Value> = serde_json::Map::new();
                for (k, v) in &about {
                    head.insert((*k).to_owned(), Value::from(v.as_str()));
                }
                let about_text = serde_yaml_ng::to_string(&head).unwrap_or_default();
                let mut out: Vec<String> = lines[..top].iter().map(|l| (*l).to_owned()).collect();
                out.push(about_text.trim_end().to_owned());
                out.extend(lines[top..].iter().map(|l| (*l).to_owned()));
                text = out.join("\n") + "\n";
            }
        }
        Ok(text)
    }

    /// A new workspace under orm.workspacePath, from the template empty or a copy of another schema; served at once
    pub async fn create(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        self.require_any(principal, &["schema.admin"], None)?;
        let workspaces = self
            .workspaces
            .clone()
            .ok_or_else(|| GatewayError::new(409, "ConflictError", "new workspaces need orm.workspacePath"))?;
        let path = normalize_path(
            body.get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| validation("path is required (the route of the new schema, like iot/v1)"))?,
        );
        let mut issues = path_issues(&path);
        let existing: Vec<String> = self.directory.all().iter().map(|s| s.path.clone()).collect();
        if issues.is_empty()
            && let Some(issue) = route_issue(existing.iter().map(String::as_str), &path)
        {
            issues.push(issue);
        }
        if !issues.is_empty() {
            return Err(validation(issues.join("; ")));
        }
        // made by the wizard (wizard_preview), or from the template
        let text = match body.get("text") {
            None | Some(Value::Null) => self.starting_text(body)?,
            Some(Value::String(text)) => {
                if text.len() > self.config.max_file_bytes {
                    return Err(GatewayError::new(
                        413,
                        "PayloadTooLargeError",
                        "the text is larger than admin.maxFileBytes",
                    ));
                }
                let issues = Self::issues(text);
                if !issues.is_empty() {
                    return Err(Self::invalid(&issues));
                }
                text.clone()
            }
            Some(_) => return Err(validation("text is the lambdaORM.yaml of the new schema")),
        };
        // a copy has its projects and its views too: they are in files of their own
        let projects = match body.get("copyOf").and_then(Value::as_str) {
            Some(from) => super::projects::element_files(&text, &self.schema(&normalize_path(from))?.workspace)?,
            _ => Vec::new(),
        };
        let variables = variables_of(body.get("variables"), "variables")?;
        let env = edit_dot_env("", &variables, &[])?;
        let dir = path
            .split('/')
            .fold(workspaces.root.clone(), |dir, segment| dir.join(segment));
        let _guard = self.lock.lock().await;
        if dir.exists() {
            return Err(GatewayError::new(
                409,
                "ConflictError",
                format!("the folder of \"{path}\" already exists"),
            ));
        }
        std::fs::create_dir_all(&dir)
            .map_err(|e| GatewayError::internal(format!("{} could not be created: {e}", dir.display())))?;
        write_atomic(&dir.join(SCHEMA_FILE), text.as_bytes())?;
        for (file, content) in &projects {
            let file = dir.join(file);
            if let Some(parent) = file.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| GatewayError::internal(format!("{} could not be created: {e}", parent.display())))?;
            }
            write_atomic(&file, content)?;
        }
        if !env.is_empty() {
            write_atomic(&dir.join(".env"), env.as_bytes())?;
        }
        // where its queries and diagrams are saved
        let workbench = dir.join(super::workbench::WORKBENCH);
        let _ = std::fs::create_dir_all(&workbench).and_then(|()| {
            std::fs::write(
                workbench.join(super::workbench_files::ROOT_FILE),
                super::workbench_files::EMPTY_ROOT,
            )
        });
        let schema = (workspaces.make)(&path, dir.clone());
        if let Err(error) = self.directory.add(Arc::clone(&schema)) {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(error);
        }
        self.catalog.add_schema(&path);
        self.created
            .lock()
            .expect("created")
            .insert(path.clone(), principal.name.clone());
        // with a state: its user keeps default (default.owner) of it after a restart (a token's user, its token says)
        if let Some(access) = &self.access
            && let Err(error) = access.grant_creator(principal, &path).await
        {
            crate::infrastructure::log::warn(&format!(
                "admin: \"{}\" was not given the schema \"{path}\" it created: {}",
                principal.name, error.message
            ));
        }
        // a schema that doesn't start is served "failed", and says why: its file is fixed from here
        let _ = schema.load().await;
        tracing_info(&format!(
            "admin: \"{}\" created the workspace \"{path}\"",
            principal.name
        ));
        Ok(json!({ "path": path, "version": version_of(text.as_bytes()), "status": schema.state().status }))
    }

    /// Moves a workspace to .trash (nothing is deleted) and stops serving its schema; confirm repeats its route
    pub async fn remove(&self, principal: &Principal, path: &str, confirm: Option<&str>) -> GatewayResult<Value> {
        self.require(principal, "schema.admin", path)?;
        let schema = self.schema(path)?;
        if confirm != Some(path) {
            return Err(validation(format!(
                "to remove \"{path}\", confirm with its route (?confirm={path})"
            )));
        }
        let root = self.workspaces.as_ref().map(|w| w.root.clone()).ok_or_else(|| {
            GatewayError::new(
                409,
                "ConflictError",
                "only the workspaces under orm.workspacePath can be removed from here",
            )
        })?;
        let relative = schema
            .workspace
            .strip_prefix(&root)
            .ok()
            .filter(|r| !r.as_os_str().is_empty())
            .map(|r| {
                r.components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect::<Vec<_>>()
                    .join("__")
            })
            .ok_or_else(|| {
                GatewayError::new(
                    409,
                    "ConflictError",
                    format!("\"{path}\" is not under orm.workspacePath"),
                )
            })?;
        let _guard = self.lock.lock().await;
        let stamp = super::now_stamp();
        let target = root.join(".trash").join(format!("{relative}-{stamp}"));
        std::fs::create_dir_all(root.join(".trash"))
            .and_then(|()| std::fs::rename(&schema.workspace, &target))
            .map_err(|e| {
                GatewayError::internal(format!(
                    "{} could not be moved to .trash: {e}",
                    schema.workspace.display()
                ))
            })?;
        self.directory.remove(path);
        self.catalog.remove_schema(path);
        self.created.lock().expect("created").remove(path);
        schema.stop().await;
        let trash = format!(".trash/{relative}-{stamp}");
        tracing_info(&format!(
            "admin: \"{}\" removed the workspace \"{path}\" (to {trash})",
            principal.name
        ));
        Ok(json!({ "path": path, "trash": trash }))
    }

    /// Sets and removes variables of the .env (never answers a value) and reloads the schema with them
    pub async fn set_variables(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.write", path)?;
        let schema = self.schema(path)?;
        let (set, remove) = changes_of_variables(body)?;
        let given = schema.settings.environment.secrets();
        if let Some(name) = set
            .iter()
            .map(|(n, _)| n)
            .chain(&remove)
            .find(|n| given.contains_key(*n))
        {
            return Err(GatewayError::conflict(format!(
                "{name} is given by the deployment (a file of its secrets): it is changed there"
            )));
        }
        {
            let _guard = self.lock.lock().await;
            let file = schema.workspace.join(".env");
            let current = std::fs::read_to_string(&file).unwrap_or_default();
            write_atomic(&file, edit_dot_env(&current, &set, &remove)?.as_bytes())?;
        }
        // with the new values; a reload that fails keeps the one serving, and says why (pending)
        let _ = schema.load().await;
        let names: Vec<&str> = set.iter().map(|(n, _)| n.as_str()).collect();
        tracing_info(&format!(
            "admin: \"{}\" set {} and removed {} in {}/.env",
            principal.name,
            if names.is_empty() {
                "-".to_owned()
            } else {
                names.join(", ")
            },
            if remove.is_empty() {
                "-".to_owned()
            } else {
                remove.join(", ")
            },
            schema.label()
        ));
        schema.workspace_changed("env", &[".env".to_owned()]);
        let target: Vec<&str> = names.iter().copied().chain(remove.iter().map(String::as_str)).collect();
        self.changed(
            principal,
            &schema,
            json!({ "kind": "env.set", "target": target.join(",") }),
            None,
        );
        self.variables(principal, path)
    }

    /// One change of one element, on the lambdaORM.yaml as it is now, if that element is still as it was read
    /// (expected); written keeping the rest of the file, and only if the schema stays valid and loads. With `patches`,
    /// several changes in order and one write: all of them or none
    pub async fn patch_schema(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        let several = body.get("patches");
        let patches: Vec<SchemaPatch> = match several {
            Some(list) => serde_json::from_value(list.clone()),
            None => serde_json::from_value(body.clone()).map(|patch| vec![patch]),
        }
        .map_err(|e| validation(format!("a patch is {{ op, at, value?, to?, expected? }}: {e}")))?;
        let Some(patch) = patches.first() else {
            return Err(validation("patches has at least one change"));
        };
        for patch in &patches {
            self.require(principal, &section_of(&patch.at, "write"), path)?;
        }
        let schema = self.schema(path)?;
        let _guard = self.lock.lock().await;
        let before = Self::read_file(&schema, path)?;
        let version = version_of(before.as_bytes());
        // the views in files of their own are changed there: a patch sees the whole schema
        let written = Self::parsed(&before)?;
        let parsed_before = super::view_files::with_views(written.clone(), &schema.workspace);
        let mut after = parsed_before.clone();
        let mut references: Vec<String> = Vec::new();
        for patch in &patches {
            let patched = apply_patch(&after, patch).map_err(|error| match error {
                PatchError::Invalid(message) => validation(message),
                PatchError::NotFound(message) => GatewayError::not_found(message),
                PatchError::Conflict(message, current) => GatewayError::new(412, "PreconditionFailedError", message)
                    .with_details(json!({ "current": current, "version": version })),
            })?;
            after = patched.schema;
            for reference in patched.references {
                if !references.contains(&reference) {
                    references.push(reference);
                }
            }
        }
        let text = self
            .save_complete(&schema, &before, &written, &parsed_before, &after, vec![])
            .await?;
        // the element before and after, as written (variables unsolved), and the diff of the schema
        let renamed: Vec<String> = match (patch.op.as_str(), &patch.to) {
            ("rename", Some(to)) => patch.at[..patch.at.len() - 1]
                .iter()
                .cloned()
                .chain([to.clone()])
                .collect(),
            _ => patch.at.clone(),
        };
        let after_version = version_of(text.as_bytes());
        let versions =
            json!({ "before": super::history::short(&version), "after": super::history::short(&after_version) });
        let diff = super::history::json_diff(&parsed_before, &after, "");
        let targets: Vec<String> = patches.iter().map(|p| p.at.join("/")).collect();
        let change = if several.is_some() {
            json!({ "kind": "schema.patch", "target": targets.join(","), "diff": diff, "version": versions })
        } else {
            json!({
                "kind": "schema.patch",
                "target": targets[0],
                "op": patch.op,
                "before": if patch.op == "add" { None } else { crate::domain::schema_patch::element_at(&parsed_before, &patch.at).cloned() },
                "after": if patch.op == "remove" { None } else { crate::domain::schema_patch::element_at(&after, &renamed).cloned() },
                "diff": diff,
                "version": versions
            })
        };
        self.changed(principal, &schema, change, Some(&super::history::short(&after_version)));
        let (added, removed) = lines_changed(&before, &text);
        let done: Vec<String> = patches
            .iter()
            .map(|p| {
                let to = p.to.as_deref().map(|t| format!(" to {t}")).unwrap_or_default();
                format!("{} {}{to}", p.op, p.at.join("/"))
            })
            .collect();
        tracing_info(&format!(
            "admin: \"{}\" {} in {}/{SCHEMA_FILE}",
            principal.name,
            done.join(", "),
            schema.label()
        ));
        Ok(json!({
            "version": version_of(text.as_bytes()),
            "references": references,
            "added": added,
            "removed": removed,
            "issues": []
        }))
    }

    /// Writes a schema (complete, with its views) and the other files of the change, all or none: what doesn't load is
    /// put back. The text of its lambdaORM.yaml.
    pub(super) async fn save_complete(
        &self,
        schema: &ServedSchema,
        before: &str,
        written: &Value,
        parsed_before: &Value,
        after: &Value,
        others: Vec<super::view_files::FileChange>,
    ) -> GatewayResult<String> {
        let max_file_bytes = self.config.max_file_bytes;
        let wrong = super::view_files::file_issues(after);
        if !wrong.is_empty() {
            return Err(Self::invalid(&wrong));
        }
        let (to_write, mut files) = super::view_files::split_views(written, parsed_before, after, &schema.workspace)?;
        let text = yaml_merge::merge(before, &to_write);
        let largest = files.iter().filter_map(|f| f.content.as_ref()).map(String::len).max();
        if text.len().max(largest.unwrap_or(0)) > max_file_bytes {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                "the file would be larger than admin.maxFileBytes",
            ));
        }
        let issues = Self::issues(&text);
        if !issues.is_empty() {
            return Err(Self::invalid(&issues));
        }
        files.extend(others);
        files.push(super::view_files::FileChange {
            file: SCHEMA_FILE.to_owned(),
            content: Some(text.clone()),
        });
        let saved = super::view_files::Written::write(&schema.workspace, &files)?;
        if let Err(error) = schema.load().await {
            saved.restore()?;
            let _ = schema.load().await;
            return Err(Self::invalid(&[
                json!({ "severity": "error", "message": error.message }),
            ]));
        }
        let changed_files: Vec<String> = files.into_iter().map(|f| f.file).collect();
        schema.workspace_changed("schema", &changed_files);
        Ok(text)
    }

    /// Adds to a schema the view of the AI agents (domain/agents.rs: every entity, the personal data masked, one role
    /// per kind of agent): `added` false when it has one already (as it is: never overwritten)
    pub async fn add_agents_view(&self, principal: &Principal, path: &str) -> GatewayResult<Value> {
        use crate::domain::agents::{AGENTS_VIEW, agents_view};
        self.require(principal, &section_of(&["infrastructure".to_owned()], "write"), path)?;
        let schema = self.schema(path)?;
        let current = Self::parsed(&Self::read_file(&schema, path)?)?;
        let has = current
            .pointer("/infrastructure/views")
            .and_then(Value::as_array)
            .is_some_and(|views| views.iter().any(|v| v["name"] == AGENTS_VIEW));
        if has {
            return Ok(json!({
                "added": false,
                "message": format!("the schema has a view {AGENTS_VIEW} already: kept as it is")
            }));
        }
        let patch = json!({ "op": "add", "at": ["infrastructure", "views"], "value": agents_view() });
        let mut result = self.patch_schema(principal, path, &patch).await?;
        result["added"] = Value::Bool(true);
        Ok(result)
    }

    /// Who uses an element: what to warn about before removing or renaming it
    pub fn references(&self, principal: &Principal, path: &str, at: Option<&Value>) -> GatewayResult<Value> {
        let at: Vec<String> = at
            .and_then(Value::as_array)
            .and_then(|list| list.iter().map(|v| v.as_str().map(str::to_owned)).collect())
            .ok_or_else(|| validation("at is the path of names of the element"))?;
        self.require(principal, &section_of(&at, "read"), path)?;
        let schema = self.schema(path)?;
        let value = Self::complete_schema(&schema, path)?;
        Ok(json!({ "references": references_of(&value, &at) }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dot_env_edited() {
        let text = "# db\nA=1\nexport B=2\n\nC=3\n";
        let set = vec![
            ("B".to_owned(), "two words".to_owned()),
            ("D".to_owned(), "{\"a\":1}".to_owned()),
        ];
        assert_eq!(
            edit_dot_env(text, &set, &["C".to_owned()]).unwrap(),
            "# db\nA=1\nB='two words'\n\nD='{\"a\":1}'\n"
        );
        assert!(edit_dot_env("", &[("A".into(), "a\nb".into())], &[]).is_err());
        assert_eq!(edit_dot_env("A=1\n", &[], &["A".to_owned()]).unwrap(), "");
    }

    #[test]
    fn routes() {
        assert_eq!(normalize_path("/iot/v1/"), "iot/v1");
        assert!(path_issues("iot/v1").is_empty());
        assert_eq!(path_issues("iot/admin").len(), 1);
        assert_eq!(path_issues("a b").len(), 1);
        assert_eq!(path_issues("").len(), 1);
        assert_eq!(section_of(&["domain".into()], "write"), "domain.write");
        assert_eq!(section_of(&["name".into()], "write"), "config.write");
        assert_eq!(lines_changed("a\nb\nc\n", "a\nc\nd\ne\n"), (2, 1));
    }
}

#[cfg(test)]
mod flow {
    use super::*;
    use crate::application::admin::AdminService;
    use crate::application::catalog::Catalog;
    use crate::application::schemas::Directory;
    use crate::domain::config::{AdminConfig, SchemaConfig, read_config};
    use crate::infrastructure::loader::{SchemaDescriptor, settings_of};

    #[tokio::test]
    async fn workspaces_created_patched_removed() {
        let root = std::env::temp_dir().join(format!("dg-workspaces-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let config = Arc::new(
            read_config("transports: { http: { port: 1 } }\n", &|_| None)
                .unwrap()
                .config,
        );
        let catalog = Arc::new(Catalog::new(&config, vec![]));
        let (events, _) = tokio::sync::broadcast::channel(16);
        let directory = Arc::new(Directory::new(vec![], events.clone()));
        let (c, k) = (Arc::clone(&config), Arc::clone(&catalog));
        let make: SchemaMaker = Arc::new(move |path: &str, workspace: PathBuf| {
            let d = SchemaDescriptor {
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
                settings_of(&c, &d, &Default::default()),
                Arc::clone(&k),
                events.clone(),
            ))
        });
        let admin = AdminService::new(
            Arc::clone(&directory),
            catalog,
            AdminConfig {
                allow_anonymous: true,
                max_file_bytes: 1 << 20,
            },
        )
        .with_workspaces(Workspaces {
            root: root.clone(),
            make,
        });
        // anonymous with admin.allowAnonymous: every action of the administration
        let who = Principal::default();
        let created = admin.create(&who, &json!({ "path": "/shop/" })).await.unwrap();
        assert_eq!(created["path"], "shop");
        assert!(directory.find("shop").is_some());
        assert!(admin.create(&who, &json!({ "path": "shop" })).await.is_err());
        assert!(admin.create(&who, &json!({ "path": "shop/v1" })).await.is_err());
        let copy = admin
            .create(&who, &json!({ "path": "copy", "copyOf": "shop", "name": "Copy" }))
            .await
            .unwrap();
        assert_eq!(copy["status"], "ready");
        let text = std::fs::read_to_string(root.join("copy").join(SCHEMA_FILE)).unwrap();
        assert!(
            text.starts_with(
                "# A schema of λORM: https://lambda-orm.github.io/wiki/schema/SchemaDefinition/\nname: Copy\ndomain:"
            ),
            "{text}"
        );

        // a copy has the files of its projects
        admin
            .create_project(&who, "copy", &json!({ "name": "Sales" }))
            .await
            .unwrap();
        let again = admin
            .create(&who, &json!({ "path": "again", "copyOf": "copy" }))
            .await
            .unwrap();
        assert_eq!(again["status"], "ready");
        assert!(root.join("again/projects/Sales.yaml").exists());

        let add = json!({ "op": "add", "at": ["domain", "entities"], "value": { "name": "Products", "primaryKey": ["id"], "properties": [{ "name": "id", "type": "integer" }] } });
        admin.patch_schema(&who, "shop", &add).await.unwrap();
        let text = std::fs::read_to_string(root.join("shop").join(SCHEMA_FILE)).unwrap();
        assert!(text.contains("  entities:\n    - name: Products\n      primaryKey: [id]\n      properties:\n        - name: id\n          type: integer\n  enums: []\n"), "{text}");
        let refs = admin
            .references(&who, "shop", Some(&json!(["domain", "entities", "Products"])))
            .unwrap();
        assert_eq!(refs, json!({ "references": [] }));
        let error = admin
            .patch_schema(
                &who,
                "shop",
                &json!({ "op": "remove", "at": ["domain", "entities", "Nope"] }),
            )
            .await
            .unwrap_err();
        assert_eq!(error.status, 404);
        // several changes: all of them, or none
        let entity =
            json!({ "name": "Notes", "primaryKey": ["id"], "properties": [{ "name": "id", "type": "integer" }] });
        let several = |last: &str| {
            json!({ "patches": [
                { "op": "add", "at": ["domain", "entities"], "value": entity },
                { "op": "remove", "at": ["domain", "entities", last] }
            ] })
        };
        let error = admin.patch_schema(&who, "shop", &several("Nope")).await.unwrap_err();
        assert_eq!(error.status, 404);
        assert_eq!(
            std::fs::read_to_string(root.join("shop").join(SCHEMA_FILE)).unwrap(),
            text
        );
        admin.patch_schema(&who, "shop", &several("Products")).await.unwrap();
        let text = std::fs::read_to_string(root.join("shop").join(SCHEMA_FILE)).unwrap();
        assert!(
            text.contains("name: Notes") && !text.contains("name: Products"),
            "{text}"
        );
        assert!(
            admin
                .patch_schema(&who, "shop", &json!({ "patches": [] }))
                .await
                .is_err()
        );

        views_in_files(&admin, &who, &root).await;
        a_source_with_what_is_its_own(&admin, &who, &root).await;

        let vars = admin
            .set_variables(&who, "shop", &json!({ "set": { "SHOP_DB": "a b" } }))
            .await
            .unwrap();
        assert_eq!(vars["variables"][0]["name"], "SHOP_DB");
        assert_eq!(
            std::fs::read_to_string(root.join("shop").join(".env")).unwrap(),
            "SHOP_DB='a b'\n"
        );
        assert!(
            admin
                .set_variables(&who, "shop", &json!({ "set": { "1X": "a" } }))
                .await
                .is_err()
        );

        assert!(admin.remove(&who, "shop", None).await.is_err());
        let removed = admin.remove(&who, "shop", Some("shop")).await.unwrap();
        assert!(removed["trash"].as_str().unwrap().starts_with(".trash/shop-"));
        assert!(directory.find("shop").is_none());
        assert!(!root.join("shop").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    /// A source removed: what is only its own is said, and what was chosen goes, with its files
    async fn a_source_with_what_is_its_own(admin: &AdminService, who: &Principal, root: &std::path::Path) {
        let shop = root.join("shop");
        let read = || std::fs::read_to_string(shop.join(SCHEMA_FILE)).unwrap();
        let entity = |name: &str| json!({ "name": name, "primaryKey": ["id"], "properties": [{ "name": "id", "type": "integer" }] });
        let add = |at: &[&str], value: Value| json!({ "op": "add", "at": at, "value": value });
        let view = json!({ "name": "billing", "file": "views/billing.yaml", "entities": [{ "name": "Bills" }],
            "roles": [{ "name": "clerk", "entities": [{ "name": "Bills", "read": true }] }] });
        let source = |name: &str| json!({ "name": name, "dialect": "SQLjs", "mapping": name, "connection": { "file": format!("{name}.db") } });
        let several = json!({ "patches": [
            add(&["domain", "entities"], entity("Bills")),
            add(&["infrastructure", "mappings"], json!({ "name": "billing", "entities": [{ "name": "Bills", "mapping": "BILLS" }] })),
            add(&["infrastructure", "sources"], source("billing")),
            add(&["infrastructure", "views"], view),
            add(&["infrastructure", "stages"], json!({ "name": "both", "sources": [
                { "name": "billing", "condition": "entity.in([\"Bills\"])" }, { "name": "rest" }
            ] })),
        ] });
        admin.patch_schema(who, "shop", &several).await.unwrap();
        let bills = json!([{ "name": "all", "type": "query", "signature": "all()", "body": "Bills.page(1, 5)" }]);
        admin
            .create_project(who, "shop", &json!({ "name": "Billing", "content": bills }))
            .await
            .unwrap();
        let found = admin.source_related(who, "shop", "billing").unwrap();
        assert_eq!(found["entities"], json!(["Bills"]), "{found}");
        assert_eq!(found["views"][0]["whole"], true);
        assert_eq!(
            found["projects"],
            json!([{ "name": "Billing", "file": "projects/Billing.yaml" }])
        );
        assert_eq!(admin.source_related(who, "shop", "nope").unwrap_err().status, 404);

        // refused, and nothing is written: the entities without their view, and a schema that changed since it was read
        let before = read();
        for (body, status) in [
            (json!({ "entities": true }), 400),
            (json!({ "version": "old" }), 412),
            (json!({ "views": "yes" }), 400),
        ] {
            let error = admin.remove_source(who, "shop", "billing", &body).await.unwrap_err();
            assert_eq!(error.status, status, "{}", error.message);
        }
        assert_eq!(read(), before);

        let all =
            json!({ "views": true, "projects": true, "entities": true, "mapping": true, "version": found["version"] });
        admin.remove_source(who, "shop", "billing", &all).await.unwrap();
        let after = read();
        assert!(
            !after.to_lowercase().contains("bill") && after.contains("name: Notes") && after.contains("name: rest"),
            "{after}"
        );
        assert!(!shop.join("views/billing.yaml").exists() && !shop.join("projects/Billing.yaml").exists());
    }

    /// A view to a file of its own, changed there, copied with its schema, and back
    async fn views_in_files(admin: &AdminService, who: &Principal, root: &std::path::Path) {
        let shop = root.join("shop");
        let read = |file: &str| std::fs::read_to_string(shop.join(file)).unwrap_or_default();
        let at = json!(["infrastructure", "views", "crm"]);
        let crm = json!({
            "name": "crm",
            "entities": [{ "name": "Notes" }],
            "roles": [{ "name": "reader", "entities": [{ "name": "Notes", "read": true }] }]
        });
        let add = json!({ "op": "add", "at": ["infrastructure", "views"], "value": crm });
        admin.patch_schema(who, "shop", &add).await.unwrap();
        let mut in_file = crm.clone();
        in_file["file"] = json!("views/crm.yaml");
        let set =
            |value: &Value, expected: &Value| json!({ "op": "set", "at": at, "value": value, "expected": expected });
        admin.patch_schema(who, "shop", &set(&in_file, &crm)).await.unwrap();
        assert!(read(SCHEMA_FILE).contains("file: views/crm.yaml") && !read(SCHEMA_FILE).contains("reader"));
        assert!(
            read("views/crm.yaml").starts_with("name: crm\n"),
            "{}",
            read("views/crm.yaml")
        );

        // the schema as it is written has the reference; complete, the view with its roles
        let raw = admin.read_schema(who, "shop", false).unwrap();
        let whole = admin.read_schema(who, "shop", true).unwrap();
        assert!(!raw.0.contains("reader") && whole.0.contains("reader"));
        assert_eq!(raw.1, whole.1);
        // who uses an entity: also a view in its file
        let used = admin
            .references(who, "shop", Some(&json!(["domain", "entities", "Notes"])))
            .unwrap();
        assert!(used.to_string().contains("views/crm"), "{used}");

        // an entity renamed is renamed in the file of the view, and back
        for (from, to) in [("Notes", "Memos"), ("Memos", "Notes")] {
            let rename = json!({ "op": "rename", "at": ["domain", "entities", from], "to": to });
            admin.patch_schema(who, "shop", &rename).await.unwrap();
            assert!(read("views/crm.yaml").contains(&format!("name: {to}")));
            assert!(!read("views/crm.yaml").contains(from));
        }

        // one that doesn't load: nothing is written
        let before = read("views/crm.yaml");
        let mut bad = in_file.clone();
        bad["entities"] = json!([{ "name": "Nothing" }]);
        assert_eq!(
            admin
                .patch_schema(who, "shop", &set(&bad, &in_file))
                .await
                .unwrap_err()
                .status,
            422
        );
        assert_eq!(read("views/crm.yaml"), before);

        // the file as text
        let file = admin.read_view_file(who, "shop", Some("views/crm.yaml")).unwrap();
        let version = file["version"].as_str();
        let text = format!("# who reads\n{before}");
        for (text, status) in [
            ("name: other\nentities: []\n", 422),
            ("name: crm\n", 422),
            ("name: crm\nentities: []\nrols: []\n", 422),
        ] {
            let error = admin
                .write_view_file(who, "shop", Some("views/crm.yaml"), Some(text), version)
                .await;
            assert_eq!(error.unwrap_err().status, status);
        }
        admin
            .write_view_file(who, "shop", Some("views/crm.yaml"), Some(&text), version)
            .await
            .unwrap();
        assert_eq!(read("views/crm.yaml"), text);
        assert!(admin.read_view_file(who, "shop", Some(SCHEMA_FILE)).is_err());

        // a project can't have the file of a view: who edits queries would change what a role reads
        let steal = json!({ "op": "set", "at": ["application"], "value": { "projects": [{ "name": "crm", "file": "./views/crm.yaml" }] } });
        assert_eq!(admin.patch_schema(who, "shop", &steal).await.unwrap_err().status, 422);

        // a copy has the files of its views
        let copy = json!({ "path": "views-copy", "copyOf": "shop" });
        assert_eq!(admin.create(who, &copy).await.unwrap()["status"], "ready");
        assert!(root.join("views-copy/views/crm.yaml").exists());

        // back to the schema: its file goes
        admin.patch_schema(who, "shop", &set(&crm, &in_file)).await.unwrap();
        assert!(!shop.join("views/crm.yaml").exists() && read(SCHEMA_FILE).contains("reader"));
        let remove = json!({ "op": "remove", "at": at });
        admin.patch_schema(who, "shop", &remove).await.unwrap();
    }
}
