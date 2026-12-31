//! The configuration of a gateway that starts from a repository (docs/SETTINGS.md): its files are brought to their place
//! before they are read. The ones there are, the last good copy, are used when the repository doesn't answer or has
//! something the gateway wouldn't start with, and when they have changes that weren't pushed.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Value, json};

use super::config_files::{
    CONFIG_FILE, Files, Write, changes, checked, digest, folder_of, keep_in, remember_in, routes_of, seen_in,
    settings_folder_of, workspace_files, write_all,
};
use super::repository::{RepositoryConfig, repository_at_start, solved_repository};
use super::settings::check_config;
use super::{AdminService, SCHEMA_FILE};
use crate::application::settings::Settings;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::infrastructure::log;

/// With a copy to start with, it doesn't wait more for the repository
const WAIT_WITH_COPY: Duration = Duration::from_secs(30);
/// The seconds between the times a vault that doesn't answer is asked at the start
const VAULT_WAITS: &[u64] = &[1, 2, 4, 8];

/// Where the workspace of each schema is, as a configuration says
struct Places {
    root: Option<PathBuf>,
    own: Vec<(String, PathBuf)>,
}

impl Places {
    fn of(config: &crate::domain::config::Config) -> Self {
        let own = config.orm.schemas.iter().filter_map(|s| {
            let mut workspace = PathBuf::from(s.workspace.as_ref()?);
            if workspace.extension().is_some_and(|e| e == "yaml" || e == "yml") {
                workspace.pop();
            }
            Some((s.path.trim_matches('/').to_owned(), workspace))
        });
        Places {
            own: own.collect(),
            root: config.orm.workspace_path.as_ref().map(PathBuf::from),
        }
    }

    fn folder(&self, route: &str) -> GatewayResult<PathBuf> {
        if let Some((_, workspace)) = self.own.iter().find(|(path, _)| path == route) {
            return Ok(workspace.clone());
        }
        self.root
            .as_ref()
            .map(|root| root.join(route))
            .ok_or_else(|| GatewayError::conflict(format!("the schema {route} needs orm.workspacePath")))
    }

    /// The files there are of some schemas
    fn files(&self, routes: &[String]) -> GatewayResult<Files> {
        let mut out = Files::new();
        for route in routes {
            let prefix = folder_of(route);
            let files = workspace_files(&self.folder(route)?)?;
            out.extend(files.into_iter().map(|(path, c)| (format!("{prefix}{path}"), c)));
        }
        Ok(out)
    }

    /// The routes of the schemas there are
    fn routes(&self) -> Vec<String> {
        let mut routes: Vec<String> = self.own.iter().map(|(path, _)| path.clone()).collect();
        if let Some(root) = &self.root {
            let found = crate::infrastructure::loader::discover(root);
            routes.extend(found.into_iter().map(|(path, _)| path));
        }
        routes.sort();
        routes.dedup();
        routes
    }
}

/// Opens the vault, before everything that may need its variables: the one of the environment, or the one of the
/// configuration there is. One that doesn't answer is waited for a little; without it the gateway doesn't start
pub async fn open_vault(file: &Path, live: &Settings) -> GatewayResult<()> {
    let text = std::fs::read_to_string(file).unwrap_or_default();
    let raw: Value = serde_yaml_ng::from_str(&text).unwrap_or_default();
    for wait in VAULT_WAITS {
        match live.follow_vault_of(&raw).await {
            Err(error) if error.status == 503 => {
                log::warn(&format!("{}: asked again in {wait} s", error.message));
                tokio::time::sleep(Duration::from_secs(*wait)).await;
            }
            done => return done.map(|_| ()),
        }
    }
    live.follow_vault_of(&raw).await.map(|_| ())
}

/// Brings the configuration of the repository, if the gateway starts from one. What it did, to say it: `from` is
/// `repository`, or `copy` with its `reason`. It fails only when there is nothing to start with.
pub async fn load_from_repository(
    file: &Path,
    live: &Settings,
    repository: &dyn super::settings::Repository,
) -> GatewayResult<Option<Value>> {
    let text = std::fs::read_to_string(file).ok().filter(|t| !t.trim().is_empty());
    let Some((written, of_environment)) = repository_at_start(text.as_deref(), live) else {
        return Ok(None);
    };
    let brought = async {
        let config = solved_repository(&written, live)?;
        let read = repository.read(&config);
        let files = if text.is_some() {
            tokio::time::timeout(WAIT_WITH_COPY, read)
                .await
                .map_err(|_| GatewayError::unavailable("the repository doesn't answer in time"))??
        } else {
            read.await?
        };
        // the vault it says is opened first: its variables are there
        let raw: Value = files
            .get(CONFIG_FILE)
            .and_then(|next| serde_yaml_ng::from_slice(next).ok())
            .unwrap_or_default();
        let vault = live.follow_vault_of(&raw).await?;
        bring(file, text.as_deref(), live, &config, files, of_environment).inspect_err(|_| live.use_vault(vault))
    };
    match brought.await {
        Ok(()) => Ok(Some(json!({ "from": "repository" }))),
        Err(error) if text.is_some() => {
            log::warn(&format!(
                "the configuration is not the one of the repository, it starts with the copy of {}: {}",
                file.display(),
                error.message
            ));
            Ok(Some(json!({ "from": "copy", "reason": error.message })))
        }
        Err(error) => Err(error),
    }
}

fn bring(
    file: &Path,
    text: Option<&str>,
    live: &Settings,
    config: &RepositoryConfig,
    files: Files,
    of_environment: bool,
) -> GatewayResult<()> {
    let place = config.place();
    let next = files.get(CONFIG_FILE).cloned().ok_or_else(|| {
        GatewayError::conflict(format!(
            "there is no {} in the repository {place}",
            config.path(CONFIG_FILE)
        ))
    })?;
    let next = String::from_utf8(next).map_err(|_| GatewayError::conflict(format!("{CONFIG_FILE} is not text")))?;
    let files = checked(files)?;
    let routes = routes_of(&files);
    for route in &routes {
        let path = format!("{}{SCHEMA_FILE}", folder_of(route));
        let issues = AdminService::issues(&String::from_utf8_lossy(&files[&path]));
        if !issues.is_empty() {
            let message = format!("{path}: {}", AdminService::invalid(&issues).message);
            // with nothing else to start with, that schema is "failed" and the others are served
            if text.is_some() {
                return Err(GatewayError::conflict(message));
            }
            log::warn(&message);
        }
    }
    let places = Places::of(&check_config(&next, live, false)?.1);
    let state = settings_folder_of(places.root.as_deref());

    let mut now = places.files(&routes)?;
    if let Some(text) = text {
        now.insert(CONFIG_FILE.to_owned(), text.as_bytes().to_vec());
    }
    let list = changes(&now, &files);
    if list.is_empty() {
        remember_in(&state, &place, &files);
        log::info(&format!("the configuration is the one of the repository {place}"));
        return Ok(());
    }
    if let Some(text) = text {
        // the state is where the configuration there is says
        let before = check_config(text, live, false).ok().map(|(_, c)| Places::of(&c));
        let seen = before
            .as_ref()
            .and_then(|b| seen_in(&settings_folder_of(b.root.as_deref()), &place));
        let pushed = match &seen {
            Some(seen) => {
                let mut all = before
                    .as_ref()
                    .map_or_else(|| Ok(Files::new()), |b| b.files(&b.routes()))?;
                all.insert(CONFIG_FILE.to_owned(), text.as_bytes().to_vec());
                digest(&all) == *seen || digest(&now) == *seen
            }
            // the first time: who set the environment of the deployment says where the configuration is
            None => of_environment,
        };
        if !pushed {
            return Err(GatewayError::conflict(
                "it has changes that are not in the repository: push them, or pull to leave them",
            ));
        }
        log::info(&format!(
            "what the repository replaces is kept in {}",
            keep_in(&state, &now)?
        ));
    }
    let mut writes: Vec<Write<'_>> = Vec::new();
    for change in &list {
        let path = change["path"].as_str().unwrap_or_default();
        let target = if path == CONFIG_FILE {
            file.to_path_buf()
        } else {
            let route = routes.iter().find(|r| path.starts_with(&folder_of(r)));
            let route = route.map(String::as_str).unwrap_or_default();
            super::config_files::target_in(&places.folder(route)?, &path[folder_of(route).len()..])?
        };
        writes.push((target, now.get(path), files.get(path)));
    }
    write_all(writes, file, || check_config(&next, live, true).map(|_| ()))?;
    remember_in(&state, &place, &files);
    log::info(&format!(
        "the configuration comes from the repository {place}: {} file(s) changed",
        list.len()
    ));
    Ok(())
}
