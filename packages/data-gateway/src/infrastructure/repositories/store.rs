//! S3 (or what speaks its API) and FTP, with the clients λORM keeps the backups with

use std::collections::BTreeSet;
use std::sync::Arc;

use futures::future::BoxFuture;
use lambdaorm::backup::infrastructure::DefaultBackupStores;
use lambdaorm::backup::{BackupStore, BackupStores};

use super::seal::variants;
use super::{ByFile, failed, id_of, read_by_file};
use crate::application::admin::settings::{Repository, RepositoryConfig};
use crate::application::admin::{CONFIG_FILE, ConfigFiles as Files, INDEX_FILE, index_of};
use crate::application::schemas::SCHEMA_FILE;
use crate::domain::error::GatewayResult;

pub struct Store;

/// How deep the route of a schema is looked for
const DEPTH: usize = 4;

struct Open<'a> {
    config: &'a RepositoryConfig,
    store: Arc<dyn BackupStore>,
}

fn open(config: &RepositoryConfig) -> GatewayResult<Open<'_>> {
    let source = lambdaorm_base::Source {
        name: "repository".into(),
        backup: h3lp::Value::from_json(&config.destination().to_string()).map_err(failed)?,
        ..Default::default()
    };
    Ok(Open {
        config,
        store: DefaultBackupStores.store(&source).map_err(failed)?,
    })
}

impl ByFile for Open<'_> {
    fn get<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<Option<Vec<u8>>>> {
        Box::pin(async move { self.store.get(&self.config.path(name)).await.map_err(failed) })
    }
}

impl Open<'_> {
    /// The schemas there are, also those the index and the configuration don't name
    async fn schemas(&self) -> GatewayResult<BTreeSet<String>> {
        let mut found = BTreeSet::new();
        let mut folders = vec![("schemas".to_owned(), 0)];
        while let Some((folder, depth)) = folders.pop() {
            if depth > 0 {
                let mut file = None;
                for name in variants(&format!("{folder}/{SCHEMA_FILE}"), self.config) {
                    if self.get(&name).await?.is_some() {
                        file = Some(name);
                        break;
                    }
                }
                if let Some(file) = file {
                    found.insert(file);
                    continue;
                }
            }
            if depth < DEPTH {
                let inside = self.store.folders(&self.config.path(&folder)).await.map_err(failed)?;
                folders.extend(
                    inside
                        .into_iter()
                        .filter(|name| !name.starts_with('.') && !name.contains('/'))
                        .map(|name| (format!("{folder}/{name}"), depth + 1)),
                );
            }
        }
        Ok(found)
    }

    async fn read(&self) -> GatewayResult<Files> {
        read_by_file(self, self.config, self.schemas().await?).await
    }

    async fn put(&self, name: &str, content: &[u8]) -> GatewayResult<()> {
        let path = self.config.path(name);
        self.store.put(&path, content.to_vec()).await.map_err(failed)
    }
}

fn is_config(path: &str) -> bool {
    super::seal::logical(path).0 == CONFIG_FILE
}

impl Repository for Store {
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move { open(config)?.get(INDEX_FILE).await.map(|_| true) })
    }

    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>> {
        Box::pin(async move { open(config)?.read().await })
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
            let open = open(config)?;
            if !super::is_still(&open.read().await?, expected) {
                return Err(super::changed());
            }
            // the configuration after its schemas, and the index that names them at the end
            for (path, content) in files {
                if !is_config(path) && expected.get(path) != Some(content) {
                    open.put(path, content).await?;
                }
            }
            for (path, content) in files.iter().filter(|(path, _)| is_config(path)) {
                open.put(path, content).await?;
            }
            open.put(INDEX_FILE, &index_of(files)).await?;
            for path in expected.keys().filter(|p| !files.contains_key(*p)) {
                open.store.delete(&config.path(path)).await.map_err(failed)?;
            }
            Ok(id_of(files))
        })
    }
}
