//! What the settings of the gateway say (docs/SETTINGS.md), without I/O: the storages and their paths,
//! and which credentials are written in the configuration instead of being a variable.

use lambdaorm::backup::Compression;
use serde_json::{Map, Value};

/// The types of a storage, with what each one can't go without
const STORAGE_TYPES: &[(&str, &str)] = &[("file", "path"), ("ftp", "host"), ("s3", "bucket")];

/// The keys whose value is a credential: written in a file, they are a variable
const SECRET_KEYS: &[&str] = &[
    "password",
    "secretAccessKey",
    "sessionToken",
    "token",
    "secretId",
    "signingKey",
    "encryptionKey",
    "accountKey",
    "sasToken",
    "serviceAccountKey",
    "privateKey",
    "passphrase",
    "clientSecret",
];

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
    issues.extend(encryption_issues(
        &format!("storages.{name}"),
        storage.get("encryption"),
        &encryption_of(storage, None),
    ));
    issues.extend(compression_issue(&format!("storages.{name}"), storage));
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
        issues.extend(compression_issue(&format!("storages.{name}.{of}"), path));
        if let Some(own) = path.get("encryption").filter(|own| !own.is_null()) {
            let at = format!("storages.{name}.{of}");
            if own == false {
                if is_true(&storage["encryption"]["required"]) {
                    issues.push(format!(
                        "{at}.encryption can't be false: its storage only keeps what is encrypted"
                    ));
                }
            } else {
                issues.extend(encryption_issues(&at, Some(own), &encryption_of(storage, Some(path))));
            }
        }
    }
    issues
}

/// What a place says of its compression, if it says something
fn own_compression(of: &Value) -> Option<&Value> {
    of.get("compression").filter(|own| !own.is_null())
}

/// The compression of a storage in one of its paths (none: in itself), as it is written: the one of the path or else the
/// one of the storage
pub fn compression_of<'a>(storage: &'a Value, path: Option<&'a Value>) -> Option<&'a Value> {
    path.and_then(own_compression).or_else(|| own_compression(storage))
}

/// The same with its level; null: it is wrong, or in a variable
pub fn storage_compression(storage: &Value, path: Option<&Value>) -> Value {
    compression_of(storage, path)
        .map_or(Ok(Compression::default()), Compression::parse)
        .ok()
        .and_then(|of| serde_json::to_value(of).ok())
        .unwrap_or(Value::Null)
}

/// The same of each of its paths, by its name
pub fn paths_compression(storage: &Value) -> Value {
    let paths = storage.get("paths").and_then(Value::as_array).into_iter().flatten();
    Value::Object(
        paths
            .filter_map(|path| Some((text(path, "name")?.to_owned(), storage_compression(storage, Some(path)))))
            .collect(),
    )
}

/// What is wrong with the compression a storage or a path says; one in a variable is seen when it has its value
fn compression_issue(at: &str, of: &Value) -> Option<String> {
    let own = own_compression(of)?;
    if own.to_string().contains('$') {
        return None;
    }
    Compression::parse(own).err().map(|why| format!("{at}: {why}"))
}

fn is_true(value: &Value) -> bool {
    value == true || value == "true"
}

/// Whether one of the keys of an encryption says something: a list, or a text (a variable)
fn has(encryption: &Value, key: &str) -> bool {
    match &encryption[key] {
        Value::Array(list) => !list.is_empty(),
        Value::String(text) => !text.trim().is_empty(),
        _ => false,
    }
}

/// The encryption of a storage in one of its paths: what the path says over what the storage says. A path with `false`
/// doesn't encrypt, and still signs. `required` of the storage stays, whatever the path says. Null: neither says it.
pub fn encryption_of(storage: &Value, path: Option<&Value>) -> Value {
    let base = storage.get("encryption").filter(|e| e.is_object());
    let mut out = base.and_then(Value::as_object).cloned().unwrap_or_default();
    match path.and_then(|p| p.get("encryption")) {
        Some(Value::Bool(false)) => {
            out.remove("recipients");
        }
        Some(own @ Value::Object(map)) => {
            let required = out.get("required").is_some_and(is_true) || is_true(&own["required"]);
            for (key, value) in map {
                if !value.is_null() && (key == "required" || has(own, key)) {
                    out.insert(key.clone(), value.clone());
                }
            }
            if required {
                out.insert("required".into(), Value::Bool(true));
            }
        }
        _ => {}
    }
    if out.is_empty() {
        Value::Null
    } else {
        Value::Object(out)
    }
}

/// What is wrong with an encryption: as it is written there, and with what it takes from its storage
fn encryption_issues(at: &str, written: Option<&Value>, whole: &Value) -> Vec<String> {
    match written {
        None | Some(Value::Null) => return Vec::new(),
        Some(Value::Object(_)) => {}
        Some(_) => return vec![format!("{at}.encryption is a map")],
    }
    let mut issues = Vec::new();
    if !has(whole, "signingKey") && !has(whole, "trustedKeys") {
        issues.push(format!(
            "{at}.encryption needs signingKey, or trustedKeys to only restore"
        ));
    }
    if has(whole, "recipients") && !has(whole, "signingKey") {
        issues.push(format!("{at}.encryption has recipients and no signingKey"));
    }
    if is_true(&whole["required"]) && !has(whole, "recipients") {
        issues.push(format!("{at}.encryption is required and has no recipients"));
    }
    issues
}

/// Whether a storage encrypts what it keeps in one of its paths (none: in itself), and whether it has to, without its
/// keys; null: nothing is said of it
pub fn storage_encryption(storage: &Value, path: Option<&Value>) -> Value {
    let of = encryption_of(storage, path);
    if of.is_null() {
        return Value::Null;
    }
    serde_json::json!({ "encrypts": has(&of, "recipients"), "required": is_true(&of["required"]) })
}

/// The same of each of its paths, by its name
pub fn paths_encryption(storage: &Value) -> Value {
    let paths = storage.get("paths").and_then(Value::as_array).into_iter().flatten();
    Value::Object(
        paths
            .filter_map(|path| Some((text(path, "name")?.to_owned(), storage_encryption(storage, Some(path)))))
            .collect(),
    )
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

/// `{ storage, path, folder, encrypt, compression }`: a storage, one of its paths by its name (or the storage itself), a
/// folder inside it, whether what goes there is encrypted and how it is compressed (none: as the storage and its path say)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StorageUse<'a> {
    pub storage: &'a str,
    pub path: Option<&'a str>,
    pub folder: Option<&'a str>,
    pub encrypt: Option<bool>,
    pub compression: Option<&'a Value>,
}

/// Whether a destination says a storage instead of the whole connection
pub fn names_storage(backup: &Value) -> Option<StorageUse<'_>> {
    Some(StorageUse {
        storage: text(backup, "storage")?,
        path: text(backup, "path"),
        folder: text(backup, "folder"),
        encrypt: backup.get("encrypt").and_then(Value::as_bool),
        compression: own_compression(backup),
    })
}

/// The destination λORM takes of a storage: its connection, and the folder of the schema in that place. Its variables stay.
pub fn destination_in(storages: &[Value], to: StorageUse<'_>, schema: &str) -> Result<Value, String> {
    let StorageUse {
        storage,
        path,
        folder,
        encrypt,
        compression,
    } = to;
    let found = storages
        .iter()
        .find(|s| text(s, "name") == Some(storage))
        .ok_or_else(|| format!("the gateway has no storage {storage}"))?;
    let named = path
        .map(|path| {
            found
                .get("paths")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .find(|p| text(p, "name") == Some(path))
                .ok_or_else(|| format!("the storage {storage} has no path {path}"))
        })
        .transpose()?;
    let of = named
        .map(|p| {
            text(p, "path").and_then(relative_path).ok_or_else(|| {
                format!(
                    "the path {} is not inside the storage {storage}",
                    path.unwrap_or_default()
                )
            })
        })
        .transpose()?;
    let folder = folder
        .map(|folder| {
            relative_path(folder).ok_or_else(|| format!("the folder {folder} is not inside the storage {storage}"))
        })
        .transpose()?;
    let mut out: Map<String, Value> = found.as_object().cloned().unwrap_or_default();
    for key in ["name", "description", "paths", "path", "encryption", "compression"] {
        out.remove(key);
    }
    let encryption = encryption_of(found, named);
    if !encryption.is_null() {
        out.insert("encryption".into(), encryption);
    }
    if let Some(compression) = compression.or_else(|| compression_of(found, named)) {
        out.insert("compression".into(), compression.clone());
    }
    if let Some(encrypt) = encrypt {
        out.insert("encrypt".into(), Value::Bool(encrypt));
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
            encrypt: None,
            compression: None,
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
    fn a_storage_that_encrypts() {
        let storage = json!({ "name": "s", "type": "file", "path": "/b", "encryption": { "recipients": ["age1pq1x"], "signingKey": "$K", "required": true } });
        assert_eq!(storage_issues(&storage), Vec::<String>::new());
        assert_eq!(
            storage_encryption(&storage, None),
            json!({ "encrypts": true, "required": true })
        );
        let to = destination_in(
            std::slice::from_ref(&storage),
            names_storage(&json!({ "storage": "s" })).unwrap(),
            "shop",
        );
        assert_eq!(to.unwrap()["encryption"], storage["encryption"]);
    }

    #[test]
    fn the_compression_of_a_storage_a_path_and_a_source() {
        let storage = json!({ "name": "s", "type": "file", "path": "/b", "compression": "zstd", "paths": [
            { "name": "same", "path": "a" }, { "name": "own", "path": "b", "compression": { "algorithm": "gzip", "level": 9 } }
        ] });
        assert_eq!(storage_issues(&storage), Vec::<String>::new());
        let zstd = json!({ "algorithm": "zstd", "level": 3 });
        assert_eq!(storage_compression(&storage, None), zstd);
        assert_eq!(
            paths_compression(&storage),
            json!({ "same": zstd, "own": { "algorithm": "gzip", "level": 9 } })
        );
        assert_eq!(
            storage_compression(&json!({ "name": "s" }), None),
            json!({ "algorithm": "gzip", "level": 1 })
        );
        let all = [storage.clone()];
        let to = |path: &str, own: Value| {
            let to = json!({ "storage": "s", "path": path, "compression": own });
            destination_in(&all, names_storage(&to).unwrap(), "").unwrap()["compression"].clone()
        };
        assert_eq!(to("same", Value::Null), "zstd");
        assert_eq!(to("own", Value::Null)["level"], 9);
        assert_eq!(to("own", json!("none")), "none");

        let mut wrong = storage;
        wrong["compression"] = json!("rar");
        wrong["paths"][1]["compression"]["level"] = json!(22);
        let issues = storage_issues(&wrong).join("; ");
        assert!(
            issues.contains("storages.s: the algorithm") && issues.contains("storages.s.own: the level"),
            "{issues}"
        );
        wrong["compression"] = json!("$HOW");
        assert!(!storage_issues(&wrong).join("; ").contains("the algorithm"));
    }

    #[test]
    fn the_encryption_of_each_path() {
        let storage = json!({ "name": "s", "type": "file", "path": "/b",
            "encryption": { "recipients": ["age1pq1a"], "signingKey": "$A" },
            "paths": [
                { "name": "same", "path": "a" }, { "name": "open", "path": "b", "encryption": false },
                { "name": "strict", "path": "c", "encryption": { "recipients": ["age1pq1b"], "required": true } }
            ] });
        assert_eq!(storage_issues(&storage), Vec::<String>::new());
        assert_eq!(
            paths_encryption(&storage),
            json!({
                "same": { "encrypts": true, "required": false }, "open": { "encrypts": false, "required": false },
                "strict": { "encrypts": true, "required": true }
            })
        );
        let all = [storage.clone()];
        let to = |path: &str, encrypt: Value| {
            let to = json!({ "storage": "s", "path": path, "encrypt": encrypt });
            destination_in(&all, names_storage(&to).unwrap(), "").unwrap()
        };
        // what the path doesn't say is of its storage
        assert_eq!(
            to("strict", Value::Null)["encryption"],
            json!({ "recipients": ["age1pq1b"], "signingKey": "$A", "required": true })
        );
        // it doesn't encrypt, and it signs
        assert_eq!(to("open", Value::Null)["encryption"], json!({ "signingKey": "$A" }));
        assert_eq!(to("same", Value::Null).get("encrypt"), None);
        assert_eq!(to("same", json!(false))["encrypt"], false);

        // nothing below loosens what the storage requires
        let mut strict = storage;
        strict["encryption"]["required"] = json!(true);
        let issues = storage_issues(&strict).join("; ");
        assert!(issues.contains("s.open.encryption can't be false"), "{issues}");
        strict["paths"] = json!([{ "name": "p", "path": "p", "encryption": { "required": false } }]);
        assert_eq!(paths_encryption(&strict)["p"]["required"], true);
        // a path with keys of its own, in a storage without them
        let own = json!({ "name": "s", "type": "file", "path": "/b", "paths": [{ "name": "p", "path": "p", "encryption": { "recipients": ["age1pq1b"] } }] });
        assert!(
            storage_issues(&own)
                .join("; ")
                .contains("s.p.encryption needs signingKey")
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
                json!({ "name": "a", "type": "file", "path": "/x", "encryption": { "signingKey": "hunter2" } }),
                "is a credential",
            ),
            (
                json!({ "name": "a", "type": "file", "path": "/x", "encryption": { "recipients": ["age1pq1x"] } }),
                "needs signingKey",
            ),
            (
                json!({ "name": "a", "type": "file", "path": "/x", "encryption": { "signingKey": "$K", "required": true } }),
                "has no recipients",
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
