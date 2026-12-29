//! The users, their keys and the roles of the YAML, and what a principal may do in a schema
//! (orig: `application/auth/authorizationCatalog.ts`).

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use lambdaorm_base::schema::model::ViewRoles;
use sha2::{Digest, Sha256};

use crate::domain::agents::{AGENT_ADMIN_ROLE, AGENT_ADMIN_USER, AGENT_ROLES};
use crate::domain::auth::{
    Principal, RoleGrant, RoleLimits, expand_actions, gateway_actions, is_admin_role, is_owner, is_wildcard, qualify,
    schema_actions, split_role, wildcard_matches, with_implied,
};
use crate::domain::config::{AdminRoleConfig, Config, RoleConfig, UserConfig, UserKeyConfig};

/// sha256 of a key, base64url: how the state keeps a key, and the index of every key
pub fn hash_key(value: &str) -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(value.as_bytes()))
}

/// The same bytes, in a time that doesn't depend on where they differ
pub fn equals(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// The parameters of a password kept as a hash, the same as @lambdaorm/data-gateway-node: `scrypt$<salt>$<hash>`, both
/// base64url, N = 16384, r = 8, p = 1, 32 bytes
const SCRYPT_LOG_N: u8 = 14;
const SCRYPT_LEN: usize = 32;

fn scrypt_of(password: &str, salt: &[u8], len: usize) -> Vec<u8> {
    let mut out = vec![0u8; len.clamp(10, 64)];
    let params = scrypt::Params::new(SCRYPT_LOG_N, 8, 1, out.len()).expect("the parameters of scrypt");
    scrypt::scrypt(password.as_bytes(), salt, &params, &mut out).expect("a length scrypt takes");
    out
}

/// A password as the configuration keeps it: `scrypt$<salt>$<hash>` (what `hash_password` writes)
pub fn hash_password(password: &str) -> String {
    use base64::Engine;
    let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD;
    let salt = uuid::Uuid::new_v4().into_bytes();
    format!(
        "scrypt${}${}",
        b64.encode(salt),
        b64.encode(scrypt_of(password, &salt, SCRYPT_LEN))
    )
}

/// Whether a password sent is the one kept: a hash `scrypt$…`, or the text itself (from a variable), compared after
/// a scrypt anyway, so that its time doesn't tell which one it is
pub fn verify_password(sent: &str, kept: &str) -> bool {
    use base64::Engine;
    let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD;
    let hashed = kept.strip_prefix("scrypt$").and_then(|rest| {
        let (salt, hash) = rest.split_once('$')?;
        Some((b64.decode(salt).ok()?, b64.decode(hash).ok()?))
    });
    match hashed {
        Some((salt, expected)) => {
            let got = scrypt_of(sent, &salt, expected.len());
            got.len() == expected.len() && got.iter().zip(&expected).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
        }
        None if kept.starts_with("scrypt$") => false,
        None => {
            let _ = scrypt_of(sent, b"data-gateway", SCRYPT_LEN);
            equals(sent, kept)
        }
    }
}

/// A key of a user: its user, its name, its value (of the YAML) and its hash
type KeyEntry = (String, String, Option<String>, Option<String>);

/// A user or a role kept in the state of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md §8): new, or what replaces
/// one of the YAML (config null: removed, though the YAML has it). A role of a schema is named
/// `<schema>.<view>.<role>`; a role without a dot is of the administration.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredAccessItem {
    /// user or role
    pub kind: String,
    pub name: String,
    pub config: serde_json::Value,
    pub updated_at: String,
    pub updated_by: String,
}

/// The users, the roles and the keys, as they apply: those of the YAML, and those of the state over them
#[derive(Clone, Debug, Default)]
struct Access {
    admin_roles: BTreeMap<String, AdminRoleConfig>,
    users: BTreeMap<String, UserConfig>,
    /// what the gateway adds to the roles of λORM, by `<schema>.<view>[.<role>]`
    schema_roles: BTreeMap<String, RoleConfig>,
    /// by the hash of a key: its user and its name
    keys: BTreeMap<String, Vec<KeyEntry>>,
}

impl Access {
    /// The roles and the users of the agents (domain/agents.rs) for the schemas served, where the configuration names
    /// none of the same name: what the YAML would say if it said them
    fn with_agents(&self, agents: &Agents, schemas: &[String]) -> Self {
        let mut access = self.clone();
        let with_roles: Vec<&String> = schemas.iter().filter(|s| !agents.off.contains(*s)).collect();
        for schema in &with_roles {
            for role in AGENT_ROLES {
                access
                    .schema_roles
                    .entry(qualify(schema, &role.local()))
                    .or_insert_with(|| role.config());
            }
        }
        if agents.users {
            access
                .admin_roles
                .entry(AGENT_ADMIN_ROLE.to_owned())
                .or_insert_with(|| AdminRoleConfig {
                    actions: vec!["*".into()],
                });
            let key = |user: &str| -> Vec<UserKeyConfig> {
                agents
                    .keys
                    .get(user)
                    .map(|value| UserKeyConfig {
                        name: user.to_owned(),
                        value: Some(value.clone()),
                        hash: None,
                    })
                    .into_iter()
                    .collect()
            };
            for role in AGENT_ROLES {
                access.users.entry(role.user()).or_insert_with(|| UserConfig {
                    roles: with_roles.iter().map(|s| qualify(s, &role.local())).collect(),
                    keys: key(&role.user()),
                    ..UserConfig::default()
                });
            }
            access
                .users
                .entry(AGENT_ADMIN_USER.to_owned())
                .or_insert_with(|| UserConfig {
                    roles: schemas
                        .iter()
                        .map(|s| qualify(s, "default"))
                        .chain([AGENT_ADMIN_ROLE.to_owned()])
                        .collect(),
                    keys: key(AGENT_ADMIN_USER),
                    ..UserConfig::default()
                });
        }
        access.index_keys();
        access
    }

    fn of_config(config: &Config) -> Self {
        let mut schema_roles = BTreeMap::new();
        for schema in &config.orm.schemas {
            if let Some(authorization) = &schema.authorization {
                for (name, role) in &authorization.roles {
                    schema_roles.insert(qualify(&schema.path, name), role.clone());
                }
            }
        }
        let mut access = Access {
            admin_roles: config.authorization.roles.clone(),
            users: config.authorization.users.clone(),
            schema_roles,
            keys: BTreeMap::new(),
        };
        access.index_keys();
        access
    }

    /// The index of every key of every user: a key of the YAML by the hash of its value, one of the state by its hash
    fn index_keys(&mut self) {
        let mut keys: BTreeMap<String, Vec<KeyEntry>> = BTreeMap::new();
        for (user, config) in &self.users {
            for key in &config.keys {
                let hash = match (&key.hash, &key.value) {
                    (Some(hash), _) => hash.clone(),
                    (None, Some(value)) if !value.is_empty() => hash_key(value),
                    _ => continue,
                };
                keys.entry(hash).or_default().push((
                    user.clone(),
                    key.name.clone(),
                    key.value.clone(),
                    key.hash.clone(),
                ));
            }
        }
        self.keys = keys;
    }

    /// The YAML with the items of the state over it
    fn merged(&self, items: &[StoredAccessItem]) -> Self {
        let mut access = self.clone();
        for item in items {
            let removed = item.config.is_null();
            match item.kind.as_str() {
                "user" if removed => {
                    access.users.remove(&item.name);
                }
                "user" => {
                    if let Ok(user) = serde_json::from_value::<UserConfig>(item.config.clone()) {
                        access.users.insert(item.name.clone(), user);
                    }
                }
                "role" if is_admin_role(&item.name) => {
                    if removed {
                        access.admin_roles.remove(&item.name);
                    } else if let Ok(role) = serde_json::from_value::<AdminRoleConfig>(item.config.clone()) {
                        access.admin_roles.insert(item.name.clone(), role);
                    }
                }
                "role" => {
                    if removed {
                        access.schema_roles.remove(&item.name);
                    } else if let Ok(role) = serde_json::from_value::<RoleConfig>(item.config.clone()) {
                        access.schema_roles.insert(item.name.clone(), role);
                    }
                }
                // a kind of before (the permissions of the gateway): nothing now
                _ => {}
            }
        }
        access.index_keys();
        access
    }

    /// The names of a kind and what each one is, as JSON
    fn entries(&self, kind: &str) -> BTreeMap<String, serde_json::Value> {
        fn json<T: serde::Serialize>(value: &T) -> serde_json::Value {
            serde_json::to_value(value).unwrap_or(serde_json::Value::Null)
        }
        match kind {
            "user" => self.users.iter().map(|(n, u)| (n.clone(), json(u))).collect(),
            "role" => self
                .admin_roles
                .iter()
                .map(|(n, r)| (n.clone(), json(r)))
                .chain(self.schema_roles.iter().map(|(n, r)| (n.clone(), json(r))))
                .collect(),
            _ => BTreeMap::new(),
        }
    }
}

/// The roles and the users of the agents as the configuration says: the users on or off, their keys, the schemas
/// without their roles
#[derive(Clone, Debug, Default)]
struct Agents {
    users: bool,
    keys: BTreeMap<String, String>,
    off: Vec<String>,
}

impl Agents {
    fn of_config(config: &Config) -> Self {
        Agents {
            users: config.authorization.agents != Some(false),
            keys: config.authorization.agent_keys.clone(),
            off: config
                .orm
                .schemas
                .iter()
                .filter(|s| s.authorization.as_ref().and_then(|a| a.agents) == Some(false))
                .map(|s| s.path.clone())
                .collect(),
        }
    }
}

#[derive(Debug, Default)]
pub struct Catalog {
    /// what the YAML says: never changed
    config: Access,
    /// the agents (domain/agents.rs) as the configuration has them
    agents: Agents,
    /// what the YAML says with the roles and the users of the agents of the schemas served: again when a schema is
    /// added or removed
    yaml: std::sync::RwLock<std::sync::Arc<Access>>,
    /// what applies: the YAML and the state over it
    current: std::sync::RwLock<std::sync::Arc<Access>>,
    /// the items of the state
    stored: std::sync::RwLock<Vec<StoredAccessItem>>,
    /// the paths of the schemas served: they tell the schema of a role
    schemas: std::sync::RwLock<Vec<String>>,
    /// the passwords already verified (the hash of user, kept and sent): scrypt takes ~50 ms of CPU, and Basic sends
    /// the password on every request
    verified: Mutex<HashSet<String>>,
    /// the queries of the last minute of the users whose role limits them
    pub(super) queries: super::limits::RateLimiter,
}

impl Catalog {
    pub fn new(config: &Config, schemas: Vec<String>) -> Self {
        let base = Access::of_config(config);
        let agents = Agents::of_config(config);
        let yaml = std::sync::Arc::new(base.with_agents(&agents, &schemas));
        Catalog {
            current: std::sync::RwLock::new(std::sync::Arc::clone(&yaml)),
            yaml: std::sync::RwLock::new(yaml),
            config: base,
            agents,
            stored: std::sync::RwLock::new(Vec::new()),
            schemas: std::sync::RwLock::new(schemas),
            verified: Mutex::new(HashSet::new()),
            queries: super::limits::RateLimiter::default(),
        }
    }

    fn yaml(&self) -> std::sync::Arc<Access> {
        std::sync::Arc::clone(&self.yaml.read().expect("catalog"))
    }

    /// The schemas changed: the roles and the users of the agents again, and the state over them
    fn schemas_changed(&self) {
        let yaml = std::sync::Arc::new(self.config.with_agents(&self.agents, &self.schemas()));
        *self.yaml.write().expect("catalog") = yaml;
        self.load(self.stored_items());
    }

    /// Whether a user or a role is one of the agents the gateway gives (domain/agents.rs), not of the YAML
    pub fn is_builtin(&self, kind: &str, name: &str) -> bool {
        self.yaml().entries(kind).contains_key(name) && !self.config.entries(kind).contains_key(name)
    }

    fn current(&self) -> std::sync::Arc<Access> {
        std::sync::Arc::clone(&self.current.read().expect("catalog"))
    }

    /// The items of the state over the YAML: what applies from now
    pub fn load(&self, items: Vec<StoredAccessItem>) {
        let merged = self.yaml().merged(&items);
        *self.current.write().expect("catalog") = std::sync::Arc::new(merged);
        *self.stored.write().expect("catalog") = items;
    }

    /// The same YAML with other items of the state: what a change would leave
    pub fn with_items(&self, items: Vec<StoredAccessItem>) -> Catalog {
        let other = Catalog {
            yaml: std::sync::RwLock::new(self.yaml()),
            config: self.config.clone(),
            agents: self.agents.clone(),
            schemas: std::sync::RwLock::new(self.schemas()),
            ..Catalog::default()
        };
        other.load(items);
        other
    }

    pub fn stored_items(&self) -> Vec<StoredAccessItem> {
        self.stored.read().expect("catalog").clone()
    }

    /// What the YAML says of a user or a role
    pub fn yaml_of(&self, kind: &str, name: &str) -> Option<serde_json::Value> {
        self.yaml().entries(kind).remove(name)
    }

    /// Every user or role: those of the YAML and of the state, with where each one comes from (ListedItem)
    pub fn list(&self, kind: &str) -> Vec<serde_json::Value> {
        let yaml = self.yaml().entries(kind);
        let config = self.config.entries(kind);
        let current = self.current().entries(kind);
        let stored = self.stored_items();
        let mut names: Vec<String> = yaml.keys().cloned().collect();
        for item in stored.iter().filter(|i| i.kind == kind) {
            if !names.contains(&item.name) {
                names.push(item.name.clone());
            }
        }
        names.sort();
        names
            .into_iter()
            .map(|name| {
                let item = stored.iter().find(|i| i.kind == kind && i.name == name);
                let mut listed = serde_json::json!({
                    "name": name,
                    "source": if item.is_some() { "state" } else { "yaml" },
                    "inYaml": yaml.contains_key(&name),
                });
                if yaml.contains_key(&name) && !config.contains_key(&name) {
                    // one of the agents the gateway gives (domain/agents.rs)
                    listed["agent"] = serde_json::Value::Bool(true);
                }
                if let Some(config) = current.get(&name) {
                    listed["config"] = config.clone();
                }
                if let Some(item) = item {
                    if item.config.is_null() {
                        listed["removed"] = serde_json::Value::Bool(true);
                    }
                    listed["updatedAt"] = serde_json::Value::from(item.updated_at.as_str());
                    listed["updatedBy"] = serde_json::Value::from(item.updated_by.as_str());
                }
                listed
            })
            .collect()
    }

    pub fn schemas(&self) -> Vec<String> {
        self.schemas.read().expect("catalog schemas").clone()
    }

    /// A schema created in management: its roles are named by its route
    pub fn add_schema(&self, path: &str) {
        let mut schemas = self.schemas.write().expect("catalog schemas");
        if !schemas.iter().any(|s| s == path) {
            schemas.push(path.to_owned());
        }
        drop(schemas);
        self.schemas_changed();
    }

    pub fn remove_schema(&self, path: &str) {
        self.schemas.write().expect("catalog schemas").retain(|s| s != path);
        self.schemas_changed();
    }

    pub fn users(&self) -> BTreeMap<String, UserConfig> {
        self.current().users.clone()
    }

    pub fn user(&self, name: &str) -> Option<UserConfig> {
        self.current().users.get(name).cloned()
    }

    pub fn admin_role(&self, name: &str) -> Option<AdminRoleConfig> {
        if is_admin_role(name) {
            self.current().admin_roles.get(name).cloned()
        } else {
            None
        }
    }

    /// The entry of a role of a schema as it is named (`<schema>.<view>[.<role>]`), without falling back to its view
    pub fn role_entry(&self, name: &str) -> Option<RoleConfig> {
        if is_admin_role(name) {
            None
        } else {
            self.current().schema_roles.get(name).cloned()
        }
    }

    /// Whether some role of the administration has the action roles
    /// (agent_admin, the one the gateway gives, doesn't count: its user may have no key; changed in the state, it does)
    pub fn administered(&self) -> bool {
        let stored = self.stored_items();
        self.current()
            .admin_roles
            .iter()
            .filter(|(name, _)| {
                !self.is_builtin("role", name) || stored.iter().any(|i| i.kind == "role" && &i.name == *name)
            })
            .any(|(_, r)| {
                expand_actions(&r.actions, &gateway_actions())
                    .iter()
                    .any(|a| a == "roles")
            })
    }

    pub fn split(&self, name: &str) -> Option<(String, String)> {
        if is_admin_role(name) {
            return None;
        }
        let schemas = self.schemas();
        split_role(name, schemas.iter().map(String::as_str))
    }

    /// What the gateway adds to a role of λORM: its entry, else the one of its view, else none; the owner, everything
    pub fn schema_role(&self, name: &str) -> Option<RoleConfig> {
        let (schema, local) = self.split(name)?;
        if is_owner(&local) {
            return Some(owner_role());
        }
        let current = self.current();
        if let Some(own) = current.schema_roles.get(&qualify(&schema, &local)) {
            return Some(own.clone());
        }
        if let Some((view, _)) = local.split_once('.')
            && let Some(of_view) = current.schema_roles.get(&qualify(&schema, view))
        {
            return Some(of_view.clone());
        }
        Some(RoleConfig::default())
    }

    /// The user of a key, compared in constant time
    pub fn by_key(&self, value: &str) -> Option<(String, UserConfig, String)> {
        if value.is_empty() {
            return None;
        }
        let current = self.current();
        let hash = hash_key(value);
        for (user, name, plain, stored) in current.keys.get(&hash)? {
            let matches = match stored {
                Some(stored) => equals(&hash, stored),
                None => equals(value, plain.as_deref().unwrap_or_default()),
            };
            if matches {
                return current.users.get(user).map(|u| (user.clone(), u.clone(), name.clone()));
            }
        }
        None
    }

    /// The user of a name and a password: kept as a hash `scrypt$…` (`hash_password`) or as it is
    pub fn by_password(&self, name: &str, password: &str) -> Option<UserConfig> {
        let user = self.user(name)?;
        let kept = user.password.clone()?;
        let seen = hash_key(&format!("{name}\u{0}{kept}\u{0}{password}"));
        if self.verified.lock().expect("passwords").contains(&seen) {
            return Some(user);
        }
        if !verify_password(password, &kept) {
            return None;
        }
        let mut verified = self.verified.lock().expect("passwords");
        if verified.len() > 1000 {
            verified.clear();
        }
        verified.insert(seen);
        Some(user)
    }

    /// The actions of the roles of the administration of a list of roles
    pub fn admin_actions_of(&self, roles: &[String]) -> Vec<String> {
        let mut actions: Vec<String> = Vec::new();
        for role in roles {
            if let Some(config) = self.admin_role(role) {
                actions.extend(expand_actions(&config.actions, &gateway_actions()));
            }
        }
        with_implied(&actions).into_iter().collect()
    }

    /// The principal of a user: the actions of its roles of the administration, its roles and its context
    pub fn principal_of(&self, name: &str, user: &UserConfig, via: &str, key: Option<String>) -> Principal {
        Principal {
            name: name.to_owned(),
            permissions: self.admin_actions_of(&user.roles).into_iter().collect(),
            via: Some(via.to_owned()),
            key,
            roles: Some(user.roles.clone()),
            context: user.context.clone(),
            ..Principal::default()
        }
    }

    /// Who a principal of a user is now (its roles may have changed); none, the user is no longer there
    pub fn current_of(&self, principal: &Principal) -> Option<Principal> {
        // anonymous, or a JWT: its roles are those of its token
        if principal.roles.is_none() || principal.via.as_deref() == Some("jwt") {
            return Some(principal.clone());
        }
        let user = self.user(&principal.name)?;
        let mut current = principal.clone();
        current.permissions = self.admin_actions_of(&user.roles).into_iter().collect();
        current.roles = Some(user.roles.clone());
        current.context = user.context.clone();
        Some(current)
    }

    /// The grants of a principal in a schema, its wildcards turned into the roles of λORM the schema has
    /// (`views`: `getSchemaViewRoles`), sorted by the full name of their role of λORM
    pub fn grants_of(
        &self,
        principal: &Principal,
        schema: &str,
        default_view: Option<&str>,
        views: &[ViewRoles],
    ) -> Vec<RoleGrant> {
        let Some(roles) = &principal.roles else {
            // anonymous (adapter none): its permissions in every stage, with the view of the schema
            return vec![RoleGrant {
                role: principal.name.clone(),
                view: default_view.unwrap_or("default").to_owned(),
                stages: vec!["*".into()],
                actions: principal
                    .permissions
                    .iter()
                    .filter(|p| *p != "read" && *p != "write")
                    .cloned()
                    .collect(),
                limits: RoleLimits::default(),
                own: Some((principal.has("read"), principal.has("write"))),
            }];
        };
        let mut grants: Vec<RoleGrant> = Vec::new();
        let mut wildcards: Vec<(String, String)> = Vec::new();
        for role in roles {
            let Some((of, local)) = self.split(role) else {
                continue;
            };
            if of != schema {
                continue;
            }
            if is_wildcard(&local) {
                wildcards.push((role.clone(), local));
                continue;
            }
            let Some(config) = self.schema_role(role) else {
                continue;
            };
            grants.push(grant(role, if is_owner(&local) { "default" } else { &local }, &config));
        }
        for (role, wildcard) in wildcards {
            for view in views {
                for name in &view.roles {
                    if !wildcard_matches(&wildcard, name)
                        || grants
                            .iter()
                            .any(|g| g.view == *name || (is_owner(&g.view) && is_owner(name)))
                    {
                        continue;
                    }
                    let config = self.schema_role(&qualify(schema, name)).unwrap_or_default();
                    grants.push(grant(&role, if is_owner(name) { "default" } else { name }, &config));
                }
            }
        }
        let full = |v: &str| {
            if v == "default" {
                "default.owner".to_owned()
            } else {
                v.to_owned()
            }
        };
        grants.sort_by_key(|g| full(&g.view));
        grants
    }
}

fn grant(role: &str, view: &str, config: &RoleConfig) -> RoleGrant {
    RoleGrant {
        role: role.to_owned(),
        view: view.to_owned(),
        stages: config.stages.clone(),
        actions: expand_actions(&config.actions, &schema_actions()),
        limits: RoleLimits::of(config),
        own: None,
    }
}

/// `default.owner`: every stage and every action of the schema
fn owner_role() -> RoleConfig {
    RoleConfig {
        stages: vec!["*".into()],
        actions: schema_actions(),
        ..RoleConfig::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::config::read_config;

    #[test]
    fn passwords() {
        let kept = hash_password("s3cret");
        assert!(kept.starts_with("scrypt$"));
        assert!(verify_password("s3cret", &kept));
        assert!(!verify_password("other", &kept));
        assert!(verify_password("plain", "plain"));
        assert!(!verify_password("plain", "Plain"));
        assert!(!verify_password("x", "scrypt$not-base64!$x"));
        // what Node writes for it (crypto.scryptSync("s3cret", the bytes 0..15, 32, { N: 16384, r: 8, p: 1 }))
        assert!(verify_password(
            "s3cret",
            "scrypt$AAECAwQFBgcICQoLDA0ODw$sQt2Crs2dAAI-hZ3J_UFLcVWnMr_iKmU3PIVM7cvy3Y"
        ));
    }

    fn catalog() -> Catalog {
        let yaml = r"
orm:
  schemas:
    - path: northwind
      authorization: { roles: { shop: { stages: ['*'], actions: [script] }, crm: { actions: ['stage.*'] } } }
authorization:
  roles: { admin: { actions: [roles, schema.admin] }, root: { actions: ['*'] } }
  users:
    root: { roles: [root, northwind.crm.agent], keys: [{ name: root, value: dev-root-key }] }
    modeler: { roles: [admin, northwind.default], keys: [{ name: modeler, value: dev-modeler-key }] }
    reader: { roles: [northwind.shop.reader], keys: [{ name: reader, value: dev-reader-key }] }
transports: { http: { port: 1 } }
";
        let config = read_config(yaml, &|_| None).unwrap().config;
        Catalog::new(&config, vec!["northwind".into()])
    }

    #[test]
    fn the_state_over_the_yaml() {
        let catalog = catalog();
        let item = |kind: &str, name: &str, config: serde_json::Value| StoredAccessItem {
            kind: kind.into(),
            name: name.into(),
            config,
            updated_at: "2026-12-15T10:00:00.000Z".into(),
            updated_by: "root".into(),
        };
        catalog.load(vec![
            // a new user with a key kept by its hash
            item("user", "ana", serde_json::json!({ "roles": ["northwind.shop.reader"], "keys": [{ "name": "k", "hash": hash_key("ana-key") }] })),
            // one of the YAML removed
            item("user", "reader", serde_json::Value::Null),
            // a role of a schema changed and a new one of the administration
            item("role", "northwind.shop", serde_json::json!({ "actions": ["queue"] })),
            item("role", "auditor", serde_json::json!({ "actions": ["observability"] })),
        ]);
        assert_eq!(
            catalog.by_key("ana-key").map(|(n, _, k)| (n, k)),
            Some(("ana".into(), "k".into()))
        );
        assert!(catalog.by_key("dev-reader-key").is_none());
        assert_eq!(
            catalog.schema_role("northwind.shop.reader").unwrap().actions,
            vec!["queue".to_owned()]
        );
        assert!(catalog.admin_role("auditor").is_some());
        let users = catalog.list("user");
        let reader = users.iter().find(|u| u["name"] == "reader").unwrap();
        assert_eq!(
            (
                reader["source"].as_str(),
                reader["removed"].as_bool(),
                reader.get("config")
            ),
            (Some("state"), Some(true), None)
        );
        let root = users.iter().find(|u| u["name"] == "root").unwrap();
        assert_eq!(
            (root["source"].as_str(), root["inYaml"].as_bool()),
            (Some("yaml"), Some(true))
        );
        assert_eq!(
            catalog.yaml_of("user", "reader").unwrap()["roles"][0],
            "northwind.shop.reader"
        );
        // what a change would leave, without changing this one
        let other = catalog.with_items(Vec::new());
        assert!(other.by_key("dev-reader-key").is_some());
        assert!(catalog.by_key("dev-reader-key").is_none());
        assert!(catalog.administered());
    }

    #[test]
    fn finds_the_user_of_a_key() {
        let catalog = catalog();
        let (name, _, key) = catalog.by_key("dev-reader-key").unwrap();
        assert_eq!((name.as_str(), key.as_str()), ("reader", "reader"));
        assert!(catalog.by_key("nope").is_none());
    }

    #[test]
    fn grants_of_a_schema() {
        let catalog = catalog();
        let (_, user, _) = catalog.by_key("dev-reader-key").unwrap();
        let reader = catalog.principal_of("reader", &user, "apikey", None);
        let grants = catalog.grants_of(&reader, "northwind", None, &[]);
        assert_eq!(grants.len(), 1);
        assert_eq!(grants[0].view, "shop.reader");
        assert_eq!(grants[0].actions, vec!["script".to_owned()]);
        let (_, user, _) = catalog.by_key("dev-modeler-key").unwrap();
        let modeler = catalog.principal_of("modeler", &user, "apikey", None);
        assert!(modeler.has("schema.admin"));
        let grants = catalog.grants_of(&modeler, "northwind", None, &[]);
        assert_eq!(grants[0].view, "default");
        assert!(grants[0].actions.contains(&"stage.import".to_owned()));
        assert!(catalog.grants_of(&modeler, "other", None, &[]).is_empty());
    }

    #[test]
    fn expands_the_wildcards_of_the_actions_of_the_roles() {
        let catalog = catalog();
        let (_, user, _) = catalog.by_key("dev-root-key").unwrap();
        let root = catalog.principal_of("root", &user, "apikey", None);
        for action in crate::domain::auth::GATEWAY_ACTIONS {
            assert!(root.has(action), "{action}");
        }
        assert!(!root.has("*"));
        let grants = catalog.grants_of(&root, "northwind", None, &[]);
        assert_eq!(
            grants[0].actions,
            vec!["stage.export".to_owned(), "stage.import".to_owned()]
        );
    }

    #[test]
    fn the_agents_the_gateway_gives() {
        use crate::domain::config::read_config;
        let yaml = "authorization:\n  users:\n    agent-analyst: { roles: [northwind.shop.reader] }\norm:\n  schemas:\n    - path: other\n      authorization: { agents: false }\n";
        let env = |name: &str| (name == "DATA_GATEWAY_AGENT_MODELER_KEY").then(|| "modeler-key".to_owned());
        let config = read_config(yaml, &env).unwrap().config;
        let catalog = Catalog::new(&config, vec!["northwind".into(), "other".into()]);
        // a role per kind of agent in each schema, but not where the configuration turns them off
        assert_eq!(
            catalog.schema_role("northwind.agents.analyst").unwrap().actions,
            vec!["script".to_owned()]
        );
        assert!(catalog.role_entry("northwind.agents.modeler").is_some());
        assert!(catalog.role_entry("other.agents.modeler").is_none());
        // a user per role, with the key of the environment
        let (user, modeler, _) = catalog.by_key("modeler-key").unwrap();
        assert_eq!(user, "agent-modeler");
        assert_eq!(modeler.roles, vec!["northwind.agents.modeler".to_owned()]);
        // without a key in the environment: none until one is created
        assert!(catalog.user("agent-security").unwrap().keys.is_empty());
        // the configuration names it: the configuration's
        assert_eq!(
            catalog.user("agent-analyst").unwrap().roles,
            vec!["northwind.shop.reader".to_owned()]
        );
        // agent-admin: the owner of every schema and agent_admin
        let admin = catalog.user("agent-admin").unwrap();
        assert!(
            admin.roles.contains(&"northwind.default".to_owned()) && admin.roles.contains(&"agent_admin".to_owned())
        );
        assert!(catalog.is_builtin("role", "agent_admin") && !catalog.administered());
        // a schema created in management has them too
        catalog.add_schema("iot");
        assert!(catalog.role_entry("iot.agents.developer").is_some());
        assert!(
            catalog
                .user("agent-developer")
                .unwrap()
                .roles
                .contains(&"iot.agents.developer".to_owned())
        );
        // and the users off
        let off = read_config("authorization: { agents: false }\n", &env).unwrap().config;
        let catalog = Catalog::new(&off, vec!["northwind".into()]);
        assert!(catalog.user("agent-modeler").is_none() && catalog.admin_role("agent_admin").is_none());
        assert!(catalog.role_entry("northwind.agents.modeler").is_some());
    }
}
