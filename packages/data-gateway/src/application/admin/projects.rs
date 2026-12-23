//! The projects of the application of a schema (λORM's `application.projects`), each in its own file next to the
//! `lambdaORM.yaml` (orig: `projects`, `projectContent`, `writeProject`, `readProjectFile`, `writeProjectFile` and
//! `createProject` of `adminService.ts`): what the explorer of the IDE lists and edits. A file written is kept only if
//! the schema still loads with it; else what there was is put back.

use serde_json::{Value, json};

use super::workbench::to_yaml;
use super::{AdminService, SCHEMA_FILE, tracing_info, version_of, write_atomic};
use crate::application::schemas::ServedSchema;
use crate::application::yaml_merge;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::schema_patch::{PatchError, SchemaPatch, apply_patch};

/// A project as `application.projects` of the lambdaORM.yaml has it: its file, or written there
#[derive(Debug, Clone)]
pub struct ProjectRef {
    pub name: String,
    pub file: Option<String>,
}

/// The file of an element of the schema that is written whole: a project, or a view
#[derive(Clone, Copy)]
pub(super) struct ElementFile<'a> {
    pub what: &'a str,
    pub keys: &'a str,
    pub name: &'a str,
    pub file: &'a str,
    /// the kind of its change in the history
    pub kind: &'a str,
}

/// A name of a project or of an element: an identifier (letters, digits, _)
pub fn is_app_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// A file of the workspace in YAML or JSON: relative, without `..`, not hidden, not a URL
pub fn is_workspace_config_file(file: &str) -> bool {
    if file.is_empty() || file.starts_with('/') || file.contains('\\') {
        return false;
    }
    // a scheme (http:, file:, c:)
    if let Some((scheme, _)) = file.split_once(':')
        && scheme.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && scheme.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
    {
        return false;
    }
    let lower = file.to_ascii_lowercase();
    !file
        .split('/')
        .any(|p| p.is_empty() || p == "." || p == ".." || p.starts_with('.'))
        && [".yaml", ".yml", ".json"].iter().any(|e| lower.ends_with(e))
}

/// The projects of the lambdaORM.yaml as written (a project with a name), and the schema itself
fn project_refs(text: &str) -> GatewayResult<(Value, Vec<ProjectRef>)> {
    let schema: Value = serde_yaml_ng::from_str::<Value>(text)
        .map(|v| if v.is_null() { json!({}) } else { v })
        .map_err(|e| GatewayError::new(422, "SchemaValidationError", format!("{SCHEMA_FILE} is not YAML: {e}")))?;
    let projects = schema
        .pointer("/application/projects")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|p| {
                    Some(ProjectRef {
                        name: p.get("name")?.as_str()?.to_owned(),
                        file: p.get("file").and_then(Value::as_str).map(str::to_owned),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok((schema, projects))
}

/// The files of the workspace the projects and the views of a lambdaORM.yaml are in, and what each one has: what a copy of it needs.
/// One that is not there is left out, as the schema it is copied from says it already.
pub(super) fn element_files(text: &str, workspace: &std::path::Path) -> GatewayResult<Vec<(String, Vec<u8>)>> {
    let (schema, projects) = project_refs(text)?;
    Ok(projects
        .into_iter()
        .filter_map(|project| project.file)
        .chain(super::view_files::view_files(&schema))
        .filter(|file| is_workspace_config_file(file))
        .filter_map(|file| std::fs::read(workspace.join(&file)).ok().map(|content| (file, content)))
        .collect())
}

/// The file of a project in the workspace: relative, inside it, not hidden; a project written in the schema has none
fn file_of_project(project: &ProjectRef) -> GatewayResult<String> {
    let Some(file) = project.file.as_deref().filter(|f| !f.is_empty()) else {
        return Err(GatewayError::bad_request(format!(
            "the project {} is written in {SCHEMA_FILE}: edit it there",
            project.name
        )));
    };
    let relative = file.replace('\\', "/");
    let relative = relative.strip_prefix("./").unwrap_or(&relative).to_owned();
    let outside = relative.starts_with("http://")
        || relative.starts_with("https://")
        || relative.starts_with('/')
        || relative.split('/').any(|p| p == ".." || p.starts_with('.'));
    if outside {
        return Err(GatewayError::forbidden(format!(
            "the file of the project {} ({file}) is not in the workspace",
            project.name
        )));
    }
    Ok(relative)
}

fn not_found_project(name: &str, path: &str) -> GatewayError {
    GatewayError::not_found(format!(
        "no project \"{name}\" in {SCHEMA_FILE} of \"{}\"",
        if path.is_empty() { "/" } else { path }
    ))
}

impl AdminService {
    fn schema_text(schema: &ServedSchema, path: &str) -> GatewayResult<String> {
        std::fs::read_to_string(schema.workspace.join(SCHEMA_FILE))
            .map_err(|_| GatewayError::not_found(format!("schema \"{path}\" has no {SCHEMA_FILE}")))
    }

    /// The projects of the application: each with its file, or written in the schema
    pub fn projects(&self, principal: &Principal, path: &str) -> GatewayResult<Value> {
        self.require(principal, "config.read", path)?;
        let schema = self.schema(path)?;
        let (_, projects) = project_refs(&Self::schema_text(&schema, path)?)?;
        let list: Vec<Value> = projects
            .iter()
            .map(|p| match &p.file {
                Some(file) => json!({ "name": p.name, "file": file, "inline": false }),
                None => json!({ "name": p.name, "inline": true }),
            })
            .collect();
        Ok(json!({ "projects": list }))
    }

    /// The text of the file of a project, with its version (to write it back)
    pub fn project_content(&self, principal: &Principal, path: &str, name: &str) -> GatewayResult<Value> {
        self.require(principal, "config.read", path)?;
        let schema = self.schema(path)?;
        let (_, projects) = project_refs(&Self::schema_text(&schema, path)?)?;
        let project = projects
            .iter()
            .find(|p| p.name == name)
            .ok_or_else(|| not_found_project(name, path))?;
        let file = file_of_project(project)?;
        let bytes = std::fs::read(schema.workspace.join(&file)).map_err(|_| {
            GatewayError::not_found(format!(
                "{file}, the file of the project {}, is not in the workspace",
                project.name
            ))
        })?;
        Ok(
            json!({ "name": project.name, "file": file, "text": String::from_utf8_lossy(&bytes), "version": version_of(&bytes) }),
        )
    }

    /// The project of a file as `application.projects[].file` names it
    fn project_of_file(&self, schema: &ServedSchema, path: &str, file: Option<&str>) -> GatewayResult<ProjectRef> {
        let Some(file) = file.map(str::trim).filter(|f| !f.is_empty()) else {
            return Err(GatewayError::bad_request(
                "file is required (the file of a project, as application.projects[].file says it)",
            ));
        };
        let wanted = file.strip_prefix("./").unwrap_or(file);
        let (_, projects) = project_refs(&Self::schema_text(schema, path)?)?;
        projects
            .into_iter()
            .filter_map(|p| {
                let own = p.file.as_deref()?.strip_prefix("./").unwrap_or(p.file.as_deref()?).to_owned();
                is_workspace_config_file(&own).then_some(ProjectRef { name: p.name, file: Some(own) })
            })
            .find(|p| p.file.as_deref() == Some(wanted))
            .ok_or_else(|| {
                GatewayError::not_found(format!(
                    "\"{file}\" is not the file of a project of \"{}\" (application.projects[].file of its {SCHEMA_FILE})",
                    if path.is_empty() { "/" } else { path }
                ))
            })
    }

    /// The file of a project by its path (`?file=projects/crm.yaml`)
    pub fn read_project_file(&self, principal: &Principal, path: &str, file: Option<&str>) -> GatewayResult<Value> {
        self.require(principal, "config.read", path)?;
        let schema = self.schema(path)?;
        let project = self.project_of_file(&schema, path, file)?;
        let file = project.file.clone().unwrap_or_default();
        let bytes = std::fs::read(schema.workspace.join(&file)).map_err(|_| {
            GatewayError::not_found(format!(
                "{file}, the file of the project {}, is not in \"{}\"",
                project.name,
                if path.is_empty() { "/" } else { path }
            ))
        })?;
        Ok(
            json!({ "path": file, "project": project.name, "text": String::from_utf8_lossy(&bytes), "version": version_of(&bytes) }),
        )
    }

    /// Replaces the file of a project (by its path) if it is still the version read
    pub async fn write_project_file(
        &self,
        principal: &Principal,
        path: &str,
        file: Option<&str>,
        text: Option<&str>,
        if_match: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(principal, "config.write", path)?;
        let schema = self.schema(path)?;
        let project = self.project_of_file(&schema, path, file)?;
        let file = project.file.clone().unwrap_or_default();
        let version = self
            .write_project_text(
                principal,
                &schema,
                path,
                &project,
                &file,
                text,
                if_match,
                "schema.write",
            )
            .await?;
        Ok(json!({ "path": file, "version": version }))
    }

    /// Replaces the file of a project (by its name) if it is still the version read
    pub async fn write_project(
        &self,
        principal: &Principal,
        path: &str,
        name: &str,
        text: Option<&str>,
        if_match: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(principal, "config.write", path)?;
        let schema = self.schema(path)?;
        let (_, projects) = project_refs(&Self::schema_text(&schema, path)?)?;
        let project = projects
            .into_iter()
            .find(|p| p.name == name)
            .ok_or_else(|| not_found_project(name, path))?;
        let file = file_of_project(&project)?;
        let version = self
            .write_project_text(principal, &schema, path, &project, &file, text, if_match, "schema.file")
            .await?;
        Ok(json!({ "version": version }))
    }

    /// The text of a project to its file (`write_element_file`)
    #[allow(clippy::too_many_arguments)]
    async fn write_project_text(
        &self,
        principal: &Principal,
        schema: &ServedSchema,
        path: &str,
        project: &ProjectRef,
        file: &str,
        text: Option<&str>,
        if_match: Option<&str>,
        kind: &str,
    ) -> GatewayResult<String> {
        let element = ElementFile {
            what: "project",
            keys: "name, description, content",
            name: &project.name,
            file,
            kind,
        };
        self.write_element_file(principal, schema, path, &element, text, if_match)
            .await
    }

    /// The text of a project or of a view to its file: YAML (or JSON) of that element, the version read, and the schema
    /// still loads with it (else what there was is put back: 422 with why)
    pub(super) async fn write_element_file(
        &self,
        principal: &Principal,
        schema: &ServedSchema,
        path: &str,
        element: &ElementFile<'_>,
        text: Option<&str>,
        if_match: Option<&str>,
    ) -> GatewayResult<String> {
        let ElementFile {
            what,
            keys,
            name,
            file,
            kind,
        } = *element;
        let text =
            text.ok_or_else(|| GatewayError::bad_request(format!("text is required (the file of the {what})")))?;
        let if_match = if_match.filter(|v| !v.is_empty()).ok_or_else(|| {
            GatewayError::new(
                428,
                "PreconditionRequiredError",
                "say which version it changes: If-Match with the version read",
            )
        })?;
        if text.len() > self.config.max_file_bytes {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                format!(
                    "the file is larger than admin.maxFileBytes ({})",
                    self.config.max_file_bytes
                ),
            ));
        }
        let content: Value = serde_yaml_ng::from_str(text).map_err(|e| {
            Self::invalid(&[json!({ "severity": "error", "message": format!("{file} is not YAML: {e}") })])
        })?;
        if !content.is_object() {
            return Err(Self::invalid(&[
                json!({ "severity": "error", "message": format!("a {what} is an object ({keys})") }),
            ]));
        }
        if let Some(other) = content.get("name").and_then(Value::as_str).filter(|n| *n != name) {
            return Err(Self::invalid(&[json!({
                "severity": "error",
                "message": format!("the file is the one of the {what} {other}, not {name}")
            })]));
        }
        let full = schema.workspace.join(file);
        let _guard = self.lock.lock().await;
        let before = std::fs::read(&full).ok();
        let current = before.as_deref().map(version_of).unwrap_or_default();
        if current != if_match {
            return Err(GatewayError::new(
                412,
                "PreconditionFailedError",
                format!("{file} of \"{path}\" changed since it was read"),
            )
            .with_details(json!({ "version": current, "text": before.as_deref().map(String::from_utf8_lossy) })));
        }
        write_atomic(&full, text.as_bytes())?;
        if let Err(error) = schema.load().await {
            // the schema doesn't start with it: put back what there was
            match &before {
                Some(bytes) => write_atomic(&full, bytes)?,
                None => {
                    let _ = std::fs::remove_file(&full);
                }
            }
            let _ = schema.load().await;
            return Err(Self::invalid(&[
                json!({ "severity": "error", "message": error.message }),
            ]));
        }
        schema.workspace_changed("schema", &[file.to_owned()]);
        let after = version_of(text.as_bytes());
        let diff = before
            .as_deref()
            .and_then(|b| super::history::diff_of(&String::from_utf8_lossy(b), text));
        let mut change = json!({ "kind": kind, "target": file, "diff": diff });
        if kind == "schema.write" {
            change["version"] =
                json!({ "before": super::history::short(if_match), "after": super::history::short(&after) });
        }
        self.changed(principal, schema, change, None);
        tracing_info(&format!(
            "admin: \"{}\" wrote {}/{file}",
            principal.name,
            schema.label()
        ));
        Ok(version_of(text.as_bytes()))
    }

    /// A new project in its own file (name: <project>, content: []) and its reference in application.projects of the
    /// lambdaORM.yaml (projects/<name>.yaml by default)
    pub async fn create_project(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "application.write", path)?;
        let name = body
            .get("name")
            .and_then(Value::as_str)
            .filter(|n| is_app_name(n))
            .ok_or_else(|| {
                GatewayError::bad_request("name is the one of the project: an identifier (letters, digits, _)")
            })?;
        let file = body
            .get("file")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|f| !f.is_empty())
            .map_or_else(
                || format!("projects/{name}.yaml"),
                |f| f.strip_prefix("./").unwrap_or(f).to_owned(),
            );
        if !is_workspace_config_file(&file) {
            return Err(GatewayError::bad_request(format!(
                "\"{file}\" is not a file of the workspace in YAML or JSON (relative, without ..)"
            )));
        }
        let description = body
            .get("description")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|d| !d.is_empty());
        // what it starts with (the project of a known schema); a schema that doesn't load with it is put back below
        let elements = match body.get("content") {
            None | Some(Value::Null) => json!([]),
            Some(content @ Value::Array(_)) => content.clone(),
            Some(_) => return Err(GatewayError::bad_request("content is a list of elements")),
        };
        let schema = self.schema(path)?;
        let label = if path.is_empty() { "/" } else { path };
        let _guard = self.lock.lock().await;
        let before = Self::schema_text(&schema, path)?;
        let (doc, projects) = project_refs(&before)?;
        if projects.iter().any(|p| p.name == name) {
            return Err(GatewayError::conflict(format!(
                "the application of \"{label}\" already has the project {name}"
            )));
        }
        let used = projects
            .iter()
            .any(|p| p.file.as_deref().map(|f| f.strip_prefix("./").unwrap_or(f)) == Some(file.as_str()));
        if used || schema.workspace.join(&file).exists() {
            return Err(GatewayError::conflict(format!(
                "{file} is already a file of \"{label}\": give the project another file"
            )));
        }
        let mut content = vec![("name".to_owned(), Value::from(name))];
        if let Some(description) = description {
            content.push(("description".to_owned(), Value::from(description)));
        }
        content.push(("content".to_owned(), elements));
        let project_text = to_yaml(&content);
        // application: written empty (null) or not there: its projects are its first key
        let mut base = doc.clone();
        if !base.get("application").is_some_and(Value::is_object) {
            base["application"] = json!({});
        }
        let patch = SchemaPatch {
            op: "add".into(),
            at: vec!["application".into(), "projects".into()],
            value: Some(json!({ "name": name, "file": file })),
            to: None,
            expected: None,
        };
        let patched = apply_patch(&base, &patch).map_err(|error| match error {
            PatchError::Invalid(message) | PatchError::Conflict(message, _) => GatewayError::bad_request(message),
            PatchError::NotFound(message) => GatewayError::not_found(message),
        })?;
        let text = yaml_merge::merge(&before, &patched.schema);
        let project_file = schema.workspace.join(&file);
        if let Some(dir) = project_file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| GatewayError::internal(format!("{file}: {e}")))?;
        }
        let schema_file = schema.workspace.join(SCHEMA_FILE);
        write_atomic(&project_file, project_text.as_bytes())?;
        write_atomic(&schema_file, text.as_bytes())?;
        if let Err(error) = schema.load().await {
            write_atomic(&schema_file, before.as_bytes())?;
            let _ = std::fs::remove_file(&project_file);
            let _ = schema.load().await;
            return Err(Self::invalid(&[
                json!({ "severity": "error", "message": error.message }),
            ]));
        }
        schema.workspace_changed("schema", &[SCHEMA_FILE.to_owned(), file.clone()]);
        let after_version = version_of(text.as_bytes());
        self.changed(
            principal,
            &schema,
            json!({
                "kind": "schema.patch",
                "target": format!("application/projects/{name}"),
                "op": "add",
                "after": { "name": name, "file": file },
                "diff": super::history::json_diff(&doc, &patched.schema, ""),
                "version": { "before": super::history::short(&version_of(before.as_bytes())), "after": super::history::short(&after_version) }
            }),
            Some(&super::history::short(&after_version)),
        );
        tracing_info(&format!(
            "admin: \"{}\" created the project {name} ({file}) in {}/{SCHEMA_FILE}",
            principal.name,
            schema.label()
        ));
        Ok(json!({ "name": name, "file": file, "version": version_of(text.as_bytes()) }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_files() {
        assert!(is_app_name("crm_2"));
        assert!(!is_app_name("2crm"));
        assert!(!is_app_name("a-b"));
        assert!(is_workspace_config_file("projects/crm.yaml"));
        assert!(is_workspace_config_file("crm.json"));
        assert!(!is_workspace_config_file("../crm.yaml"));
        assert!(!is_workspace_config_file("/etc/crm.yaml"));
        assert!(!is_workspace_config_file("projects/.hidden.yaml"));
        assert!(!is_workspace_config_file("https://x/crm.yaml"));
        assert!(!is_workspace_config_file("projects/crm.txt"));
    }

    #[test]
    fn the_projects_of_a_schema() {
        let (_, projects) =
            project_refs("application:\n  projects:\n    - name: base\n      file: projects/base.yaml\n    - name: inline\n      content: []\n").unwrap();
        assert_eq!(projects.len(), 2);
        assert_eq!(projects[0].file.as_deref(), Some("projects/base.yaml"));
        assert!(projects[1].file.is_none());
        assert_eq!(file_of_project(&projects[0]).unwrap(), "projects/base.yaml");
        assert_eq!(file_of_project(&projects[1]).unwrap_err().status, 400);
        let outside = ProjectRef {
            name: "x".into(),
            file: Some("../x.yaml".into()),
        };
        assert_eq!(file_of_project(&outside).unwrap_err().status, 403);
        assert!(project_refs("domain: {}").unwrap().1.is_empty());
    }
}
