//! The views of a schema in files of their own (λORM's `infrastructure.views[].file`): who reads and changes the model
//! works with the whole schema, each view with its content and its `file`, and what changes of a view goes to its file.
//! A view says who sees what: a file belongs to one view (or to one project) only, or who edits the queries of a
//! project would change what a role reads.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde_json::{Map, Value, json};

use super::projects::is_workspace_config_file;
use super::workbench::to_yaml;
use super::{AdminService, SCHEMA_FILE, write_atomic};
use crate::application::schemas::ServedSchema;
use crate::application::yaml_merge;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

const VIEWS: &str = "/infrastructure/views";
/// What is of the content of a view, in the order it is written
const CONTENT: [&str; 5] = ["name", "description", "pii", "entities", "roles"];

/// A file of the workspace to write (or to remove: `None`)
pub(super) struct FileChange {
    pub file: String,
    pub content: Option<String>,
}

fn views_of(schema: &Value) -> impl Iterator<Item = &Value> {
    schema.pointer(VIEWS).and_then(Value::as_array).into_iter().flatten()
}

fn text_of<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

/// A path without `.`, `..` nor empty segments: two that are the same file are the same text
fn normalized(file: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for segment in file.split(['/', '\\']) {
        match segment {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out.join("/")
}

/// The file of a view if it is one of the workspace
fn file_of(view: &Value) -> Option<&str> {
    text_of(view, "file").filter(|f| is_workspace_config_file(f))
}

/// The files of the views of a schema that are in the workspace, as it names them
pub(super) fn view_files(schema: &Value) -> Vec<String> {
    views_of(schema).filter_map(file_of).map(str::to_owned).collect()
}

/// What is wrong in the files a schema names for its views: one out of the workspace, or of two owners
pub(super) fn file_issues(schema: &Value) -> Vec<Value> {
    let error = |message: String| json!({ "severity": "error", "message": message });
    let mut issues = Vec::new();
    let projects: BTreeSet<String> = schema
        .pointer("/application/projects")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|p| text_of(p, "file"))
        .map(normalized)
        .collect();
    let mut taken: BTreeMap<String, String> = BTreeMap::new();
    for view in views_of(schema) {
        let Some(file) = view.get("file").filter(|f| !f.is_null()) else {
            continue;
        };
        let name = text_of(view, "name").unwrap_or_default();
        let Some(file) = file.as_str().filter(|f| is_workspace_config_file(f)) else {
            issues.push(error(format!(
                "the file of the view {name} is a YAML or JSON of the workspace (relative, without ..), like views/{name}.yaml"
            )));
            continue;
        };
        let own = normalized(file);
        if own == SCHEMA_FILE {
            issues.push(error(format!(
                "{file} is the schema: the view {name} goes in another file"
            )));
        } else if projects.contains(&own) {
            issues.push(error(format!(
                "{file} is the file of a project: the view {name} goes in another"
            )));
        } else if let Some(other) = taken.insert(own, name.to_owned()) {
            issues.push(error(format!(
                "{file} is the file of the view {other}: {name} goes in another"
            )));
        }
    }
    issues
}

/// The schema with its views complete: each one of a file with what the file has, and its `file`. One that can't be
/// read stays as it is written (the schema says it when it loads).
pub(super) fn with_views(mut schema: Value, workspace: &Path) -> Value {
    let Some(views) = schema.pointer_mut(VIEWS).and_then(Value::as_array_mut) else {
        return schema;
    };
    for view in views {
        let Some(read) = file_of(view)
            .and_then(|file| std::fs::read_to_string(workspace.join(file)).ok())
            .and_then(|text| serde_yaml_ng::from_str::<Value>(&text).ok())
        else {
            continue;
        };
        let (Value::Object(read), Value::Object(written)) = (read, &mut *view) else {
            continue;
        };
        for (key, value) in read {
            // the name and the description of the reference are the ones that count
            if key != "file" && written.get(&key).is_none_or(Value::is_null) {
                written.insert(key, value);
            }
        }
    }
    schema
}

/// A view that only names its file: nothing of it is to be written
fn is_reference(view: &Value) -> bool {
    ["pii", "entities", "roles"].iter().all(|key| view.get(*key).is_none())
}

/// From the complete schema (`with_views`) before and after a change: the one to write in the lambdaORM.yaml, with its
/// references, and the files of the views that change
pub(super) fn split_views(
    written: &Value,
    before: &Value,
    after: &Value,
    workspace: &Path,
) -> GatewayResult<(Value, Vec<FileChange>)> {
    let mut schema = after.clone();
    let mut files = Vec::new();
    let had: BTreeSet<String> = view_files(before).iter().map(|f| normalized(f)).collect();
    if let Some(views) = schema.pointer_mut(VIEWS).and_then(Value::as_array_mut) {
        for view in views {
            let Some(file) = file_of(view).map(str::to_owned) else {
                continue;
            };
            if is_reference(view) {
                continue;
            }
            // one that didn't change stays as it is written
            if views_of(before).any(|b| b == view)
                && let Some(same) = views_of(written).find(|w| w.get("name") == view.get("name"))
            {
                *view = same.clone();
                continue;
            }
            let content = content_of(view)?;
            let current = std::fs::read_to_string(workspace.join(&file)).ok();
            let text = match current {
                Some(_) if !had.contains(&normalized(&file)) => {
                    return Err(GatewayError::conflict(format!(
                        "{file} is already a file of the workspace: give the view another file"
                    )));
                }
                Some(text) if !file.to_ascii_lowercase().ends_with(".json") => {
                    yaml_merge::merge(&text, &Value::Object(content.iter().cloned().collect()))
                }
                _ if file.to_ascii_lowercase().ends_with(".json") => {
                    let map: Map<String, Value> = content.into_iter().collect();
                    serde_json::to_string_pretty(&map).unwrap_or_default() + "\n"
                }
                _ => to_yaml(&content),
            };
            *view = json!({ "name": view["name"], "file": file });
            files.push(FileChange {
                file,
                content: Some(text),
            });
        }
    }
    // the file of a view that was removed, or that is now in the schema
    let has: BTreeSet<String> = view_files(&schema).iter().map(|f| normalized(f)).collect();
    for file in view_files(before) {
        if !has.contains(&normalized(&file)) {
            files.push(FileChange { file, content: None });
        }
    }
    Ok((schema, files))
}

/// What goes in the file of a view, in order; a key that isn't of a view is an error (it would be lost)
fn content_of(view: &Value) -> GatewayResult<Vec<(String, Value)>> {
    let map = view.as_object().cloned().unwrap_or_default();
    if let Some(other) = map.keys().find(|k| *k != "file" && !CONTENT.contains(&k.as_str())) {
        return Err(GatewayError::bad_request(format!(
            "a view has {}: {other} isn't of one",
            CONTENT.join(", ")
        )));
    }
    let mut content: Vec<(String, Value)> = CONTENT
        .iter()
        .filter_map(|key| map.get(*key).map(|value| ((*key).to_owned(), value.clone())))
        .collect();
    if !map.contains_key("entities") {
        content.push(("entities".into(), json!([])));
    }
    Ok(content)
}

/// Writes the files of a change all or none: the ones there were, to put them back if the schema doesn't load
pub(super) struct Written(Vec<(std::path::PathBuf, Option<Vec<u8>>)>);

impl Written {
    pub fn write(workspace: &Path, changes: &[FileChange]) -> GatewayResult<Self> {
        let mut written = Written(Vec::new());
        for change in changes {
            let full = workspace.join(&change.file);
            written.0.push((full.clone(), std::fs::read(&full).ok()));
            let done = match &change.content {
                Some(text) => full
                    .parent()
                    .map_or(Ok(()), std::fs::create_dir_all)
                    .map_err(|e| GatewayError::internal(format!("{}: {e}", change.file)))
                    .and_then(|()| write_atomic(&full, text.as_bytes())),
                None => std::fs::remove_file(&full)
                    .or_else(|e| {
                        if e.kind() == std::io::ErrorKind::NotFound {
                            Ok(())
                        } else {
                            Err(e)
                        }
                    })
                    .map_err(|e| GatewayError::internal(format!("{} could not be removed: {e}", change.file))),
            };
            if let Err(error) = done {
                written.restore()?;
                return Err(error);
            }
        }
        Ok(written)
    }

    pub fn restore(self) -> GatewayResult<()> {
        for (file, before) in self.0.into_iter().rev() {
            match before {
                Some(bytes) => write_atomic(&file, &bytes)?,
                None => {
                    let _ = std::fs::remove_file(&file);
                }
            }
        }
        Ok(())
    }
}

impl AdminService {
    /// The lambdaORM.yaml of a schema with its views complete
    pub(super) fn complete_schema(schema: &ServedSchema, path: &str) -> GatewayResult<Value> {
        Ok(with_views(
            Self::parsed(&Self::read_file(schema, path)?)?,
            &schema.workspace,
        ))
    }

    /// The view of a file as `infrastructure.views[].file` names it
    fn view_of_file(schema: &ServedSchema, path: &str, file: Option<&str>) -> GatewayResult<(String, String)> {
        let file = file.filter(|f| !f.is_empty()).ok_or_else(|| {
            GatewayError::bad_request("file is required (the file of a view, as infrastructure.views[].file says it)")
        })?;
        let written = Self::parsed(&Self::read_file(schema, path)?)?;
        views_of(&written)
            .find(|view| file_of(view) == Some(file))
            .map(|view| (text_of(view, "name").unwrap_or_default().to_owned(), file.to_owned()))
            .ok_or_else(|| {
                GatewayError::not_found(format!(
                    "\"{file}\" is not the file of a view of \"{}\" (infrastructure.views[].file of its {SCHEMA_FILE})",
                    if path.is_empty() { "/" } else { path }
                ))
            })
    }

    /// The text of the file of a view (`?file=views/crm.yaml`), with its version (to write it back)
    pub fn read_view_file(&self, principal: &Principal, path: &str, file: Option<&str>) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.read", path)?;
        let schema = self.schema(path)?;
        let (view, file) = Self::view_of_file(&schema, path, file)?;
        let bytes = std::fs::read(schema.workspace.join(&file)).map_err(|_| {
            GatewayError::not_found(format!("{file}, the file of the view {view}, is not in the workspace"))
        })?;
        Ok(json!({
            "path": file, "view": view, "text": String::from_utf8_lossy(&bytes), "version": super::version_of(&bytes)
        }))
    }

    /// Replaces the file of a view if it is still the version read and the schema loads with it
    pub async fn write_view_file(
        &self,
        principal: &Principal,
        path: &str,
        file: Option<&str>,
        text: Option<&str>,
        if_match: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.write", path)?;
        let schema = self.schema(path)?;
        let (view, file) = Self::view_of_file(&schema, path, file)?;
        let version = self
            .write_element_file(
                principal,
                &schema,
                path,
                &super::projects::ElementFile {
                    what: "view",
                    keys: "name, description, pii, entities, roles",
                    name: &view,
                    file: &file,
                    kind: "schema.file",
                },
                text,
                if_match,
            )
            .await?;
        Ok(json!({ "path": file, "view": view, "version": version }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("dg-views-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("views")).unwrap();
        dir
    }

    fn written() -> Value {
        json!({ "infrastructure": { "views": [
            { "name": "crm", "file": "views/crm.yaml" }, { "name": "sales", "entities": [{ "name": "Orders" }] }
        ] } })
    }

    fn apply(dir: &Path, change: impl FnOnce(&mut Value)) -> GatewayResult<(Value, Vec<FileChange>)> {
        let before = with_views(written(), dir);
        let mut after = before.clone();
        change(&mut after["infrastructure"]["views"]);
        split_views(&written(), &before, &after, dir)
    }

    #[test]
    fn a_view_is_changed_in_its_file() {
        let dir = folder();
        std::fs::write(
            dir.join("views/crm.yaml"),
            "# who sells\nname: crm\nentities:\n  - { name: Customers }\nroles:\n  - name: seller\n    entities:\n      - { name: Customers, read: true }\n",
        )
        .unwrap();
        let whole = with_views(written(), &dir);
        assert_eq!(whole["infrastructure"]["views"][0]["roles"][0]["name"], "seller");
        assert_eq!(whole["infrastructure"]["views"][0]["file"], "views/crm.yaml");

        // nothing changed: nothing written
        let (schema, files) = apply(&dir, |_| {}).unwrap();
        assert_eq!(schema, written());
        assert!(files.is_empty());

        // a role: in the file, that keeps its comments; the schema stays
        let (schema, files) = apply(&dir, |v| v[0]["roles"][0]["entities"][0]["write"] = json!(true)).unwrap();
        assert_eq!(schema, written());
        assert_eq!(files.len(), 1);
        let text = files[0].content.as_deref().unwrap();
        assert!(
            text.starts_with("# who sells\n") && text.contains("write: true"),
            "{text}"
        );
        assert!(!text.contains("file:"), "{text}");

        // to a file of its own, and back to the schema
        let (schema, files) = apply(&dir, |v| {
            v[1]["file"] = json!("views/sales.yaml");
            v[0].as_object_mut().unwrap().remove("file");
        })
        .unwrap();
        let views = &schema["infrastructure"]["views"];
        assert_eq!(views[1], json!({ "name": "sales", "file": "views/sales.yaml" }));
        assert_eq!(views[0]["roles"][0]["name"], "seller");
        let named: Vec<(&str, bool)> = files.iter().map(|f| (f.file.as_str(), f.content.is_some())).collect();
        assert_eq!(named, [("views/sales.yaml", true), ("views/crm.yaml", false)]);

        // a reference alone (who read the file as it is written) doesn't empty the view
        let (schema, files) = apply(&dir, |v| v[0] = json!({ "name": "crm", "file": "views/crm.yaml" })).unwrap();
        assert_eq!(schema, written());
        assert!(files.is_empty());

        // a file that is there and is not of the view is not written over
        std::fs::write(dir.join("views/other.yaml"), "x: 1\n").unwrap();
        assert!(apply(&dir, |v| v[1]["file"] = json!("views/other.yaml")).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_file_is_of_one_view_or_of_one_project() {
        let issues = |views: Value| {
            let schema = json!({
                "infrastructure": { "views": views },
                "application": { "projects": [{ "name": "p", "file": "./views/../projects/p.yaml" }] }
            });
            file_issues(&schema).len()
        };
        assert_eq!(
            issues(json!([{ "name": "a", "file": "views/a.yaml" }, { "name": "b" }])),
            0
        );
        for file in [
            "projects/p.yaml",
            "../a.yaml",
            "/etc/a.yaml",
            "http://x/a.yaml",
            "lambdaORM.yaml",
            ".env",
            "",
        ] {
            assert_eq!(issues(json!([{ "name": "a", "file": file }])), 1, "{file}");
        }
        assert_eq!(issues(json!([{ "name": "a", "file": 1 }])), 1);
        assert_eq!(
            issues(json!([{ "name": "a", "file": "v/a.yaml" }, { "name": "b", "file": "v/a.yaml" }])),
            1
        );
    }

    #[test]
    fn files_written_all_or_none() {
        let dir = folder();
        std::fs::write(dir.join("views/a.yaml"), "a").unwrap();
        let change = |file: &str, content: Option<&str>| FileChange {
            file: file.into(),
            content: content.map(str::to_owned),
        };
        let written = Written::write(&dir, &[change("views/a.yaml", None), change("new/b.yaml", Some("b"))]).unwrap();
        assert!(!dir.join("views/a.yaml").exists() && dir.join("new/b.yaml").exists());
        written.restore().unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("views/a.yaml")).unwrap(), "a");
        assert!(!dir.join("new/b.yaml").exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
