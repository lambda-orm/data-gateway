//! The schemas of the configuration (orig: `domain/runtime/schemas.ts`, `infrastructure/output/discovery`): every folder
//! with a `lambdaORM.yaml` under `orm.workspacePath` (its route, its path relative to it), plus those of `orm.schemas`
//! with a workspace; an entry without one adjusts a discovered schema.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::application::schemas::{SCHEMA_FILE, SchemaSettings};
use crate::domain::config::{Config, SchemaConfig, ScriptsConfig, ToolFilter};

/// A schema to serve: its route, its workspace and what it overrides
#[derive(Clone, Debug)]
pub struct SchemaDescriptor {
    pub path: String,
    pub workspace: PathBuf,
    pub overrides: SchemaConfig,
}

/// Folders never walked: they hold no schemas and can be large
const SKIPPED: &[&str] = &["node_modules", ".git", "target"];

/// Every folder with a lambdaORM.yaml under root; the walk doesn't go down from one
pub fn discover(root: &Path) -> Vec<(String, PathBuf)> {
    fn walk(root: &Path, dir: &Path, found: &mut Vec<(String, PathBuf)>, visited: &mut Vec<PathBuf>) {
        let Ok(real) = dir.canonicalize() else { return };
        if visited.contains(&real) {
            return;
        }
        visited.push(real);
        if dir.join(SCHEMA_FILE).is_file() {
            let relative = dir.strip_prefix(root).unwrap_or(dir);
            let path = relative
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            found.push((path, dir.to_path_buf()));
            return;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(std::fs::DirEntry::file_name);
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || SKIPPED.contains(&name.as_str()) {
                continue;
            }
            if entry.path().is_dir() {
                walk(root, &entry.path(), found, visited);
            }
        }
    }
    let mut found = Vec::new();
    if root.is_dir() {
        walk(root, root, &mut found, &mut Vec::new());
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found
}

/// The schemas, and the problems that keep the gateway from starting
pub fn resolve(config: &Config) -> (Vec<SchemaDescriptor>, Vec<String>) {
    let mut issues = Vec::new();
    let discovered = config
        .orm
        .workspace_path
        .as_deref()
        .map(|p| discover(Path::new(p)))
        .unwrap_or_default();
    let mut schemas: Vec<(SchemaDescriptor, bool)> = discovered
        .iter()
        .map(|(path, workspace)| {
            (
                SchemaDescriptor {
                    path: path.clone(),
                    workspace: workspace.clone(),
                    overrides: SchemaConfig {
                        path: path.clone(),
                        ..SchemaConfig::default()
                    },
                },
                true,
            )
        })
        .collect();
    for entry in &config.orm.schemas {
        let path = entry.path.trim_matches('/').to_owned();
        if let Some(workspace) = &entry.workspace {
            let mut workspace = PathBuf::from(workspace);
            if workspace.is_file() {
                workspace = workspace.parent().map(Path::to_path_buf).unwrap_or_default();
            }
            schemas.push((
                SchemaDescriptor {
                    path,
                    workspace,
                    overrides: entry.clone(),
                },
                false,
            ));
            continue;
        }
        match schemas.iter_mut().find(|(s, discovered)| *discovered && s.path == path) {
            Some((target, _)) => target.overrides = entry.clone(),
            None => issues.push(format!(
                "orm.schemas \"{}\" has no workspace and adjusts no discovered schema (discovered: {})",
                if path.is_empty() { "/" } else { &path },
                if discovered.is_empty() {
                    "none".to_owned()
                } else {
                    discovered
                        .iter()
                        .map(|(p, _)| if p.is_empty() { "/".to_owned() } else { p.clone() })
                        .collect::<Vec<_>>()
                        .join(", ")
                }
            )),
        }
    }
    if schemas.is_empty() {
        issues.push(format!(
            "no schema found: {} has no {SCHEMA_FILE}",
            config.orm.workspace_path.as_deref().unwrap_or("orm.schemas")
        ));
    }
    let paths: Vec<&str> = schemas.iter().map(|(s, _)| s.path.as_str()).collect();
    for (i, a) in paths.iter().enumerate() {
        for b in &paths[i + 1..] {
            if a == b {
                issues.push(format!(
                    "two schemas at the route \"{}\"",
                    if a.is_empty() { "/" } else { a }
                ));
            } else if !a.is_empty()
                && !b.is_empty()
                && (b.starts_with(&format!("{a}/")) || a.starts_with(&format!("{b}/")))
            {
                issues.push(format!("the route \"{a}\" is a prefix of \"{b}\""));
            }
        }
    }
    if paths.len() > 1 && paths.contains(&"") {
        issues.push("a schema at the root is the only one of the gateway".into());
    }
    (schemas.into_iter().map(|(s, _)| s).collect(), issues)
}

/// What a schema runs with: the schema's, else the global
pub fn settings_of(
    config: &Config,
    schema: &SchemaDescriptor,
    environment: &std::sync::Arc<crate::application::settings::Settings>,
) -> SchemaSettings {
    let o = &schema.overrides;
    let exposed: Vec<String> = config.transports.names().into_iter().map(str::to_owned).collect();
    let transports = match &o.transports {
        Some(list) => exposed
            .into_iter()
            .filter(|t| t == "management" || list.contains(t))
            .collect(),
        None => exposed,
    };
    let base = &config.scripts;
    let scripts = match &o.scripts {
        Some(s) => ScriptsConfig {
            enabled: s.enabled.unwrap_or(base.enabled),
            max_length: s.max_length.unwrap_or(base.max_length),
            timeout_ms: s.timeout_ms.unwrap_or(base.timeout_ms),
            max_iterations: s.max_iterations.unwrap_or(base.max_iterations),
        },
        None => base.clone(),
    };
    SchemaSettings {
        transports,
        scripts,
        transactions: config.transactions.clone(),
        view: o.view.clone(),
        stage: o.stage.clone(),
        authentication: o.authentication.clone(),
        timeout_ms: config.server.timeout_ms,
        mcp_max_rows: o.mcp.as_ref().and_then(|m| m.max_rows).unwrap_or(config.mcp.max_rows),
        free_queries: o
            .mcp
            .as_ref()
            .and_then(|m| m.free_queries)
            .unwrap_or(config.mcp.free_queries),
        tools: tools_of(&config.mcp.tools, o.mcp.as_ref().and_then(|m| m.tools.as_ref())),
        context_keys: o
            .authorization
            .as_ref()
            .map(|a| context_keys(&schema.path, &a.context))
            .unwrap_or_default(),
        files: std::sync::Arc::new(match &o.files {
            Some(own) => crate::domain::files::read_files(Some(own), "files", &mut Vec::new()),
            None => config.files.clone(),
        }),
        environment: std::sync::Arc::clone(environment),
    }
}

/// The tools a schema lists: its own `include`, else the global one, without what the gateway or the schema exclude (a
/// schema can't show a tool that the gateway hides)
fn tools_of(global: &ToolFilter, own: Option<&ToolFilter>) -> ToolFilter {
    let Some(own) = own else {
        return global.clone();
    };
    let include = if own.include.is_empty() {
        &global.include
    } else {
        &own.include
    };
    ToolFilter {
        include: include.clone(),
        exclude: global.exclude.iter().chain(&own.exclude).cloned().collect(),
    }
}

/// The keys of the context its clients choose: `{ query, ttl }`, ttl in seconds (a number) or a duration (`60s`)
fn context_keys(
    path: &str,
    keys: &BTreeMap<String, serde_json::Value>,
) -> BTreeMap<String, crate::application::schemas::ContextKey> {
    keys.iter()
        .filter_map(|(key, value)| {
            let Some(query) = value.get("query").and_then(serde_json::Value::as_str) else {
                super::log::warn(&format!(
                    "orm.schemas[{path}].authorization.context.{key} has no query: ignored"
                ));
                return None;
            };
            let ttl_secs = match value.get("ttl") {
                None | Some(serde_json::Value::Null) => 0,
                Some(serde_json::Value::Number(n)) => n.as_u64().unwrap_or(0),
                Some(other) => crate::domain::config::parse_duration(other).map_or(0, |ms| ms / 1000),
            };
            Some((
                key.clone(),
                crate::application::schemas::ContextKey {
                    query: query.to_owned(),
                    ttl_secs,
                },
            ))
        })
        .collect()
}

/// The variables of a .env: `NAME=value`, `export NAME=value`, values in quotes
pub fn read_dot_env(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let line = line.strip_prefix("export ").unwrap_or(line);
            let (name, value) = line.split_once('=')?;
            let value = value.trim();
            let value = if value.len() >= 2
                && ((value.starts_with('"') && value.ends_with('"'))
                    || (value.starts_with('\'') && value.ends_with('\'')))
            {
                value[1..value.len() - 1].to_owned()
            } else {
                // a comment after the value
                value.split(" #").next().unwrap_or_default().trim().to_owned()
            };
            Some((name.trim().to_owned(), value))
        })
        .collect()
}

/// The variables of every schema: its .env, then its orm.schemas[].env. In one process they are one environment: a
/// variable two schemas give different values is a warning (the last one wins).
pub fn environment(schemas: &[SchemaDescriptor], warnings: &mut Vec<String>) -> BTreeMap<String, String> {
    let mut env: BTreeMap<String, (String, String)> = BTreeMap::new();
    for schema in schemas {
        let mut own: BTreeMap<String, String> = std::fs::read_to_string(schema.workspace.join(".env"))
            .map(|t| read_dot_env(&t).into_iter().collect())
            .unwrap_or_default();
        own.extend(schema.overrides.env.clone());
        for (name, value) in own {
            if let Some((other, before)) = env.get(&name)
                && *before != value
            {
                warnings.push(format!(
                    "the variable {name} has different values in the schemas \"{other}\" and \"{}\": data-gateway runs every schema in one process, so it takes the last one",
                    schema.path
                ));
            }
            env.insert(name, (schema.path.clone(), value));
        }
    }
    env.into_iter().map(|(k, (_, v))| (k, v)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dot_env() {
        let vars = read_dot_env("# x\nA=1\nexport B=\"two words\"\nC=3 # comment\n");
        assert_eq!(
            vars,
            vec![
                ("A".into(), "1".into()),
                ("B".into(), "two words".into()),
                ("C".into(), "3".into())
            ]
        );
    }

    #[test]
    fn a_schema_has_its_own_tools() {
        let filter = |include: &[&str], exclude: &[&str]| {
            let names = |list: &[&str]| list.iter().map(|name| (*name).to_owned()).collect();
            ToolFilter {
                include: names(include),
                exclude: names(exclude),
            }
        };
        let global = filter(&["orm_*", "stage_*"], &["stage_import"]);
        let tools = tools_of(&global, None);
        assert_eq!(
            (tools.include, tools.exclude),
            (global.include.clone(), global.exclude.clone())
        );
        // what the gateway hides stays hidden
        let tools = tools_of(&global, Some(&filter(&[], &["stage_export"])));
        assert_eq!(tools.include, global.include);
        assert_eq!(tools.exclude, ["stage_import", "stage_export"]);
        let tools = tools_of(&global, Some(&filter(&["orm_execute"], &[])));
        assert_eq!(tools.include, ["orm_execute"]);
        assert_eq!(tools.exclude, ["stage_import"]);
    }

    #[test]
    fn discovers_workspaces() {
        let dir = std::env::temp_dir().join(format!("dgw-discover-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("iot/v1/data")).unwrap();
        std::fs::create_dir_all(dir.join("crm")).unwrap();
        std::fs::write(dir.join("iot/v1/lambdaORM.yaml"), "").unwrap();
        std::fs::write(dir.join("crm/lambdaORM.yaml"), "").unwrap();
        let found: Vec<String> = discover(&dir).into_iter().map(|(p, _)| p).collect();
        assert_eq!(found, vec!["crm".to_owned(), "iot/v1".to_owned()]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
