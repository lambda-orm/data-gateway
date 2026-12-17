//! The users and the roles kept in the state of the gateway (orig: `application/auth/accessAdmin.ts`,
//! `accessView.ts`, docs/DATA_GATEWAY_AUTHORIZATION.md §8): listed with those of the YAML, created, changed, removed (a
//! removed one of the YAML stays removed), or back to the YAML. With the action roles; nobody gives itself what it
//! doesn't have, nor leaves the gateway without a role that administers. Each change is recorded (who, when, before and
//! after; never a secret) and the catalog of this replica is loaded again at once; the others see it within
//! `state.refresh`.

use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::Duration;

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::catalog::{Catalog, StoredAccessItem, hash_key, hash_password};
use super::schemas::now_iso;
use crate::domain::access::{is_name, is_password_hash, is_view_role, read_admin_role, read_role, read_user};
use crate::domain::auth::{
    DATA_PERMISSIONS, GATEWAY_ACTIONS, Principal, SECTION_PERMISSIONS, expand_actions, is_admin_role, is_owner,
    qualify, schema_actions,
};
use crate::domain::config::{AuthenticationConfig, Config, UserConfig, UserKeyConfig};
use crate::domain::error::{GatewayError, GatewayResult};

/// A change of the configuration kept in the state (docs/GATEWAY_STATE.md §4): who, when, before and after
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ConfigChange {
    pub id: String,
    /// roles (the authorization) or observability
    pub area: String,
    /// user:<name>, role:<name>
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<Value>,
    pub by: String,
    pub at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// The users and the roles of the state, their changes and the version of the authorization: every replica that uses
/// the same database sees the same
pub trait AccessStore: Send + Sync {
    fn items(&self) -> BoxFuture<'_, GatewayResult<Vec<StoredAccessItem>>>;
    /// saves (or replaces) an item, with its change, and moves the version
    fn put<'a>(&'a self, item: &'a StoredAccessItem, change: &'a ConfigChange) -> BoxFuture<'a, GatewayResult<()>>;
    /// removes an item (back to the YAML), with its change; false when there was none
    fn remove<'a>(
        &'a self,
        kind: &'a str,
        name: &'a str,
        change: &'a ConfigChange,
    ) -> BoxFuture<'a, GatewayResult<bool>>;
    fn changes(&self, limit: usize) -> BoxFuture<'_, GatewayResult<Vec<ConfigChange>>>;
    /// it moves with every change
    fn version(&self) -> BoxFuture<'_, GatewayResult<i64>>;
}

/// The authorization of the state in memory: a restart forgets it, another replica doesn't see it
#[derive(Default)]
pub struct MemoryAccessStore(std::sync::Mutex<(Vec<StoredAccessItem>, Vec<ConfigChange>, i64)>);

impl AccessStore for MemoryAccessStore {
    fn items(&self) -> BoxFuture<'_, GatewayResult<Vec<StoredAccessItem>>> {
        Box::pin(async move { Ok(self.0.lock().expect("access").0.clone()) })
    }
    fn put<'a>(&'a self, item: &'a StoredAccessItem, change: &'a ConfigChange) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            let mut state = self.0.lock().expect("access");
            state.0.retain(|i| !(i.kind == item.kind && i.name == item.name));
            state.0.push(item.clone());
            state.1.push(change.clone());
            state.2 += 1;
            Ok(())
        })
    }
    fn remove<'a>(
        &'a self,
        kind: &'a str,
        name: &'a str,
        change: &'a ConfigChange,
    ) -> BoxFuture<'a, GatewayResult<bool>> {
        Box::pin(async move {
            let mut state = self.0.lock().expect("access");
            let before = state.0.len();
            state.0.retain(|i| !(i.kind == kind && i.name == name));
            let removed = state.0.len() < before;
            state.1.push(change.clone());
            state.2 += 1;
            Ok(removed)
        })
    }
    fn changes(&self, limit: usize) -> BoxFuture<'_, GatewayResult<Vec<ConfigChange>>> {
        Box::pin(async move {
            let state = self.0.lock().expect("access");
            Ok(state.1.iter().rev().take(limit).cloned().collect())
        })
    }
    fn version(&self) -> BoxFuture<'_, GatewayResult<i64>> {
        Box::pin(async move { Ok(self.0.lock().expect("access").2) })
    }
}

/// Where the gateway keeps what is its own (docs/GATEWAY_STATE.md), as the administration shows it: never a secret
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StateDescription {
    /// sqlite, orm or memory
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dialect: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// in words: SQLite /workspace/.data-gateway/state.sqlite
    pub r#where: String,
    pub managed_by: String,
    /// state.source said in the configuration (else the SQLite of the volume, or memory)
    pub configured: bool,
    pub refresh_ms: u64,
    pub required: bool,
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schema: Option<String>,
    pub persisted: bool,
    pub mapping_editable: bool,
}

/// A user as the administration shows it: never its password nor its keys, only whether it has them and their names
pub fn shown_user(user: &UserConfig) -> Value {
    let mut shown = json!({
        "roles": user.roles,
        "password": user.password.is_some(),
        "keys": user.keys.iter().map(|k| k.name.clone()).collect::<Vec<_>>(),
    });
    if let Some(context) = &user.context {
        shown["context"] = Value::Object(context.clone());
    }
    shown
}

/// A new API key: `dgk_` and 24 random bytes in base64url (the format of the gateway of Node)
pub fn new_key() -> String {
    use base64::Engine;
    let mut bytes = Vec::with_capacity(32);
    bytes.extend_from_slice(uuid::Uuid::new_v4().as_bytes());
    bytes.extend_from_slice(uuid::Uuid::new_v4().as_bytes());
    bytes.truncate(24);
    format!("dgk_{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes))
}

/// An authentication as the administration shows it: what it takes, never a secret
fn described(a: &AuthenticationConfig) -> Value {
    let mut out = json!({ "adapter": a.adapter });
    if let Some(kind) = &a.kind {
        out["type"] = Value::from(kind.as_str());
    }
    if let Some(header) = &a.header {
        out["header"] = Value::from(header.as_str());
    }
    if let Some(jwt) = &a.jwt {
        let principal = jwt.get("principal").cloned().unwrap_or(Value::Null);
        let roles = match principal.get("roles") {
            Some(Value::String(s)) => Value::from(s.as_str()),
            Some(Value::Object(o)) => o.get("claim").cloned().unwrap_or(Value::Null),
            _ => Value::Null,
        };
        let audience = match jwt.get("audience") {
            Some(Value::String(s)) => json!([s]),
            Some(a @ Value::Array(_)) => a.clone(),
            _ => json!([]),
        };
        out["jwt"] = json!({
            "issuer": jwt.get("issuer").cloned().unwrap_or(Value::Null),
            "audience": audience,
            "name": principal.get("name").cloned().unwrap_or(Value::Null),
            "roles": roles,
            "context": jwt.get("context").cloned().unwrap_or_else(|| json!({})),
        });
    }
    if !a.methods.is_empty() {
        out["methods"] = Value::Array(a.methods.iter().map(described).collect());
    }
    out
}

/// Who may come in, as the configuration says it: the authentications of every level, never a secret
pub fn describe_access(config: &Config) -> Value {
    let mut authentications = vec![{
        let mut a = described(&config.authentication);
        a["where"] = json!({ "level": "global" });
        a
    }];
    for (transport, authentication) in config.transports.authentications() {
        let mut a = described(authentication);
        a["where"] = json!({ "level": "transport", "transport": transport });
        authentications.push(a);
    }
    for schema in &config.orm.schemas {
        if let Some(authentication) = &schema.authentication {
            let mut a = described(authentication);
            a["where"] = json!({ "level": "schema", "schema": schema.path });
            authentications.push(a);
        }
    }
    let mut permissions: Vec<&str> = DATA_PERMISSIONS.to_vec();
    permissions.extend(SECTION_PERMISSIONS);
    permissions.extend(["workbench.write", "ddl", "approve", "destructive"]);
    permissions.extend(GATEWAY_ACTIONS);
    let tools = super::tool_catalog::tools();
    let by_permission = super::tool_catalog::by_permission(&tools);
    json!({
        "permissions": permissions,
        "authentications": authentications,
        "gatewayActions": GATEWAY_ACTIONS,
        "schemaActions": schema_actions(),
        // every tool of the two MCPs and the permissions that show it (the IDE lists them by permission)
        "tools": tools,
        "toolsByPermission": by_permission,
    })
}

/// The users and the roles of the administration, kept in the state over those of the YAML
pub struct AccessAdmin {
    store: Arc<dyn AccessStore>,
    catalog: Arc<Catalog>,
    /// where the state is, for GET /admin/state
    pub state: StateDescription,
}

impl AccessAdmin {
    pub fn new(store: Arc<dyn AccessStore>, catalog: Arc<Catalog>, state: StateDescription) -> Self {
        AccessAdmin { store, catalog, state }
    }

    pub fn require(&self, who: &Principal) -> GatewayResult<()> {
        if who.permissions.contains("roles") {
            Ok(())
        } else {
            Err(GatewayError::lacks(&who.name, "roles"))
        }
    }

    /// where the gateway keeps its state (sessions, roles), without secrets
    pub fn state(&self, who: &Principal) -> GatewayResult<Value> {
        if !who.permissions.contains("roles") && !who.permissions.contains("persist") {
            return Err(GatewayError::lacks(&who.name, "persist"));
        }
        Ok(serde_json::to_value(&self.state).unwrap_or_default())
    }

    // ─── listing ─────────────────────────────────────────────────────────────

    pub fn users(&self, who: &Principal) -> GatewayResult<Vec<Value>> {
        self.require(who)?;
        Ok(self
            .catalog
            .list("user")
            .into_iter()
            .map(|mut item| {
                if let Some(user) = item
                    .get("config")
                    .and_then(|c| serde_json::from_value::<UserConfig>(c.clone()).ok())
                {
                    item["config"] = shown_user(&user);
                }
                item
            })
            .collect())
    }

    /// The roles: of the administration (no schema), or what the gateway adds to the roles of λORM of a schema, with
    /// its `default.owner` first (always there, never changed)
    pub fn roles(&self, who: &Principal, schema: Option<&str>) -> GatewayResult<Vec<Value>> {
        self.require(who)?;
        let listed: Vec<Value> = self
            .catalog
            .list("role")
            .into_iter()
            .map(|mut item| {
                let name = item["name"].as_str().unwrap_or_default().to_owned();
                match self.catalog.split(&name) {
                    Some((of, role)) => {
                        item["schema"] = Value::from(of);
                        item["role"] = Value::from(role);
                    }
                    None => item["role"] = Value::from(name),
                }
                item
            })
            .filter(|item| match schema {
                None => item.get("schema").is_none(),
                Some(s) => item["schema"].as_str() == Some(s),
            })
            .filter(|item| !is_owner(item["role"].as_str().unwrap_or_default()))
            .collect();
        let mut out = Vec::new();
        if let Some(schema) = schema {
            out.push(json!({
                "name": qualify(schema, "default"),
                "config": { "stages": ["*"], "actions": schema_actions() },
                "source": "yaml",
                "inYaml": false,
                "schema": schema,
                "role": "default",
                "builtIn": true,
            }));
        }
        out.extend(listed);
        Ok(out)
    }

    pub async fn changes(&self, who: &Principal, limit: usize) -> GatewayResult<Vec<ConfigChange>> {
        self.require(who)?;
        let limit = limit.clamp(1, 1000);
        Ok(self
            .store
            .changes(limit)
            .await?
            .into_iter()
            .filter(|c| c.area == "roles")
            .collect())
    }

    // ─── changes ─────────────────────────────────────────────────────────────

    /// A user: `{ roles, context, password, keys }`. password: a new one (kept as its hash; omitted, the one it had);
    /// keys: by name, those it keeps (a new one is created with create_key, its value shown once)
    pub async fn put_user(
        &self,
        who: &Principal,
        name: &str,
        body: &Value,
        reason: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(who)?;
        if !is_name(name) {
            return Err(GatewayError::bad_request(
                "the name of a user: letters, digits and _ . : @ - (up to 200)",
            ));
        }
        let Some(raw) = body.as_object() else {
            return Err(GatewayError::bad_request(
                "a user is { roles, context, password, keys }",
            ));
        };
        let before = self.catalog.user(name);
        let keys = Self::kept_keys(before.as_ref(), raw.get("keys"))?;
        let mut raw: Map<String, Value> = raw.clone();
        raw.remove("password");
        if keys.is_empty() {
            raw.remove("keys");
        } else {
            raw.insert("keys".into(), serde_json::to_value(&keys).unwrap_or_default());
        }
        let mut issues = Vec::new();
        let mut user = read_user(&Value::Object(raw), "user", &mut issues, true)
            .ok_or_else(|| GatewayError::bad_request(issues.join("; ")))?;
        match body.get("password") {
            Some(Value::String(p)) if !p.is_empty() => user.password = Some(hash_password(p)),
            Some(Value::Null) => user.password = None,
            Some(Value::String(_)) => user.password = None,
            _ => {
                user.password = before.as_ref().and_then(|b| b.password.as_deref()).map(|p| {
                    if is_password_hash(p) {
                        p.to_owned()
                    } else {
                        hash_password(p)
                    }
                });
            }
        }
        let before_value = before.as_ref().map(|b| serde_json::to_value(b).unwrap_or_default());
        self.save(
            who,
            "user",
            name,
            serde_json::to_value(&user).unwrap_or_default(),
            reason,
            before_value,
            true,
        )
        .await?;
        Ok(self
            .users(who)?
            .into_iter()
            .find(|u| u["name"] == name)
            .unwrap_or(Value::Null))
    }

    /// the keys a user keeps: by name, with what it had (its hash; one of the YAML, hashed now)
    fn kept_keys(before: Option<&UserConfig>, raw: Option<&Value>) -> GatewayResult<Vec<UserKeyConfig>> {
        let had: Vec<UserKeyConfig> = before.map(|b| b.keys.clone()).unwrap_or_default();
        let Some(raw) = raw else {
            return Ok(had.iter().map(hashed).collect());
        };
        let Some(list) = raw.as_array() else {
            return Err(GatewayError::bad_request(
                "keys: a list of the names of the keys it keeps ({ name })",
            ));
        };
        list.iter()
            .map(|entry| {
                let key_name = match entry {
                    Value::String(s) => s.clone(),
                    Value::Object(o) => o.get("name").and_then(Value::as_str).unwrap_or_default().to_owned(),
                    _ => String::new(),
                };
                had.iter().find(|k| k.name == key_name).map(hashed).ok_or_else(|| {
                    GatewayError::bad_request(format!(
                        "the user has no key \"{key_name}\" (a new key: POST /admin/users/{{name}}/keys)"
                    ))
                })
            })
            .collect()
    }

    /// a new API key of a user: its value, shown only now (the state keeps its hash)
    pub async fn create_key(
        &self,
        who: &Principal,
        name: &str,
        key_name: Option<&str>,
        reason: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(who)?;
        let before = self
            .catalog
            .user(name)
            .ok_or_else(|| GatewayError::not_found(format!("there is no user \"{name}\"")))?;
        let key = key_name.unwrap_or_default();
        if !is_name(key) {
            return Err(GatewayError::bad_request(
                "the name of a key: letters, digits and _ . : @ - (up to 200)",
            ));
        }
        if before.keys.iter().any(|k| k.name == key) {
            return Err(GatewayError::conflict(format!(
                "the user \"{name}\" has a key \"{key}\" already"
            )));
        }
        let value = new_key();
        let mut user = before.clone();
        user.keys = before.keys.iter().map(hashed).collect();
        user.keys.push(UserKeyConfig {
            name: key.to_owned(),
            value: None,
            hash: Some(hash_key(&value)),
        });
        if let Some(password) = user.password.as_deref().filter(|p| !is_password_hash(p)) {
            user.password = Some(hash_password(password));
        }
        let before_value = serde_json::to_value(&before).ok();
        self.save(
            who,
            "user",
            name,
            serde_json::to_value(&user).unwrap_or_default(),
            reason,
            before_value,
            true,
        )
        .await?;
        Ok(json!({ "name": key, "value": value }))
    }

    /// a role: what the gateway adds to a role of λORM of a schema (`<schema>.<view>.<role>` or `<schema>.<view>`:
    /// `{ stages, actions, maxRows, approval }`) or one of the administration (no dot: `{ actions }`)
    pub async fn put_role(
        &self,
        who: &Principal,
        name: &str,
        body: &Value,
        reason: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(who)?;
        let mut issues = Vec::new();
        let role = if is_admin_role(name) {
            if !is_name(name) {
                return Err(GatewayError::bad_request(
                    "a role of the administration: letters, digits and _ : @ - (no dot)",
                ));
            }
            read_admin_role(body, "role", &mut issues).map(|r| serde_json::to_value(r).unwrap_or_default())
        } else {
            let Some((_, local)) = self.catalog.split(name).filter(|(_, l)| is_view_role(l)) else {
                return Err(GatewayError::bad_request(
                    "a role of a schema: <schema>.<view>.<role> (a role of λORM of a schema of the gateway) or <schema>.<view>",
                ));
            };
            if is_owner(&local) {
                return Err(GatewayError::bad_request(
                    "default (default.owner) is the role of every schema, with everything: it can't be changed",
                ));
            }
            read_role(body, "role", &mut issues).map(|r| serde_json::to_value(r).unwrap_or_default())
        };
        let role = role.ok_or_else(|| {
            GatewayError::bad_request(if issues.is_empty() {
                "not valid".into()
            } else {
                issues.join("; ")
            })
        })?;
        let before = self.current("role", name);
        self.save(who, "role", name, role.clone(), reason, before, true).await?;
        Ok(role)
    }

    /// A schema created by who: its user gets default (default.owner) of it, if it has no role there. A token's user
    /// can't be changed here (its token says its roles).
    pub async fn grant_creator(&self, who: &Principal, path: &str) -> GatewayResult<()> {
        if who.via.as_deref() == Some("jwt") {
            return Ok(());
        }
        let Some(user) = self.catalog.user(&who.name) else {
            return Ok(());
        };
        if user
            .roles
            .iter()
            .any(|r| self.catalog.split(r).is_some_and(|(s, _)| s == path))
        {
            return Ok(());
        }
        let mut after = user.clone();
        after.roles.push(qualify(path, "default"));
        let before = serde_json::to_value(&user).ok();
        self.save(
            who,
            "user",
            &who.name,
            serde_json::to_value(&after).unwrap_or_default(),
            Some("the schema was created"),
            before,
            false,
        )
        .await
    }

    /// removes a user or a role: of the YAML, it stays removed (revert goes back to it)
    pub async fn remove(&self, who: &Principal, kind: &str, name: &str, reason: Option<&str>) -> GatewayResult<()> {
        self.require(who)?;
        if kind == "role" && self.catalog.split(name).is_some_and(|(_, l)| is_owner(&l)) {
            return Err(GatewayError::bad_request(
                "default (default.owner) is the role of every schema: it can't be removed",
            ));
        }
        let before = self
            .current(kind, name)
            .ok_or_else(|| GatewayError::not_found(format!("there is no {kind} \"{name}\"")))?;
        if self.catalog.yaml_of(kind, name).is_some() {
            self.save(who, kind, name, Value::Null, reason, Some(before), true)
                .await
        } else {
            self.revert_item(who, kind, name, reason, Some(before)).await
        }
    }

    /// back to the YAML: what the state says of it is removed
    pub async fn revert(&self, who: &Principal, kind: &str, name: &str, reason: Option<&str>) -> GatewayResult<()> {
        self.require(who)?;
        if !self
            .catalog
            .stored_items()
            .iter()
            .any(|i| i.kind == kind && i.name == name)
        {
            return Err(GatewayError::not_found(format!(
                "the state of the gateway says nothing of the {kind} \"{name}\""
            )));
        }
        let before = self.current(kind, name);
        self.revert_item(who, kind, name, reason, before).await
    }

    fn current(&self, kind: &str, name: &str) -> Option<Value> {
        if kind == "user" {
            self.catalog.user(name).and_then(|u| serde_json::to_value(u).ok())
        } else {
            self.catalog
                .role_entry(name)
                .and_then(|r| serde_json::to_value(r).ok())
                .or_else(|| self.catalog.admin_role(name).and_then(|r| serde_json::to_value(r).ok()))
        }
    }

    async fn revert_item(
        &self,
        who: &Principal,
        kind: &str,
        name: &str,
        reason: Option<&str>,
        before: Option<Value>,
    ) -> GatewayResult<()> {
        let items: Vec<StoredAccessItem> = self
            .catalog
            .stored_items()
            .into_iter()
            .filter(|i| !(i.kind == kind && i.name == name))
            .collect();
        self.check(who, items)?;
        let change = self.change(
            who,
            kind,
            name,
            before,
            self.catalog.yaml_of(kind, name),
            reason,
            &now_iso(),
        );
        self.store.remove(kind, name, &change).await?;
        self.reload().await?;
        crate::infrastructure::log::info(&format!(
            "authorization: \"{}\" reverted the {kind} \"{name}\"",
            who.name
        ));
        Ok(())
    }

    /// `checked`: nobody gives itself what it doesn't have (the gateway, giving a schema to its creator, doesn't check)
    #[allow(clippy::too_many_arguments)]
    async fn save(
        &self,
        who: &Principal,
        kind: &str,
        name: &str,
        config: Value,
        reason: Option<&str>,
        before: Option<Value>,
        checked: bool,
    ) -> GatewayResult<()> {
        let at = now_iso();
        let item = StoredAccessItem {
            kind: kind.to_owned(),
            name: name.to_owned(),
            config: config.clone(),
            updated_at: at.clone(),
            updated_by: who.name.clone(),
        };
        if checked {
            let mut items: Vec<StoredAccessItem> = self
                .catalog
                .stored_items()
                .into_iter()
                .filter(|i| !(i.kind == kind && i.name == name))
                .collect();
            items.push(item.clone());
            self.check(who, items)?;
        }
        let change = self.change(
            who,
            kind,
            name,
            before,
            (!config.is_null()).then_some(config.clone()),
            reason,
            &at,
        );
        self.store.put(&item, &change).await?;
        self.reload().await?;
        crate::infrastructure::log::info(&format!(
            "authorization: \"{}\" {} the {kind} \"{name}\"",
            who.name,
            if config.is_null() { "removed" } else { "saved" }
        ));
        Ok(())
    }

    /// What the change would leave: nobody gives itself what it doesn't have (an action, a stage or a role of λORM of a
    /// schema, an action of the administration), and some role of the administration still administers
    fn check(&self, who: &Principal, items: Vec<StoredAccessItem>) -> GatewayResult<()> {
        let before = capabilities(who, &self.catalog);
        let after = self.catalog.with_items(items);
        // default.owner of a schema has every role of λORM, every stage and every action there
        let more: Vec<String> = capabilities(who, &after)
            .into_iter()
            .filter(|c| {
                !before.contains(c) && !before.contains(&format!("{}:*", c.split(':').next().unwrap_or_default()))
            })
            .collect();
        if !more.is_empty() {
            return Err(GatewayError::forbidden(format!(
                "\"{}\" can't give itself what it doesn't have: {}",
                who.name,
                more.join(", ")
            )));
        }
        if self.catalog.administered() && !after.administered() {
            return Err(GatewayError::conflict(
                "no role of the administration would keep the action roles",
            ));
        }
        Ok(())
    }

    /// a change as it is recorded: never a password nor a key
    #[allow(clippy::too_many_arguments)]
    fn change(
        &self,
        who: &Principal,
        kind: &str,
        name: &str,
        before: Option<Value>,
        after: Option<Value>,
        reason: Option<&str>,
        at: &str,
    ) -> ConfigChange {
        let shown = |value: Option<Value>| match (kind, value) {
            ("user", Some(v)) if !v.is_null() => serde_json::from_value::<UserConfig>(v).ok().map(|u| shown_user(&u)),
            (_, v) => v,
        };
        ConfigChange {
            id: super::admin::history_id(),
            area: "roles".into(),
            key: format!("{kind}:{name}"),
            before: shown(before),
            after: shown(after),
            by: who.name.clone(),
            at: at.to_owned(),
            reason: reason.map(|r| r.chars().take(1000).collect()),
        }
    }

    /// The items of the state, loaded again into the catalog of this replica
    pub async fn reload(&self) -> GatewayResult<()> {
        self.catalog.load(self.store.items().await?);
        Ok(())
    }

    /// The users and the roles of the state in this replica: loaded at the start and again every `refresh` when their
    /// version moved (another replica saved one). Without the state, the YAML alone: said, and tried again.
    pub fn spawn_refresh(self: &Arc<Self>, refresh: Duration) {
        let admin = Arc::clone(self);
        tokio::spawn(async move {
            let mut seen: Option<i64> = None;
            let mut available = true;
            loop {
                match admin.store.version().await {
                    Ok(version) => {
                        if seen != Some(version) {
                            match admin.reload().await {
                                Ok(()) => seen = Some(version),
                                Err(error) => crate::infrastructure::log::warn(&format!(
                                    "state: the authorization of the state: {}",
                                    error.message
                                )),
                            }
                        }
                        if !available {
                            crate::infrastructure::log::info("state: the authorization of the state loaded");
                        }
                        available = true;
                    }
                    Err(error) => {
                        if available {
                            crate::infrastructure::log::warn(&format!(
                                "state: the authorization of the state can't be read ({}): the YAML alone",
                                error.message
                            ));
                        }
                        available = false;
                    }
                }
                tokio::time::sleep(refresh).await;
            }
        });
    }
}

/// a key as the state keeps it: by its hash (one of the YAML, hashed now)
fn hashed(key: &UserKeyConfig) -> UserKeyConfig {
    match &key.hash {
        Some(hash) => UserKeyConfig {
            name: key.name.clone(),
            value: None,
            hash: Some(hash.clone()),
        },
        None => UserKeyConfig {
            name: key.name.clone(),
            value: None,
            hash: Some(hash_key(key.value.as_deref().unwrap_or_default())),
        },
    }
}

/// what a principal may do with a catalog: admin:<action>, <schema>:action:<action>, <schema>:stage:<stage>,
/// <schema>:role:<view.role>; <schema>:* with default.owner (everything there)
fn capabilities(who: &Principal, catalog: &Catalog) -> BTreeSet<String> {
    let roles: Vec<String> = match catalog.user(&who.name) {
        Some(user) if who.via.as_deref() != Some("jwt") => user.roles,
        _ => who.roles.clone().unwrap_or_default(),
    };
    let mut own = BTreeSet::new();
    for action in catalog.admin_actions_of(&roles) {
        own.insert(format!("admin:{action}"));
    }
    for role in &roles {
        let Some((schema, local)) = catalog.split(role) else {
            continue;
        };
        let Some(grant) = catalog.schema_role(role) else {
            continue;
        };
        let schema = if schema.is_empty() { "/".to_owned() } else { schema };
        if is_owner(&local) || local == "*" {
            own.insert(format!("{schema}:*"));
            continue;
        }
        own.insert(format!("{schema}:role:{local}"));
        for action in expand_actions(&grant.actions, &schema_actions()) {
            own.insert(format!("{schema}:action:{action}"));
        }
        for stage in &grant.stages {
            own.insert(format!("{schema}:stage:{stage}"));
        }
    }
    own
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::config::read_config;

    fn admin() -> (AccessAdmin, Arc<Catalog>) {
        let yaml = r"
orm:
  schemas:
    - path: northwind
      authorization: { roles: { shop: { stages: ['*'], actions: [script] } } }
authorization:
  roles: { admin: { actions: [roles, schema.admin] } }
  users:
    root: { roles: [admin, northwind.default], keys: [{ name: root, value: dev-root-key }] }
    reader: { roles: [northwind.shop.reader], keys: [{ name: reader, value: dev-reader-key }] }
transports: { http: { port: 1 } }
";
        let config = read_config(yaml, &|_| None).unwrap().config;
        let catalog = Arc::new(Catalog::new(&config, vec!["northwind".into()]));
        let admin = AccessAdmin::new(
            Arc::new(MemoryAccessStore::default()),
            Arc::clone(&catalog),
            StateDescription::default(),
        );
        (admin, catalog)
    }

    fn who(catalog: &Catalog, name: &str) -> Principal {
        let user = catalog.user(name).unwrap();
        catalog.principal_of(name, &user, "apikey", None)
    }

    #[tokio::test]
    async fn users_saved_keys_created_and_back_to_the_yaml() {
        let (admin, catalog) = admin();
        let root = who(&catalog, "root");
        // a new user with a password: kept as its hash, never shown
        let ana = admin
            .put_user(
                &root,
                "ana",
                &json!({ "roles": ["northwind.shop.reader"], "password": "s3cret" }),
                Some("a new analyst"),
            )
            .await
            .unwrap();
        assert_eq!(
            (ana["source"].as_str(), ana["config"]["password"].as_bool()),
            (Some("state"), Some(true))
        );
        assert!(catalog.by_password("ana", "s3cret").is_some());
        let key = admin.create_key(&root, "ana", Some("cli"), None).await.unwrap();
        assert!(key["value"].as_str().unwrap().starts_with("dgk_"));
        assert_eq!(
            catalog.by_key(key["value"].as_str().unwrap()).map(|(n, _, k)| (n, k)),
            Some(("ana".into(), "cli".into()))
        );
        // saved again without keys nor password: it keeps them
        admin
            .put_user(&root, "ana", &json!({ "roles": ["northwind.shop.reader"] }), None)
            .await
            .unwrap();
        assert!(catalog.by_key(key["value"].as_str().unwrap()).is_some());
        assert!(catalog.by_password("ana", "s3cret").is_some());
        // one of the YAML removed, then back
        admin.remove(&root, "user", "reader", None).await.unwrap();
        assert!(catalog.by_key("dev-reader-key").is_none());
        admin.revert(&root, "user", "reader", None).await.unwrap();
        assert!(catalog.by_key("dev-reader-key").is_some());
        // the changes, never a secret
        let changes = admin.changes(&root, 100).await.unwrap();
        assert_eq!(changes.len(), 5);
        assert!(!serde_json::to_string(&changes).unwrap().contains("scrypt$"));
        assert_eq!(changes.last().unwrap().reason.as_deref(), Some("a new analyst"));
    }

    #[tokio::test]
    async fn nobody_gives_itself_what_it_doesnt_have() {
        let (admin, catalog) = admin();
        let root = who(&catalog, "root");
        // a role of a schema changed by its owner: fine
        admin
            .put_role(&root, "northwind.shop", &json!({ "actions": ["queue"] }), None)
            .await
            .unwrap();
        assert_eq!(
            catalog.schema_role("northwind.shop.reader").unwrap().actions,
            vec!["queue".to_owned()]
        );
        // the administration without the action roles: refused
        let error = admin
            .put_role(&root, "admin", &json!({ "actions": ["schema.admin"] }), None)
            .await
            .unwrap_err();
        assert_eq!(error.status, 409);
        // a new role of the administration with what it doesn't have
        let error = admin
            .put_role(&root, "admin", &json!({ "actions": ["roles", "persist"] }), None)
            .await
            .unwrap_err();
        assert_eq!(error.status, 403, "{}", error.message);
        // the owner of a schema can't be changed
        assert_eq!(
            admin
                .put_role(&root, "northwind.default", &json!({ "actions": [] }), None)
                .await
                .unwrap_err()
                .status,
            400
        );
        // a reader can't administer
        let reader = who(&catalog, "reader");
        assert_eq!(admin.users(&reader).unwrap_err().status, 403);
        let roles = admin.roles(&root, Some("northwind")).unwrap();
        assert_eq!(roles[0]["role"], "default");
        assert!(roles.iter().any(|r| r["name"] == "northwind.shop"));
        // the roles of the agents, given by the gateway (domain/agents.rs)
        let analyst = roles.iter().find(|r| r["name"] == "northwind.agents.analyst").unwrap();
        assert_eq!(analyst["agent"], true, "{analyst}");
    }
}
