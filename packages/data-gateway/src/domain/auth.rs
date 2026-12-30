//! Who calls and what it may do (orig: `domain/auth/permission.ts`, `principal.ts`, `names.ts`, `roles.ts`).

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use super::error::GatewayError;

/// The permissions of the data: read and write come from the role of λORM, the rest are actions of a role.
pub const DATA_PERMISSIONS: &[&str] = &[
    "read",
    "write",
    "script",
    "queue",
    "stage.export",
    "stage.import",
    "transaction",
    // the procedures and functions of the databases the schema declares (G3)
    "call",
    // the whole metadata of a query: its sources, mapping, the expressions that read and write it, the filters of its
    // view (docs/METADATA.md §4.1)
    "metadata.read",
];

/// The sections of a schema, to read and to write.
pub const SECTION_PERMISSIONS: &[&str] = &[
    "config.read",
    "config.write",
    "domain.read",
    "domain.write",
    "infrastructure.read",
    "infrastructure.write",
    "application.read",
    "application.write",
    "state.read",
    "sourceCode.read",
    "sourceCode.write",
];

/// The actions of a role of the administration: of the gateway, not of a schema.
pub const GATEWAY_ACTIONS: &[&str] = &[
    "roles",
    "observability",
    "persist",
    "schema.admin",
    "session.admin",
    // the storages, the secrets, the repository and the configuration (docs/SETTINGS.md)
    "settings",
];

/// The other actions of a role of a schema: the workbench, the commands, the approvals and the backups of its sources
/// (`backup`: to make them and see them; `restore`: to bring one back; what loses data, `destructive` too;
/// `export`: to leave the rows of a query in files of a storage).
pub const OTHER_ACTIONS: &[&str] = &[
    "workbench.write",
    "ddl",
    "approve",
    "destructive",
    "backup",
    "restore",
    "export",
];

/// Every action of a role of a schema: every permission but read and write and those of the gateway.
pub fn schema_actions() -> Vec<String> {
    let mut all: Vec<&str> = DATA_PERMISSIONS
        .iter()
        .filter(|p| **p != "read" && **p != "write")
        .copied()
        .collect();
    all.extend(SECTION_PERMISSIONS);
    all.extend(OTHER_ACTIONS);
    all.into_iter().map(str::to_owned).collect()
}

/// The actions a role names, with its wildcards (decision 22 of docs/DATA_GATEWAY_AUTHORIZATION.md) expanded among
/// `all`, those of its kind of role: `*` every one, `<prefix>.*` those that start so (`config.*`, `stage.*`).
pub fn expand_actions<'a>(actions: impl IntoIterator<Item = &'a String>, all: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |action: &String| {
        if !out.contains(action) {
            out.push(action.clone());
        }
    };
    for action in actions {
        if action == "*" {
            all.iter().for_each(&mut add);
        } else if let Some(prefix) = action.strip_suffix('*').filter(|p| p.ends_with('.')) {
            all.iter().filter(|a| a.starts_with(prefix)).for_each(&mut add);
        } else {
            add(action);
        }
    }
    out
}

/// Every action of a role of the administration.
pub fn gateway_actions() -> Vec<String> {
    GATEWAY_ACTIONS.iter().map(|a| (*a).to_owned()).collect()
}

/// What some actions give: each one, and the read of each write of a section.
pub fn with_implied<'a>(actions: impl IntoIterator<Item = &'a String>) -> BTreeSet<String> {
    let mut all = BTreeSet::new();
    for action in actions {
        all.insert(action.clone());
        if let Some(section) = action.strip_suffix(".write") {
            all.insert(format!("{section}.read"));
        }
    }
    all
}

/// In the stages of a role: every stage of the schema.
pub const EVERY_STAGE: &str = "*";

/// Who is calling: the name of its credential (never its secret), its permissions, its roles and its context. A
/// session keeps it (in the state of the gateway, as JSON).
#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Principal {
    pub name: String,
    pub permissions: BTreeSet<String>,
    /// how it came in: apikey, bearer, basic, session
    pub via: Option<String>,
    /// the key it came in with (its name)
    pub key: Option<String>,
    /// the names of its roles (one by schema, `<schema>.<view>.<role>`, and of the administration); none: an
    /// anonymous principal of `adapter: none`, with its permissions in every schema
    pub roles: Option<Vec<String>>,
    /// the context of λORM of its requests
    pub context: Option<Map<String, Value>>,
    /// who it is for λORM and the audit: the credential, the session, the client, the IP
    pub actor: Map<String, Value>,
    /// of a session: by schema, the role of λORM and the stage it chose
    pub choices: BTreeMap<String, Choice>,
    /// when its credential stops being valid (the exp of a JWT, ms): a session doesn't outlive it
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

/// What a session works with in a schema.
#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
pub struct Choice {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
}

impl Principal {
    /// The caller of `adapter: none`: every permission of the data
    pub fn anonymous() -> Self {
        Principal {
            name: "anonymous".into(),
            permissions: DATA_PERMISSIONS.iter().map(|p| (*p).to_owned()).collect(),
            ..Principal::default()
        }
    }

    pub fn has(&self, permission: &str) -> bool {
        self.permissions.contains(permission)
    }

    /// The principal with what the transport knows of it (session, client, IP)
    pub fn with_actor(mut self, entries: &[(&str, Option<String>)]) -> Self {
        self.actor.insert("credential".into(), Value::String(self.name.clone()));
        for (key, value) in entries {
            if let Some(value) = value.as_ref().filter(|v| !v.is_empty()) {
                self.actor.insert((*key).to_owned(), Value::String(value.clone()));
            }
        }
        self
    }
}

/// The limits of a role in a schema; none: no limit of its own
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleLimits {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_rows: Option<u64>,
    /// with those of its includes
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_total_rows: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_queries_per_minute: Option<u64>,
    /// ms
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout: Option<u64>,
}

impl RoleLimits {
    /// The names of the limits, as the configuration and `whoami` write them
    pub const KEYS: [&'static str; 5] = ["maxRows", "maxTotalRows", "maxBytes", "maxQueriesPerMinute", "timeout"];

    pub fn of(config: &super::config::RoleConfig) -> Self {
        RoleLimits {
            max_rows: config.max_rows,
            max_total_rows: config.max_total_rows,
            max_bytes: config.max_bytes,
            max_queries_per_minute: config.max_queries_per_minute,
            timeout: config.timeout,
        }
    }

    /// Of two roles of the same user, the least restrictive of each limit: without it in one of them, there is none
    pub fn least_restrictive(self, other: Self) -> Self {
        let most = |a: Option<u64>, b: Option<u64>| Some(a?.max(b?));
        RoleLimits {
            max_rows: most(self.max_rows, other.max_rows),
            max_total_rows: most(self.max_total_rows, other.max_total_rows),
            max_bytes: most(self.max_bytes, other.max_bytes),
            max_queries_per_minute: most(self.max_queries_per_minute, other.max_queries_per_minute),
            timeout: most(self.timeout, other.timeout),
        }
    }

    /// Writes the ones there are in an object
    pub fn write(&self, out: &mut Value) {
        if let (Some(out), Ok(Value::Object(limits))) = (out.as_object_mut(), serde_json::to_value(self)) {
            out.extend(limits);
        }
    }
}

/// The role of a principal in one schema: a role of λORM and what the gateway adds to it.
#[derive(Clone, Debug)]
pub struct RoleGrant {
    /// as the principal names it: `<schema>.<view>.<role>`
    pub role: String,
    /// the role of λORM (`view.role`, a view, `default`)
    pub view: String,
    pub stages: Vec<String>,
    pub actions: Vec<String>,
    pub limits: RoleLimits,
    /// a principal of its own (anonymous): read and write said by its permissions
    pub own: Option<(bool, bool)>,
}

/// A part of the name of a role of λORM: letters, digits and `_ -`.
fn is_part(text: &str) -> bool {
    let mut chars = text.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        && text.len() <= 200
}

/// `view.role` or a view
pub fn is_view_role(text: &str) -> bool {
    match text.split_once('.') {
        Some((view, role)) => is_part(view) && is_part(role),
        None => is_part(text),
    }
}

/// `*` (every role of the schema) or `<view>.*`
pub fn is_wildcard(name: &str) -> bool {
    name == "*" || name.strip_suffix(".*").is_some_and(is_part)
}

/// a role of λORM a wildcard names
pub fn wildcard_matches(wildcard: &str, role: &str) -> bool {
    wildcard == "*"
        || wildcard
            .strip_suffix(".*")
            .is_some_and(|view| role == view || role.starts_with(&format!("{view}.")))
}

/// `default` and `default.owner` are the role that has everything.
pub fn is_owner(name: &str) -> bool {
    name == "default" || name == "default.owner"
}

/// A role of the administration: a name without dots.
pub fn is_admin_role(name: &str) -> bool {
    !name.contains('.')
}

fn prefix_of(schema: &str) -> String {
    format!("{}.", if schema.is_empty() { "/" } else { schema })
}

/// `<schema>.<name>`: the schema at the root is `/`.
pub fn qualify(schema: &str, name: &str) -> String {
    format!("{}{name}", prefix_of(schema))
}

/// `<schema>.<view>[.<role>]`: the schema is the longest of the known paths that is a prefix (orig: `splitRole`).
pub fn split_role<'a>(qualified: &str, schemas: impl IntoIterator<Item = &'a str>) -> Option<(String, String)> {
    let mut found: Option<(String, String)> = None;
    for path in std::iter::once("").chain(schemas) {
        let prefix = prefix_of(path);
        let Some(name) = qualified.strip_prefix(&prefix) else {
            continue;
        };
        if !is_view_role(name) && !is_wildcard(name) {
            continue;
        }
        if found.as_ref().is_none_or(|(s, _)| path.len() > s.len()) {
            found = Some((path.to_owned(), name.to_owned()));
        }
    }
    found
}

/// The stages of a grant: `*` every one of the schema; none, the stage of the schema.
pub fn stages_of(grant: &RoleGrant, default_stage: Option<&str>, schema_stages: &[String]) -> Vec<String> {
    if grant.stages.is_empty() {
        return default_stage
            .map(str::to_owned)
            .or_else(|| schema_stages.first().cloned())
            .into_iter()
            .collect();
    }
    let mut out: Vec<String> = Vec::new();
    for stage in &grant.stages {
        let names: Vec<String> = if stage == EVERY_STAGE {
            schema_stages.to_vec()
        } else {
            vec![stage.clone()]
        };
        for name in names {
            if !out.contains(&name) {
                out.push(name);
            }
        }
    }
    out
}

fn same_view(a: &str, b: &str) -> bool {
    a == b || (is_owner(a) && is_owner(b))
}

/// The grant it works with: the one it asks for if it has it, else the one it chose (its session), else the first.
pub fn choose_grant<'g>(
    principal: &str,
    grants: &'g [RoleGrant],
    schema: &str,
    asked: Option<&str>,
    chosen: Option<&str>,
) -> Result<&'g RoleGrant, GatewayError> {
    if grants.is_empty() {
        return Err(GatewayError::forbidden(format!(
            "\"{principal}\" has no role of the schema \"{}\"",
            if schema.is_empty() { "/" } else { schema }
        )));
    }
    for wanted in [asked, chosen].into_iter().flatten() {
        if let Some(found) = grants.iter().find(|g| same_view(&g.view, wanted)) {
            return Ok(found);
        }
    }
    Ok(&grants[0])
}

/// The stage it asks for if its role allows it; else the first of its role.
pub fn choose_stage(asked: Option<&str>, allowed: &[String], principal: &str) -> Result<String, GatewayError> {
    if let Some(asked) = asked.filter(|s| !s.is_empty()) {
        if !allowed.iter().any(|s| s == asked) {
            return Err(GatewayError::forbidden(format!(
                "\"{principal}\" may not use the stage \"{asked}\" ({})",
                if allowed.is_empty() {
                    "none".to_owned()
                } else {
                    allowed.join(", ")
                }
            )));
        }
        return Ok(asked.to_owned());
    }
    allowed
        .first()
        .cloned()
        .ok_or_else(|| GatewayError::forbidden(format!("\"{principal}\" has no stage of this schema")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_the_wildcards_of_the_actions() {
        let names = |v: &[&str]| v.iter().map(|a| (*a).to_owned()).collect::<Vec<_>>();
        assert_eq!(expand_actions(&names(&["*"]), &gateway_actions()), gateway_actions());
        assert_eq!(
            expand_actions(&names(&["config.*", "ddl", "config.read"]), &schema_actions()),
            names(&["config.read", "config.write", "ddl"])
        );
        assert_eq!(
            expand_actions(&names(&["stage.*"]), &schema_actions()),
            names(&["stage.export", "stage.import"])
        );
        assert!(expand_actions(&names(&["nothing.*"]), &schema_actions()).is_empty());
    }

    #[test]
    fn splits_the_longest_schema() {
        let schemas = ["v1", "v1/x", "northwind"];
        assert_eq!(
            split_role("northwind.shop.reader", schemas),
            Some(("northwind".into(), "shop.reader".into()))
        );
        assert_eq!(split_role("v1/x.crm", schemas), Some(("v1/x".into(), "crm".into())));
        assert_eq!(
            split_role("/.default", schemas),
            Some((String::new(), "default".into()))
        );
        assert_eq!(split_role("admin", schemas), None);
        assert_eq!(
            split_role("northwind.*", schemas),
            Some(("northwind".into(), "*".into()))
        );
    }

    #[test]
    fn wildcards() {
        assert!(wildcard_matches("crm.*", "crm.company"));
        assert!(!wildcard_matches("crm.*", "crmx.company"));
        assert!(wildcard_matches("*", "default.owner"));
    }

    #[test]
    fn implied_reads() {
        let actions = vec!["domain.write".to_owned(), "script".to_owned()];
        let all = with_implied(&actions);
        assert!(all.contains("domain.read") && all.contains("script"));
    }
}
