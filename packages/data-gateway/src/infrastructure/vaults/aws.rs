//! AWS Secrets Manager: a secret with the variables inside

use futures::future::BoxFuture;
use serde_json::{Value, json};
use tokio::sync::Mutex;

use super::{Variables, asked, failed, variables_in};
use crate::application::vault::{Vault, VaultConfig};
use crate::domain::error::GatewayResult;
use crate::infrastructure::identity::{AwsKeys, aws_address, aws_identity, aws_signature};
use crate::infrastructure::outgoing::client;

const TARGET: &str = "secretsmanager.GetSecretValue";
const CONTENT: &str = "application/x-amz-json-1.1";

pub(super) struct Aws {
    config: VaultConfig,
    keys: Mutex<Option<AwsKeys>>,
}

impl Aws {
    pub(super) fn new(config: VaultConfig) -> Self {
        Aws {
            config,
            keys: Mutex::default(),
        }
    }

    async fn keys(&self) -> GatewayResult<AwsKeys> {
        let mut kept = self.keys.lock().await;
        if let Some(keys) = kept.as_ref().filter(|k| k.is_good()) {
            return Ok(keys.clone());
        }
        let keys = if self.config.auth == "identity" {
            aws_identity(self.config.get("region"))
                .await
                .map_err(|e| failed(&self.config, e))?
        } else {
            AwsKeys {
                id: self.config.get("accessKeyId").to_owned(),
                secret: self.config.get("secretAccessKey").to_owned(),
                session: self.config.get("sessionToken").to_owned(),
                until: None,
            }
        };
        *kept = Some(keys.clone());
        Ok(keys)
    }

    async fn variables(&self) -> GatewayResult<Variables> {
        let config = &self.config;
        let keys = self.keys().await?;
        let region = config.get("region");
        let own = aws_address("secretsmanager", region);
        let endpoint = config.or("endpoint", &own);
        let host = endpoint.split("://").nth(1).unwrap_or_default();
        if host.contains('/') {
            return Err(failed(config, "its endpoint has no path: https://host:port"));
        }
        let date = jiff::Timestamp::now().strftime("%Y%m%dT%H%M%SZ").to_string();
        let body = json!({ "SecretId": config.get("path") }).to_string();
        let mut headers = vec![("content-type", CONTENT), ("host", host), ("x-amz-date", date.as_str())];
        if !keys.session.is_empty() {
            headers.push(("x-amz-security-token", keys.session.as_str()));
        }
        headers.push(("x-amz-target", TARGET));
        let signature = aws_signature(&keys, region, "secretsmanager", "POST", &headers, body.as_bytes());
        let mut request = client().map_err(|e| failed(config, e))?.post(format!("{endpoint}/"));
        for (name, value) in headers.iter().filter(|(name, _)| *name != "host") {
            request = request.header(*name, *value);
        }
        let request = request.header("Authorization", signature).body(body);
        let (status, body) = asked(config, request).await?;
        if status != 200 {
            // its kind (AccessDeniedException), without the rest of what it says
            let kind = body["__type"].as_str().unwrap_or_default();
            let kind = kind.rsplit('#').next().unwrap_or_default();
            return Err(failed(config, format!("it answers {status} {kind}")));
        }
        let Some(text) = body["SecretString"].as_str() else {
            return Err(failed(config, "that secret is binary, not text"));
        };
        let changed = match &body["CreatedDate"] {
            Value::Number(seconds) => seconds.as_f64().map(|s| (s * 1000.0) as i64),
            _ => None,
        };
        let changed = changed.and_then(|ms| jiff::Timestamp::from_millisecond(ms).ok());
        variables_in(config, text, changed.map(|c| c.to_string()).as_deref())
    }
}

impl Vault for Aws {
    fn read(&self) -> BoxFuture<'_, GatewayResult<Variables>> {
        Box::pin(self.variables())
    }
}
