//! The vaults the gateway takes the values of its variables from (docs/SETTINGS.md), an adapter for each type

mod aws;
mod azure;
mod google;
mod hashicorp;

use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::Value;

use super::outgoing::{Answer, sent};
use crate::application::settings::Secret;
use crate::application::vault::{Vault, VaultConfig, VaultKind, Vaults};
use crate::domain::error::{GatewayError, GatewayResult};

/// the variables of a gateway are never this large
const MAX_BYTES: usize = 4 * 1024 * 1024;
/// How many secrets are asked for at once
const AT_ONCE: usize = 6;
/// More secrets than these are not the variables of a gateway
const MAX_SECRETS: usize = 500;

type Variables = BTreeMap<String, Secret>;

pub struct KnownVaults;

impl Vaults for KnownVaults {
    fn of(&self, config: VaultConfig) -> Arc<dyn Vault> {
        match config.kind {
            VaultKind::HashiCorp => Arc::new(hashicorp::HashiCorp::new(config)),
            VaultKind::AwsSecretsManager => Arc::new(aws::Aws::new(config)),
            VaultKind::AzureKeyVault => Arc::new(azure::Azure::new(config)),
            VaultKind::GoogleSecretManager => Arc::new(google::Google::new(config)),
        }
    }
}

fn failed(config: &VaultConfig, why: impl std::fmt::Display) -> GatewayError {
    GatewayError::conflict(format!("the vault {}: {why}", config.place()))
}

/// It doesn't answer: it is asked again
fn not_there(config: &VaultConfig, why: impl std::fmt::Display) -> GatewayError {
    GatewayError::unavailable(failed(config, why).message)
}

/// What a vault answers; one that can't now is a 503
async fn asked(config: &VaultConfig, request: reqwest::RequestBuilder) -> GatewayResult<(u16, Value)> {
    let Answer { status, body, .. } = sent(request, MAX_BYTES).await.map_err(|e| not_there(config, e))?;
    let body = body.ok_or_else(|| failed(config, "its answer is too large"))?;
    match status {
        429 | 473 | 500..=599 => Err(not_there(config, format!("it answers {status}"))),
        status => Ok((status, serde_json::from_slice(&body).unwrap_or_default())),
    }
}

/// The JSON of a cloud that answers well; `what` was asked for
async fn found(config: &VaultConfig, request: reqwest::RequestBuilder, what: &str) -> GatewayResult<Value> {
    match asked(config, request).await? {
        (200, body) => Ok(body),
        (401 | 403, _) => Err(failed(
            config,
            format!("it refuses the gateway, or doesn't let it read {what}"),
        )),
        (404, _) => Err(failed(config, format!("there is no {what}"))),
        (status, _) => Err(failed(config, format!("it answers {status} to {what}"))),
    }
}

fn is_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with(|c: char| c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The variables of a map; what isn't a name of a variable is left out
fn variables(data: &Value, changed: Option<&str>) -> Variables {
    let of = |value: &Value| match value {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    };
    data.as_object()
        .into_iter()
        .flatten()
        .map(|(name, value)| (name.clone(), of(value)))
        .filter(|(name, value)| is_name(name) && !value.is_empty())
        .map(|(name, value)| {
            let changed = changed.map(str::to_owned);
            (name, Secret { value, changed })
        })
        .collect()
}

/// The variables that a secret has inside: a map in JSON, or lines `NAME=value`
fn variables_in(config: &VaultConfig, text: &str, changed: Option<&str>) -> GatewayResult<Variables> {
    let data = match serde_json::from_str::<Value>(text) {
        Ok(data) if data.is_object() => data,
        _ => Value::Object(
            super::loader::read_dot_env(text)
                .into_iter()
                .map(|(name, value)| (name, value.into()))
                .collect(),
        ),
    };
    let out = variables(&data, changed);
    if out.is_empty() {
        return Err(failed(
            config,
            "that secret has no variables: it is a map in JSON, or lines NAME=value",
        ));
    }
    Ok(out)
}

/// The variable of a secret by itself, without the prefix of the ones of the gateway. `-` is `_`: Azure doesn't have it
fn variable_named(name: &str, prefix: &str) -> Option<String> {
    let own = name.strip_prefix(prefix)?.replace('-', "_");
    is_name(&own).then_some(own)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_variables_of_a_secret() {
        let data = json!({ "KEY": "a", "CNN": { "host": "db" }, "PORT": 5432, "not-a-name": "x", "EMPTY": "" });
        let read = variables(&data, Some("2026-01-01T00:00:00Z"));
        let values: Vec<(&str, &str)> = read.iter().map(|(n, s)| (n.as_str(), s.value.as_str())).collect();
        assert_eq!(values, [("CNN", "{\"host\":\"db\"}"), ("KEY", "a"), ("PORT", "5432")]);
        assert_eq!(read["KEY"].changed.as_deref(), Some("2026-01-01T00:00:00Z"));
        assert_eq!(
            variable_named("gw-LAB-GIT-TOKEN", "gw-").as_deref(),
            Some("LAB_GIT_TOKEN")
        );
        assert_eq!(variable_named("other", "gw-"), None);
    }
}
