//! The places whose files can be listed: Azure Blob, Google Cloud Storage and SFTP. They don't need the index.

use futures::StreamExt;
use futures::future::BoxFuture;

use super::{AT_ONCE, ByFile, MAX_BYTES, failed, id_of, is_file_of_configuration, seal, too_large};
use crate::application::admin::settings::{Repository, RepositoryConfig, RepositoryKind};
use crate::application::admin::{CONFIG_FILE, ConfigFiles as Files, INDEX_FILE, index_of};
use crate::domain::error::GatewayResult;

/// A file that is there: its name, from the folder of the configuration, and its size
pub(super) type Entry = (String, u64);

/// One of them, connected. The names are from the folder of the configuration
pub(super) trait Place: ByFile + Send {
    /// every file inside; none when its folder isn't there
    fn list(&self) -> BoxFuture<'_, GatewayResult<Vec<Entry>>>;
    fn put<'a>(&'a self, name: &'a str, content: &'a [u8]) -> BoxFuture<'a, GatewayResult<()>>;
    fn delete<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<()>>;
}

pub struct Listed;

async fn open(config: &RepositoryConfig) -> GatewayResult<Box<dyn Place>> {
    Ok(match config.kind {
        RepositoryKind::AzureBlob => Box::new(super::azure::open(config)?),
        RepositoryKind::GoogleCloudStorage => Box::new(super::google::open(config).await?),
        RepositoryKind::Sftp => Box::new(super::sftp::open(config).await?),
        other => return Err(failed(format!("{} can't be listed", other.name()))),
    })
}

/// Its files, and whether it has an index
async fn read(place: &dyn Place) -> GatewayResult<(Files, bool)> {
    let entries = place.list().await?;
    let has_index = entries.iter().any(|(name, _)| name == INDEX_FILE);
    let own: Vec<Entry> = entries
        .into_iter()
        .filter(|(name, _)| is_file_of_configuration(name))
        .collect();
    if own.iter().map(|(_, size)| *size).sum::<u64>() > MAX_BYTES as u64 {
        return Err(too_large());
    }
    let mut reads = futures::stream::iter(own)
        .map(|(name, _)| async move {
            let content = place.get(&name).await;
            (name, content)
        })
        .buffer_unordered(AT_ONCE);
    let mut files = Files::new();
    while let Some((name, content)) = reads.next().await {
        // one that somebody deleted meanwhile
        if let Some(content) = content? {
            files.insert(name, content);
        }
    }
    Ok((files, has_index))
}

impl Repository for Listed {
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move { open(config).await?.list().await.map(|_| true) })
    }

    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>> {
        Box::pin(async move { Ok(read(open(config).await?.as_ref()).await?.0) })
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
            let place = open(config).await?;
            let (there, has_index) = read(place.as_ref()).await?;
            if !super::is_still(&there, expected) {
                return Err(super::changed());
            }
            // the configuration after its schemas, that it names
            let is_config = |path: &str| seal::logical(path).0 == CONFIG_FILE;
            let (config_files, others): (Vec<_>, Vec<_>) = files
                .iter()
                .filter(|(path, content)| expected.get(*path) != Some(*content))
                .partition(|(path, _)| is_config(path));
            for (path, content) in others.into_iter().chain(config_files) {
                place.put(path, content).await?;
            }
            for path in expected.keys().filter(|p| !files.contains_key(*p)) {
                place.delete(path).await?;
            }
            // one that somebody left there goes on being of these files
            if has_index {
                place.put(INDEX_FILE, &index_of(files)).await?;
            }
            Ok(id_of(files))
        })
    }
}
