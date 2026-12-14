use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::connection::Transport;

/// The code of an error, the same on every transport and in every client of the Data Gateway (the table of the
/// conformance suite: `packages/conformance/README.md`, "Errors").
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// 400, 415 or 422: the query, the model or a value is wrong (SchemaError, SintaxisError, ValidationError…)
    Invalid,
    /// 401: no credential, or a wrong one
    Unauthorized,
    /// 403: the credential lacks the permission
    Forbidden,
    /// 404: a name the schema doesn't have, or a script's `throw { status: 404 }`
    NotFound,
    /// 409 with the database's code of a unique key
    Unique,
    /// 409 with the database's code of a foreign key
    ForeignKey,
    /// any other 409
    Conflict,
    /// 408 or 504, or the operation took longer than the timeout of the connection
    Timeout,
    /// 413
    TooLarge,
    /// 429
    RateLimited,
    /// 503: the schema is not ready
    Unavailable,
    /// any other status
    Internal,
    /// MCP only: the list was cut at the `mcp.maxRows` of the gateway (see `Options::truncated_rows`)
    Truncated,
    /// the operation is not on that transport
    Unsupported,
    /// the connection failed (refused, closed, a handshake rejected)
    Transport,
}

impl ErrorCode {
    /// The code as the other clients write it: `invalid`, `not_found`, `foreign_key`, …
    pub fn as_str(&self) -> &'static str {
        match self {
            ErrorCode::Invalid => "invalid",
            ErrorCode::Unauthorized => "unauthorized",
            ErrorCode::Forbidden => "forbidden",
            ErrorCode::NotFound => "not_found",
            ErrorCode::Unique => "unique",
            ErrorCode::ForeignKey => "foreign_key",
            ErrorCode::Conflict => "conflict",
            ErrorCode::Timeout => "timeout",
            ErrorCode::TooLarge => "too_large",
            ErrorCode::RateLimited => "rate_limited",
            ErrorCode::Unavailable => "unavailable",
            ErrorCode::Internal => "internal",
            ErrorCode::Truncated => "truncated",
            ErrorCode::Unsupported => "unsupported",
            ErrorCode::Transport => "transport",
        }
    }

    /// The code of an error from the status the gateway answers and, for a conflict, the code of the database.
    pub fn of(status: u16, db_code: Option<&str>) -> ErrorCode {
        const UNIQUE: [&str; 7] = ["23505", "ER_DUP_ENTRY", "1062", "ORA-00001", "2627", "2601", "11000"];
        const FOREIGN_KEY: [&str; 8] =
            ["23503", "ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "1451", "1452", "ORA-02291", "ORA-02292", "547"];
        match status {
            409 => match db_code {
                Some(code) if UNIQUE.contains(&code) => ErrorCode::Unique,
                Some(code) if FOREIGN_KEY.contains(&code) => ErrorCode::ForeignKey,
                _ => ErrorCode::Conflict,
            },
            400 | 415 | 422 | 428 => ErrorCode::Invalid,
            // management: the file changed since it was read
            412 => ErrorCode::Conflict,
            401 => ErrorCode::Unauthorized,
            403 => ErrorCode::Forbidden,
            404 => ErrorCode::NotFound,
            408 | 504 => ErrorCode::Timeout,
            413 => ErrorCode::TooLarge,
            429 => ErrorCode::RateLimited,
            503 => ErrorCode::Unavailable,
            // a route the gateway doesn't serve yet
            501 => ErrorCode::Unsupported,
            _ => ErrorCode::Internal,
        }
    }
}

impl fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// A name of a query that doesn't exist, with the closest ones of the schema.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Suggestion {
    pub name: String,
    #[serde(rename = "didYouMean", default)]
    pub did_you_mean: Vec<String>,
}

/// What every operation that fails returns, on any transport: branch on [`Error::code`] (or [`Error::is`]).
#[derive(Debug, Clone)]
pub struct Error {
    pub code: ErrorCode,
    /// The name the gateway gave the error: SchemaError, ValidationError, ForbiddenError, NotFoundError, …
    pub name: Option<String>,
    /// The HTTP status the gateway answers it with (also on WebSocket and MCP); 0 when there is none
    pub status: u16,
    /// The code of the database, for an error of the database (Postgres 23505, MySQL ER_DUP_ENTRY, …)
    pub db_code: Option<String>,
    /// What kind of failure of the database it is, the same for every dialect (gateway ≥ 9.6): unique, foreign_key,
    /// not_null, check, lock_timeout, deadlock, serialization, query_timeout
    pub category: Option<String>,
    /// The entity of the sentence that failed in the database
    pub entity: Option<String>,
    /// What the sentence that failed did: insert, update, delete, select
    pub action: Option<String>,
    pub message: String,
    /// The names of the query that don't exist, with the closest ones
    pub suggestions: Vec<Suggestion>,
    pub transport: Option<Transport>,
    pub operation: Option<String>,
    /// What the gateway adds to some errors: a 412 of management brings the version and the text there now
    pub details: Option<Value>,
}

impl Error {
    /// Whether the error has that code.
    pub fn is(&self, code: ErrorCode) -> bool {
        self.code == code
    }

    pub(crate) fn new(code: ErrorCode, message: impl Into<String>) -> Error {
        Error {
            code,
            name: None,
            status: 0,
            db_code: None,
            category: None,
            entity: None,
            action: None,
            message: message.into(),
            suggestions: Vec::new(),
            transport: None,
            operation: None,
            details: None,
        }
    }

    pub(crate) fn on(mut self, transport: Transport) -> Error {
        self.transport.get_or_insert(transport);
        self
    }

    pub(crate) fn transport(transport: Transport, message: impl Into<String>) -> Error {
        Error::new(ErrorCode::Transport, message).on(transport)
    }

    pub(crate) fn timeout(transport: Transport, operation: &str, timeout: std::time::Duration) -> Error {
        let mut e = Error::new(ErrorCode::Timeout, format!("{operation} took longer than {timeout:?}")).on(transport);
        e.operation = Some(operation.to_string());
        e
    }

    pub(crate) fn unsupported(transport: Transport, operation: &str) -> Error {
        let where_ = match operation {
            "subscribeEntity" | "subscribeQuery" => "use a ws(s):// connection (or the SSE of GET /subscribe)",
            "unsubscribe" | "on" => "use a ws(s):// connection",
            "files" | "fileUpload" | "fileUrl" => "use an http(s):// or ws(s):// connection",
            "schemas" => "use an http(s):// or ws(s):// connection to the root of the gateway",
            "stream" => "reads in streaming need an http(s):// or ws(s):// connection",
            _ => "not on this transport",
        };
        let mut e = Error::new(ErrorCode::Unsupported, format!("{operation} is not available on {transport}: {where_}")).on(transport);
        e.operation = Some(operation.to_string());
        e
    }

    /// An error as the gateway answered it, on any transport
    pub(crate) fn gateway(
        transport: Transport,
        status: u16,
        name: Option<String>,
        db_code: Option<&Value>,
        message: String,
        suggestions: Vec<Suggestion>,
    ) -> Error {
        let db_code = match db_code {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) => Some(s.clone()),
            Some(other) => Some(other.to_string()),
        };
        Error {
            code: ErrorCode::of(status, db_code.as_deref()),
            name: name.filter(|n| !n.is_empty()),
            status,
            db_code,
            category: None,
            entity: None,
            action: None,
            message,
            suggestions,
            transport: Some(transport),
            operation: None,
            details: None,
        }
    }

    /// The category, entity and action of a failure of the database the body of the error has: the category says
    /// `unique` or `foreign_key` (the codes of the database are the fallback)
    pub(crate) fn with_fault(mut self, category: Option<String>, entity: Option<String>, action: Option<String>) -> Error {
        if self.status == 409 {
            match category.as_deref() {
                Some("unique") => self.code = ErrorCode::Unique,
                Some("foreign_key") => self.code = ErrorCode::ForeignKey,
                _ => {}
            }
        }
        self.category = category.filter(|c| !c.is_empty());
        self.entity = entity.filter(|e| !e.is_empty());
        self.action = action.filter(|a| !a.is_empty());
        self
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.code)?;
        if let Some(name) = &self.name {
            write!(f, " ({name})")?;
        }
        write!(f, ": {}", self.message)
    }
}

impl std::error::Error for Error {}

/// The result of an operation of the client.
pub type Result<T> = std::result::Result<T, Error>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_of_the_statuses() {
        assert_eq!(ErrorCode::of(400, None), ErrorCode::Invalid);
        assert_eq!(ErrorCode::of(415, None), ErrorCode::Invalid);
        assert_eq!(ErrorCode::of(422, None), ErrorCode::Invalid);
        assert_eq!(ErrorCode::of(401, None), ErrorCode::Unauthorized);
        assert_eq!(ErrorCode::of(403, None), ErrorCode::Forbidden);
        assert_eq!(ErrorCode::of(404, None), ErrorCode::NotFound);
        assert_eq!(ErrorCode::of(409, Some("23505")), ErrorCode::Unique);
        assert_eq!(ErrorCode::of(409, Some("ER_DUP_ENTRY")), ErrorCode::Unique);
        assert_eq!(ErrorCode::of(409, Some("23503")), ErrorCode::ForeignKey);
        assert_eq!(ErrorCode::of(409, Some("547")), ErrorCode::ForeignKey);
        assert_eq!(ErrorCode::of(409, None), ErrorCode::Conflict);
        assert_eq!(ErrorCode::of(412, None), ErrorCode::Conflict);
        assert_eq!(ErrorCode::of(428, None), ErrorCode::Invalid);
        assert_eq!(ErrorCode::of(501, None), ErrorCode::Unsupported);
        assert_eq!(ErrorCode::of(504, None), ErrorCode::Timeout);
        assert_eq!(ErrorCode::of(413, None), ErrorCode::TooLarge);
        assert_eq!(ErrorCode::of(429, None), ErrorCode::RateLimited);
        assert_eq!(ErrorCode::of(503, None), ErrorCode::Unavailable);
        assert_eq!(ErrorCode::of(500, None), ErrorCode::Internal);
    }

    #[test]
    fn a_numeric_db_code_is_text() {
        let e = Error::gateway(Transport::Http, 409, None, Some(&serde_json::json!(1062)), "dup".into(), vec![]);
        assert_eq!(e.code, ErrorCode::Unique);
        assert_eq!(e.db_code.as_deref(), Some("1062"));
        assert_eq!(e.to_string(), "unique: dup");
    }

    #[test]
    fn the_code_as_text() {
        assert_eq!(ErrorCode::NotFound.as_str(), "not_found");
        assert_eq!(serde_json::to_string(&ErrorCode::ForeignKey).unwrap(), "\"foreign_key\"");
    }
}
