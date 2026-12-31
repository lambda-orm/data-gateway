//! The administration of the workspaces over REST, under `{basePath}/admin` of management (orig:
//! `application/admin/adminService.ts`, `application/auth/accessAdmin.ts`). What the IDE needs to connect and to edit a
//! schema: what a credential may do, its roles, the workspaces, the `lambdaORM.yaml` (read, validated and written with
//! its version, or one element at a time), the files of `data/` and `src/`, the variables of the `.env`, the workspaces
//! created and removed. The rest answers 501
//! (docs/pending/DATA_GATEWAY.md).

mod code;
mod config_files;
mod config_start;
pub(crate) mod connections;
mod elements;
mod history;
mod known_schemas;
mod openapi;
mod projects;
mod repository;
mod routing;
pub mod settings;
mod source_import;
mod source_removal;
mod view_files;
mod workbench;
mod workbench_files;
mod workbench_reports;
mod workspaces;

pub use code::{Built, BuiltFile};
pub use config_files::{CONFIG_FILE, Files as ConfigFiles, INDEX_FILE, index_of, is_configuration_path, recognized};
pub use config_start::{load_from_repository, open_vault};
pub use history::ulid as history_id;
pub(crate) use repository::variable_of;
pub use workspaces::{EMPTY_SCHEMA, SchemaMaker, Workspaces};

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::future::BoxFuture;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::Mutex;

use super::catalog::Catalog;
use super::schemas::{Directory, SCHEMA_FILE, ServedSchema, iso_of_ms};
use crate::domain::auth::{
    Principal, SECTION_PERMISSIONS, expand_actions, gateway_actions, is_admin_role, is_wildcard, schema_actions,
    with_implied,
};
use crate::domain::config::AdminConfig;
use crate::domain::error::{GatewayError, GatewayResult};

/// The version of a file: the first 32 hex digits of its sha256
pub fn version_of(content: &[u8]) -> String {
    let digest = Sha256::digest(content);
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// The most the state of the UI of a credential takes, as JSON
const UI_STATE_MAX_BYTES: usize = 2 * 1024 * 1024;

/// Where the state of the UI of each credential is kept: its value and when it was written
pub trait UiStateStore: Send + Sync {
    fn read<'a>(&'a self, credential: &'a str) -> BoxFuture<'a, GatewayResult<Option<(Value, String)>>>;
    fn write<'a>(&'a self, credential: &'a str, state: &'a Value, at: &'a str) -> BoxFuture<'a, GatewayResult<()>>;
    fn remove<'a>(&'a self, credential: &'a str) -> BoxFuture<'a, GatewayResult<()>>;
}

/// The state of the UI in memory: a restart forgets it, another replica doesn't see it
#[derive(Default)]
pub struct MemoryUiStates(std::sync::Mutex<BTreeMap<String, (Value, String)>>);

impl UiStateStore for MemoryUiStates {
    fn read<'a>(&'a self, credential: &'a str) -> BoxFuture<'a, GatewayResult<Option<(Value, String)>>> {
        Box::pin(async move { Ok(self.0.lock().expect("ui").get(credential).cloned()) })
    }
    fn write<'a>(&'a self, credential: &'a str, state: &'a Value, at: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.0
                .lock()
                .expect("ui")
                .insert(credential.to_owned(), (state.clone(), at.to_owned()));
            Ok(())
        })
    }
    fn remove<'a>(&'a self, credential: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.0.lock().expect("ui").remove(credential);
            Ok(())
        })
    }
}

pub struct AdminService {
    pub directory: Arc<Directory>,
    pub catalog: Arc<Catalog>,
    pub config: AdminConfig,
    /// writes of a workspace, one at a time
    lock: Mutex<()>,
    /// the state of the UI of each credential (its tabs), in memory
    /// the state of the UI of each credential (its tabs with their drafts): in the state of the gateway, else in memory
    ui: Arc<dyn UiStateStore>,
    access: Option<Arc<super::access::AccessAdmin>>,
    /// where new workspaces go (orm.workspacePath)
    workspaces: Option<Workspaces>,
    /// the configuration of the gateway, its storages and its repository (docs/SETTINGS.md)
    settings: Option<settings::SettingsFile>,
    /// who created each workspace here: the sections of its schema are theirs until a restart (then a role of the
    /// configuration, `<route>.default.owner`, gives them; persisting it is the administration of roles, pending)
    created: std::sync::Mutex<BTreeMap<String, String>>,
}

impl std::fmt::Debug for AdminService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AdminService").finish_non_exhaustive()
    }
}

fn camel(permission: &str) -> String {
    // config.read → configRead, sourceCode.write → sourceCodeWrite
    match permission.split_once('.') {
        Some((a, b)) => {
            let mut chars = b.chars();
            format!(
                "{a}{}{}",
                chars.next().map(|c| c.to_ascii_uppercase()).unwrap_or_default(),
                chars.as_str()
            )
        }
        None => permission.to_owned(),
    }
}

pub(crate) fn modified_of(meta: &std::fs::Metadata) -> String {
    let ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64);
    iso_of_ms(ms)
}

/// The names of the variables a text uses (`${NAME}`, `$NAME`)
pub fn variables_of(text: &str) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'$' {
            let (start, braced) = if bytes.get(i + 1) == Some(&b'{') {
                (i + 2, true)
            } else {
                (i + 1, false)
            };
            let end = bytes[start..]
                .iter()
                .position(|c| !(c.is_ascii_alphanumeric() || *c == b'_'))
                .map_or(bytes.len(), |p| start + p);
            if end > start && !bytes[start].is_ascii_digit() && (!braced || bytes.get(end) == Some(&b'}')) {
                out.insert(text[start..end].to_owned());
            }
            i = end.max(i + 1);
        } else {
            i += 1;
        }
    }
    out
}

/// The names a .env defines
fn dot_env_names(text: &str) -> Vec<String> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            let line = line.strip_prefix("export ").unwrap_or(line);
            if line.starts_with('#') {
                return None;
            }
            let (name, _) = line.split_once('=')?;
            let name = name.trim();
            (!name.is_empty()).then(|| name.to_owned())
        })
        .collect()
}

impl AdminService {
    pub fn new(directory: Arc<Directory>, catalog: Arc<Catalog>, config: AdminConfig) -> Self {
        AdminService {
            directory,
            catalog,
            config,
            lock: Mutex::new(()),
            ui: Arc::new(MemoryUiStates::default()),
            access: None,
            workspaces: None,
            settings: None,
            created: std::sync::Mutex::new(BTreeMap::new()),
        }
    }

    fn schema(&self, path: &str) -> GatewayResult<Arc<ServedSchema>> {
        self.directory.find(path).ok_or_else(|| {
            GatewayError::not_found(format!("no schema \"{}\"", if path.is_empty() { "/" } else { path }))
        })
    }

    /// What a principal may do in a schema (none: anywhere): its actions of the administration, and those of its roles
    /// there
    pub fn permissions_in(&self, principal: &Principal, path: Option<&str>) -> BTreeSet<String> {
        let mut out: BTreeSet<String> = principal.permissions.clone();
        let anonymous = principal.roles.is_none();
        let schemas: Vec<Arc<ServedSchema>> = match path {
            Some(p) => self.directory.find(p).into_iter().collect(),
            None => self.directory.all(),
        };
        let created = self.created.lock().expect("created").clone();
        for schema in schemas {
            if !anonymous && created.get(&schema.path) == Some(&principal.name) {
                out.extend(SECTION_PERMISSIONS.iter().map(|p| (*p).to_owned()));
            }
            let views = schema
                .orm()
                .map(|o| o.state().get_schema_view_roles())
                .unwrap_or_default();
            let grants = self
                .catalog
                .grants_of(principal, &schema.path, schema.settings.view.as_deref(), &views);
            if !grants.is_empty() && !anonymous {
                out.insert("read".into());
            }
            for grant in grants {
                out.extend(with_implied(&grant.actions));
            }
        }
        if anonymous && self.config.allow_anonymous {
            out.extend(SECTION_PERMISSIONS.iter().map(|p| (*p).to_owned()));
            out.extend(["schema.admin", "workbench.write"].map(str::to_owned));
        }
        out
    }

    fn require(&self, principal: &Principal, permission: &str, path: &str) -> GatewayResult<()> {
        if self.permissions_in(principal, Some(path)).contains(permission) {
            Ok(())
        } else {
            Err(GatewayError::lacks(&principal.name, permission))
        }
    }

    fn require_any(&self, principal: &Principal, permissions: &[&str], path: Option<&str>) -> GatewayResult<()> {
        let has = self.permissions_in(principal, path);
        if permissions.iter().any(|p| has.contains(*p)) {
            Ok(())
        } else {
            Err(GatewayError::lacks(&principal.name, permissions[0]))
        }
    }

    /// What the credential may do here: the UI shows the actions with it
    pub fn can(&self, principal: &Principal, path: Option<&str>) -> Value {
        let has = self.permissions_in(principal, path);
        let mut out = Map::new();
        for p in SECTION_PERMISSIONS {
            out.insert(camel(p), Value::Bool(has.contains(*p)));
        }
        out.insert(
            "schemaRead".into(),
            Value::Bool(
                SECTION_PERMISSIONS
                    .iter()
                    .any(|p| p.ends_with(".read") && has.contains(*p)),
            ),
        );
        out.insert(
            "schemaAdmin".into(),
            Value::Bool(has.contains("schema.admin") && (path.is_some() || self.workspaces.is_some())),
        );
        out.insert(
            "workbenchRead".into(),
            Value::Bool(has.contains("read") || has.contains("workbench.write")),
        );
        out.insert("workbenchWrite".into(), Value::Bool(has.contains("workbench.write")));
        Value::Object(out)
    }

    /// Who asks and what its roles give it, by schema
    pub fn me(&self, principal: &Principal) -> Value {
        let mut admin = Vec::new();
        let mut schemas: BTreeMap<String, Vec<Value>> = BTreeMap::new();
        for name in principal.roles.iter().flatten() {
            if is_admin_role(name) {
                admin.push(match self.catalog.admin_role(name) {
                    Some(role) => json!({ "name": name, "actions": expand_actions(&role.actions, &gateway_actions()) }),
                    None => json!({ "name": name, "actions": [], "unknown": true }),
                });
                continue;
            }
            let split = self.catalog.split(name);
            let role = if split.as_ref().is_some_and(|(_, local)| is_wildcard(local)) {
                Some(crate::domain::config::RoleConfig::default())
            } else {
                self.catalog.schema_role(name)
            };
            match (split, role) {
                (Some((schema, local)), Some(role)) => {
                    let mut item = json!({ "name": local, "stages": role.stages, "actions": expand_actions(&role.actions, &schema_actions()) });
                    crate::domain::auth::RoleLimits::of(&role).write(&mut item);
                    schemas.entry(schema).or_default().push(item);
                }
                _ => admin.push(json!({ "name": name, "actions": [], "unknown": true })),
            }
        }
        let full = |v: &Value| match v["name"].as_str() {
            Some("default") => "default.owner".to_owned(),
            Some(n) => n.to_owned(),
            None => String::new(),
        };
        let schemas: Vec<Value> = schemas
            .into_iter()
            .map(|(path, mut roles)| {
                roles.sort_by_key(full);
                json!({ "path": path, "roles": roles })
            })
            .collect();
        let mut out =
            json!({ "name": principal.name, "permissions": principal.permissions, "roles": admin, "schemas": schemas });
        if let Some(via) = &principal.via {
            out["via"] = Value::from(via.as_str());
        }
        if let Some(context) = &principal.context {
            out["context"] = Value::Object(context.clone());
        }
        out
    }

    /// The workspaces of the schemas where its roles read the schema, with the version of their lambdaORM.yaml
    pub fn workspaces(&self, principal: &Principal) -> GatewayResult<Value> {
        let reads: Vec<&str> = SECTION_PERMISSIONS
            .iter()
            .filter(|p| p.ends_with(".read"))
            .copied()
            .collect();
        self.require_any(principal, &reads, None)?;
        let mut out = Vec::new();
        for schema in &self.directory.all() {
            let has = self.permissions_in(principal, Some(&schema.path));
            if !reads.iter().any(|p| has.contains(*p)) {
                continue;
            }
            let mut state = serde_json::to_value(schema.state()).unwrap_or_default();
            if let Ok(content) = std::fs::read(schema.workspace.join(SCHEMA_FILE)) {
                state["version"] = Value::from(version_of(&content));
            }
            out.push(state);
        }
        Ok(Value::Array(out))
    }

    /// What it can see of the lambdaORM.yaml: all with config.read, else the sections it reads. `complete`: with its
    /// views as they are in their files (to read the model or patch it, not to write the text back)
    pub fn read_schema(&self, principal: &Principal, path: &str, complete: bool) -> GatewayResult<(String, String)> {
        let reads: Vec<&str> = SECTION_PERMISSIONS
            .iter()
            .filter(|p| p.ends_with(".read"))
            .copied()
            .collect();
        self.require_any(principal, &reads, Some(path))?;
        let schema = self.schema(path)?;
        let content = std::fs::read(schema.workspace.join(SCHEMA_FILE))
            .map_err(|_| GatewayError::not_found(format!("schema \"{path}\" has no {SCHEMA_FILE}")))?;
        let version = version_of(&content);
        let mut text = String::from_utf8_lossy(&content).into_owned();
        let has = self.permissions_in(principal, Some(path));
        if complete
            && let Ok(written) = Self::parsed(&text)
            && !view_files::view_files(&written).is_empty()
        {
            let whole = view_files::with_views(written, &schema.workspace);
            text = serde_yaml_ng::to_string(&whole).unwrap_or(text);
        }
        if has.contains("config.read") {
            return Ok((text, version));
        }
        let doc: serde_yaml_ng::Value = serde_yaml_ng::from_str(&text).unwrap_or(serde_yaml_ng::Value::Null);
        let mut shown = serde_yaml_ng::Mapping::new();
        for section in ["domain", "infrastructure", "application"] {
            if has.contains(&format!("{section}.read"))
                && let Some(value) = doc.get(section)
            {
                shown.insert(serde_yaml_ng::Value::from(section), value.clone());
            }
        }
        let text = if shown.is_empty() {
            "{}\n".to_owned()
        } else {
            serde_yaml_ng::to_string(&shown).unwrap_or_default()
        };
        Ok((text, version))
    }

    /// The issues of a lambdaORM.yaml: YAML, and the shape of a schema
    pub fn issues(text: &str) -> Vec<Value> {
        match serde_yaml_ng::from_str::<serde_yaml_ng::Value>(text) {
            Err(e) => {
                let mut issue = json!({ "severity": "error", "message": e.to_string() });
                if let Some(location) = e.location() {
                    issue["line"] = Value::from(location.line());
                    issue["column"] = Value::from(location.column());
                }
                vec![issue]
            }
            // as λORM reads it (from the text: a plain scalar is also a string)
            Ok(_) => match serde_yaml_ng::from_str::<lambdaorm_base::Schema>(text) {
                Ok(_) => view_files::file_issues(&serde_yaml_ng::from_str(text).unwrap_or(Value::Null)),
                Err(e) => vec![json!({ "severity": "error", "message": e.to_string() })],
            },
        }
    }

    pub fn validate(&self, principal: &Principal, text: Option<&str>) -> GatewayResult<Value> {
        self.require_any(principal, &["config.read"], None)?;
        let text = text.ok_or_else(|| GatewayError::bad_request("text is required (the lambdaORM.yaml)"))?;
        let issues = Self::issues(text);
        Ok(json!({ "valid": issues.is_empty(), "issues": issues }))
    }

    fn invalid(issues: &[Value]) -> GatewayError {
        let messages: Vec<String> = issues
            .iter()
            .map(|i| match i["line"].as_u64() {
                Some(line) => format!("line {line}: {}", i["message"].as_str().unwrap_or_default()),
                None => i["message"].as_str().unwrap_or_default().to_owned(),
            })
            .collect();
        GatewayError::new(
            422,
            "SchemaValidationError",
            format!("the schema is not valid: {}", messages.join("; ")),
        )
        .with_details(json!({ "issues": issues }))
    }

    /// Writes the lambdaORM.yaml if it is the version read (If-Match) and the schema loads with it; else it stays as
    /// it was. The schema serves the new version once it is written.
    pub async fn write_schema(
        &self,
        principal: &Principal,
        path: &str,
        text: Option<&str>,
        if_match: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(principal, "config.write", path)?;
        let text = text.ok_or_else(|| GatewayError::bad_request("text is required (the lambdaORM.yaml)"))?;
        let if_match = if_match.filter(|v| !v.is_empty()).ok_or_else(|| {
            GatewayError::new(
                428,
                "PreconditionRequiredError",
                "say which version it changes: If-Match with the version read",
            )
        })?;
        if text.len() > self.config.max_file_bytes {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                format!(
                    "the file is larger than admin.maxFileBytes ({})",
                    self.config.max_file_bytes
                ),
            ));
        }
        let issues = Self::issues(text);
        if !issues.is_empty() {
            return Err(Self::invalid(&issues));
        }
        let schema = self.schema(path)?;
        let file = schema.workspace.join(SCHEMA_FILE);
        let _guard = self.lock.lock().await;
        let before = std::fs::read(&file)
            .map_err(|_| GatewayError::not_found(format!("schema \"{path}\" has no {SCHEMA_FILE}")))?;
        let current = version_of(&before);
        if current != if_match {
            return Err(GatewayError::new(
                412,
                "PreconditionFailedError",
                format!("{SCHEMA_FILE} of \"{path}\" changed since it was read"),
            )
            .with_details(json!({ "version": current, "text": String::from_utf8_lossy(&before) })));
        }
        write_atomic(&file, text.as_bytes())?;
        if let Err(error) = schema.load().await {
            // the schema doesn't start with it: put back what there was
            write_atomic(&file, &before)?;
            let _ = schema.load().await;
            return Err(Self::invalid(&[
                json!({ "severity": "error", "message": error.message }),
            ]));
        }
        let after = version_of(text.as_bytes());
        self.changed(
            principal,
            &schema,
            json!({
                "kind": "schema.write",
                "diff": history::diff_of(&String::from_utf8_lossy(&before), text),
                "version": { "before": history::short(if_match), "after": history::short(&after) }
            }),
            Some(&history::short(&after)),
        );
        schema.workspace_changed("schema", &[SCHEMA_FILE.to_owned()]);
        tracing_info(&format!(
            "admin: \"{}\" wrote {}/{SCHEMA_FILE}",
            principal.name,
            schema.label()
        ));
        Ok(json!({ "version": version_of(text.as_bytes()), "issues": [] }))
    }

    /// Where the data, the code and the model are (infrastructure.paths)
    fn roots(workspace: &Path) -> (String, String, String) {
        let text = std::fs::read_to_string(workspace.join(SCHEMA_FILE)).unwrap_or_default();
        let doc: serde_yaml_ng::Value = serde_yaml_ng::from_str(&text).unwrap_or(serde_yaml_ng::Value::Null);
        let paths = doc.get("infrastructure").and_then(|i| i.get("paths"));
        let clean = |key: &str, fallback: &str| {
            paths
                .and_then(|p| p.get(key))
                .and_then(serde_yaml_ng::Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(fallback)
                .trim_start_matches("./")
                .trim_matches('/')
                .to_owned()
        };
        let src = clean("src", "src");
        let domain = clean("domain", "domain");
        (clean("data", "data"), src.clone(), format!("{src}/{domain}"))
    }

    /// A path a person may read: inside data/ or src/, never the .env, the state of λORM or a hidden file
    fn readable(workspace: &Path, path: Option<&str>) -> GatewayResult<String> {
        let path = path
            .filter(|p| !p.trim().is_empty())
            .ok_or_else(|| GatewayError::bad_request("path is required (data/… or src/…)"))?;
        let relative = path.replace('\\', "/").trim_start_matches('/').to_owned();
        if relative.split('/').any(|p| p == ".." || p.starts_with('.')) {
            return Err(GatewayError::bad_request(format!(
                "\"{path}\" is not a file that can be read"
            )));
        }
        let (data, src, _) = Self::roots(workspace);
        let inside = |root: &str| relative == root || relative.starts_with(&format!("{root}/"));
        if !inside(&data) && !inside(&src) {
            return Err(GatewayError::forbidden(format!(
                "only the files of {data}/ and {src}/ can be read here"
            )));
        }
        Ok(relative)
    }

    fn require_file(&self, principal: &Principal, path: &str, workspace: &Path, relative: &str) -> GatewayResult<()> {
        let (_, src, _) = Self::roots(workspace);
        let in_src = relative == src || relative.starts_with(&format!("{src}/"));
        self.require(principal, if in_src { "sourceCode.read" } else { "state.read" }, path)
    }

    /// The files under a folder of data/ or src/ (recursive), and where the data, code and model folders are
    pub fn files(&self, principal: &Principal, path: &str, dir: Option<&str>) -> GatewayResult<Value> {
        self.require_any(principal, &["state.read", "sourceCode.read"], Some(path))?;
        let schema = self.schema(path)?;
        let (data, src, model) = Self::roots(&schema.workspace);
        let folder = Self::readable(&schema.workspace, Some(dir.unwrap_or(&data)))?;
        self.require_file(principal, path, &schema.workspace, &folder)?;
        let mut files = Vec::new();
        walk(&schema.workspace.join(&folder), &folder, &mut files);
        Ok(json!({ "roots": { "data": data, "src": src, "model": model }, "files": files }))
    }

    pub fn file_content(&self, principal: &Principal, path: &str, file: Option<&str>) -> GatewayResult<Value> {
        self.require_any(principal, &["state.read", "sourceCode.read"], Some(path))?;
        let schema = self.schema(path)?;
        let relative = Self::readable(&schema.workspace, file)?;
        self.require_file(principal, path, &schema.workspace, &relative)?;
        let full = schema.workspace.join(&relative);
        let content = std::fs::read(&full)
            .map_err(|_| GatewayError::not_found(format!("{relative} is not a file of \"{}\"", schema.label())))?;
        if content.len() > self.config.max_file_bytes {
            return Err(GatewayError::new(
                413,
                "PayloadTooLargeError",
                format!("{relative} is larger than admin.maxFileBytes: download it from the volume"),
            ));
        }
        let modified = std::fs::metadata(&full).map(|m| modified_of(&m)).unwrap_or_default();
        Ok(
            json!({ "path": relative, "text": String::from_utf8_lossy(&content), "version": version_of(&content), "modified": modified }),
        )
    }

    /// The variables of a workspace: the ones its lambdaORM.yaml names and the ones its .env defines, never a value
    pub fn variables(&self, principal: &Principal, path: &str) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.read", path)?;
        let schema = self.schema(path)?;
        let text = std::fs::read_to_string(schema.workspace.join(SCHEMA_FILE)).unwrap_or_default();
        let env = std::fs::read_to_string(schema.workspace.join(".env")).unwrap_or_default();
        let doc: serde_yaml_ng::Value = serde_yaml_ng::from_str(&text).unwrap_or(serde_yaml_ng::Value::Null);
        // by variable, the sources that use it
        let mut used: BTreeMap<String, Vec<String>> = BTreeMap::new();
        let in_views = view_files::view_files(&serde_yaml_ng::from_str(&text).unwrap_or(Value::Null))
            .into_iter()
            .filter_map(|file| std::fs::read_to_string(schema.workspace.join(file)).ok())
            .collect::<String>();
        for name in variables_of(&text).into_iter().chain(variables_of(&in_views)) {
            used.entry(name).or_default();
        }
        let sources = doc
            .get("infrastructure")
            .and_then(|i| i.get("sources"))
            .and_then(serde_yaml_ng::Value::as_sequence);
        for source in sources.into_iter().flatten() {
            let name = source
                .get("name")
                .and_then(serde_yaml_ng::Value::as_str)
                .unwrap_or_default();
            // its connection, and where its backups go
            let texts = ["connection", "backup"]
                .into_iter()
                .filter_map(|key| serde_yaml_ng::to_string(source.get(key)?).ok());
            for variable in texts.flat_map(|text| variables_of(&text)).collect::<BTreeSet<_>>() {
                used.entry(variable).or_default().push(name.to_owned());
            }
        }
        // the ones the deployment gives win, and are not changed here
        let given = schema.settings.environment.secrets();
        let mut defined: BTreeSet<String> = dot_env_names(&env).into_iter().collect();
        defined.extend(given.keys().filter(|name| used.contains_key(*name)).cloned());
        let names: BTreeSet<&String> = used.keys().chain(defined.iter()).collect();
        let variables: Vec<Value> = names
            .into_iter()
            .map(|name| {
                json!({
                    "name": name,
                    "defined": defined.contains(name),
                    "usedBy": used.get(name).cloned().unwrap_or_default(),
                    "used": used.contains_key(name),
                    "given": given.contains_key(name)
                })
            })
            .collect();
        Ok(json!({ "variables": variables }))
    }

    /// The users and the roles kept in the state of the gateway (GET|PUT /admin/users, /admin/roles…)
    pub fn with_access(mut self, access: Arc<super::access::AccessAdmin>) -> Self {
        self.access = Some(access);
        self
    }

    /// The administration of the users and the roles: 501 without a state of the gateway (no management)
    pub fn access(&self) -> GatewayResult<&Arc<super::access::AccessAdmin>> {
        self.access
            .as_ref()
            .ok_or_else(|| GatewayError::not_implemented("the users and the roles (no state of the gateway)"))
    }

    /// What each schema has, for a user or a role of it: its roles of λORM (`view.role`, a view without roles, and
    /// default), its stages and its entities (not the abstract ones)
    pub fn scopes(&self, principal: &Principal) -> GatewayResult<Vec<Value>> {
        self.access()?.require(principal)?;
        let names = |list: Option<&Value>| -> Vec<String> {
            list.and_then(Value::as_array)
                .map(|l| {
                    l.iter()
                        .filter_map(|x| x.get("name").and_then(Value::as_str))
                        .filter(|n| !n.is_empty())
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default()
        };
        Ok(self
            .directory
            .all()
            .iter()
            .map(|schema| {
                let doc = Self::complete_schema(schema, &schema.path).unwrap_or(Value::Null);
                let mut roles = vec!["default".to_owned()];
                for view in doc.pointer("/infrastructure/views").and_then(Value::as_array).into_iter().flatten() {
                    let Some(name) = view.get("name").and_then(Value::as_str).filter(|n| !n.is_empty() && *n != "default") else { continue };
                    let own = names(view.get("roles"));
                    if own.is_empty() {
                        roles.push(name.to_owned());
                    } else {
                        roles.extend(own.into_iter().map(|r| format!("{name}.{r}")));
                    }
                }
                let entities: Vec<String> = doc
                    .pointer("/domain/entities")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter(|e| e.get("abstract").and_then(Value::as_bool) != Some(true))
                    .filter_map(|e| e.get("name").and_then(Value::as_str).map(str::to_owned))
                    .collect();
                json!({ "path": schema.path, "roles": roles, "stages": names(doc.pointer("/infrastructure/stages")), "entities": entities })
            })
            .collect())
    }

    /// Where the state of the UI of each credential is kept (the state of the gateway: it survives a restart and every
    /// replica sees it)
    pub fn with_ui_states(mut self, store: Arc<dyn UiStateStore>) -> Self {
        self.ui = store;
        self
    }

    /// The state of the UI of a credential (its tabs with their drafts)
    pub async fn session(&self, principal: &Principal) -> GatewayResult<Value> {
        Ok(match self.ui.read(&principal.name).await? {
            Some((state, at)) => json!({ "state": state, "updatedAt": at }),
            None => json!({ "state": null }),
        })
    }

    pub async fn save_session(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        let at = super::schemas::now_iso();
        let state = body.get("state").cloned().unwrap_or(Value::Null);
        match state {
            Value::Null => self.ui.remove(&principal.name).await?,
            Value::Object(_) => {
                if state.to_string().len() > UI_STATE_MAX_BYTES {
                    return Err(GatewayError::new(
                        413,
                        "PayloadTooLarge",
                        format!("the state of the UI is at most {UI_STATE_MAX_BYTES} bytes"),
                    ));
                }
                self.ui.write(&principal.name, &state, &at).await?;
            }
            _ => {
                return Err(GatewayError::bad_request(
                    "state is an object (what the UI keeps), or null to forget it",
                ));
            }
        }
        Ok(json!({ "updatedAt": at }))
    }
}

/// What each kind of expression of a schema has to work with: a condition of a source of a stage
fn expression_contexts() -> Value {
    json!({ "stageSource": [
        { "name": "entity", "type": "string", "description": "the entity of the sentence (Products)" },
        { "name": "action", "type": "string", "description": "select, insert, update, delete, bulkInsert, merge, createEntity, dropEntity…" },
        { "name": "category", "type": "string", "description": "select, insert, upsert, update, delete, truncate, create, add, alter or drop" },
        { "name": "type", "type": "string", "description": "dql, dml, ddl or metadata" },
        { "name": "read", "type": "boolean", "description": "a select" },
        { "name": "write", "type": "boolean", "description": "not a select" },
        { "name": "dml", "type": "boolean", "description": "a sentence of data (dml or dql)" },
        { "name": "ddl", "type": "boolean", "description": "a sentence of structure (push, drop)" },
        { "name": "procedure", "type": "string", "description": "the procedure or function called (action: call)" }
    ] })
}

fn expressions() -> &'static expr3::Expressions {
    static EXPRESSIONS: std::sync::OnceLock<expr3::Expressions> = std::sync::OnceLock::new();
    EXPRESSIONS.get_or_init(expr3::Expressions::new)
}

fn sign(name: &str, meta: &expr3::FunctionMeta) -> Value {
    let params: Vec<Value> = meta
        .params
        .iter()
        .map(|p| {
            let mut v = json!({ "name": p.name, "type": p.ty.clone().unwrap_or_else(|| "any".into()) });
            if p.multiple {
                v["multiple"] = Value::Bool(true);
            }
            v
        })
        .collect();
    let mut out = json!({ "name": name, "params": params, "returnType": &*meta.return_type });
    if !meta.description.is_empty() {
        out["description"] = Value::from(meta.description.as_str());
    }
    out
}

impl AdminService {
    /// The language of the expressions (3xpr in Rust): its functions, operators and constants, and the contexts
    pub fn expression_language(&self, principal: &Principal) -> GatewayResult<Value> {
        let reads: Vec<&str> = SECTION_PERMISSIONS
            .iter()
            .filter(|p| p.ends_with(".read"))
            .copied()
            .collect();
        self.require_any(principal, &reads, None)?;
        let model = expressions().model();
        let mut functions: Vec<Value> = model.functions().iter().map(|(n, m)| sign(n, m)).collect();
        functions.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
        let operators: Vec<Value> = model.operators().iter().map(|(n, m)| sign(n, m)).collect();
        let constants: Vec<&str> = model.constants().map(|(n, _)| &**n).collect();
        Ok(
            json!({ "functions": functions, "operators": operators, "constants": constants, "contexts": expression_contexts() }),
        )
    }

    /// Whether an expression is right: it parses, and uses only the variables of its context
    pub fn check_expression(&self, principal: &Principal, body: &Value) -> GatewayResult<Value> {
        let reads: Vec<&str> = SECTION_PERMISSIONS
            .iter()
            .filter(|p| p.ends_with(".read"))
            .copied()
            .collect();
        self.require_any(principal, &reads, None)?;
        let expression = body
            .get("expression")
            .and_then(Value::as_str)
            .ok_or_else(|| GatewayError::bad_request("expression is required"))?;
        let context = body.get("context").and_then(Value::as_str).unwrap_or("stageSource");
        let contexts = expression_contexts();
        let Some(variables) = contexts.get(context).and_then(Value::as_array) else {
            return Err(GatewayError::bad_request("context is one of stageSource"));
        };
        if expression.trim().is_empty() {
            return Ok(json!({ "valid": true, "variables": [], "unknown": [] }));
        }
        match expressions().parameters(expression) {
            Ok(parameters) => {
                let known: BTreeSet<&str> = variables.iter().filter_map(|v| v["name"].as_str()).collect();
                let used: Vec<String> = parameters.into_iter().map(|p| p.name).collect();
                let unknown: Vec<&String> = used.iter().filter(|v| !known.contains(v.as_str())).collect();
                Ok(json!({ "valid": unknown.is_empty(), "variables": used, "unknown": unknown }))
            }
            Err(error) => Ok(json!({ "valid": false, "error": error.to_string(), "variables": [], "unknown": [] })),
        }
    }
}

fn walk(folder: &Path, relative: &str, out: &mut Vec<Value>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(std::fs::DirEntry::file_name);
    for entry in entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let rel = format!("{relative}/{name}");
        out.push(json!({ "path": rel, "dir": meta.is_dir(), "modified": modified_of(&meta) }));
        if meta.is_dir() {
            walk(&entry.path(), &rel, out);
        }
    }
}

/// Written to a temporary file next to it and renamed: a reader never sees half of it
fn write_atomic(file: &Path, content: &[u8]) -> GatewayResult<()> {
    let temp: PathBuf = file.with_extension(format!("tmp-{}", uuid::Uuid::new_v4().simple()));
    std::fs::write(&temp, content)
        .and_then(|()| std::fs::rename(&temp, file))
        .map_err(|e| GatewayError::internal(format!("{} could not be written: {e}", file.display())))
}

/// A moment as a name of a file: 2026-12-10T12-30-00-000Z
fn now_stamp() -> String {
    super::schemas::now_iso().replace([':', '.'], "-")
}

pub(crate) fn tracing_info(message: &str) {
    crate::infrastructure::log::info(message);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn variables_and_env() {
        let used = variables_of("url: ${NORTHWIND_DB}\nother: $USER_1 and $5 ${BAD");
        assert_eq!(
            used.into_iter().collect::<Vec<_>>(),
            vec!["NORTHWIND_DB".to_owned(), "USER_1".to_owned()]
        );
        assert_eq!(
            dot_env_names("# c\nA=1\nexport B = 2\n\n"),
            vec!["A".to_owned(), "B".to_owned()]
        );
        assert_eq!(camel("sourceCode.write"), "sourceCodeWrite");
        assert_eq!(version_of(b"x").len(), 32);
    }
}
