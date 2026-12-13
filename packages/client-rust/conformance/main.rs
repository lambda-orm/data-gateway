#![allow(clippy::result_large_err)]
//! The conformance suite (`packages/conformance`) with the Rust client: every case on the five transports, through
//! the public API of the client, and the subscriptions on ws. `cargo run --example conformance` with the environment
//! of the suite up (`packages/conformance/README.md`).
//!
//! ```sh
//! cargo run --example conformance -- [--transport http,ws,mcp+http,mcp+sse,mcp+ws] [--case <text in the name>]
//! ```

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use lambdaorm_gateway::{
    events, Client, Error, Event, FileUploadRequest, Options, QueryOptions, ScriptOptions, SubscribeTarget, Transaction,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sha2::Sha256;

const SCHEMA: &str = "northwind";
const TRANSPORTS: [&str; 5] = ["http", "ws", "mcp+http", "mcp+sse", "mcp+ws"];

fn connections() -> HashMap<&'static str, String> {
    let host = std::env::var("CONFORMANCE_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    HashMap::from([
        ("http", format!("http://{host}:19080/{SCHEMA}")),
        ("ws", format!("ws://{host}:19083/{SCHEMA}")),
        ("mcp+http", format!("mcp+http://{host}:19081/{SCHEMA}")),
        ("mcp+sse", format!("mcp+sse://{host}:19081/{SCHEMA}")),
        ("mcp+ws", format!("mcp+ws://{host}:19082/{SCHEMA}")),
    ])
}

// the JWT of the suite (runner/index.mjs): HS256 with this secret; public, only for tests
const JWT_SECRET: &str = "conformance-jwt-secret-of-32-bytes!!";
const JWT_ISSUER: &str = "https://conformance.lambdaorm";
const JWT_AUDIENCE: &str = "data-gateway";

fn jwt(sub: &str, roles: &[&str], expires_in: i64, claims: Value) -> String {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
    let mut payload = json!({ "iss": JWT_ISSUER, "aud": JWT_AUDIENCE, "sub": sub, "roles": roles, "tenant": "conformance", "iat": now, "exp": now + expires_in });
    if let Value::Object(claims) = claims {
        for (k, v) in claims {
            payload[k] = v;
        }
    }
    let b64 = |v: &Value| URL_SAFE_NO_PAD.encode(v.to_string());
    let unsigned = format!("{}.{}", b64(&json!({ "alg": "HS256", "typ": "JWT" })), b64(&payload));
    let mut mac = Hmac::<Sha256>::new_from_slice(JWT_SECRET.as_bytes()).unwrap();
    mac.update(unsigned.as_bytes());
    format!("{unsigned}.{}", URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes()))
}

/// How a credential of a case is sent: an API key, or a token
fn credential_of(name: &str) -> Options {
    match name {
        "jwtReader" => Options::new().token(jwt("jwt-reader", &["northwind.shop.reader"], 600, json!({}))),
        "jwtBackend" => Options::new().token(jwt("jwt-backend", &["northwind.shop.backend"], 600, json!({}))),
        "jwtExpired" => Options::new().token(jwt("jwt-reader", &["northwind.shop.reader"], -120, json!({}))),
        "jwtSales" => Options::new().token(jwt("jwt-sales", &["northwind.sales.reader"], 600, json!({ "country": "Germany" }))),
        "jwtSeller" => Options::new().token(jwt("jwt-seller", &["northwind.shop.seller"], 600, json!({ "country": "Germany" }))),
        "jwtCustomer" => Options::new().token(jwt("jwt-customer", &["northwind.shop.customer"], 600, json!({ "country": "Germany" }))),
        "backend" => Options::new().api_key("conformance-backend-key"),
        "basicReader" => Options::new().basic("basic-reader", "conformance-basic-password"),
        "basicWrong" => Options::new().basic("basic-reader", "not-its-password"),
        _ => Options::new().api_key("conformance-reader-key"),
    }
}

// ------------------------------------------------------------------------------------------------------- the cases

#[derive(Deserialize, Clone, Default)]
struct Step {
    #[serde(default)]
    operation: String,
    #[serde(default)]
    args: Value,
    #[serde(default)]
    expect: Value,
    #[serde(default)]
    mcp: Option<Value>,
}

#[derive(Deserialize)]
struct Case {
    #[serde(flatten)]
    step: Step,
    name: String,
    #[serde(default)]
    credential: Option<String>,
    /// on a connection to the root of the gateway (its URL without the schema)
    #[serde(default)]
    root: bool,
    #[serde(default)]
    transports: Option<Vec<String>>,
    /// the features of the gateway it needs: CONFORMANCE_SKIP leaves them out
    #[serde(default)]
    requires: Vec<String>,
    #[serde(default)]
    steps: Option<Vec<Step>>,
}

fn load_cases() -> Vec<Case> {
    let skipped: Vec<String> =
        std::env::var("CONFORMANCE_SKIP").unwrap_or_default().split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../conformance/cases");
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    files
        .iter()
        .flat_map(|f| {
            let text = std::fs::read_to_string(f).unwrap();
            serde_json::from_str::<Vec<Case>>(&text).unwrap_or_else(|e| panic!("{}: {e}", f.display()))
        })
        .filter(|c| !c.requires.iter().any(|feature| skipped.contains(feature)))
        .collect()
}

/// "$0", "$1"… is the result of that step ("$0.id" a field of it); "$transport" the name of the transport
fn resolve(value: &Value, results: &[Value], transport: &str) -> Value {
    match value {
        Value::String(s) if s == "$transport" => json!(transport),
        Value::String(s)
            if s.len() > 1
                && s.starts_with('$')
                && s[1..].split('.').next().is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())) =>
        {
            let mut parts = s[1..].split('.');
            let step = parts.next().unwrap().parse::<usize>().unwrap();
            let mut out = results.get(step).cloned().unwrap_or(Value::Null);
            for key in parts {
                out = out.get(key).cloned().unwrap_or(Value::Null);
            }
            out
        }
        Value::String(s) => json!(s.replace("$transport", transport)),
        Value::Array(list) => Value::Array(list.iter().map(|v| resolve(v, results, transport)).collect()),
        Value::Object(map) => Value::Object(map.iter().map(|(k, v)| (k.clone(), resolve(v, results, transport))).collect()),
        other => other.clone(),
    }
}

// --------------------------------------------------------------------------------------------------- the operations

fn s<'a>(a: &'a Value, key: &str) -> &'a str {
    a.get(key).and_then(Value::as_str).unwrap_or("")
}

fn options<T: serde::de::DeserializeOwned>(a: &Value) -> Option<T> {
    a.get("options").filter(|o| !o.is_null()).map(|o| serde_json::from_value(o.clone()).expect("the options of the case"))
}

fn plain(v: impl serde::Serialize) -> Value {
    serde_json::to_value(v).unwrap()
}

/// stream: its batches in one list; take: stop once it has that many (dropping the stream stops the read)
async fn collect(c: &Client, query: &str, data: Value, options: Option<QueryOptions>, take: Option<u64>) -> Result<Value, Error> {
    let mut stream = c.stream(query, data, options.as_ref()).await?;
    let mut rows = Vec::new();
    while let Some(batch) = stream.next_batch().await? {
        rows.extend(batch);
        if let Some(take) = take {
            if rows.len() as u64 >= take {
                rows.truncate(take as usize);
                stream.close().await;
                return Ok(Value::Array(rows));
            }
        }
    }
    Ok(Value::Array(rows))
}

/// The transactions the cases began, by their id
fn transactions() -> &'static Mutex<HashMap<String, Arc<Transaction>>> {
    static TRANSACTIONS: OnceLock<Mutex<HashMap<String, Arc<Transaction>>>> = OnceLock::new();
    TRANSACTIONS.get_or_init(Default::default)
}

fn tx(id: &str) -> Arc<Transaction> {
    transactions().lock().unwrap().get(id).cloned().unwrap_or_else(|| panic!("no transaction {id} was begun"))
}

/// Each operation of the cases as the public API of the client does it
async fn run(c: &Client, operation: &str, a: &Value) -> Option<Result<Value, Error>> {
    let data = a.get("data").cloned().unwrap_or(Value::Null);
    Some(match operation {
        "execute" if !s(a, "transaction").is_empty() => {
            tx(s(a, "transaction")).execute(s(a, "query"), data, options::<QueryOptions>(a).as_ref()).await
        }
        "executeScript" if !s(a, "transaction").is_empty() => {
            tx(s(a, "transaction")).execute_script(s(a, "script"), data, options::<ScriptOptions>(a).as_ref()).await
        }
        "transactionBegin" => match c.begin(None).await {
            Ok(begun) => {
                let id = begun.id().to_string();
                transactions().lock().unwrap().insert(id.clone(), Arc::new(begun));
                Ok(json!({ "id": id }))
            }
            Err(e) => Err(e),
        },
        "transactionCommit" => tx(s(a, "id")).commit().await.map(|()| Value::Null),
        "transactionRollback" => tx(s(a, "id")).rollback().await.map(|()| Value::Null),
        "execute" => c.execute(s(a, "query"), data, options::<QueryOptions>(a).as_ref()).await,
        "stream" => collect(c, s(a, "query"), data, options::<QueryOptions>(a), a.get("take").and_then(Value::as_u64)).await,
        "executeScript" => c.execute_script(s(a, "script"), data, options::<ScriptOptions>(a).as_ref()).await,
        "plan" => c.plan(s(a, "query"), options::<QueryOptions>(a).as_ref()).await.map(plain),
        "metadata" => c.metadata(s(a, "query")).await.map(plain),
        "model" => c.model(s(a, "query")).await.map(plain),
        "parameters" => c.parameters(s(a, "query")).await.map(plain),
        "constraints" => c.constraints(s(a, "query")).await.map(plain),
        "queries" => c.queries().await.map(plain),
        "query" => c.query(s(a, "name"), data, options::<QueryOptions>(a).as_ref()).await,
        "schemaVersion" => c.schema().version().await.map(plain),
        "domain" => c.schema().domain().await.map(plain),
        "entities" => c.schema().entities().await.map(plain),
        "entity" => c.schema().entity(s(a, "entity")).await.map(plain),
        "search" => c.schema().search(s(a, "text")).await.map(plain),
        "describe" => {
            let names: Vec<&str> =
                a.get("entities").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
            c.schema().describe(&names).await.map(plain)
        }
        "enums" => c.schema().enums().await.map(plain),
        "enum" => c.schema().enum_(s(a, "enum")).await.map(plain),
        "sources" => c.schema().sources().await.map(plain),
        "source" => c.schema().source(s(a, "source")).await.map(plain),
        "mappings" => c.schema().mappings().await.map(plain),
        "mapping" => c.schema().mapping(s(a, "mapping")).await.map(plain),
        "stages" => c.schema().stages().await.map(plain),
        "stage" => c.schema().stage(s(a, "stage")).await.map(plain),
        "views" => c.schema().views().await.map(plain),
        "stageExists" => c.stage().exists(s(a, "stage")).await.map(|exists| json!({ "exists": exists })),
        "stageExport" => c.stage().export(s(a, "stage")).await.map(plain),
        "version" => c.general().version().await.map(plain),
        "health" => c.general().health().await.map(plain),
        "ping" => c.general().ping().await.map(plain),
        "schemas" => c.general().schemas().await.map(plain),
        "typings" => c.schema().typings().await.map(plain),
        "whoami" => c.whoami().await.map(plain),
        "files" => c.files().list().await.map(plain),
        "fileUpload" => {
            let text = |key: &str| Some(s(a, key).to_string()).filter(|v| !v.is_empty());
            let file =
                FileUploadRequest { name: text("name"), kind: text("type"), size: a.get("size").and_then(Value::as_u64).unwrap_or(0) };
            c.files().upload(s(a, "entity"), s(a, "property"), &file).await.map(plain)
        }
        "fileUrl" => c.files().url(s(a, "entity"), s(a, "property"), s(a, "key")).await.map(plain),
        _ => return None,
    })
}

// ------------------------------------------------------------------------------------------------------ comparisons

/// Equal as JSON: the order of the keys doesn't matter, and 97 is 97.0
fn equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(x, y)| equal(x, y)),
        (Value::Object(x), Value::Object(y)) => x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| equal(v, w))),
        _ => a == b,
    }
}

/// Every key of expected is in actual with a matching value; lists have the same length and match one by one
fn matches(actual: &Value, expected: &Value) -> bool {
    match expected {
        Value::Array(e) => actual.as_array().is_some_and(|a| a.len() == e.len() && a.iter().zip(e).all(|(a, e)| matches(a, e))),
        Value::Object(e) => actual.as_object().is_some_and(|a| e.iter().all(|(k, v)| matches(a.get(k).unwrap_or(&Value::Null), v))),
        _ => equal(actual, expected),
    }
}

fn type_of(v: &Value) -> &'static str {
    match v {
        Value::String(_) => "string",
        Value::Number(_) => "number",
        Value::Bool(_) => "boolean",
        _ => "object",
    }
}

fn show(v: &Value) -> String {
    let text = v.to_string();
    if text.chars().count() > 300 {
        format!("{}…", text.chars().take(300).collect::<String>())
    } else {
        text
    }
}

/// None when the outcome is what was expected; else what went wrong
fn check(expect: &Value, result: &Value, error: Option<&Error>) -> Option<String> {
    if let Some(expected) = expect.get("error") {
        let Some(e) = error else { return Some(format!("expected the error {}, got the result {}", show(expected), show(result))) };
        let code = s(expected, "code");
        if e.code.as_str() != code {
            return Some(format!("expected the error code {code}, got {} ({:?} {}: {})", e.code, e.name, e.status, e.message));
        }
        let name = s(expected, "name");
        if !name.is_empty() && e.name.as_deref() != Some(name) {
            return Some(format!("expected the error {name}, got {:?}", e.name));
        }
        for (key, got) in [("category", &e.category), ("entity", &e.entity), ("action", &e.action)] {
            let want = s(expected, key);
            if !want.is_empty() && got.as_deref() != Some(want) {
                return Some(format!("expected the error {key} {want}, got {got:?}"));
            }
        }
        return None;
    }
    if let Some(e) = error {
        return Some(format!("unexpected error {} ({:?} {}): {}", e.code, e.name, e.status, e.message));
    }
    if let Some(want) = expect.get("result") {
        if !equal(result, want) {
            return Some(format!("expected {}, got {}", show(want), show(result)));
        }
    }
    if let Some(want) = expect.get("match") {
        if !matches(result, want) {
            return Some(format!("expected to match {}, got {}", show(want), show(result)));
        }
    }
    if let Some(want) = expect.get("length").and_then(Value::as_u64) {
        if result.as_array().map(Vec::len) != Some(want as usize) {
            return Some(format!("expected a list of {want}, got {}", show(result)));
        }
    }
    if let Some(want) = expect.get("keys").and_then(Value::as_array) {
        let object = result.as_object();
        if !want.iter().all(|k| object.is_some_and(|o| o.contains_key(k.as_str().unwrap_or("")))) {
            return Some(format!("expected the keys {}, got {}", show(&Value::Array(want.clone())), show(result)));
        }
    }
    if let Some(want) = expect.get("type").and_then(Value::as_str) {
        if type_of(result) != want {
            return Some(format!("expected a {want}, got {}", show(result)));
        }
    }
    None
}

// --------------------------------------------------------------------------------------------------------- the run

struct Connections {
    url: String,
    open: HashMap<String, Client>,
}

impl Connections {
    async fn get(&mut self, credential: &str, root: bool) -> Result<Client, Error> {
        let (key, url) = if root {
            // the root of the gateway: its URL without the schema
            (format!("{credential} /"), self.url[..self.url.rfind('/').unwrap_or(self.url.len())].to_string())
        } else {
            (credential.to_string(), self.url.clone())
        };
        if let Some(c) = self.open.get(&key) {
            return Ok(c.clone());
        }
        let c = Client::connect(&url, credential_of(credential)).await?;
        self.open.insert(key, c.clone());
        Ok(c)
    }
}

async fn run_case(case: &Case, transport: &str, connections: &mut Connections) -> Option<String> {
    let credential = case.credential.clone().unwrap_or_else(|| "reader".into());
    let steps = case.steps.clone().unwrap_or_else(|| vec![case.step.clone()]);
    let mut results = vec![];
    for (i, step) in steps.iter().enumerate() {
        let c = match connections.get(&credential, case.root).await {
            Ok(c) => c,
            Err(e) => return Some(format!("failed to connect: {e}")),
        };
        let mut a = resolve(&step.args, &results, transport);
        if !a.is_object() {
            a = Value::Object(Map::new());
        }
        let Some(outcome) = run(&c, &step.operation, &a).await else {
            return Some(format!("step {i}: the runner has no operation {}", step.operation));
        };
        let (result, error) = match outcome {
            Ok(v) => (v, None),
            Err(e) => (Value::Null, Some(e)),
        };
        results.push(result.clone());
        let expect = match (&step.mcp, transport.starts_with("mcp+")) {
            (Some(mcp), true) => mcp.clone(),
            _ => step.expect.clone(),
        };
        let expect = resolve(&expect, &results, transport);
        if let Some(problem) = check(&expect, &result, error.as_ref()) {
            return Some(format!("step {i} ({}): {problem}", step.operation));
        }
    }
    None
}

/// A write reaches the subscription of its entity and the one of a query that reads it
async fn subscriptions(url: &str) -> Option<String> {
    let c = match Client::connect(url, credential_of("backend")).await {
        Ok(c) => c,
        Err(e) => return Some(format!("failed to connect: {e}")),
    };
    let name = format!("conformance rust client subscription {}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos());
    let events: Arc<Mutex<Vec<Event>>> = Arc::default();
    let listener = |events: Arc<Mutex<Vec<Event>>>| move |e: Event| events.lock().unwrap().push(e);
    let entity = match c.subscribe(SubscribeTarget::Entity("Categories".into()), listener(events.clone())).await {
        Ok(s) => s,
        Err(e) => return Some(format!("subscribe to the entity: {e}")),
    };
    let target =
        SubscribeTarget::Query { query: "Categories.filter(p => p.name == name).map(p => p.name)".into(), data: json!({ "name": name }) };
    let query = match c.subscribe(target, listener(events.clone())).await {
        Ok(s) => s,
        Err(e) => return Some(format!("subscribe to the query: {e}")),
    };
    if query.result != json!([]) {
        return Some(format!("the first result of the query: {}", show(&query.result)));
    }
    if let Err(e) = c.execute("Categories.insert()", json!({ "name": name }), None).await {
        return Some(format!("insert: {e}"));
    }
    let want = json!([{ "name": name }]);
    let arrived = || {
        let events = events.lock().unwrap();
        let data = events.iter().any(|e| e.kind == events::DATA_CHANGED && e.subscription == entity.id);
        let changed =
            events.iter().any(|e| e.kind == events::QUERY_CHANGED && e.subscription == query.id && e.params.get("result") == Some(&want));
        data && changed
    };
    let end = Instant::now() + Duration::from_secs(3);
    while !arrived() && Instant::now() < end {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let _ = c.execute("Categories.delete().filter(p => p.name == name)", json!({ "name": name }), None).await;
    let _ = entity.unsubscribe().await;
    let _ = query.unsubscribe().await;
    c.close().await;
    if !arrived() {
        let shown: Vec<Value> = events.lock().unwrap().iter().map(|e| json!({ "type": e.kind, "subscription": e.subscription })).collect();
        return Some(format!("events: {}", show(&Value::Array(shown))));
    }
    None
}

#[tokio::main]
async fn main() {
    let mut chosen: Vec<String> = TRANSPORTS.iter().map(|t| t.to_string()).collect();
    let mut filter = String::new();
    let mut argv = std::env::args().skip(1);
    while let Some(arg) = argv.next() {
        match arg.trim_start_matches('-') {
            "transport" => chosen = argv.next().unwrap_or_default().split(',').map(str::to_string).collect(),
            "case" => filter = argv.next().unwrap_or_default(),
            other => {
                eprintln!("unknown argument {other}: --transport http,ws,… --case <text>");
                std::process::exit(2);
            }
        }
    }
    let cases: Vec<Case> = load_cases().into_iter().filter(|c| filter.is_empty() || c.name.contains(&filter)).collect();
    let urls = connections();
    let (mut passed, mut failures) = (0, 0);
    for transport in &chosen {
        let url = urls.get(transport.as_str()).cloned().unwrap_or_else(|| panic!("unknown transport {transport}"));
        println!("\n{transport}  {url}");
        let mut connections = Connections { url, open: HashMap::new() };
        for case in &cases {
            if case.transports.as_ref().is_some_and(|t| !t.contains(transport)) {
                continue;
            }
            match run_case(case, transport, &mut connections).await {
                Some(problem) => {
                    failures += 1;
                    println!("  ✗ {}\n      {problem}", case.name);
                }
                None => {
                    passed += 1;
                    println!("  ✓ {}", case.name);
                }
            }
        }
        for c in connections.open.values() {
            c.close().await;
        }
    }
    if chosen.iter().any(|t| t == "ws") && filter.is_empty() {
        match subscriptions(&urls["ws"]).await {
            Some(problem) => {
                failures += 1;
                println!("  ✗ subscriptions: an entity and a query\n      {problem}");
            }
            None => {
                passed += 1;
                println!("  ✓ subscriptions: an entity and a query");
            }
        }
    }
    println!("\n{passed} passed, {failures} failed ({} cases × {} transports, and the subscriptions)", cases.len(), chosen.len());
    if failures > 0 {
        std::process::exit(1);
    }
}
