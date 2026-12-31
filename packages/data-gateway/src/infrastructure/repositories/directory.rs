//! A folder where the gateway runs: a volume, or a ConfigMap (read only) mounted in it

use std::path::{Path, PathBuf};

use futures::future::BoxFuture;

use super::{failed, id_of};
use crate::application::admin::settings::{Repository, RepositoryConfig};
use crate::application::admin::{ConfigFiles as Files, INDEX_FILE, index_of};
use crate::domain::error::GatewayResult;

pub struct Directory;

/// Its folder; one that isn't there is an error: a volume that wasn't mounted
fn root_of(config: &RepositoryConfig) -> GatewayResult<PathBuf> {
    let root = PathBuf::from(config.get("path"));
    if !root.is_dir() {
        return Err(failed(format!("there is no folder {}", root.display())));
    }
    Ok(root.join(&config.folder))
}

fn put(root: &Path, name: &str, content: &[u8]) -> GatewayResult<()> {
    let target = root.join(name);
    let folder = target.parent().unwrap_or(root);
    // written next to it and renamed: who reads it sees the one before or the new one
    let partial = folder.join(format!(".{}.partial", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(folder)
        .and_then(|()| std::fs::write(&partial, content))
        .and_then(|()| std::fs::rename(&partial, &target))
        .map_err(|e| {
            let _ = std::fs::remove_file(&partial);
            failed(format!("{}: {e}", target.display()))
        })
}

impl Repository for Directory {
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move { root_of(config).map(|_| true) })
    }

    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>> {
        Box::pin(async move { super::git::read(&root_of(config)?) })
    }

    fn write<'a>(
        &'a self,
        config: &'a RepositoryConfig,
        expected: &'a Files,
        files: &'a Files,
        _message: &'a str,
        _author: &'a str,
    ) -> BoxFuture<'a, GatewayResult<String>> {
        Box::pin(async move {
            let root = root_of(config)?;
            if !super::is_still(&super::git::read(&root)?, expected) {
                return Err(super::changed());
            }
            for (path, content) in files.iter().filter(|(path, c)| expected.get(*path) != Some(*c)) {
                put(&root, path, content)?;
            }
            for path in expected.keys().filter(|p| !files.contains_key(*p)) {
                std::fs::remove_file(root.join(path)).map_err(|e| failed(format!("{path}: {e}")))?;
            }
            put(&root, INDEX_FILE, &index_of(files))?;
            Ok(id_of(files))
        })
    }
}
