//! What the engine of a source can do (G5): a client (the provider of JPA) checks it before an operation the source
//! can't do, and fails with a clear message instead of the opaque error of the source.

use serde_json::{Value, json};

/// The capabilities of a dialect of λORM; MongoDB, Http, Grpc, Mcp and an unknown
/// dialect can do nothing of this.
///
/// - `transactions`: the writes of a script commit or roll back together.
/// - `locks`: rows locked for update (`FOR UPDATE` and the like).
/// - `joins`: an include or a navigation is solved by the database in one query.
/// - `sequences`: sequences of the database, besides auto-increment columns.
pub fn of(dialect: Option<&str>) -> Value {
    let (transactions, locks, joins, sequences) = match dialect {
        Some("PostgreSQL" | "Oracle" | "SqlServer" | "MariaDB") => (true, true, true, true),
        Some("MySQL") => (true, true, true, false),
        Some("SqlLite" | "SQLjs") => (true, false, true, false),
        _ => (false, false, false, false),
    };
    json!({ "transactions": transactions, "locks": locks, "joins": joins, "sequences": sequences })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sql_engines_lock_and_mongo_does_not() {
        assert_eq!(of(Some("PostgreSQL"))["locks"], true);
        assert_eq!(of(Some("MySQL"))["sequences"], false);
        assert_eq!(of(Some("SqlLite"))["locks"], false);
        assert_eq!(of(Some("MongoDB"))["transactions"], false);
        assert_eq!(of(Some("Http"))["joins"], false);
        assert_eq!(of(None)["transactions"], false);
    }
}
