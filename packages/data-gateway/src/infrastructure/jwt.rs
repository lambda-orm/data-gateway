//! `adapter: jwt` (orig: `infrastructure/output/auth/jwtAuthenticator.ts`): `Authorization: Bearer <a JWT of the
//! issuer>`. The signature is checked with the keys of the issuer (its JWKS, discovered from its
//! `/.well-known/openid-configuration` when `jwksUri` is not given, cached; a token signed with a new `kid` reads them
//! again, at most every 30 s) or a shared secret (HS256, for development); then the issuer, the audience and the times.
//! From its claims: the name, the roles and the context of λORM. The token is never kept nor written anywhere.

use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine;
use ring::{hmac, signature};
use serde_json::{Map, Value};

use crate::application::catalog::Catalog;
use crate::domain::auth::Principal;
use crate::domain::jwt_config::JwtConfig;

/// How long the keys of the issuer are kept, and the least time between two readings
const KEYS_MAX_AGE: Duration = Duration::from_secs(600);
const KEYS_COOLDOWN: Duration = Duration::from_secs(30);

/// What a token turned out to be
pub enum Verdict {
    Valid(Box<Principal>),
    /// not a JWT: another method may know it
    NotMine,
    /// a JWT that is not valid: why
    Invalid(String),
    /// the keys of the issuer can't be read now (503)
    Unavailable(String),
}

#[derive(Default)]
struct Keys {
    jwks_uri: Option<String>,
    keys: Vec<Value>,
    fetched: Option<Instant>,
}

pub struct JwtVerifier {
    config: JwtConfig,
    catalog: Arc<Catalog>,
    http: reqwest::Client,
    keys: tokio::sync::Mutex<Keys>,
}

impl std::fmt::Debug for JwtVerifier {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("JwtVerifier")
            .field("issuer", &self.config.issuer)
            .finish_non_exhaustive()
    }
}

fn b64(part: &str) -> Option<Vec<u8>> {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(part.trim_end_matches('='))
        .ok()
}

/// The value of a claim: its name as it is (Auth0 names them with a URL) or a path with dots (realm_access.roles)
pub fn claim_of<'a>(claims: &'a Map<String, Value>, path: &str) -> Option<&'a Value> {
    if let Some(value) = claims.get(path) {
        return Some(value);
    }
    let mut parts = path.split('.');
    let mut value = claims.get(parts.next()?)?;
    for part in parts {
        value = value.as_object()?.get(part)?;
    }
    Some(value)
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/// The signature checked with a key of the JWKS
fn verify_with(jwk: &Value, alg: &str, input: &[u8], sig: &[u8]) -> bool {
    let field = |name: &str| jwk.get(name).and_then(Value::as_str).and_then(b64);
    match (alg, jwk.get("kty").and_then(Value::as_str)) {
        (a, Some("RSA")) if a.starts_with("RS") || a.starts_with("PS") => {
            let (Some(n), Some(e)) = (field("n"), field("e")) else {
                return false;
            };
            let params: &signature::RsaParameters = match a {
                "RS256" => &signature::RSA_PKCS1_2048_8192_SHA256,
                "RS384" => &signature::RSA_PKCS1_2048_8192_SHA384,
                "RS512" => &signature::RSA_PKCS1_2048_8192_SHA512,
                "PS256" => &signature::RSA_PSS_2048_8192_SHA256,
                "PS384" => &signature::RSA_PSS_2048_8192_SHA384,
                "PS512" => &signature::RSA_PSS_2048_8192_SHA512,
                _ => return false,
            };
            signature::RsaPublicKeyComponents { n: &n, e: &e }
                .verify(params, input, sig)
                .is_ok()
        }
        ("ES256" | "ES384", Some("EC")) => {
            let (Some(x), Some(y)) = (field("x"), field("y")) else {
                return false;
            };
            let algorithm: &signature::EcdsaVerificationAlgorithm = if alg == "ES256" {
                &signature::ECDSA_P256_SHA256_FIXED
            } else {
                &signature::ECDSA_P384_SHA384_FIXED
            };
            let point = [&[4u8][..], &x, &y].concat();
            signature::UnparsedPublicKey::new(algorithm, point)
                .verify(input, sig)
                .is_ok()
        }
        ("EdDSA", Some("OKP")) => {
            let Some(x) = field("x") else { return false };
            signature::UnparsedPublicKey::new(&signature::ED25519, x)
                .verify(input, sig)
                .is_ok()
        }
        _ => false,
    }
}

impl JwtVerifier {
    pub fn new(config: JwtConfig, catalog: Arc<Catalog>) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap_or_default();
        JwtVerifier {
            keys: tokio::sync::Mutex::new(Keys {
                jwks_uri: config.jwks_uri.clone(),
                ..Keys::default()
            }),
            config,
            catalog,
            http,
        }
    }

    async fn get_json(&self, url: &str) -> Result<Value, String> {
        let mut request = self.http.get(url);
        if let Some(public) = &self.config.jwks_host {
            request = request
                .header(reqwest::header::HOST, &public.host)
                .header("X-Forwarded-Proto", &public.protocol);
        }
        let response = request.send().await.map_err(|e| format!("{url}: {e}"))?;
        if !response.status().is_success() {
            return Err(format!("{url} answered {}", response.status().as_u16()));
        }
        let bytes = response.bytes().await.map_err(|e| format!("{url}: {e}"))?;
        serde_json::from_slice(&bytes).map_err(|e| format!("{url}: {e}"))
    }

    /// The keys of the issuer: those kept, or read again (its discovery first, once) when they are old or a kid is not
    /// among them (not more often than the cooldown: made up kids can't flood the issuer)
    async fn keys(&self, kid: Option<&str>) -> Result<Vec<Value>, String> {
        let mut kept = self.keys.lock().await;
        let known =
            |keys: &[Value]| kid.is_none_or(|k| keys.iter().any(|j| j.get("kid").and_then(Value::as_str) == Some(k)));
        let fresh = kept.fetched.is_some_and(|at| at.elapsed() < KEYS_MAX_AGE);
        let cooling = kept.fetched.is_some_and(|at| at.elapsed() < KEYS_COOLDOWN);
        if fresh && (known(&kept.keys) || cooling) {
            return Ok(kept.keys.clone());
        }
        if kept.jwks_uri.is_none() {
            let url = format!(
                "{}/.well-known/openid-configuration",
                self.config.issuer.trim_end_matches('/')
            );
            let discovery = self.get_json(&url).await?;
            let uri = discovery
                .get("jwks_uri")
                .and_then(Value::as_str)
                .filter(|u| !u.is_empty())
                .ok_or_else(|| format!("{url} has no jwks_uri"))?;
            kept.jwks_uri = Some(uri.to_owned());
        }
        let uri = kept.jwks_uri.clone().unwrap_or_default();
        let jwks = self.get_json(&uri).await?;
        kept.keys = jwks.get("keys").and_then(Value::as_array).cloned().unwrap_or_default();
        kept.fetched = Some(Instant::now());
        Ok(kept.keys.clone())
    }

    pub async fn verify(&self, token: &str) -> Verdict {
        let parts: Vec<&str> = token.split('.').collect();
        let shaped = parts.len() == 3
            && parts.iter().take(2).all(|p| !p.is_empty())
            && parts
                .iter()
                .all(|p| p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'));
        if !shaped {
            return Verdict::NotMine;
        }
        let invalid = |reason: &str| Verdict::Invalid(reason.to_owned());
        let (Some(head), Some(body), Some(sig)) = (b64(parts[0]), b64(parts[1]), b64(parts[2])) else {
            return invalid("malformed");
        };
        let (Ok(Value::Object(head)), Ok(Value::Object(claims))) = (
            serde_json::from_slice::<Value>(&head),
            serde_json::from_slice::<Value>(&body),
        ) else {
            return invalid("malformed");
        };
        let alg = head.get("alg").and_then(Value::as_str).unwrap_or_default();
        if !self.config.algorithms.iter().any(|a| a == alg) {
            return invalid("algorithm");
        }
        let input = format!("{}.{}", parts[0], parts[1]);
        let signed = match &self.config.secret {
            Some(secret) => {
                let algorithm = match alg {
                    "HS256" => hmac::HMAC_SHA256,
                    "HS384" => hmac::HMAC_SHA384,
                    "HS512" => hmac::HMAC_SHA512,
                    _ => return invalid("algorithm"),
                };
                hmac::verify(&hmac::Key::new(algorithm, secret.as_bytes()), input.as_bytes(), &sig).is_ok()
            }
            None => {
                let kid = head.get("kid").and_then(Value::as_str);
                let keys = match self.keys(kid).await {
                    Ok(keys) => keys,
                    Err(why) => return Verdict::Unavailable(format!("the keys of the issuer can't be read: {why}")),
                };
                let candidates: Vec<&Value> = keys
                    .iter()
                    .filter(|k| kid.is_none_or(|kid| k.get("kid").and_then(Value::as_str) == Some(kid)))
                    .filter(|k| k.get("use").and_then(Value::as_str).is_none_or(|u| u == "sig"))
                    .collect();
                if candidates.is_empty() {
                    return invalid("unknown key");
                }
                candidates.iter().any(|k| verify_with(k, alg, input.as_bytes(), &sig))
            }
        };
        if !signed {
            return invalid("signature");
        }
        let (now, tolerance) = (now_secs(), self.config.clock_tolerance_sec);
        if claims.get("iss").and_then(Value::as_str) != Some(self.config.issuer.as_str()) {
            return invalid("issuer");
        }
        if !self.config.audience.is_empty() {
            let has = match claims.get("aud") {
                Some(Value::String(a)) => self.config.audience.contains(a),
                Some(Value::Array(list)) => list
                    .iter()
                    .filter_map(Value::as_str)
                    .any(|a| self.config.audience.iter().any(|c| c == a)),
                _ => false,
            };
            if !has {
                return invalid("audience");
            }
        }
        let time = |name: &str| claims.get(name).and_then(Value::as_u64);
        if time("exp").is_some_and(|exp| now > exp + tolerance) {
            return invalid("expired");
        }
        if time("nbf").is_some_and(|nbf| nbf > now + tolerance) {
            return invalid("not yet valid");
        }
        self.principal_of(&claims)
    }

    /// Who the claims say it is: its name, its roles (those the gateway has), its context and when it expires
    fn principal_of(&self, claims: &Map<String, Value>) -> Verdict {
        let Some(name) = claim_of(claims, &self.config.name_claim)
            .and_then(Value::as_str)
            .filter(|n| !n.is_empty())
        else {
            return Verdict::Invalid(format!("no {}", self.config.name_claim));
        };
        let roles: Vec<String> = match claim_of(claims, &self.config.roles_claim) {
            Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
            Some(Value::String(text)) => text.split_whitespace().map(str::to_owned).collect(),
            _ => Vec::new(),
        };
        let mut seen = BTreeSet::new();
        let roles: Vec<String> = roles
            .into_iter()
            .flat_map(|role| self.config.roles_map.get(&role).cloned().unwrap_or_else(|| vec![role]))
            .filter(|r| self.catalog.admin_role(r).is_some() || self.catalog.schema_role(r).is_some())
            .filter(|r| seen.insert(r.clone()))
            .collect();
        let mut context = Map::new();
        for (variable, path) in &self.config.context {
            if let Some(value) = claim_of(claims, path) {
                context.insert(variable.clone(), value.clone());
            }
        }
        Verdict::Valid(Box::new(Principal {
            name: name.to_owned(),
            permissions: self.catalog.admin_actions_of(&roles).into_iter().collect(),
            via: Some("jwt".into()),
            roles: Some(roles),
            context: (!context.is_empty()).then_some(context),
            expires_at: claims
                .get("exp")
                .and_then(Value::as_i64)
                .map(|exp| exp.saturating_mul(1000)),
            ..Principal::default()
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::config::read_config;
    use crate::domain::jwt_config::jwt_config;
    use ring::rand::SystemRandom;
    use ring::signature::KeyPair;
    use serde_json::json;

    fn catalog() -> Arc<Catalog> {
        let yaml = r"
orm: { schemas: [{ path: northwind }] }
authorization:
  roles: { platform: { actions: [session.admin] } }
transports: { http: { port: 1 } }
";
        Arc::new(Catalog::new(
            &read_config(yaml, &|_| None).unwrap().config,
            vec!["northwind".into()],
        ))
    }

    fn b64e(bytes: &[u8]) -> String {
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
    }

    fn unsigned(head: &Value, claims: &Value) -> String {
        format!(
            "{}.{}",
            b64e(head.to_string().as_bytes()),
            b64e(claims.to_string().as_bytes())
        )
    }

    fn claims(issuer: &str, exp_in: i64) -> Value {
        let now = i64::try_from(now_secs()).unwrap();
        json!({ "iss": issuer, "aud": ["gw", "other"], "sub": "ana", "exp": now + exp_in,
            "realm_access": { "roles": ["northwind.default", "platform", "unknown"] }, "org": { "id": 7 } })
    }

    fn verifier(config: Value) -> JwtVerifier {
        JwtVerifier::new(jwt_config(Some(&config), "a", &mut Vec::new()).unwrap(), catalog())
    }

    #[tokio::test]
    async fn hs256() {
        let v = verifier(json!({ "issuer": "https://idp", "secret": "s3cret", "audience": "gw",
            "principal": { "roles": { "claim": "realm_access.roles" } }, "context": { "tenant": "org.id" } }));
        let sign = |claims: &Value, secret: &[u8]| {
            let input = unsigned(&json!({ "alg": "HS256", "typ": "JWT" }), claims);
            let tag = hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, secret), input.as_bytes());
            format!("{input}.{}", b64e(tag.as_ref()))
        };
        let Verdict::Valid(p) = v.verify(&sign(&claims("https://idp", 60), b"s3cret")).await else {
            panic!("valid")
        };
        assert_eq!(p.name, "ana");
        assert_eq!(p.roles.as_deref().unwrap(), ["northwind.default", "platform"]);
        assert!(p.permissions.contains("session.admin"));
        assert_eq!(p.context.unwrap()["tenant"], json!(7));
        assert!(p.expires_at.is_some());
        let why = |v: Verdict| match v {
            Verdict::Invalid(why) => why,
            _ => "not invalid".into(),
        };
        assert_eq!(
            why(v.verify(&sign(&claims("https://idp", 60), b"other")).await),
            "signature"
        );
        assert_eq!(
            why(v.verify(&sign(&claims("https://idp", -120), b"s3cret")).await),
            "expired"
        );
        assert_eq!(
            why(v.verify(&sign(&claims("https://evil", 60), b"s3cret")).await),
            "issuer"
        );
        let mut no_aud = claims("https://idp", 60);
        no_aud["aud"] = json!("someone");
        assert_eq!(why(v.verify(&sign(&no_aud, b"s3cret")).await), "audience");
        assert!(matches!(v.verify("an-opaque-key").await, Verdict::NotMine));
        let none = format!("{}.", unsigned(&json!({ "alg": "none" }), &claims("https://idp", 60)));
        assert_eq!(why(v.verify(&none).await), "algorithm");
    }

    #[tokio::test]
    async fn es256_with_the_keys_of_the_issuer() {
        let rng = SystemRandom::new();
        let pkcs8 = signature::EcdsaKeyPair::generate_pkcs8(&signature::ECDSA_P256_SHA256_FIXED_SIGNING, &rng).unwrap();
        let pair =
            signature::EcdsaKeyPair::from_pkcs8(&signature::ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8.as_ref(), &rng)
                .unwrap();
        let point = pair.public_key().as_ref();
        let jwks = json!({ "keys": [{ "kty": "EC", "crv": "P-256", "kid": "k1", "use": "sig",
            "x": b64e(&point[1..33]), "y": b64e(&point[33..65]) }] });
        // the issuer: its discovery and its keys
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let issuer = format!("http://{}", listener.local_addr().unwrap());
        let discovery = json!({ "issuer": issuer, "jwks_uri": format!("{issuer}/certs") });
        let app = axum::Router::new()
            .route(
                "/.well-known/openid-configuration",
                axum::routing::get(move || async move { axum::Json(discovery) }),
            )
            .route("/certs", axum::routing::get(move || async move { axum::Json(jwks) }));
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let v = verifier(json!({ "issuer": issuer, "audience": ["gw"] }));
        let sign = |kid: &str| {
            let input = unsigned(&json!({ "alg": "ES256", "kid": kid }), &claims(&issuer, 60));
            format!("{input}.{}", b64e(pair.sign(&rng, input.as_bytes()).unwrap().as_ref()))
        };
        let Verdict::Valid(p) = v.verify(&sign("k1")).await else {
            panic!("valid")
        };
        assert_eq!(p.name, "ana");
        // the roles claim by default: none here
        assert_eq!(p.roles.as_deref().unwrap(), [] as [String; 0]);
        assert!(matches!(v.verify(&sign("k2")).await, Verdict::Invalid(why) if why == "unknown key"));
        // an issuer that doesn't answer
        let down = verifier(json!({ "issuer": "http://127.0.0.1:1" }));
        assert!(matches!(down.verify(&sign("k1")).await, Verdict::Unavailable(_)));
    }

    /// A provider reached at an internal address that only answers as its public one, with roles of its own
    #[tokio::test]
    async fn the_keys_asked_as_the_issuer_and_its_roles_mapped() {
        let rng = SystemRandom::new();
        let pkcs8 = signature::EcdsaKeyPair::generate_pkcs8(&signature::ECDSA_P256_SHA256_FIXED_SIGNING, &rng).unwrap();
        let pair =
            signature::EcdsaKeyPair::from_pkcs8(&signature::ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8.as_ref(), &rng)
                .unwrap();
        let point = pair.public_key().as_ref();
        let jwks = json!({ "keys": [{ "kty": "EC", "crv": "P-256", "kid": "k1",
            "x": b64e(&point[1..33]), "y": b64e(&point[33..65]) }] });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let certs = format!("http://{}/certs", listener.local_addr().unwrap());
        let app = axum::Router::new().route(
            "/certs",
            axum::routing::get(move |headers: axum::http::HeaderMap| async move {
                let is = |name: &str, value: &str| headers.get(name).is_some_and(|v| v == value);
                if is("host", "auth.example.com") && is("x-forwarded-proto", "https") {
                    Ok(axum::Json(jwks))
                } else {
                    Err(axum::http::StatusCode::NOT_FOUND)
                }
            }),
        );
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let issuer = "https://auth.example.com";
        let claim = "https://idp.example/claims/roles";
        let token = |roles: Value| {
            let mut claims = claims(issuer, 60);
            claims[claim] = roles;
            let input = unsigned(&json!({ "alg": "ES256", "kid": "k1" }), &claims);
            format!("{input}.{}", b64e(pair.sign(&rng, input.as_bytes()).unwrap().as_ref()))
        };
        let config = |host: Value| {
            json!({ "issuer": issuer, "jwksUri": certs, "jwksHost": host,
                "principal": { "roles": { "claim": claim, "map": { "boss": ["northwind.default", "platform"], "nobody": "nothing.known" } } } })
        };
        let mapped = ["northwind.default", "platform"];
        let with = |host: Value| verifier(config(host));
        assert!(matches!(
            with(Value::Null).verify(&token(json!(["boss"]))).await,
            Verdict::Unavailable(_)
        ));
        let v = with(json!("issuer"));
        let roles = async |given: Value| match v.verify(&token(given)).await {
            Verdict::Valid(p) => p.roles.unwrap(),
            _ => panic!("valid"),
        };
        assert_eq!(roles(json!(["boss"])).await, mapped);
        // one the gateway has, given twice, is there once; one that isn't mapped keeps its name
        assert_eq!(roles(json!(["boss", "platform", "boss"])).await, mapped);
        assert_eq!(roles(json!(["platform"])).await, ["platform"]);
        assert!(roles(json!(["nobody", "stranger"])).await.is_empty());
    }
}
