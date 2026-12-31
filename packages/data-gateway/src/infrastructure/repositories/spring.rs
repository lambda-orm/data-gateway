//! A Spring Cloud Config server, that only gives files: `/{application}/{profile}/{label}/{path}`. They are asked for as
//! binaries: as text, the server puts the values it knows in the `${NAME}` that are of the gateway.

use std::collections::BTreeSet;

use base64::Engine;
use futures::future::BoxFuture;

use super::web::{client, encoded, encoded_path, sent};
use super::{ByFile, read_by_file};
use crate::application::admin::settings::{Repository, RepositoryConfig};
use crate::application::admin::{CONFIG_FILE, ConfigFiles as Files};
use crate::domain::error::{GatewayError, GatewayResult};

pub struct SpringCloudConfig;

struct Server {
    client: reqwest::Client,
    base: String,
    folder: String,
    authorization: Option<String>,
}

fn server(config: &RepositoryConfig) -> GatewayResult<Server> {
    let password = config.get("password");
    let authorization = (!password.is_empty()).then(|| {
        let pair = format!("{}:{password}", config.or("username", "user"));
        format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(pair))
    });
    Ok(Server {
        client: client()?,
        base: format!(
            "{}/{}/{}/{}",
            config.get("url").trim_end_matches('/'),
            encoded(&config.get("application")),
            encoded(&config.or("profile", "default")),
            // as the server takes a branch with /
            encoded(&config.or("label", "main").replace('/', "(_)"))
        ),
        folder: config.folder.clone(),
        authorization,
    })
}

impl ByFile for Server {
    fn get<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<Option<Vec<u8>>>> {
        Box::pin(async move {
            let path = encoded_path(&format!("{}/{name}", self.folder));
            let mut request = self
                .client
                .get(format!("{}/{}", self.base, path))
                .header("Accept", "application/octet-stream");
            if let Some(authorization) = &self.authorization {
                request = request.header("Authorization", authorization);
            }
            sent("Spring Cloud Config", request).await
        })
    }
}

impl Repository for SpringCloudConfig {
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move { server(config)?.get(CONFIG_FILE).await.map(|_| true) })
    }

    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>> {
        Box::pin(async move { read_by_file(&server(config)?, config, BTreeSet::new()).await })
    }

    fn write<'a>(
        &'a self,
        _config: &'a RepositoryConfig,
        _expected: &'a Files,
        _files: &'a Files,
        _message: &'a str,
        _author: &'a str,
    ) -> BoxFuture<'a, GatewayResult<String>> {
        Box::pin(async {
            Err(GatewayError::conflict(
                "Spring Cloud Config is only read: push to the repository it serves",
            ))
        })
    }
}
