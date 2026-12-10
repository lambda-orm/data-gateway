//! The sessions of management (orig: `application/session/sessionService.ts`): a login with a credential gives a token,
//! and every request of the IDE carries the token instead of the credential. Kept in memory (this replica): a restart
//! ends them, and the IDE logs in again with its key.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::broadcast;

use super::catalog::Catalog;
use super::schemas::{iso_of_ms, now_ms};
use crate::domain::auth::{Choice, Principal, wildcard_matches};
use crate::domain::config::SessionsConfig;
use crate::domain::error::{GatewayError, GatewayResult};

/// lastSeenAt is written at most this often per session
const TOUCH_EVERY_MS: i64 = 60_000;
/// an ended session is kept this long (for its 401 with the reason)
const KEEP_ENDED_MS: i64 = 24 * 3_600_000;
/// session.expiring: this long before the end of its lifetime
pub const EXPIRING_NOTICE_MS: i64 = 2 * 60_000;

#[derive(Clone, Debug)]
pub struct Session {
    pub id: String,
    pub credential: String,
    pub principal: Principal,
    pub created_at: i64,
    pub last_seen_at: i64,
    pub expires_at: i64,
    pub choices: BTreeMap<String, Choice>,
    pub ip: Option<String>,
    pub client: Option<Value>,
    pub activity: Option<Value>,
    pub revoked_at: Option<i64>,
    pub revoked_by: Option<String>,
}

/// Why a session can't be used any more
enum End {
    Revoked { by: Option<String>, at: i64 },
    Idle(i64),
    Lifetime(i64),
}

fn session_error(end: &End) -> GatewayError {
    match end {
        End::Revoked { by, at } => GatewayError::new(
            401,
            "SessionRevokedError",
            if by.as_deref() == Some("limit") {
                format!(
                    "the session was closed at {}: its credential went over sessions.maxPerCredential; log in again",
                    iso_of_ms(*at)
                )
            } else {
                format!(
                    "the session was revoked{} at {}; log in again",
                    by.as_ref().map(|b| format!(" by \"{b}\"")).unwrap_or_default(),
                    iso_of_ms(*at)
                )
            },
        ),
        End::Idle(at) => GatewayError::new(
            401,
            "SessionExpiredError",
            format!(
                "the session expired at {}: no request within sessions.idleTimeout; log in again",
                iso_of_ms(*at)
            ),
        ),
        End::Lifetime(at) => GatewayError::new(
            401,
            "SessionExpiredError",
            format!(
                "the session expired at {}: sessions.maxLifetime, or the token it logged in with; log in again",
                iso_of_ms(*at)
            ),
        ),
    }
}

pub fn session_required() -> GatewayError {
    GatewayError::new(
        401,
        "SessionRequiredError",
        "management needs a session: log in with POST /sessions and send its token in X-Data-Gateway-Session",
    )
}

/// What a valid session gives a request: who it is, and the session itself
#[derive(Clone, Debug)]
pub struct Authenticated {
    pub principal: Principal,
    pub session: Session,
}

#[derive(Default)]
struct Store {
    sessions: HashMap<String, Session>,
    by_hash: HashMap<String, String>,
    /// how many sockets of events each session has open here
    connected: HashMap<String, usize>,
}

pub struct SessionService {
    settings: SessionsConfig,
    store: Mutex<Store>,
    /// a session that can't be used any more (logout, revoked, limit): its WebSocket of events closes
    pub ended: broadcast::Sender<(String, GatewayError)>,
}

impl std::fmt::Debug for SessionService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SessionService").finish_non_exhaustive()
    }
}

fn token_hash(token: &str) -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(token.as_bytes()))
}

fn random_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

impl SessionService {
    pub fn new(settings: SessionsConfig) -> Self {
        SessionService {
            settings,
            store: Mutex::new(Store::default()),
            ended: broadcast::channel(64).0,
        }
    }

    pub fn idle_timeout_ms(&self) -> u64 {
        self.settings.idle_timeout_ms
    }

    fn end_of(&self, session: &Session, now: i64) -> Option<End> {
        if let Some(at) = session.revoked_at {
            return Some(
                match session.revoked_by.as_deref().and_then(|b| b.strip_prefix("expired:")) {
                    Some("idle") => End::Idle(at),
                    Some(_) => End::Lifetime(at),
                    None => End::Revoked {
                        by: session.revoked_by.clone(),
                        at,
                    },
                },
            );
        }
        if now >= session.expires_at {
            return Some(End::Lifetime(session.expires_at));
        }
        let idle_end = session.last_seen_at + self.settings.idle_timeout_ms as i64;
        (now >= idle_end).then_some(End::Idle(idle_end))
    }

    fn revoke_in(store: &mut Store, id: &str, by: &str, at: i64) {
        if let Some(session) = store.sessions.get_mut(id) {
            session.revoked_at = Some(at);
            session.revoked_by = Some(by.to_owned());
        }
    }

    /// A credential already validated by the authenticator of management becomes a session
    pub fn login(&self, principal: &Principal, client: Option<Value>, ip: Option<String>) -> (Session, String) {
        let now = now_ms();
        let mut store = self.store.lock().expect("sessions");
        // the ended ones go after a while
        let old: Vec<String> = store
            .sessions
            .values()
            .filter(|s| s.revoked_at.is_some_and(|at| now - at > KEEP_ENDED_MS))
            .map(|s| s.id.clone())
            .collect();
        for id in old {
            store.sessions.remove(&id);
            store.by_hash.retain(|_, v| *v != id);
        }
        if self.settings.max_per_credential > 0 {
            // over the limit, the oldest sessions of that credential go (not the new login)
            let mut live: Vec<(i64, String)> = store
                .sessions
                .values()
                .filter(|s| s.credential == principal.name && self.end_of(s, now).is_none())
                .map(|s| (s.created_at, s.id.clone()))
                .collect();
            live.sort();
            let over = (live.len() + 1).saturating_sub(self.settings.max_per_credential);
            for (_, id) in live.into_iter().take(over) {
                Self::revoke_in(&mut store, &id, "limit", now);
                let _ = self.ended.send((
                    id,
                    session_error(&End::Revoked {
                        by: Some("limit".into()),
                        at: now,
                    }),
                ));
            }
        }
        let token = random_token();
        let session = Session {
            id: uuid::Uuid::new_v4().to_string(),
            credential: principal.name.clone(),
            principal: principal.clone(),
            created_at: now,
            last_seen_at: now,
            expires_at: now + self.settings.max_lifetime_ms as i64,
            choices: BTreeMap::new(),
            ip,
            client,
            activity: None,
            revoked_at: None,
            revoked_by: None,
        };
        store.by_hash.insert(token_hash(&token), session.id.clone());
        store.sessions.insert(session.id.clone(), session.clone());
        (session, token)
    }

    /// The session of a token, valid now; else the 401 that says why. Renews its inactivity (at most once a minute).
    /// Who it is comes from the catalog now: a user removed ends its sessions.
    pub fn authenticate(
        &self,
        token: Option<&str>,
        ip: Option<&str>,
        catalog: &Catalog,
    ) -> GatewayResult<Authenticated> {
        let token = token.filter(|t| !t.is_empty()).ok_or_else(session_required)?;
        let now = now_ms();
        let mut store = self.store.lock().expect("sessions");
        let id = store
            .by_hash
            .get(&token_hash(token))
            .cloned()
            .ok_or_else(session_required)?;
        let session = store.sessions.get(&id).cloned().ok_or_else(session_required)?;
        if let Some(end) = self.end_of(&session, now) {
            if session.revoked_at.is_none() {
                let reason = if matches!(end, End::Idle(_)) {
                    "expired:idle"
                } else {
                    "expired:lifetime"
                };
                Self::revoke_in(&mut store, &id, reason, now);
            }
            return Err(session_error(&end));
        }
        let session = {
            let stored = store.sessions.get_mut(&id).expect("the session");
            if now - stored.last_seen_at >= TOUCH_EVERY_MS || ip.is_some_and(|ip| stored.ip.as_deref() != Some(ip)) {
                stored.last_seen_at = now;
                if let Some(ip) = ip {
                    stored.ip = Some(ip.to_owned());
                }
            }
            stored.clone()
        };
        let mut principal = catalog.current_of(&session.principal).ok_or_else(session_required)?;
        principal.choices = session.choices.clone();
        Ok(Authenticated { principal, session })
    }

    /// Of the sessions of some sockets, the ones that ended and why
    pub fn check(&self, ids: &[String]) -> Vec<(String, GatewayError)> {
        let now = now_ms();
        let store = self.store.lock().expect("sessions");
        ids.iter()
            .filter_map(|id| match store.sessions.get(id) {
                None => Some((id.clone(), session_required())),
                Some(s) => self.end_of(s, now).map(|end| (id.clone(), session_error(&end))),
            })
            .collect()
    }

    /// How long until session.expiring; 0 if it is already due
    pub fn expiring_in_ms(&self, session: &Session) -> i64 {
        (session.expires_at - EXPIRING_NOTICE_MS - now_ms()).max(0)
    }

    pub fn connected(&self, id: &str, open: bool) {
        let mut store = self.store.lock().expect("sessions");
        let count = store.connected.entry(id.to_owned()).or_default();
        if open {
            *count += 1;
        } else {
            *count = count.saturating_sub(1);
        }
    }

    fn listed(&self, session: &Session, current: &str, store: &Store) -> Value {
        let mut out = Map::new();
        out.insert("id".into(), Value::from(session.id.as_str()));
        out.insert("credential".into(), Value::from(session.credential.as_str()));
        out.insert("createdAt".into(), Value::from(iso_of_ms(session.created_at)));
        out.insert("lastSeenAt".into(), Value::from(iso_of_ms(session.last_seen_at)));
        out.insert("expiresAt".into(), Value::from(iso_of_ms(session.expires_at)));
        if let Some(via) = &session.principal.via {
            out.insert("via".into(), Value::from(via.as_str()));
        }
        if let Some(roles) = &session.principal.roles {
            out.insert("roles".into(), json!(roles));
        }
        if !session.choices.is_empty() {
            out.insert("choices".into(), json!(session.choices));
        }
        if let Some(ip) = &session.ip {
            out.insert("ip".into(), Value::from(ip.as_str()));
        }
        if let Some(client) = &session.client {
            out.insert("client".into(), client.clone());
        }
        if let Some(activity) = &session.activity {
            out.insert("activity".into(), activity.clone());
        }
        out.insert("current".into(), Value::Bool(session.id == current));
        out.insert(
            "connected".into(),
            Value::Bool(store.connected.get(&session.id).is_some_and(|n| *n > 0)),
        );
        Value::Object(out)
    }

    pub fn current(&self, auth: &Authenticated) -> Value {
        let store = self.store.lock().expect("sessions");
        let session = store.sessions.get(&auth.session.id).unwrap_or(&auth.session);
        self.listed(session, &auth.session.id, &store)
    }

    /// What the session works with in a schema: one of its roles of λORM there (`roles`: the ones it has) and a
    /// stage; without a view, what it had chosen is forgotten
    pub fn choose(&self, auth: &Authenticated, schema: &str, choice: &Value, roles: &[String]) -> GatewayResult<Value> {
        let text = |key: &str| -> GatewayResult<Option<String>> {
            match choice.get(key) {
                None | Some(Value::Null) => Ok(None),
                Some(Value::String(s)) if s.is_empty() => Ok(None),
                Some(Value::String(s)) if s.len() <= 200 => Ok(Some(s.clone())),
                _ => Err(GatewayError::bad_request(format!("{key} is a name"))),
            }
        };
        let view = text("view")?;
        let stage = text("stage")?;
        if let Some(view) = &view {
            let same = |a: &str, b: &str| {
                a == b || (["default", "default.owner"].contains(&a) && ["default", "default.owner"].contains(&b))
            };
            if !roles.iter().any(|r| same(r, view) || wildcard_matches(r, view)) {
                return Err(GatewayError::forbidden(format!(
                    "\"{}\" has no role {view} in the schema \"{}\" ({})",
                    auth.principal.name,
                    if schema.is_empty() { "/" } else { schema },
                    if roles.is_empty() {
                        "none".to_owned()
                    } else {
                        roles.join(", ")
                    }
                )));
            }
        }
        let mut store = self.store.lock().expect("sessions");
        let session = store.sessions.get_mut(&auth.session.id).ok_or_else(session_required)?;
        if view.is_some() || stage.is_some() {
            session.choices.insert(schema.to_owned(), Choice { view, stage });
        } else {
            session.choices.remove(schema);
        }
        Ok(json!(session.choices))
    }

    /// What the IDE is looking at (session.activity)
    pub fn activity(&self, id: &str, activity: &Value) {
        let text = |key: &str| {
            activity
                .get(key)
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(|s| Value::from(s.chars().take(200).collect::<String>()))
        };
        let mut clean = Map::new();
        for key in ["schema", "tab"] {
            if let Some(v) = text(key) {
                clean.insert(key.into(), v);
            }
        }
        if let Some(session) = self.store.lock().expect("sessions").sessions.get_mut(id) {
            session.activity = Some(Value::Object(clean));
        }
    }

    fn end(&self, store: &mut Store, id: &str, by: &str) {
        let now = now_ms();
        Self::revoke_in(store, id, by, now);
        let _ = self.ended.send((
            id.to_owned(),
            session_error(&End::Revoked {
                by: Some(by.to_owned()),
                at: now,
            }),
        ));
    }

    pub fn logout(&self, auth: &Authenticated) {
        let mut store = self.store.lock().expect("sessions");
        self.end(&mut store, &auth.session.id, &auth.session.credential);
    }

    /// One's own sessions; with all, every credential's (session.admin). Only the ones that can still be used.
    pub fn list(&self, auth: &Authenticated, all: bool) -> GatewayResult<Value> {
        if all && !auth.principal.has("session.admin") {
            return Err(GatewayError::lacks(&auth.principal.name, "session.admin"));
        }
        let now = now_ms();
        let store = self.store.lock().expect("sessions");
        let mut live: Vec<&Session> = store
            .sessions
            .values()
            .filter(|s| (all || s.credential == auth.session.credential) && self.end_of(s, now).is_none())
            .collect();
        live.sort_by(|a, b| {
            a.credential
                .cmp(&b.credential)
                .then(b.last_seen_at.cmp(&a.last_seen_at))
        });
        Ok(Value::Array(
            live.into_iter()
                .map(|s| self.listed(s, &auth.session.id, &store))
                .collect(),
        ))
    }

    /// Revokes a session: one's own credential's, or any with session.admin
    pub fn revoke(&self, auth: &Authenticated, id: &str) -> GatewayResult<()> {
        let mut store = self.store.lock().expect("sessions");
        let session = store
            .sessions
            .get(id)
            .filter(|s| s.revoked_at.is_none())
            .ok_or_else(|| {
                GatewayError::not_found(format!("there is no session \"{id}\" (it may have ended already)"))
            })?;
        if session.credential != auth.session.credential && !auth.principal.has("session.admin") {
            return Err(GatewayError::lacks(&auth.principal.name, "session.admin"));
        }
        self.end(&mut store, id, &auth.session.credential);
        Ok(())
    }

    /// Revokes every session of a credential (but the caller's own with except_current)
    pub fn revoke_credential(
        &self,
        auth: &Authenticated,
        credential: &str,
        except_current: bool,
    ) -> GatewayResult<Value> {
        if credential != auth.session.credential && !auth.principal.has("session.admin") {
            return Err(GatewayError::lacks(&auth.principal.name, "session.admin"));
        }
        let now = now_ms();
        let mut store = self.store.lock().expect("sessions");
        let ids: Vec<String> = store
            .sessions
            .values()
            .filter(|s| s.credential == credential && self.end_of(s, now).is_none())
            .filter(|s| !(except_current && s.id == auth.session.id))
            .map(|s| s.id.clone())
            .collect();
        for id in &ids {
            self.end(&mut store, id, &auth.session.credential);
        }
        Ok(json!({ "revoked": ids.len() }))
    }
}
