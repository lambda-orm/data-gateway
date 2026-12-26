//! How the workbench of a schema is kept: a file for its root, that has what is outside of any project and names the projects, and a
//! file for each project, with everything in it. As the application of the schema with its own projects.
//!
//! ```text
//! workbench/workbench.yaml        projects: [{ name, file }] and content: [...], what is in no project
//! workbench/projects/Sales.yaml   a project: id, name, description and content: [...]
//! workbench/.reports/<test>/      the reports of a performance test, a file each
//! ```
//!
//! An element of a `content` has its `type` (folder, query, diagram, panel, performanceTest), its `name` and what an item of its kind
//! has; a folder, its own `content`. Up to 9.40 there was a file by item and a directory by folder: they are still read, and
//! the first change turns them into this.
//!
//! What can't be understood (a file that isn't YAML, an element of another type, a copy) is a problem that is told, and the
//! file that has it is never written: nothing saved from the IDE loses what somebody wrote by hand.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

use serde_json::{Map, Value, json};

use super::projects::is_workspace_config_file;
use super::workbench::{
    self, FOLDER_FILE, MODIFIED, WORKBENCH, content, file_name, header, name_issue, put_content, read_file, text_of,
    to_yaml, write_file,
};
use crate::domain::error::{GatewayError, GatewayResult};

/// The file of the root
pub const ROOT_FILE: &str = "workbench.yaml";
/// Where the file of a new project goes
const PROJECTS: &str = "projects";

pub type Item = Map<String, Value>;

/// What a workspace holds
#[derive(Default)]
pub struct Found {
    pub items: Vec<Item>,
    pub problems: Vec<Value>,
    /// the file of each project, by its id, relative to workbench/
    files: BTreeMap<String, String>,
    /// the references of the root whose file can't be read: they stay
    lost: Vec<Value>,
    /// the files with something that can't be kept if they are written: relative to the workspace
    fragile: BTreeSet<String>,
    /// there is a root file
    root: bool,
    /// what is kept as before 9.41: its files
    before: Vec<String>,
    /// and its items: they aren't in the file of their project yet
    outside: BTreeSet<String>,
}

/// Reads the elements of one file
struct Reader<'a> {
    schema: &'a str,
    found: Found,
    /// where each id was seen
    ids: HashMap<String, String>,
}

impl Reader<'_> {
    fn problem(&mut self, file: &str, message: String) {
        self.found
            .problems
            .push(json!({ "schema": self.schema, "file": file, "message": message }));
    }

    /// A problem of something that would be lost if its file is written
    fn keep(&mut self, file: &str, message: String) {
        self.problem(file, message);
        self.found.fragile.insert(file.to_owned());
    }

    /// Takes an item, unless its id is another's: then one of them is a copy
    fn take(&mut self, item: Item, file: &str) -> Option<String> {
        let id = text_of(&item, "id").unwrap_or_default().to_owned();
        if let Some(first) = self.ids.get(&id) {
            let message =
                format!("the same id as one of {first} ({id}): one of them is a copy, remove it or give it another id");
            self.keep(file, message);
            return None;
        }
        self.ids.insert(id.clone(), file.to_owned());
        self.found.items.push(item);
        Some(id)
    }

    fn elements(&mut self, list: Option<&Value>, file: &str, modified: &str, parent: Option<&str>, path: &str) {
        let list = match list {
            None | Some(Value::Null) => return,
            Some(Value::Array(list)) => list,
            Some(_) => return self.keep(file, format!("the content of {path} is not a list")),
        };
        let mut names: BTreeSet<String> = BTreeSet::new();
        for element in list {
            let name = element.get("name").and_then(Value::as_str).unwrap_or_default();
            let kind = element.get("type").and_then(Value::as_str).unwrap_or_default();
            let at = format!("{path}/{name}");
            if let Some(issue) = name_issue(name) {
                self.keep(file, format!("an element of {path}: {issue}"));
                continue;
            }
            if !workbench::KINDS.contains(&kind) {
                self.keep(
                    file,
                    format!("{at}: its type is one of {}", workbench::KINDS.join(", ")),
                );
                continue;
            }
            let mut item = header(
                self.schema,
                element.get("id").and_then(Value::as_str),
                "",
                kind,
                parent,
                name,
            );
            put_content(&mut item, element, kind, None);
            item.insert(MODIFIED.into(), Value::from(modified));
            let place = file_name(&item).to_lowercase();
            if element.get("id").and_then(Value::as_str).is_none_or(str::is_empty) {
                item.insert("id".into(), Value::from(format!("file:{file}#{at}.{kind}")));
            }
            if !names.insert(place) {
                self.keep(
                    file,
                    format!("{at}: there is another {kind} of that name in the same place"),
                );
                continue;
            }
            let Some(id) = self.take(item, file) else { continue };
            if kind == "folder" {
                self.elements(element.get("content"), file, modified, Some(&id), &at);
            }
        }
    }

    fn yaml(&mut self, file: &str, text: &str) -> Option<Value> {
        match serde_yaml_ng::from_str::<Value>(text) {
            Ok(value) if value.is_object() || value.is_null() => Some(value),
            Ok(_) => {
                self.keep(file, "it is not an object".into());
                None
            }
            Err(error) => {
                let message = error.to_string();
                self.keep(file, message.lines().next().unwrap_or_default().to_owned());
                None
            }
        }
    }

    fn project(&mut self, reference: &Value, workspace: &Path) {
        let root = format!("{WORKBENCH}/{ROOT_FILE}");
        let relative = reference.get("file").and_then(Value::as_str).unwrap_or_default();
        let name = reference.get("name").and_then(Value::as_str).unwrap_or_default();
        let lost = |reader: &mut Self, file: &str, message: String| {
            reader.problem(file, message);
            reader.found.lost.push(reference.clone());
        };
        if !is_workspace_config_file(relative) {
            return lost(
                self,
                &root,
                format!("the file of the project {name} ({relative}) is not one of the workbench"),
            );
        }
        let file = format!("{WORKBENCH}/{relative}");
        let Some((text, _, modified)) = read_file(workspace, &file) else {
            return lost(self, &root, format!("the project {name}: there is no {file}"));
        };
        let Some(project) = self.yaml(&file, &text) else {
            self.found.lost.push(reference.clone());
            return;
        };
        let name = project.get("name").and_then(Value::as_str).unwrap_or(name).to_owned();
        if let Some(issue) = name_issue(&name) {
            self.found.fragile.insert(file.clone());
            return lost(self, &file, issue);
        }
        let taken = self.found.items.iter().any(|i| {
            i.get("parentId").is_none()
                && text_of(i, "kind") == Some("folder")
                && text_of(i, "name").is_some_and(|n| n.to_lowercase() == name.to_lowercase())
        });
        if taken {
            self.found.fragile.insert(file.clone());
            return lost(self, &file, format!("there is another project {name}"));
        }
        let mut item = header(
            self.schema,
            project.get("id").and_then(Value::as_str),
            &file,
            "folder",
            None,
            &name,
        );
        put_content(&mut item, &project, "folder", None);
        item.insert(MODIFIED.into(), Value::from(modified.as_str()));
        match self.take(item, &file) {
            Some(id) => {
                self.found.files.insert(id.clone(), relative.to_owned());
                self.elements(project.get("content"), &file, &modified, Some(&id), &name);
            }
            None => self.found.lost.push(reference.clone()),
        }
    }
}

/// What a workspace holds: the root, its projects, and what is still as before 9.41
pub fn read(schema: &str, workspace: &Path) -> Found {
    let mut reader = Reader {
        schema,
        found: Found::default(),
        ids: HashMap::new(),
    };
    let root = format!("{WORKBENCH}/{ROOT_FILE}");
    if let Some((text, _, modified)) = read_file(workspace, &root) {
        reader.found.root = true;
        if let Some(content) = reader.yaml(&root, &text) {
            match content.get("projects") {
                Some(Value::Array(projects)) => {
                    for project in projects {
                        reader.project(project, workspace);
                    }
                }
                None | Some(Value::Null) => {}
                Some(_) => reader.keep(&root, "projects is not a list".into()),
            }
            reader.elements(content.get("content"), &root, &modified, None, WORKBENCH);
        }
    }
    let workbench::Before { items, problems, files } = workbench::read_before(schema, workspace);
    // a folder that is there already (somebody added a file to it as before): what it has goes in the one there is
    let mut same: HashMap<String, String> = HashMap::new();
    reader.found.problems.extend(problems);
    let mut copies: BTreeSet<String> = BTreeSet::new();
    for mut item in items {
        if let Some(there) = text_of(&item, "parentId").and_then(|p| same.get(p)).cloned() {
            item.insert("parentId".into(), Value::from(there));
        }
        // what a folder that is a copy holds goes with it
        if text_of(&item, "parentId").is_some_and(|p| copies.contains(p)) {
            copies.extend(text_of(&item, "id").map(str::to_owned));
            continue;
        }
        let id = text_of(&item, "id").unwrap_or_default().to_owned();
        let place = |i: &Item| (i.get("parentId").cloned(), file_name(i).to_lowercase());
        let there = reader
            .found
            .items
            .iter()
            .find(|i| is_folder(&item) && is_folder(i) && place(i) == place(&item));
        if let Some(there) = there.and_then(|t| text_of(t, "id")).map(str::to_owned) {
            reader.found.before.extend(files.get(&id).cloned());
            same.insert(id, there);
            continue;
        }
        if reader.ids.contains_key(&id) {
            let file = files.get(&id).cloned().unwrap_or_default();
            let message = format!(
                "the same id as one of {} ({id}): one of them is a copy",
                reader.ids[&id]
            );
            reader.problem(&file, message);
            copies.insert(id);
            continue;
        }
        if let Some(file) = files.get(&id) {
            reader.found.before.push(file.clone());
        }
        reader.found.outside.insert(id.clone());
        reader.ids.insert(
            id,
            files
                .get(text_of(&item, "id").unwrap_or_default())
                .cloned()
                .unwrap_or_default(),
        );
        reader.found.items.push(item);
    }
    let mut found = reader.found;
    for item in &mut found.items {
        let version = version_of_item(item);
        item.insert("version".into(), Value::from(version));
    }
    found
}

/// The version of an item: of what it holds, wherever it is kept. Not of its dates, that a file may not say.
pub fn version_of_item(item: &Item) -> String {
    let mut content = content(item);
    content.retain(|(key, _)| key != "createdAt" && key != "updatedAt");
    super::version_of(to_yaml(&content).as_bytes())
}

/// An element as its file has it; what is as when it isn't said, without saying it
fn element(item: &Item, children: &HashMap<&str, Vec<&Item>>) -> Value {
    let mut out = Map::new();
    out.insert("type".into(), item.get("kind").cloned().unwrap_or(Value::Null));
    out.insert("name".into(), item.get("name").cloned().unwrap_or(Value::Null));
    fill(&mut out, item, children);
    Value::Object(out)
}

fn fill(out: &mut Item, item: &Item, children: &HashMap<&str, Vec<&Item>>) {
    for (key, value) in content(item) {
        let unsaid = match key.as_str() {
            "query" | "script" => value == "",
            "data" | "options" => value == "{}",
            _ => false,
        };
        if !unsaid {
            out.insert(key, value);
        }
    }
    if text_of(item, "kind") == Some("folder") {
        let inside = children.get(text_of(item, "id").unwrap_or_default());
        let list = inside.into_iter().flatten().map(|i| element(i, children)).collect();
        out.insert("content".into(), Value::Array(list));
    }
}

fn yaml_of(map: Item) -> String {
    to_yaml(&map.into_iter().collect::<Vec<_>>())
}

/// What tells whether a file has something else: its elements, in their order
fn mark(item: &Item, children: &HashMap<&str, Vec<&Item>>) -> String {
    let inside = children.get(text_of(item, "id").unwrap_or_default());
    let inside: Vec<String> = inside.into_iter().flatten().map(|i| mark(i, children)).collect();
    let text = |key| text_of(item, key).unwrap_or_default();
    json!([
        text("id"),
        text("kind"),
        text("name"),
        version_of_item(item),
        text("updatedAt"),
        inside
    ])
    .to_string()
}

/// Whether an item, or something in it, is one of these
fn has_any(item: &Item, children: &HashMap<&str, Vec<&Item>>, ids: &BTreeSet<String>) -> bool {
    let id = text_of(item, "id").unwrap_or_default();
    ids.contains(id)
        || children
            .get(id)
            .into_iter()
            .flatten()
            .any(|i| has_any(i, children, ids))
}

fn by_parent(items: &[Item]) -> HashMap<&str, Vec<&Item>> {
    let mut children: HashMap<&str, Vec<&Item>> = HashMap::new();
    for item in items {
        children
            .entry(text_of(item, "parentId").unwrap_or_default())
            .or_default()
            .push(item);
    }
    children
}

fn is_folder(item: &Item) -> bool {
    text_of(item, "kind") == Some("folder")
}

/// Leaves a workspace with these items: only the files that have something else are written, the projects first and the root, that names
/// them, after; and then what isn't of anybody goes.
pub fn write(workspace: &Path, before: &Found, next: &[Item]) -> GatewayResult<()> {
    let (old, new) = (by_parent(&before.items), by_parent(next));
    let turned = !before.root || !before.before.is_empty();
    let top = |children: &HashMap<&str, Vec<&Item>>| -> (Vec<Item>, Vec<Item>) {
        let all = children.get("").into_iter().flatten().map(|i| (*i).clone());
        all.partition(is_folder)
    };
    let ((old_projects, old_loose), (projects, loose)) = (top(&old), top(&new));
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    let mut writes: Vec<(String, String)> = Vec::new();
    for project in &projects {
        let id = text_of(project, "id").unwrap_or_default();
        let name = text_of(project, "name").unwrap_or_default();
        let known = before.files.get(id);
        let was = old_projects.iter().find(|p| text_of(p, "id") == Some(id));
        let same_name = was.is_some_and(|p| text_of(p, "name") == Some(name));
        let file = match known {
            Some(file) if same_name => file.clone(),
            _ => format!("{PROJECTS}/{name}.yaml"),
        };
        let path = format!("{WORKBENCH}/{file}");
        if known != Some(&file) {
            let mine = known.is_some_and(|k| k.to_lowercase() == file.to_lowercase());
            let another = before
                .files
                .iter()
                .any(|(i, f)| i != id && *f == file && next.iter().any(|n| text_of(n, "id") == Some(i)));
            if another || (!mine && !before.files.values().any(|f| *f == file) && workspace.join(&path).exists()) {
                return Err(GatewayError::conflict(format!(
                    "{path} already exists and is not that project (fix or rename the file)"
                )));
            }
        }
        let changed = known != Some(&file)
            || has_any(project, &new, &before.outside)
            || was.is_none_or(|p| mark(p, &old) != mark(project, &new));
        if changed {
            let mut out = Map::new();
            out.insert("name".into(), Value::from(name));
            fill(&mut out, project, &new);
            writes.push((path, yaml_of(out)));
        }
        files.insert(id.to_owned(), file);
    }
    let marks = |list: &[Item], children| list.iter().map(|i| mark(i, children)).collect::<Vec<_>>();
    let references = |list: &[Item], files: &BTreeMap<String, String>| -> Vec<Value> {
        list.iter()
            .map(|p| json!({ "name": p.get("name"), "file": files.get(text_of(p, "id").unwrap_or_default()) }))
            .collect()
    };
    let named = references(&projects, &files);
    if turned || marks(&old_loose, &old) != marks(&loose, &new) || references(&old_projects, &before.files) != named {
        let mut out = Map::new();
        out.insert(
            "projects".into(),
            Value::Array(named.into_iter().chain(before.lost.iter().cloned()).collect()),
        );
        out.insert(
            "content".into(),
            Value::Array(loose.iter().map(|i| element(i, &new)).collect()),
        );
        writes.push((format!("{WORKBENCH}/{ROOT_FILE}"), yaml_of(out)));
    }
    let gone: Vec<String> = before
        .files
        .values()
        .filter(|f| !files.values().any(|n| n.to_lowercase() == f.to_lowercase()))
        .map(|f| format!("{WORKBENCH}/{f}"))
        .collect();
    let fragile = writes
        .iter()
        .map(|(file, _)| file)
        .chain(&gone)
        .find(|f| before.fragile.contains(*f));
    if let Some(file) = fragile {
        let why = before.problems.iter().find(|p| p["file"] == file.as_str());
        let why = why.and_then(|p| p["message"].as_str()).unwrap_or_default();
        return Err(GatewayError::conflict(format!(
            "{file} has something that would be lost: fix it first ({why})"
        )));
    }
    for (file, text) in &writes {
        write_file(workspace, file, text)?;
    }
    for file in &gone {
        remove(workspace, file)?;
    }
    for file in &before.before {
        remove(workspace, file)?;
    }
    // the directories that are left empty, the deepest first; one with something else stays
    let mut dirs: BTreeSet<&str> = BTreeSet::new();
    for file in &before.before {
        let mut path = file.as_str();
        while let Some((dir, _)) = path.rsplit_once('/').filter(|(dir, _)| *dir != WORKBENCH) {
            dirs.insert(dir);
            path = dir;
        }
    }
    let mut dirs: Vec<&str> = dirs.into_iter().collect();
    dirs.sort_by_key(|d| std::cmp::Reverse(d.len()));
    for dir in dirs {
        let _ = std::fs::remove_dir(workspace.join(dir));
    }
    if !before.before.is_empty() {
        let _ = std::fs::remove_file(workspace.join(WORKBENCH).join(FOLDER_FILE));
    }
    Ok(())
}

fn remove(workspace: &Path, file: &str) -> GatewayResult<()> {
    match std::fs::remove_file(workspace.join(file)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(GatewayError::internal(format!("{file} could not be removed: {e}")))
        }
        _ => Ok(()),
    }
}

/// The root of a workbench with nothing
pub const EMPTY_ROOT: &str = "projects: []\ncontent: []\n";

#[cfg(test)]
mod tests {
    use super::*;

    struct Workspace(std::path::PathBuf);

    impl Workspace {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("workbench-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(dir.join(WORKBENCH)).unwrap();
            Self(dir)
        }

        fn put(&self, file: &str, text: &str) {
            let path = self.0.join(WORKBENCH).join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }

        fn get(&self, file: &str) -> String {
            std::fs::read_to_string(self.0.join(WORKBENCH).join(file)).unwrap()
        }

        /// Everything under workbench/
        fn files(&self) -> Vec<String> {
            fn walk(dir: &Path, base: &Path, out: &mut Vec<String>) {
                for entry in std::fs::read_dir(dir).unwrap().flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        walk(&path, base, out);
                    } else {
                        out.push(path.strip_prefix(base).unwrap().to_string_lossy().into_owned());
                    }
                }
            }
            let mut out = Vec::new();
            let base = self.0.join(WORKBENCH);
            walk(&base, &base, &mut out);
            out.sort();
            out
        }

        fn read(&self) -> Found {
            read("s", &self.0)
        }

        /// Saves what is given over what there is
        fn save(&self, items: &[Value]) -> GatewayResult<()> {
            let found = self.read();
            let mut next = found.items.clone();
            for item in items {
                let item = item.as_object().cloned().unwrap();
                match next.iter_mut().find(|n| n["id"] == item["id"]) {
                    Some(slot) => *slot = item,
                    None => next.push(item),
                }
            }
            write(&self.0, &found, &next)
        }
    }

    impl Drop for Workspace {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn sales() -> Vec<Value> {
        vec![
            json!({ "id": "p", "kind": "folder", "schema": "s", "name": "Sales", "description": "What is sold" }),
            json!({ "id": "f", "kind": "folder", "schema": "s", "name": "By year", "parentId": "p" }),
            json!({ "id": "q", "kind": "query", "schema": "s", "name": "Orders", "parentId": "f", "mode": "query", "query": "Orders\n  .page(1, 10)", "data": "{\"a\": 1}" }),
            json!({ "id": "t", "kind": "performanceTest", "schema": "s", "name": "Load", "parentId": "p", "definition": "steps:\n  - run: a\n" }),
            json!({ "id": "l", "kind": "query", "schema": "s", "name": "Loose", "mode": "script", "script": "1" }),
        ]
    }

    /// (id, name, parent, version) of everything
    fn told(found: &Found) -> BTreeSet<(String, String, String, String)> {
        let text = |i: &Item, key| text_of(i, key).unwrap_or_default().to_owned();
        let all = found.items.iter();
        all.map(|i| (text(i, "id"), text(i, "name"), text(i, "parentId"), text(i, "version")))
            .collect()
    }

    #[test]
    fn a_project_is_a_file_and_the_root_names_it() {
        let w = Workspace::new();
        w.save(&sales()).unwrap();
        assert_eq!(w.files(), ["projects/Sales.yaml", "workbench.yaml"]);
        assert_eq!(
            w.get("workbench.yaml"),
            "projects:\n  - name: Sales\n    file: projects/Sales.yaml\ncontent:\n  - type: query\n    name: Loose\n    id: l\n    mode: script\n    script: \"1\"\n"
        );
        assert_eq!(
            w.get("projects/Sales.yaml"),
            "name: Sales\nid: p\ndescription: What is sold\ncontent:\n  - type: folder\n    name: By year\n    id: f\n    content:\n      - type: query\n        name: Orders\n        id: q\n        mode: query\n        query: |-\n          Orders\n            .page(1, 10)\n        data: \"{\\\"a\\\": 1}\"\n  - type: performanceTest\n    name: Load\n    id: t\n    definition: |\n      steps:\n        - run: a\n"
        );
        let found = w.read();
        assert!(found.problems.is_empty(), "{:?}", found.problems);
        let query = found.items.iter().find(|i| i["id"] == "q").unwrap();
        assert_eq!(
            (&query["query"], &query["parentId"], &query["options"]),
            (&json!("Orders\n  .page(1, 10)"), &json!("f"), &json!("{}"))
        );
        let test = found.items.iter().find(|i| i["id"] == "t").unwrap();
        assert_eq!(test["definition"], "steps:\n  - run: a\n");
    }

    #[test]
    fn a_change_writes_only_the_file_that_has_it() {
        let w = Workspace::new();
        w.save(&sales()).unwrap();
        w.save(&[json!({ "id": "o", "kind": "folder", "schema": "s", "name": "Other" })])
            .unwrap();
        // by hand, with a comment: it stays while its project doesn't change
        let by_hand = "# mine\n".to_owned() + &w.get("projects/Sales.yaml");
        w.put("projects/Sales.yaml", &by_hand);
        w.save(&[json!({ "id": "x", "kind": "query", "schema": "s", "name": "New", "parentId": "o" })])
            .unwrap();
        assert_eq!(w.get("projects/Sales.yaml"), by_hand);
        assert!(w.get("projects/Other.yaml").contains("name: New"));
        // a project renamed is its file renamed, and what is taken out of it goes where it goes
        w.save(&[
            json!({ "id": "p", "kind": "folder", "schema": "s", "name": "Ventas" }),
            json!({ "id": "f", "kind": "folder", "schema": "s", "name": "By year", "parentId": "o" }),
        ])
        .unwrap();
        assert_eq!(
            w.files(),
            ["projects/Other.yaml", "projects/Ventas.yaml", "workbench.yaml"]
        );
        assert!(w.get("projects/Other.yaml").contains("name: Orders"));
        assert!(w.get("workbench.yaml").contains("file: projects/Ventas.yaml"));
        // and one removed, its file removed
        let found = w.read();
        let left: Vec<Item> = found
            .items
            .iter()
            .filter(|i| ["p", "l"].contains(&i["id"].as_str().unwrap()))
            .cloned()
            .collect();
        write(&w.0, &found, &left).unwrap();
        assert_eq!(w.files(), ["projects/Ventas.yaml", "workbench.yaml"]);
    }

    #[test]
    fn what_was_a_file_by_item_is_read_and_turned_by_the_first_change() {
        let w = Workspace::new();
        w.put(".folder.yaml", "");
        w.put("Sales/.folder.yaml", "id: p\ndescription: What is sold\n");
        w.put(
            "Sales/By year/Orders.query.yaml",
            "id: q\nquery: Orders\ndata:\n  a: 1\n",
        );
        w.put("Sales/notes.md", "mine");
        w.put("Loose.script.yaml", "id: l\nscript: \"1\"\n");
        w.put("Sales/bad.query.yaml", "query: [");
        let before = w.read();
        assert_eq!(before.items.len(), 4);
        assert_eq!(before.problems.len(), 1);
        w.save(&[json!({ "id": "n", "kind": "query", "schema": "s", "name": "New" })])
            .unwrap();
        // what isn't an item, and what couldn't be read, stay where they were
        assert_eq!(
            w.files(),
            [
                "Sales/bad.query.yaml",
                "Sales/notes.md",
                "projects/Sales.yaml",
                "workbench.yaml"
            ]
        );
        let after = w.read();
        assert_eq!(after.items.len(), 5);
        // with the same versions: who had read them can save them
        let (before, after) = (told(&before), told(&after));
        let folder = |t: &&(String, String, String, String)| !t.0.starts_with("file:") && !t.2.starts_with("file:");
        assert!(
            before.iter().filter(folder).all(|t| after.contains(t)),
            "{before:?} {after:?}"
        );
        assert!(after.iter().any(|t| t.1 == "Orders"));
        // a file added as before (a branch of git that didn't know) goes to its project
        w.put("Sales/Late.query.yaml", "id: late\nquery: Orders\n");
        w.save(&[json!({ "id": "n2", "kind": "query", "schema": "s", "name": "New 2" })])
            .unwrap();
        assert!(w.get("projects/Sales.yaml").contains("name: Late"));
        assert_eq!(w.files().len(), 4);
    }

    #[test]
    fn what_is_not_understood_is_told_and_never_lost() {
        let w = Workspace::new();
        w.save(&sales()).unwrap();
        w.save(&[json!({ "id": "o", "kind": "folder", "schema": "s", "name": "Other" })])
            .unwrap();
        w.put("projects/Broken.yaml", "content: [");
        w.put(
            "projects/Other.yaml",
            "id: o\nname: Other\ncontent:\n  - { type: chart, name: What }\n  - { type: query, name: Copy, id: q }\n  - { type: query, name: Hand }\n",
        );
        let root = w.get("workbench.yaml").replace(
            "content:",
            "  - { name: Broken, file: projects/Broken.yaml }\n  - { name: Gone, file: ../x.yaml }\ncontent:",
        );
        w.put("workbench.yaml", &root);
        let found = w.read();
        assert_eq!(found.problems.len(), 4, "{:?}", found.problems);
        let hand = found.items.iter().find(|i| i["name"] == "Hand").unwrap();
        assert_eq!(
            (&hand["parentId"], text_of(hand, "id").unwrap().starts_with("file:")),
            (&json!("o"), true)
        );
        // its file isn't written
        let error = w
            .save(&[json!({ "id": "y", "kind": "query", "schema": "s", "name": "Y", "parentId": "o" })])
            .unwrap_err();
        assert!(error.message.contains("projects/Other.yaml"), "{}", error.message);
        // the others are, and the references that can't be read stay
        w.save(&[json!({ "id": "z", "kind": "query", "schema": "s", "name": "Z" })])
            .unwrap();
        let root = w.get("workbench.yaml");
        assert!(root.contains("projects/Broken.yaml") && root.contains("../x.yaml") && root.contains("name: Z"));
        assert_eq!(w.get("projects/Broken.yaml"), "content: [");
        // nor is a file that is there and isn't of the workbench
        w.put("projects/Mine.yaml", "a: 1\n");
        let error = w
            .save(&[json!({ "id": "m", "kind": "folder", "schema": "s", "name": "Mine" })])
            .unwrap_err();
        assert!(error.message.contains("already exists"), "{}", error.message);
    }
}
