//! The reports of the performance tests of a workbench: a file each, in `workbench/.reports/<test>/<report>.json`, the last ones of each
//! test. They are results, not something that is written: they are apart from its projects, and hidden from who reads the folder.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::workbench::WORKBENCH;
use super::{AdminService, write_atomic};
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

/// The reports kept of each test: the ones before go
const KEPT: usize = 50;

/// An id as the name of a file: what it has besides letters, digits, - and _, as its code
fn file_of(id: &str) -> String {
    id.chars()
        .map(|c| match c {
            c if c.is_ascii_alphanumeric() || c == '-' || c == '_' => c.to_string(),
            c => format!("%{:x}", c as u32),
        })
        .collect()
}

fn folder(workspace: &Path, test: &str) -> PathBuf {
    workspace.join(WORKBENCH).join(".reports").join(file_of(test))
}

/// When it began, that orders them
fn started(report: &Value) -> String {
    let at = report.pointer("/report/startedAt").and_then(Value::as_str);
    at.unwrap_or_default().to_owned()
}

/// The reports of a test with their files, the last one first
fn read(workspace: &Path, test: &str) -> Vec<(PathBuf, Value)> {
    let files = std::fs::read_dir(folder(workspace, test))
        .into_iter()
        .flatten()
        .flatten();
    let mut out: Vec<(PathBuf, Value)> = files
        .map(|f| f.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .filter_map(|p| {
            let report = serde_json::from_slice(&std::fs::read(&p).ok()?).ok()?;
            Some((p, report))
        })
        .collect();
    out.sort_by_key(|(_, report)| std::cmp::Reverse(started(report)));
    out
}

fn remove(path: &Path) -> GatewayResult<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(GatewayError::internal(format!(
            "{} could not be removed: {e}",
            path.display()
        ))),
        _ => Ok(()),
    }
}

impl AdminService {
    /// The reports of a performance test of a schema, the last one first
    pub fn reports(&self, principal: &Principal, schema: &str, test: &str) -> GatewayResult<Value> {
        let has = self.permissions_in(principal, Some(schema));
        if !has.contains("read") && !has.contains("workbench.write") {
            return Err(GatewayError::lacks(&principal.name, "read"));
        }
        let workspace = self.schema(schema)?.workspace.clone();
        let reports: Vec<Value> = read(&workspace, test).into_iter().map(|(_, r)| r).collect();
        Ok(json!({ "reports": reports }))
    }

    /// Keeps a report `{ id, test, report }`
    pub fn put_report(&self, principal: &Principal, schema: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "workbench.write", schema)?;
        let text = |key: &str| {
            body.get(key)
                .and_then(Value::as_str)
                .filter(|t| !t.is_empty() && t.len() <= 200)
        };
        let (Some(id), Some(test), Some(true)) = (text("id"), text("test"), body.get("report").map(Value::is_object))
        else {
            return Err(GatewayError::bad_request(
                "a report has an id, the id of its test and a report",
            ));
        };
        let content = body.to_string();
        if content.len() > self.config.max_file_bytes {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                "the report is larger than admin.maxFileBytes",
            ));
        }
        let workspace = self.schema(schema)?.workspace.clone();
        let dir = folder(&workspace, test);
        std::fs::create_dir_all(&dir)
            .map_err(|e| GatewayError::internal(format!("{} could not be created: {e}", dir.display())))?;
        write_atomic(&dir.join(format!("{}.json", file_of(id))), content.as_bytes())?;
        for (path, _) in read(&workspace, test).into_iter().skip(KEPT) {
            remove(&path)?;
        }
        Ok(json!({ "id": id }))
    }

    /// Removes reports `{ test, ids }`; without ids, all the ones of the test
    pub fn remove_reports(&self, principal: &Principal, schema: &str, body: &Value) -> GatewayResult<Value> {
        self.require(principal, "workbench.write", schema)?;
        let Some(test) = body.get("test").and_then(Value::as_str).filter(|t| !t.is_empty()) else {
            return Err(GatewayError::bad_request("test is the id of a performance test"));
        };
        let ids = body.get("ids").and_then(Value::as_array);
        let workspace = self.schema(schema)?.workspace.clone();
        let mut removed = Vec::new();
        for (path, report) in read(&workspace, test) {
            if ids.is_none_or(|ids| ids.contains(&report["id"])) {
                remove(&path)?;
                removed.push(report["id"].clone());
            }
        }
        let _ = std::fs::remove_dir(folder(&workspace, test));
        Ok(json!({ "removed": removed }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_never_leaves_its_folder() {
        assert_eq!(file_of("a-B_1"), "a-B_1");
        assert_eq!(file_of("../../x"), "%2e%2e%2f%2e%2e%2fx");
        assert_eq!(file_of("file:workbench/a"), "file%3aworkbench%2fa");
    }

    #[test]
    fn the_last_one_first() {
        let dir = std::env::temp_dir().join(format!("reports-{}", uuid::Uuid::new_v4().simple()));
        let of = folder(&dir, "t:1");
        std::fs::create_dir_all(&of).unwrap();
        for (id, at) in [("a", "2026-01-01"), ("b", "2026-03-01"), ("c", "2026-02-01")] {
            let report = json!({ "id": id, "test": "t:1", "report": { "startedAt": at } });
            std::fs::write(of.join(format!("{id}.json")), report.to_string()).unwrap();
        }
        std::fs::write(of.join("bad.json"), "{").unwrap();
        let ids: Vec<_> = read(&dir, "t:1").iter().map(|(_, r)| r["id"].clone()).collect();
        assert_eq!(ids, ["b", "c", "a"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
