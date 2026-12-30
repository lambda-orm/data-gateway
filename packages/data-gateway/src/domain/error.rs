//! What the gateway answers when a request fails, on every transport: a status a client can map, the name and the code
//! (orig: `domain/errors/errorStatus.ts`, `domain/errors/gatewayError.ts`).

use serde_json::{Map, Value, json};

/// An error of the gateway: its HTTP status, its name (`ForbiddenError`, `SintaxisError`…), its message and, for a
/// client, its code and details. Over JSON-RPC a routing problem has its own code (`rpc_code`).
#[derive(Clone, Debug)]
pub struct GatewayError {
    pub status: u16,
    pub name: String,
    pub message: String,
    pub code: Option<String>,
    /// What kind of failure of the database it is, the same for every dialect (G2): `unique`, `foreign_key`,
    /// `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`
    pub category: Option<String>,
    /// The entity of the sentence that failed
    pub entity: Option<String>,
    /// What the sentence that failed did: `insert`, `update`, `delete`, `select`
    pub action: Option<String>,
    pub details: Option<Value>,
    pub rpc_code: Option<i64>,
}

impl std::fmt::Display for GatewayError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.name, self.message)
    }
}

impl std::error::Error for GatewayError {}

pub type GatewayResult<T> = Result<T, GatewayError>;

impl GatewayError {
    pub fn new(status: u16, name: &str, message: impl Into<String>) -> Self {
        GatewayError {
            status,
            name: name.to_owned(),
            message: message.into(),
            code: None,
            category: None,
            entity: None,
            action: None,
            details: None,
            rpc_code: None,
        }
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(400, "ValidationError", message)
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new(401, "Unauthorized", message)
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(403, "ForbiddenError", message)
    }

    /// `name` lacks `permission` (orig: `forbidden(name, permission)`)
    pub fn lacks(name: &str, permission: &str) -> Self {
        Self::forbidden(format!(
            "the credential \"{name}\" does not have the \"{permission}\" permission"
        ))
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(404, "NotFoundError", message)
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new(409, "ConflictError", message)
    }

    /// What data-gateway doesn't do yet (docs/pending/DATA_GATEWAY.md): 501, never a silent difference.
    pub fn not_implemented(feature: &str) -> Self {
        Self::new(
            501,
            "NotImplementedError",
            format!("{feature} is not implemented in data-gateway yet (docs/pending/DATA_GATEWAY.md)"),
        )
    }

    pub fn unavailable(message: impl Into<String>) -> Self {
        Self::new(503, "UnavailableError", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(500, "Error", message)
    }

    /// A JSON-RPC routing problem (-32601 no such method, -32602 invalid params)
    pub fn rpc(code: i64, message: impl Into<String>) -> Self {
        let mut error = Self::new(if code == -32601 { 404 } else { 400 }, "RpcError", message);
        error.rpc_code = Some(code);
        error
    }

    /// The body REST answers: `{ error, code?, message, details? }`
    pub fn body(&self) -> Value {
        let mut body = Map::new();
        body.insert("error".into(), Value::String(self.name.clone()));
        if let Some(code) = &self.code {
            body.insert("code".into(), Value::String(code.clone()));
        }
        self.classification(&mut body);
        body.insert("message".into(), Value::String(self.message.clone()));
        if let Some(details) = &self.details {
            body.insert("details".into(), details.clone());
        }
        Value::Object(body)
    }

    /// Its `category`, `entity` and `action`, those it has, into a body
    pub fn classification(&self, into: &mut Map<String, Value>) {
        for (key, value) in [
            ("category", &self.category),
            ("entity", &self.entity),
            ("action", &self.action),
        ] {
            if let Some(value) = value {
                into.insert(key.into(), Value::String(value.clone()));
            }
        }
    }

    /// The error of a JSON-RPC answer: a routing problem with its code; the rest -32000 with the name and the status
    /// REST would give (orig: `toRpcError`)
    pub fn rpc_error(&self) -> Value {
        if let Some(code) = self.rpc_code {
            return json!({ "code": code, "message": self.message });
        }
        let mut data = Map::new();
        data.insert("name".into(), Value::String(self.name.clone()));
        data.insert("status".into(), Value::from(self.status));
        if let Some(code) = &self.code {
            data.insert("code".into(), Value::String(code.clone()));
        }
        self.classification(&mut data);
        json!({ "code": -32000, "message": self.message, "data": Value::Object(data) })
    }
}

/// Runs a request, a panic in it being an error of that request (500) with its message: without this the connection
/// was cut, or a message of a WebSocket had no answer.
pub async fn contained<T>(run: impl Future<Output = T>) -> GatewayResult<T> {
    use futures::FutureExt as _;
    std::panic::AssertUnwindSafe(run).catch_unwind().await.map_err(|panic| {
        let message = panic
            .downcast_ref::<String>()
            .map(String::as_str)
            .or_else(|| panic.downcast_ref::<&str>().copied())
            .unwrap_or("unknown");
        GatewayError::internal(format!("the request failed unexpectedly: {message}"))
    })
}

/// Database error codes (Postgres SQLSTATE, MySQL errno) → HTTP status, so a client can tell "already exists" or
/// "references something missing" (409) and "invalid value" (400) from a failure of the gateway (500).
fn db_status(code: &str) -> Option<u16> {
    match code {
        "23505" | "23503" | "ER_DUP_ENTRY" | "ER_NO_REFERENCED_ROW_2" | "ER_ROW_IS_REFERENCED_2" => Some(409),
        "23502" | "23514" | "ER_BAD_NULL_ERROR" => Some(400),
        // the data_exception class of Postgres (invalid text, value too long…)
        c if c.len() == 5 && c.starts_with("22") => Some(400),
        _ => None,
    }
}

/// The category of a failure of the database (G2), from its code and its message: the code when it says it alone, the
/// message when it doesn't (MySQL gives `23000` for every integrity constraint, SQLite `ConstraintViolation`, SQL
/// Server `547` for a foreign key and a check) or there is none (an error inside a script loses it, L16 of λORM).
fn category(code: Option<&str>, message: &str) -> Option<&'static str> {
    let by_code = match code.unwrap_or("") {
        // PostgreSQL
        "23505" => Some("unique"),
        "23503" => Some("foreign_key"),
        "23502" => Some("not_null"),
        "23514" => Some("check"),
        "55P03" => Some("lock_timeout"),
        "40P01" => Some("deadlock"),
        "40001" => Some("serialization"),
        "57014" => Some("query_timeout"),
        // Oracle
        "ORA-00001" => Some("unique"),
        "ORA-02291" | "ORA-02292" => Some("foreign_key"),
        "ORA-01400" | "ORA-01407" => Some("not_null"),
        "ORA-02290" => Some("check"),
        "ORA-00054" | "ORA-30006" => Some("lock_timeout"),
        "ORA-00060" => Some("deadlock"),
        "ORA-08177" => Some("serialization"),
        "ORA-01013" => Some("query_timeout"),
        // SQL Server
        "2627" | "2601" => Some("unique"),
        "515" => Some("not_null"),
        "1222" => Some("lock_timeout"),
        "1205" => Some("deadlock"),
        "3960" => Some("serialization"),
        // MongoDB
        "11000" | "11001" => Some("unique"),
        "112" => Some("serialization"),
        "50" => Some("query_timeout"),
        _ => None,
    };
    if by_code.is_some() {
        return by_code;
    }
    let text = message.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| text.contains(w));
    if has(&[
        "duplicate key",
        "duplicate entry",
        "unique constraint",
        "unique key constraint",
        "e11000",
    ]) {
        Some("unique")
    } else if has(&["foreign key", "reference constraint"]) {
        Some("foreign_key")
    } else if has(&[
        "not-null constraint",
        "not null constraint",
        "cannot be null",
        "cannot insert null",
        "cannot insert the value null",
    ]) {
        Some("not_null")
    } else if has(&["check constraint"]) {
        Some("check")
    } else if has(&["deadlock"]) {
        Some("deadlock")
    } else if has(&["could not serialize", "serialization failure", "snapshot isolation"]) {
        Some("serialization")
    } else if has(&[
        "lock wait timeout",
        "lock timeout",
        "could not obtain lock",
        "lock request time out",
        "database is locked",
        "resource busy",
    ]) {
        Some("lock_timeout")
    } else if has(&[
        "statement timeout",
        "maximum statement execution time",
        "canceling statement",
        "operation exceeded time limit",
    ]) {
        Some("query_timeout")
    } else {
        None
    }
}

/// Whether a database may not have let the gateway in because its password was changed. A pool that can't connect doesn't
/// always say why ("db error"), so any failure to connect counts
pub fn refuses_the_credential(error: &GatewayError) -> bool {
    if error.name == "ConnectionError"
        || matches!(error.code.as_deref(), Some("28P01" | "1045" | "18456" | "ORA-01017"))
    {
        return true;
    }
    let text = error.message.to_lowercase();
    [
        "password authentication failed",
        "access denied for user",
        "login failed for user",
        "ora-01017",
        "authentication failed",
        "wrongpass",
        "28p01",
    ]
    .iter()
    .any(|w| text.contains(w))
}

/// The entity and the action of the sentence that failed, from the message of λORM
/// (`ERROR: … SOURCE: … ENTITY: <entity> QUERY: "<sentence>"  DATA:…`)
fn sentence(message: &str) -> (Option<String>, Option<String>) {
    let entity = message
        .split_once(" ENTITY: ")
        .and_then(|(_, rest)| rest.split_whitespace().next())
        .map(str::to_owned);
    let action = message.split_once(" QUERY: ").and_then(|(_, rest)| {
        let verb = rest
            .trim_start_matches(['"', ' ', '('])
            .split_whitespace()
            .next()?
            .to_lowercase();
        match verb.as_str() {
            "insert" | "update" | "delete" | "select" => Some(verb),
            "merge" => Some("update".to_owned()),
            _ => None,
        }
    });
    (entity, action)
}

/// The status of a category, for an error the code of the database didn't give one to (an error inside a script)
fn category_status(category: &str) -> u16 {
    match category {
        "not_null" | "check" => 400,
        "query_timeout" => 504,
        _ => 409,
    }
}

impl From<lambdaorm::Error> for GatewayError {
    fn from(error: lambdaorm::Error) -> Self {
        let name = error.name();
        let message = error.to_string();
        let code = match &error {
            lambdaorm::Error::Execution { code, .. } => code.clone(),
            _ => None,
        };
        let mut status = match name {
            "ValidationError" | "SchemaError" | "SintaxisError" | "LanguageError" | "ContextError"
            | "NotImplemented" => 400,
            "ViewError" | "AuthorizationError" => 403,
            "CrossSourceError" | "TooManyRowsError" => 422,
            "DestructiveChangeError" | "ConflictError" => 409,
            "NotFoundError" => 404,
            "ConnectionError" => 503,
            _ => 500,
        };
        if status == 500
            && let Some(s) = code.as_deref().and_then(db_status)
        {
            status = s;
        }
        let details = match &error {
            lambdaorm::Error::Base(lambdaorm_base::Error::Authorization(a)) => Some(json!({
                "view": a.view, "role": a.role, "entity": a.entity, "action": a.action, "property": a.property
            })),
            lambdaorm::Error::TooManyRows { entity, max_rows } => {
                Some(json!({ "entity": entity, "maxRows": max_rows }))
            }
            lambdaorm::Error::TooManyTotalRows { entity, max_total_rows } => {
                Some(json!({ "entity": entity, "maxTotalRows": max_total_rows }))
            }
            _ => None,
        };
        let mut name = name.to_owned();
        let mut message = message;
        // a script's `throw { status: 422, message: "…" }` (λORM gives its JSON as the message): that status and message
        if status == 500
            && let Some((thrown_status, thrown_name, thrown_message)) = thrown(&message)
        {
            status = thrown_status;
            name = thrown_name;
            message = thrown_message;
        }
        // what kind of failure of the database it is (G2): of a sentence (its code), or inside a script (its text, L16)
        let classified = matches!(&error, lambdaorm::Error::Execution { .. })
            || (status == 500 && message.contains(" ENTITY: ") && message.contains(" QUERY: "));
        let (category, entity, action) = if classified {
            let category = category(code.as_deref(), &message).map(str::to_owned);
            let (entity, action) = sentence(&message);
            (category, entity, action)
        } else {
            (None, None, None)
        };
        if status == 500
            && let Some(c) = &category
        {
            status = category_status(c);
        }
        GatewayError {
            status,
            name,
            message,
            code,
            category,
            entity,
            action,
            details,
            rpc_code: None,
        }
    }
}

/// The status, name and message of a value a script throws (`throw { status, message, name? }`), from the JSON λORM
/// gives as the message of the error: None for anything else, or a status that is not of an error (400 to 599).
fn thrown(message: &str) -> Option<(u16, String, String)> {
    let text = message.trim();
    if !text.starts_with('{') {
        return None;
    }
    let value: Value = serde_json::from_str(text).ok()?;
    let status = value.get("status")?.as_u64().filter(|s| (400..600).contains(s))?;
    let text_of = |key: &str| value.get(key).and_then(Value::as_str).map(str::to_owned);
    Some((
        u16::try_from(status).ok()?,
        text_of("name").unwrap_or_else(|| "ScriptError".to_owned()),
        text_of("message").unwrap_or_else(|| text.to_owned()),
    ))
}

impl From<lambdaorm_base::Error> for GatewayError {
    fn from(error: lambdaorm_base::Error) -> Self {
        lambdaorm::Error::Base(error).into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_script_that_throws_a_status_answers_it() {
        let thrown = r#"{"status":422,"message":"something went wrong"}"#;
        let e: GatewayError = lambdaorm::Error::Other(thrown.into()).into();
        assert_eq!(
            (e.status, e.name.as_str(), e.message.as_str()),
            (422, "ScriptError", "something went wrong")
        );
        let named = r#"{"status":404,"name":"NotFoundError","message":"no order"}"#;
        let e: GatewayError = lambdaorm::Error::Other(named.into()).into();
        assert_eq!((e.status, e.name.as_str()), (404, "NotFoundError"));
        for other in ["{not json", r#"{"status":200}"#, "a plain error"] {
            let e: GatewayError = lambdaorm::Error::Other(other.into()).into();
            assert_eq!((e.status, e.message.as_str()), (500, other));
        }
    }

    #[test]
    fn a_database_that_refuses_the_credential() {
        let of = |message: &str| refuses_the_credential(&GatewayError::internal(message));
        assert!(of("db error: FATAL: password authentication failed for user \"app\""));
        assert!(of("Access denied for user 'app'@'%' (using password: YES)"));
        assert!(!of("permission denied for table orders"));
    }

    #[test]
    fn a_failure_of_the_database_has_its_category_entity_and_action() {
        let e: GatewayError = lambdaorm::Error::execution(
            "default",
            "Orders",
            "INSERT INTO orders(id) VALUES($1)",
            "duplicate key value violates unique constraint \"orders_pkey\"",
            &h3lp::Value::Null,
            Some("23505".into()),
        )
        .into();
        assert_eq!(
            (
                e.status,
                e.category.as_deref(),
                e.entity.as_deref(),
                e.action.as_deref()
            ),
            (409, Some("unique"), Some("Orders"), Some("insert"))
        );
        let body = e.body();
        assert_eq!(body["category"], "unique");
        assert_eq!(body["entity"], "Orders");
        assert_eq!(body["action"], "insert");
        assert_eq!(e.rpc_error()["data"]["category"], "unique");
    }

    #[test]
    fn the_category_is_by_the_code_or_by_the_message() {
        assert_eq!(category(Some("40P01"), ""), Some("deadlock"));
        assert_eq!(category(Some("ORA-02291"), ""), Some("foreign_key"));
        assert_eq!(category(Some("1205"), ""), Some("deadlock"));
        // MySQL: one SQLSTATE for the constraints; SQL Server: 547 for a foreign key and a check
        assert_eq!(
            category(Some("23000"), "Duplicate entry '1' for key 'PRIMARY'"),
            Some("unique")
        );
        assert_eq!(
            category(
                Some("23000"),
                "Cannot add or update a child row: a foreign key constraint fails"
            ),
            Some("foreign_key")
        );
        assert_eq!(
            category(Some("547"), "The INSERT statement conflicted with the CHECK constraint"),
            Some("check")
        );
        // SQL Server names the constraint another way when the row that goes has children
        for text in [
            "The DELETE statement conflicted with the REFERENCE constraint \"items_FK\"",
            "The DELETE statement conflicted with the SAME TABLE REFERENCE constraint \"parent_FK\"",
        ] {
            assert_eq!(category(Some("547"), text), Some("foreign_key"));
        }
        assert_eq!(
            category(Some("HY000"), "Lock wait timeout exceeded; try restarting transaction"),
            Some("lock_timeout")
        );
        assert_eq!(
            category(Some("ConstraintViolation"), "NOT NULL constraint failed: orders.name"),
            Some("not_null")
        );
        assert_eq!(category(None, "something else"), None);
    }

    #[tokio::test]
    async fn a_panic_is_an_error_of_its_request() {
        assert_eq!(contained(async { 1 }).await.unwrap(), 1);
        let list: Vec<i32> = Vec::new();
        let e = contained(async { list[std::hint::black_box(0)] }).await.unwrap_err();
        assert_eq!(e.status, 500);
        assert!(e.message.contains("index out of bounds"), "{}", e.message);
    }

    #[test]
    fn what_a_dialect_does_not_have_is_a_400() {
        let e: GatewayError = lambdaorm::Error::NotImplemented("upsert is not supported on MongoDB yet".into()).into();
        assert_eq!((e.status, e.name.as_str()), (400, "NotImplemented"));
    }

    #[test]
    fn a_failure_inside_a_script_is_classified_by_its_text() {
        // λORM gives the error of an orm.execute of a script as text, without the code (L16)
        let text = "ERROR: duplicate key value violates unique constraint \"address_pkey\" SOURCE: default ENTITY: address QUERY: \"INSERT INTO address(id) VALUES\"  DATA:[]";
        let e: GatewayError = lambdaorm::Error::Other(text.into()).into();
        assert_eq!(
            (
                e.status,
                e.category.as_deref(),
                e.entity.as_deref(),
                e.action.as_deref()
            ),
            (409, Some("unique"), Some("address"), Some("insert"))
        );
        let other: GatewayError = lambdaorm::Error::Other("a plain error".into()).into();
        assert_eq!((other.status, other.category), (500, None));
    }
}
