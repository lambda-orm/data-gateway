//! Where the configuration is kept (docs/SETTINGS.md): `repository` of the configuration, or what the deployment gives in
//! `DATA_GATEWAY_REPOSITORY_*`. Each type has its fields here and its adapter in `infrastructure::repositories`.

use futures::future::BoxFuture;
use serde_json::{Map, Value, json};

use super::config_files::Files;
use super::settings::{invalid, parsed, validation};
use crate::application::settings::{Settings, value_of};
use crate::domain::error::GatewayResult;
use crate::domain::settings::{plain_secrets, relative_path};

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub enum RepositoryKind {
    #[default]
    Git,
    SpringCloudConfig,
    S3,
    AzureBlob,
    GoogleCloudStorage,
    Ftp,
    Sftp,
    Directory,
}

/// A type: its name, what it needs and what else it has
struct Fields {
    kind: RepositoryKind,
    name: &'static str,
    needed: &'static [&'static str],
    more: &'static [&'static str],
}

const TYPES: &[Fields] = &[
    Fields {
        kind: RepositoryKind::Git,
        name: "git",
        needed: &["url"],
        more: &["branch", "username", "password"],
    },
    Fields {
        kind: RepositoryKind::SpringCloudConfig,
        name: "spring-cloud-config",
        needed: &["url", "application"],
        more: &["profile", "label", "username", "password"],
    },
    Fields {
        kind: RepositoryKind::S3,
        name: "s3",
        needed: &["bucket"],
        more: &[
            "region",
            "endpoint",
            "accessKeyId",
            "secretAccessKey",
            "sessionToken",
            "pathStyle",
        ],
    },
    Fields {
        kind: RepositoryKind::AzureBlob,
        name: "azure-blob",
        needed: &["account", "container"],
        more: &["accountKey", "sasToken", "endpoint"],
    },
    Fields {
        kind: RepositoryKind::GoogleCloudStorage,
        name: "google-cloud-storage",
        needed: &["bucket"],
        more: &["serviceAccountKey", "endpoint"],
    },
    Fields {
        kind: RepositoryKind::Ftp,
        name: "ftp",
        needed: &["host"],
        more: &["port", "user", "password", "tls"],
    },
    Fields {
        kind: RepositoryKind::Sftp,
        name: "sftp",
        needed: &["host", "user"],
        more: &["port", "password", "privateKey", "passphrase", "hostKey"],
    },
    Fields {
        kind: RepositoryKind::Directory,
        name: "directory",
        needed: &["path"],
        more: &[],
    },
];

/// Their values are credentials: always a variable
const SECRETS: &[&str] = &[
    "password",
    "secretAccessKey",
    "sessionToken",
    "encryptionKey",
    "accountKey",
    "sasToken",
    "serviceAccountKey",
    "privateKey",
    "passphrase",
];
/// What every type has: the folder of the configuration, and how its files are kept in it
const COMMON: &[&str] = &["folder", "compress", "encrypt", "encryptionKey"];
const ENVIRONMENT: &str = "DATA_GATEWAY_REPOSITORY_";

impl RepositoryKind {
    fn fields(self) -> &'static Fields {
        TYPES.iter().find(|t| t.kind == self).unwrap_or(&TYPES[0])
    }

    pub fn name(self) -> &'static str {
        self.fields().name
    }

    /// Whether the gateway can push to it
    pub fn writable(self) -> bool {
        self != RepositoryKind::SpringCloudConfig
    }
}

/// A repository with its credential, to work on it
#[derive(Clone, Default)]
pub struct RepositoryConfig {
    pub kind: RepositoryKind,
    /// the folder of this gateway in it; empty: its root
    pub folder: String,
    /// its files are kept compressed, and encrypted
    pub compress: bool,
    pub encrypt: bool,
    /// the one they are encrypted and opened with
    pub encryption_key: Option<String>,
    /// the fields of its type, with their values
    pub fields: Map<String, Value>,
}

impl RepositoryConfig {
    /// A field; empty: it isn't said
    pub fn get(&self, key: &str) -> String {
        match self.fields.get(key) {
            Some(Value::String(text)) => text.trim().to_owned(),
            None | Some(Value::Null) => String::new(),
            Some(other) => other.to_string(),
        }
    }

    pub fn or(&self, key: &str, default: &str) -> String {
        Some(self.get(key))
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| default.to_owned())
    }

    pub fn branch(&self) -> String {
        self.or("branch", "main")
    }

    /// Its fields as λORM takes the destination of a backup
    pub fn destination(&self) -> Value {
        let mut out: Map<String, Value> = self.fields.clone();
        out.insert("type".into(), self.kind.name().into());
        Value::Object(out)
    }

    /// Where a file of the configuration is in it
    pub fn path(&self, name: &str) -> String {
        if self.folder.is_empty() {
            name.to_owned()
        } else {
            format!("{}/{name}", self.folder)
        }
    }

    /// To know it again and to say it; without its credential
    pub fn place(&self) -> String {
        match self.kind {
            RepositoryKind::Git => format!("{} {} {}", self.get("url"), self.branch(), self.folder),
            RepositoryKind::SpringCloudConfig => format!(
                "{} {}/{}/{} {}",
                self.get("url"),
                self.get("application"),
                self.or("profile", "default"),
                self.or("label", "main"),
                self.folder
            ),
            RepositoryKind::S3 => format!(
                "s3://{} {}",
                self.path_in(&self.get("bucket")),
                self.or("endpoint", &self.get("region"))
            ),
            RepositoryKind::AzureBlob => format!(
                "azure://{} {}",
                self.path_in(&format!("{}/{}", self.get("account"), self.get("container"))),
                self.get("endpoint")
            ),
            RepositoryKind::GoogleCloudStorage => {
                format!("gs://{} {}", self.path_in(&self.get("bucket")), self.get("endpoint"))
            }
            RepositoryKind::Sftp => format!(
                "sftp://{}",
                self.path_in(&format!("{}:{}", self.get("host"), self.or("port", "22")))
            ),
            RepositoryKind::Ftp => format!(
                "ftp://{}",
                self.path_in(&format!("{}:{}", self.get("host"), self.or("port", "21")))
            ),
            RepositoryKind::Directory => self.path_in(self.get("path").trim_end_matches('/')),
        }
        .trim_end()
        .to_owned()
    }

    fn path_in(&self, root: &str) -> String {
        if self.folder.is_empty() {
            root.to_owned()
        } else {
            format!("{root}/{}", self.folder)
        }
    }
}

/// A place with the configuration: an adapter for each type
pub trait Repository: Send + Sync {
    /// that it can be reached with its credential: false when it is of git and its branch doesn't exist
    fn check<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>>;
    /// the files of its folder; none when there is nothing
    fn read<'a>(&'a self, config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<Files>>;
    /// whether its files are kept compressed and encrypted as it says now
    fn is_as_said<'a>(&'a self, _config: &'a RepositoryConfig) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async { Ok(true) })
    }
    /// its folder has these files, if it still has the ones of `expected`; the id of the change (of git, its commit), empty
    /// when there was nothing to change
    fn write<'a>(
        &'a self,
        config: &'a RepositoryConfig,
        expected: &'a Files,
        files: &'a Files,
        message: &'a str,
        author: &'a str,
    ) -> BoxFuture<'a, GatewayResult<String>>;
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default().trim()
}

fn is_there(value: &Value, key: &str) -> bool {
    match value.get(key) {
        None | Some(Value::Null) => false,
        Some(Value::String(text)) => !text.trim().is_empty(),
        Some(_) => true,
    }
}

/// A yes or no, also as the text of a variable
fn flag(value: &Value, key: &str) -> Option<bool> {
    match value.get(key)? {
        Value::Bool(b) => Some(*b),
        Value::String(text) => text.trim().parse().ok(),
        _ => None,
    }
}

fn type_of(value: &Value) -> Option<&'static Fields> {
    let name = Some(text(value, "type")).filter(|t| !t.is_empty()).unwrap_or("git");
    TYPES.iter().find(|t| t.name == name)
}

/// What a repository is, to show it: its type, and whether it can be pushed to
pub(super) fn described(value: &Value) -> Value {
    let kind = type_of(value).map(|t| t.kind).unwrap_or_default();
    json!({ "type": kind.name(), "writable": kind.writable() })
}

/// What is wrong with a repository
pub(super) fn repository_issues(value: &Value) -> Vec<String> {
    let Some(fields) = type_of(value) else {
        let names: Vec<&str> = TYPES.iter().map(|t| t.name).collect();
        return vec![format!("repository.type is one of {}", names.join(", "))];
    };
    let mut issues = Vec::new();
    for key in fields.needed {
        if !is_there(value, key) {
            issues.push(format!("repository ({}) needs {key}", fields.name));
        }
    }
    let url_issue = |schemes: &[&str]| {
        let url = text(value, "url");
        !url.is_empty() && (!schemes.iter().any(|s| url.starts_with(s)) || url.contains(char::is_whitespace))
    };
    let one_of = |keys: &[&str], issues: &mut Vec<String>| {
        if !keys.iter().any(|key| is_there(value, key)) {
            issues.push(format!("repository ({}) needs {}", fields.name, keys.join(" or ")));
        }
    };
    match fields.kind {
        RepositoryKind::Git => {
            if url_issue(&["https://", "http://", "file:///"]) {
                issues.push("repository.url is the address of a git repository: https://…".to_owned());
            }
            let branch = text(value, "branch");
            let bad = branch.starts_with(['-', '/', '.'])
                || branch.contains("..")
                || !branch.chars().all(|c| c.is_ascii_alphanumeric() || "._/-".contains(c));
            if bad {
                issues.push("repository.branch is not a name of a branch".into());
            }
        }
        RepositoryKind::SpringCloudConfig => {
            if url_issue(&["https://", "http://"]) {
                issues.push("repository.url is the address of a Spring Cloud Config server: https://…".to_owned());
            }
            for key in ["application", "profile", "label"] {
                let own = text(value, key);
                if own.contains("..") || own.contains(char::is_whitespace) || (key != "label" && own.contains('/')) {
                    issues.push(format!("repository.{key} is not a name"));
                }
            }
        }
        RepositoryKind::Directory => {
            let path = text(value, "path");
            if !path.is_empty() && !path.starts_with(['/', '$']) && !std::path::Path::new(path).is_absolute() {
                issues.push("repository.path is the whole path of a folder where the gateway runs: /…".into());
            }
        }
        RepositoryKind::AzureBlob => one_of(&["accountKey", "sasToken"], &mut issues),
        // an emulator asks for nothing
        RepositoryKind::GoogleCloudStorage if is_there(value, "endpoint") => {}
        RepositoryKind::GoogleCloudStorage => one_of(&["serviceAccountKey"], &mut issues),
        RepositoryKind::Sftp => one_of(&["password", "privateKey"], &mut issues),
        RepositoryKind::S3 | RepositoryKind::Ftp => {}
    }
    let endpoint = text(value, "endpoint");
    if !endpoint.is_empty() && !["https://", "http://", "$"].iter().any(|s| endpoint.starts_with(s)) {
        issues.push("repository.endpoint is an address: https://…".into());
    }
    let folder = text(value, "folder").trim_matches('/');
    if !folder.is_empty() && relative_path(folder).is_none_or(|f| f.split('/').any(|s| s.starts_with('.'))) {
        issues.push("repository.folder is a relative folder of the repository".into());
    }
    for key in ["loadOnStart", "compress", "encrypt"] {
        if is_there(value, key) && flag(value, key).is_none() {
            issues.push(format!("repository.{key} is true or false"));
        }
    }
    if flag(value, "encrypt") == Some(true) && !is_there(value, "encryptionKey") {
        issues.push("repository.encrypt needs encryptionKey, a variable with the key".into());
    }
    let mut written = plain_secrets(value);
    // the address with its credential inside
    if written.is_empty() && text(value, "url").split("://").nth(1).is_some_and(has_password) {
        written.push("url".into());
    }
    if !written.is_empty() {
        issues.push(format!(
            "repository: {} is a credential, it is written as a variable ($NAME)",
            written.join(", ")
        ));
    }
    issues
}

/// Whether an address, without its scheme, has `user:password@`
fn has_password(rest: &str) -> bool {
    let host = rest.split('/').next().unwrap_or_default();
    host.rsplit_once('@').is_some_and(|(user, _)| user.contains(':'))
}

/// Its variable: `secretAccessKey` → `<prefix>SECRET_ACCESS_KEY`
pub(crate) fn variable_of(prefix: &str, key: &str) -> String {
    let mut out = prefix.to_owned();
    for c in key.chars() {
        if c.is_ascii_uppercase() {
            out.push('_');
        }
        out.push(c.to_ascii_uppercase());
    }
    out
}

/// The repository the deployment gives in its environment (or its secrets): a gateway without files starts from it
pub(super) fn repository_of_environment(live: &Settings) -> Option<Value> {
    let values = live.secret_values();
    let of = |key: &str| value_of(&variable_of(ENVIRONMENT, key), &values).filter(|v| !v.trim().is_empty());
    let kind = of("type");
    if kind.is_none() && of("url").is_none() {
        return None;
    }
    let mut out = json!({ "loadOnStart": true });
    if let Some(kind) = &kind {
        out["type"] = kind.trim().into();
    }
    // a type that doesn't exist is said by who checks it
    let fields = type_of(&out).unwrap_or(&TYPES[0]);
    for key in fields.needed.iter().chain(fields.more).chain(COMMON) {
        if let Some(value) = of(key) {
            out[*key] = if SECRETS.contains(key) {
                crate::application::vault::credential_of(&variable_of(ENVIRONMENT, key), &value, &values).into()
            } else {
                value.trim().into()
            };
        }
    }
    Some(out)
}

/// The repository the gateway starts from, and whether the deployment gives it: its environment, else the file there is
/// when it says `repository.loadOnStart`
pub(super) fn repository_at_start(text: Option<&str>, live: &Settings) -> Option<(Value, bool)> {
    if let Some(given) = repository_of_environment(live) {
        return Some((given, true));
    }
    let written = parsed(text?).ok()?.get("repository")?.clone();
    (written["loadOnStart"] == true).then_some((written, false))
}

/// A repository with the values of its variables
pub(super) fn solved_repository(written: &Value, live: &Settings) -> GatewayResult<RepositoryConfig> {
    let issues = repository_issues(written);
    if !issues.is_empty() {
        return Err(invalid(&issues));
    }
    let values = live.secret_values();
    let mut value = written.clone();
    crate::domain::config::solve_env(&mut value, &|name| value_of(name, &values));
    let known = type_of(written).unwrap_or(&TYPES[0]);
    let mut fields = Map::new();
    for key in known.needed.iter().chain(known.more).chain(COMMON) {
        if !is_there(written, key) {
            continue;
        }
        if !is_there(&value, key) {
            return Err(validation(format!(
                "the variable {} of the repository is not set: it is given in the environment of the gateway, in the folder of its secrets, or in its vault",
                text(written, key)
            )));
        }
        if !COMMON.contains(key) {
            fields.insert((*key).to_owned(), value[*key].clone());
        }
    }
    Ok(RepositoryConfig {
        kind: known.kind,
        folder: relative_path(text(&value, "folder").trim_matches('/')).unwrap_or_default(),
        compress: flag(&value, "compress").unwrap_or_default(),
        encrypt: flag(&value, "encrypt").unwrap_or_default(),
        encryption_key: Some(text(&value, "encryptionKey").to_owned()).filter(|k| !k.is_empty()),
        fields,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_each_type_needs() {
        for (value, wrong) in [
            (json!({ "url": "https://git.acme.com/a.git" }), ""),
            (json!({ "type": "git" }), "needs url"),
            (json!({ "type": "svn" }), "is one of git"),
            (
                json!({ "type": "git", "url": "https://ana:hunter2@acme.com/a.git" }),
                "credential",
            ),
            (
                json!({ "type": "spring-cloud-config", "url": "https://c", "application": "gw" }),
                "",
            ),
            (
                json!({ "type": "spring-cloud-config", "url": "file:///c", "application": "gw" }),
                "address of a Spring",
            ),
            (json!({ "type": "s3", "bucket": "b", "secretAccessKey": "$S" }), ""),
            (
                json!({ "type": "s3", "bucket": "b", "secretAccessKey": "hunter2" }),
                "credential",
            ),
            (
                json!({ "type": "ftp", "host": "h", "folder": "../x" }),
                "relative folder",
            ),
            (json!({ "type": "directory", "path": "/mnt/config" }), ""),
            (
                json!({ "type": "azure-blob", "account": "a", "container": "c", "sasToken": "$S" }),
                "",
            ),
            (
                json!({ "type": "azure-blob", "account": "a", "container": "c" }),
                "needs accountKey or sasToken",
            ),
            (
                json!({ "type": "azure-blob", "account": "a", "container": "c", "accountKey": "hunter2" }),
                "credential",
            ),
            (
                json!({ "type": "google-cloud-storage", "bucket": "b" }),
                "needs serviceAccountKey",
            ),
            (
                json!({ "type": "google-cloud-storage", "bucket": "b", "endpoint": "http://gcs:4443" }),
                "",
            ),
            (
                json!({ "type": "sftp", "host": "h", "user": "u", "privateKey": "$K" }),
                "",
            ),
            (json!({ "type": "sftp", "host": "h", "password": "$P" }), "needs user"),
            (json!({ "type": "directory", "path": "config" }), "whole path"),
            (
                json!({ "type": "directory", "path": "/c", "compress": "yes" }),
                "compress is true",
            ),
            (
                json!({ "type": "directory", "path": "/c", "encrypt": true }),
                "needs encryptionKey",
            ),
            (
                json!({ "type": "directory", "path": "/c", "encrypt": true, "encryptionKey": "hunter2" }),
                "credential",
            ),
        ] {
            let issues = repository_issues(&value).join("; ");
            assert!(
                if wrong.is_empty() {
                    issues.is_empty()
                } else {
                    issues.contains(wrong)
                },
                "{value}: {issues}"
            );
            assert!(!issues.contains("hunter2"), "{issues}");
        }
    }

    #[test]
    fn a_place_says_no_credential() {
        let written =
            json!({ "type": "s3", "bucket": "acme", "folder": "/gw/", "region": "eu-west-1", "accessKeyId": "AK" });
        let config = solved_repository(&written, &Settings::default()).unwrap();
        assert_eq!(config.place(), "s3://acme/gw eu-west-1");
        assert_eq!(config.path("a.yaml"), "gw/a.yaml");
        assert_eq!(
            variable_of(ENVIRONMENT, "secretAccessKey"),
            "DATA_GATEWAY_REPOSITORY_SECRET_ACCESS_KEY"
        );
    }
}
