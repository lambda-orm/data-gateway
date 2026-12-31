//! The places where the configuration is kept (docs/SETTINGS.md), an adapter for each type. The ones that can't be walked
//! have an index of their files, `data-gateway.files.json`, that `push` writes.

mod azure;
mod directory;
mod git;
mod google;
mod listed;
mod seal;
mod sftp;
mod spring;
mod store;
mod web;

use std::collections::BTreeSet;

use futures::future::BoxFuture;
use serde_json::{Value, json};

use crate::application::admin::settings::{Repository, RepositoryConfig, RepositoryKind};
use crate::application::admin::{CONFIG_FILE, ConfigFiles as Files, is_configuration_path};
use crate::application::schemas::SCHEMA_FILE;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::settings::relative_path;

use crate::application::admin::INDEX_FILE;
pub use seal::new_key;

const MAX_BYTES: usize = 64 * 1024 * 1024;
/// How many files are asked for at once
const AT_ONCE: usize = 6;

/// Each type with its adapter
pub struct Repositories;

fn of(kind: RepositoryKind) -> &'static dyn Repository {
    match kind {
        RepositoryKind::Git => &git::Git,
        RepositoryKind::SpringCloudConfig => &spring::SpringCloudConfig,
        RepositoryKind::S3 | RepositoryKind::Ftp => &store::Store,
        RepositoryKind::AzureBlob | RepositoryKind::GoogleCloudStorage | RepositoryKind::Sftp => &listed::Listed,
        RepositoryKind::Directory => &directory::Directory,
    }
}

impl Repository for Repositories {
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        of(config.kind).check(config)
    }

    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>> {
        Box::pin(async move { seal::opened(&of(config.kind).read(config).await?, config) })
    }

    fn is_as_said<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move {
            let there = of(config.kind).read(config).await?;
            let said = |name: &String| seal::variants(seal::logical(name).0, config).first() == Some(name);
            Ok(there.keys().all(said))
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
            let adapter = of(config.kind);
            let mut there = adapter.read(config).await?;
            if seal::opened(&there, config)? != *expected {
                return Err(changed());
            }
            // what isn't of a schema (a note next to them) is not touched
            there.retain(|name, _| expected.contains_key(seal::logical(name).0));
            let kept = seal::sealed(files, &there, config)?;
            if kept == there {
                return Ok(String::new());
            }
            adapter.write(config, &there, &kept, message, author).await
        })
    }
}

fn changed() -> GatewayError {
    GatewayError::conflict("the repository changed meanwhile: pull first")
}

/// Whether the files that were seen are still the same
fn is_still(there: &Files, seen: &Files) -> bool {
    seen.iter().all(|(path, content)| there.get(path) == Some(content))
}

fn failed(why: impl std::fmt::Display) -> GatewayError {
    GatewayError::conflict(format!("the repository: {why}"))
}

fn too_large() -> GatewayError {
    GatewayError::new(
        413,
        "PayloadTooLargeError",
        "the configuration of the repository is more than 64 MB",
    )
}

/// Whether a path is of the configuration, as it is kept (`lambdaORM.yaml.zst.age`) or a folder on the way to it
fn is_file_of_configuration(path: &str) -> bool {
    is_configuration_path(seal::logical(path).0)
}

/// The files an index says; one that isn't of the configuration is not read
fn indexed(content: &[u8]) -> GatewayResult<BTreeSet<String>> {
    let index: Value = serde_json::from_slice(content).map_err(|e| failed(format!("{INDEX_FILE}: {e}")))?;
    let files = index["files"]
        .as_array()
        .ok_or_else(|| failed(format!("{INDEX_FILE} has no list files")))?;
    Ok(files
        .iter()
        .filter_map(Value::as_str)
        .filter(|path| relative_path(path).as_deref() == Some(*path) && is_file_of_configuration(path))
        .map(str::to_owned)
        .collect())
}

/// The lambdaORM.yaml of the schemas a configuration names
fn named(config: &[u8]) -> BTreeSet<String> {
    let value: Value = serde_yaml_ng::from_slice(config).unwrap_or_default();
    value
        .pointer("/orm/schemas")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|schema| relative_path(schema["path"].as_str()?.trim_matches('/')))
        .map(|route| format!("schemas/{route}/{SCHEMA_FILE}"))
        .collect()
}

/// What can be asked file by file
trait ByFile: Sync {
    /// none: it isn't there
    fn get<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<Option<Vec<u8>>>>;
}

/// The first there is of the ways a file may be kept: its name there, and its content
async fn first_of(
    from: &dyn ByFile,
    config: &RepositoryConfig,
    name: &str,
) -> GatewayResult<Option<(String, Vec<u8>)>> {
    for kept in seal::variants(name, config) {
        if let Some(content) = from.get(&kept).await? {
            return Ok(Some((kept, content)));
        }
    }
    Ok(None)
}

/// The files of the index, with those of the schemas the configuration names and the ones found (`more`)
async fn read_by_file(from: &dyn ByFile, config: &RepositoryConfig, more: BTreeSet<String>) -> GatewayResult<Files> {
    use futures::StreamExt;
    let Some((kept, content)) = first_of(from, config, CONFIG_FILE).await? else {
        return Ok(Files::new());
    };
    let mut names = more;
    if let Some(index) = from.get(INDEX_FILE).await? {
        names.extend(indexed(&index)?);
    } else {
        super::log::warn(&format!(
            "the repository has no {INDEX_FILE}: only the configuration and the {SCHEMA_FILE} of each schema are read"
        ));
    }
    names.retain(|name| seal::logical(name).0 != CONFIG_FILE);
    let mut size = content.len();
    let schemas = named(&seal::open(&kept, &content, config)?);
    let mut files = Files::from([(kept, content)]);
    for name in schemas {
        // the index already says how it is kept
        if names.iter().any(|n| seal::logical(n).0 == name) {
            continue;
        }
        if let Some((kept, content)) = first_of(from, config, &name).await? {
            size += content.len();
            files.insert(kept, content);
        }
    }
    let mut reads = futures::stream::iter(names)
        .map(|name| async move {
            let content = from.get(&name).await;
            (name, content)
        })
        .buffer_unordered(AT_ONCE);
    while let Some((name, content)) = reads.next().await {
        // one of the index that somebody deleted
        let Some(content) = content? else { continue };
        size += content.len();
        if size > MAX_BYTES {
            return Err(too_large());
        }
        files.insert(name, content);
    }
    Ok(files)
}

/// The id of what is written where there are no commits
fn id_of(files: &Files) -> String {
    let index = crate::application::admin::index_of(files);
    let all: Vec<Value> = files
        .iter()
        .map(|(path, content)| json!([path, crate::application::admin::version_of(content)]))
        .collect();
    crate::application::admin::version_of(format!("{}{}", Value::Array(all), index.len()).as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_index_names_only_files_of_the_configuration() {
        let index = br#"{ "files": [ "data-gateway.config.yaml", "schemas/a/lambdaORM.yaml", "../x", "/etc/passwd", "README.md", "schemas/a/.env" ] }"#;
        let names: Vec<String> = indexed(index).unwrap().into_iter().collect();
        assert_eq!(names, ["data-gateway.config.yaml", "schemas/a/lambdaORM.yaml"]);
        assert!(indexed(b"[]").is_err());
        let names: Vec<String> = named(b"orm: { schemas: [ { path: /a/b }, { path: ../c } ] }")
            .into_iter()
            .collect();
        assert_eq!(names, ["schemas/a/b/lambdaORM.yaml"]);
    }
}
