//! A user and a role as the administration receives them (orig: `readUser`, `readRole`, `readAdminRole` of
//! `domain/auth/authorizationConfig.ts`): checked one by one, with what is wrong said, as the configuration says them.

use serde_json::{Map, Value};

use super::auth::RoleLimits;
use super::auth::{GATEWAY_ACTIONS, is_admin_role, schema_actions};
use super::config::{
    AdminRoleConfig, ReadLimit, RoleConfig, UserConfig, UserKeyConfig, read_queries_limit, read_size_limit,
    read_time_limit,
};

/// A name of a user, a key or a role of the administration: letters, digits and _ . : @ - (up to 200)
pub fn is_name(name: &str) -> bool {
    (1..=200).contains(&name.chars().count()) && name.chars().all(|c| c.is_ascii_alphanumeric() || "_.:@-".contains(c))
}

/// A name of a role of a schema: `<schema>.<view>.<role>`, `<schema>.<view>.*`, `<schema>.*`
fn is_schema_role(name: &str) -> bool {
    let Some((schema, last)) = name.rsplit_once('.') else {
        return false;
    };
    if schema.is_empty() {
        return false;
    }
    if last == "*" {
        return true;
    }
    let mut chars = last.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && last.chars().count() <= 200
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// A role of λORM of a schema as the gateway names its part: `view.role` or `view`
pub fn is_view_role(name: &str) -> bool {
    let ident = |s: &str| {
        let mut chars = s.chars();
        chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    match name.split_once('.') {
        Some((view, role)) => ident(view) && ident(role),
        None => ident(name),
    }
}

/// The hash of a password kept by the gateway: `scrypt$<salt>$<hash>` (base64url)
pub fn is_password_hash(value: &str) -> bool {
    let b64 = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    value
        .strip_prefix("scrypt$")
        .and_then(|rest| rest.split_once('$'))
        .is_some_and(|(salt, hash)| b64(salt) && b64(hash))
}

fn unknown_keys(raw: &Map<String, Value>, known: &[&str], at: &str, issues: &mut Vec<String>) {
    let unknown: Vec<&str> = raw.keys().map(String::as_str).filter(|k| !known.contains(k)).collect();
    if !unknown.is_empty() {
        issues.push(format!(
            "{at}: unknown keys {} ({})",
            unknown.join(", "),
            known.join(", ")
        ));
    }
}

fn names(raw: Option<&Value>, at: &str, issues: &mut Vec<String>, required: bool) -> Option<Vec<String>> {
    let raw = match raw {
        None if !required => return None,
        other => other,
    };
    let list = raw.and_then(Value::as_array).filter(|l| !(required && l.is_empty()));
    let valid = list.filter(|l| l.iter().all(|v| v.as_str().is_some_and(|s| !s.is_empty())));
    let Some(list) = valid else {
        issues.push(format!(
            "{at} must be a {}list of names",
            if required { "non empty " } else { "" }
        ));
        return None;
    };
    let mut out: Vec<String> = Vec::new();
    for name in list.iter().filter_map(Value::as_str) {
        if !out.iter().any(|n| n == name) {
            out.push(name.to_owned());
        }
    }
    Some(out)
}

/// The actions of a list that are of the kind of role: `*` every one, `<prefix>.*` those that start so
fn read_actions(
    raw: Option<&Value>,
    at: &str,
    issues: &mut Vec<String>,
    allowed: &[String],
    otherwise: &str,
) -> Vec<String> {
    let mut actions: Vec<String> = Vec::new();
    let Some(raw) = raw else { return actions };
    let Some(list) = raw.as_array() else {
        issues.push(format!("{at} must be a list of {}", allowed.join(", ")));
        return actions;
    };
    for action in list {
        let Some(action) = action.as_str() else {
            issues.push(format!("{at}: {action} is not an action"));
            continue;
        };
        if action == "*" || action.ends_with(".*") {
            let prefix = &action[..action.len() - 1];
            if !allowed.iter().any(|a| action == "*" || a.starts_with(prefix)) {
                issues.push(format!("{at}: \"{action}\" names none of {}", allowed.join(", ")));
            }
        } else if !allowed.iter().any(|a| a == action) {
            issues.push(format!(
                "{at}: \"{action}\" is not one of {} ({action}: {otherwise})",
                allowed.join(", ")
            ));
            continue;
        }
        if !actions.iter().any(|a| a == action) {
            actions.push(action.to_owned());
        }
    }
    actions
}

/// A role of the administration: `{ actions }`
pub fn read_admin_role(raw: &Value, at: &str, issues: &mut Vec<String>) -> Option<AdminRoleConfig> {
    let before = issues.len();
    let Some(raw) = raw.as_object() else {
        issues.push(format!("{at} must be {{ actions }}"));
        return None;
    };
    for key in ["stages", "permissions", "views", "view", "schemas"] {
        if raw.contains_key(key) {
            issues.push(format!(
                "{at}.{key}: a role of the administration has only actions; the stages and the permissions are of the roles of a schema (orm.schemas[].authorization.roles)"
            ));
        }
    }
    unknown_keys(
        raw,
        &["actions", "stages", "permissions", "views", "view", "schemas"],
        at,
        issues,
    );
    let allowed: Vec<String> = GATEWAY_ACTIONS.iter().map(|a| (*a).to_owned()).collect();
    let actions = read_actions(
        raw.get("actions"),
        &format!("{at}.actions"),
        issues,
        &allowed,
        "of a role of a schema (orm.schemas[].authorization.roles)",
    );
    if actions.is_empty() && issues.len() == before {
        issues.push(format!(
            "{at}.actions must be a non empty list of {}",
            allowed.join(", ")
        ));
    }
    (issues.len() == before).then_some(AdminRoleConfig { actions })
}

/// What a role said before (docs/ROLE_SCOPES.md, and before the roles of λORM): where each thing goes now
const OLD_ROLE_KEYS: &[(&str, &str)] = &[
    (
        "permissions",
        "what a role reads and writes is of its role of λORM (infrastructure.views[].roles of the lambdaORM.yaml): the key of the role is its name there (view.role)",
    ),
    (
        "views",
        "the view is part of the role: its key is the name of the role of λORM (view.role), and a user has it as <schema>.<view>.<role>",
    ),
    (
        "view",
        "the view is part of the role: its key is the name of the role of λORM (view.role), and a user has it as <schema>.<view>.<role>",
    ),
    (
        "schemas",
        "a role is of the schema it is in (orm.schemas[].authorization.roles)",
    ),
    ("scope", "the permissions of a role count in its stages"),
    (
        "locked",
        "everything can be changed from the administration (with the action roles)",
    ),
];

/// What the gateway adds to a role of λORM of a schema: `{ stages, actions, maxRows, maxTotalRows, maxBytes,
/// maxQueriesPerMinute, timeout, approval }`
pub fn read_role(raw: &Value, at: &str, issues: &mut Vec<String>) -> Option<RoleConfig> {
    let before = issues.len();
    let Some(raw) = raw.as_object() else {
        issues.push(format!(
            "{at} must be {{ stages, actions, maxRows, maxTotalRows, maxBytes, maxQueriesPerMinute, timeout, approval }}"
        ));
        return None;
    };
    for (key, where_) in OLD_ROLE_KEYS {
        if raw.contains_key(*key) {
            issues.push(format!("{at}.{key}: {where_}"));
        }
    }
    let mut known = vec!["stages", "actions", "approval"];
    known.extend(RoleLimits::KEYS);
    known.extend(OLD_ROLE_KEYS.iter().map(|(k, _)| *k));
    unknown_keys(raw, &known, at, issues);
    let stages = names(raw.get("stages"), &format!("{at}.stages"), issues, false).unwrap_or_default();
    let actions = read_actions(
        raw.get("actions"),
        &format!("{at}.actions"),
        issues,
        &schema_actions(),
        "of a role of the administration (authorization.roles)",
    );
    let mut role = RoleConfig {
        stages,
        actions,
        ..RoleConfig::default()
    };
    let rows = |v: &Value| {
        v.as_u64()
            .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
            .filter(|n| *n >= 1)
            .ok_or_else(|| "an integer, 1 or more".to_owned())
    };
    let mut limit = |key: &str, read: ReadLimit| {
        let value = raw.get(key).filter(|v| !v.is_null())?;
        read(value)
            .map_err(|what| issues.push(format!("{at}.{key} must be {what}")))
            .ok()
    };
    role.max_rows = limit("maxRows", rows);
    role.max_total_rows = limit("maxTotalRows", rows);
    role.max_bytes = limit("maxBytes", read_size_limit);
    role.max_queries_per_minute = limit("maxQueriesPerMinute", read_queries_limit);
    role.timeout = limit("timeout", read_time_limit);
    match raw.get("approval").and_then(Value::as_str) {
        None | Some("none") => {}
        Some("writes") => role.approval = Some("writes".into()),
        Some(_) => issues.push(format!("{at}.approval must be none or writes")),
    }
    if raw.get("approval").is_some_and(|a| !a.is_null() && !a.is_string()) {
        issues.push(format!("{at}.approval must be none or writes"));
    }
    (issues.len() == before).then_some(role)
}

fn read_keys(raw: Option<&Value>, at: &str, issues: &mut Vec<String>, stored: bool) -> Option<Vec<UserKeyConfig>> {
    let raw = raw?;
    let Some(list) = raw.as_array() else {
        issues.push(format!("{at} must be a list of {{ name, value }}"));
        return None;
    };
    let mut keys: Vec<UserKeyConfig> = Vec::new();
    for (i, entry) in list.iter().enumerate() {
        let key = format!("{at}[{i}]");
        let Some(entry) = entry.as_object() else {
            issues.push(format!("{key} must be {{ name, value }}"));
            continue;
        };
        unknown_keys(
            entry,
            if stored {
                &["name", "value", "hash"]
            } else {
                &["name", "value"]
            },
            &key,
            issues,
        );
        let name = entry.get("name").and_then(Value::as_str).unwrap_or_default();
        if !is_name(name) {
            issues.push(format!("{key}.name: letters, digits and _ . : @ - (up to 200)"));
            continue;
        }
        if keys.iter().any(|k| k.name == name) {
            issues.push(format!("{key}.name \"{name}\" is repeated"));
            continue;
        }
        let value = match entry.get("value") {
            None | Some(Value::Null) => String::new(),
            Some(Value::String(s)) => s.clone(),
            Some(other) => other.to_string(),
        };
        let hash = entry.get("hash").and_then(Value::as_str).unwrap_or_default();
        // a key without its value would let in whoever sends an empty one
        if value.is_empty() && !(stored && !hash.is_empty()) {
            issues.push(format!(
                "{key}.value is not defined (a variable not given?): a key without its value would leave the gateway open"
            ));
            continue;
        }
        keys.push(if value.is_empty() {
            UserKeyConfig {
                name: name.to_owned(),
                value: None,
                hash: Some(hash.to_owned()),
            }
        } else {
            UserKeyConfig {
                name: name.to_owned(),
                value: Some(value),
                hash: None,
            }
        });
    }
    Some(keys)
}

fn read_context(raw: Option<&Value>, at: &str, issues: &mut Vec<String>) -> Option<Map<String, Value>> {
    let raw = raw?;
    let Some(raw) = raw.as_object() else {
        issues.push(format!("{at} must be an object (variable: value)"));
        return None;
    };
    let ident = |s: &str| {
        let mut chars = s.chars();
        chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
    };
    let mut context = Map::new();
    for (variable, value) in raw {
        if !ident(variable) {
            issues.push(format!("{at}: \"{variable}\" is not a name of a variable"));
        } else if matches!(value, Value::String(s) if s.is_empty())
            || !(value.is_string() || value.is_number() || value.is_boolean())
        {
            issues.push(format!("{at}.{variable} must be a text, a number or a boolean"));
        } else {
            context.insert(variable.clone(), value.clone());
        }
    }
    Some(context)
}

/// A user: `{ roles, context, password, keys }`; `stored`, as the state keeps it (keys by their hash)
pub fn read_user(raw: &Value, at: &str, issues: &mut Vec<String>, stored: bool) -> Option<UserConfig> {
    let before = issues.len();
    let Some(raw) = raw.as_object() else {
        issues.push(format!("{at} must be {{ roles, context, password, keys }}"));
        return None;
    };
    for key in ["views", "view"] {
        if raw.contains_key(key) {
            issues.push(format!(
                "{at}.{key}: the view is part of the role of each schema: roles: [<schema>.<view>.<role>] (ilusor.crm.company, northwind.default)"
            ));
        }
    }
    unknown_keys(
        raw,
        &["roles", "context", "password", "keys", "views", "view"],
        at,
        issues,
    );
    let roles = names(raw.get("roles"), &format!("{at}.roles"), issues, false).unwrap_or_default();
    for role in &roles {
        let valid = if is_admin_role(role) {
            is_name(role)
        } else {
            is_schema_role(role)
        };
        if !valid {
            issues.push(format!(
                "{at}.roles: \"{role}\" is not <schema>.<view>.<role>, <schema>.<view>.*, <schema>.* nor a role of the administration"
            ));
        }
    }
    let mut user = UserConfig {
        roles,
        ..UserConfig::default()
    };
    if let Some(context) = read_context(raw.get("context"), &format!("{at}.context"), issues) {
        user.context = Some(context);
    }
    if let Some(password) = raw.get("password") {
        let password = match password {
            Value::Null => String::new(),
            Value::String(s) => s.clone(),
            other => other.to_string(),
        };
        if password.is_empty() {
            issues.push(format!(
                "{at}.password is not defined (a variable not given?): a user without its password would leave the gateway open"
            ));
        } else {
            user.password = Some(password);
        }
    }
    if let Some(keys) = read_keys(raw.get("keys"), &format!("{at}.keys"), issues, stored) {
        user.keys = keys;
    }
    (issues.len() == before).then_some(user)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn users_and_roles_as_the_administration_receives_them() {
        let mut issues = Vec::new();
        let user = read_user(
            &json!({ "roles": ["northwind.shop.reader", "admin"], "context": { "region": "eu" } }),
            "user",
            &mut issues,
            false,
        );
        assert!(issues.is_empty(), "{issues:?}");
        assert_eq!(
            user.unwrap().roles,
            vec!["northwind.shop.reader".to_owned(), "admin".to_owned()]
        );
        let mut issues = Vec::new();
        assert!(read_user(&json!({ "roles": ["x"], "views": [] }), "user", &mut issues, false).is_none());
        assert!(issues.iter().any(|i| i.contains("views")));
        let mut issues = Vec::new();
        let role = read_role(
            &json!({ "stages": ["default"], "actions": ["script", "stage.*"], "maxRows": 100 }),
            "role",
            &mut issues,
        );
        assert!(issues.is_empty(), "{issues:?}");
        assert_eq!(role.unwrap().max_rows, Some(100));
        let limits = json!({ "maxRows": "1000", "maxTotalRows": 5000, "maxBytes": "1MB", "maxQueriesPerMinute": 100, "timeout": "10s" });
        let role = read_role(&limits, "role", &mut issues).unwrap();
        assert_eq!((role.max_rows, role.max_bytes), (Some(1000), Some(1024 * 1024)));
        assert_eq!(role.max_total_rows, Some(5000));
        assert_eq!((role.max_queries_per_minute, role.timeout), (Some(100), Some(10_000)));
        // as the state keeps it
        let kept = serde_json::to_value(&role).unwrap();
        assert_eq!(read_role(&kept, "role", &mut issues), Some(role));
        for (key, wrong) in [
            ("maxRows", json!(0)),
            ("maxBytes", json!("a lot")),
            ("maxBytes", json!(0)),
            ("maxQueriesPerMinute", json!(1_000_000)),
            ("maxQueriesPerMinute", json!(-1)),
            ("timeout", json!("10 hours")),
        ] {
            let mut issues = Vec::new();
            assert!(
                read_role(&json!({ key: wrong }), "role", &mut issues).is_none(),
                "{key}"
            );
            assert!(issues[0].starts_with(&format!("role.{key} must be")), "{issues:?}");
        }
        let mut issues = Vec::new();
        assert!(read_role(&json!({ "actions": ["roles"] }), "role", &mut issues).is_none());
        let mut issues = Vec::new();
        assert!(read_admin_role(&json!({ "actions": ["roles", "persist"] }), "role", &mut issues).is_some());
        let mut issues = Vec::new();
        assert!(read_admin_role(&json!({ "actions": [] }), "role", &mut issues).is_none());
        assert!(is_password_hash("scrypt$AAEC$sQt2"));
        assert!(!is_password_hash("plain"));
        assert!(is_view_role("crm.company") && is_view_role("crm") && !is_view_role("crm.company.x"));
    }
}
