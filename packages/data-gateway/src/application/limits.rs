//! The limits of a role of a schema that the gateway enforces: how many queries a user may run in a minute, how large an
//! answer may be and how long a query may take (`orm.schemas[].authorization.roles`). The rows of a read are λORM's
//! (`maxRows`). Passing a limit is an error, never a cut in silence.

use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use lambdaorm::connection::PartEncoder;
use serde::Serialize;
use serde_json::json;

use crate::domain::auth::RoleLimits;
use crate::domain::error::{GatewayError, GatewayResult};

const WINDOW: Duration = Duration::from_secs(60);
/// from how many users the ones without queries in the last minute are forgotten
const SWEEP_FROM: usize = 1024;

/// The queries of the last minute of each user with a limit, in each schema; in the memory of this process
#[derive(Debug, Default)]
pub struct RateLimiter {
    seen: Mutex<HashMap<(String, String), VecDeque<Instant>>>,
}

impl RateLimiter {
    /// Counts a query, or says how long until the next one is allowed (a refused one doesn't count)
    pub fn admit(&self, schema: &str, user: &str, max: u64, now: Instant) -> Result<(), Duration> {
        let Ok(mut seen) = self.seen.lock() else {
            return Ok(());
        };
        let old = |at: &Instant| now.saturating_duration_since(*at) >= WINDOW;
        if seen.len() >= SWEEP_FROM {
            seen.retain(|_, times| times.back().is_some_and(|last| !old(last)));
        }
        let times = seen.entry((schema.to_owned(), user.to_owned())).or_default();
        while times.front().is_some_and(old) {
            times.pop_front();
        }
        let count = times.len() as u64;
        if count >= max {
            // the limit may have been lowered: the one that has to go for another to fit
            let blocking = times[(count - max) as usize];
            return Err(WINDOW.saturating_sub(now.saturating_duration_since(blocking)));
        }
        times.push_back(now);
        Ok(())
    }
}

/// The error of a user that passed `maxQueriesPerMinute`
pub fn too_many_queries(max: u64, wait: Duration) -> GatewayError {
    let seconds = wait.as_millis().div_ceil(1000).max(1) as u64;
    GatewayError::new(
        429,
        "TooManyQueriesError",
        format!("more than {max} queries in a minute (maxQueriesPerMinute of the role): try again in {seconds} s"),
    )
    .with_details(json!({ "maxQueriesPerMinute": max, "retryAfter": seconds }))
}

fn too_large(max: u64) -> GatewayError {
    GatewayError::new(
        413,
        "ResponseTooLargeError",
        format!(
            "the answer has more than {max} bytes (maxBytes of the role): ask for a page, for fewer properties, or aggregate"
        ),
    )
    .with_details(json!({ "maxBytes": max }))
}

/// Counts what is written, and stops once it is more than what is left
struct Counter {
    left: u64,
}

impl Write for Counter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.left = self
            .left
            .checked_sub(bytes.len() as u64)
            .ok_or_else(|| std::io::Error::other("more than maxBytes"))?;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// How much of `maxBytes` an answer has used. It is measured as JSON whatever the format it goes in, so a query passes
/// or not the same way by every transport; it stops measuring once it passes.
#[derive(Clone, Debug)]
pub struct Size {
    max: Option<u64>,
    used: Arc<AtomicU64>,
    passed: Arc<AtomicBool>,
}

impl Size {
    pub fn new(limits: &RoleLimits) -> Self {
        Size {
            max: limits.max_bytes,
            used: Arc::default(),
            passed: Arc::default(),
        }
    }

    /// Adds a part of the answer
    pub fn add<T: Serialize + ?Sized>(&self, part: &T) -> GatewayResult<()> {
        let Some(max) = self.max else { return Ok(()) };
        let left = max.saturating_sub(self.used.load(Ordering::Relaxed));
        let mut counter = Counter { left };
        let written = serde_json::to_writer(&mut counter, part);
        let bytes = left - counter.left;
        // the parts of a read are encoded at the same time
        let before = self.used.fetch_add(bytes, Ordering::Relaxed);
        if written.is_err() || before + bytes > max {
            self.passed.store(true, Ordering::Relaxed);
            return Err(too_large(max));
        }
        Ok(())
    }

    /// The whole answer, or what is left of it, off the threads of the runtime
    pub async fn check<T: Serialize + Send + 'static>(&self, value: T) -> GatewayResult<T> {
        if self.max.is_none() {
            return Ok(value);
        }
        let size = self.clone();
        tokio::task::spawn_blocking(move || size.add(&value).map(|()| value))
            .await
            .map_err(|e| GatewayError::internal(format!("the answer could not be measured: {e}")))?
    }

    /// The answer of a script or a procedure: it may have written, so its error says that it ran
    pub async fn check_done<T: Serialize + Send + 'static>(&self, value: T) -> GatewayResult<T> {
        self.check(value).await.map_err(|mut error| {
            error.message.push_str("; it ran, and what it wrote is written");
            error
        })
    }

    /// An encoder of parts that measures them too: once they pass, the read stops
    pub fn measured(&self, encode: &PartEncoder) -> PartEncoder {
        if self.max.is_none() {
            return Arc::clone(encode);
        }
        let (size, encode) = (self.clone(), Arc::clone(encode));
        Arc::new(move |rows| {
            size.add(&rows).map_err(|e| lambdaorm::Error::Other(e.message))?;
            encode(rows)
        })
    }

    /// The error of a read: that of the size when it was what stopped it
    pub fn error(&self, error: GatewayError) -> GatewayError {
        match self.max {
            Some(max) if self.passed.load(Ordering::Relaxed) => too_large(max),
            _ => error,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_user_has_its_queries_of_the_last_minute() {
        let limiter = RateLimiter::default();
        let start = Instant::now();
        let at = |s: u64| start + Duration::from_secs(s);
        assert!(limiter.admit("shop", "ana", 2, at(0)).is_ok());
        assert!(limiter.admit("shop", "ana", 2, at(10)).is_ok());
        assert_eq!(limiter.admit("shop", "ana", 2, at(20)), Err(Duration::from_secs(40)));
        // each user and schema on its own
        assert!(limiter.admit("shop", "leo", 2, at(20)).is_ok());
        assert!(limiter.admit("crm", "ana", 2, at(20)).is_ok());
        // the first one left the window; the refused one didn't count
        assert!(limiter.admit("shop", "ana", 2, at(60)).is_ok());
        assert_eq!(limiter.admit("shop", "ana", 2, at(60)), Err(Duration::from_secs(10)));
        // lowered to 1: the two of the window have to leave
        assert_eq!(limiter.admit("shop", "ana", 1, at(60)), Err(Duration::from_secs(60)));
    }

    #[test]
    fn the_users_without_queries_are_forgotten() {
        let limiter = RateLimiter::default();
        let start = Instant::now();
        for i in 0..SWEEP_FROM {
            assert!(limiter.admit("shop", &format!("u{i}"), 1, start).is_ok());
        }
        assert!(limiter.admit("shop", "last", 1, start + WINDOW).is_ok());
        assert_eq!(limiter.seen.lock().unwrap().len(), 1);
    }

    #[test]
    fn an_answer_is_measured_by_parts() {
        let limits = |max_bytes| RoleLimits {
            max_bytes,
            ..RoleLimits::default()
        };
        let size = Size::new(&limits(Some(10)));
        assert!(size.add("123456").is_ok()); // 8 with its quotes
        assert_eq!(size.error(GatewayError::internal("x")).status, 500);
        let error = size.add("1").unwrap_err(); // 3 more
        assert_eq!((error.status, error.name.as_str()), (413, "ResponseTooLargeError"));
        assert_eq!(size.error(GatewayError::internal("x")).status, 413);
        assert!(Size::new(&limits(Some(8))).add("123456").is_ok());
        assert!(Size::new(&limits(None)).add(&vec![1; 10_000]).is_ok());
    }
}
