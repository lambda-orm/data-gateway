//! Google Secret Manager: a secret with the variables inside, or a secret for each variable

use base64::Engine;
use futures::future::BoxFuture;
use futures::{StreamExt, TryStreamExt};
use serde_json::Value;
use tokio::sync::Mutex;

use super::{AT_ONCE, MAX_SECRETS, Variables, asked, failed, found, variable_named, variables_in};
use crate::application::settings::Secret;
use crate::application::vault::{Vault, VaultConfig};
use crate::domain::error::GatewayResult;
use crate::infrastructure::identity::{Token, google_identity, google_token};
use crate::infrastructure::outgoing::{client, encoded};

const SCOPE: &str = "https://www.googleapis.com/auth/cloud-platform";

pub(super) struct Google {
    config: VaultConfig,
    token: Mutex<Option<Token>>,
}

impl Google {
    pub(super) fn new(config: VaultConfig) -> Self {
        Google {
            config,
            token: Mutex::default(),
        }
    }

    async fn token(&self) -> GatewayResult<String> {
        let mut kept = self.token.lock().await;
        if let Some(token) = kept.as_ref().filter(|t| t.is_good()) {
            return Ok(token.value.clone());
        }
        let token = if self.config.auth == "identity" {
            google_identity().await
        } else {
            google_token(self.config.get("serviceAccountKey"), SCOPE).await
        };
        let token = token.map_err(|e| failed(&self.config, e))?;
        *kept = Some(token.clone());
        Ok(token.value)
    }

    fn request(&self, path: &str, token: &str) -> GatewayResult<reqwest::RequestBuilder> {
        let endpoint = self.config.or("endpoint", "https://secretmanager.googleapis.com");
        let project = encoded(self.config.get("project"));
        let url = format!("{endpoint}/v1/projects/{project}/secrets{path}");
        let client = client().map_err(|e| failed(&self.config, e))?;
        Ok(client.get(url).bearer_auth(token))
    }

    fn content(&self, answer: &Value) -> GatewayResult<String> {
        let data = answer["payload"]["data"].as_str().unwrap_or_default();
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).ok();
        bytes
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .ok_or_else(|| failed(&self.config, "that secret is binary, not text"))
    }

    fn latest(name: &str) -> String {
        format!("/{}/versions/latest:access", encoded(name))
    }

    async fn listed(&self, token: &str) -> GatewayResult<Vec<String>> {
        let mut out = Vec::new();
        let mut page = String::new();
        loop {
            let path = format!("?pageSize=250&pageToken={}", encoded(&page));
            let answer = found(&self.config, self.request(&path, token)?, "its list of secrets").await?;
            for secret in answer["secrets"].as_array().into_iter().flatten() {
                let name = secret["name"]
                    .as_str()
                    .and_then(|n| n.rsplit('/').next())
                    .unwrap_or_default();
                if variable_named(name, self.config.get("prefix")).is_some() {
                    out.push(name.to_owned());
                }
            }
            if out.len() > MAX_SECRETS {
                return Err(failed(&self.config, "it has too many secrets: give a prefix"));
            }
            match answer["nextPageToken"].as_str() {
                Some(next) if !next.is_empty() => next.clone_into(&mut page),
                _ => return Ok(out),
            }
        }
    }

    /// The variable of a secret; none: it has no version that is enabled
    async fn variable(&self, name: &str, token: &str) -> GatewayResult<Option<(String, Secret)>> {
        let value = match asked(&self.config, self.request(&Self::latest(name), token)?).await? {
            (200, answer) => self.content(&answer)?,
            (400 | 404, _) => return Ok(None),
            (status, _) => return Err(failed(&self.config, format!("it answers {status} to {name}"))),
        };
        let own = variable_named(name, self.config.get("prefix")).filter(|_| !value.is_empty());
        Ok(own.map(|own| (own, Secret { value, changed: None })))
    }

    async fn variables(&self) -> GatewayResult<Variables> {
        let token = self.token().await?;
        let path = self.config.get("path");
        if !path.is_empty() {
            let answer = found(&self.config, self.request(&Self::latest(path), &token)?, path).await?;
            return variables_in(&self.config, &self.content(&answer)?, None);
        }
        let names = self.listed(&token).await?;
        let token = token.as_str();
        let read: Vec<Option<(String, Secret)>> = futures::stream::iter(names)
            .map(|name| async move { self.variable(&name, token).await })
            .buffer_unordered(AT_ONCE)
            .try_collect()
            .await?;
        Ok(read.into_iter().flatten().collect())
    }
}

impl Vault for Google {
    fn read(&self) -> BoxFuture<'_, GatewayResult<Variables>> {
        Box::pin(self.variables())
    }
}
