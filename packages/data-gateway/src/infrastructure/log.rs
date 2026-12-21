//! The log of the gateway: one line per event, with its time and level (logger.level: error, warn, info, debug), and
//! the trace of the request it is about (G9). `logger.format: text` (the default) writes a line on stderr;
//! `logger.format: json` writes the log data model of OpenTelemetry on stdout. When the SDK exports logs (an endpoint),
//! each line is also a log record by OTLP, linked to the span of its request. The audit of the writes (`audit`) is a
//! JSON line on stdout (`type: audit`) and a log record (`event: audit`).

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::time::SystemTime;

use serde_json::{Map, Value};

use crate::domain::trace::TraceContext;
use crate::infrastructure::telemetry;

static LEVEL: AtomicU8 = AtomicU8::new(2);
static JSON: AtomicBool = AtomicBool::new(false);
static AUDIT: AtomicBool = AtomicBool::new(false);
static AUDIT_DATA: AtomicBool = AtomicBool::new(false);

tokio::task_local! {
    /// The span of the request being served (`traced`)
    pub static TRACE: TraceContext;
}

/// The trace id of the request being served, if any
pub fn trace_id() -> Option<String> {
    TRACE.try_with(|t| t.trace_id.clone()).ok()
}

fn rank(level: &str) -> u8 {
    match level {
        "error" => 0,
        "warn" => 1,
        "debug" => 3,
        _ => 2,
    }
}

pub fn set_level(level: &str) {
    LEVEL.store(rank(level), Ordering::Relaxed);
}

/// `logger.format`: `text` or `json`
pub fn set_format(format: &str) {
    JSON.store(format == "json", Ordering::Relaxed);
}

/// `audit.enabled` and `audit.includeData`
pub fn set_audit(enabled: bool, include_data: bool) {
    AUDIT.store(enabled, Ordering::Relaxed);
    AUDIT_DATA.store(include_data, Ordering::Relaxed);
}

/// Whether the writes are audited
pub fn auditing() -> bool {
    AUDIT.load(Ordering::Relaxed)
}

/// Whether an entry of the audit carries the data of its operation
pub fn audit_data() -> bool {
    AUDIT_DATA.load(Ordering::Relaxed)
}

fn write(level: &str, message: &str) {
    if rank(level) <= LEVEL.load(Ordering::Relaxed) {
        let at = SystemTime::now();
        if JSON.load(Ordering::Relaxed) {
            println!("{}", telemetry::json_line(at, level, message, None, &Map::new()));
        } else {
            let trace = trace_id().map(|id| format!(" trace={id}")).unwrap_or_default();
            eprintln!(
                "{} {level:5} [data-gateway] {message}{trace}",
                crate::application::schemas::now_iso()
            );
        }
        telemetry::emit(at, level, message, None, Map::new());
    }
}

/// An entry of the audit (`{ type: "audit", time, schema, transport, credential, operation, … }`): a JSON line on
/// stdout, and a log record `audit` by OTLP linked to the trace of its request. It never has the credential's secret.
pub fn audit(mut entry: Map<String, Value>) {
    if !auditing() {
        return;
    }
    let at = SystemTime::now();
    let time = crate::application::schemas::now_iso();
    let mut line = Map::new();
    line.insert("type".into(), Value::from("audit"));
    line.insert("time".into(), Value::from(time));
    line.append(&mut entry);
    if let Ok(trace) = TRACE.try_with(Clone::clone) {
        line.insert("traceId".into(), Value::from(trace.trace_id));
        line.insert("spanId".into(), Value::from(trace.span_id));
    }
    println!("{}", Value::Object(line.clone()));
    let message = format!(
        "{} {} by {}",
        line.get("operation").and_then(Value::as_str).unwrap_or("operation"),
        line.get("result").and_then(Value::as_str).unwrap_or_default(),
        line.get("credential").and_then(Value::as_str).unwrap_or_default()
    );
    let mut attributes = Map::new();
    for (key, value) in line {
        if matches!(key.as_str(), "type" | "time" | "traceId" | "spanId") {
            continue;
        }
        attributes.insert(format!("audit.{key}"), value);
    }
    telemetry::emit(at, "info", &message, Some("audit"), attributes);
}

pub fn error(message: &str) {
    write("error", message);
}

pub fn warn(message: &str) {
    write("warn", message);
}

pub fn info(message: &str) {
    write("info", message);
}

pub fn debug(message: &str) {
    write("debug", message);
}

/// Whether debug lines are written
pub fn debugging() -> bool {
    LEVEL.load(Ordering::Relaxed) >= 3
}
