//! The settings of the gateway in management (docs/SETTINGS.md): its configuration read and written, the storages, the
//! repository and the variables. A change is written in `data-gateway.config.yaml` keeping its comments; the storages and
//! the repository are used at once, the rest when the gateway starts again.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use lambdaorm::backup::BackupStores;
use lambdaorm::backup::infrastructure::DefaultBackupStores;
use serde_json::{Map, Value, json};

use super::config_files::Staged;
use super::{AdminService, SCHEMA_FILE, tracing_info, version_of, write_atomic};
use crate::application::settings::{Settings, value_of};
use crate::application::yaml_merge;
use crate::domain::auth::Principal;
use crate::domain::config::read_config;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::settings::{
    compression_of, encryption_of, names_storage, paths_compression, paths_encryption, plain_secrets,
    storage_compression, storage_encryption, storage_issues,
};

pub use super::repository::{Repository, RepositoryConfig, RepositoryKind};
use super::repository::{repository_issues, repository_of_environment, solved_repository};

/// The sections used without starting again
const LIVE: &[&str] = &["storages", "repository", "vault"];

/// Where the configuration is, and what it is changed with
pub struct SettingsFile {
    pub file: PathBuf,
    pub live: Arc<Settings>,
    /// the secrets of the deployment when it started: a user or a port is read only then
    started_with: BTreeMap<String, String>,
    pub(super) repository: Arc<dyn Repository>,
    /// as it was when the gateway started
    started: Value,
    /// where the configuration came from when it started, if it starts from a repository
    pub from: Option<Value>,
    /// what pull and upload would write, until it is applied
    pub(super) staged: std::sync::Mutex<Vec<Staged>>,
}

pub(super) fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

pub(super) fn parsed(text: &str) -> GatewayResult<Value> {
    serde_yaml_ng::from_str::<Value>(text)
        .map(|v| if v.is_null() { json!({}) } else { v })
        .map_err(|e| {
            GatewayError::new(
                422,
                "ConfigValidationError",
                format!("the configuration is not YAML: {e}"),
            )
        })
}

pub(super) fn invalid(issues: &[String]) -> GatewayError {
    GatewayError::new(422, "ConfigValidationError", issues.join("; ")).with_details(json!({ "issues": issues }))
}

/// A file that may be mounted by itself: nothing can be renamed over it, so it is written in its place
pub(super) fn write_in_place(file: &Path, content: &[u8]) -> GatewayResult<()> {
    if write_atomic(file, content).is_ok() {
        return Ok(());
    }
    let before = std::fs::read(file).unwrap_or_default();
    std::fs::write(file, content).map_err(|e| {
        let _ = std::fs::write(file, before);
        GatewayError::conflict(format!(
            "{} can't be written ({e}): mount it to be written, not :ro",
            file.display()
        ))
    })
}

impl SettingsFile {
    pub fn new(file: PathBuf, live: Arc<Settings>, repository: Arc<dyn Repository>) -> Self {
        let started = std::fs::read_to_string(&file)
            .ok()
            .and_then(|t| parsed(&t).ok())
            .unwrap_or_default();
        SettingsFile {
            file,
            started_with: live.secret_values(),
            live,
            repository,
            started,
            from: None,
            staged: std::sync::Mutex::default(),
        }
    }

    pub fn text(&self) -> GatewayResult<String> {
        std::fs::read_to_string(&self.file)
            .map_err(|e| GatewayError::internal(format!("{} can't be read: {e}", self.file.display())))
    }

    pub(super) fn value(&self) -> GatewayResult<Value> {
        parsed(&self.text()?)
    }

    fn writable(&self) -> bool {
        std::fs::OpenOptions::new().append(true).open(&self.file).is_ok()
    }

    /// The sections that wait for the next start
    pub(super) fn waiting(&self, now: &Value) -> Vec<String> {
        let none = Map::new();
        let (a, b) = (
            self.started.as_object().unwrap_or(&none),
            now.as_object().unwrap_or(&none),
        );
        let mut keys: Vec<String> = a
            .keys()
            .chain(b.keys())
            .filter(|k| !LIVE.contains(&k.as_str()))
            .cloned()
            .collect();
        keys.sort();
        keys.dedup();
        keys.retain(|k| a.get(k) != b.get(k));
        keys
    }

    /// Whether the gateway would start with this configuration: its variables, its sections and its schemas
    pub(super) fn check(&self, text: &str) -> GatewayResult<Value> {
        check_config(text, &self.live, true).map(|(raw, _)| raw)
    }

    pub(super) fn apply(&self, raw: &Value) -> GatewayResult<()> {
        self.live.apply(raw).map_err(|issues| invalid(&issues))
    }

    /// The repository of the configuration with its credential
    pub(super) fn repository_config(&self, given: Option<&Value>) -> GatewayResult<RepositoryConfig> {
        let written = match given {
            Some(given) => given.clone(),
            None => self.repository_written()?.0.ok_or_else(|| {
                GatewayError::conflict(
                    "the gateway has no repository: it is set in the tab Config repository of its settings",
                )
            })?,
        };
        solved_repository(&written, &self.live)
    }

    /// The repository as it is written, and whether the deployment gives it: its environment wins over the file
    fn repository_written(&self) -> GatewayResult<(Option<Value>, bool)> {
        if let Some(given) = repository_of_environment(&self.live) {
            return Ok((Some(given), true));
        }
        Ok((self.value()?.get("repository").cloned().filter(|r| !r.is_null()), false))
    }
}

/// Whether the gateway would start with a configuration: its variables and its sections, and with `schemas` that they
/// are in their place
pub(super) fn check_config(
    text: &str,
    live: &Settings,
    schemas: bool,
) -> GatewayResult<(Value, crate::domain::config::Config)> {
    let raw = parsed(text)?;
    let mut issues = Vec::new();
    let values = live.secret_values();
    let read = read_config(text, &|name| value_of(name, &values)).map_err(|e| invalid(&[e]))?;
    issues.extend(read.issues);
    crate::domain::settings::read_storages(raw.get("storages"), &mut issues);
    if schemas {
        issues.extend(crate::infrastructure::loader::resolve(&read.config).1);
    }
    if issues.is_empty() {
        Ok((raw, read.config))
    } else {
        Err(invalid(&issues))
    }
}

impl AdminService {
    /// Where a repository is, to say it; one that is wrong, as it is written
    fn place_written(&self, settings: &SettingsFile, written: &Value) -> String {
        solved_repository(written, &settings.live).map_or_else(
            |_| {
                ["url", "bucket", "host", "path"]
                    .iter()
                    .find_map(|key| written[key].as_str())
                    .unwrap_or_default()
                    .to_owned()
            },
            |config| config.place(),
        )
    }

    pub fn with_settings(mut self, settings: SettingsFile) -> Self {
        self.settings = Some(settings);
        self
    }

    /// The settings, if who calls has the action `settings` (and those of `more`)
    pub(super) fn settings_for(&self, who: &Principal, more: &[&str]) -> GatewayResult<&SettingsFile> {
        for action in ["settings"].iter().chain(more) {
            if !who.permissions.contains(*action) {
                return Err(GatewayError::lacks(&who.name, action));
            }
        }
        self.settings
            .as_ref()
            .ok_or_else(|| GatewayError::not_implemented("the settings"))
    }

    /// The variables of a schema with their values: only to use them
    pub(super) fn values_of(&self, schema: &crate::application::schemas::ServedSchema) -> BTreeMap<String, String> {
        schema.settings.environment.variables(&schema.workspace)
    }

    /// What the gateway runs with: where its configuration is, its schemas, and what waits for its next start
    pub fn settings_information(&self, who: &Principal) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        let value = settings.value()?;
        let schemas: Vec<Value> = self
            .directory
            .all()
            .iter()
            .map(|s| {
                json!({
                    "path": s.path, "status": s.state().status,
                    "file": s.workspace.join(SCHEMA_FILE).to_string_lossy(),
                })
            })
            .collect();
        let (repository, environment) = settings.repository_written()?;
        let repository = repository.map(|r| {
            let of = super::repository::described(&r);
            json!({
                "type": of["type"], "writable": of["writable"], "place": self.place_written(settings, &r),
                "url": r["url"], "branch": r.get("branch").cloned().unwrap_or_else(|| "main".into()), "folder": r["folder"],
                "loadOnStart": r["loadOnStart"] == true, "environment": environment, "started": settings.from,
            })
        });
        Ok(json!({
            "version": self.directory.version,
            "file": settings.file.to_string_lossy(),
            "writable": settings.writable(),
            "workspacePath": self.workspaces.as_ref().map(|w| w.root.to_string_lossy()),
            "secrets": settings.live.secrets_place(),
            "vault": settings.live.vault().map(|v| v.described()),
            "storages": settings.live.storages().len(),
            "repository": repository,
            "schemas": schemas,
            "restart": settings.waiting(&value),
            // the credentials written in it instead of a variable: where, never their value
            "plainSecrets": plain_secrets(&value),
        }))
    }

    pub fn settings_config(&self, who: &Principal) -> GatewayResult<(String, String)> {
        let text = self.settings_for(who, &["roles"])?.text()?;
        let version = version_of(text.as_bytes());
        Ok((text, version))
    }

    pub async fn write_settings_config(
        &self,
        who: &Principal,
        text: Option<&str>,
        if_match: Option<&str>,
    ) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &["roles"])?;
        let text = text.ok_or_else(|| validation("text is the data-gateway.config.yaml"))?;
        let _guard = self.lock.lock().await;
        if if_match != Some(version_of(settings.text()?.as_bytes()).as_str()) {
            return Err(GatewayError::new(
                412,
                "PreconditionFailedError",
                "the configuration changed since it was read",
            ));
        }
        self.save_config(settings, text).await?;
        tracing_info(&format!("admin: \"{}\" wrote {}", who.name, settings.file.display()));
        Ok(json!({ "version": version_of(text.as_bytes()), "restart": settings.waiting(&settings.value()?) }))
    }

    /// Writes the configuration if the gateway would start with it, uses what is used at once and loads the schemas again
    async fn save_config(&self, settings: &SettingsFile, text: &str) -> GatewayResult<()> {
        let before = settings.value().unwrap_or_default();
        let vault = settings.live.follow_vault_of(&parsed(text)?).await?;
        let written = settings.check(text).and_then(|raw| {
            self.check_nothing_is_lost(settings, text, vault.as_deref())?;
            write_in_place(&settings.file, text.as_bytes())?;
            settings.apply(&raw)?;
            Ok(raw)
        });
        let raw = written.inspect_err(|_| settings.live.use_vault(vault))?;
        if before.get("storages") != raw.get("storages") {
            for schema in self.directory.all() {
                // one that fails keeps the one serving, and says why (pending)
                let _ = schema.load().await;
            }
        }
        Ok(())
    }

    /// Leaving a vault can't leave without a value what had it there: the keys of who enters may be some of them
    fn check_nothing_is_lost(
        &self,
        settings: &SettingsFile,
        text: &str,
        before: Option<&crate::application::vault::OpenVault>,
    ) -> GatewayResult<()> {
        let Some(before) = before else { return Ok(()) };
        let in_vault = before.names();
        let values = settings.live.secret_values();
        let mut lost: BTreeSet<String> = super::variables_of(text)
            .into_iter()
            .filter(|name| value_of(name, &values).is_none())
            .collect();
        for schema in self.directory.all() {
            let values = self.values_of(&schema);
            let written = std::fs::read_to_string(schema.workspace.join(SCHEMA_FILE)).unwrap_or_default();
            let names = super::variables_of(&written).into_iter();
            lost.extend(names.filter(|name| value_of(name, &values).is_none()));
        }
        lost.retain(|name| in_vault.contains(name));
        if lost.is_empty() {
            return Ok(());
        }
        let names: Vec<String> = lost.into_iter().collect();
        Err(GatewayError::conflict(format!(
            "these variables have their value only in the vault there was: {}. Give them in the environment of the gateway, or in the other vault, first",
            names.join(", ")
        )))
    }

    /// A section of the configuration as it is written; `change` gives the new one (null: without it)
    async fn change_section(
        &self,
        settings: &SettingsFile,
        key: &str,
        change: impl FnOnce(Value) -> GatewayResult<Value>,
    ) -> GatewayResult<()> {
        let _guard = self.lock.lock().await;
        let text = settings.text()?;
        let mut value = parsed(&text)?;
        let next = change(value.get(key).cloned().unwrap_or(Value::Null))?;
        let map = value
            .as_object_mut()
            .ok_or_else(|| validation("the configuration is not a map"))?;
        if next.is_null() {
            map.remove(key);
        } else {
            map.insert(key.to_owned(), next);
        }
        self.save_config(settings, &yaml_merge::merge(&text, &value)).await
    }

    // ─── storages ────────────────────────────────────────────────────────────

    /// The sources whose backups go to a storage: `schema/source`, with the path of each one (none: the storage itself)
    fn users_of_storage(&self, storage: &str) -> Vec<(String, Option<String>)> {
        let mut out = Vec::new();
        for schema in self.directory.all() {
            let Ok(value) = Self::read_file(&schema, &schema.path).and_then(|t| Self::parsed(&t)) else {
                continue;
            };
            for source in value
                .pointer("/infrastructure/sources")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                if let Some(to) = source.get("backup").and_then(names_storage)
                    && to.storage == storage
                {
                    let name = source["name"].as_str().unwrap_or_default();
                    out.push((format!("{}/{name}", schema.path), to.path.map(str::to_owned)));
                }
            }
        }
        out
    }

    /// The storages. Who changes the sources of a schema sees their names and their paths, to choose one; their
    /// connection, who has `settings`
    pub fn storages(&self, who: &Principal) -> GatewayResult<Value> {
        let settings = self
            .settings
            .as_ref()
            .ok_or_else(|| GatewayError::not_implemented("the storages"))?;
        let whole = who.permissions.contains("settings");
        if !whole {
            self.require_any(who, &["infrastructure.read", "backup"], None)?;
        }
        let list: Vec<Value> = settings
            .live
            .storages()
            .into_iter()
            .map(|storage| {
                let name = storage["name"].as_str().unwrap_or_default().to_owned();
                if whole {
                    let used: Vec<Value> = self
                        .users_of_storage(&name)
                        .into_iter()
                        .map(|(source, path)| json!({ "source": source, "path": path }))
                        .collect();
                    json!({ "storage": storage, "usedBy": used, "encryption": storage_encryption(&storage, None), "pathEncryption": paths_encryption(&storage), "compression": storage_compression(&storage, None), "pathCompression": paths_compression(&storage) })
                } else {
                    let paths: Vec<Value> = storage["paths"].as_array().into_iter().flatten().map(|p| json!({ "name": p["name"] })).collect();
                    json!({ "storage": { "name": name, "type": storage["type"], "description": storage["description"], "paths": paths }, "encryption": storage_encryption(&storage, None), "pathEncryption": paths_encryption(&storage), "compression": storage_compression(&storage, None), "pathCompression": paths_compression(&storage) })
                }
            })
            .collect();
        Ok(json!({ "storages": list }))
    }

    /// Creates or changes a storage: with another name, only when no source uses it
    pub async fn put_storage(&self, who: &Principal, name: &str, storage: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        let issues = storage_issues(storage);
        if !issues.is_empty() {
            return Err(invalid(&issues));
        }
        let renamed = storage["name"] != name;
        let paths: Vec<&str> = storage["paths"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["name"].as_str())
            .collect();
        for (source, path) in self.users_of_storage(name) {
            if renamed || path.as_deref().is_some_and(|p| !paths.contains(&p)) {
                let place = path.map(|p| format!("/{p}")).unwrap_or_default();
                return Err(GatewayError::conflict(format!(
                    "the backups of {source} go to {name}{place}: change them first"
                )));
            }
        }
        self.change_section(settings, "storages", |now| {
            let mut list = now.as_array().cloned().unwrap_or_default();
            if renamed && list.iter().any(|s| s["name"] == storage["name"]) {
                return Err(GatewayError::conflict("there is a storage with that name already"));
            }
            match list.iter_mut().find(|s| s["name"] == name) {
                Some(found) => *found = storage.clone(),
                None => list.push(storage.clone()),
            }
            Ok(Value::Array(list))
        })
        .await?;
        tracing_info(&format!("admin: \"{}\" set the storage {}", who.name, storage["name"]));
        self.storages(who)
    }

    /// Takes a storage out of the configuration: what it keeps stays there
    pub async fn remove_storage(&self, who: &Principal, name: &str) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        if let Some((source, _)) = self.users_of_storage(name).first() {
            return Err(GatewayError::conflict(format!(
                "the backups of {source} go to {name}: change them first"
            )));
        }
        self.change_section(settings, "storages", |now| {
            let mut list = now.as_array().cloned().unwrap_or_default();
            let before = list.len();
            list.retain(|s| s["name"] != name);
            if list.len() == before {
                return Err(GatewayError::not_found(format!("the gateway has no storage {name}")));
            }
            Ok(if list.is_empty() {
                Value::Null
            } else {
                Value::Array(list)
            })
        })
        .await?;
        tracing_info(&format!("admin: \"{}\" removed the storage {name}", who.name));
        self.storages(who)
    }

    /// Writes a small file in a storage, reads it and deletes it
    pub async fn test_storage(&self, who: &Principal, storage: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        let issues = storage_issues(storage);
        if !issues.is_empty() {
            return Ok(json!({ "ok": false, "error": issues.join("; ") }));
        }
        let backup = match settings.live.storage_with_values(storage) {
            Ok(backup) => backup,
            Err(error) => return Ok(json!({ "ok": false, "error": error.message })),
        };
        let source = lambdaorm_base::Source {
            name: "storage".into(),
            backup,
            ..Default::default()
        };
        // its keys, and those of each of its paths
        let solved: Value = serde_json::from_str(&source.backup.to_json()).unwrap_or_default();
        let paths = solved["paths"].as_array().into_iter().flatten().map(Some);
        let kept: Vec<lambdaorm_base::Source> = std::iter::once(None)
            .chain(paths)
            .map(|path| {
                let mut of = solved.clone();
                of["encryption"] = encryption_of(&solved, path);
                of["compression"] = compression_of(&solved, path).cloned().unwrap_or(Value::Null);
                lambdaorm_base::Source {
                    name: path.and_then(|p| p["name"].as_str()).unwrap_or("storage").to_owned(),
                    backup: h3lp::Value::from_json(&of.to_string()).unwrap_or_default(),
                    ..Default::default()
                }
            })
            .collect();
        let started = std::time::Instant::now();
        let probe = async {
            for source in &kept {
                DefaultBackupStores.protection(source)?;
                DefaultBackupStores.compression(source)?;
            }
            let store = DefaultBackupStores.store(&source)?;
            let name = format!("data-gateway-test-{}", uuid::Uuid::new_v4().simple());
            store.put(&name, b"test".to_vec()).await?;
            let read = store.get(&name).await;
            store.delete(&name).await?;
            Ok::<_, lambdaorm::Error>(read?.as_deref() == Some(b"test"))
        };
        let result = tokio::time::timeout(std::time::Duration::from_secs(20), probe).await;
        let error = match result {
            Ok(Ok(true)) => None,
            Ok(Ok(false)) => Some("what was written is not what is read".to_owned()),
            Ok(Err(error)) => Some(error.to_string()),
            Err(_) => Some("it doesn't answer in 20 s".to_owned()),
        };
        Ok(json!({ "ok": error.is_none(), "error": error, "ms": started.elapsed().as_millis() as u64 }))
    }

    // ─── the repository ──────────────────────────────────────────────────────

    pub fn settings_repository(&self, who: &Principal) -> GatewayResult<Value> {
        let (repository, environment) = self.settings_for(who, &[])?.repository_written()?;
        Ok(json!({ "repository": repository, "environment": environment }))
    }

    pub async fn put_settings_repository(&self, who: &Principal, next: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        if repository_of_environment(&settings.live).is_some() {
            return Err(GatewayError::conflict(
                "the deployment gives the repository (DATA_GATEWAY_REPOSITORY_*): it is changed there",
            ));
        }
        let issues = if next.is_null() {
            Vec::new()
        } else {
            repository_issues(next)
        };
        if !issues.is_empty() {
            return Err(invalid(&issues));
        }
        self.change_section(settings, "repository", |_| Ok(next.clone()))
            .await?;
        tracing_info(&format!("admin: \"{}\" set the repository of the gateway", who.name));
        self.settings_repository(who)
    }

    /// A new key to encrypt the configuration in its repository: it is only said, the deployment keeps it
    pub fn new_repository_key(&self, who: &Principal) -> GatewayResult<Value> {
        self.settings_for(who, &[])?;
        Ok(json!({ "key": crate::infrastructure::repositories::new_key() }))
    }

    /// Whether the repository answers, as it is given
    pub async fn test_settings_repository(&self, who: &Principal, given: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        let tried = async {
            let config = settings.repository_config(Some(given))?;
            if !settings.repository.check(&config).await? {
                return Ok(json!({ "ok": true, "branch": false }));
            }
            // what there is in its folder: a wrong one answers too
            let files = settings.repository.read(&config).await?;
            Ok(json!({
                "ok": true, "branch": true,
                "config": files.contains_key(super::config_files::CONFIG_FILE), "schemas": super::config_files::routes_of(&files),
            }))
        };
        let tried: GatewayResult<Value> = tried.await;
        Ok(match tried {
            Ok(found) => found,
            Err(error) => json!({ "ok": false, "error": error.message }),
        })
    }

    // ─── the vault ───────────────────────────────────────────────────────────

    /// The vault as it is written, whether the deployment gives it, and how it is
    pub fn settings_vault(&self, who: &Principal) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        let (vault, environment) = settings.live.vault_written(&settings.value()?);
        let state = settings.live.vault().map(|v| v.described());
        Ok(json!({ "vault": vault, "environment": environment, "state": state }))
    }

    /// Sets the vault: it is used at once, so it has to open, and the configuration to have all its variables with it
    pub async fn put_settings_vault(&self, who: &Principal, next: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        if settings.live.vault_written(&Value::Null).1 {
            return Err(GatewayError::conflict(
                "the deployment gives the vault (DATA_GATEWAY_VAULT_*): it is changed there",
            ));
        }
        self.change_section(settings, "vault", |_| Ok(next.clone())).await?;
        tracing_info(&format!("admin: \"{}\" set the vault of the gateway", who.name));
        self.settings_vault(who)
    }

    /// Whether the vault opens, as it is given: the names of its variables, never their values
    pub async fn test_settings_vault(&self, who: &Principal, given: &Value) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        Ok(match settings.live.try_vault(given).await {
            Ok(vault) => json!({ "ok": true, "variables": vault.names() }),
            Err(error) => json!({ "ok": false, "error": error.message }),
        })
    }

    // ─── the variables ───────────────────────────────────────────────────────

    /// The variables of the configuration and of each schema: where each one has its value (`vault`, `file`, `environment`,
    /// `.env`, or none) and when it changed, never the value. Then the secrets of the deployment that nothing uses.
    pub fn settings_variables(&self, who: &Principal) -> GatewayResult<Value> {
        let settings = self.settings_for(who, &[])?;
        let given = settings.live.secrets();
        let vault = settings.live.vault();
        let in_vault: BTreeSet<String> = vault.iter().flat_map(|v| v.names()).collect();
        let mut list: Vec<Value> = Vec::new();
        let mut used: BTreeSet<String> = BTreeSet::new();
        let configuration = settings.value()?;
        // what is read only when the gateway starts goes on with the value it had then
        let mut at_start = configuration.clone();
        if let Some(map) = at_start.as_object_mut() {
            map.retain(|key, _| !LIVE.contains(&key.as_str()));
        }
        let at_start = super::variables_of(&at_start.to_string());
        for name in super::variables_of(&configuration.to_string()) {
            let secret = given.get(&name);
            let from = match secret {
                Some(_) if in_vault.contains(&name) => Some("vault"),
                Some(_) => Some("file"),
                None => std::env::var_os(&name).map(|_| "environment"),
            };
            let restart =
                at_start.contains(&name) && secret.is_some_and(|s| settings.started_with.get(&name) != Some(&s.value));
            list.push(json!({
                "name": name, "schema": null, "from": from, "changed": secret.and_then(|s| s.changed.clone()), "restart": restart
            }));
            used.insert(name);
        }
        for schema in self.directory.all() {
            let read = |file: &str| std::fs::read_to_string(schema.workspace.join(file)).unwrap_or_default();
            let own = super::dot_env_names(&read(".env"));
            for name in super::variables_of(&read(SCHEMA_FILE)) {
                let secret = given.get(&name);
                let from = if in_vault.contains(&name) {
                    Some("vault")
                } else if secret.is_some() {
                    Some("file")
                } else if own.contains(&name) {
                    Some(".env")
                } else {
                    std::env::var_os(&name).map(|_| "environment")
                };
                list.push(json!({
                    "name": name, "schema": schema.path, "from": from, "changed": secret.and_then(|s| s.changed.clone()), "restart": false
                }));
                used.insert(name);
            }
        }
        let unused: Vec<&String> = given.keys().filter(|name| !used.contains(*name)).collect();
        Ok(
            json!({ "variables": list, "unused": unused, "place": settings.live.secrets_place(), "vault": vault.map(|v| v.place().to_owned()) }),
        )
    }
}
