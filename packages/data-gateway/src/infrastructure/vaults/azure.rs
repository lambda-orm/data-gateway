//! Azure Key Vault: a secret with the variables inside, or a secret for each variable (`LAB-GIT-TOKEN` is `LAB_GIT_TOKEN`)

use std::collections::BTreeMap;

use futures::future::BoxFuture;
use futures::{StreamExt, TryStreamExt};
use serde_json::Value;
use tokio::sync::Mutex;

use super::{AT_ONCE, MAX_SECRETS, Variables, failed, found, variable_named, variables_in};
use crate::application::settings::Secret;
use crate::application::vault::{Vault, VaultConfig};
use crate::domain::error::GatewayResult;
use crate::infrastructure::identity::{Token, azure_identity, azure_token};
use crate::infrastructure::outgoing::{client, encoded};

const VERSION: &str = "api-version=7.4";

pub(super) struct Azure {
    config: VaultConfig,
    token: Mutex<Option<Token>>,
    /// the secrets as they were read, by name: one is asked for again when its date changes
    read: Mutex<BTreeMap<String, Secret>>,
}

fn date_of(secret: &Value) -> Option<String> {
    let seconds = secret["attributes"]["updated"].as_i64()?;
    jiff::Timestamp::from_second(seconds).ok().map(|t| t.to_string())
}

impl Azure {
    pub(super) fn new(config: VaultConfig) -> Self {
        Azure {
            config,
            token: Mutex::default(),
            read: Mutex::default(),
        }
    }

    async fn token(&self) -> GatewayResult<String> {
        let mut kept = self.token.lock().await;
        if let Some(token) = kept.as_ref().filter(|t| t.is_good()) {
            return Ok(token.value.clone());
        }
        let get = |key: &str| self.config.get(key);
        let token = if self.config.auth == "identity" {
            azure_identity(get("clientId")).await
        } else {
            azure_token(get("tenantId"), get("clientId"), get("clientSecret")).await
        };
        let token = token.map_err(|e| failed(&self.config, e))?;
        *kept = Some(token.clone());
        Ok(token.value)
    }

    async fn ask(&self, url: &str, token: &str, what: &str) -> GatewayResult<Value> {
        let request = client().map_err(|e| failed(&self.config, e))?.get(url);
        found(&self.config, request.bearer_auth(token), what).await
    }

    async fn secret(&self, name: &str, token: &str) -> GatewayResult<Secret> {
        let url = format!("{}/secrets/{}?{VERSION}", self.config.get("url"), encoded(name));
        let secret = self.ask(&url, token, name).await?;
        Ok(Secret {
            value: secret["value"].as_str().unwrap_or_default().to_owned(),
            changed: date_of(&secret),
        })
    }

    /// The secrets of the gateway there are, with their dates; not the ones that are disabled
    async fn listed(&self, token: &str) -> GatewayResult<BTreeMap<String, Option<String>>> {
        let own = format!("{}/", self.config.get("url"));
        let mut out = BTreeMap::new();
        let mut url = format!("{own}secrets?{VERSION}");
        loop {
            let page = self.ask(&url, token, "its list of secrets").await?;
            for secret in page["value"].as_array().into_iter().flatten() {
                let name = secret["id"]
                    .as_str()
                    .and_then(|id| id.rsplit('/').next())
                    .unwrap_or_default();
                let is_on = secret["attributes"]["enabled"] != false;
                if is_on && variable_named(name, self.config.get("prefix")).is_some() {
                    out.insert(name.to_owned(), date_of(secret));
                }
            }
            if out.len() > MAX_SECRETS {
                return Err(failed(&self.config, "it has too many secrets: give a prefix"));
            }
            match page["nextLink"].as_str() {
                // the token goes only to the vault
                Some(next) if next.starts_with(&own) => next.clone_into(&mut url),
                Some(next) if !next.is_empty() => return Err(failed(&self.config, "its list goes on elsewhere")),
                _ => return Ok(out),
            }
        }
    }

    async fn variables(&self) -> GatewayResult<Variables> {
        let token = self.token().await?;
        let path = self.config.get("path");
        if !path.is_empty() {
            let secret = self.secret(path, &token).await?;
            return variables_in(&self.config, &secret.value, secret.changed.as_deref());
        }
        let listed = self.listed(&token).await?;
        let mut read = self.read.lock().await;
        read.retain(|name, secret| secret.changed.is_some() && listed.get(name) == Some(&secret.changed));
        let missing: Vec<String> = listed.into_keys().filter(|name| !read.contains_key(name)).collect();
        let token = token.as_str();
        let new: Vec<(String, Secret)> = futures::stream::iter(missing)
            .map(|name| async move {
                let secret = self.secret(&name, token).await?;
                GatewayResult::Ok((name, secret))
            })
            .buffer_unordered(AT_ONCE)
            .try_collect()
            .await?;
        read.extend(new);
        let prefix = self.config.get("prefix");
        Ok(read
            .iter()
            .filter(|(_, secret)| !secret.value.is_empty())
            .filter_map(|(name, secret)| Some((variable_named(name, prefix)?, secret.clone())))
            .collect())
    }
}

impl Vault for Azure {
    fn read(&self) -> BoxFuture<'_, GatewayResult<Variables>> {
        Box::pin(self.variables())
    }
}
