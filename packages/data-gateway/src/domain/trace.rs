//! The context of a trace of W3C (Trace Context, G9): `traceparent: 00-<trace-id>-<parent-id>-<flags>`. The gateway
//! continues the trace of who calls (a span of its own, child of the caller's) or starts one, answers it in
//! `traceresponse` and writes its trace id in its log, so the request of an application (an operation of JPA) and what
//! the gateway did for it are seen together.

/// A span of the gateway in a trace
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TraceContext {
    /// 32 hex digits, the same in every span of the trace
    pub trace_id: String,
    /// 16 hex digits, this span
    pub span_id: String,
    /// the span of who called, when there was one
    pub parent_id: Option<String>,
    /// 2 hex digits: `01` sampled
    pub flags: String,
}

fn hex(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn random_hex(len: usize) -> String {
    let mut out = String::with_capacity(len);
    while out.len() < len {
        out.push_str(&uuid::Uuid::new_v4().simple().to_string());
    }
    out.truncate(len);
    out
}

impl TraceContext {
    /// A trace that starts in the gateway (sampled)
    pub fn start() -> Self {
        Self {
            trace_id: random_hex(32),
            span_id: random_hex(16),
            parent_id: None,
            flags: "01".into(),
        }
    }

    /// The span of the gateway under a `traceparent`, or a new trace when there is none or it isn't valid (as W3C says:
    /// a version `ff`, ids of zeros or of other lengths are not valid; a later version is read by its first four parts)
    pub fn under(traceparent: Option<&str>) -> Self {
        traceparent.and_then(Self::child_of).unwrap_or_else(Self::start)
    }

    fn child_of(traceparent: &str) -> Option<Self> {
        let parts: Vec<&str> = traceparent.trim().split('-').collect();
        if parts.len() < 4 {
            return None;
        }
        let (version, trace_id, parent_id, flags) = (parts[0], parts[1], parts[2], parts[3]);
        let valid = hex(version, 2)
            && version != "ff"
            && (version != "00" || parts.len() == 4)
            && hex(trace_id, 32)
            && trace_id.bytes().any(|b| b != b'0')
            && hex(parent_id, 16)
            && parent_id.bytes().any(|b| b != b'0')
            && hex(flags, 2);
        valid.then(|| Self {
            trace_id: trace_id.into(),
            span_id: random_hex(16),
            parent_id: Some(parent_id.into()),
            flags: flags.into(),
        })
    }

    /// The `traceparent` (and `traceresponse`) of this span
    pub fn header(&self) -> String {
        format!("00-{}-{}-{}", self.trace_id, self.span_id, self.flags)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_span_continues_the_trace_of_who_calls() {
        let t = TraceContext::under(Some("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"));
        assert_eq!(t.trace_id, "4bf92f3577b34da6a3ce929d0e0e4736");
        assert_eq!(t.parent_id.as_deref(), Some("00f067aa0ba902b7"));
        assert_ne!(t.span_id, "00f067aa0ba902b7");
        assert!(hex(&t.span_id, 16));
        assert_eq!(
            t.header(),
            format!("00-4bf92f3577b34da6a3ce929d0e0e4736-{}-01", t.span_id)
        );
    }

    #[test]
    fn a_traceparent_that_is_not_valid_starts_another_trace() {
        for wrong in [
            "",
            "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7",
            "ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
            "00-00000000000000000000000000000000-00f067aa0ba902b7-01",
            "00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01",
            "00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01",
            "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra",
        ] {
            let t = TraceContext::under(Some(wrong));
            assert!(t.parent_id.is_none(), "{wrong}");
            assert!(hex(&t.trace_id, 32) && hex(&t.span_id, 16));
        }
        let later = TraceContext::under(Some("01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra"));
        assert_eq!(later.trace_id, "4bf92f3577b34da6a3ce929d0e0e4736");
    }
}
