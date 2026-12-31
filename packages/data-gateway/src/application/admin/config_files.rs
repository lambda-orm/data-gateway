//! Every file of the configuration of the gateway, as one thing (docs/SETTINGS.md): `data-gateway.config.yaml` and, in
//! `schemas/<route>/`, the workspace of each schema without what isn't configuration (its .env, its state, its logs, its
//! databases). They go to a repository or a `.zip`, and come from them: first what would change, then exactly that.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::settings::{RepositoryConfig, SettingsFile, write_in_place};
use super::{AdminService, SCHEMA_FILE, now_stamp, tracing_info, variables_of, version_of, write_atomic};
use crate::application::settings::value_of;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::settings::{plain_secrets, relative_path};
use crate::infrastructure::log;

/// The index of some files
pub fn index_of(files: &Files) -> Vec<u8> {
    let names: Vec<&String> = files.keys().collect();
    let mut text = serde_json::to_string_pretty(&json!({ "files": names })).unwrap_or_default();
    text.push('\n');
    text.into_bytes()
}

/// One that is only read is not pushed to
fn pushed_to(config: &RepositoryConfig) -> GatewayResult<()> {
    if config.kind.writable() {
        return Ok(());
    }
    Err(GatewayError::conflict(
        "Spring Cloud Config is only read: push to the repository it serves",
    ))
}

/// By their path, with `/`
pub type Files = BTreeMap<String, Vec<u8>>;

pub const CONFIG_FILE: &str = "data-gateway.config.yaml";
/// The names of the files, for the repositories that can't be walked
pub const INDEX_FILE: &str = "data-gateway.files.json";
const SCHEMAS: &str = "schemas/";
/// the folder of a schema at the root
const ROOT_SCHEMA: &str = "_";
/// The most all the files take
const MAX_BYTES: usize = 64 * 1024 * 1024;
/// A file larger than this isn't configuration
const MAX_FILE: u64 = 5 * 1024 * 1024;
/// Folders of a workspace that aren't configuration
const NOT_FOLDERS: &[&str] = &["orm_state", "logs", "node_modules", "target", "dist"];
/// Databases, and what they leave next to them
const NOT_FILES: &[&str] = &[
    "sqlite",
    "sqlite3",
    "db",
    "sqlite-wal",
    "sqlite-shm",
    "sqlite-journal",
    "db-wal",
    "db-shm",
    "db-journal",
    "log",
];
/// How many previews wait to be applied, and for how long
const STAGED: usize = 4;
const STAGED_FOR: std::time::Duration = std::time::Duration::from_secs(30 * 60);

/// What pull or upload would write
pub struct Staged {
    id: String,
    by: String,
    at: std::time::Instant,
    files: Files,
    /// the files there were when it was shown
    base: String,
    /// of a pull: the repository it comes from
    repository: Option<String>,
}

/// A file, with what it had and what it will have; none: it isn't there
pub(super) type Write<'a> = (PathBuf, Option<&'a Vec<u8>>, Option<&'a Vec<u8>>);

pub(super) fn digest(files: &Files) -> String {
    let mut all = Vec::new();
    for (path, content) in files {
        all.extend_from_slice(format!("{path}\0{}\0", version_of(content)).as_bytes());
    }
    version_of(&all)
}

fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

pub(super) fn folder_of(route: &str) -> String {
    format!("{SCHEMAS}{}/", if route.is_empty() { ROOT_SCHEMA } else { route })
}

/// Whether a file of a workspace is configuration: `state` is its folder of state
fn is_configuration(relative: &str, state: Option<&str>) -> bool {
    let segments: Vec<&str> = relative.split('/').collect();
    let extension = relative
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    !segments.iter().any(|s| s.starts_with('.'))
        && !segments[..segments.len() - 1].iter().any(|s| NOT_FOLDERS.contains(s))
        && !NOT_FILES.contains(&extension.as_str())
        && !state.is_some_and(|s| relative.starts_with(&format!("{s}/")))
}

/// Whether a path of a repository is of the configuration of a gateway: a file, or a folder on the way to one
pub fn is_configuration_path(path: &str) -> bool {
    path == CONFIG_FILE
        || path == "schemas"
        || path
            .strip_prefix(SCHEMAS)
            .is_some_and(|rest| is_configuration(rest, None))
}

/// The folder of state of a schema, when it is in its workspace
fn state_of(text: &str) -> Option<String> {
    let value: Value = serde_yaml_ng::from_str(text).ok()?;
    let path = value.pointer("/infrastructure/paths/state")?.as_str()?;
    relative_path(path.trim_start_matches("./"))
}

/// The configuration files of a workspace, by their path in it
pub(super) fn workspace_files(root: &Path) -> GatewayResult<Files> {
    let text = std::fs::read_to_string(root.join(SCHEMA_FILE)).unwrap_or_default();
    let state = state_of(&text);
    let mut out = Files::new();
    let mut folders = vec![String::new()];
    while let Some(folder) = folders.pop() {
        let Ok(entries) = std::fs::read_dir(root.join(&folder)) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let relative = if folder.is_empty() {
                name
            } else {
                format!("{folder}/{name}")
            };
            // a link could bring a file from outside of the workspace
            let Ok(meta) = entry.path().symlink_metadata() else {
                continue;
            };
            if meta.is_dir() {
                if is_configuration(&format!("{relative}/x"), state.as_deref()) {
                    folders.push(relative);
                }
            } else if meta.is_file() && meta.len() <= MAX_FILE && is_configuration(&relative, state.as_deref()) {
                let content = std::fs::read(entry.path())
                    .map_err(|e| GatewayError::internal(format!("{relative} can't be read: {e}")))?;
                out.insert(relative, content);
            }
        }
    }
    Ok(out)
}

/// The routes of the schemas of some files: the folders with a lambdaORM.yaml
pub(super) fn routes_of(files: &Files) -> Vec<String> {
    let mut routes: Vec<String> = Vec::new();
    let mut all: Vec<&str> = files
        .keys()
        .filter_map(|path| path.strip_prefix(SCHEMAS)?.strip_suffix(SCHEMA_FILE)?.strip_suffix('/'))
        .collect();
    all.sort_by_key(|route| route.len());
    for route in all {
        // one inside another is a file of it
        if !routes.iter().any(|r| route.starts_with(&format!("{r}/"))) {
            routes.push(route.to_owned());
        }
    }
    routes.sort();
    routes
        .into_iter()
        .map(|r| if r == ROOT_SCHEMA { String::new() } else { r })
        .collect()
}

/// The files of a repository that are of the configuration: the others (a README) are neither read nor deleted
pub fn recognized(files: Files) -> Files {
    let folders: Vec<String> = routes_of(&files).iter().map(|r| folder_of(r)).collect();
    let of_schema = |path: &str| {
        folders.iter().any(|f| {
            path.strip_prefix(f.as_str())
                .is_some_and(|relative| is_configuration(relative, None))
        })
    };
    files
        .into_iter()
        .filter(|(path, _)| path == CONFIG_FILE || of_schema(path))
        .collect()
}

/// The files that come, checked: every path is one the gateway would have written
pub(super) fn checked(files: Files) -> GatewayResult<Files> {
    let routes = routes_of(&files);
    let mut out = Files::new();
    for (path, content) in files {
        if path == CONFIG_FILE {
            out.insert(path, content);
            continue;
        }
        // what isn't of the configuration (a README of the repository) is left where it is
        let Some(route) = routes.iter().find(|r| path.starts_with(&folder_of(r))) else {
            continue;
        };
        let relative = &path[folder_of(route).len()..];
        if relative_path(relative).as_deref() != Some(relative) {
            return Err(validation(format!("{path} is not a path of a file")));
        }
        if is_configuration(relative, None) {
            out.insert(path, content);
        }
    }
    if out.is_empty() {
        return Err(validation(format!(
            "there is no configuration there: neither {CONFIG_FILE} nor schemas/<route>/{SCHEMA_FILE}"
        )));
    }
    Ok(out)
}

/// The files of what is uploaded: a `.zip` (its files at its root, or in one folder), or the text of the configuration
fn uploaded(body: &[u8]) -> GatewayResult<Files> {
    if !body.starts_with(b"PK") {
        std::str::from_utf8(body).map_err(|_| validation(format!("it is neither a .zip nor a {CONFIG_FILE}")))?;
        return Ok(Files::from([(CONFIG_FILE.to_owned(), body.to_vec())]));
    }
    let files = crate::infrastructure::zip::files_of(body, MAX_BYTES).map_err(validation)?;
    let whole = |path: &str| path == CONFIG_FILE || path.starts_with(SCHEMAS);
    if files.iter().any(|(path, _)| whole(path)) {
        return Ok(files.into_iter().collect());
    }
    Ok(files
        .into_iter()
        .filter_map(|(path, content)| path.split_once('/').map(|(_, rest)| (rest.to_owned(), content)))
        .collect())
}

/// What changes from some files to others; only in what comes: a schema that isn't there stays as it is
pub(super) fn changes(now: &Files, next: &Files) -> Vec<Value> {
    let routes = routes_of(next);
    let comes = |path: &str| routes.iter().any(|r| path.starts_with(&folder_of(r)));
    let paths: BTreeSet<&String> = next.keys().chain(now.keys().filter(|p| comes(p))).collect();
    let mut out = Vec::new();
    for path in paths {
        let (before, after) = (now.get(path), next.get(path));
        if before == after {
            continue;
        }
        let kind = match (before, after) {
            (None, _) => "add",
            (_, None) => "remove",
            _ => "change",
        };
        let text = |content: Option<&Vec<u8>>| {
            content
                .map_or(Some(""), |c| std::str::from_utf8(c).ok())
                .map(str::to_owned)
        };
        let mut change = json!({ "path": path, "kind": kind });
        if let (Some(before), Some(after)) = (text(before), text(after)) {
            let (added, removed) = super::workspaces::lines_changed(&before, &after);
            change["added"] = added.into();
            change["removed"] = removed.into();
        }
        out.push(change);
    }
    out
}

impl AdminService {
    /// Every file of the configuration as it is now
    fn config_files(&self, settings: &SettingsFile) -> GatewayResult<Files> {
        let mut files = Files::from([(CONFIG_FILE.to_owned(), settings.text()?.into_bytes())]);
        for schema in self.directory.all() {
            let folder = folder_of(&schema.path);
            files.extend(
                workspace_files(&schema.workspace)?
                    .into_iter()
                    .map(|(path, content)| (format!("{folder}{path}"), content)),
            );
        }
        if files.values().map(Vec::len).sum::<usize>() > MAX_BYTES {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                "the configuration is more than 64 MB",
            ));
        }
        Ok(files)
    }

    /// Where what is replaced is kept, and what was last seen of the repository
    fn settings_folder(&self) -> PathBuf {
        settings_folder_of(self.workspaces.as_ref().map(|w| w.root.as_path()))
    }

    fn seen_of(&self, repository: &str) -> Option<String> {
        seen_in(&self.settings_folder(), repository)
    }

    fn remember(&self, repository: &str, files: &Files) {
        remember_in(&self.settings_folder(), repository, files);
    }

    /// The configuration in a `.zip`
    pub fn download_config(&self, who: &Principal) -> GatewayResult<Vec<u8>> {
        let settings = self.settings_for(who, &["roles"])?;
        let files = self.config_files(settings)?;
        // to leave them where Spring Cloud Config or a bucket serves them
        let index = (INDEX_FILE.to_owned(), index_of(&files));
        let files: Vec<(String, Vec<u8>)> = files.into_iter().chain([index]).collect();
        tracing_info(&format!(
            "admin: \"{}\" downloaded the configuration ({} files)",
            who.name,
            files.len()
        ));
        crate::infrastructure::zip::zip_of(&files).map_err(|e| GatewayError::internal(e.to_string()))
    }

    /// The variables some files use that have no value here, by where they are
    fn missing_variables(&self, settings: &SettingsFile, files: &Files) -> Vec<Value> {
        let mut out = Vec::new();
        let mut look = |at: &str, text: &[u8], values: &BTreeMap<String, String>| {
            let used = variables_of(&String::from_utf8_lossy(text));
            for name in used {
                if value_of(&name, values).is_none() {
                    out.push(json!({ "name": name, "in": at }));
                }
            }
        };
        if let Some(text) = files.get(CONFIG_FILE) {
            look(CONFIG_FILE, text, &settings.live.secret_values());
        }
        for route in routes_of(files) {
            let file = format!("{}{SCHEMA_FILE}", folder_of(&route));
            let values = match self.directory.find(&route) {
                Some(schema) => self.values_of(&schema),
                None => settings.live.secret_values(),
            };
            look(&file, &files[&file], &values);
        }
        out
    }

    /// What some files would change, kept until it is applied
    async fn stage(
        &self,
        who: &Principal,
        settings: &SettingsFile,
        files: Files,
        repository: Option<String>,
    ) -> GatewayResult<Value> {
        let files = checked(files)?;
        if let Some(text) = files.get(CONFIG_FILE) {
            std::str::from_utf8(text).map_err(|_| validation(format!("{CONFIG_FILE} is not text")))?;
        }
        let mut problems: Vec<String> = Vec::new();
        let routes = routes_of(&files);
        for route in &routes {
            let file = format!("{}{SCHEMA_FILE}", folder_of(route));
            let text = String::from_utf8_lossy(&files[&file]).into_owned();
            let issues = Self::issues(&text);
            if !issues.is_empty() {
                problems.push(format!("{file}: {}", Self::invalid(&issues).message));
            }
            if self.directory.find(route).is_none() {
                if self.workspaces.is_none() {
                    problems.push(format!(
                        "the schema {route} is new, and a new one needs orm.workspacePath"
                    ));
                }
                problems.extend(super::workspaces::path_issues(route));
            }
        }
        let now = self.config_files(settings)?;
        let list = changes(&now, &files);
        let new: Vec<&String> = routes.iter().filter(|r| self.directory.find(r).is_none()).collect();
        let kept: Vec<String> = self
            .directory
            .all()
            .iter()
            .map(|s| s.path.clone())
            .filter(|p| !routes.contains(p))
            .collect();
        let missing = self.missing_variables(settings, &files);
        let id = uuid::Uuid::new_v4().simple().to_string();
        let answer = json!({
            "id": id, "changes": list, "newSchemas": new, "untouchedSchemas": kept, "missingVariables": missing, "problems": problems,
        });
        if problems.is_empty() {
            let mut staged = settings.staged.lock().expect("staged");
            staged.retain(|s| s.at.elapsed() < STAGED_FOR);
            if staged.len() >= STAGED {
                staged.remove(0);
            }
            staged.push(Staged {
                id,
                by: who.name.clone(),
                at: std::time::Instant::now(),
                files,
                base: digest(&now),
                repository,
            });
        }
        Ok(answer)
    }

    /// What a file uploaded (a `.zip`, or a `data-gateway.config.yaml`) would change
    pub async fn preview_upload(&self, who: &Principal, body: &[u8]) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &["roles"])?;
        self.stage(who, settings, uploaded(body)?, None).await
    }

    /// What the repository would change
    pub async fn preview_pull(&self, who: &Principal) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &["roles"])?;
        let config = settings.repository_config(None)?;
        let files = settings.repository.read(&config).await?;
        if files.is_empty() {
            return Err(GatewayError::conflict(
                "the repository has no configuration there yet: push first",
            ));
        }
        self.stage(who, settings, files, Some(config.place())).await
    }

    /// Writes what a preview showed: all of it or nothing. What it replaces is kept in a `.zip`
    pub async fn apply_config(&self, who: &Principal, id: &str) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &["roles"])?;
        let guard = self.lock.lock().await;
        let staged = {
            let mut all = settings.staged.lock().expect("staged");
            let found = all
                .iter()
                .position(|s| s.id == id && s.by == who.name && s.at.elapsed() < STAGED_FOR);
            found
                .map(|i| all.remove(i))
                .ok_or_else(|| GatewayError::not_found("that preview is no longer here: see it again"))?
        };
        let now = self.config_files(settings)?;
        if digest(&now) != staged.base {
            return Err(GatewayError::conflict(
                "the configuration changed since the preview: see it again",
            ));
        }
        let list = changes(&now, &staged.files);
        let before = settings.value()?;
        let config = staged
            .files
            .get(CONFIG_FILE)
            .map(|c| String::from_utf8_lossy(c).into_owned());
        // where each file goes; the schemas that are new, in the folder of the workspaces
        let routes = routes_of(&staged.files);
        let folder = |route: &str| match (self.directory.find(route), &self.workspaces) {
            (Some(schema), _) => Ok(schema.workspace.clone()),
            (None, Some(workspaces)) => Ok(workspaces.root.join(route)),
            (None, None) => Err(GatewayError::conflict(format!(
                "the schema {route} needs orm.workspacePath"
            ))),
        };
        let mut writes: Vec<Write<'_>> = Vec::new();
        for change in &list {
            let path = change["path"].as_str().unwrap_or_default();
            let target = if path == CONFIG_FILE {
                settings.file.clone()
            } else {
                let route = routes
                    .iter()
                    .find(|r| path.starts_with(&folder_of(r)))
                    .map(String::as_str)
                    .unwrap_or_default();
                target_in(&folder(route)?, &path[folder_of(route).len()..])?
            };
            writes.push((target, now.get(path), staged.files.get(path)));
        }
        let new: Vec<&String> = routes.iter().filter(|r| self.directory.find(r).is_none()).collect();
        for route in &new {
            let target = folder(route)?;
            if target.exists() {
                return Err(GatewayError::conflict(format!(
                    "the folder of the new schema {route} already exists"
                )));
            }
        }
        let kept = self.keep(&now)?;
        let vault = match &config {
            Some(text) => settings.live.follow_vault_of(&super::settings::parsed(text)?).await?,
            None => settings.live.vault(),
        };
        write_all(writes, &settings.file, || match &config {
            Some(text) => settings.check(text).map(|_| ()),
            None => Ok(()),
        })
        .inspect_err(|_| settings.live.use_vault(vault))?;
        settings.apply(&settings.value()?)?;
        for route in &new {
            if let Some(workspaces) = &self.workspaces {
                self.directory.add((workspaces.make)(route, folder(route)?))?;
                self.catalog.add_schema(route);
            }
        }
        if let Some(repository) = &staged.repository {
            self.remember(repository, &staged.files);
        }
        drop(guard);
        let touched = |route: &str| {
            list.iter()
                .any(|c| c["path"].as_str().is_some_and(|p| p.starts_with(&folder_of(route))))
        };
        let after = settings.value()?;
        let environment = before.get("storages") != after.get("storages");
        let mut schemas = Vec::new();
        for schema in self.directory.all() {
            if environment || touched(&schema.path) {
                let _ = schema.load().await;
                schema.workspace_changed("schema", &[SCHEMA_FILE.to_owned()]);
                let state = schema.state();
                schemas.push(
                    json!({ "path": state.path, "status": state.status, "error": state.pending.or(state.reason) }),
                );
            }
        }
        tracing_info(&format!(
            "admin: \"{}\" replaced {} files of the configuration ({}); the ones there were are in {kept}",
            who.name,
            list.len(),
            if staged.repository.is_some() { "pull" } else { "upload" }
        ));
        Ok(json!({ "changes": list, "schemas": schemas, "restart": settings.waiting(&after), "kept": kept }))
    }

    /// The files there are, in a `.zip` of the folder of the settings: its path
    fn keep(&self, files: &Files) -> GatewayResult<String> {
        keep_in(&self.settings_folder(), files)
    }

    /// Why the configuration can't go to a repository: the credentials written in it
    fn credentials_in(files: &Files) -> Vec<String> {
        let value = |content: &[u8]| serde_yaml_ng::from_slice::<Value>(content).unwrap_or_default();
        let mut out = Vec::new();
        for (path, content) in files {
            let found = if path == CONFIG_FILE {
                plain_secrets(&value(content))
            } else if path.ends_with(&format!("/{SCHEMA_FILE}")) {
                plain_secrets(
                    value(content)
                        .pointer("/infrastructure/sources")
                        .unwrap_or(&Value::Null),
                )
            } else {
                continue;
            };
            out.extend(found.into_iter().map(|at| format!("{path}: {at}")));
        }
        out
    }

    /// What push would change in the repository, and why it can't
    pub async fn preview_push(&self, who: &Principal) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &["roles"])?;
        let config = settings.repository_config(None)?;
        pushed_to(&config)?;
        let there = settings.repository.read(&config).await?;
        let files = self.config_files(settings)?;
        let seen = self.seen_of(&config.place());
        // what somebody else pushed, and this gateway hasn't pulled
        let ahead =
            !there.is_empty() && digest(&there) != digest(&files) && seen.as_deref() != Some(digest(&there).as_str());
        let changes = all_changes(&there, &files);
        // the same files, but not compressed or encrypted as it says now
        let rewrites = changes.is_empty() && !settings.repository.is_as_said(&config).await?;
        Ok(json!({
            "changes": changes, "rewrites": rewrites, "credentials": Self::credentials_in(&files), "ahead": ahead,
            "type": config.kind.name(), "place": config.place(), "url": config.get("url"), "branch": config.branch(), "folder": config.folder,
        }))
    }

    /// A commit with the configuration of this gateway. `replace`: also over what it hasn't pulled
    pub async fn push_config(&self, who: &Principal, body: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &["roles"])?;
        let config = settings.repository_config(None)?;
        pushed_to(&config)?;
        let _guard = self.lock.lock().await;
        let files = self.config_files(settings)?;
        let credentials = Self::credentials_in(&files);
        if !credentials.is_empty() {
            return Err(GatewayError::new(
                422,
                "CredentialsError",
                format!(
                    "there are credentials written in the files, they don't go to a repository: {}",
                    credentials.join("; ")
                ),
            )
            .with_details(json!({ "credentials": credentials })));
        }
        let there = settings.repository.read(&config).await?;
        let place = config.place();
        if there == files && settings.repository.is_as_said(&config).await? {
            self.remember(&place, &files);
            return Ok(json!({ "commit": null, "changes": [] }));
        }
        let replace = body.get("replace").and_then(Value::as_bool).unwrap_or(false);
        if !there.is_empty() && !replace && self.seen_of(&place).as_deref() != Some(digest(&there).as_str()) {
            return Err(GatewayError::conflict(
                "the repository has changes this gateway doesn't have: pull first",
            ));
        }
        let message = body
            .get("message")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|m| !m.is_empty())
            .unwrap_or("The configuration of the gateway");
        if message.len() > 2000 {
            return Err(validation("the message has at most 2000 characters"));
        }
        let commit = settings
            .repository
            .write(&config, &there, &files, message, &who.name)
            .await?;
        self.remember(&place, &files);
        tracing_info(&format!(
            "admin: \"{}\" pushed the configuration to {} ({commit})",
            who.name,
            config.place()
        ));
        let commit = Some(commit).filter(|c| !c.is_empty());
        Ok(json!({ "commit": commit, "changes": all_changes(&there, &files) }))
    }
}

/// What changes in the repository: the schemas that aren't in this gateway leave it too
fn all_changes(there: &Files, files: &Files) -> Vec<Value> {
    let mut list = changes(there, files);
    let routes = routes_of(files);
    for path in there.keys() {
        if !files.contains_key(path) && !routes.iter().any(|r| path.starts_with(&folder_of(r))) {
            list.push(json!({ "path": path, "kind": "remove" }));
        }
    }
    list
}

/// Where what is replaced is kept, and what was last seen of the repository
pub(super) fn settings_folder_of(workspaces: Option<&Path>) -> PathBuf {
    match workspaces {
        Some(root) => root.join(".data-gateway").join("settings"),
        None => std::env::temp_dir().join("data-gateway-settings"),
    }
}

pub(super) fn seen_in(folder: &Path, repository: &str) -> Option<String> {
    let text = std::fs::read_to_string(folder.join("repository.json")).ok()?;
    let seen: Value = serde_json::from_str(&text).ok()?;
    (seen["repository"] == repository).then(|| seen["files"].as_str().map(str::to_owned))?
}

pub(super) fn remember_in(folder: &Path, repository: &str, files: &Files) {
    let seen = json!({ "repository": repository, "files": digest(files) }).to_string();
    let kept = std::fs::create_dir_all(folder)
        .map_err(|e| GatewayError::internal(e.to_string()))
        .and_then(|()| write_atomic(&folder.join("repository.json"), seen.as_bytes()));
    if let Err(error) = kept {
        log::warn(&format!(
            "settings: what was seen of the repository is not kept: {}",
            error.message
        ));
    }
}

/// Some files, in a `.zip` of the folder of the settings: its path
pub(super) fn keep_in(folder: &Path, files: &Files) -> GatewayResult<String> {
    let list: Vec<(String, Vec<u8>)> = files.iter().map(|(p, c)| (p.clone(), c.clone())).collect();
    let zip = crate::infrastructure::zip::zip_of(&list).map_err(|e| GatewayError::internal(e.to_string()))?;
    std::fs::create_dir_all(folder)
        .map_err(|e| GatewayError::internal(format!("{} could not be created: {e}", folder.display())))?;
    let file = folder.join(format!("{}.zip", now_stamp()));
    write_atomic(&file, &zip)?;
    Ok(file.to_string_lossy().into_owned())
}

/// Where a file of a workspace goes: a folder that is a link would take it out of the workspace
pub(super) fn target_in(root: &Path, relative: &str) -> GatewayResult<PathBuf> {
    let target = root.join(relative);
    if target
        .ancestors()
        .skip(1)
        .take_while(|p| *p != root)
        .any(Path::is_symlink)
    {
        return Err(GatewayError::conflict(format!(
            "{relative} is in a folder that is a link"
        )));
    }
    Ok(target)
}

/// Writes some files, all of them or none. The configuration goes last: `check` looks at it with the schemas already in
/// their place
pub(super) fn write_all(
    mut writes: Vec<Write<'_>>,
    config: &Path,
    check: impl Fn() -> GatewayResult<()>,
) -> GatewayResult<()> {
    writes.sort_by_key(|(target, ..)| target == config);
    let mut done = 0;
    let mut result = Ok(());
    for (target, _, content) in &writes {
        let checked = if target == config { check() } else { Ok(()) };
        done += 1;
        result = checked.and_then(|()| put(target, content.map(Vec::as_slice)));
        if result.is_err() {
            break;
        }
    }
    if result.is_ok() && !writes.iter().any(|(target, ..)| target == config) {
        result = check();
    }
    if result.is_err() {
        put_back(&writes[..done]);
    }
    result
}

/// Leaves what was written as it was
fn put_back(writes: &[Write<'_>]) {
    for (target, before, _) in writes.iter().rev() {
        if let Err(e) = put(target, before.map(Vec::as_slice)) {
            log::error(&format!(
                "settings: {} was not put back: {}",
                target.display(),
                e.message
            ));
        }
    }
}

/// Writes a file, or deletes it
pub(super) fn put(target: &Path, content: Option<&[u8]>) -> GatewayResult<()> {
    let wrong = |e: std::io::Error| GatewayError::internal(format!("{} could not be written: {e}", target.display()));
    match content {
        Some(content) => {
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(wrong)?;
            }
            write_in_place(target, content)
        }
        None => match std::fs::remove_file(target) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(wrong(e)),
            _ => Ok(()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files(list: &[(&str, &str)]) -> Files {
        list.iter()
            .map(|(p, c)| ((*p).to_owned(), c.as_bytes().to_vec()))
            .collect()
    }

    #[test]
    fn what_is_configuration() {
        for (path, is) in [
            ("lambdaORM.yaml", true),
            ("workbench/projects/1.yaml", true),
            ("data/seed.json", true),
            (".env", false),
            ("workbench/.reports/1.json", false),
            ("data/mock/shop.sqlite", false),
            ("orm_state/a.json", false),
            ("st/a.json", false),
        ] {
            assert_eq!(is_configuration(path, Some("st")), is, "{path}");
        }
        assert_eq!(
            state_of("infrastructure: { paths: { state: ./st } }").as_deref(),
            Some("st")
        );
        assert_eq!(state_of("infrastructure: { paths: { state: /var/st } }"), None);
    }

    #[test]
    fn what_comes_is_checked() {
        let next = checked(files(&[
            ("README.md", "x"),
            (CONFIG_FILE, "a: 1"),
            ("schemas/iot/v1/lambdaORM.yaml", "x"),
            ("schemas/iot/v1/.env", "A=1"),
            ("schemas/iot/v1/data/lambdaORM.yaml", "y"),
        ]))
        .unwrap();
        assert_eq!(
            next.keys().map(String::as_str).collect::<Vec<_>>(),
            [
                CONFIG_FILE,
                "schemas/iot/v1/data/lambdaORM.yaml",
                "schemas/iot/v1/lambdaORM.yaml"
            ]
        );
        assert_eq!(routes_of(&next), ["iot/v1"]);
        assert!(checked(files(&[("schemas/a/lambdaORM.yaml", "x"), ("schemas/a/../../b", "x")])).is_err());
        assert!(checked(files(&[("README.md", "x")])).is_err());
    }

    #[test]
    fn a_schema_that_does_not_come_stays() {
        let now = files(&[
            (CONFIG_FILE, "a: 1\n"),
            ("schemas/a/lambdaORM.yaml", "x\n"),
            ("schemas/a/old.yaml", "o\n"),
            ("schemas/b/lambdaORM.yaml", "b\n"),
        ]);
        let next = files(&[
            ("schemas/a/lambdaORM.yaml", "x\ny\n"),
            ("schemas/c/lambdaORM.yaml", "c\n"),
        ]);
        let found: Vec<String> = changes(&now, &next)
            .iter()
            .map(|c| format!("{} {}", c["kind"].as_str().unwrap(), c["path"].as_str().unwrap()))
            .collect();
        assert_eq!(
            found,
            [
                "change schemas/a/lambdaORM.yaml",
                "remove schemas/a/old.yaml",
                "add schemas/c/lambdaORM.yaml"
            ]
        );
        assert_eq!(all_changes(&now, &next).len(), 5);
    }

    #[test]
    fn an_upload_is_a_zip_or_the_configuration() {
        assert_eq!(uploaded(b"a: 1").unwrap().len(), 1);
        let zip = crate::infrastructure::zip::zip_of(&[(format!("backup/{CONFIG_FILE}"), b"a: 1".to_vec())]).unwrap();
        assert!(uploaded(&zip).unwrap().contains_key(CONFIG_FILE));
        assert!(uploaded(&[0xff, 0xfe]).is_err());
    }
}
