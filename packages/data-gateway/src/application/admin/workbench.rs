//! What is saved in a workspace (orig: `domain/admin/workbench.ts` and the workbench of `adminService.ts`, docs of
//! Node: DATA_GATEWAY_ADMIN_PLAN.md §3.5): folders, queries, scripts, diagrams and panels under `workbench/`, one file
//! per item and real folders, so that they can be versioned with git next to the schema and two people that save
//! different things don't collide.
//!
//! ```text
//! workbench/reports/                  a folder (.folder.yaml: its id and description)
//! workbench/reports/sales.query.yaml  a query
//! workbench/reports/close.script.yaml a script (a saved query in script mode)
//! workbench/model.diagram.yaml        a diagram
//! workbench/sales.panel.yaml          a panel (cards of queries)
//! ```
//!
//! The items are those of `@lambdaorm/ui` (`SavedItem`): an id, the schema, the folder (`parentId`), a name and a
//! description; the rest of each kind is kept as it comes. The files are the ones the gateway of Node writes: the same
//! names, the same keys in the same order, the version a sha256 of the file.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde_json::{Map, Value, json};

use super::{AdminService, modified_of, tracing_info, version_of};
use crate::application::schemas::now_iso;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

pub const WORKBENCH: &str = "workbench";
pub const FOLDER_FILE: &str = ".folder.yaml";
/// The lock of a workspace while the workbench is written (the one of the gateway of Node: they can share a volume)
const LOCK: &str = ".lambdaorm.lock";
/// A lock older than this was left by a process that ended without releasing it
const STALE_LOCK: Duration = Duration::from_secs(30);
const LOCK_WAIT: Duration = Duration::from_secs(10);

const KINDS: &[&str] = &["folder", "query", "diagram", "panel"];
/// What a diagram keeps besides its entities, in the order its file has them
const DIAGRAM_KEYS: &[&str] = &[
    "positions",
    "bends",
    "compact",
    "detail",
    "relationNames",
    "descriptions",
    "stage",
    "stageView",
];

/// The kind of a file of workbench/ by the end of its name: (suffix, kind, mode)
const SUFFIXES: &[(&str, &str, Option<&str>)] = &[
    (".query.yaml", "query", Some("query")),
    (".script.yaml", "query", Some("script")),
    (".diagram.yaml", "diagram", None),
    (".panel.yaml", "panel", None),
];

/// What a name can't be, as the name of a file of every system: empty, a path, `.` / `..`, hidden, too long
pub fn name_issue(name: &str) -> Option<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Some("a name is required".into());
    }
    if trimmed != name {
        return Some(format!("\"{name}\" starts or ends with spaces"));
    }
    if name.chars().any(|c| "/\\:*?\"<>|".contains(c) || (c as u32) < 32) {
        return Some(format!(
            "\"{name}\" has a character a file name can't have (/ \\ : * ? \" < > |)"
        ));
    }
    if name.starts_with('.') {
        return Some(format!("\"{name}\" can't start with a dot"));
    }
    if name.chars().count() > 120 {
        let start: String = name.chars().take(20).collect();
        return Some(format!("\"{start}…\" is longer than 120 characters"));
    }
    None
}

fn text_of<'a>(item: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    item.get(key).and_then(Value::as_str)
}

/// The name of the file of an item in its folder
pub fn file_name(item: &Map<String, Value>) -> String {
    let name = text_of(item, "name").unwrap_or_default();
    match text_of(item, "kind").unwrap_or_default() {
        "folder" => name.to_owned(),
        "diagram" => format!("{name}.diagram.yaml"),
        "panel" => format!("{name}.panel.yaml"),
        _ if text_of(item, "mode") == Some("script") => format!("{name}.script.yaml"),
        _ => format!("{name}.query.yaml"),
    }
}

/// The kind, the mode and the name of a file of workbench/ by its name; None for a file that is not an item
pub fn kind_of(file: &str) -> Option<(&'static str, Option<&'static str>, String)> {
    SUFFIXES.iter().find_map(|(suffix, kind, mode)| {
        (file.len() > suffix.len() && file.ends_with(suffix))
            .then(|| (*kind, *mode, file[..file.len() - suffix.len()].to_owned()))
    })
}

/// What the file of an item holds, in its order: everything but what its place says (schema, folder, name, kind)
pub fn content(item: &Map<String, Value>) -> Vec<(String, Value)> {
    let mut out: Vec<(String, Value)> = vec![("id".into(), item.get("id").cloned().unwrap_or(Value::Null))];
    let mut put = |key: &str, value: Value| out.push((key.to_owned(), value));
    if let Some(d) = text_of(item, "description").filter(|d| !d.is_empty()) {
        put("description", Value::from(d));
    }
    let or = |key: &str, default: &str| Value::from(text_of(item, key).unwrap_or(default));
    match text_of(item, "kind").unwrap_or_default() {
        "query" => {
            put("mode", or("mode", "query"));
            put("query", or("query", ""));
            put("script", or("script", ""));
            put("data", or("data", "{}"));
            put("options", or("options", "{}"));
            if let Some(wizard) = item.get("wizard").filter(|w| w.is_object()) {
                put("wizard", wizard.clone());
            }
        }
        "diagram" => {
            put("entities", item.get("entities").cloned().unwrap_or_else(|| json!([])));
            for key in DIAGRAM_KEYS {
                if let Some(value) = item.get(*key).filter(|v| !v.is_null()) {
                    put(key, value.clone());
                }
            }
        }
        "panel" => {
            put("cards", item.get("cards").cloned().unwrap_or_else(|| json!([])));
            if let Some(refresh) = item.get("refresh").filter(|r| r.as_f64().is_some_and(|r| r != 0.0)) {
                put("refresh", refresh.clone());
            }
        }
        _ => {}
    }
    for key in ["createdAt", "updatedAt"] {
        if let Some(at) = text_of(item, key).filter(|a| !a.is_empty()) {
            put(key, Value::from(at));
        }
    }
    out
}

/// A text of the file as the item has it: a text as it is, anything else as JSON (data and options written as YAML by
/// hand)
fn text_value(value: Option<&Value>, fallback: &str) -> Value {
    match value {
        Some(Value::String(s)) => Value::from(s.as_str()),
        None | Some(Value::Null) => Value::from(fallback),
        Some(other) => Value::from(other.to_string()),
    }
}

fn header(
    schema: &str,
    id: Option<&str>,
    file: &str,
    kind: &str,
    parent: Option<&str>,
    name: &str,
) -> Map<String, Value> {
    let mut item = Map::new();
    item.insert(
        "id".into(),
        Value::from(
            id.filter(|i| !i.is_empty())
                .map_or_else(|| format!("file:{file}"), str::to_owned),
        ),
    );
    item.insert("kind".into(), Value::from(kind));
    item.insert("schema".into(), Value::from(schema));
    if let Some(parent) = parent {
        item.insert("parentId".into(), Value::from(parent));
    }
    item.insert("name".into(), Value::from(name));
    item
}

fn dates(item: &mut Map<String, Value>, c: &Map<String, Value>, version: &str, modified: &str) {
    if let Some(d) = c.get("description").and_then(Value::as_str) {
        item.insert("description".into(), Value::from(d));
    }
    for key in ["createdAt", "updatedAt"] {
        let at = c.get(key).and_then(Value::as_str).unwrap_or(modified);
        item.insert(key.into(), Value::from(at));
    }
    item.insert("version".into(), Value::from(version));
}

/// An item from its file. A file written by hand may lack the id (it is its place: `file:workbench/a.query.yaml`, until
/// it is moved) or have data and options as YAML instead of JSON text.
pub fn item_of(
    schema: &str,
    file: &str,
    content: &Value,
    parent: Option<&str>,
    version: &str,
    modified: &str,
) -> Option<Map<String, Value>> {
    let file_name = file.rsplit('/').next().unwrap_or(file);
    let (kind, mode, name) = kind_of(file_name)?;
    let empty = Map::new();
    let c = content.as_object().unwrap_or(&empty);
    let mut item = header(schema, c.get("id").and_then(Value::as_str), file, kind, parent, &name);
    dates(&mut item, c, version, modified);
    match kind {
        "query" => {
            item.insert("mode".into(), Value::from(mode.unwrap_or("query")));
            item.insert("query".into(), text_value(c.get("query"), ""));
            item.insert("script".into(), text_value(c.get("script"), ""));
            item.insert("data".into(), text_value(c.get("data"), "{}"));
            item.insert("options".into(), text_value(c.get("options"), "{}"));
            if let Some(wizard) = c.get("wizard").filter(|w| w.is_object()) {
                item.insert("wizard".into(), wizard.clone());
            }
        }
        "panel" => {
            let cards: Vec<Value> = c
                .get("cards")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter(|card| card.is_object()).cloned().collect())
                .unwrap_or_default();
            item.insert("cards".into(), Value::Array(cards));
            if let Some(refresh) = c.get("refresh").filter(|r| r.as_f64().is_some_and(|r| r > 0.0)) {
                item.insert("refresh".into(), refresh.clone());
            }
        }
        _ => {
            let entities: Vec<Value> = c
                .get("entities")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter(|e| e.is_string()).cloned().collect())
                .unwrap_or_default();
            item.insert("entities".into(), Value::Array(entities));
            for key in [
                "positions",
                "bends",
                "compact",
                "detail",
                "relationNames",
                "descriptions",
            ] {
                if let Some(value) = c.get(key).filter(|v| !v.is_null()) {
                    item.insert(key.into(), value.clone());
                }
            }
            if let Some(stage) = c.get("stage").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                item.insert("stage".into(), Value::from(stage));
                let view = c
                    .get("stageView")
                    .filter(|v| v.is_object())
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                item.insert("stageView".into(), view);
            }
        }
    }
    Some(item)
}

/// A folder from its directory (and its .folder.yaml, if it has one)
pub fn folder_of(
    schema: &str,
    dir: &str,
    content: Option<&Value>,
    parent: Option<&str>,
    version: &str,
    modified: &str,
) -> Map<String, Value> {
    let empty = Map::new();
    let c = content.and_then(Value::as_object).unwrap_or(&empty);
    let name = dir.rsplit('/').next().unwrap_or(dir);
    let mut item = header(schema, c.get("id").and_then(Value::as_str), dir, "folder", parent, name);
    dates(&mut item, c, version, modified);
    item
}

/// Where each item goes: its folders' names from the top of workbench/. Problems: a folder that doesn't exist (or is in
/// another schema), a cycle, an invalid name, two items of the same kind and name in a folder.
pub fn places(items: &[Map<String, Value>]) -> (HashMap<String, String>, Vec<String>) {
    let by_id: HashMap<&str, &Map<String, Value>> = items
        .iter()
        .filter_map(|i| text_of(i, "id").map(|id| (id, i)))
        .collect();
    let mut places: HashMap<String, String> = HashMap::new();
    let mut issues: Vec<String> = Vec::new();
    fn place_of(
        item: &Map<String, Value>,
        seen: &mut BTreeSet<String>,
        by_id: &HashMap<&str, &Map<String, Value>>,
        places: &mut HashMap<String, String>,
        issues: &mut Vec<String>,
    ) -> Option<String> {
        let id = text_of(item, "id").unwrap_or_default().to_owned();
        if let Some(place) = places.get(&id) {
            return Some(place.clone());
        }
        let name = text_of(item, "name").unwrap_or_default();
        if let Some(issue) = name_issue(name) {
            issues.push(issue);
            return None;
        }
        let mut base = WORKBENCH.to_owned();
        if let Some(parent_id) = text_of(item, "parentId") {
            let parent = by_id
                .get(parent_id)
                .filter(|p| text_of(p, "kind") == Some("folder") && p.get("schema") == item.get("schema"));
            let Some(parent) = parent else {
                issues.push(format!("\"{name}\" is in a folder that doesn't exist ({parent_id})"));
                return None;
            };
            if seen.contains(parent_id) {
                issues.push(format!("\"{name}\" is inside itself"));
                return None;
            }
            seen.insert(id.clone());
            base = place_of(parent, seen, by_id, places, issues)?;
        }
        let place = format!("{base}/{}", file_name(item));
        places.insert(id, place.clone());
        Some(place)
    }
    for item in items {
        let mut seen = BTreeSet::from([text_of(item, "id").unwrap_or_default().to_owned()]);
        place_of(item, &mut seen, &by_id, &mut places, &mut issues);
    }
    let mut taken: BTreeSet<String> = BTreeSet::new();
    for item in items {
        let Some(place) = text_of(item, "id").and_then(|id| places.get(id)) else {
            continue;
        };
        let key = format!(
            "{}\0{}",
            text_of(item, "schema").unwrap_or_default(),
            place.to_lowercase()
        );
        if !taken.insert(key) {
            issues.push(format!(
                "\"{}\" and another {} have the same name in the same folder",
                text_of(item, "name").unwrap_or_default(),
                text_of(item, "kind").unwrap_or_default()
            ));
        }
    }
    (places, issues)
}

/// One version for a set of items: it changes when any of them changes (the hash of the gateway of Node)
pub fn version_of_all(items: &[Map<String, Value>], problems: &[Value]) -> String {
    let mut keys: Vec<String> = items
        .iter()
        .map(|i| {
            format!(
                "{}\0{}\0{}\0{}\0{}",
                text_of(i, "schema").unwrap_or_default(),
                text_of(i, "id").unwrap_or_default(),
                text_of(i, "version").unwrap_or_default(),
                text_of(i, "parentId").unwrap_or_default(),
                text_of(i, "name").unwrap_or_default()
            )
        })
        .chain(problems.iter().map(|p| {
            format!(
                "!{}\0{}\0{}",
                p["schema"].as_str().unwrap_or_default(),
                p["file"].as_str().unwrap_or_default(),
                p["message"].as_str().unwrap_or_default()
            )
        }))
        .collect();
    // the order of JavaScript's sort: by UTF-16 code units
    keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    let mut hash: i32 = 0;
    for text in &keys {
        for unit in text.encode_utf16() {
            hash = hash.wrapping_mul(31).wrapping_add(i32::from(unit));
        }
    }
    format!("{}-{:x}", items.len(), hash as u32)
}

// ─── the file of an item ─────────────────────────────────────────────────────────────────────────────────────────────

/// The YAML of an item, as the gateway of Node writes it (the library `yaml` with `lineWidth: 0` and literal blocks):
/// its keys in order, a text of several lines as a block (|-), also with tabs, a text that needs quotes in double
/// quotes, a list under its key indented. If what is written doesn't read back the same, serde_yaml's.
pub fn to_yaml(content: &[(String, Value)]) -> String {
    let mut out = String::new();
    for (key, value) in content {
        entry(&mut out, key, value, 0);
    }
    let expected: Map<String, Value> = content.iter().cloned().collect();
    match serde_yaml_ng::from_str::<Value>(&out) {
        Ok(Value::Object(read)) if read == expected => out,
        _ => {
            let mut mapping = serde_yaml_ng::Mapping::new();
            for (key, value) in content {
                mapping.insert(key.as_str().into(), serde_yaml_ng::to_value(value).unwrap_or_default());
            }
            serde_yaml_ng::to_string(&mapping).unwrap_or_default()
        }
    }
}

/// `key: value` at an indentation, with what is under it
fn entry(out: &mut String, key: &str, value: &Value, indent: usize) {
    out.push_str(&" ".repeat(indent));
    out.push_str(&scalar_text(key));
    out.push(':');
    after(out, value, indent);
}

/// What goes after `key:` or `-`: a scalar on the same line, a block, or a map or a list on the lines below
fn after(out: &mut String, value: &Value, indent: usize) {
    match value {
        Value::Object(m) if !m.is_empty() => {
            out.push('\n');
            for (k, v) in m {
                entry(out, k, v, indent + 2);
            }
        }
        Value::Array(a) if !a.is_empty() => {
            out.push('\n');
            for v in a {
                item(out, v, indent + 2);
            }
        }
        Value::String(s) if s.contains('\n') && block_fits(s) => {
            out.push_str(if s.ends_with('\n') { " |\n" } else { " |-\n" });
            let pad = " ".repeat(indent + 2);
            for line in s.strip_suffix('\n').unwrap_or(s).split('\n') {
                if !line.is_empty() {
                    out.push_str(&pad);
                    out.push_str(line);
                }
                out.push('\n');
            }
        }
        other => {
            out.push(' ');
            out.push_str(&inline(other));
            out.push('\n');
        }
    }
}

/// `- value` of a list: a map with its first key on the line of the dash
fn item(out: &mut String, value: &Value, indent: usize) {
    out.push_str(&" ".repeat(indent));
    out.push('-');
    match value {
        Value::Object(m) if !m.is_empty() => {
            for (n, (k, v)) in m.iter().enumerate() {
                if n == 0 {
                    out.push(' ');
                    out.push_str(&scalar_text(k));
                    out.push(':');
                    after(out, v, indent + 2);
                } else {
                    entry(out, k, v, indent + 2);
                }
            }
        }
        Value::Array(a) if !a.is_empty() => {
            out.push('\n');
            for v in a {
                item(out, v, indent + 2);
            }
        }
        other => after(out, other, indent),
    }
}

/// A value in one line: an empty map or list, null, a boolean, a number, a text
fn inline(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => scalar_text(s),
        Value::Object(_) => "{}".into(),
        Value::Array(_) => "[]".into(),
    }
}

/// A text plain when YAML reads it back as that text, else in double quotes (where serde_yaml would use single ones)
fn scalar_text(s: &str) -> String {
    let written = serde_yaml_ng::to_string(&Value::from(s)).unwrap_or_default();
    let written = written.trim_end_matches('\n');
    if written.is_empty() || written.contains('\n') || written.starts_with(['\'', '"']) {
        serde_json::to_string(s).unwrap_or_default()
    } else {
        written.to_owned()
    }
}

/// A text a block |- keeps as it is: no first line that starts with spaces, no \r, not ending in more than one newline
fn block_fits(s: &str) -> bool {
    let body = s.strip_suffix('\n').unwrap_or(s);
    !body.ends_with('\n') && !body.starts_with([' ', '\t']) && !body.contains('\r')
}

// ─── the files of a workspace ────────────────────────────────────────────────────────────────────────────────────────

struct Entry {
    path: String,
    dir: bool,
    modified: String,
}

/// The files and folders under a folder of the workspace (recursive), without the hidden ones
fn list(workspace: &Path, dir: &str) -> Vec<Entry> {
    fn walk(folder: &Path, relative: &str, out: &mut Vec<Entry>) {
        let Ok(entries) = std::fs::read_dir(folder) else { return };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(std::fs::DirEntry::file_name);
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let Ok(meta) = std::fs::metadata(entry.path()) else {
                continue;
            };
            let path = format!("{relative}/{name}");
            let dir = meta.is_dir();
            out.push(Entry {
                path: path.clone(),
                dir,
                modified: modified_of(&meta),
            });
            if dir {
                walk(&entry.path(), &path, out);
            }
        }
    }
    let mut out = Vec::new();
    walk(&workspace.join(dir), dir, &mut out);
    out
}

/// A file of the workspace: its text, its version and when it changed
fn read_file(workspace: &Path, file: &str) -> Option<(String, String, String)> {
    let full = workspace.join(file);
    let meta = std::fs::metadata(&full).ok().filter(std::fs::Metadata::is_file)?;
    let bytes = std::fs::read(&full).ok()?;
    Some((
        String::from_utf8_lossy(&bytes).into_owned(),
        version_of(&bytes),
        modified_of(&meta),
    ))
}

/// Writes a file of the workspace at once (a reader sees the old one or the new one) and gives its version
fn write_file(workspace: &Path, file: &str, text: &str) -> GatewayResult<String> {
    let full = workspace.join(file);
    let error = |e: std::io::Error| GatewayError::internal(format!("{file} could not be written: {e}"));
    if let Some(dir) = full.parent() {
        std::fs::create_dir_all(dir).map_err(error)?;
    }
    let name = full
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let temp = full.with_file_name(format!(".{name}.{}.tmp", uuid::Uuid::new_v4().simple()));
    std::fs::write(&temp, text)
        .and_then(|()| std::fs::rename(&temp, &full))
        .map_err(error)?;
    Ok(version_of(text.as_bytes()))
}

fn move_path(workspace: &Path, from: &str, to: &str) -> GatewayResult<()> {
    let (source, target) = (workspace.join(from), workspace.join(to));
    // a rename that only changes the case of the name is the same file on some systems
    if target.exists() && from.to_lowercase() != to.to_lowercase() {
        return Err(GatewayError::conflict(format!("{to} already exists")));
    }
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir).map_err(|e| GatewayError::internal(format!("{to}: {e}")))?;
    }
    std::fs::rename(&source, &target)
        .map_err(|e| GatewayError::internal(format!("{from} could not be moved to {to}: {e}")))
}

fn remove_path(workspace: &Path, target: &str) -> GatewayResult<()> {
    let full = workspace.join(target);
    let removed = if full.is_dir() {
        std::fs::remove_dir_all(&full)
    } else {
        std::fs::remove_file(&full)
    };
    match removed {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(GatewayError::internal(format!("{target} could not be removed: {e}")))
        }
        _ => Ok(()),
    }
}

/// Runs a task holding the lock of a workspace: in this process, and its file (`.lambdaorm.lock`) for another process
/// or replica on the same volume
fn with_lock<T>(workspace: &Path, task: impl FnOnce() -> GatewayResult<T>) -> GatewayResult<T> {
    static LOCKS: std::sync::OnceLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> = std::sync::OnceLock::new();
    let key = workspace.canonicalize().unwrap_or_else(|_| workspace.to_path_buf());
    let mine = LOCKS
        .get_or_init(Default::default)
        .lock()
        .expect("locks")
        .entry(key.clone())
        .or_default()
        .clone();
    let _held = mine.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let lock = key.join(LOCK);
    let end = Instant::now() + LOCK_WAIT;
    loop {
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&lock) {
            Ok(mut file) => {
                use std::io::Write;
                let _ = writeln!(file, "{} {}", std::process::id(), now_iso());
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let stale = std::fs::metadata(&lock)
                    .and_then(|m| m.modified())
                    .is_ok_and(|at| SystemTime::now().duration_since(at).unwrap_or_default() > STALE_LOCK);
                if stale {
                    let _ = std::fs::remove_file(&lock);
                    continue;
                }
                if Instant::now() > end {
                    return Err(GatewayError::conflict(format!(
                        "the workspace is busy ({})",
                        lock.display()
                    )));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => return Err(GatewayError::internal(format!("{}: {e}", lock.display()))),
        }
    }
    let result = task();
    let _ = std::fs::remove_file(&lock);
    result
}

/// What a workspace holds: its items, the files that aren't (with what is wrong with them) and every path under
/// workbench/ (lowercase). A file that isn't valid YAML (written by hand) is not an item: it is a problem, so that
/// nothing saved from the UI replaces what it holds.
fn read(schema: &str, workspace: &Path) -> (Vec<Map<String, Value>>, Vec<Value>, BTreeSet<String>) {
    let entries = list(workspace, WORKBENCH);
    let files: BTreeSet<String> = entries.iter().map(|e| e.path.to_lowercase()).collect();
    let mut problems: Vec<Value> = Vec::new();
    let mut parse = |file: &str, text: &str| -> Option<Value> {
        match serde_yaml_ng::from_str::<Value>(text) {
            Ok(value) => Some(value),
            Err(error) => {
                let message = error.to_string();
                problems.push(
                    json!({ "schema": schema, "file": file, "message": message.lines().next().unwrap_or_default() }),
                );
                None
            }
        }
    };
    let mut folders: BTreeMap<String, String> = BTreeMap::new();
    let mut items: Vec<Map<String, Value>> = Vec::new();
    let parent_of = |path: &str, folders: &BTreeMap<String, String>| {
        path.rsplit_once('/').and_then(|(dir, _)| folders.get(dir).cloned())
    };
    // an id is one item: a second file with it (a copy, or a seed copied again over what was moved) is a problem, and
    // a folder that is a copy is left out with what it holds
    let mut ids: HashMap<String, String> = HashMap::new();
    let mut copies: Vec<String> = Vec::new();
    let mut copied: Vec<Value> = Vec::new();
    let in_copy = |path: &str, copies: &[String]| copies.iter().any(|c| path.starts_with(&format!("{c}/")));
    let mut duplicate = |item: &Map<String, Value>, file: &str, problems: &mut Vec<Value>| -> bool {
        let id = text_of(item, "id").unwrap_or_default().to_owned();
        match ids.get(&id) {
            Some(first) => {
                problems.push(json!({
                    "schema": schema,
                    "file": file,
                    "message": format!("the same id as {first} ({id}): one of them is a copy, remove it or give it another id"),
                }));
                true
            }
            None => {
                ids.insert(id, file.to_owned());
                false
            }
        }
    };
    // the folders first, from the top: a folder's id is in its .folder.yaml
    let mut dirs: Vec<&Entry> = entries.iter().filter(|e| e.dir).collect();
    dirs.sort_by(|a, b| (a.path.matches('/').count(), &a.path).cmp(&(b.path.matches('/').count(), &b.path)));
    for entry in dirs {
        if in_copy(&entry.path, &copies) {
            continue;
        }
        let meta_file = format!("{}/{FOLDER_FILE}", entry.path);
        let meta = read_file(workspace, &meta_file);
        let content = meta.as_ref().and_then(|(text, _, _)| parse(&meta_file, text));
        let parent = parent_of(&entry.path, &folders);
        let version = meta.as_ref().map(|(_, v, _)| v.as_str()).unwrap_or_default();
        let folder = folder_of(
            schema,
            &entry.path,
            content.as_ref(),
            parent.as_deref(),
            version,
            &entry.modified,
        );
        if duplicate(&folder, &meta_file, &mut copied) {
            copies.push(entry.path.clone());
            continue;
        }
        folders.insert(
            entry.path.clone(),
            text_of(&folder, "id").unwrap_or_default().to_owned(),
        );
        items.push(folder);
    }
    for entry in entries.iter().filter(|e| !e.dir) {
        let name = entry.path.rsplit('/').next().unwrap_or_default();
        if kind_of(name).is_none() || in_copy(&entry.path, &copies) {
            continue;
        }
        let Some((text, version, modified)) = read_file(workspace, &entry.path) else {
            continue;
        };
        let Some(content) = parse(&entry.path, &text) else {
            continue;
        };
        let parent = parent_of(&entry.path, &folders);
        if let Some(item) = item_of(schema, &entry.path, &content, parent.as_deref(), &version, &modified)
            && !duplicate(&item, &entry.path, &mut copied)
        {
            items.push(item);
        }
    }
    problems.append(&mut copied);
    (items, problems, files)
}

/// The old place of an item, once the folders that were moved before it in this save are where they go
fn relocated(
    old: &str,
    old_places: &HashMap<String, String>,
    places: &HashMap<String, String>,
    ordered: &[Map<String, Value>],
    id: &str,
) -> String {
    let mut now = old.to_owned();
    for folder in ordered {
        let folder_id = text_of(folder, "id").unwrap_or_default();
        if folder_id == id {
            break;
        }
        if text_of(folder, "kind") != Some("folder") {
            continue;
        }
        if let (Some(from), Some(to)) = (old_places.get(folder_id), places.get(folder_id))
            && from != to
            && now.starts_with(&format!("{from}/"))
        {
            now = format!("{to}{}", &now[from.len()..]);
        }
    }
    now
}

impl AdminService {
    /// What is saved in every workspace (or in one), and a version of the whole to ask again only if it changed
    pub fn workbench(&self, principal: &Principal, path: Option<&str>) -> GatewayResult<Value> {
        let can_read = |p: Option<&str>| {
            let has = self.permissions_in(principal, p);
            has.contains("read") || has.contains("workbench.write")
        };
        if !can_read(path) {
            return Err(GatewayError::lacks(&principal.name, "read"));
        }
        let schemas: Vec<_> = match path {
            Some(p) => vec![self.schema(p)?],
            None => self
                .directory
                .all()
                .into_iter()
                .filter(|s| can_read(Some(&s.path)))
                .collect(),
        };
        let mut items = Vec::new();
        let mut problems = Vec::new();
        for schema in schemas {
            let (found, wrong, _) = read(&schema.path, &schema.workspace);
            items.extend(found);
            problems.extend(wrong);
        }
        let version = version_of_all(&items, &problems);
        let mut out = json!({ "version": version, "items": items });
        if !problems.is_empty() {
            out["problems"] = Value::Array(problems);
        }
        Ok(out)
    }

    /// Saves items (new, changed, moved or renamed). Each one that existed says the version it changes; another
    /// version is a 412 with the ids that changed. A folder moved takes what it holds.
    pub fn put_items(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        if !self.permissions_in(principal, None).contains("workbench.write") {
            return Err(GatewayError::lacks(&principal.name, "workbench.write"));
        }
        let Some(incoming) = body.get("items").and_then(Value::as_array) else {
            return Err(GatewayError::bad_request("items is a list"));
        };
        let mut by_schema: BTreeMap<String, Vec<Map<String, Value>>> = BTreeMap::new();
        for item in incoming {
            let valid = item.as_object().filter(|i| {
                text_of(i, "id").is_some()
                    && text_of(i, "schema").is_some()
                    && text_of(i, "name").is_some()
                    && text_of(i, "kind").is_some_and(|k| KINDS.contains(&k))
            });
            let Some(item) = valid else {
                return Err(GatewayError::bad_request(
                    "every item has an id, a kind (folder, query, diagram), a schema and a name",
                ));
            };
            let schema = text_of(item, "schema").unwrap_or_default().to_owned();
            self.require(principal, "workbench.write", &schema)?;
            by_schema.entry(schema).or_default().push(item.clone());
        }
        let mut saved: Vec<Value> = Vec::new();
        for (schema, items) in by_schema {
            let served = self.schema(&schema)?;
            let workspace = served.workspace.clone();
            let max = self.config.max_file_bytes;
            let mut written = with_lock(&workspace, || {
                let (current, _, files) = read(&schema, &workspace);
                let current_by_id: HashMap<&str, &Map<String, Value>> = current
                    .iter()
                    .filter_map(|i| text_of(i, "id").map(|id| (id, i)))
                    .collect();
                let version = |i: &Map<String, Value>| i.get("version").and_then(Value::as_str).map(str::to_owned);
                let names = |list: &[&Map<String, Value>]| {
                    list.iter()
                        .map(|i| format!("\"{}\"", text_of(i, "name").unwrap_or_default()))
                        .collect::<Vec<_>>()
                        .join(", ")
                };
                let ids = |list: &[&Map<String, Value>]| list.iter().map(|i| i["id"].clone()).collect::<Vec<_>>();
                let changed: Vec<&Map<String, Value>> = items
                    .iter()
                    .filter(|i| {
                        current_by_id
                            .get(text_of(i, "id").unwrap_or_default())
                            .is_some_and(|c| version(i).is_some() && version(c) != version(i))
                    })
                    .collect();
                if !changed.is_empty() {
                    return Err(GatewayError::new(
                        412,
                        "PreconditionFailedError",
                        format!("{} changed since they were read", names(&changed)),
                    )
                    .with_details(json!({ "ids": ids(&changed) })));
                }
                let gone: Vec<&Map<String, Value>> = items
                    .iter()
                    .filter(|i| {
                        !current_by_id.contains_key(text_of(i, "id").unwrap_or_default())
                            && version(i).is_some_and(|v| !v.is_empty())
                    })
                    .collect();
                if !gone.is_empty() {
                    return Err(GatewayError::new(
                        412,
                        "PreconditionFailedError",
                        format!("{} no longer exist", names(&gone)),
                    )
                    .with_details(json!({ "ids": ids(&gone) })));
                }
                // the places of everything as it will be: the ones that stay, and the ones saved
                let mut next: Vec<Map<String, Value>> = current
                    .iter()
                    .filter(|c| !items.iter().any(|i| i.get("id") == c.get("id")))
                    .cloned()
                    .collect();
                next.extend(items.iter().cloned());
                let (places, issues) = places(&next);
                if !issues.is_empty() {
                    return Err(GatewayError::bad_request(issues.join("; ")));
                }
                let (old_places, _) = self::places(&current);
                // a place taken by a file that is not this item (one that can't be read, or written by hand meanwhile)
                let owned: BTreeSet<String> = old_places.values().map(|p| p.to_lowercase()).collect();
                let place = |i: &Map<String, Value>| {
                    places
                        .get(text_of(i, "id").unwrap_or_default())
                        .cloned()
                        .unwrap_or_default()
                };
                let taken: Vec<String> = items
                    .iter()
                    .filter(|i| text_of(i, "kind") != Some("folder"))
                    .map(place)
                    .filter(|p| files.contains(&p.to_lowercase()) && !owned.contains(&p.to_lowercase()))
                    .collect();
                if !taken.is_empty() {
                    return Err(GatewayError::conflict(format!(
                        "{} already exists and is not that item (fix or rename the file)",
                        taken.join(", ")
                    )));
                }
                // the folders first (the shallowest first: a moved folder takes what is inside)
                let mut ordered = items.clone();
                ordered.sort_by_key(|i| (usize::from(text_of(i, "kind") != Some("folder")), place(i).len()));
                let mut out = Vec::new();
                for item in &ordered {
                    let id = text_of(item, "id").unwrap_or_default();
                    let to = place(item);
                    let now = old_places
                        .get(id)
                        .map(|old| relocated(old, &old_places, &places, &ordered, id));
                    let mut content = content(item);
                    let at = text_of(item, "updatedAt")
                        .filter(|a| !a.is_empty())
                        .map_or_else(now_iso, str::to_owned);
                    match content.iter_mut().find(|(k, _)| k == "updatedAt") {
                        Some(slot) => slot.1 = Value::from(at),
                        None => content.push(("updatedAt".into(), Value::from(at))),
                    }
                    let text = to_yaml(&content);
                    if text.len() > max {
                        return Err(GatewayError::new(
                            413,
                            "PayloadTooLargeError",
                            format!(
                                "\"{}\" is larger than admin.maxFileBytes",
                                text_of(item, "name").unwrap_or_default()
                            ),
                        ));
                    }
                    if let Some(now) = now.filter(|n| *n != to) {
                        move_path(&workspace, &now, &to)?;
                    }
                    let version = if text_of(item, "kind") == Some("folder") {
                        std::fs::create_dir_all(workspace.join(&to))
                            .map_err(|e| GatewayError::internal(format!("{to}: {e}")))?;
                        write_file(&workspace, &format!("{to}/{FOLDER_FILE}"), &text)?
                    } else {
                        write_file(&workspace, &to, &text)?
                    };
                    out.push(json!({ "id": id, "version": version }));
                }
                Ok(out)
            })?;
            tracing_info(&format!(
                "[admin] {} saved {} item(s) in {}/{WORKBENCH}",
                principal.name,
                items.len(),
                if schema.is_empty() { "/" } else { &schema }
            ));
            saved.append(&mut written);
        }
        Ok(json!({ "items": saved }))
    }

    /// Deletes items (a folder with what it holds), in the schemas where the roles of who asks save in the workbench
    pub fn remove_items(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        if !self.permissions_in(principal, None).contains("workbench.write") {
            return Err(GatewayError::lacks(&principal.name, "workbench.write"));
        }
        let ids: Option<BTreeSet<String>> = body
            .get("ids")
            .and_then(Value::as_array)
            .and_then(|a| a.iter().map(|id| id.as_str().map(str::to_owned)).collect());
        let Some(ids) = ids else {
            return Err(GatewayError::bad_request("ids is a list of ids"));
        };
        let mut removed: Vec<Value> = Vec::new();
        for schema in self.directory.all() {
            if !self
                .permissions_in(principal, Some(&schema.path))
                .contains("workbench.write")
            {
                continue;
            }
            let mut gone = with_lock(&schema.workspace, || {
                let (current, _, _) = read(&schema.path, &schema.workspace);
                let (places, _) = places(&current);
                // the deepest first: a folder removed after what it held is not removed twice
                let mut targets: Vec<(&str, &String)> = current
                    .iter()
                    .filter_map(|i| text_of(i, "id").filter(|id| ids.contains(*id)))
                    .filter_map(|id| places.get(id).map(|p| (id, p)))
                    .collect();
                targets.sort_by_key(|(_, place)| std::cmp::Reverse(place.len()));
                let mut out = Vec::new();
                for (id, place) in targets {
                    remove_path(&schema.workspace, place)?;
                    out.push(Value::from(id));
                }
                Ok(out)
            })?;
            removed.append(&mut gone);
        }
        Ok(json!({ "removed": removed }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(value: Value) -> Map<String, Value> {
        value.as_object().cloned().unwrap()
    }

    #[test]
    fn names_kinds_and_files() {
        assert_eq!(name_issue(""), Some("a name is required".into()));
        assert!(name_issue("a/b").is_some());
        assert!(name_issue(".hidden").is_some());
        assert!(name_issue(" x").is_some());
        assert_eq!(name_issue("Ventas 2026"), None);
        assert_eq!(kind_of("a.script.yaml"), Some(("query", Some("script"), "a".into())));
        assert_eq!(kind_of("Model.diagram.yaml"), Some(("diagram", None, "Model".into())));
        assert_eq!(kind_of(".query.yaml"), None);
        assert_eq!(kind_of("notes.md"), None);
        assert_eq!(
            file_name(&item(json!({ "kind": "query", "name": "a", "mode": "script" }))),
            "a.script.yaml"
        );
        assert_eq!(file_name(&item(json!({ "kind": "folder", "name": "CRM" }))), "CRM");
    }

    #[test]
    fn a_query_written_as_node_does_and_read_back() {
        let query = item(json!({
            "id": "q1", "kind": "query", "schema": "ilusor", "name": "Companies", "mode": "query",
            "query": "Companies\n\t.include(p => p.brands)\n\t.page(1, 10)", "data": "{}", "options": "{}",
            "createdAt": "2026-12-15T10:00:00.000Z", "updatedAt": "2026-12-15T10:00:00.000Z"
        }));
        let text = to_yaml(&content(&query));
        assert_eq!(
            text,
            "id: q1\nmode: query\nquery: |-\n  Companies\n  \t.include(p => p.brands)\n  \t.page(1, 10)\nscript: \"\"\ndata: \"{}\"\noptions: \"{}\"\ncreatedAt: 2026-12-15T10:00:00.000Z\nupdatedAt: 2026-12-15T10:00:00.000Z\n"
        );
        let read: Value = serde_yaml_ng::from_str(&text).unwrap();
        let back = item_of(
            "ilusor",
            "workbench/CRM/Companies.query.yaml",
            &read,
            Some("f1"),
            "v",
            "m",
        )
        .unwrap();
        assert_eq!(back["query"], query["query"]);
        assert_eq!(back["parentId"], "f1");
        assert_eq!(back["version"], "v");
    }

    #[test]
    fn a_file_without_id_is_its_place_and_data_as_yaml_is_json() {
        let read: Value = serde_yaml_ng::from_str("query: Products\ndata:\n  id: 1\n").unwrap();
        let back = item_of(
            "s",
            "workbench/a.query.yaml",
            &read,
            None,
            "v",
            "2026-01-01T00:00:00.000Z",
        )
        .unwrap();
        assert_eq!(back["id"], "file:workbench/a.query.yaml");
        assert_eq!(back["data"], "{\"id\":1}");
        assert_eq!(back["createdAt"], "2026-01-01T00:00:00.000Z");
    }

    #[test]
    fn places_folders_and_their_problems() {
        let items = vec![
            item(json!({ "id": "f", "kind": "folder", "schema": "s", "name": "CRM" })),
            item(json!({ "id": "a", "kind": "query", "schema": "s", "name": "x", "parentId": "f" })),
            item(json!({ "id": "b", "kind": "diagram", "schema": "s", "name": "x", "parentId": "f" })),
        ];
        let (places_found, issues) = places(&items);
        assert!(issues.is_empty(), "{issues:?}");
        assert_eq!(places_found["a"], "workbench/CRM/x.query.yaml");
        assert_eq!(places_found["b"], "workbench/CRM/x.diagram.yaml");
        let mut twice = items.clone();
        twice.push(item(
            json!({ "id": "c", "kind": "query", "schema": "s", "name": "X", "parentId": "f" }),
        ));
        assert_eq!(places(&twice).1.len(), 1);
        let lost = vec![item(
            json!({ "id": "a", "kind": "query", "schema": "s", "name": "x", "parentId": "nope" }),
        )];
        assert_eq!(
            places(&lost).1,
            vec!["\"x\" is in a folder that doesn't exist (nope)".to_owned()]
        );
    }

    #[test]
    fn the_version_of_the_whole_is_the_one_of_node() {
        // the hash of versionOfAll of the gateway of Node for these items
        let items = vec![item(json!({ "schema": "s", "id": "a", "version": "1", "name": "x" }))];
        let mut hash: i32 = 0;
        for unit in "s\u{0}a\u{0}1\u{0}\u{0}x".encode_utf16() {
            hash = hash.wrapping_mul(31).wrapping_add(i32::from(unit));
        }
        assert_eq!(version_of_all(&items, &[]), format!("1-{:x}", hash as u32));
    }

    #[test]
    fn save_move_and_remove_in_a_workspace() {
        let dir = std::env::temp_dir().join(format!("workbench-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join(WORKBENCH)).unwrap();
        let write = |list: &[Map<String, Value>]| {
            with_lock(&dir, || {
                for i in list {
                    let (places_found, _) = places(list);
                    let place = &places_found[text_of(i, "id").unwrap()];
                    if text_of(i, "kind") == Some("folder") {
                        write_file(&dir, &format!("{place}/{FOLDER_FILE}"), &to_yaml(&content(i)))?;
                    } else {
                        write_file(&dir, place, &to_yaml(&content(i)))?;
                    }
                }
                Ok(())
            })
            .unwrap();
        };
        let folder = item(json!({ "id": "f", "kind": "folder", "schema": "s", "name": "CRM" }));
        let query = item(
            json!({ "id": "q", "kind": "query", "schema": "s", "name": "All", "parentId": "f", "query": "Companies" }),
        );
        write(&[folder, query]);
        let (items, problems, _) = read("s", &dir);
        assert!(problems.is_empty());
        let names: Vec<_> = items
            .iter()
            .map(|i| {
                (
                    i["id"].as_str().unwrap(),
                    i["kind"].as_str().unwrap(),
                    i.get("parentId").cloned(),
                )
            })
            .collect();
        assert_eq!(names, vec![("f", "folder", None), ("q", "query", Some(json!("f")))]);
        assert!(!dir.join(LOCK).exists());
        // a file that is not YAML: a problem, not an item
        std::fs::write(dir.join("workbench/bad.query.yaml"), "query: [").unwrap();
        let (items, problems, _) = read("s", &dir);
        assert_eq!(items.len(), 2);
        assert_eq!(problems[0]["file"], "workbench/bad.query.yaml");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_copy_of_an_item_or_a_folder_is_a_problem_not_a_second_item() {
        let dir = std::env::temp_dir().join(format!("workbench-{}", uuid::Uuid::new_v4().simple()));
        let put = |file: &str, text: &str| {
            let path = dir.join(WORKBENCH).join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        // CRM renamed Backoffice in the IDE, and a seed that wrote CRM again with the same ids
        put("Backoffice/.folder.yaml", "id: f\n");
        put("Backoffice/All.query.yaml", "id: q\nquery: Companies\n");
        put("Backoffice/Other.query.yaml", "id: o\nquery: Companies\n");
        put("CRM/.folder.yaml", "id: f\n");
        put("CRM/All.query.yaml", "id: q\nquery: Companies\n");
        put("Copy.query.yaml", "id: o\nquery: Companies\n");
        let (items, problems, _) = read("s", &dir);
        let names: BTreeSet<_> = items.iter().map(|i| text_of(i, "name").unwrap_or_default()).collect();
        assert_eq!(names, BTreeSet::from(["Backoffice", "All", "Other"]), "{items:?}");
        let files: BTreeSet<_> = problems
            .iter()
            .map(|p| p["file"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(
            files,
            BTreeSet::from([
                "workbench/CRM/.folder.yaml".to_owned(),
                "workbench/Copy.query.yaml".to_owned()
            ])
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
