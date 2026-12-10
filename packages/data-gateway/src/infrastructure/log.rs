//! The log of the gateway: one line per event on stderr, with its time and level (logger.level: error, warn, info,
//! debug).

use std::sync::atomic::{AtomicU8, Ordering};

static LEVEL: AtomicU8 = AtomicU8::new(2);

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
        eprintln!(
            "{} {level:5} [data-gateway] {message}",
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
