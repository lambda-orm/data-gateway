//! The authentication of a request (orig: `infrastructure/output/auth/authenticators.ts`): `none`, or `local` with the
//! keys and the passwords of the users (an API key in its header, a Bearer token, Basic); `jwt`, the tokens of an
//! identity provider; `methods`, several in order (the first that recognizes the credential decides).

use std::sync::Arc;

use axum::http::HeaderMap;
use base64::Engine;

use super::jwt::{JwtVerifier, Verdict};
use crate::application::catalog::Catalog;
use crate::domain::auth::Principal;
use crate::domain::config::AuthenticationConfig;
use crate::domain::jwt_config::jwt_config;

/// A refused credential: its status, why, and the WWW-Authenticate of the 401
#[derive(Debug, Clone)]
pub struct Refusal {
    pub status: u16,
    pub message: String,
    pub challenge: Option<String>,
}

enum Outcome {
    Valid(Box<Principal>),
    /// recognized: the request brought a credential of its kind
    Invalid {
        reason: String,
        recognized: bool,
    },
    /// what checks it can't be reached (the keys of an issuer): 503
    Unavailable(String),
}

/// An authentication ready to run: a jwt with its verifier (its keys, cached)
#[derive(Clone, Debug)]
enum Method {
    None,
    Local(AuthenticationConfig),
    Jwt(Arc<JwtVerifier>),
    Methods(Vec<Method>),
}

impl Method {
    fn of(config: &AuthenticationConfig, catalog: &Arc<Catalog>) -> Method {
        match config.adapter.as_str() {
            "none" => Method::None,
            "methods" => Method::Methods(config.methods.iter().map(|m| Method::of(m, catalog)).collect()),
            "jwt" => match jwt_config(config.jwt.as_ref(), "authentication", &mut Vec::new()) {
                Some(jwt) => Method::Jwt(Arc::new(JwtVerifier::new(jwt, Arc::clone(catalog)))),
                // the configuration was checked on start: a jwt that is not valid lets nobody in
                None => Method::Methods(Vec::new()),
            },
            _ => Method::Local(config.clone()),
        }
    }
}

#[derive(Clone, Debug)]
pub struct Authenticator {
    config: AuthenticationConfig,
    method: Method,
    catalog: Arc<Catalog>,
}

fn header<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .trim()
}

impl Authenticator {
    pub fn new(config: AuthenticationConfig, catalog: Arc<Catalog>) -> Self {
        Authenticator {
            method: Method::of(&config, &catalog),
            config,
            catalog,
        }
    }

    pub fn is_none(&self) -> bool {
        self.config.adapter == "none"
    }

    /// How a client sends its credential (for the OpenAPI document): apikey and its header, bearer, basic
    pub fn scheme(&self) -> (&str, String) {
        let kind = if self.config.adapter == "jwt" {
            "bearer"
        } else {
            self.config.kind.as_deref().unwrap_or("apikey")
        };
        (
            kind,
            self.config
                .header
                .clone()
                .unwrap_or_else(|| "x-api-key".into())
                .to_lowercase(),
        )
    }

    pub async fn authenticate(&self, headers: &HeaderMap) -> Result<Principal, Refusal> {
        let outcome = match &self.method {
            Method::Methods(methods) => {
                let mut reasons = Vec::new();
                let mut decided = None;
                for method in methods {
                    match self.run(method, headers).await {
                        Outcome::Invalid {
                            reason,
                            recognized: false,
                        } => reasons.push(reason),
                        other => {
                            decided = Some(other);
                            break;
                        }
                    }
                }
                decided.unwrap_or_else(|| Outcome::Invalid {
                    reason: if reasons.is_empty() {
                        "a valid credential is required".into()
                    } else {
                        reasons.join("; or ")
                    },
                    recognized: false,
                })
            }
            method => self.run(method, headers).await,
        };
        match outcome {
            Outcome::Valid(principal) => Ok(*principal),
            Outcome::Invalid { reason, .. } => Err(Refusal {
                status: 401,
                message: reason,
                challenge: None,
            }),
            Outcome::Unavailable(reason) => Err(Refusal {
                status: 503,
                message: reason,
                challenge: None,
            }),
        }
    }

    /// One method (methods don't nest)
    async fn run(&self, method: &Method, headers: &HeaderMap) -> Outcome {
        match method {
            Method::None => Outcome::Valid(Box::new(Principal::anonymous())),
            Method::Methods(_) => Outcome::Invalid {
                reason: "a valid credential is required".into(),
                recognized: false,
            },
            Method::Jwt(verifier) => {
                let token = header(headers, "authorization")
                    .strip_prefix("Bearer ")
                    .unwrap_or_default()
                    .trim();
                match verifier.verify(token).await {
                    Verdict::Valid(principal) => Outcome::Valid(principal),
                    Verdict::NotMine => Outcome::Invalid {
                        reason: "a valid token is required (Authorization: Bearer <JWT>)".into(),
                        recognized: false,
                    },
                    Verdict::Invalid(why) => Outcome::Invalid {
                        reason: format!("the token is not valid: {why}"),
                        recognized: true,
                    },
                    Verdict::Unavailable(why) => Outcome::Unavailable(format!("the token can't be checked now: {why}")),
                }
            }
            Method::Local(config) => match config.kind.as_deref().unwrap_or("apikey") {
                "bearer" => {
                    let token = header(headers, "authorization")
                        .strip_prefix("Bearer ")
                        .unwrap_or_default()
                        .trim();
                    self.of_key(token, "bearer", "a valid key is required (Authorization: Bearer <key>)")
                }
                "basic" => self.basic(headers),
                _ => {
                    let name = config
                        .header
                        .clone()
                        .unwrap_or_else(|| "x-api-key".into())
                        .to_lowercase();
                    let value = header(headers, &name).to_owned();
                    self.of_key(&value, "apikey", &format!("a valid API key is required ({name})"))
                }
            },
        }
    }

    fn of_key(&self, value: &str, via: &str, reason: &str) -> Outcome {
        match self.catalog.by_key(value) {
            Some((name, user, key)) => {
                Outcome::Valid(Box::new(self.catalog.principal_of(&name, &user, via, Some(key))))
            }
            None => Outcome::Invalid {
                reason: reason.to_owned(),
                recognized: !value.is_empty(),
            },
        }
    }

    fn basic(&self, headers: &HeaderMap) -> Outcome {
        let reason = "a valid user and password are required (Authorization: Basic)".to_owned();
        let Some(encoded) = header(headers, "authorization").strip_prefix("Basic ") else {
            return Outcome::Invalid {
                reason,
                recognized: false,
            };
        };
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(encoded.trim())
            .ok()
            .and_then(|b| String::from_utf8(b).ok())
            .unwrap_or_default();
        if let Some((name, password)) = decoded.split_once(':')
            && let Some(user) = self.catalog.by_password(name, password)
        {
            return Outcome::Valid(Box::new(self.catalog.principal_of(name, &user, "basic", None)));
        }
        Outcome::Invalid {
            reason,
            recognized: true,
        }
    }
}

/// The subprotocol a browser's WebSocket offers: `lambdaorm`
pub const PROTOCOL: &str = "lambdaorm";

fn offered(headers: &HeaderMap) -> Vec<String> {
    headers
        .get_all("sec-websocket-protocol")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .map(|p| p.trim().to_owned())
        .collect()
}

/// The headers a browser's WebSocket carries in its subprotocols (`lambdaorm.headers.<base64url of a JSON>`), added
/// to those of the request
pub fn with_protocol_headers(headers: &HeaderMap) -> HeaderMap {
    let mut out = headers.clone();
    let prefix = format!("{PROTOCOL}.headers.");
    let Some(carried) = offered(headers).into_iter().find(|p| p.starts_with(&prefix)) else {
        return out;
    };
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(carried[prefix.len()..].trim_end_matches('='))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    if let Some(serde_json::Value::Object(map)) = decoded {
        for (name, value) in map {
            if let (Some(value), Ok(name)) = (value.as_str(), axum::http::HeaderName::try_from(name.to_lowercase()))
                && !out.contains_key(&name)
                && let Ok(value) = axum::http::HeaderValue::from_str(value)
            {
                out.insert(name, value);
            }
        }
    }
    out
}

/// The token of a session carried by the subprotocols (`lambdaorm.session.<token>`)
pub fn session_from_protocols(headers: &HeaderMap) -> Option<String> {
    let prefix = format!("{PROTOCOL}.session.");
    offered(headers)
        .into_iter()
        .find_map(|p| p.strip_prefix(&prefix).map(str::to_owned))
        .filter(|t| !t.is_empty())
}

/// Whether the client offered `lambdaorm` (then it is answered)
pub fn offers_protocol(headers: &HeaderMap) -> bool {
    offered(headers).iter().any(|p| p == PROTOCOL)
}
