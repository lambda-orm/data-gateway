//! The elements of a project of the application (orig: `saveProjectElement`, `changeProjectElement`,
//! `restoreProjectFile` of `adminService.ts`, `savedTested`, `changedChecked` and `functionTests` of
//! `commandService.ts`, `domain/admin/projectFiles.ts`): a folder, a query, a script, a dashboard, a listener, a task or a function
//! added, changed, renamed or removed in the file of its project (or in the lambdaORM.yaml when the project is written
//! there), keeping the comments of the file. The schema is loaded with the change and, of a function or a script, its
//! tests run: when it doesn't start or a test fails, the file is put back and the answer is 422.

use lambdaorm::AppTestOptions;
use serde_json::{Value, json};

use super::projects::{is_app_name, is_workspace_config_file};
use super::{AdminService, SCHEMA_FILE, tracing_info, version_of, write_atomic};
use crate::application::schemas::ServedSchema;
use crate::application::yaml_merge;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::schema_patch::{PatchError, SchemaPatch, apply_patch, element_at};

/// The kinds of element of a project (λORM's AppElementType)
const ELEMENT_TYPES: &[&str] = &[
    "folder",
    "query",
    "script",
    "dashboard",
    "listener",
    "task",
    "expressionFunction",
    "dialectFunction",
    "transformationFunction",
];

/// An element whose tests run when it is saved: a script or a function
pub fn is_tested_element(element: &Value) -> bool {
    matches!(
        element.get("type").and_then(Value::as_str),
        Some("script" | "expressionFunction" | "dialectFunction" | "transformationFunction")
    )
}

fn text(e: &Value, key: &str) -> bool {
    e.get(key).and_then(Value::as_str).is_some_and(|t| !t.trim().is_empty())
}

/// Why an element can't be in a project: its type, its name, what its type needs; None when it can
pub fn element_problem(e: &Value) -> Option<String> {
    if !e.is_object() {
        return Some("element is an object: { name, type, … }".into());
    }
    if !e.get("name").and_then(Value::as_str).is_some_and(is_app_name) {
        return Some("the name of an element is an identifier (letters, digits, _)".into());
    }
    let kind = e.get("type").and_then(Value::as_str).unwrap_or_default();
    if !ELEMENT_TYPES.contains(&kind) {
        return Some(format!("the type of an element is one of {}", ELEMENT_TYPES.join(", ")));
    }
    let tests = e.get("tests").and_then(Value::as_array).filter(|t| !t.is_empty());
    // a function is blocked until its tests pass: λORM wants at least one ({ name, execute, expected })
    let tested = || {
        tests.is_some_and(|tests| {
            tests.iter().all(|t| {
                t.get("name").is_some_and(Value::is_string)
                    && t.get("execute")
                        .and_then(Value::as_str)
                        .is_some_and(|x| !x.trim().is_empty())
                    && t.get("expected").is_some()
            })
        })
    };
    const TESTS_NEEDED: &str = "a function has at least one test: tests: [{ name, execute, expected }]";
    match kind {
        "query" if !text(e, "body") => Some("a query has its body (the query)".into()),
        "dashboard" => {
            // a card being written may have its query empty; one of text has none
            let ok = e.get("cards").and_then(Value::as_array).is_some_and(|cards| {
                cards.iter().all(|c| {
                    text(c, "id")
                        && (c.get("query").is_some_and(Value::is_string)
                            || c.get("form").and_then(Value::as_str) == Some("text"))
                })
            });
            (!ok).then(|| "a dashboard has its cards: cards: [{ id, title, query, form }] (it may be empty)".into())
        }
        "task" if !(matches!(e.get("on").and_then(Value::as_str), Some("start" | "end")) && text(e, "expression")) => {
            Some("a task has on (start or end) and its expression".into())
        }
        "listener" if !e.get("on").and_then(Value::as_array).is_some_and(|o| !o.is_empty()) => {
            Some("a listener has on: the kinds of sentence it listens to (insert, update…)".into())
        }
        "script" if !(text(e, "signature") && text(e, "body")) => {
            Some("a script has its signature and its body (a script of 3xpr with orm.execute)".into())
        }
        "script" => {
            let ok = tests.is_some_and(|tests| {
                tests.iter().all(|t| {
                    t.get("name").is_some_and(Value::is_string)
                        && t.get("expected").is_some()
                        && t.get("data").is_none_or(Value::is_object)
                })
            });
            (!ok).then(|| {
                "a script has at least one test: tests: [{ name, data, expected }] (run in a transaction that rolls back)"
                    .into()
            })
        }
        "expressionFunction" | "transformationFunction" if !(text(e, "signature") && text(e, "body")) => {
            Some("a function has its signature and its body".into())
        }
        "dialectFunction" if !(text(e, "signature") && e.get("dialects").is_some_and(Value::is_object)) => {
            Some("a dialect function has its signature and its dialects (base and a template by dialect)".into())
        }
        "expressionFunction" | "transformationFunction" | "dialectFunction" if !tested() => Some(TESTS_NEEDED.into()),
        _ => None,
    }
}

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// An identifier at the start of a text: its length
fn ident_len(s: &str) -> usize {
    let mut chars = s.char_indices();
    match chars.next() {
        Some((_, c)) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return 0,
    }
    chars.find(|(_, c)| !is_word(*c)).map_or(s.len(), |(i, _)| i)
}

/// `[namespace.]name(` at the start of a signature: (namespace, name, where the name starts, where it ends)
fn signature_call(signature: &str) -> Option<(Option<&str>, &str, usize, usize)> {
    let start = signature.len() - signature.trim_start().len();
    let rest = &signature[start..];
    let first = ident_len(rest);
    if first == 0 {
        return None;
    }
    let (namespace, name_start) = if rest[first..].starts_with('.') && ident_len(&rest[first + 1..]) > 0 {
        (Some(&rest[..first]), start + first + 1)
    } else {
        (None, start)
    };
    let name_len = ident_len(&signature[name_start..]);
    let name_end = name_start + name_len;
    signature[name_end..]
        .trim_start()
        .starts_with('(')
        .then(|| (namespace, &signature[name_start..name_end], name_start, name_end))
}

/// The name a query, a script or a function is called by: [namespace.]name, as its signature says it
fn call_name_of(element: &Value) -> Option<String> {
    let kind = element.get("type").and_then(Value::as_str)?;
    if ![
        "query",
        "script",
        "expressionFunction",
        "dialectFunction",
        "transformationFunction",
    ]
    .contains(&kind)
    {
        return None;
    }
    match element
        .get("signature")
        .and_then(Value::as_str)
        .and_then(signature_call)
    {
        Some((Some(namespace), name, _, _)) => Some(format!("{namespace}.{name}")),
        Some((None, name, _, _)) => Some(name.to_owned()),
        None => element.get("name").and_then(Value::as_str).map(str::to_owned),
    }
}

/// The name a function or a script is tested by: the one its signature says, else `<project>.<name>`
pub fn tested_name_of(project: &str, element: &Value) -> String {
    call_name_of(element).unwrap_or_else(|| {
        format!(
            "{project}.{}",
            element.get("name").and_then(Value::as_str).unwrap_or_default()
        )
    })
}

/// The calls `from(` in a text (not part of a longer name or after a dot) as `to(`
fn replace_calls(text: &str, from: &str, to: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while let Some(found) = text[i..].find(from) {
        let at = i + found;
        let before = text[..at].chars().next_back();
        let after = text[at + from.len()..].trim_start();
        let alone = before.is_none_or(|c| !is_word(c) && c != '.');
        out.push_str(&text[i..at]);
        if alone && after.starts_with('(') {
            out.push_str(to);
        } else {
            out.push_str(from);
        }
        i = at + from.len();
    }
    out.push_str(&text[i..]);
    out
}

/// An element with another name: the name of its signature too (its namespace kept), and the calls of its own tests by
/// the name it had (geo.distance(…) → geo.span(…)). What other elements call it by is not changed: the schema says it
/// when it loads. The name it is called by now, if it has one.
pub fn renamed_element(element: &Value, to: &str) -> (Value, Option<String>) {
    let from = call_name_of(element);
    let mut renamed = element.clone();
    renamed["name"] = Value::from(to);
    let name = element.get("name").and_then(Value::as_str).unwrap_or_default();
    if let Some(signature) = element.get("signature").and_then(Value::as_str)
        && let Some((_, called, start, end)) = signature_call(signature)
        && called == name
    {
        renamed["signature"] = Value::from(format!("{}{to}{}", &signature[..start], &signature[end..]));
    }
    let next = call_name_of(&renamed);
    if let (Some(from), Some(next)) = (&from, &next)
        && from != next
        && let Some(tests) = element.get("tests").and_then(Value::as_array)
    {
        let tests: Vec<Value> = tests
            .iter()
            .map(|t| match t.get("execute").and_then(Value::as_str) {
                Some(execute) => {
                    let mut t = t.clone();
                    t["execute"] = Value::from(replace_calls(execute, from, next));
                    t
                }
                None => t.clone(),
            })
            .collect();
        renamed["tests"] = Value::Array(tests);
    }
    (renamed, next)
}

/// The names of the elements of a project, the ones in its folders too: a name is once in a project
fn element_names_of(content: &Value) -> Vec<String> {
    content
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|e| {
            if e.get("type").and_then(Value::as_str) == Some("folder") {
                element_names_of(e.get("content").unwrap_or(&Value::Null))
            } else {
                e.get("name")
                    .and_then(Value::as_str)
                    .map(str::to_owned)
                    .into_iter()
                    .collect()
            }
        })
        .collect()
}

/// The path of names of the content of a folder of a project: [content, Customers, content]
fn content_path_of(folders: &[String]) -> Vec<String> {
    let mut path = vec!["content".to_owned()];
    for folder in folders {
        path.push(folder.clone());
        path.push("content".to_owned());
    }
    path
}

/// Where the elements of a project are: its file (or the lambdaORM.yaml), its text and version, the document parsed,
/// the content of the project and the path of a folder of it in that document
struct Located {
    file: String,
    text: String,
    version: String,
    before: Value,
    content: Value,
    list: Vec<String>,
}

fn names_list(value: Option<&Value>, what: &str) -> GatewayResult<Vec<String>> {
    match value {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(list)) => list
            .iter()
            .map(|f| f.as_str().filter(|f| is_app_name(f)).map(str::to_owned))
            .collect::<Option<Vec<_>>>()
            .ok_or_else(|| GatewayError::bad_request(what.to_owned())),
        Some(_) => Err(GatewayError::bad_request(what.to_owned())),
    }
}

fn label(path: &str) -> &str {
    if path.is_empty() { "/" } else { path }
}

impl AdminService {
    fn locate(schema: &ServedSchema, path: &str, project: &str, folders: &[String]) -> GatewayResult<Located> {
        let schema_bytes = std::fs::read(schema.workspace.join(SCHEMA_FILE))
            .map_err(|_| GatewayError::not_found(format!("schema \"{path}\" has no {SCHEMA_FILE}")))?;
        let schema_text = String::from_utf8_lossy(&schema_bytes).into_owned();
        let doc: Value = serde_yaml_ng::from_str(&schema_text).unwrap_or(Value::Null);
        let reference = doc
            .pointer("/application/projects")
            .and_then(Value::as_array)
            .and_then(|list| {
                list.iter()
                    .find(|p| p.get("name").and_then(Value::as_str) == Some(project))
            })
            .cloned()
            .ok_or_else(|| {
                GatewayError::not_found(format!(
                    "the application of \"{}\" has no project {project}",
                    label(path)
                ))
            })?;
        let own = reference
            .get("file")
            .and_then(Value::as_str)
            .map(|f| f.strip_prefix("./").unwrap_or(f).to_owned());
        if let Some(file) = &own
            && !is_workspace_config_file(file)
        {
            return Err(GatewayError::bad_request(format!(
                "the file of the project {project} ({file}) is not a file of the workspace"
            )));
        }
        let mut list = content_path_of(folders);
        let located = match own {
            Some(file) => {
                let bytes = std::fs::read(schema.workspace.join(&file)).map_err(|_| {
                    GatewayError::not_found(format!(
                        "{file}, the file of the project {project}, is not in \"{}\"",
                        label(path)
                    ))
                })?;
                let text = String::from_utf8_lossy(&bytes).into_owned();
                let before: Value = serde_yaml_ng::from_str(&text)
                    .map_err(|e| GatewayError::bad_request(format!("{file} is not YAML: {e}")))?;
                let content = before.get("content").cloned().unwrap_or(Value::Null);
                Located {
                    file,
                    text,
                    version: version_of(&bytes),
                    before,
                    content,
                    list,
                }
            }
            None => {
                let mut at = vec!["application".to_owned(), "projects".to_owned(), project.to_owned()];
                at.append(&mut list);
                Located {
                    file: SCHEMA_FILE.to_owned(),
                    version: version_of(&schema_bytes),
                    text: schema_text,
                    content: reference.get("content").cloned().unwrap_or(Value::Null),
                    before: doc,
                    list: at,
                }
            }
        };
        Ok(located)
    }

    /// Writes the change, loads the schema with it and, of a function or a script, runs its tests: else the file goes
    /// back to what it was and the answer is 422 (SchemaStartError, or FunctionTestsError with the reports)
    async fn checked(
        &self,
        schema: &ServedSchema,
        at: &Located,
        text: &str,
        what: &str,
        tested: Option<&str>,
    ) -> GatewayResult<Option<Value>> {
        let full = schema.workspace.join(&at.file);
        write_atomic(&full, text.as_bytes())?;
        let put_back = || async {
            write_atomic(&full, at.text.as_bytes())?;
            let _ = schema.load().await;
            Ok::<(), GatewayError>(())
        };
        let (not, done) = what.split_once('|').unwrap_or((what, "saved"));
        if let Err(error) = schema.load().await {
            put_back().await?;
            let message = format!(
                "{not} was not {done}: the schema did not start {} it: {}",
                if done == "removed" { "without" } else { "with" },
                error.message
            );
            return Err(match tested {
                Some(_) => GatewayError::new(422, "FunctionTestsError", message).with_details(json!({ "tests": [] })),
                None => GatewayError::new(422, "SchemaStartError", message),
            });
        }
        schema.workspace_changed("schema", std::slice::from_ref(&at.file));
        let Some(name) = tested else { return Ok(None) };
        let orm = schema.orm()?;
        let options = AppTestOptions {
            functions: Some(vec![name.to_owned()]),
            stage: None,
        };
        let reports = Box::pin(orm.execute_tests(&options))
            .await
            .map_err(|e| GatewayError::internal(format!("the tests of {name}: {e}")))?;
        let reports = serde_json::to_value(&reports).unwrap_or_else(|_| json!([]));
        let failed: Vec<String> = reports
            .as_array()
            .into_iter()
            .flatten()
            .filter(|r| r["passed"] != Value::Bool(true))
            .map(|r| {
                format!(
                    "{}: {}",
                    r["dialect"].as_str().unwrap_or_default(),
                    r["error"].as_str().unwrap_or("failed")
                )
            })
            .collect();
        if !failed.is_empty() {
            put_back().await?;
            return Err(GatewayError::new(
                422,
                "FunctionTestsError",
                format!("{not} was not {done}: its tests failed: {}", failed.join("; ")),
            )
            .with_details(json!({ "tests": reports })));
        }
        Ok(Some(reports))
    }

    /// Adds (add) or replaces (set) an element of a project, or of a folder of it (folders: their names from the
    /// project down); a replaced one is still the one read (expected: 412 when not) and keeps its type
    pub async fn save_project_element(
        &self,
        principal: &Principal,
        path: &str,
        body: &Value,
        op: &str,
    ) -> GatewayResult<Value> {
        self.require(principal, "application.write", path)?;
        let project = body
            .get("project")
            .and_then(Value::as_str)
            .filter(|p| is_app_name(p))
            .ok_or_else(|| GatewayError::bad_request("project is the name of a project of the application"))?;
        let folders = names_list(
            body.get("folders"),
            "folders are the names of the folders, from the project down",
        )?;
        let element = body.get("element").cloned().unwrap_or(Value::Null);
        if let Some(problem) = element_problem(&element) {
            return Err(GatewayError::bad_request(problem));
        }
        let name = element["name"].as_str().unwrap_or_default().to_owned();
        let schema = self.schema(path)?;
        let _guard = self.lock.lock().await;
        let at = Self::locate(&schema, path, project, &folders)?;
        let mut in_folder = content_path_of(&folders);
        in_folder.push(name.clone());
        let wrapped = json!({ "content": at.content });
        if op == "add" {
            let top = at
                .content
                .as_array()
                .into_iter()
                .flatten()
                .any(|e| e.get("name").and_then(Value::as_str) == Some(&name));
            if element_names_of(&at.content).contains(&name)
                || (element["type"] == "folder" && folders.is_empty() && top)
            {
                return Err(GatewayError::conflict(format!(
                    "the project {project} already has {name}"
                )));
            }
        } else {
            let current = element_at(&wrapped, &in_folder).ok_or_else(|| {
                let mut shown = folders.clone();
                shown.push(name.clone());
                GatewayError::not_found(format!("the project {project} has no {}", shown.join(" / ")))
            })?;
            if current.get("type") != element.get("type") {
                return Err(GatewayError::bad_request(format!(
                    "{name} is a {}: its type stays",
                    current["type"].as_str().unwrap_or_default()
                )));
            }
        }
        let mut target = at.list.clone();
        let patch = if op == "add" {
            SchemaPatch {
                op: "add".into(),
                at: target,
                value: Some(element.clone()),
                to: None,
                expected: None,
            }
        } else {
            target.push(name.clone());
            SchemaPatch {
                op: "set".into(),
                at: target,
                value: Some(element.clone()),
                to: None,
                expected: body.get("expected").filter(|e| !e.is_null()).cloned(),
            }
        };
        let after = apply_patch(&at.before, &patch).map_err(|error| match error {
            PatchError::Conflict(_, current) => GatewayError::new(
                412,
                "PreconditionFailedError",
                format!("{name} of the project {project} changed since it was read"),
            )
            .with_details(json!({ "current": current, "version": at.version })),
            PatchError::NotFound(_) => {
                GatewayError::not_found(format!("the project {project} has no folder {}", folders.join(" / ")))
            }
            PatchError::Invalid(message) => GatewayError::bad_request(message),
        })?;
        let text = yaml_merge::merge(&at.text, &after.schema);
        let tested = is_tested_element(&element).then(|| tested_name_of(project, &element));
        let tests = self
            .checked(
                &schema,
                &at,
                &text,
                &format!("{}|saved", tested.as_deref().unwrap_or(&name)),
                tested.as_deref(),
            )
            .await?;
        let mut target = vec![format!("application/projects/{project}")];
        target.extend(folders.iter().cloned());
        target.push(name.clone());
        self.record_element(
            principal,
            &schema,
            &at,
            &text,
            &after.schema,
            json!({
                "kind": "schema.patch",
                "target": target.join("/"),
                "op": op,
                "before": if op == "set" { body.get("expected").cloned() } else { None },
                "after": element,
            }),
        );
        tracing_info(&format!(
            "admin: \"{}\" {} {} {name} {} the project {project} in {}/{}",
            principal.name,
            if op == "add" { "added" } else { "changed" },
            element["type"].as_str().unwrap_or_default(),
            if op == "add" { "to" } else { "of" },
            schema.label(),
            at.file
        ));
        let mut out = json!({ "project": project, "file": at.file, "version": version_of(text.as_bytes()) });
        if let Some(tests) = tests {
            out["tests"] = tests;
        }
        Ok(out)
    }

    /// Renames (rename: to) or removes (remove) an element of a project, if it is still the one read (expected: 412
    /// when not). A renamed query, script or function takes the new name in its signature and in the calls of its own
    /// tests; a folder is removed with what it has.
    pub async fn change_project_element(
        &self,
        principal: &Principal,
        path: &str,
        body: &Value,
        op: &str,
    ) -> GatewayResult<Value> {
        self.require(principal, "application.write", path)?;
        let project = body
            .get("project")
            .and_then(Value::as_str)
            .filter(|p| is_app_name(p))
            .ok_or_else(|| GatewayError::bad_request("project is the name of a project of the application"))?;
        let folders = names_list(
            body.get("folders"),
            "folders are the names of the folders, from the project down",
        )?;
        let name = body
            .get("name")
            .and_then(Value::as_str)
            .filter(|n| is_app_name(n))
            .ok_or_else(|| GatewayError::bad_request("name is the name of the element"))?;
        let to = body.get("to").and_then(Value::as_str).unwrap_or_default();
        if op == "rename" && !is_app_name(to) {
            return Err(GatewayError::bad_request(
                "to is the new name: an identifier (letters, digits, _)",
            ));
        }
        let schema = self.schema(path)?;
        let _guard = self.lock.lock().await;
        let at = Self::locate(&schema, path, project, &folders)?;
        let mut in_folder = content_path_of(&folders);
        in_folder.push(name.to_owned());
        let wrapped = json!({ "content": at.content });
        let current = element_at(&wrapped, &in_folder).cloned().ok_or_else(|| {
            let mut shown = folders.clone();
            shown.push(name.to_owned());
            GatewayError::not_found(format!("the project {project} has no {}", shown.join(" / ")))
        })?;
        if let Some(expected) = body.get("expected").filter(|e| !e.is_null())
            && *expected != current
        {
            return Err(GatewayError::new(
                412,
                "PreconditionFailedError",
                format!("{name} of the project {project} changed since it was read"),
            )
            .with_details(json!({ "current": current, "version": at.version })));
        }
        if op == "rename" && to != name {
            let top = at
                .content
                .as_array()
                .into_iter()
                .flatten()
                .any(|e| e.get("name").and_then(Value::as_str) == Some(to));
            if element_names_of(&at.content).iter().any(|n| n == to) || top {
                return Err(GatewayError::conflict(format!(
                    "the project {project} already has {to}"
                )));
            }
        }
        let mut element_path = at.list.clone();
        element_path.push(name.to_owned());
        let invalid = |error: PatchError| match error {
            PatchError::NotFound(message) => GatewayError::not_found(message),
            PatchError::Invalid(message) | PatchError::Conflict(message, _) => GatewayError::bad_request(message),
        };
        let (after, element, called) = if op == "remove" {
            let patch = SchemaPatch {
                op: "remove".into(),
                at: element_path,
                ..SchemaPatch::default()
            };
            (
                apply_patch(&at.before, &patch).map_err(invalid)?.schema,
                current.clone(),
                None,
            )
        } else {
            let (renamed, called) = renamed_element(&current, to);
            let mut after = at.before.clone();
            if to != name || renamed != current {
                let rename = SchemaPatch {
                    op: "rename".into(),
                    at: element_path,
                    to: Some(to.to_owned()),
                    ..SchemaPatch::default()
                };
                after = apply_patch(&after, &rename).map_err(invalid)?.schema;
                let mut new_path = at.list.clone();
                new_path.push(to.to_owned());
                let set = SchemaPatch {
                    op: "set".into(),
                    at: new_path,
                    value: Some(renamed.clone()),
                    ..SchemaPatch::default()
                };
                after = apply_patch(&after, &set).map_err(invalid)?.schema;
            }
            (after, renamed, called)
        };
        let text = yaml_merge::merge(&at.text, &after);
        // of a function or a script renamed, its tests run by its new name
        let tested = (op == "rename" && is_tested_element(&element)).then(|| tested_name_of(project, &element));
        let what = if op == "rename" {
            format!("{name} (to {to})|renamed")
        } else {
            format!("{name}|removed")
        };
        let tests = self.checked(&schema, &at, &text, &what, tested.as_deref()).await?;
        let mut target = vec![format!("application/projects/{project}")];
        target.extend(folders.iter().cloned());
        target.push(name.to_owned());
        self.record_element(
            principal,
            &schema,
            &at,
            &text,
            &after,
            json!({
                "kind": "schema.patch",
                "target": target.join("/"),
                "op": op,
                "before": current,
                "after": if op == "rename" { Some(element.clone()) } else { None },
            }),
        );
        tracing_info(&format!(
            "admin: \"{}\" {} {} {name}{} in the project {project} of {}/{}",
            principal.name,
            if op == "rename" { "renamed" } else { "removed" },
            current["type"].as_str().unwrap_or_default(),
            if op == "rename" {
                format!(" to {to}")
            } else {
                String::new()
            },
            schema.label(),
            at.file
        ));
        let mut out = json!({
            "project": project,
            "file": at.file,
            "version": version_of(text.as_bytes()),
            "element": element["name"],
        });
        if let Some(called) = called.filter(|_| op == "rename") {
            out["called"] = Value::from(called);
        }
        if let Some(tests) = tests {
            out["tests"] = tests;
        }
        Ok(out)
    }

    /// The change of an element to the history of the schema, with the diff and the versions of its file (the hash of
    /// λORM only when that file is the lambdaORM.yaml)
    fn record_element(
        &self,
        principal: &Principal,
        schema: &ServedSchema,
        at: &Located,
        text: &str,
        after: &Value,
        mut change: Value,
    ) {
        let version = version_of(text.as_bytes());
        change["diff"] = Value::Array(super::history::json_diff(&at.before, after, ""));
        change["version"] =
            json!({ "before": super::history::short(&at.version), "after": super::history::short(&version) });
        let hash = (at.file == SCHEMA_FILE).then(|| super::history::short(&version));
        self.changed(principal, schema, change, hash.as_deref());
    }

    /// Runs the tests of functions of the projects ({ functions: [Crm.fullName] or [Crm], all when none; stage: whose
    /// sources test the dialect functions }): λORM keeps the results, a function is blocked until its tests pass
    pub async fn function_tests(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "application.write", path)?;
        let functions = match body.get("functions") {
            None | Some(Value::Null) => None,
            Some(value) => Some(serde_json::from_value::<Vec<String>>(value.clone()).map_err(|_| {
                GatewayError::bad_request("functions is a list of names of functions, namespaces or projects")
            })?),
        };
        let stage = body.get("stage").and_then(Value::as_str).map(str::to_owned);
        let label = functions
            .as_ref()
            .map_or_else(|| "every function".to_owned(), |f| f.join(", "));
        let orm = self.schema(path)?.orm()?;
        let reports = Box::pin(orm.execute_tests(&AppTestOptions { functions, stage }))
            .await
            .map_err(|e| GatewayError::internal(format!("the tests: {e}")))?;
        tracing_info(&format!(
            "admin: \"{}\" ran the tests of {label} of {}",
            principal.name,
            label_of(path)
        ));
        Ok(serde_json::to_value(&reports).unwrap_or_else(|_| json!([])))
    }
}

fn label_of(path: &str) -> &str {
    label(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_an_element_needs() {
        assert!(element_problem(&json!({ "name": "a", "type": "query" })).is_some());
        assert_eq!(
            element_problem(&json!({ "name": "a", "type": "query", "body": "Countries" })),
            None
        );
        assert_eq!(element_problem(&json!({ "name": "a", "type": "folder" })), None);
        assert!(element_problem(&json!({ "name": "1a", "type": "folder" })).is_some());
        let function = json!({ "name": "full", "type": "expressionFunction", "signature": "crm.full(a: string): string", "body": "a" });
        assert!(element_problem(&function).unwrap().contains("at least one test"));
        let mut tested = function.clone();
        tested["tests"] = json!([{ "name": "t", "execute": "crm.full('x')", "expected": "x" }]);
        assert_eq!(element_problem(&tested), None);
        let dashboard = |cards: Value| element_problem(&json!({ "name": "a", "type": "dashboard", "cards": cards }));
        assert_eq!(dashboard(json!([])), None);
        assert_eq!(
            dashboard(
                json!([{ "id": "a", "query": "Countries", "form": "bar" }, { "id": "b", "form": "text", "text": "hi" }])
            ),
            None
        );
        for cards in [
            Value::Null,
            json!([{ "query": "Countries" }]),
            json!([{ "id": "a", "form": "bar" }]),
        ] {
            assert!(dashboard(cards).unwrap().contains("a dashboard has its cards"));
        }
    }

    #[test]
    fn a_renamed_function_takes_the_name_in_its_signature_and_its_tests() {
        let function = json!({
            "name": "distance", "type": "expressionFunction", "signature": "geo.distance(a: number, b: number): number",
            "tests": [{ "name": "t", "execute": "geo.distance(1, 2) + my.geo.distance(3) + geo.distanceX(1)", "expected": 1 }]
        });
        assert_eq!(tested_name_of("Geo", &function), "geo.distance");
        let (renamed, called) = renamed_element(&function, "span");
        assert_eq!(renamed["signature"], "geo.span(a: number, b: number): number");
        assert_eq!(
            renamed["tests"][0]["execute"],
            "geo.span(1, 2) + my.geo.distance(3) + geo.distanceX(1)"
        );
        assert_eq!(called.as_deref(), Some("geo.span"));
        let query = json!({ "name": "byName", "type": "query", "body": "Countries" });
        assert_eq!(tested_name_of("Crm", &query), "byName");
        assert_eq!(tested_name_of("Crm", &json!({ "name": "x", "type": "task" })), "Crm.x");
    }

    #[test]
    fn names_and_paths_of_a_project() {
        let content = json!([{ "name": "a", "type": "query" }, { "name": "F", "type": "folder", "content": [{ "name": "b", "type": "script" }] }]);
        assert_eq!(element_names_of(&content), vec!["a".to_owned(), "b".to_owned()]);
        assert_eq!(
            content_path_of(&["F".into()]),
            vec!["content".to_owned(), "F".into(), "content".into()]
        );
    }
}
