//! What the settings of the gateway say (docs/SETTINGS.md), without I/O: the storages and their paths,
//! and which credentials are written in the configuration instead of being a variable.

use serde_json::{Map, Value};

/// The types of a storage, with what each one can't go without
const STORAGE_TYPES: &[(&str, &str)] = &[("file", "path"), ("ftp", "host"), ("s3", "bucket")];

/// The keys whose value is a credential: written in a file, they are a variable
const SECRET_KEYS: &[&str] = &["password", "secretAccessKey", "sessionToken", "token", "secretId"];

/// A whole variable: `$NAME` or `${NAME}`
pub fn is_variable(text: &str) -> bool {
    let text = text.trim();
    let name = text
        .strip_prefix("${")
        .and_then(|t| t.strip_suffix('}'))
        .or_else(|| text.strip_prefix('$'));
    name.is_some_and(|n| {
        n.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
            && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    })
}

/// A name of a storage, or of one of its paths
pub fn is_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
        && !name.starts_with('.')
}

/// A path inside something: relative, with `/`, that never leaves it
pub fn relative_path(path: &str) -> Option<String> {
    if path.starts_with('/') || path.contains(['\\', '\0']) {
        return None;
    }
    let path = path.trim_matches('/');
    let ok = path.split('/').all(|s| !s.is_empty() && s != "." && s != "..");
    ok.then(|| path.to_owned())
}

/// Where a credential is written instead of a variable: the key of each one, never its value. The passwords kept as a
/// hash are not (`scrypt$…`): nobody comes in with them.
pub fn plain_secrets(value: &Value) -> Vec<String> {
    fn walk(value: &Value, at: &str, out: &mut Vec<String>) {
        match value {
            Value::Object(map) => {
                for (key, inner) in map {
                    let here = if at.is_empty() {
                        key.clone()
                    } else {
                        format!("{at}.{key}")
                    };
                    match inner {
                        Value::String(text)
                            if (SECRET_KEYS.contains(&key.as_str()) || (key == "value" && at.contains(".keys[")))
                                && !text.is_empty()
                                && !is_variable(text)
                                && !crate::domain::access::is_password_hash(text) =>
                        {
                            out.push(here);
                        }
                        _ => walk(inner, &here, out),
                    }
                }
            }
            Value::Array(list) => {
                for (i, inner) in list.iter().enumerate() {
                    let name = inner
                        .get("name")
                        .and_then(Value::as_str)
                        .map_or_else(|| i.to_string(), str::to_owned);
                    walk(inner, &format!("{at}[{name}]"), out);
                }
            }
            // a URL with its password: postgres://user:password@host
            Value::String(text) => {
                if let Some((_, rest)) = text.split_once("://")
                    && let Some((user, _)) = rest.split('/').next().unwrap_or_default().rsplit_once('@')
                    && let Some((_, password)) = user.split_once(':')
                    && !password.is_empty()
                    && !password.contains('$')
                {
                    out.push(at.to_owned());
                }
            }
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(value, "", &mut out);
    out
}

fn text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str).filter(|t| !t.trim().is_empty())
}

/// What is wrong with a storage
pub fn storage_issues(storage: &Value) -> Vec<String> {
    let name = text(storage, "name").unwrap_or_default();
    let mut issues = Vec::new();
    if !is_name(name) {
        issues.push("storages: the name of a storage is letters, numbers, _ . or -".to_owned());
    }
    match text(storage, "type").and_then(|t| STORAGE_TYPES.iter().find(|(of, _)| *of == t)) {
        None => issues.push(format!("storages.{name}: its type is file, ftp or s3")),
        Some((_, needed)) if text(storage, needed).is_none() => issues.push(format!("storages.{name} needs {needed}")),
        Some(_) => {}
    }
    for secret in plain_secrets(storage) {
        issues.push(format!(
            "storages.{name}.{secret} is a credential: write a variable ($NAME)"
        ));
    }
    let mut seen: Vec<&str> = Vec::new();
    for path in storage.get("paths").and_then(Value::as_array).into_iter().flatten() {
        let of = text(path, "name").unwrap_or_default();
        if !is_name(of) {
            issues.push(format!(
                "storages.{name}: the name of a path is letters, numbers, _ . or -"
            ));
        } else if seen.contains(&of) {
            issues.push(format!("storages.{name} has two paths {of}"));
        }
        seen.push(of);
        if text(path, "path").and_then(relative_path).is_none() {
            issues.push(format!(
                "storages.{name}.{of}: its path is relative to the storage, and doesn't leave it"
            ));
        }
    }
    issues
}

/// The storages of the configuration, as written, and what is wrong with them
pub fn read_storages(value: Option<&Value>, issues: &mut Vec<String>) -> Vec<Value> {
    let list = match value {
        None | Some(Value::Null) => return Vec::new(),
        Some(Value::Array(list)) => list.clone(),
        Some(_) => {
            issues.push("storages is a list".into());
            return Vec::new();
        }
    };
    for (i, storage) in list.iter().enumerate() {
        issues.extend(storage_issues(storage));
        if list[..i].iter().any(|s| s["name"] == storage["name"]) {
            issues.push(format!(
                "there are two storages {}",
                text(storage, "name").unwrap_or_default()
            ));
        }
    }
    list
}

/// `{ storage, path, folder }`: a storage, one of its paths by its name (or the storage itself) and a folder inside it
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StorageUse<'a> {
    pub storage: &'a str,
    pub path: Option<&'a str>,
    pub folder: Option<&'a str>,
}

/// Whether a destination says a storage instead of the whole connection
pub fn names_storage(backup: &Value) -> Option<StorageUse<'_>> {
    Some(StorageUse {
        storage: text(backup, "storage")?,
        path: text(backup, "path"),
        folder: text(backup, "folder"),
    })
}

/// The destination λORM takes of a storage: its connection, and the folder of the schema in that place. Its variables stay.
pub fn destination_in(storages: &[Value], to: StorageUse<'_>, schema: &str) -> Result<Value, String> {
    let StorageUse { storage, path, folder } = to;
    let found = storages
        .iter()
        .find(|s| text(s, "name") == Some(storage))
        .ok_or_else(|| format!("the gateway has no storage {storage}"))?;
    let of = path
        .map(|path| {
            found
                .get("paths")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .find(|p| text(p, "name") == Some(path))
                .and_then(|p| text(p, "path"))
                .and_then(relative_path)
                .ok_or_else(|| format!("the storage {storage} has no path {path}"))
        })
        .transpose()?;
    let folder = folder
        .map(|folder| {
            relative_path(folder).ok_or_else(|| format!("the folder {folder} is not inside the storage {storage}"))
        })
        .transpose()?;
    let mut out: Map<String, Value> = found.as_object().cloned().unwrap_or_default();
    for key in ["name", "description", "paths", "path"] {
        out.remove(key);
    }
    let base = text(found, "path").map(|p| p.trim_end_matches('/').to_owned());
    let schema = (!schema.is_empty()).then(|| schema.to_owned());
    let place: Vec<String> = [base, of, folder, schema].into_iter().flatten().collect();
    if !place.is_empty() {
        out.insert("path".into(), Value::from(place.join("/")));
    }
    Ok(Value::Object(out))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn at<'a>(storage: &'a str, path: &'a str) -> StorageUse<'a> {
        StorageUse {
            storage,
            path: Some(path),
            folder: None,
        }
    }

    #[test]
    fn a_folder_inside_a_storage() {
        let all = [
            json!({ "name": "disk", "type": "file", "path": "/backups/", "paths": [{ "name": "daily", "path": "d" }] }),
            json!({ "name": "archive", "type": "s3", "bucket": "b" }),
        ];
        let place = |to: Value, schema: &str| {
            destination_in(&all, names_storage(&to).unwrap(), schema).map(|d| d.get("path").cloned())
        };
        for (to, schema, path) in [
            (
                json!({ "storage": "disk", "path": "daily", "folder": "erp/night/" }),
                "shop",
                "/backups/d/erp/night/shop",
            ),
            (json!({ "storage": "disk", "folder": "erp" }), "", "/backups/erp"),
            (json!({ "storage": "disk" }), "shop", "/backups/shop"),
            (json!({ "storage": "archive", "folder": "erp" }), "shop", "erp/shop"),
        ] {
            assert_eq!(place(to, schema).unwrap(), Some(json!(path)));
        }
        assert_eq!(place(json!({ "storage": "archive" }), "").unwrap(), None);
        for folder in ["../other", "/etc", "a//b"] {
            let refused = place(json!({ "storage": "disk", "folder": folder }), "shop").unwrap_err();
            assert!(refused.contains("not inside the storage"), "{refused}");
        }
    }

    #[test]
    fn a_storage_and_its_paths() {
        let s3 = json!({ "name": "archive", "type": "s3", "bucket": "b", "secretAccessKey": "$K", "paths": [{ "name": "daily", "path": "a/b" }] });
        let file = json!({ "name": "disk", "type": "file", "path": "/backups/", "paths": [{ "name": "daily", "path": "daily" }] });
        let mut issues = Vec::new();
        let all = read_storages(Some(&json!([s3, file])), &mut issues);
        assert_eq!(issues, Vec::<String>::new());
        assert_eq!(
            destination_in(&all, at("archive", "daily"), "iot/v1").unwrap(),
            json!({ "type": "s3", "bucket": "b", "secretAccessKey": "$K", "path": "a/b/iot/v1" })
        );
        assert_eq!(
            destination_in(&all, at("disk", "daily"), "").unwrap(),
            json!({ "type": "file", "path": "/backups/daily" })
        );
        assert!(
            destination_in(&all, at("disk", "weekly"), "")
                .unwrap_err()
                .contains("no path weekly")
        );
        assert!(
            destination_in(&all, at("tape", "daily"), "")
                .unwrap_err()
                .contains("no storage tape")
        );
    }

    #[test]
    fn what_is_wrong_with_a_storage() {
        for (storage, says) in [
            (
                json!({ "name": "a b", "type": "file", "path": "/x" }),
                "name of a storage",
            ),
            (json!({ "name": "a", "type": "tape" }), "file, ftp or s3"),
            (json!({ "name": "a", "type": "ftp" }), "needs host"),
            (
                json!({ "name": "a", "type": "ftp", "host": "h", "password": "hunter2" }),
                "is a credential",
            ),
            (
                json!({ "name": "a", "type": "file", "path": "/x", "paths": [{ "name": "p", "path": "../y" }] }),
                "doesn't leave it",
            ),
            (
                json!({ "name": "a", "type": "file", "path": "/x", "paths": [{ "name": "p", "path": "/y" }] }),
                "doesn't leave it",
            ),
        ] {
            let issues = storage_issues(&storage).join("; ");
            assert!(issues.contains(says), "{issues}");
            assert!(!issues.contains("hunter2"));
        }
    }

    #[test]
    fn the_credentials_written_in_a_file() {
        let config = json!({
            "authorization": { "users": { "ana": { "password": "hunter2", "keys": [{ "name": "k", "value": "$KEY" }] } } },
            "state": { "source": { "connection": "postgres://u:hunter2@db/x" } },
            "storages": [{ "name": "s", "password": "${FTP}" }]
        });
        let found = plain_secrets(&config);
        assert_eq!(found, ["authorization.users.ana.password", "state.source.connection"]);
    }
}
