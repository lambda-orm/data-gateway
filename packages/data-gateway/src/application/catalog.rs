//! The users, their keys and the roles of the YAML, and what a principal may do in a schema
//! (orig: `application/auth/authorizationCatalog.ts`).

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use lambdaorm_base::schema::model::ViewRoles;
use sha2::{Digest, Sha256};

use crate::domain::auth::{
    Principal, RoleGrant, expand_actions, gateway_actions, is_admin_role, is_owner, is_wildcard, qualify,
    schema_actions, split_role, wildcard_matches, with_implied,
};
use crate::domain::config::{AdminRoleConfig, Config, RoleConfig, UserConfig};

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

/// A key of a user: its user, its name and its validity
type KeyEntry = (String, String, Option<String>, Option<String>);

#[derive(Debug, Default)]
pub struct Catalog {
    admin_roles: BTreeMap<String, AdminRoleConfig>,
    users: BTreeMap<String, UserConfig>,
    /// what the gateway adds to the roles of λORM, by `<schema>.<view>[.<role>]`
    schema_roles: BTreeMap<String, RoleConfig>,
    /// the paths of the schemas served: they tell the schema of a role
    schemas: std::sync::RwLock<Vec<String>>,
    /// by the hash of a key: its user and its name
    keys: BTreeMap<String, Vec<KeyEntry>>,
    /// the passwords already verified (the hash of user, kept and sent): scrypt takes ~50 ms of CPU, and Basic sends
    /// the password on every request
    verified: Mutex<HashSet<String>>,
}

impl Catalog {
    pub fn new(config: &Config, schemas: Vec<String>) -> Self {
        let mut schema_roles = BTreeMap::new();
        for schema in &config.orm.schemas {
            if let Some(authorization) = &schema.authorization {
                for (name, role) in &authorization.roles {
                    schema_roles.insert(qualify(&schema.path, name), role.clone());
                }
            }
        }
        let mut keys: BTreeMap<String, Vec<_>> = BTreeMap::new();
        for (user, config) in &config.authorization.users {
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
        Catalog {
            admin_roles: config.authorization.roles.clone(),
            users: config.authorization.users.clone(),
            schema_roles,
            schemas: std::sync::RwLock::new(schemas),
            keys,
            verified: Mutex::new(HashSet::new()),
        }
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
    }

    pub fn remove_schema(&self, path: &str) {
        self.schemas.write().expect("catalog schemas").retain(|s| s != path);
    }

    pub fn users(&self) -> &BTreeMap<String, UserConfig> {
        &self.users
    }

    pub fn admin_role(&self, name: &str) -> Option<&AdminRoleConfig> {
        if is_admin_role(name) {
            self.admin_roles.get(name)
        } else {
            None
        }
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
        if let Some(own) = self.schema_roles.get(&qualify(&schema, &local)) {
            return Some(own.clone());
        }
        if let Some((view, _)) = local.split_once('.')
            && let Some(of_view) = self.schema_roles.get(&qualify(&schema, view))
        {
            return Some(of_view.clone());
        }
        Some(RoleConfig::default())
    }

    /// The user of a key, compared in constant time
    pub fn by_key(&self, value: &str) -> Option<(String, &UserConfig, String)> {
        if value.is_empty() {
            return None;
        }
        let hash = hash_key(value);
        for (user, name, plain, stored) in self.keys.get(&hash)? {
            let matches = match stored {
                Some(stored) => equals(&hash, stored),
                None => equals(value, plain.as_deref().unwrap_or_default()),
            };
            if matches {
                return self.users.get(user).map(|u| (user.clone(), u, name.clone()));
            }
        }
        None
    }

    /// The user of a name and a password: kept as a hash `scrypt$…` (`hash_password`) or as it is
    pub fn by_password(&self, name: &str, password: &str) -> Option<&UserConfig> {
        let user = self.users.get(name)?;
        let kept = user.password.as_deref()?;
        let seen = hash_key(&format!("{name}\u{0}{kept}\u{0}{password}"));
        if self.verified.lock().expect("passwords").contains(&seen) {
            return Some(user);
        }
        if !verify_password(password, kept) {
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
        let user = self.users.get(&principal.name)?;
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
                max_rows: None,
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
        max_rows: config.max_rows,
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
        let reader = catalog.principal_of("reader", user, "apikey", None);
        let grants = catalog.grants_of(&reader, "northwind", None, &[]);
        assert_eq!(grants.len(), 1);
        assert_eq!(grants[0].view, "shop.reader");
        assert_eq!(grants[0].actions, vec!["script".to_owned()]);
        let (_, user, _) = catalog.by_key("dev-modeler-key").unwrap();
        let modeler = catalog.principal_of("modeler", user, "apikey", None);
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
        let root = catalog.principal_of("root", user, "apikey", None);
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
}
