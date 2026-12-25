//! The sessions of management (orig: `application/session/sessionService.ts`): a login with a credential gives a token,
//! and every request of the IDE (or of dgw) carries the token instead of the credential.
//!
//! They are kept by a `SessionStore`: the state of the gateway (docs/GATEWAY_STATE.md), which every replica on the same
//! database shares and which survives a restart, or the memory of this replica when there is no state. Across replicas:
//! a request reads its session from the store, so a revocation is seen at once by HTTP in any replica; a WebSocket of
//! events checks its session every 5 s; which sessions have a socket open, each replica writes every 15 s.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};

use futures::future::BoxFuture;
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
/// what a connection is doing is written at most this often, as the IDE tells its own
const ACTIVITY_EVERY_MS: i64 = 10_000;
/// an ended session is kept this long (for its 401 with the reason)
const KEEP_ENDED_MS: i64 = 24 * 3_600_000;
/// session.expiring: this long before the end of its lifetime
pub const EXPIRING_NOTICE_MS: i64 = 2 * 60_000;
/// how often a replica writes which sessions have a socket open in it
pub const CONNECTIONS_EVERY_MS: i64 = 15_000;
/// a session is connected if a replica saw its socket this recently
const CONNECTED_WITHIN_MS: i64 = 45_000;
/// how often the ended sessions are removed
pub const PURGE_EVERY_MS: i64 = 10 * 60_000;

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

/// Where the sessions are kept. Every write is of one field (or one row), so two replicas don't undo each other's: a
/// touch never brings back a revoked session.
pub trait SessionStore: Send + Sync {
    /// where it keeps them, for the log
    fn described(&self) -> String;
    fn create<'a>(&'a self, session: &'a Session, token_hash: &'a str) -> BoxFuture<'a, GatewayResult<()>>;
    fn by_token_hash<'a>(&'a self, token_hash: &'a str) -> BoxFuture<'a, GatewayResult<Option<Session>>>;
    fn by_id<'a>(&'a self, id: &'a str) -> BoxFuture<'a, GatewayResult<Option<Session>>>;
    /// the ones not revoked (they may have expired), of a credential or of all
    fn active<'a>(&'a self, credential: Option<&'a str>) -> BoxFuture<'a, GatewayResult<Vec<Session>>>;
    fn touch<'a>(&'a self, id: &'a str, at: i64, ip: Option<&'a str>) -> BoxFuture<'a, GatewayResult<()>>;
    /// only if it is not revoked yet: the first reason stays
    fn revoke<'a>(&'a self, id: &'a str, by: &'a str, at: i64) -> BoxFuture<'a, GatewayResult<()>>;
    fn set_activity<'a>(&'a self, id: &'a str, activity: &'a Value) -> BoxFuture<'a, GatewayResult<()>>;
    fn set_choices<'a>(
        &'a self,
        id: &'a str,
        choices: &'a BTreeMap<String, Choice>,
    ) -> BoxFuture<'a, GatewayResult<()>>;
    /// a session renewed: who it is now (from a new credential) and until when
    fn renew<'a>(&'a self, id: &'a str, principal: &'a Principal, expires_at: i64) -> BoxFuture<'a, GatewayResult<()>>;
    /// the sessions with a socket open in a replica, now (it replaces what that replica said before)
    fn mark_connected<'a>(&'a self, replica: &'a str, ids: &'a [String], at: i64) -> BoxFuture<'a, GatewayResult<()>>;
    /// the sessions some replica saw connected since then
    fn connected_since(&self, since: i64) -> BoxFuture<'_, GatewayResult<HashSet<String>>>;
    /// removes the sessions that ended before then (and the old connections)
    fn purge(&self, ended_before: i64) -> BoxFuture<'_, GatewayResult<()>>;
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

/// The principal of `adapter: none` (`Principal::anonymous`): no roles, not from a token
fn is_anonymous(principal: &Principal) -> bool {
    principal.roles.is_none() && principal.via.as_deref() != Some("jwt") && principal.name == "anonymous"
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

pub struct SessionService {
    settings: SessionsConfig,
    store: Arc<dyn SessionStore>,
    /// this replica, in the connections it writes
    replica: String,
    /// how many sockets of events each session has open in this replica
    connected: Mutex<HashMap<String, usize>>,
    /// the connections seen by this replica (REST, WebSocket, MCP with a credential, not a session of management):
    /// by what tells one from another, its session and when it was last written (`seen`)
    seen: Arc<Mutex<HashMap<String, Seen>>>,
    /// a session that can't be used any more (logout, revoked, limit): its WebSocket of events closes (in this
    /// replica; the others see it in their check)
    pub ended: broadcast::Sender<(String, GatewayError)>,
    /// the authentication of management lets in who brings no credential (`none`): else a session of the anonymous,
    /// kept from when it did, is not valid any more
    anonymous: bool,
}

impl std::fmt::Debug for SessionService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SessionService")
            .field("store", &self.store.described())
            .finish_non_exhaustive()
    }
}

pub fn token_hash(token: &str) -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(token.as_bytes()))
}

fn random_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// Whether a session is there and was not revoked. A store that doesn't answer doesn't end it
async fn is_live(store: &dyn SessionStore, id: &str) -> bool {
    match store.by_id(id).await {
        Ok(session) => session.is_some_and(|s| s.revoked_at.is_none()),
        Err(_) => true,
    }
}

/// A connection seen: its session, when it was last written to the store and what it was doing then
#[derive(Clone, Debug)]
struct Seen {
    id: String,
    written_at: i64,
    expires_at: i64,
    activity: Option<Value>,
    activity_at: i64,
    /// its last activity is about to be written
    writing: bool,
}

/// What a session is doing, as it is kept: its schema and its tab (the IDE) or what it called (a connection), 200
/// characters each
fn clean_activity(activity: &Value) -> Value {
    let mut clean = Map::new();
    for key in ["schema", "tab"] {
        if let Some(v) = activity.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()) {
            clean.insert(key.into(), Value::from(v.chars().take(200).collect::<String>()));
        }
    }
    Value::Object(clean)
}

/// A session that is a connection (REST, WebSocket, MCP), not a login of management: `client.connection`
pub fn is_connection(session: &Session) -> bool {
    session
        .client
        .as_ref()
        .and_then(|c| c.get("connection"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

impl SessionService {
    pub fn new(settings: SessionsConfig, store: Arc<dyn SessionStore>) -> Self {
        SessionService {
            settings,
            store,
            replica: uuid::Uuid::new_v4().simple().to_string(),
            connected: Mutex::new(HashMap::new()),
            seen: Arc::default(),
            ended: broadcast::channel(64).0,
            anonymous: true,
        }
    }

    /// Whether the authentication of management lets the anonymous in (`none`): its sessions are valid only then
    pub fn admitting_anonymous(mut self, admitted: bool) -> Self {
        self.anonymous = admitted;
        self
    }

    /// Where the sessions are kept
    pub fn described(&self) -> String {
        self.store.described()
    }

    pub fn idle_timeout_ms(&self) -> u64 {
        self.settings.idle_timeout_ms
    }

    /// What keeps the sessions up to date in the store while the gateway runs: the sockets of this replica every 15 s,
    /// and the ended sessions removed every 10 min
    pub fn spawn_upkeep(self: &Arc<Self>) {
        let service = Arc::clone(self);
        tokio::spawn(async move {
            let mut connections = tokio::time::interval(std::time::Duration::from_millis(CONNECTIONS_EVERY_MS as u64));
            let mut purge = tokio::time::interval(std::time::Duration::from_millis(PURGE_EVERY_MS as u64));
            loop {
                tokio::select! {
                    _ = connections.tick() => {
                        let ids = service.open_here();
                        if let Err(e) = service.store.mark_connected(&service.replica, &ids, now_ms()).await {
                            crate::infrastructure::log::warn(&format!("management: the connections of the sessions: {}", e.message));
                        }
                    }
                    _ = purge.tick() => {
                        if let Err(e) = service.store.purge(now_ms() - KEEP_ENDED_MS).await {
                            crate::infrastructure::log::warn(&format!("management: removing the ended sessions: {}", e.message));
                        }
                    }
                }
            }
        });
    }

    fn open_here(&self) -> Vec<String> {
        let connected = self.connected.lock().expect("sessions");
        connected
            .iter()
            .filter(|(_, n)| **n > 0)
            .map(|(id, _)| id.clone())
            .collect()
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

    /// A credential already validated by the authenticator of management becomes a session
    pub async fn login(
        &self,
        principal: &Principal,
        client: Option<Value>,
        ip: Option<String>,
    ) -> GatewayResult<(Session, String)> {
        let now = now_ms();
        if self.settings.max_per_credential > 0 {
            // over the limit, the oldest sessions of that credential go (not the new login)
            let mut live: Vec<(i64, String)> = self
                .store
                .active(Some(&principal.name))
                .await?
                .into_iter()
                .filter(|s| self.end_of(s, now).is_none() && !is_connection(s))
                .map(|s| (s.created_at, s.id))
                .collect();
            live.sort();
            let over = (live.len() + 1).saturating_sub(self.settings.max_per_credential);
            for (_, id) in live.into_iter().take(over) {
                self.end(&id, "limit", now).await?;
            }
        }
        let token = random_token();
        let session = Session {
            id: uuid::Uuid::new_v4().to_string(),
            credential: principal.name.clone(),
            principal: principal.clone(),
            created_at: now,
            last_seen_at: now,
            expires_at: self.until(now, principal),
            choices: BTreeMap::new(),
            ip,
            client,
            activity: None,
            revoked_at: None,
            revoked_by: None,
        };
        self.store.create(&session, &token_hash(&token)).await?;
        Ok((session, token))
    }

    /// The session of a token, valid now; else the 401 that says why. Renews its inactivity (at most once a minute).
    /// Who it is comes from the catalog now: a user removed ends its sessions.
    pub async fn authenticate(
        &self,
        token: Option<&str>,
        ip: Option<&str>,
        catalog: &Catalog,
    ) -> GatewayResult<Authenticated> {
        let token = token.filter(|t| !t.is_empty()).ok_or_else(session_required)?;
        let now = now_ms();
        let mut session = self
            .store
            .by_token_hash(&token_hash(token))
            .await?
            .ok_or_else(session_required)?;
        if !self.anonymous && is_anonymous(&session.principal) {
            // logged in when management had no authentication: now it asks for a credential
            if session.revoked_at.is_none() {
                self.store.revoke(&session.id, "authentication", now).await?;
            }
            return Err(session_required());
        }
        if let Some(end) = self.end_of(&session, now) {
            if session.revoked_at.is_none() {
                let reason = if matches!(end, End::Idle(_)) {
                    "expired:idle"
                } else {
                    "expired:lifetime"
                };
                self.store.revoke(&session.id, reason, now).await?;
            }
            return Err(session_error(&end));
        }
        let new_ip = ip.filter(|ip| session.ip.as_deref() != Some(*ip));
        if now - session.last_seen_at >= TOUCH_EVERY_MS || new_ip.is_some() {
            self.store.touch(&session.id, now, new_ip).await?;
            session.last_seen_at = now;
            if let Some(ip) = new_ip {
                session.ip = Some(ip.to_owned());
            }
        }
        let mut principal = catalog.current_of(&session.principal).ok_or_else(session_required)?;
        principal.choices = session.choices.clone();
        Ok(Authenticated { principal, session })
    }

    /// Of the sessions of some sockets, the ones that ended and why
    pub async fn check(&self, ids: &[String]) -> Vec<(String, GatewayError)> {
        let now = now_ms();
        let mut ended = Vec::new();
        for id in ids {
            match self.store.by_id(id).await {
                Ok(None) => ended.push((id.clone(), session_required())),
                Ok(Some(s)) => {
                    if let Some(end) = self.end_of(&s, now) {
                        ended.push((id.clone(), session_error(&end)));
                    }
                }
                // the store doesn't answer: the socket stays until it can tell
                Err(_) => {}
            }
        }
        ended
    }

    /// How long until session.expiring; 0 if it is already due
    pub fn expiring_in_ms(&self, session: &Session) -> i64 {
        (session.expires_at - EXPIRING_NOTICE_MS - now_ms()).max(0)
    }

    /// A socket of events of a session opened or closed in this replica
    pub fn connected(&self, id: &str, open: bool) {
        let mut connected = self.connected.lock().expect("sessions");
        let count = connected.entry(id.to_owned()).or_default();
        if open {
            *count += 1;
        } else {
            *count = count.saturating_sub(1);
            if *count == 0 {
                connected.remove(id);
            }
        }
    }

    /// A request of a connection that is not a session of management (REST, WebSocket, MCP, with its credential each
    /// time): it is listed among the sessions, with its user, its roles, its transport and its client, while it is
    /// active (docs/DATA_GATEWAY_SESSIONS_PLAN.md §7). One connection = the same credential, key, transport, client and
    /// IP; written at most once a minute, and what it is doing at most every 10 s, without the request waiting for it; a
    /// new one after the idle timeout. Its token is random and never given: it can't be used to enter management. Returns its id (for `connected` of a socket).
    pub async fn seen(
        &self,
        principal: &Principal,
        client: Value,
        ip: Option<String>,
        activity: Option<Value>,
    ) -> Option<String> {
        let now = now_ms();
        let text = |k: &str| client.get(k).and_then(Value::as_str).unwrap_or_default().to_owned();
        let fingerprint = [
            principal.name.clone(),
            principal.key.clone().unwrap_or_default(),
            principal.via.clone().unwrap_or_default(),
            text("transport"),
            text("userAgent"),
            ip.clone().unwrap_or_default(),
        ]
        .join("\u{0}");
        let activity = activity.map(|a| clean_activity(&a));
        let (known, idle, due) = {
            let mut seen = self.seen.lock().expect("sessions");
            match seen.get_mut(&fingerprint) {
                None => (None, false, false),
                Some(known) => {
                    let idle =
                        now - known.written_at >= self.settings.idle_timeout_ms as i64 || now >= known.expires_at;
                    let due = now - known.written_at >= TOUCH_EVERY_MS;
                    if !idle {
                        if due {
                            // this request writes it: the others that come meanwhile don't
                            known.written_at = now;
                        }
                        if activity.is_some() && activity != known.activity {
                            known.activity.clone_from(&activity);
                            if !known.writing {
                                known.writing = true;
                                let wait = (known.activity_at + ACTIVITY_EVERY_MS - now).clamp(0, ACTIVITY_EVERY_MS);
                                self.write_activity(fingerprint.clone(), known.id.clone(), wait as u64);
                            }
                        }
                    }
                    (Some(known.id.clone()), idle, due)
                }
            }
        };
        if let Some(id) = known {
            if idle {
                // ended: kept as ended (purged later), and a new one
                let _ = self.store.revoke(&id, "expired:idle", now).await;
            } else if !due {
                return Some(id);
            } else if is_live(self.store.as_ref(), &id).await {
                let _ = self.store.touch(&id, now, None).await;
                return Some(id);
            }
            // revoked from the administration: a new one
        }
        let mut client = client;
        if let Value::Object(map) = &mut client {
            map.insert("connection".into(), Value::Bool(true));
        }
        let session = Session {
            id: uuid::Uuid::new_v4().to_string(),
            credential: principal.name.clone(),
            principal: principal.clone(),
            created_at: now,
            last_seen_at: now,
            expires_at: self.until(now, principal),
            choices: BTreeMap::new(),
            ip,
            client: Some(client),
            activity: activity.clone(),
            revoked_at: None,
            revoked_by: None,
        };
        if let Err(e) = self.store.create(&session, &token_hash(&random_token())).await {
            crate::infrastructure::log::warn(&format!(
                "management: a connection of \"{}\": {}",
                principal.name, e.message
            ));
            return None;
        }
        let id = session.id.clone();
        let mut seen = self.seen.lock().expect("sessions");
        if seen.len() > 10_000 {
            seen.retain(|_, s| now - s.written_at < self.settings.idle_timeout_ms as i64);
        }
        seen.insert(
            fingerprint,
            Seen {
                id: id.clone(),
                written_at: now,
                expires_at: session.expires_at,
                activity,
                activity_at: now,
                writing: false,
            },
        );
        Some(id)
    }

    /// Writes what a connection is doing after `wait` ms: the last it did by then, not each thing it did meanwhile
    fn write_activity(&self, fingerprint: String, id: String, wait: u64) {
        let (seen, store) = (Arc::clone(&self.seen), Arc::clone(&self.store));
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
            let live = is_live(store.as_ref(), &id).await;
            let last = {
                let mut seen = seen.lock().expect("sessions");
                let Some(known) = seen.get_mut(&fingerprint).filter(|k| k.id == id) else {
                    return;
                };
                if !live {
                    // revoked from the administration: its next request is a new one
                    seen.remove(&fingerprint);
                    return;
                }
                known.writing = false;
                known.activity_at = now_ms();
                known.activity.clone()
            };
            if let Some(activity) = last {
                let _ = store.set_activity(&id, &activity).await;
            }
        });
    }

    /// The sessions connected now: with a socket here, or seen by any replica lately
    async fn connected_now(&self) -> HashSet<String> {
        let mut ids: HashSet<String> = self
            .store
            .connected_since(now_ms() - CONNECTED_WITHIN_MS)
            .await
            .unwrap_or_default();
        ids.extend(self.open_here());
        ids
    }

    fn listed(session: &Session, current: &str, connected: &HashSet<String>) -> Value {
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
        out.insert("connected".into(), Value::Bool(connected.contains(&session.id)));
        Value::Object(out)
    }

    /// Until when a session started then lasts: its lifetime, or less when its credential expires before (a JWT)
    fn until(&self, created_at: i64, principal: &Principal) -> i64 {
        let lifetime = created_at + i64::try_from(self.settings.max_lifetime_ms).unwrap_or(i64::MAX / 2);
        principal.expires_at.map_or(lifetime, |at| at.min(lifetime))
    }

    /// The session renewed with a new credential of the same user (a JWT refreshed at its identity provider): it lasts
    /// until that one expires, never beyond its lifetime; its roles are those of the new one. Its id, its token and its
    /// sockets stay.
    pub async fn renew(&self, auth: &Authenticated, principal: &Principal) -> GatewayResult<Value> {
        if principal.name != auth.session.credential {
            return Err(GatewayError::forbidden(format!(
                "the session is of \"{}\", the credential of \"{}\"",
                auth.session.credential, principal.name
            )));
        }
        let mut principal = principal.clone();
        principal.actor = auth.session.principal.actor.clone();
        let expires_at = self.until(auth.session.created_at, &principal);
        self.store.renew(&auth.session.id, &principal, expires_at).await?;
        let mut renewed = auth.clone();
        renewed.session.expires_at = expires_at;
        Ok(self.current(&renewed).await)
    }

    pub async fn current(&self, auth: &Authenticated) -> Value {
        let session = self.store.by_id(&auth.session.id).await.ok().flatten();
        let connected = self.connected_now().await;
        Self::listed(session.as_ref().unwrap_or(&auth.session), &auth.session.id, &connected)
    }

    /// What the session works with in a schema: one of its roles of λORM there (`roles`: the ones it has) and a
    /// stage; without a view, what it had chosen is forgotten
    pub async fn choose(
        &self,
        auth: &Authenticated,
        schema: &str,
        choice: &Value,
        roles: &[String],
    ) -> GatewayResult<Value> {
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
        let mut choices = self
            .store
            .by_id(&auth.session.id)
            .await?
            .ok_or_else(session_required)?
            .choices;
        if view.is_some() || stage.is_some() {
            choices.insert(schema.to_owned(), Choice { view, stage });
        } else {
            choices.remove(schema);
        }
        self.store.set_choices(&auth.session.id, &choices).await?;
        Ok(json!(choices))
    }

    /// What the IDE is looking at (session.activity)
    pub async fn activity(&self, id: &str, activity: &Value) {
        let _ = self.store.set_activity(id, &clean_activity(activity)).await;
    }

    async fn end(&self, id: &str, by: &str, at: i64) -> GatewayResult<()> {
        self.store.revoke(id, by, at).await?;
        let _ = self.ended.send((
            id.to_owned(),
            session_error(&End::Revoked {
                by: Some(by.to_owned()),
                at,
            }),
        ));
        Ok(())
    }

    pub async fn logout(&self, auth: &Authenticated) -> GatewayResult<()> {
        self.end(&auth.session.id, &auth.session.credential, now_ms()).await
    }

    /// One's own sessions; with all, every credential's (session.admin). Only the ones that can still be used.
    pub async fn list(&self, auth: &Authenticated, all: bool) -> GatewayResult<Value> {
        if all && !auth.principal.has("session.admin") {
            return Err(GatewayError::lacks(&auth.principal.name, "session.admin"));
        }
        let now = now_ms();
        let credential = (!all).then_some(auth.session.credential.as_str());
        let connected = self.connected_now().await;
        // a connection with its socket open is listed though it says nothing for a while
        let mut live: Vec<Session> = self
            .store
            .active(credential)
            .await?
            .into_iter()
            .filter(|s| self.end_of(s, now).is_none() || (is_connection(s) && connected.contains(&s.id)))
            .collect();
        // what the connections of this replica do now, not written yet
        let doing: HashMap<String, Value> = {
            let seen = self.seen.lock().expect("sessions");
            let pending = seen.values().filter(|s| s.writing);
            pending
                .filter_map(|s| Some((s.id.clone(), s.activity.clone()?)))
                .collect()
        };
        for session in &mut live {
            if let Some(activity) = doing.get(&session.id) {
                session.activity = Some(activity.clone());
            }
        }
        live.sort_by(|a, b| {
            a.credential
                .cmp(&b.credential)
                .then(b.last_seen_at.cmp(&a.last_seen_at))
        });
        Ok(Value::Array(
            live.iter()
                .map(|s| Self::listed(s, &auth.session.id, &connected))
                .collect(),
        ))
    }

    /// Revokes a session: one's own credential's, or any with session.admin
    pub async fn revoke(&self, auth: &Authenticated, id: &str) -> GatewayResult<()> {
        let session = self
            .store
            .by_id(id)
            .await?
            .filter(|s| s.revoked_at.is_none())
            .ok_or_else(|| {
                GatewayError::not_found(format!("there is no session \"{id}\" (it may have ended already)"))
            })?;
        if session.credential != auth.session.credential && !auth.principal.has("session.admin") {
            return Err(GatewayError::lacks(&auth.principal.name, "session.admin"));
        }
        self.end(id, &auth.session.credential, now_ms()).await
    }

    /// Revokes every session of a credential (but the caller's own with except_current)
    pub async fn revoke_credential(
        &self,
        auth: &Authenticated,
        credential: &str,
        except_current: bool,
    ) -> GatewayResult<Value> {
        if credential != auth.session.credential && !auth.principal.has("session.admin") {
            return Err(GatewayError::lacks(&auth.principal.name, "session.admin"));
        }
        let now = now_ms();
        let ids: Vec<String> = self
            .store
            .active(Some(credential))
            .await?
            .into_iter()
            .filter(|s| self.end_of(s, now).is_none())
            .filter(|s| !(except_current && s.id == auth.session.id))
            .map(|s| s.id)
            .collect();
        for id in &ids {
            self.end(id, &auth.session.credential, now).await?;
        }
        Ok(json!({ "revoked": ids.len() }))
    }
}

/// The sessions in the memory of this replica: without a state (no `state` and no `orm.workspacePath`); a restart ends
/// them, and another replica doesn't see them
#[derive(Default)]
pub struct MemorySessionStore {
    inner: Mutex<MemoryInner>,
}

#[derive(Default)]
struct MemoryInner {
    sessions: HashMap<String, Session>,
    by_hash: HashMap<String, String>,
    /// by replica, the sessions it said were connected and when
    connections: HashMap<String, (i64, Vec<String>)>,
}

impl MemorySessionStore {
    fn with<T>(&self, f: impl FnOnce(&mut MemoryInner) -> T) -> T {
        f(&mut self.inner.lock().expect("sessions"))
    }
}

fn ready<'a, T: Send + 'a>(value: T) -> BoxFuture<'a, GatewayResult<T>> {
    Box::pin(std::future::ready(Ok(value)))
}

impl SessionStore for MemorySessionStore {
    fn described(&self) -> String {
        "memory (this replica only: a restart ends them)".into()
    }
    fn create<'a>(&'a self, session: &'a Session, token_hash: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| {
            m.by_hash.insert(token_hash.to_owned(), session.id.clone());
            m.sessions.insert(session.id.clone(), session.clone());
        });
        ready(())
    }
    fn by_token_hash<'a>(&'a self, token_hash: &'a str) -> BoxFuture<'a, GatewayResult<Option<Session>>> {
        ready(self.with(|m| m.by_hash.get(token_hash).and_then(|id| m.sessions.get(id)).cloned()))
    }
    fn by_id<'a>(&'a self, id: &'a str) -> BoxFuture<'a, GatewayResult<Option<Session>>> {
        ready(self.with(|m| m.sessions.get(id).cloned()))
    }
    fn active<'a>(&'a self, credential: Option<&'a str>) -> BoxFuture<'a, GatewayResult<Vec<Session>>> {
        ready(self.with(|m| {
            m.sessions
                .values()
                .filter(|s| s.revoked_at.is_none() && credential.is_none_or(|c| s.credential == c))
                .cloned()
                .collect()
        }))
    }
    fn touch<'a>(&'a self, id: &'a str, at: i64, ip: Option<&'a str>) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| {
            if let Some(s) = m.sessions.get_mut(id) {
                s.last_seen_at = at;
                if let Some(ip) = ip {
                    s.ip = Some(ip.to_owned());
                }
            }
        });
        ready(())
    }
    fn revoke<'a>(&'a self, id: &'a str, by: &'a str, at: i64) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| {
            if let Some(s) = m.sessions.get_mut(id).filter(|s| s.revoked_at.is_none()) {
                s.revoked_at = Some(at);
                s.revoked_by = Some(by.to_owned());
            }
        });
        ready(())
    }
    fn set_activity<'a>(&'a self, id: &'a str, activity: &'a Value) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| {
            if let Some(s) = m.sessions.get_mut(id) {
                s.activity = Some(activity.clone());
            }
        });
        ready(())
    }
    fn set_choices<'a>(
        &'a self,
        id: &'a str,
        choices: &'a BTreeMap<String, Choice>,
    ) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| {
            if let Some(s) = m.sessions.get_mut(id) {
                s.choices = choices.clone();
            }
        });
        ready(())
    }
    fn renew<'a>(&'a self, id: &'a str, principal: &'a Principal, expires_at: i64) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| {
            if let Some(s) = m.sessions.get_mut(id) {
                s.principal = principal.clone();
                s.expires_at = expires_at;
            }
        });
        ready(())
    }
    fn mark_connected<'a>(&'a self, replica: &'a str, ids: &'a [String], at: i64) -> BoxFuture<'a, GatewayResult<()>> {
        self.with(|m| m.connections.insert(replica.to_owned(), (at, ids.to_vec())));
        ready(())
    }
    fn connected_since(&self, since: i64) -> BoxFuture<'_, GatewayResult<HashSet<String>>> {
        ready(self.with(|m| {
            m.connections
                .values()
                .filter(|(at, _)| *at >= since)
                .flat_map(|(_, ids)| ids.iter().cloned())
                .collect()
        }))
    }
    fn purge(&self, ended_before: i64) -> BoxFuture<'_, GatewayResult<()>> {
        self.with(|m| {
            let old: Vec<String> = m
                .sessions
                .values()
                .filter(|s| s.revoked_at.is_some_and(|at| at < ended_before) || s.expires_at < ended_before)
                .map(|s| s.id.clone())
                .collect();
            for id in &old {
                m.sessions.remove(id);
            }
            m.by_hash.retain(|_, id| !old.contains(id));
            m.connections.retain(|_, (at, _)| *at >= ended_before);
        });
        ready(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::config::read_config;

    fn catalog() -> Catalog {
        let yaml = r"
orm: { schemas: [{ path: northwind }] }
authorization:
  roles: { platform: { actions: [session.admin] } }
  users:
    ana: { roles: [northwind.default], password: ana-password }
    root: { roles: [platform, northwind.default], password: root-password }
transports: { http: { port: 1 } }
";
        Catalog::new(&read_config(yaml, &|_| None).unwrap().config, vec!["northwind".into()])
    }

    fn settings(max_per_credential: usize) -> SessionsConfig {
        SessionsConfig {
            idle_timeout_ms: 30 * 60_000,
            max_lifetime_ms: 12 * 3_600_000,
            max_per_credential,
            memory: false,
        }
    }

    fn principal(catalog: &Catalog, name: &str) -> Principal {
        let password = format!("{name}-password");
        let user = catalog.by_password(name, &password).expect("the user").clone();
        catalog.principal_of(name, &user, "basic", None)
    }

    #[tokio::test]
    async fn connections_are_listed() {
        let catalog = catalog();
        let service = SessionService::new(settings(1), Arc::new(MemorySessionStore::default()));
        let ana = principal(&catalog, "ana");
        let root = principal(&catalog, "root");
        let mcp = || json!({ "transport": "mcpHttp", "userAgent": "claude-code/2.1", "app": "claude-code" });
        let call = |tool: &str| Some(json!({ "schema": "northwind", "tab": format!("tools/call {tool}") }));
        // the same client: one connection, whatever it calls
        let one = service
            .seen(&ana, mcp(), Some("10.0.0.9".into()), call("orm_execute"))
            .await
            .unwrap();
        let again = service
            .seen(&ana, mcp(), Some("10.0.0.9".into()), call("model_review"))
            .await
            .unwrap();
        assert_eq!(one, again);
        // another transport: another
        let rest = json!({ "transport": "http", "userAgent": "curl/8" });
        let other = service.seen(&ana, rest, Some("10.0.0.9".into()), None).await.unwrap();
        assert_ne!(one, other);
        // listed with its user, its roles, its client and what it called; a login is not pushed out by them
        let (_, token) = service.login(&root, None, None).await.unwrap();
        let auth = service.authenticate(Some(&token), None, &catalog).await.unwrap();
        let all = service.list(&auth, true).await.unwrap();
        let listed = all
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == one.as_str())
            .unwrap();
        assert_eq!(listed["credential"], "ana");
        assert_eq!(listed["roles"], json!(["northwind.default"]));
        assert_eq!(listed["client"]["connection"], true);
        assert_eq!(listed["activity"]["tab"], "tools/call model_review");
        assert_eq!(all.as_array().unwrap().len(), 3);
        // a second login of ana (limit 1) ends nothing of her connections
        service.login(&ana, None, None).await.unwrap();
        assert_eq!(service.list(&auth, true).await.unwrap().as_array().unwrap().len(), 4);
    }

    /// The same checks on a store: one replica, and two replicas that share it
    async fn sessions_on(store: Arc<dyn SessionStore>) {
        let catalog = catalog();
        let one = SessionService::new(settings(2), Arc::clone(&store));
        let other = SessionService::new(settings(2), Arc::clone(&store));
        let ana = principal(&catalog, "ana");
        let root = principal(&catalog, "root");

        // a login, and its token in any replica
        let (session, token) = one
            .login(&ana, Some(json!({ "app": "dgw" })), Some("10.0.0.1".into()))
            .await
            .unwrap();
        let auth = other
            .authenticate(Some(&token), Some("10.0.0.2"), &catalog)
            .await
            .unwrap();
        assert_eq!(auth.session.id, session.id);
        assert_eq!(auth.principal.name, "ana");
        assert_eq!(auth.session.ip.as_deref(), Some("10.0.0.2"));
        assert_eq!(auth.session.client, Some(json!({ "app": "dgw" })));
        let err = one.authenticate(Some("not-a-token"), None, &catalog).await.unwrap_err();
        assert_eq!(err.name, "SessionRequiredError");
        let err = one.authenticate(None, None, &catalog).await.unwrap_err();
        assert_eq!(err.name, "SessionRequiredError");

        // what it chose, seen by the other replica
        let roles = vec!["default".to_owned()];
        one.choose(
            &auth,
            "northwind",
            &json!({ "view": "default", "stage": "default" }),
            &roles,
        )
        .await
        .unwrap();
        let again = other.authenticate(Some(&token), None, &catalog).await.unwrap();
        assert_eq!(again.session.choices["northwind"].stage.as_deref(), Some("default"));
        let err = one
            .choose(&auth, "northwind", &json!({ "view": "crm.admin" }), &roles)
            .await
            .unwrap_err();
        assert_eq!(err.status, 403);

        // connected: a socket in one replica, seen by the other once it writes its connections
        one.connected(&session.id, true);
        store
            .mark_connected(&one.replica, &one.open_here(), now_ms())
            .await
            .unwrap();
        let listed = other.list(&again, false).await.unwrap();
        assert_eq!(listed[0]["connected"], true);
        assert_eq!(listed[0]["current"], true);
        one.connected(&session.id, false);

        // only one's own sessions, unless session.admin
        let (_, root_token) = one.login(&root, None, None).await.unwrap();
        let root_auth = one.authenticate(Some(&root_token), None, &catalog).await.unwrap();
        assert_eq!(one.list(&again, false).await.unwrap().as_array().unwrap().len(), 1);
        assert_eq!(one.list(&again, true).await.unwrap_err().status, 403);
        assert_eq!(one.list(&root_auth, true).await.unwrap().as_array().unwrap().len(), 2);
        assert_eq!(one.revoke(&again, &root_auth.session.id).await.unwrap_err().status, 403);

        // revoked in one replica: 401 in the other, with who did it
        other.revoke(&root_auth, &session.id).await.unwrap();
        let err = one.authenticate(Some(&token), None, &catalog).await.unwrap_err();
        assert_eq!(err.name, "SessionRevokedError");
        assert!(err.message.contains("\"root\""), "{}", err.message);
        let ended = one.check(std::slice::from_ref(&session.id)).await;
        assert_eq!(ended[0].1.name, "SessionRevokedError");

        // over maxPerCredential, the oldest one goes
        // (a few ms apart: the oldest is the one with the earliest createdAt)
        let pause = || tokio::time::sleep(std::time::Duration::from_millis(5));
        let (first, first_token) = one.login(&ana, None, None).await.unwrap();
        pause().await;
        let (_, _second) = one.login(&ana, None, None).await.unwrap();
        pause().await;
        let (_, third) = other.login(&ana, None, None).await.unwrap();
        let err = one.authenticate(Some(&first_token), None, &catalog).await.unwrap_err();
        assert!(err.message.contains("maxPerCredential"), "{}", err.message);
        let third_auth = one.authenticate(Some(&third), None, &catalog).await.unwrap();
        assert_eq!(one.list(&third_auth, false).await.unwrap().as_array().unwrap().len(), 2);

        // logout, and close the others of a credential
        let closed = one.revoke_credential(&third_auth, "ana", true).await.unwrap();
        assert_eq!(closed["revoked"], 1);
        one.logout(&third_auth).await.unwrap();
        let err = other.authenticate(Some(&third), None, &catalog).await.unwrap_err();
        assert_eq!(err.name, "SessionRevokedError");

        // a JWT: the session lasts as long as the token, its roles are those of the token; renewed with a new token of
        // the same user (refreshed at the identity provider), not of another
        let jwt = |expires_at: i64| Principal {
            name: "jo".into(),
            via: Some("jwt".into()),
            roles: Some(vec!["northwind.default".into()]),
            expires_at: Some(expires_at),
            ..Principal::default()
        };
        let soon = now_ms() + 60_000;
        let (jo, jo_token) = one.login(&jwt(soon), None, None).await.unwrap();
        assert_eq!(jo.expires_at, soon);
        let jo_auth = other.authenticate(Some(&jo_token), None, &catalog).await.unwrap();
        assert_eq!(jo_auth.principal.roles.as_deref().unwrap(), ["northwind.default"]);
        let err = one.renew(&jo_auth, &ana).await.unwrap_err();
        assert_eq!(err.status, 403);
        let later = now_ms() + 120_000;
        one.renew(&jo_auth, &jwt(later)).await.unwrap();
        let renewed = other.authenticate(Some(&jo_token), None, &catalog).await.unwrap();
        assert_eq!(renewed.session.expires_at, later);
        assert_eq!(renewed.session.id, jo.id);

        // the ended ones are removed after a while
        store.purge(now_ms() + 1).await.unwrap();
        assert!(store.by_id(&first.id).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn sessions_in_memory() {
        sessions_on(Arc::new(MemorySessionStore::default())).await;
    }

    #[tokio::test]
    async fn sessions_in_the_state() {
        let state = crate::infrastructure::state::OrmState::start(
            "SQLjs",
            json!({}),
            &crate::infrastructure::state::tests::test_dir(),
            "memory".into(),
        )
        .await
        .unwrap();
        sessions_on(Arc::new(crate::infrastructure::state::OrmSessionStore::new(Arc::new(
            state,
        ))))
        .await;
    }

    /// Two replicas on one PostgreSQL (DATA_GATEWAY_TEST_POSTGRES=postgres://user:pass@host:5432/db): skipped without it
    #[tokio::test]
    async fn sessions_in_postgres() {
        let Ok(url) = std::env::var("DATA_GATEWAY_TEST_POSTGRES") else {
            return;
        };
        let state = crate::infrastructure::state::OrmState::start(
            "PostgreSQL",
            json!(url),
            &crate::infrastructure::state::tests::test_dir(),
            "postgres".into(),
        )
        .await
        .unwrap();
        let store = crate::infrastructure::state::OrmSessionStore::new(Arc::new(state));
        // what an earlier run left (a date of four digits: the times are compared as text)
        let far = crate::application::schemas::ms_of_iso("9999-12-31T00:00:00.000Z").unwrap();
        store.purge(far).await.unwrap();
        sessions_on(Arc::new(store)).await;
    }

    #[tokio::test(start_paused = true)]
    async fn what_a_connection_does_is_written_now_and_then_without_waiting() {
        let catalog = catalog();
        let store: Arc<dyn SessionStore> = Arc::new(MemorySessionStore::default());
        let service = SessionService::new(settings(0), Arc::clone(&store));
        let ana = principal(&catalog, "ana");
        let does = |what: &str| service.seen(&ana, json!({}), None, Some(json!({ "schema": "shop", "tab": what })));
        let written = async |id: &str| store.by_id(id).await.unwrap().unwrap().activity.unwrap()["tab"].clone();
        let id = does("first").await.unwrap();
        assert_eq!(written(&id).await, "first");
        // one query after another: nothing is written by the request
        for i in 0..50 {
            assert_eq!(does(&format!("query{i}")).await.as_deref(), Some(id.as_str()));
        }
        assert_eq!(written(&id).await, "first");
        // the last one, though no other request comes
        tokio::time::sleep(std::time::Duration::from_millis(ACTIVITY_EVERY_MS as u64 + 10)).await;
        assert_eq!(written(&id).await, "query49");
        // revoked from the administration: the connection is another one
        store.revoke(&id, "root", now_ms()).await.unwrap();
        does("again").await.unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(ACTIVITY_EVERY_MS as u64 + 10)).await;
        assert_ne!(does("again").await.unwrap(), id);
    }

    #[tokio::test]
    async fn idle_sessions_expire() {
        let catalog = catalog();
        let store: Arc<dyn SessionStore> = Arc::new(MemorySessionStore::default());
        let service = SessionService::new(settings(0), Arc::clone(&store));
        let (session, token) = service.login(&principal(&catalog, "ana"), None, None).await.unwrap();
        store.touch(&session.id, now_ms() - 31 * 60_000, None).await.unwrap();
        let err = service.authenticate(Some(&token), None, &catalog).await.unwrap_err();
        assert_eq!(err.name, "SessionExpiredError");
        assert!(err.message.contains("idleTimeout"), "{}", err.message);
        // the reason stays
        let err = service.authenticate(Some(&token), None, &catalog).await.unwrap_err();
        assert!(err.message.contains("idleTimeout"), "{}", err.message);
    }

    #[tokio::test]
    async fn sessions_of_the_anonymous_end_when_management_asks_for_a_credential() {
        let catalog = catalog();
        let store: Arc<dyn SessionStore> = Arc::new(MemorySessionStore::default());
        let open = SessionService::new(settings(0), Arc::clone(&store));
        let (_, anonymous) = open.login(&Principal::anonymous(), None, None).await.unwrap();
        let (_, ana) = open.login(&principal(&catalog, "ana"), None, None).await.unwrap();
        assert!(open.authenticate(Some(&anonymous), None, &catalog).await.is_ok());
        // a restart with an authentication in management: the same store
        let closed = SessionService::new(settings(0), Arc::clone(&store)).admitting_anonymous(false);
        let err = closed.authenticate(Some(&anonymous), None, &catalog).await.unwrap_err();
        assert_eq!(err.name, "SessionRequiredError");
        assert!(closed.authenticate(Some(&ana), None, &catalog).await.is_ok());
        // revoked: not even a gateway that admits it again takes it
        assert!(open.authenticate(Some(&anonymous), None, &catalog).await.is_err());
    }
}
