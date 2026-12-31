//! The settings the schemas are loaded with (docs/SETTINGS.md): where the values of the variables are (the files of the
//! deployment, the environment, the `.env`) and the storages a source names for its backups. They change without
//! restarting the gateway.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::{Arc, RwLock};

use serde_json::Value;

use super::admin::connections::solved;
use super::admin::variables_of;
use super::vault::{OpenVault, Vaults, vault_of_environment};
use crate::domain::config::solve_env;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::settings::{destination_in, names_storage, read_storages};
use crate::infrastructure::loader::read_dot_env;

/// The value of a variable that the deployment gives, and when it changed
#[derive(Clone, PartialEq)]
pub struct Secret {
    pub value: String,
    pub changed: Option<String>,
}

impl std::fmt::Debug for Secret {
    // never its value
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Secret")
            .field("changed", &self.changed)
            .finish_non_exhaustive()
    }
}

/// What the deployment gives and may change while the gateway runs, by variable
pub trait Secrets: Send + Sync {
    /// as they are now
    fn read(&self) -> BTreeMap<String, Secret>;
    /// where they are, to say it
    fn place(&self) -> String;
}

/// The settings as they are now
#[derive(Default)]
pub struct Settings {
    storages: RwLock<Vec<Value>>,
    secrets: Option<Arc<dyn Secrets>>,
    vaults: Option<Arc<dyn Vaults>>,
    vault: RwLock<Option<Arc<OpenVault>>>,
}

impl std::fmt::Debug for Settings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Settings").finish_non_exhaustive()
    }
}

/// The value of a variable: the one given apart (a file of the deployment), or the one of the environment
pub fn value_of(name: &str, given: &BTreeMap<String, String>) -> Option<String> {
    given.get(name).cloned().or_else(|| std::env::var(name).ok())
}

/// What a schema is loaded with: the values of its variables, and the storages with theirs
#[derive(Default)]
pub struct LoadContext {
    pub variables: BTreeMap<String, String>,
    storages: Vec<Value>,
    gateway: BTreeMap<String, String>,
    schema: String,
}

impl LoadContext {
    /// The destination of a backup with its values: one that says a storage, the connection of the storage
    pub fn destination(&self, backup: &h3lp::Value) -> Result<h3lp::Value, String> {
        let written: Value = serde_json::from_str(&backup.to_json()).unwrap_or_default();
        let Some(to) = names_storage(&written) else {
            return Ok(solved(backup, &self.variables));
        };
        let mut storages = self.storages.clone();
        if let Some(found) = storages.iter_mut().find(|s| s["name"] == to.storage) {
            // what only another path needs doesn't stop this one
            if let Some(paths) = found["paths"].as_array_mut() {
                paths.retain(|p| p["name"].as_str() == to.path);
            }
            // before its folder is added: `$BACKUPS/daily` isn't a variable any more
            *found = with_values(found, &self.gateway)?;
        }
        let whole = destination_in(&storages, to, &self.schema)?;
        h3lp::Value::from_json(&whole.to_string()).map_err(|e| e.to_string())
    }
}

/// A storage with the values of its variables; one that isn't set is said, never used as it is written
fn with_values(storage: &Value, gateway: &BTreeMap<String, String>) -> Result<Value, String> {
    let missing = variables_of(&storage.to_string())
        .into_iter()
        .find(|name| value_of(name, gateway).is_none());
    if let Some(name) = missing {
        return Err(format!("the storage needs the variable {name}, which is not set"));
    }
    let mut out = storage.clone();
    solve_env(&mut out, &|name| value_of(name, gateway));
    Ok(out)
}

/// The storages the sources of a `lambdaORM.yaml` name for their backups
fn storages_named(schema: &str) -> BTreeSet<String> {
    let value: Value = serde_yaml_ng::from_str(schema).unwrap_or_default();
    value
        .pointer("/infrastructure/sources")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|source| Some(names_storage(source.get("backup")?)?.storage.to_owned()))
        .collect()
}

impl Settings {
    pub fn new(secrets: Option<Arc<dyn Secrets>>) -> Self {
        Settings {
            storages: RwLock::default(),
            secrets,
            ..Settings::default()
        }
    }

    /// The vaults it knows how to open
    #[must_use]
    pub fn with_vaults(mut self, vaults: Arc<dyn Vaults>) -> Self {
        self.vaults = Some(vaults);
        self
    }

    // ─── the vault ───────────────────────────────────────────────────────────

    /// The vault that is written, and whether the deployment gives it: its environment wins over the configuration
    pub fn vault_written(&self, configuration: &Value) -> (Option<Value>, bool) {
        match vault_of_environment(&self.given()) {
            Some(given) => (Some(given), true),
            None => (configuration.get("vault").filter(|v| !v.is_null()).cloned(), false),
        }
    }

    /// The variables a vault has, to test it
    pub async fn try_vault(&self, written: &Value) -> GatewayResult<OpenVault> {
        let vaults = self
            .vaults
            .as_ref()
            .ok_or_else(|| GatewayError::not_implemented("the vaults"))?;
        let of_environment = vault_of_environment(&self.given()).is_some();
        OpenVault::open(written, of_environment, &self.given(), vaults.as_ref()).await
    }

    /// Uses the vault of a configuration. The one there was, to go back to it (`use_vault`) if that configuration is not
    /// used in the end
    pub async fn follow_vault_of(&self, configuration: &Value) -> GatewayResult<Option<Arc<OpenVault>>> {
        let now = self.vault();
        let next = match self.vault_written(configuration).0 {
            Some(written) if now.as_ref().is_some_and(|v| v.is(&written)) => return Ok(now),
            Some(written) => Some(Arc::new(self.try_vault(&written).await?)),
            None => None,
        };
        self.use_vault(next);
        Ok(now)
    }

    pub fn use_vault(&self, vault: Option<Arc<OpenVault>>) {
        *self.vault.write().expect("vault") = vault;
    }

    pub fn vault(&self) -> Option<Arc<OpenVault>> {
        self.vault.read().expect("vault").clone()
    }

    /// The vault is read again every so often, as it says
    pub fn spawn_follow_vault(self: &Arc<Self>) {
        let settings = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut last = std::time::Instant::now();
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                let Some(settings) = settings.upgrade() else {
                    return;
                };
                if let Some(vault) = settings.vault()
                    && last.elapsed() >= vault.refresh
                {
                    vault.read_again().await;
                    last = std::time::Instant::now();
                }
            }
        });
    }

    /// The values the deployment leaves in its folder: the vault is opened with them
    fn given(&self) -> BTreeMap<String, String> {
        let read = self.secrets.as_ref().map(|s| s.read()).unwrap_or_default();
        read.into_iter().map(|(name, s)| (name, s.value)).collect()
    }

    /// What the configuration says of them, as written; what is wrong keeps the ones there were
    pub fn apply(&self, raw: &Value) -> Result<(), Vec<String>> {
        let mut issues = Vec::new();
        let storages = read_storages(raw.get("storages"), &mut issues);
        if !issues.is_empty() {
            return Err(issues);
        }
        *self.storages.write().expect("settings") = storages;
        Ok(())
    }

    pub fn storages(&self) -> Vec<Value> {
        self.storages.read().expect("settings").clone()
    }

    /// Where the deployment leaves the secrets, if it does
    pub fn secrets_place(&self) -> Option<String> {
        self.secrets.as_ref().map(|s| s.place())
    }

    /// The secrets as they are now: the ones of the vault, and the ones of the deployment that it doesn't have
    pub fn secrets(&self) -> BTreeMap<String, Secret> {
        let mut out = self.secrets.as_ref().map(|s| s.read()).unwrap_or_default();
        if let Some(vault) = self.vault() {
            out.extend(vault.values());
        }
        out
    }

    /// Their values: only to use them
    pub fn secret_values(&self) -> BTreeMap<String, String> {
        self.secrets().into_iter().map(|(name, s)| (name, s.value)).collect()
    }

    /// The variables a schema depends on: the ones it writes and those of the storages its backups go to
    pub fn names_used(&self, schema: &str) -> BTreeSet<String> {
        let mut names = variables_of(schema);
        let storages = storages_named(schema);
        for storage in self.storages() {
            if storage["name"].as_str().is_some_and(|name| storages.contains(name)) {
                names.extend(variables_of(&storage.to_string()));
            }
        }
        names
    }

    /// The variables of a schema: those of its `.env` that the environment doesn't have, and over them the secrets
    pub fn variables(&self, workspace: &Path) -> BTreeMap<String, String> {
        let mut variables: BTreeMap<String, String> = std::fs::read_to_string(workspace.join(".env"))
            .map(|text| read_dot_env(&text).into_iter().collect())
            .unwrap_or_default();
        variables.retain(|name, _| std::env::var_os(name).is_none());
        variables.extend(self.secret_values());
        variables
    }

    pub fn context(&self, path: &str, workspace: &Path) -> LoadContext {
        LoadContext {
            variables: self.variables(workspace),
            storages: self.storages(),
            gateway: self.secret_values(),
            schema: path.to_owned(),
        }
    }

    /// A storage with its values, to test it
    pub fn storage_with_values(&self, storage: &Value) -> GatewayResult<h3lp::Value> {
        let wrong = crate::domain::error::GatewayError::bad_request;
        let value = with_values(storage, &self.secret_values()).map_err(wrong)?;
        h3lp::Value::from_json(&value.to_string()).map_err(|e| wrong(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_variables_a_schema_depends_on() {
        let settings = Settings::default();
        settings
            .apply(&json!({ "storages": [
                { "name": "disk", "type": "file", "path": "$DISK" }, { "name": "tape", "type": "file", "path": "$TAPE" }
            ] }))
            .unwrap();
        let schema = "infrastructure: { sources: [ { name: a, connection: '${CNX}', backup: { storage: disk } } ] }";
        let names: Vec<String> = settings.names_used(schema).into_iter().collect();
        assert_eq!(names, ["CNX", "DISK"]);
    }
}
