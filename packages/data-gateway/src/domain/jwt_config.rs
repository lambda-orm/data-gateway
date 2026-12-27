//! `adapter: jwt` (orig: `configReader.jwt`, docs/JWT.md of data-gateway-node): the tokens of an identity provider,
//! their roles in a claim and their claims in the context of λORM.

use std::collections::BTreeMap;

use serde_json::Value;

use super::config::parse_duration;

#[derive(Clone, Debug, PartialEq)]
pub struct JwtConfig {
    /// iss of the tokens; with it the jwksUri is discovered (OIDC) when not given
    pub issuer: String,
    /// aud: the token must have one of them; none, not checked
    pub audience: Vec<String>,
    pub jwks_uri: Option<String>,
    /// the host (and the protocol) the jwksUri is asked as: an issuer reached at an internal address that only answers
    /// as its public one
    pub jwks_host: Option<PublicHost>,
    /// a shared secret (HS256…): for development and tests, from a variable
    pub secret: Option<String>,
    pub algorithms: Vec<String>,
    pub clock_tolerance_sec: u64,
    /// the claim of the user (a path with dots); sub by default
    pub name_claim: String,
    /// the claim of the roles (`<schema>.<view>.<role>` and those of the administration): a list, or a text separated
    /// by spaces (as scope); roles by default
    pub roles_claim: String,
    /// a role of the issuer → those of the gateway it gives; one that is not here is taken with its own name
    pub roles_map: BTreeMap<String, Vec<String>>,
    /// variable of the context of λORM → the claim it takes
    pub context: BTreeMap<String, String>,
}

/// How an issuer is called from outside
#[derive(Clone, Debug, PartialEq)]
pub struct PublicHost {
    pub host: String,
    pub protocol: String,
}

impl PublicHost {
    /// Those of a URL: its host with its port
    fn of_url(url: &str) -> Option<Self> {
        let (protocol, rest) = url.split_once("://")?;
        let host = rest.split(['/', '?', '#']).next().filter(|h| !h.is_empty())?;
        Some(PublicHost {
            host: host.to_owned(),
            protocol: protocol.to_owned(),
        })
    }
}

const ALGORITHMS: &[&str] = &[
    "RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "HS256", "HS384", "HS512", "EdDSA",
];

fn http_url(value: &str) -> bool {
    (value.starts_with("https://") || value.starts_with("http://")) && value.len() > "http://".len()
}

fn is_variable(name: &str) -> bool {
    let mut chars = name.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `jwksHost: issuer`, or a host
fn jwks_host(
    raw: Option<&Value>,
    issuer: &str,
    jwks_uri: Option<&str>,
    key: &str,
    issues: &mut Vec<String>,
) -> Option<PublicHost> {
    let host = match raw? {
        Value::Null => return None,
        Value::String(host) if !host.is_empty() && !host.contains(['/', ' ']) => host,
        _ => {
            issues.push(format!("{key}.jwt.jwksHost is \"issuer\" or a host (auth.example.com)"));
            return None;
        }
    };
    let Some(uri) = jwks_uri else {
        issues.push(format!(
            "{key}.jwt.jwksHost needs jwksUri (the internal address of the keys)"
        ));
        return None;
    };
    if host == "issuer" {
        return PublicHost::of_url(issuer);
    }
    PublicHost::of_url(uri).map(|own| PublicHost {
        host: host.clone(),
        ..own
    })
}

/// `principal.roles.map`: a role of the issuer → one of the gateway, or a list
fn roles_map(raw: Option<&Value>, key: &str, issues: &mut Vec<String>) -> BTreeMap<String, Vec<String>> {
    let mut map = BTreeMap::new();
    match raw {
        None | Some(Value::Null) => {}
        Some(Value::Object(entries)) => {
            for (role, given) in entries {
                let names: Option<Vec<String>> = match given {
                    Value::String(name) => Some(vec![name.clone()]),
                    Value::Array(list) => list.iter().map(|n| n.as_str().map(str::to_owned)).collect(),
                    _ => None,
                };
                match names.filter(|n| !n.is_empty() && n.iter().all(|name| !name.is_empty())) {
                    Some(names) => {
                        map.insert(role.clone(), names);
                    }
                    None => issues.push(format!(
                        "{key}.jwt.principal.roles.map.{role} must be a role of the gateway or a list of them"
                    )),
                }
            }
        }
        Some(_) => issues.push(format!(
            "{key}.jwt.principal.roles.map must be an object (role of the token: roles of the gateway)"
        )),
    }
    map
}

/// The jwt of an authentication, checked: its issues go to the list (none: it is valid)
pub fn jwt_config(raw: Option<&Value>, key: &str, issues: &mut Vec<String>) -> Option<JwtConfig> {
    let before = issues.len();
    let Some(Value::Object(raw)) = raw else {
        issues.push(format!("{key}.jwt is required with adapter jwt (issuer, audience…)"));
        return None;
    };
    let text = |name: &str| raw.get(name).and_then(Value::as_str).map(str::to_owned);
    let issuer = text("issuer").unwrap_or_default();
    if issuer.is_empty() {
        issues.push(format!("{key}.jwt.issuer is required (the iss of the tokens)"));
    } else if !http_url(&issuer) {
        issues.push(format!("{key}.jwt.issuer \"{issuer}\" is not an http(s) URL"));
    }
    let audience: Vec<String> = match raw.get("audience") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(list)) => list
            .iter()
            .filter_map(Value::as_str)
            .filter(|a| !a.is_empty())
            .map(str::to_owned)
            .collect(),
        Some(Value::String(a)) if !a.is_empty() => vec![a.clone()],
        Some(_) => {
            issues.push(format!("{key}.jwt.audience is a text or a list of them"));
            Vec::new()
        }
    };
    let jwks_uri = text("jwksUri");
    if let Some(uri) = &jwks_uri
        && !http_url(uri)
    {
        issues.push(format!("{key}.jwt.jwksUri \"{uri}\" is not an http(s) URL"));
    }
    let jwks_host = jwks_host(raw.get("jwksHost"), &issuer, jwks_uri.as_deref(), key, issues);
    let secret = match raw.get("secret") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
        Some(_) => {
            issues.push(format!("{key}.jwt.secret is empty (a variable not given?)"));
            None
        }
    };
    if secret.is_some() && jwks_uri.is_some() {
        issues.push(format!(
            "{key}.jwt: secret and jwksUri together; a secret (HS256) is for development, the keys of the issuer for the rest"
        ));
    }
    let algorithms: Vec<String> = match raw.get("algorithms") {
        None => if secret.is_some() {
            vec!["HS256"]
        } else {
            vec!["RS256", "ES256", "PS256"]
        }
        .into_iter()
        .map(str::to_owned)
        .collect(),
        Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
        Some(_) => Vec::new(),
    };
    if algorithms.is_empty() {
        issues.push(format!("{key}.jwt.algorithms must be a non empty list"));
    }
    for algorithm in &algorithms {
        let shared = algorithm.starts_with("HS");
        if !ALGORITHMS.contains(&algorithm.as_str()) {
            issues.push(format!(
                "{key}.jwt.algorithms: \"{algorithm}\" is not one of {}",
                ALGORITHMS.join(", ")
            ));
        } else if shared != secret.is_some() {
            issues.push(format!(
                "{key}.jwt.algorithms: {algorithm} {}",
                if shared {
                    "needs a secret"
                } else {
                    "is for the keys of the issuer, not a secret"
                }
            ));
        }
    }
    let clock_tolerance_sec = match raw.get("clockTolerance") {
        None => 30,
        Some(value) => match parse_duration(value) {
            Some(ms) if ms <= 300_000 => ms / 1000,
            _ => {
                issues.push(format!("{key}.jwt.clockTolerance is a duration up to 5m (30s)"));
                30
            }
        },
    };
    let principal = raw
        .get("principal")
        .cloned()
        .unwrap_or(Value::Object(serde_json::Map::new()));
    if !principal.is_object() {
        issues.push(format!("{key}.jwt.principal must be an object"));
    }
    let name_claim = principal
        .get("name")
        .and_then(Value::as_str)
        .filter(|n| !n.is_empty())
        .unwrap_or("sub")
        .to_owned();
    let roles_claim = match principal.get("roles") {
        None => "roles".to_owned(),
        Some(roles) => match roles.get("claim").and_then(Value::as_str).filter(|c| !c.is_empty()) {
            Some(claim) => claim.to_owned(),
            None => {
                issues.push(format!(
                    "{key}.jwt.principal.roles needs claim (where the roles are in the token)"
                ));
                String::new()
            }
        },
    };
    let roles_map = roles_map(principal.pointer("/roles/map"), key, issues);
    let mut context = BTreeMap::new();
    match raw.get("context") {
        None => {}
        Some(Value::Object(map)) => {
            for (variable, path) in map {
                match path.as_str().filter(|p| !p.is_empty()) {
                    _ if !is_variable(variable) => {
                        issues.push(format!("{key}.jwt.context: \"{variable}\" is not a name of a variable"));
                    }
                    Some(path) => {
                        context.insert(variable.clone(), path.to_owned());
                    }
                    None => issues.push(format!("{key}.jwt.context.{variable} must be the claim it takes")),
                }
            }
        }
        Some(_) => issues.push(format!("{key}.jwt.context must be an object (variable: claim)")),
    }
    (issues.len() == before).then_some(JwtConfig {
        issuer,
        audience,
        jwks_uri,
        jwks_host,
        secret,
        algorithms,
        clock_tolerance_sec,
        name_claim,
        roles_claim,
        roles_map,
        context,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn read_and_checked() {
        let mut issues = Vec::new();
        let config = jwt_config(
            Some(&json!({ "issuer": "https://idp.example/realms/a", "audience": "gw", "principal": { "roles": { "claim": "realm_access.roles" } }, "context": { "tenant": "org.id" } })),
            "a",
            &mut issues,
        )
        .unwrap();
        assert_eq!(config.algorithms, ["RS256", "ES256", "PS256"]);
        assert_eq!(
            (config.name_claim.as_str(), config.roles_claim.as_str()),
            ("sub", "realm_access.roles")
        );
        assert_eq!(config.audience, ["gw"]);
        assert!(
            jwt_config(
                Some(&json!({ "issuer": "x", "secret": "s", "algorithms": ["RS256"] })),
                "a",
                &mut issues
            )
            .is_none()
        );
        assert_eq!(issues.len(), 2, "{issues:?}");
        assert_eq!(
            jwt_config(
                Some(&json!({ "issuer": "http://localhost:1", "secret": "s" })),
                "a",
                &mut Vec::new()
            )
            .unwrap()
            .algorithms,
            ["HS256"]
        );
    }

    #[test]
    fn the_host_of_the_keys_and_the_map_of_the_roles() {
        let read = |raw: Value| {
            let mut issues = Vec::new();
            let config = jwt_config(Some(&raw), "a", &mut issues);
            (config, issues)
        };
        let host = |raw: Value| read(raw).0.unwrap().jwks_host.map(|h| (h.protocol, h.host));
        let keys = "http://idp:9000/oauth2/jwks";
        let public = "https://auth.example.com:8443/realm";
        assert_eq!(host(json!({ "issuer": public, "jwksUri": keys })), None);
        assert_eq!(
            host(json!({ "issuer": public, "jwksUri": keys, "jwksHost": "issuer" })),
            Some(("https".into(), "auth.example.com:8443".into()))
        );
        assert_eq!(
            host(json!({ "issuer": public, "jwksUri": keys, "jwksHost": "other.example.com" })),
            Some(("http".into(), "other.example.com".into()))
        );
        let (config, _) = read(json!({ "issuer": public, "principal": { "roles": { "claim": "roles",
            "map": { "boss": ["shop.crm.operator", "admin"], "clerk": "shop.crm.auditor" } } } }));
        let map = config.unwrap().roles_map;
        assert_eq!(map["boss"], ["shop.crm.operator", "admin"]);
        assert_eq!(map["clerk"], ["shop.crm.auditor"]);
        for wrong in [
            json!({ "issuer": public, "jwksHost": "issuer" }),
            json!({ "issuer": public, "jwksUri": keys, "jwksHost": "https://auth.example.com" }),
            json!({ "issuer": public, "principal": { "roles": { "claim": "roles", "map": ["boss"] } } }),
            json!({ "issuer": public, "principal": { "roles": { "claim": "roles", "map": { "boss": [] } } } }),
            json!({ "issuer": public, "principal": { "roles": { "claim": "roles", "map": { "boss": ["admin", 1] } } } }),
        ] {
            let (config, issues) = read(wrong.clone());
            assert!(config.is_none(), "{wrong}");
            assert_eq!(issues.len(), 1, "{wrong}: {issues:?}");
        }
    }
}
