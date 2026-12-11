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
        body.insert("message".into(), Value::String(self.message.clone()));
        if let Some(details) = &self.details {
            body.insert("details".into(), details.clone());
        }
        Value::Object(body)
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
        json!({ "code": -32000, "message": self.message, "data": Value::Object(data) })
    }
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

impl From<lambdaorm::Error> for GatewayError {
    fn from(error: lambdaorm::Error) -> Self {
        let name = error.name();
        let message = error.to_string();
        let code = match &error {
            lambdaorm::Error::Execution { code, .. } => code.clone(),
            _ => None,
        };
        let mut status = match name {
            "ValidationError" | "SchemaError" | "SintaxisError" | "LanguageError" | "ContextError" => 400,
            "ViewError" | "AuthorizationError" => 403,
            "CrossSourceError" | "TooManyRowsError" => 422,
            "DestructiveChangeError" => 409,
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
        GatewayError {
            status,
            name,
            message,
            code,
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
}
