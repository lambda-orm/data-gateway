//! The vault the gateway takes the values of its variables from (docs/SETTINGS.md): what the deployment gives in
//! `DATA_GATEWAY_VAULT_*`, or `vault` of the configuration. Its own credential is never looked for in it: it is in the
//! environment or in the folder of the secrets, that are there before it.

use std::collections::BTreeMap;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use futures::future::BoxFuture;
use serde_json::{Value, json};

use super::settings::{Secret, value_of};
use crate::domain::config::{parse_duration, solve_env};
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::settings::{is_variable, relative_path};

const ENVIRONMENT: &str = "DATA_GATEWAY_VAULT_";
const LEAST_REFRESH_MS: u64 = 5_000;

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub enum VaultKind {
    /// also OpenBao
    #[default]
    HashiCorp,
    AwsSecretsManager,
    AzureKeyVault,
    GoogleSecretManager,
}

/// A way to say who the gateway is: its name, and what it needs and may have
struct Auth {
    name: &'static str,
    needed: &'static [&'static str],
    more: &'static [&'static str],
}

/// A type of vault. Its first way to enter is the one when none is said
struct Kind {
    kind: VaultKind,
    name: &'static str,
    needed: &'static [&'static str],
    more: &'static [&'static str],
    auth: &'static [Auth],
    /// how often it is read when it isn't said: the ones of a cloud are paid by call
    refresh_ms: u64,
}

const KINDS: &[Kind] = &[
    Kind {
        kind: VaultKind::HashiCorp,
        name: "hashicorp",
        needed: &["url", "path"],
        more: &["namespace", "mount", "kvVersion"],
        auth: &[
            Auth {
                name: "token",
                needed: &["token"],
                more: &[],
            },
            Auth {
                name: "approle",
                needed: &["roleId", "secretId"],
                more: &["authMount"],
            },
            // with the token of its pod
            Auth {
                name: "kubernetes",
                needed: &["role"],
                more: &["authMount"],
            },
        ],
        refresh_ms: 30_000,
    },
    Kind {
        kind: VaultKind::AwsSecretsManager,
        name: "aws-secrets-manager",
        needed: &["region", "path"],
        more: &["endpoint"],
        auth: &[
            Auth {
                name: "credential",
                needed: &["accessKeyId", "secretAccessKey"],
                more: &["sessionToken"],
            },
            Auth {
                name: "identity",
                needed: &[],
                more: &[],
            },
        ],
        refresh_ms: 300_000,
    },
    Kind {
        kind: VaultKind::AzureKeyVault,
        name: "azure-key-vault",
        needed: &["url"],
        more: &["path", "prefix"],
        auth: &[
            Auth {
                name: "credential",
                needed: &["tenantId", "clientId", "clientSecret"],
                more: &[],
            },
            Auth {
                name: "identity",
                needed: &[],
                more: &["clientId"],
            },
        ],
        refresh_ms: 300_000,
    },
    Kind {
        kind: VaultKind::GoogleSecretManager,
        name: "google-secret-manager",
        needed: &["project"],
        more: &["path", "prefix", "endpoint"],
        auth: &[
            Auth {
                name: "credential",
                needed: &["serviceAccountKey"],
                more: &[],
            },
            Auth {
                name: "identity",
                needed: &[],
                more: &[],
            },
        ],
        refresh_ms: 300_000,
    },
];

const SECRETS: &[&str] = &[
    "token",
    "secretId",
    "secretAccessKey",
    "sessionToken",
    "clientSecret",
    "serviceAccountKey",
];

/// Where a token of the identity of the machine may be sent, besides the machine itself: only to its cloud
const CLOUDS: &[&str] = &[
    ".vault.azure.net",
    ".vault.azure.cn",
    ".vault.usgovcloudapi.net",
    ".googleapis.com",
];

/// A vault with its credential, to open it
#[derive(Clone)]
pub struct VaultConfig {
    pub kind: VaultKind,
    /// `token`, `approle`, `kubernetes`, `credential`, `identity`
    pub auth: &'static str,
    pub refresh: Duration,
    fields: BTreeMap<&'static str, String>,
}

impl VaultConfig {
    /// A field; empty: it isn't said
    pub fn get(&self, key: &str) -> &str {
        self.fields.get(key).map_or("", String::as_str)
    }

    pub fn or<'a>(&'a self, key: &str, default: &'a str) -> &'a str {
        or(self.get(key), default)
    }

    /// The version of the KV engine of HashiCorp: 1 or 2
    pub fn kv(&self) -> u8 {
        if self.get("kvVersion") == "1" { 1 } else { 2 }
    }

    /// To say it; without its credential
    pub fn place(&self) -> String {
        let own = match (self.get("path"), self.get("prefix")) {
            ("", prefix) => format!("{prefix}*"),
            (path, _) => path.to_owned(),
        };
        match self.kind {
            VaultKind::HashiCorp => format!("{}/{}/{own}", self.get("url"), self.or("mount", "secret")),
            VaultKind::AwsSecretsManager => format!("aws-secrets-manager {}/{own}", self.get("region")),
            VaultKind::AzureKeyVault => format!("{}/secrets/{own}", self.get("url")),
            VaultKind::GoogleSecretManager => format!("google-secret-manager {}/{own}", self.get("project")),
        }
    }
}

/// The variables a vault has, by their name
pub trait Vault: Send + Sync {
    /// as they are now. A 503 when it doesn't answer: it is asked again
    fn read(&self) -> BoxFuture<'_, GatewayResult<BTreeMap<String, Secret>>>;
}

/// The adapter of each type of vault
pub trait Vaults: Send + Sync {
    fn of(&self, config: VaultConfig) -> Arc<dyn Vault>;
}

/// The vault in use, with what it had the last time: only in memory
pub struct OpenVault {
    /// as it is written: its credential, a variable
    written: Value,
    /// the deployment gives it
    of_environment: bool,
    place: String,
    pub(super) refresh: Duration,
    vault: Arc<dyn Vault>,
    values: RwLock<BTreeMap<String, Secret>>,
    /// why it couldn't be read the last time
    error: RwLock<Option<String>>,
}

impl OpenVault {
    pub(super) async fn open(
        written: &Value,
        of_environment: bool,
        given: &BTreeMap<String, String>,
        vaults: &dyn Vaults,
    ) -> GatewayResult<Self> {
        let config = solved_vault(written, given)?;
        let (place, refresh) = (config.place(), config.refresh);
        let vault = vaults.of(config);
        let values = vault.read().await?;
        Ok(OpenVault {
            written: written.clone(),
            of_environment,
            place,
            refresh,
            vault,
            values: RwLock::new(values),
            error: RwLock::default(),
        })
    }

    pub(super) fn is(&self, written: &Value) -> bool {
        self.written == *written
    }

    pub(super) fn values(&self) -> BTreeMap<String, Secret> {
        self.values.read().expect("vault").clone()
    }

    pub fn names(&self) -> Vec<String> {
        self.values.read().expect("vault").keys().cloned().collect()
    }

    /// Reads it again. When it doesn't answer, what it had goes on
    pub(super) async fn read_again(&self) {
        let log = |text: String| crate::infrastructure::log::warn(&text);
        match self.vault.read().await {
            Ok(values) => {
                *self.values.write().expect("vault") = values;
                if self.error.write().expect("vault").take().is_some() {
                    log(format!("the vault {} answers again", self.place));
                }
            }
            Err(error) => {
                let before = self.error.write().expect("vault").replace(error.message.clone());
                if before.as_ref() != Some(&error.message) {
                    log(format!("{}: the values it had go on", error.message));
                }
            }
        }
    }

    pub fn place(&self) -> &str {
        &self.place
    }

    pub(super) fn described(&self) -> Value {
        json!({
            "place": self.place, "environment": self.of_environment, "variables": self.values.read().expect("vault").len(),
            "error": *self.error.read().expect("vault"),
        })
    }
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default().trim()
}

fn or<'a>(text: &'a str, default: &'a str) -> &'a str {
    if text.is_empty() { default } else { text }
}

/// A field as text; a number, as it is written
fn own(value: &Value, key: &str) -> String {
    match value.get(key) {
        Some(Value::Number(n)) => n.to_string(),
        _ => text(value, key).to_owned(),
    }
}

fn kind_of(value: &Value) -> Option<&'static Kind> {
    let name = or(text(value, "type"), "hashicorp");
    KINDS.iter().find(|k| k.name == name)
}

fn auth_of(value: &Value, kind: &'static Kind) -> Option<&'static Auth> {
    let name = or(text(value, "auth"), kind.auth[0].name);
    kind.auth.iter().find(|a| a.name == name)
}

fn is_address(url: &str) -> bool {
    ["https://", "http://", "$"].iter().any(|s| url.starts_with(s))
        && !url.contains(['@', '?', '#'])
        && !url.contains(char::is_whitespace)
}

/// Whether an address is of a cloud, or of this machine (an emulator)
fn is_of_cloud(url: &str) -> bool {
    let host = |rest: &str| rest.split(['/', ':']).next().unwrap_or_default().to_owned();
    if let Some(rest) = url.strip_prefix("http://") {
        return ["127.0.0.1", "localhost"].contains(&host(rest).as_str());
    }
    url.strip_prefix("https://")
        .is_some_and(|rest| CLOUDS.iter().any(|cloud| host(rest).ends_with(cloud)))
}

/// What is wrong with a vault
pub(super) fn vault_issues(value: &Value) -> Vec<String> {
    if !value.is_object() {
        return vec!["vault is a map: { type, url, path, auth… }".into()];
    }
    let Some(kind) = kind_of(value) else {
        let names: Vec<&str> = KINDS.iter().map(|k| k.name).collect();
        return vec![format!("vault.type is one of {}", names.join(", "))];
    };
    let mut issues = Vec::new();
    let auth = auth_of(value, kind);
    if auth.is_none() {
        let names: Vec<&str> = kind.auth.iter().map(|a| a.name).collect();
        issues.push(format!("vault.auth is {}", names.join(" or ")));
    }
    for key in kind.needed.iter().chain(auth.map_or(&[][..], |a| a.needed)) {
        if own(value, key).is_empty() {
            issues.push(format!("vault ({}) needs {key}", kind.name));
        }
    }
    for key in ["url", "endpoint"] {
        let url = text(value, key);
        if url.is_empty() {
            continue;
        }
        if !is_address(url) {
            issues.push(format!("vault.{key} is an address: https://…"));
        } else if auth.is_some_and(|a| a.name == "identity")
            && kind.kind != VaultKind::AwsSecretsManager
            && !is_of_cloud(url)
        {
            issues.push(format!(
                "vault.{key} is not of the cloud: the identity of the machine is not sent there"
            ));
        }
    }
    for key in ["path", "mount", "authMount"] {
        let own = text(value, key).trim_matches('/');
        if !own.is_empty() && !own.starts_with('$') && relative_path(own).is_none() {
            issues.push(format!("vault.{key} is a path of the vault"));
        }
    }
    if !["", "1", "2"].contains(&own(value, "kvVersion").as_str()) {
        issues.push("vault.kvVersion is 1 or 2".into());
    }
    for key in SECRETS {
        let own = text(value, key);
        if !own.is_empty() && !is_variable(own) {
            issues.push(format!(
                "vault.{key} is a credential, it is written as a variable ($NAME)"
            ));
        }
    }
    let refresh = value.get("refresh").filter(|r| !r.is_null() && r.as_str() != Some(""));
    if refresh.is_some_and(|r| parse_duration(r).is_none_or(|ms| ms < LEAST_REFRESH_MS)) {
        issues.push("vault.refresh is a time of 5s or more: 30s, 5m".into());
    }
    issues
}

/// The vault the deployment gives in its environment, or in the folder of its secrets
pub(super) fn vault_of_environment(given: &BTreeMap<String, String>) -> Option<Value> {
    let mut out = json!({});
    let fields = KINDS.iter().flat_map(|kind| {
        let auth = kind.auth.iter().flat_map(|a| a.needed.iter().chain(a.more));
        kind.needed.iter().chain(kind.more).chain(auth)
    });
    for key in ["type", "auth", "refresh"].iter().chain(fields) {
        let name = super::admin::variable_of(ENVIRONMENT, key);
        if let Some(value) = value_of(&name, given).filter(|v| !v.trim().is_empty()) {
            out[*key] = if SECRETS.contains(key) {
                credential_of(&name, &value, given).into()
            } else {
                value.trim().into()
            };
        }
    }
    // a credential alone is not a vault: it may be the one of the vault of the configuration
    (out.get("url").is_some() || out.get("type").is_some()).then_some(out)
}

/// A credential the environment gives in the variable `name`: that variable, or the one it says (`$OTHER`). A name in
/// capitals is always of a variable, so one that has no value is said by its name; a password may start with `$`
pub(crate) fn credential_of(name: &str, value: &str, given: &BTreeMap<String, String>) -> String {
    let value = value.trim();
    let other = value.trim_start_matches('$').trim_matches(['{', '}']);
    let in_capitals = other.starts_with(|c: char| c.is_ascii_uppercase())
        && other
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
    if is_variable(value) && (in_capitals || value_of(other, given).is_some()) {
        value.to_owned()
    } else {
        format!("${name}")
    }
}

/// A vault with the values of its variables, that are the ones `given` and the environment: not its own
fn solved_vault(written: &Value, given: &BTreeMap<String, String>) -> GatewayResult<VaultConfig> {
    let wrong = |issues: Vec<String>| {
        GatewayError::new(422, "ConfigValidationError", issues.join("; ")).with_details(json!({ "issues": issues }))
    };
    let mut value = written.clone();
    let mut issues = vault_issues(written);
    if issues.is_empty() {
        solve_env(&mut value, &|name| value_of(name, given));
        for (key, was) in written.as_object().into_iter().flatten() {
            if was.as_str().is_some_and(|w| !w.trim().is_empty()) && text(&value, key).is_empty() {
                issues.push(format!(
                    "the variable {} of the vault is not set: it is given in the environment of the gateway, or in the folder of its secrets, not in the vault",
                    text(written, key)
                ));
            }
        }
    }
    let (Some(kind), true) = (kind_of(&value), issues.is_empty()) else {
        return Err(wrong(issues));
    };
    let Some(auth) = auth_of(&value, kind) else {
        return Err(wrong(vault_issues(&value)));
    };
    // an address that was a variable is seen now; the credentials are no longer variables
    let mut seen = value.clone();
    if let Some(seen) = seen.as_object_mut() {
        seen.retain(|key, _| !SECRETS.contains(&key.as_str()));
        for key in SECRETS {
            seen.insert((*key).to_owned(), written[*key].clone());
        }
    }
    let issues = vault_issues(&seen);
    if !issues.is_empty() {
        return Err(wrong(issues));
    }
    let fields = kind.needed.iter().chain(kind.more).chain(auth.needed).chain(auth.more);
    Ok(VaultConfig {
        kind: kind.kind,
        auth: auth.name,
        fields: fields
            .map(|key| {
                let own = own(&value, key);
                let is_credential = SECRETS.contains(key);
                (
                    *key,
                    if is_credential {
                        own
                    } else {
                        own.trim_matches('/').to_owned()
                    },
                )
            })
            .collect(),
        refresh: Duration::from_millis(value.get("refresh").and_then(parse_duration).unwrap_or(kind.refresh_ms)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_vault_needs() {
        let base = |more: Value| {
            let mut out = json!({ "url": "https://vault.acme.com:8200", "path": "gw/production" });
            for (key, value) in more.as_object().unwrap() {
                out[key] = value.clone();
            }
            out
        };
        for (value, wrong) in [
            (base(json!({ "token": "$T" })), ""),
            (base(json!({})), "needs token"),
            (base(json!({ "token": "hunter2" })), "is a credential"),
            (
                base(json!({ "auth": "approle", "roleId": "r", "secretId": "$S", "kvVersion": 1 })),
                "",
            ),
            (base(json!({ "auth": "approle", "roleId": "r" })), "needs secretId"),
            (base(json!({ "auth": "kubernetes", "role": "gw", "refresh": "1m" })), ""),
            (base(json!({ "auth": "ldap" })), "vault.auth is"),
            (
                json!({ "type": "aws-secrets-manager", "region": "eu-west-1", "path": "gw", "auth": "identity" }),
                "",
            ),
            (
                json!({ "type": "aws-secrets-manager", "region": "eu-west-1", "path": "gw" }),
                "needs accessKeyId",
            ),
            (
                json!({ "type": "azure-key-vault", "url": "https://acme.vault.azure.net", "auth": "identity" }),
                "",
            ),
            (
                json!({ "type": "azure-key-vault", "url": "https://evil.com/.vault.azure.net", "auth": "identity" }),
                "not of the cloud",
            ),
            (
                json!({ "type": "azure-key-vault", "url": "https://v", "tenantId": "t", "clientId": "c", "clientSecret": "hunter2" }),
                "is a credential",
            ),
            (
                json!({ "type": "google-secret-manager", "auth": "identity" }),
                "needs project",
            ),
            (
                json!({ "type": "google-secret-manager", "project": "p", "auth": "identity", "endpoint": "https://evil.com" }),
                "not of the cloud",
            ),
            (base(json!({ "token": "$T", "refresh": "1s" })), "5s or more"),
            (base(json!({ "token": "$T", "kvVersion": 3 })), "1 or 2"),
            (base(json!({ "token": "$T", "path": "../sys" })), "is a path"),
            (
                base(json!({ "token": "$T", "url": "https://ana:hunter2@v" })),
                "vault.url",
            ),
            (
                base(json!({ "token": "$T", "type": "other" })),
                "vault.type is one of hashicorp, aws",
            ),
        ] {
            let issues = vault_issues(&value).join("; ");
            let expected = if wrong.is_empty() {
                issues.is_empty()
            } else {
                issues.contains(wrong)
            };
            assert!(expected && !issues.contains("hunter2"), "{value}: {issues}");
        }
    }

    #[test]
    fn its_credential_is_not_its_own() {
        let written = json!({ "url": "http://v:8200/", "path": "/gw/", "token": "$NOT_THERE_FOR_SURE" });
        let error = solved_vault(&written, &BTreeMap::new()).err().unwrap();
        assert!(error.message.contains("$NOT_THERE_FOR_SURE") && error.message.contains("not in the vault"));
        let given = BTreeMap::from([("NOT_THERE_FOR_SURE".to_owned(), "t".to_owned())]);
        assert_eq!(
            solved_vault(&written, &given).unwrap().place(),
            "http://v:8200/secret/gw"
        );
    }

    #[test]
    fn a_credential_of_the_environment_or_the_variable_it_says() {
        let given = BTreeMap::from([("lab_token".to_owned(), "x".to_owned())]);
        let of = |value: &str| credential_of("OWN", value, &given);
        assert_eq!(
            [of("$GIT_TOKEN"), of("${GIT_TOKEN}"), of("$lab_token")],
            ["$GIT_TOKEN", "${GIT_TOKEN}", "$lab_token"]
        );
        assert_eq!([of("hunter2"), of("$pa55")], ["$OWN", "$OWN"]);
    }
}
