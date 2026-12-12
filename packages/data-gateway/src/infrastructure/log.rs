//! The log of the gateway: one line per event on stderr, with its time and level (logger.level: error, warn, info,
//! debug), and the trace id of the request it is about (G9).

use std::sync::atomic::{AtomicU8, Ordering};

use crate::domain::trace::TraceContext;

static LEVEL: AtomicU8 = AtomicU8::new(2);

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

fn write(level: &str, message: &str) {
    if rank(level) <= LEVEL.load(Ordering::Relaxed) {
        let trace = trace_id().map(|id| format!(" trace={id}")).unwrap_or_default();
        eprintln!(
            "{} {level:5} [data-gateway] {message}{trace}",
            crate::application::schemas::now_iso()
        );
    }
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
