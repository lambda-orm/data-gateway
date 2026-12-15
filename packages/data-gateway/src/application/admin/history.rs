//! The history of a schema (orig: `changed`, `changes` and `changedBy` of `adminService.ts`,
//! `infrastructure/output/admin/fileSchemaHistory.ts`, `domain/admin/jsonPatch.ts`): what the IDEs, the CLI and the
//! gateway changed in it, with who and the diff, in `<workspace>/<paths.logs>/changes.jsonl` as λORM writes its events
//! (`schema.change`, the same file where λORM writes its push, pull…). The newest first.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use super::AdminService;
use crate::application::schemas::{ServedSchema, now_iso};
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

const HISTORY_FILE: &str = "changes.jsonl";
/// λORM keeps the hash of the last lambdaORM.yaml it saw here: one the gateway wrote is not a change from outside
const HASH_FILE: &str = "schema.hash";
const EVENT: &str = "schema.change";

/// The folder of the logs of a workspace: `infrastructure.paths.logs` of its lambdaORM.yaml, `logs` by default
fn logs_of(workspace: &Path) -> PathBuf {
    let configured = std::fs::read_to_string(workspace.join(super::SCHEMA_FILE))
        .ok()
        .and_then(|text| serde_yaml_ng::from_str::<Value>(&text).ok())
        .and_then(|schema| {
            schema
                .pointer("/infrastructure/paths/logs")
                .and_then(Value::as_str)
                .map(str::trim)
                .map(str::to_owned)
        })
        .filter(|l| !l.is_empty())
        .unwrap_or_else(|| "logs".to_owned());
    let logs = PathBuf::from(&configured);
    if logs.is_absolute() { logs } else { workspace.join(logs) }
}

/// An id that sorts by time (a ULID: 48 bits of milliseconds and 80 random, in Crockford's base 32)
pub fn ulid() -> String {
    const ALPHABET: &[u8] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let random = u128::from_be_bytes(*uuid::Uuid::new_v4().as_bytes()) & ((1u128 << 80) - 1);
    let value = (ms << 80) | random;
    (0..26)
        .rev()
        .map(|i| ALPHABET[((value >> (i * 5)) & 31) as usize] as char)
        .collect()
}

/// A key as a part of a JSON Pointer
fn pointer(key: &str) -> String {
    key.replace('~', "~0").replace('/', "~1")
}

/// The JSON Patch from one value to another (add, remove, replace; a list by its positions)
pub fn json_diff(before: &Value, after: &Value, path: &str) -> Vec<Value> {
    if before == after {
        return Vec::new();
    }
    match (before, after) {
        (Value::Object(a), Value::Object(b)) => {
            let mut ops: Vec<Value> = a
                .keys()
                .filter(|k| !b.contains_key(*k))
                .map(|k| json!({ "op": "remove", "path": format!("{path}/{}", pointer(k)) }))
                .collect();
            for (key, value) in b {
                let at = format!("{path}/{}", pointer(key));
                match a.get(key) {
                    None => ops.push(json!({ "op": "add", "path": at, "value": value })),
                    Some(old) => ops.extend(json_diff(old, value, &at)),
                }
            }
            ops
        }
        (Value::Array(a), Value::Array(b)) => {
            let common = a.len().min(b.len());
            let mut ops: Vec<Value> = (0..common)
                .flat_map(|i| json_diff(&a[i], &b[i], &format!("{path}/{i}")))
                .collect();
            ops.extend((common..b.len()).map(|i| json!({ "op": "add", "path": format!("{path}/{i}"), "value": b[i] })));
            // from the end, so each index is still the one of the element when it is removed
            ops.extend(
                (common..a.len())
                    .rev()
                    .map(|i| json!({ "op": "remove", "path": format!("{path}/{i}") })),
            );
            ops
        }
        _ => vec![json!({ "op": "replace", "path": path, "value": after })],
    }
}

/// The JSON Patch between two texts of YAML; none if one doesn't parse
pub fn diff_of(before: &str, after: &str) -> Option<Value> {
    let a: Value = serde_yaml_ng::from_str(before).ok()?;
    let b: Value = serde_yaml_ng::from_str(after).ok()?;
    Some(Value::Array(json_diff(&a, &b, "")))
}

/// A version as the history keeps it (the one of λORM: the first 16 digits)
pub fn short(version: &str) -> String {
    version.chars().take(16).collect()
}

impl AdminService {
    /// A change to the history of a schema: its kind (`schema.write`, `schema.patch`, `schema.file`, `env.set`…), and
    /// target, op, before, after, diff and version as it has them; `schema_hash`, the version of the lambdaORM.yaml
    /// written (for λORM, in `schema.hash`). A history that can't be written is a warning, never an error of the change.
    pub(super) fn changed(
        &self,
        principal: &Principal,
        schema: &ServedSchema,
        change: Value,
        schema_hash: Option<&str>,
    ) {
        let mut event = Map::new();
        event.insert("id".into(), Value::from(ulid()));
        event.insert("time".into(), Value::from(now_iso()));
        event.insert("schema".into(), Value::from(schema.path.as_str()));
        event.insert("version".into(), json!({}));
        let actor = if principal.actor.is_empty() {
            json!({ "credential": principal.name })
        } else {
            Value::Object(principal.actor.clone())
        };
        event.insert("actor".into(), actor);
        event.insert("result".into(), Value::from("ok"));
        if let Value::Object(fields) = change {
            for (key, value) in fields {
                if !value.is_null() {
                    event.insert(key, value);
                }
            }
        }
        let logs = logs_of(&schema.workspace);
        let line = json!({ "time": now_iso(), "level": "info", "message": EVENT, "event": EVENT, "attributes": event });
        let written = std::fs::create_dir_all(&logs).and_then(|()| {
            let mut file = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(logs.join(HISTORY_FILE))?;
            writeln!(file, "{line}")
        });
        let written = written.and_then(|()| match schema_hash {
            Some(after) => std::fs::write(logs.join(HASH_FILE), after),
            None => Ok(()),
        });
        if let Err(error) = written {
            crate::infrastructure::log::warn(&format!(
                "the history of \"{}\" was not written: {error}",
                schema.label()
            ));
        }
    }

    /// The history of a schema, the newest first: `since` (an ISO time), `target` (what it starts with), `kind`,
    /// `limit` (1 to 500, 50 by default) and `cursor` (the id after which it goes on)
    pub fn history(
        &self,
        principal: &Principal,
        path: &str,
        query: &std::collections::BTreeMap<String, String>,
    ) -> GatewayResult<Value> {
        self.require(principal, "config.read", path)?;
        let schema = self.schema(path)?;
        let text = |key: &str| query.get(key).map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
        let limit = match text("limit") {
            None => 50,
            Some(l) => l
                .parse::<usize>()
                .ok()
                .filter(|l| (1..=500).contains(l))
                .ok_or_else(|| GatewayError::bad_request("limit is from 1 to 500"))?,
        };
        let since = text("since");
        if since
            .as_deref()
            .is_some_and(|s| crate::application::schemas::ms_of_iso(s).is_none())
        {
            return Err(GatewayError::bad_request("since is an ISO time"));
        }
        let (kind, target, cursor) = (text("kind"), text("target"), text("cursor"));
        let content = std::fs::read_to_string(logs_of(&schema.workspace).join(HISTORY_FILE)).unwrap_or_default();
        let mut changes: Vec<Value> = content
            .lines()
            .filter(|l| !l.trim().is_empty())
            // a line cut by a crash: skipped
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .filter(|r| r["event"] == EVENT && r["attributes"]["id"].is_string())
            .map(|r| r["attributes"].clone())
            .filter(|c| {
                since
                    .as_deref()
                    .is_none_or(|s| c["time"].as_str().unwrap_or_default() >= s)
            })
            .filter(|c| kind.as_deref().is_none_or(|k| c["kind"].as_str() == Some(k)))
            .filter(|c| {
                target
                    .as_deref()
                    .is_none_or(|t| c["target"].as_str().unwrap_or_default().starts_with(t))
            })
            .filter(|c| {
                cursor
                    .as_deref()
                    .is_none_or(|k| c["id"].as_str().unwrap_or_default() < k)
            })
            .collect();
        // ULIDs sort by time: the newest first
        changes.sort_by(|a, b| b["id"].as_str().cmp(&a["id"].as_str()));
        let more = changes.len() > limit;
        changes.truncate(limit);
        let mut out = json!({ "items": changes });
        if more && let Some(last) = out["items"].as_array().and_then(|i| i.last()).map(|l| l["id"].clone()) {
            out["nextCursor"] = last;
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_ulid_sorts_by_time() {
        let a = ulid();
        std::thread::sleep(std::time::Duration::from_millis(2));
        let b = ulid();
        assert_eq!(a.len(), 26);
        assert!(a < b, "{a} {b}");
    }

    #[test]
    fn the_json_patch_of_a_change() {
        let before = json!({ "a": 1, "b": [1, 2, 3], "c": { "d/e": "x" } });
        let after = json!({ "a": 2, "b": [1, 5], "c": {}, "n": true });
        assert_eq!(
            json_diff(&before, &after, ""),
            vec![
                json!({ "op": "replace", "path": "/a", "value": 2 }),
                json!({ "op": "replace", "path": "/b/1", "value": 5 }),
                json!({ "op": "remove", "path": "/b/2" }),
                json!({ "op": "remove", "path": "/c/d~1e" }),
                json!({ "op": "add", "path": "/n", "value": true }),
            ]
        );
        assert_eq!(diff_of("a: 1", "a: 1"), Some(json!([])));
        assert_eq!(diff_of("a: [", "a: 1"), None);
    }
}
