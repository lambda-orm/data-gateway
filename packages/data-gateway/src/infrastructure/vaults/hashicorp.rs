//! HashiCorp Vault, and OpenBao, that has the same API: the variables are the keys of a secret of its KV engine.

use std::time::{Duration, Instant};

use futures::future::BoxFuture;
use reqwest::Method;
use serde_json::{Value, json};
use tokio::sync::Mutex;

use super::{Variables, asked, failed, variables};
use crate::application::vault::{Vault, VaultConfig};
use crate::domain::error::{GatewayError, GatewayResult};
use crate::infrastructure::outgoing::{client, encoded_path};

/// Where Kubernetes leaves the token of a pod; only the deployment says another place
const POD_TOKEN: &str = "/var/run/secrets/kubernetes.io/serviceaccount/token";

/// The token of a login, and until when it is used
struct Session {
    token: String,
    until: Option<Instant>,
}

pub(super) struct HashiCorp {
    config: VaultConfig,
    session: Mutex<Option<Session>>,
}

/// What it answers: its status, and its JSON
type Answer = (u16, Value);

impl HashiCorp {
    pub(super) fn new(config: VaultConfig) -> Self {
        HashiCorp {
            config,
            session: Mutex::default(),
        }
    }

    fn failed(&self, why: impl std::fmt::Display) -> GatewayError {
        failed(&self.config, why)
    }

    async fn ask(&self, method: Method, path: &str, token: Option<&str>, body: Option<Value>) -> GatewayResult<Answer> {
        // one for each reading: the first is before the runtime of the gateway
        let mut request = client()
            .map_err(|e| self.failed(e))?
            .request(method, format!("{}/v1/{path}", self.config.get("url")))
            .header("X-Vault-Request", "true");
        if !self.config.get("namespace").is_empty() {
            request = request.header("X-Vault-Namespace", self.config.get("namespace"));
        }
        if let Some(token) = token {
            request = request.header("X-Vault-Token", token);
        }
        if let Some(body) = body {
            request = request
                .header("Content-Type", "application/json")
                .body(body.to_string());
        }
        asked(&self.config, request).await
    }

    async fn login(&self, body: Value) -> GatewayResult<Session> {
        let path = format!(
            "auth/{}/login",
            encoded_path(self.config.or("authMount", self.config.auth))
        );
        let (status, answer) = self.ask(Method::POST, &path, None, Some(body)).await?;
        let Some(token) = answer["auth"]["client_token"].as_str() else {
            return Err(self.failed(format!("it refuses the login of the gateway ({status})")));
        };
        // before it ends; 0: it doesn't
        let lease = answer["auth"]["lease_duration"].as_u64().unwrap_or_default();
        Ok(Session {
            token: token.to_owned(),
            until: (lease > 0).then(|| Instant::now() + Duration::from_secs(lease) * 2 / 3),
        })
    }

    async fn enter(&self) -> GatewayResult<Session> {
        match self.config.auth {
            "approle" => {
                let (role_id, secret_id) = (self.config.get("roleId"), self.config.get("secretId"));
                self.login(json!({ "role_id": role_id, "secret_id": secret_id })).await
            }
            "kubernetes" => {
                let file = std::env::var("DATA_GATEWAY_VAULT_POD_TOKEN").unwrap_or_else(|_| POD_TOKEN.to_owned());
                let jwt = std::fs::read_to_string(&file)
                    .map_err(|e| self.failed(format!("the token of the pod, {file}, can't be read: {e}")))?;
                self.login(json!({ "role": self.config.get("role"), "jwt": jwt.trim() }))
                    .await
            }
            _ => {
                let token = self.config.get("token");
                // one that ends goes on while it is used; one that can't be renewed says so, and it doesn't matter
                self.ask(Method::POST, "auth/token/renew-self", Some(token), Some(json!({})))
                    .await?;
                Ok(Session {
                    token: token.to_owned(),
                    until: Some(Instant::now()),
                })
            }
        }
    }

    async fn secret(&self, token: &str) -> GatewayResult<Answer> {
        let (mount, path) = (
            encoded_path(self.config.or("mount", "secret")),
            encoded_path(self.config.get("path")),
        );
        let data = if self.config.kv() == 2 { "/data" } else { "" };
        self.ask(Method::GET, &format!("{mount}{data}/{path}"), Some(token), None)
            .await
    }

    async fn variables(&self) -> GatewayResult<Variables> {
        let mut session = self.session.lock().await;
        let kept = session
            .take()
            .filter(|s| s.until.is_none_or(|until| Instant::now() < until));
        let was_kept = kept.is_some();
        let mut own = match kept {
            Some(own) => own,
            None => self.enter().await?,
        };
        let mut answer = self.secret(&own.token).await?;
        // somebody ended its token before its time
        if answer.0 == 403 && was_kept {
            own = self.enter().await?;
            answer = self.secret(&own.token).await?;
        }
        *session = Some(own);
        match answer {
            (200, body) if self.config.kv() == 2 => Ok(variables(
                &body["data"]["data"],
                body["data"]["metadata"]["created_time"].as_str(),
            )),
            (200, body) => Ok(variables(&body["data"], None)),
            (403, _) => Err(self.failed("it refuses its credential, or its policy doesn't let it read that path")),
            (404, _) => Err(self.failed(format!(
                "there is nothing in that path (with version {} of KV)",
                self.config.kv()
            ))),
            (status, _) => Err(self.failed(format!("it answers {status}"))),
        }
    }
}

impl Vault for HashiCorp {
    fn read(&self) -> BoxFuture<'_, GatewayResult<Variables>> {
        Box::pin(self.variables())
    }
}
