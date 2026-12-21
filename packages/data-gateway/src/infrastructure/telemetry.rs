//! OpenTelemetry in the gateway (L73, L74): the SDK of λORM started with the section `observability` and the standard
//! `OTEL_*` variables (they win), a `SERVER` span per HTTP request, WebSocket message and MCP call under the caller's
//! `traceparent` (λORM's spans under it), `http.server.request.duration`, and the log lines and the audit as log
//! records of OpenTelemetry.
//!
//! Without an endpoint nothing is exported (the metrics are still read at `/metrics`); with `OTEL_SDK_DISABLED=true`
//! no SDK starts. The exporters are λORM's (`lambdaorm::observability::sdk`): batches in a bounded queue, sent from
//! threads of their own, so exporting never holds a query (a full queue drops and counts).

use std::future::Future;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use lambdaorm::observability::sdk::ObservabilitySdk;
use lambdaorm_base::{LogAdapter, LogLevel, LogRecord, ResolvedObservability};
use opentelemetry::metrics::Histogram;
use opentelemetry::trace::{
    FutureExt as _, SpanContext, SpanId, SpanKind, Status, TraceContextExt as _, TraceFlags, TraceId, TraceState,
    Tracer as _,
};
use opentelemetry::{Context, InstrumentationScope, KeyValue, global};
use serde_json::{Map, Value, json};

use crate::domain::trace::TraceContext;
use crate::infrastructure::log::TRACE;

/// The instrumentation scope of the gateway's spans and metrics
pub const SCOPE: &str = "lambdaorm-data-gateway";

/// The buckets the semantic conventions advise for `http.server.request.duration` (seconds)
const HTTP_DURATION_BUCKETS: [f64; 14] = [
    0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1.0, 2.5, 5.0, 7.5, 10.0,
];

/// What the gateway started
struct Started {
    config: ResolvedObservability,
    /// the SDK exports spans
    traces: bool,
    /// the SDK measures (by OTLP, or read at /metrics)
    metrics: bool,
    /// the adapter of the logs of the SDK, when it exports logs
    logs: Option<Arc<dyn LogAdapter>>,
    http_duration: Option<Histogram<f64>>,
}

static STARTED: OnceLock<Started> = OnceLock::new();

fn scope() -> InstrumentationScope {
    InstrumentationScope::builder(SCOPE)
        .with_version(env!("CARGO_PKG_VERSION"))
        .build()
}

/// The defaults of the gateway, under the section `observability` as written: traces, metrics (by OTLP and at
/// /metrics) and logs by OTLP, all of them only where there is an endpoint.
fn with_defaults(written: Option<&Value>) -> Value {
    let mut config = json!({
        "serviceName": "data-gateway",
        "traces": { "enabled": true },
        "metrics": { "enabled": true, "exporters": [{ "type": "opentelemetry" }, { "type": "prometheus" }] },
        "logs": { "adapters": [{ "type": "opentelemetry" }] }
    });
    if let Some(Value::Object(written)) = written {
        for (key, value) in written {
            match (config.get_mut(key), value) {
                (Some(Value::Object(default)), Value::Object(own)) => {
                    for (k, v) in own {
                        default.insert(k.clone(), v.clone());
                    }
                }
                _ => {
                    config[key] = value.clone();
                }
            }
        }
    }
    config
}

/// The effective configuration: the section `observability` (with the gateway's defaults) and the `OTEL_*` variables
pub fn resolve(written: Option<&Value>, env: &std::collections::HashMap<String, String>) -> ResolvedObservability {
    lambdaorm_base::schema::observability::resolve(Some(&with_defaults(written)), env)
}

/// Starts the SDK (once, before the schemas load): the signals it started
pub fn start(written: Option<&Value>) -> Vec<&'static str> {
    let config = resolve(written, &lambdaorm_base::schema::observability::process_env());
    let warn = |message: String| crate::infrastructure::log::warn(&message);
    let signals = ObservabilitySdk::start(&config, &warn).unwrap_or_default();
    let traces = signals.contains(&"traces");
    let metrics = signals.contains(&"metrics");
    let logs = signals
        .contains(&"logs")
        .then(|| ObservabilitySdk::log_adapter(None))
        .flatten();
    let http_duration = metrics.then(|| {
        global::meter_with_scope(scope())
            .f64_histogram("http.server.request.duration")
            .with_description("Duration of HTTP server requests")
            .with_unit("s")
            .with_boundaries(HTTP_DURATION_BUCKETS.to_vec())
            .build()
    });
    let _ = STARTED.set(Started {
        config,
        traces,
        metrics,
        logs,
        http_duration,
    });
    signals
}

/// Exports what is pending and stops the SDK (at the end)
pub fn shutdown() {
    ObservabilitySdk::shutdown();
}

/// The configuration λORM traces and measures a schema with when the schema has no `observability` of its own:
/// the gateway's, with only what its SDK started
pub fn for_schema() -> Option<ResolvedObservability> {
    let started = STARTED.get()?;
    if !started.traces && !started.metrics {
        return None;
    }
    let mut config = started.config.clone();
    config.traces.enabled = started.traces;
    config.metrics.enabled = started.metrics;
    Some(config)
}

/// The metrics in the text of Prometheus (`/metrics`): the gateway's and λORM's, by the names of the compatibility
/// OpenTelemetry → Prometheus
pub fn prometheus() -> Option<String> {
    ObservabilitySdk::prometheus_metrics()
}

fn tracing() -> bool {
    STARTED.get().is_some_and(|s| s.traces)
}

/// The resource of the log lines in JSON
fn resource() -> Map<String, Value> {
    let mut resource = Map::new();
    if let Some(started) = STARTED.get() {
        for (key, value) in &started.config.resource {
            resource.insert(key.clone(), value.clone());
        }
        resource.insert("service.name".into(), Value::from(started.config.service_name.clone()));
    } else {
        resource.insert("service.name".into(), Value::from("data-gateway"));
    }
    resource
}

// ─── spans ───────────────────────────────────────────────────────────────────────────────────────────────────────

/// The span context of a `traceparent`, as W3C says it (one not valid is none)
fn remote(traceparent: Option<&str>) -> Option<SpanContext> {
    let trace = TraceContext::under(traceparent);
    let parent = trace.parent_id.as_deref()?;
    let flags = u8::from_str_radix(&trace.flags, 16).unwrap_or(0);
    Some(SpanContext::new(
        TraceId::from_hex(&trace.trace_id).ok()?,
        SpanId::from_hex(parent).ok()?,
        TraceFlags::new(flags & 1),
        true,
        TraceState::default(),
    ))
}

/// A span of the gateway, and its trace for the log lines and `traceresponse`
pub struct Span {
    cx: Context,
    pub trace: TraceContext,
    started: Instant,
}

impl Span {
    /// A `SERVER` span under the caller's `traceparent` (one not valid, or none: under the span in course, or a new
    /// trace); without traces, the context of the trace as before (G9)
    pub fn server(name: impl Into<String>, traceparent: Option<&str>, attributes: Vec<KeyValue>) -> Self {
        Self::start(name.into(), SpanKind::Server, traceparent, attributes)
    }

    fn start(name: String, kind: SpanKind, traceparent: Option<&str>, attributes: Vec<KeyValue>) -> Self {
        let started = Instant::now();
        if !tracing() {
            let trace = match traceparent {
                None => TRACE.try_with(Clone::clone).unwrap_or_else(|_| TraceContext::start()),
                Some(_) => TraceContext::under(traceparent),
            };
            return Span {
                cx: Context::current(),
                trace,
                started,
            };
        }
        let parent = match remote(traceparent) {
            Some(remote) => Context::new().with_remote_span_context(remote),
            None => Context::current(),
        };
        let tracer = global::tracer_with_scope(scope());
        let span = tracer
            .span_builder(name)
            .with_kind(kind)
            .with_attributes(attributes)
            .start_with_context(&tracer, &parent);
        let parent_id = parent
            .span()
            .span_context()
            .is_valid()
            .then(|| parent.span().span_context().span_id().to_string());
        let cx = parent.with_span(span);
        let own = cx.span().span_context().clone();
        let trace = TraceContext {
            trace_id: own.trace_id().to_string(),
            span_id: own.span_id().to_string(),
            parent_id,
            flags: format!("{:02x}", own.trace_flags().to_u8()),
        };
        Span { cx, trace, started }
    }

    /// Runs `run` inside the span: λORM's spans are its children, the log lines carry its trace
    pub async fn run<F: Future>(&self, run: F) -> F::Output {
        TRACE.scope(self.trace.clone(), run.with_context(self.cx.clone())).await
    }

    pub fn set_name(&self, name: impl Into<String>) {
        self.cx.span().update_name(name.into());
    }

    pub fn set_attribute(&self, attribute: KeyValue) {
        self.cx.span().set_attribute(attribute);
    }

    /// Ends it, failed with `error` (its type: a status, the name of an error; never data)
    pub fn end(self, error: Option<String>) -> std::time::Duration {
        let span = self.cx.span();
        if let Some(error) = error {
            span.set_attribute(KeyValue::new("error.type", error.clone()));
            span.set_status(Status::error(error));
        }
        span.end();
        self.started.elapsed()
    }
}

// ─── HTTP ────────────────────────────────────────────────────────────────────────────────────────────────────────

tokio::task_local! {
    /// The route template of the HTTP request being served, as its handler says it
    static ROUTE: Arc<Mutex<Option<String>>>;
}

/// The route of the HTTP request being served, a template (`/data-gateway/{schema}/execute`): the name of its span
/// and the `http.route` of its metric
pub fn route(template: impl Into<String>) {
    let _ = ROUTE.try_with(|route| {
        if let Ok(mut route) = route.lock() {
            *route = Some(template.into());
        }
    });
}

/// A template of a path: each segment that is not a word of the routes of the gateway is a parameter
pub fn template(segments: &[&str]) -> String {
    const WORDS: &[&str] = &[
        "execute",
        "execute-queued",
        "queries",
        "call",
        "script",
        "transactions",
        "commit",
        "rollback",
        "files",
        "upload",
        "url",
        "subscribe",
        "schema",
        "version",
        "domain",
        "sources",
        "entities",
        "search",
        "describe",
        "enums",
        "mappings",
        "stages",
        "views",
        "exists",
        "export",
        "import",
        "whoami",
        "typings",
        "constraints",
        "metadata",
        "model",
        "parameters",
        "plan",
        "approvals",
        "health",
        "ping",
        "metrics",
        "admin",
        "sessions",
        "workspaces",
        "history",
        "jobs",
        "build",
        "code",
        "env",
        "users",
        "roles",
        "keys",
        "access",
        "state",
        "observability",
        "ui",
        "config",
        "commands",
        "tools",
        "catalog",
        "test",
        "connections",
        "events",
        "login",
        "logout",
        "current",
        "refresh",
        "docs",
        "projects",
        "workbench",
        "elements",
    ];
    let mut out = String::new();
    for (i, segment) in segments.iter().enumerate() {
        out.push('/');
        if i == 0 || WORDS.contains(segment) {
            out.push_str(segment);
        } else {
            out.push_str("{param}");
        }
    }
    if out.is_empty() {
        out.push('/');
    }
    out
}

/// Serves an HTTP request in its span (`SERVER`, under its `traceparent`): its name and `http.route` are the route
/// its handler says; `http.server.request.duration` is recorded when it ends
pub async fn http<F, Fut>(
    method: &str,
    path: &str,
    traceparent: Option<&str>,
    run: F,
) -> (axum::response::Response, TraceContext)
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = axum::response::Response>,
{
    let span = Span::server(
        method.to_owned(),
        traceparent,
        vec![
            KeyValue::new("http.request.method", method.to_owned()),
            KeyValue::new("url.path", path.to_owned()),
            KeyValue::new("url.scheme", "http"),
        ],
    );
    let slot: Arc<Mutex<Option<String>>> = Arc::default();
    let response = ROUTE.scope(Arc::clone(&slot), span.run(run())).await;
    let status = response.status().as_u16();
    let route = slot.lock().ok().and_then(|r| r.clone());
    if let Some(route) = &route {
        span.set_name(format!("{method} {route}"));
        span.set_attribute(KeyValue::new("http.route", route.clone()));
    }
    span.set_attribute(KeyValue::new("http.response.status_code", i64::from(status)));
    let trace = span.trace.clone();
    let elapsed = span.end((status >= 500).then(|| status.to_string()));
    if let Some(histogram) = STARTED.get().and_then(|s| s.http_duration.as_ref()) {
        let mut attributes = vec![
            KeyValue::new("http.request.method", method.to_owned()),
            KeyValue::new("url.scheme", "http"),
            KeyValue::new("http.response.status_code", i64::from(status)),
        ];
        if let Some(route) = route {
            attributes.push(KeyValue::new("http.route", route));
        }
        if status >= 500 {
            attributes.push(KeyValue::new("error.type", status.to_string()));
        }
        histogram.record(elapsed.as_secs_f64(), &attributes);
    }
    (response, trace)
}

// ─── JSON-RPC (WebSocket, MCP) ───────────────────────────────────────────────────────────────────────────────────

/// The span of a JSON-RPC message (a WebSocket of the gateway, MCP): named by its method (and the tool of a
/// `tools/call`), under the `traceparent` of its `params._meta`, else under the span in course
pub fn rpc(message: &Value, system: &str) -> Span {
    let method = message.get("method").and_then(Value::as_str).unwrap_or("message");
    let mut attributes = vec![
        KeyValue::new("rpc.system", "jsonrpc"),
        KeyValue::new("rpc.method", method.to_owned()),
        KeyValue::new("rpc.jsonrpc.version", "2.0"),
        KeyValue::new("network.transport", "tcp"),
        KeyValue::new("lambdaorm.transport", system.to_owned()),
    ];
    if let Some(id) = message.get("id").filter(|id| !id.is_null()) {
        attributes.push(KeyValue::new(
            "rpc.jsonrpc.request_id",
            id.as_str().map_or_else(|| id.to_string(), str::to_owned),
        ));
    }
    let mut name = method.to_owned();
    if system.starts_with("mcp") {
        attributes.push(KeyValue::new("mcp.method.name", method.to_owned()));
        if let Some(tool) = message.pointer("/params/name").and_then(Value::as_str)
            && method == "tools/call"
        {
            attributes.push(KeyValue::new("gen_ai.tool.name", tool.to_owned()));
            name = format!("{method} {tool}");
        }
    }
    Span::server(name, crate::infrastructure::web::meta_traceparent(message), attributes)
}

/// Runs a JSON-RPC message in its span; an answer with an `error` ends it failed (its code)
pub async fn in_rpc<F: Future<Output = Option<Value>>>(message: &Value, system: &str, run: F) -> Option<Value> {
    let span = rpc(message, system);
    let answer = span.run(run).await;
    let error = answer
        .as_ref()
        .and_then(|a| a.get("error"))
        .map(|e| e.get("code").map_or_else(|| "error".to_owned(), ToString::to_string));
    // a tool of MCP that failed answers isError
    let error = error.or_else(|| {
        answer
            .as_ref()
            .and_then(|a| a.pointer("/result/isError"))
            .and_then(Value::as_bool)
            .filter(|failed| *failed)
            .map(|_| "tool_error".to_owned())
    });
    if let Some(error) = &error {
        span.set_attribute(KeyValue::new("rpc.response.status_code", error.clone()));
    }
    span.end(error);
    answer
}

// ─── logs ────────────────────────────────────────────────────────────────────────────────────────────────────────

/// The severity number of the log data model of OpenTelemetry
fn severity_number(level: &str) -> u8 {
    match level {
        "debug" => 5,
        "warn" => 13,
        "error" => 17,
        _ => 9,
    }
}

fn log_level(level: &str) -> LogLevel {
    match level {
        "debug" => LogLevel::Debug,
        "warn" => LogLevel::Warn,
        "error" => LogLevel::Error,
        _ => LogLevel::Info,
    }
}

/// A log line in the log data model of OpenTelemetry (JSON), with the trace of the request it is about
pub fn json_line(
    at: SystemTime,
    level: &str,
    message: &str,
    event: Option<&str>,
    attributes: &Map<String, Value>,
) -> String {
    let mut line = Map::new();
    let nanos = at.duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    line.insert("Timestamp".into(), Value::from(nanos.to_string()));
    if let Ok(trace) = TRACE.try_with(Clone::clone) {
        line.insert("TraceId".into(), Value::from(trace.trace_id));
        line.insert("SpanId".into(), Value::from(trace.span_id));
        line.insert("TraceFlags".into(), Value::from(trace.flags));
    }
    line.insert("SeverityText".into(), Value::from(level.to_ascii_uppercase()));
    line.insert("SeverityNumber".into(), Value::from(severity_number(level)));
    line.insert("Body".into(), Value::from(message));
    if let Some(event) = event {
        line.insert("EventName".into(), Value::from(event));
    }
    line.insert("Resource".into(), Value::Object(resource()));
    line.insert(
        "InstrumentationScope".into(),
        json!({ "Name": SCOPE, "Version": env!("CARGO_PKG_VERSION") }),
    );
    if !attributes.is_empty() {
        line.insert("Attributes".into(), Value::Object(attributes.clone()));
    }
    Value::Object(line).to_string()
}

/// A log record by OTLP, when the SDK exports logs: linked to the span in course
pub fn emit(at: SystemTime, level: &str, message: &str, event: Option<&str>, attributes: Map<String, Value>) {
    let Some(adapter) = STARTED.get().and_then(|s| s.logs.as_ref()) else {
        return;
    };
    let (trace_id, span_id) = TRACE
        .try_with(|t| (Some(t.trace_id.clone()), Some(t.span_id.clone())))
        .unwrap_or_default();
    let record = LogRecord {
        time: crate::application::schemas::iso_of_ms(
            at.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64
        ),
        level: log_level(level),
        message: message.to_owned(),
        event: event.map(str::to_owned),
        attributes: (!attributes.is_empty()).then_some(attributes),
        error: None,
        trace_id,
        span_id,
    };
    let _ = adapter.write(&record);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_variables_win_over_the_section_and_the_section_over_the_defaults() {
        let env = |pairs: &[(&str, &str)]| {
            pairs
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
                .collect::<std::collections::HashMap<_, _>>()
        };
        // nothing: nothing is exported, but traces and metrics are on for when there is an endpoint
        let none = resolve(None, &env(&[]));
        assert_eq!(none.service_name, "data-gateway");
        assert_eq!(none.exporter.kind, "none");
        assert!(none.traces.enabled && none.metrics.enabled);
        // only the variables
        let only = resolve(
            None,
            &env(&[
                ("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector:4318"),
                ("OTEL_SERVICE_NAME", "gateway-a"),
                ("OTEL_TRACES_SAMPLER", "parentbased_traceidratio"),
                ("OTEL_TRACES_SAMPLER_ARG", "0.25"),
            ]),
        );
        assert_eq!(only.service_name, "gateway-a");
        assert_eq!(
            only.exporter.signal_endpoint("traces").as_deref(),
            Some("http://collector:4318/v1/traces")
        );
        assert!(only.traces.sampler.parent_based);
        assert!((only.traces.sampler.ratio - 0.25).abs() < f64::EPSILON);
        assert!(only.logs.adapters.iter().any(|a| a.kind == "opentelemetry"));
        // the section: its keys over the defaults, the variables over it
        let written = json!({ "serviceName": "gw", "metrics": { "enabled": false }, "exporter": { "type": "otlp", "endpoint": "http://a:4318" } });
        let config = resolve(
            Some(&written),
            &env(&[("OTEL_EXPORTER_OTLP_ENDPOINT", "http://b:4318")]),
        );
        assert_eq!(config.service_name, "gw");
        assert!(!config.metrics.enabled);
        assert!(config.traces.enabled);
        assert_eq!(config.exporter.endpoint.as_deref(), Some("http://b:4318"));
        // OTEL_SDK_DISABLED: off
        let disabled = resolve(Some(&written), &env(&[("OTEL_SDK_DISABLED", "true")]));
        assert!(disabled.sdk_disabled && !disabled.traces.enabled);
    }

    #[test]
    fn a_route_is_a_template() {
        assert_eq!(template(&["execute"]), "/execute");
        assert_eq!(template(&["queries", "byName"]), "/queries/{param}");
        assert_eq!(
            template(&["transactions", "abc", "commit"]),
            "/transactions/{param}/commit"
        );
        assert_eq!(template(&["stages", "default", "export"]), "/stages/{param}/export");
        assert_eq!(template(&[]), "/");
    }

    #[test]
    fn a_log_line_in_the_log_data_model() {
        let mut attributes = Map::new();
        attributes.insert("lambdaorm.schema".into(), Value::from("iot"));
        let at = UNIX_EPOCH + std::time::Duration::from_secs(1_797_847_200);
        let line = json_line(at, "warn", "hello", Some("audit"), &attributes);
        let line: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(line["SeverityText"], "WARN");
        assert_eq!(line["SeverityNumber"], 13);
        assert_eq!(line["Body"], "hello");
        assert_eq!(line["EventName"], "audit");
        assert_eq!(line["Timestamp"], "1797847200000000000");
        assert_eq!(line["Attributes"]["lambdaorm.schema"], "iot");
        assert!(line["Resource"]["service.name"].is_string());
    }
}
