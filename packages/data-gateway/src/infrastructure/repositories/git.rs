//! The repository of the configuration (docs/SETTINGS.md), with the `git` of the system: each operation on a clone of one
//! commit in a temporary folder. Its credential goes in the environment of the process, only to its host, never in the
//! arguments nor in a message; no configuration, hook or helper of the machine is used.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use base64::Engine;
use futures::future::BoxFuture;

use crate::application::admin::settings::{Repository, RepositoryConfig};
use crate::application::admin::{ConfigFiles as Files, INDEX_FILE, index_of};
use crate::domain::error::{GatewayError, GatewayResult};

const TIMEOUT: Duration = Duration::from_secs(90);

pub struct Git;

struct Temporary(PathBuf);

impl Temporary {
    fn new() -> GatewayResult<Self> {
        let path = std::env::temp_dir().join(format!("data-gateway-git-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&path).map_err(|e| GatewayError::internal(format!("a temporary folder: {e}")))?;
        Ok(Temporary(path))
    }
}

impl Drop for Temporary {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

async fn git(config: &RepositoryConfig, dir: &Path, args: &[&str]) -> GatewayResult<String> {
    let mut settings = vec![
        ("core.hooksPath".to_owned(), "/dev/null".to_owned()),
        ("core.symlinks".to_owned(), "false".to_owned()),
        ("core.autocrlf".to_owned(), "false".to_owned()),
        ("credential.helper".to_owned(), String::new()),
        ("commit.gpgSign".to_owned(), "false".to_owned()),
        // its credential isn't sent to where it is redirected
        ("http.followRedirects".to_owned(), "false".to_owned()),
    ];
    let password = config.get("password");
    if !password.is_empty() {
        let basic =
            base64::engine::general_purpose::STANDARD.encode(format!("{}:{password}", config.or("username", "git")));
        settings.push((
            format!("http.{}.extraHeader", config.get("url")),
            format!("Authorization: Basic {basic}"),
        ));
    }
    let mut command = tokio::process::Command::new("git");
    command
        .args(args)
        .current_dir(dir)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .env("HOME", dir)
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_ALLOW_PROTOCOL", "https:http:file")
        .env("GIT_CONFIG_COUNT", settings.len().to_string());
    for (i, (key, value)) in settings.iter().enumerate() {
        command
            .env(format!("GIT_CONFIG_KEY_{i}"), key)
            .env(format!("GIT_CONFIG_VALUE_{i}"), value);
    }
    let output = tokio::time::timeout(TIMEOUT, command.output())
        .await
        .map_err(|_| GatewayError::unavailable("the repository doesn't answer in time"))?
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => GatewayError::not_implemented("the repository (git is not installed)"),
            _ => GatewayError::internal(format!("git: {e}")),
        })?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned());
    }
    let said = String::from_utf8_lossy(&output.stderr);
    let why = said
        .lines()
        .map(str::trim)
        .find_map(|l| {
            l.strip_prefix("fatal: ")
                .or_else(|| l.strip_prefix("error: "))
                .or_else(|| l.strip_prefix("! "))
        })
        .unwrap_or("it failed");
    let hint = if why.contains("could not read Username") || why.contains("Authentication failed") {
        " (its credential is missing or refused)"
    } else {
        ""
    };
    Err(GatewayError::conflict(format!("the repository: {why}{hint}")))
}

/// Whether its branch exists; it fails when the repository can't be read
async fn has_branch(config: &RepositoryConfig, dir: &Path) -> GatewayResult<bool> {
    let name = format!("refs/heads/{}", config.branch());
    Ok(!git(config, dir, &["ls-remote", "--", &config.get("url"), &name])
        .await?
        .is_empty())
}

/// Its last commit in a folder; an empty repository when the branch doesn't exist
async fn clone(config: &RepositoryConfig, dir: &Path) -> GatewayResult<PathBuf> {
    let work = dir.join("work");
    let place = work.to_string_lossy().into_owned();
    if has_branch(config, dir).await? {
        let args = [
            "clone",
            "--quiet",
            "--depth",
            "1",
            "--single-branch",
            "--no-tags",
            "--branch",
            &config.branch(),
            "--",
            &config.get("url"),
            &place,
        ];
        git(config, dir, &args).await?;
    } else {
        git(config, dir, &["init", "--quiet", "--", &place]).await?;
        git(
            config,
            &work,
            &["symbolic-ref", "HEAD", &format!("refs/heads/{}", config.branch())],
        )
        .await?;
        git(config, &work, &["remote", "add", "origin", &config.get("url")]).await?;
    }
    Ok(work)
}

/// The files of the folder of the gateway: its configuration and its schemas, nothing else of the repository
pub(super) fn read(root: &Path) -> GatewayResult<Files> {
    let mut files = Files::new();
    let mut folders = vec![String::new()];
    let mut size = 0;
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
            if !super::is_file_of_configuration(&relative) {
                continue;
            }
            let Ok(meta) = entry.path().symlink_metadata() else {
                continue;
            };
            if meta.is_dir() {
                folders.push(relative);
            } else if meta.is_file() {
                size += meta.len();
                if size > 64 * 1024 * 1024 {
                    return Err(GatewayError::new(
                        413,
                        "PayloadTooLargeError",
                        "the configuration of the repository is more than 64 MB",
                    ));
                }
                let content = std::fs::read(entry.path()).map_err(|e| GatewayError::internal(e.to_string()))?;
                files.insert(relative, content);
            }
        }
    }
    Ok(files)
}

impl Repository for Git {
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move { has_branch(config, &Temporary::new()?.0).await })
    }

    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>> {
        Box::pin(async move {
            let temporary = Temporary::new()?;
            read(&clone(config, &temporary.0).await?.join(&config.folder))
        })
    }

    fn write<'a>(
        &'a self,
        config: &'a RepositoryConfig,
        expected: &'a Files,
        files: &'a Files,
        message: &'a str,
        author: &'a str,
    ) -> BoxFuture<'a, GatewayResult<String>> {
        Box::pin(async move {
            let temporary = Temporary::new()?;
            let work = clone(config, &temporary.0).await?;
            let root = work.join(&config.folder);
            if !super::is_still(&read(&root)?, expected) {
                return Err(super::changed());
            }
            let wrong = |e: std::io::Error| GatewayError::internal(format!("the files of the commit: {e}"));
            for path in expected.keys().filter(|p| !files.contains_key(*p)) {
                std::fs::remove_file(root.join(path)).map_err(wrong)?;
            }
            for (path, content) in files {
                let target = root.join(path);
                std::fs::create_dir_all(target.parent().unwrap_or(&root)).map_err(wrong)?;
                std::fs::write(&target, content).map_err(wrong)?;
            }
            // one that is served by Spring Cloud Config has an index: it goes on being of these files
            if root.join(INDEX_FILE).is_file() {
                std::fs::write(root.join(INDEX_FILE), index_of(files)).map_err(wrong)?;
            }
            // --force: a .gitignore of the repository doesn't leave a file out
            git(config, &work, &["add", "--all", "--force", "--", "."]).await?;
            // the name of who asks; no address: the gateway doesn't know it
            let name: String = author
                .chars()
                .filter(|c| !c.is_control() && !"<>".contains(*c))
                .collect();
            let (user, email) = (format!("user.name={name}"), "user.email=data-gateway@localhost");
            git(
                config,
                &work,
                &["-c", &user, "-c", email, "commit", "--quiet", "--message", message],
            )
            .await?;
            let target = format!("HEAD:refs/heads/{}", config.branch());
            // without force: what somebody pushes meanwhile isn't lost
            git(config, &work, &["push", "--quiet", "origin", &target]).await?;
            git(config, &work, &["rev-parse", "HEAD"]).await
        })
    }
}
