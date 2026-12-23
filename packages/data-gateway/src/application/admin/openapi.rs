//! A REST API as a source of a schema, from its OpenAPI document (3.x, or Swagger 2.0): its lists are the entities, with
//! the fields of what they answer, their routes and their parameters (docs/SOURCE.md §11.2). It makes the schema the
//! wizard chooses from, as one of a known product (`known_schemas`). Only the document is read: the API is not called.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use serde_json::{Map, Value, json};

use super::source_import::{free_name, text_at, validation};
use crate::domain::error::{GatewayError, GatewayResult};

const FETCH_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_BYTES: usize = 10 << 20;
/// How deep the $ref and the allOf of a document are followed: one may be inside itself
const MAX_DEPTH: usize = 12;
/// The parameters a list is paged with: what λORM gets is one page
const PAGING: [&str; 17] = [
    "page",
    "pagesize",
    "perpage",
    "limit",
    "offset",
    "skip",
    "top",
    "size",
    "cursor",
    "after",
    "before",
    "pagetoken",
    "nexttoken",
    "startingafter",
    "start",
    "first",
    "max",
];

/// What a document says of its API
pub(super) struct Api {
    pub title: String,
    pub version: String,
    /// where it is served, when the document says it whole
    pub url: Option<String>,
    /// domain and infrastructure, as a lambdaORM.yaml
    pub schema: Value,
    /// what to know before using it
    pub warnings: Vec<String>,
}

fn read_error(message: impl Into<String>) -> GatewayError {
    GatewayError::new(422, "SourceReadError", message)
}

/// The document at a URL. `headers` (those of the connection) only go to the server of the API
pub(super) async fn fetch(url: &str, api: Option<&str>, headers: &[(String, String)]) -> GatewayResult<String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| validation(format!("the URL of the OpenAPI document: {e}")))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(validation("the URL of the OpenAPI document must be http or https"));
    }
    let own = api
        .and_then(|api| reqwest::Url::parse(api).ok())
        .is_some_and(|api| api.origin() == parsed.origin());
    let headers = if own { headers } else { &[] };
    let mut client = reqwest::Client::builder().timeout(FETCH_TIMEOUT);
    if !headers.is_empty() {
        // a redirect could take them to another server
        client = client.redirect(reqwest::redirect::Policy::none());
    }
    let client = client.build().map_err(|e| GatewayError::internal(e.to_string()))?;
    let mut request = client
        .get(parsed)
        .header("Accept", "application/json, application/yaml, */*");
    for (name, value) in headers {
        request = request.header(name, value);
    }
    let failed = |e: reqwest::Error| read_error(format!("the OpenAPI document can't be read: {}", e.without_url()));
    let mut response = request.send().await.map_err(failed)?;
    if !response.status().is_success() {
        return Err(read_error(format!(
            "the OpenAPI document can't be read: the server answered {}",
            response.status()
        )));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(failed)? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BYTES {
            return Err(read_error("the OpenAPI document is over 10 MB"));
        }
    }
    String::from_utf8(bytes).map_err(|_| read_error("the OpenAPI document is not a text"))
}

/// YAML with the keys as texts (`200:` is a number)
fn to_json(value: serde_yaml_ng::Value) -> Value {
    use serde_yaml_ng::Value as Y;
    match value {
        Y::Null => Value::Null,
        Y::Bool(b) => Value::Bool(b),
        Y::Number(n) => serde_json::to_value(n).unwrap_or_default(),
        Y::String(s) => Value::String(s),
        Y::Sequence(all) => all.into_iter().map(to_json).collect(),
        Y::Mapping(map) => Value::Object(
            map.into_iter()
                .filter_map(|(k, v)| {
                    let key = match to_json(k) {
                        Value::String(s) => s,
                        Value::Null | Value::Array(_) | Value::Object(_) => return None,
                        other => other.to_string(),
                    };
                    Some((key, to_json(v)))
                })
                .collect(),
        ),
        Y::Tagged(tagged) => to_json(tagged.value),
    }
}

/// `invoice_items`, `invoice-items` → `invoiceItems`
fn camel(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut up = false;
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(if up && !out.is_empty() {
                c.to_ascii_uppercase()
            } else {
                c
            });
            up = false;
        } else {
            up = true;
        }
    }
    if out.starts_with(|c: char| c.is_ascii_digit()) {
        out.insert(0, '_');
    }
    let upper = out.chars().take_while(char::is_ascii_uppercase).count();
    // ID → id, Name → name, URLPath → urlPath
    let lower = if upper == out.len() || upper <= 1 {
        upper
    } else {
        upper - 1
    };
    out[..lower].to_ascii_lowercase() + &out[lower..]
}

fn pascal(name: &str) -> String {
    let name = camel(name);
    let mut chars = name.chars();
    chars
        .next()
        .map(|c| c.to_ascii_uppercase().to_string() + chars.as_str())
        .unwrap_or_default()
}

fn plural(name: &str) -> String {
    let lower = name.to_lowercase();
    let same = ["people", "children", "data", "info", "media", "metadata", "history"];
    if same.iter().any(|w| lower.ends_with(w))
        || lower.ends_with('s') && !lower.ends_with("ss") && !lower.ends_with("us")
    {
        name.to_owned()
    } else if lower.ends_with('y') && !["ay", "ey", "oy", "uy"].iter().any(|e| lower.ends_with(e)) {
        format!("{}ies", &name[..name.len() - 1])
    } else if ["s", "x", "ch", "sh"].iter().any(|e| lower.ends_with(e)) {
        format!("{name}es")
    } else {
        format!("{name}s")
    }
}

fn is_param(segment: &str) -> bool {
    segment.contains('{')
}

/// The name in the API of a property, by the rows of its mapping
fn column(rows: &[Value], property: &str) -> String {
    rows.iter()
        .find(|r| r["name"] == property)
        .and_then(|r| r["mapping"].as_str())
        .unwrap_or(property)
        .to_owned()
}

/// The name in a `{name}`
fn param_names(path: &str) -> Vec<&str> {
    path.split('{').skip(1).filter_map(|p| p.split('}').next()).collect()
}

/// The words of a route, without its version (`v1`) nor `api`
fn literals(path: &str) -> Vec<&str> {
    let version = |s: &str| s.len() > 1 && s.starts_with('v') && s[1..].starts_with(|c: char| c.is_ascii_digit());
    path.split('/')
        .filter(|s| s.chars().any(char::is_alphanumeric) && *s != "api" && !is_param(s) && !version(s))
        .collect()
}

/// The list of the route of one: /messages of /messages/{id}, or of /message/{id}
fn goes_with(list: &str, one: &str) -> bool {
    let list = list.trim_end_matches('/');
    list == one
        || one.rsplit('/').next().is_some_and(|last| {
            !last.is_empty() && !is_param(last) && {
                let parent = &one[..one.len() - last.len()];
                list == format!("{parent}{}", plural(last))
            }
        })
}

/// Whether an object is one of the rows of a list: it has at least half of their fields, or they half of its
fn alike(row: &Value, one: &Value) -> bool {
    let fields = |v: &Value| -> BTreeSet<String> {
        v.get("properties")
            .and_then(Value::as_object)
            .map(|p| p.keys().cloned().collect())
            .unwrap_or_default()
    };
    let (row, one) = (fields(row), fields(one));
    let common = row.intersection(&one).count();
    common > 0 && common * 2 >= row.len().min(one.len())
}

/// Of an answer: where its rows are (`None`: it is the list), one of them, and the name of its schema
type Rows = (Option<String>, Value, Option<String>);

struct Document {
    root: Value,
}

/// A GET that answers rows
struct Listing {
    path: String,
    /// where the rows are in the answer; `None`: it is the list
    items: Option<String>,
    item: Value,
    /// the name of the schema of its rows
    of: Option<String>,
    /// one object: a single row
    single: bool,
}

impl Document {
    fn resolve<'a>(&'a self, value: &'a Value) -> &'a Value {
        let mut value = value;
        for _ in 0..MAX_DEPTH {
            let Some(reference) = value.get("$ref").and_then(Value::as_str) else {
                return value;
            };
            // of another file: it is not read
            let Some(found) = reference.strip_prefix('#').and_then(|p| self.root.pointer(p)) else {
                return &Value::Null;
            };
            value = found;
        }
        &Value::Null
    }

    /// A schema with its $ref, its allOf and the null of its anyOf solved, one level
    fn schema(&self, value: &Value, depth: usize) -> Value {
        let value = self.resolve(value);
        if depth > MAX_DEPTH {
            return Value::Null;
        }
        if let Some(parts) = value.get("allOf").and_then(Value::as_array) {
            let mut out = value.clone();
            out.as_object_mut().expect("a schema").remove("allOf");
            let mut properties = Map::new();
            let mut required: Vec<Value> = Vec::new();
            for part in parts.iter().map(|p| self.schema(p, depth + 1)).chain([out.clone()]) {
                if let Some(own) = part.get("properties").and_then(Value::as_object) {
                    properties.extend(own.clone());
                }
                required.extend(
                    part.get("required")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .cloned(),
                );
                for key in ["type", "format", "items", "description"] {
                    if out.get(key).is_none()
                        && let Some(found) = part.get(key)
                    {
                        out[key] = found.clone();
                    }
                }
            }
            if !properties.is_empty() {
                out["properties"] = Value::Object(properties);
                out["required"] = Value::from(required);
            }
            return out;
        }
        for key in ["anyOf", "oneOf"] {
            if let Some(parts) = value.get(key).and_then(Value::as_array) {
                let mut real = parts
                    .iter()
                    .filter(|p| p.get("type").and_then(Value::as_str) != Some("null"));
                // several shapes: a JSON
                return match (real.next(), real.next()) {
                    (Some(one), None) => self.schema(one, depth + 1),
                    _ => json!({ "type": "object" }),
                };
            }
        }
        value.clone()
    }

    fn kind(schema: &Value) -> &str {
        match schema.get("type") {
            Some(Value::String(kind)) => kind,
            // 3.1: ["string", "null"]
            Some(Value::Array(kinds)) => {
                let mut real = kinds.iter().filter_map(Value::as_str).filter(|k| *k != "null");
                match (real.next(), real.next()) {
                    (Some(kind), None) => kind,
                    _ => "object",
                }
            }
            _ if schema.get("properties").is_some() => "object",
            _ if schema.get("items").is_some() => "array",
            _ => "",
        }
    }

    /// The type of λORM of a field
    fn type_of(schema: &Value) -> &'static str {
        match (Self::kind(schema), text_at(schema, "format").unwrap_or_default()) {
            ("integer", _) => "integer",
            ("number", _) => "decimal",
            ("boolean", _) => "boolean",
            ("string", "date-time") => "dateTime",
            ("string", "date") => "date",
            ("object" | "array", _) => "json",
            _ => "string",
        }
    }

    /// The schema of what a GET answers when it is right
    fn answer<'a>(&'a self, operation: &'a Value) -> Option<&'a Value> {
        let responses = operation.get("responses")?.as_object()?;
        let response = ["200", "2XX", "2xx", "203", "default"]
            .iter()
            .find_map(|code| responses.get(*code))?;
        let response = self.resolve(response);
        if let Some(schema) = response.get("schema") {
            return Some(schema);
        }
        let content = response.get("content")?.as_object()?;
        content
            .iter()
            .find(|(kind, _)| kind.contains("json"))
            .or_else(|| content.iter().find(|(kind, _)| *kind == "*/*"))
            .and_then(|(_, media)| media.get("schema"))
    }

    fn name_of_schema(value: &Value) -> Option<String> {
        let name = value.get("$ref")?.as_str()?.rsplit('/').next()?;
        Some(name.to_owned())
    }

    /// The rows of an answer: the list itself, or the one list it has inside (`data`, `data.items`)
    fn rows(&self, path: &str, answer: &Value, depth: usize) -> Option<Rows> {
        let schema = self.schema(answer, 0);
        if Self::kind(&schema) == "array" {
            let of = schema.get("items")?;
            let item = self.schema(of, 0);
            // objects whose fields are not said (or a list of lists) have nothing to map
            let known = item.get("properties").is_some() || !matches!(Self::kind(&item), "object" | "array" | "");
            return known.then(|| (None, item, Self::name_of_schema(of)));
        }
        if depth > 1 {
            return None;
        }
        let properties = schema.get("properties")?.as_object()?;
        let mut found: Vec<(&String, Rows)> = properties
            .iter()
            .filter_map(|(name, inner)| Some((name, self.rows(path, inner, depth + 1)?)))
            // a list of objects: one of texts is a field (tags, urls)
            .filter(|(_, (_, item, _))| item.get("properties").is_some())
            // what went wrong goes beside the rows, and it isn't them (failed_items, errors)
            .filter(|(name, _)| {
                !["failed", "error", "warning"]
                    .iter()
                    .any(|w| plain(name).starts_with(w))
            })
            .collect();
        let usual = [
            "data", "items", "results", "result", "content", "value", "values", "records", "rows", "list",
        ];
        let words = literals(path);
        let named = |name: &str| usual.contains(&name) || words.last().is_some_and(|w| camel(w) == camel(name));
        if found.len() > 1 {
            let by_name = found.iter().position(|(name, _)| named(name))?;
            found.swap(0, by_name);
        } else if found.len() == 1 && !named(found[0].0) {
            // an object with a key and a list inside (an order and its lines) is not a page of them; one that says how
            // many there are, or which the next ones are, is
            let has = |all: &[&str]| {
                properties.keys().any(|n| {
                    let n = plain(n);
                    all.contains(&n.as_str())
                })
            };
            let page = properties.len() == 1
                || has(&PAGING)
                || properties.iter().any(|(n, field)| {
                    let n = plain(n);
                    ["total", "count", "next", "hasmore"].iter().any(|w| n.contains(w))
                        && Self::type_of(&self.schema(field, 0)) != "json"
                });
            if has(&["id", "uuid", "key", "name"]) || !page {
                return None;
            }
        }
        let (name, (inside, item, of)) = found.into_iter().next()?;
        let path = inside.map_or_else(|| name.clone(), |inside| format!("{name}.{inside}"));
        Some((Some(path), item, of))
    }

    /// The parameters of an operation, with those of its path: `(name, in, schema, required, description)`
    fn parameters(&self, path: &Value, operation: &Value) -> Vec<(String, String, Value, bool, Option<String>)> {
        let mut out: BTreeMap<(String, String), (Value, bool, Option<String>)> = BTreeMap::new();
        let mut order = Vec::new();
        for given in [path, operation] {
            for parameter in given.get("parameters").and_then(Value::as_array).into_iter().flatten() {
                let parameter = self.resolve(parameter);
                let (Some(name), Some(place)) = (text_at(parameter, "name"), text_at(parameter, "in")) else {
                    continue;
                };
                let schema = parameter.get("schema").unwrap_or(parameter);
                let key = (name.to_owned(), place.to_owned());
                if !order.contains(&key) {
                    order.push(key.clone());
                }
                out.insert(
                    key,
                    (
                        self.schema(schema, 0),
                        parameter.get("required") == Some(&Value::Bool(true)),
                        text_at(parameter, "description").map(str::to_owned),
                    ),
                );
            }
        }
        order
            .into_iter()
            .filter_map(|key| {
                let (schema, required, description) = out.remove(&key)?;
                Some((key.0, key.1, schema, required, description))
            })
            .collect()
    }

    /// The fields an operation takes in its body
    fn body(&self, path: &Value, operation: &Value) -> Option<Value> {
        let schema = match operation.get("requestBody") {
            Some(body) => {
                let content = self.resolve(body).get("content")?.as_object()?;
                content
                    .iter()
                    .find(|(k, _)| k.contains("json"))?
                    .1
                    .get("schema")?
                    .clone()
            }
            None => {
                self.parameters(path, operation)
                    .into_iter()
                    .find(|(_, place, ..)| place == "body")?
                    .2
            }
        };
        Some(self.schema(&schema, 0))
    }
}

/// A name to compare: its letters and digits, in lower case
fn plain(name: &str) -> String {
    name.chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_lowercase()
}

fn one_line(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match text.char_indices().nth(200) {
        Some((at, _)) => format!("{}…", text[..at].trim_end()),
        None => text,
    }
}

/// The server of the API when it is said whole, without variables
fn server(root: &Value) -> (Option<String>, String) {
    if let Some(host) = text_at(root, "host") {
        let schemes: Vec<&str> = root
            .get("schemes")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let scheme = if schemes.is_empty() || schemes.contains(&"https") {
            "https"
        } else {
            schemes[0]
        };
        let base = text_at(root, "basePath").unwrap_or_default().trim_end_matches('/');
        return (Some(format!("{scheme}://{host}{base}")), String::new());
    }
    let url = root
        .pointer("/servers/0/url")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let mut url = url.to_owned();
    // the variables of a server, by their default
    if let Some(variables) = root.pointer("/servers/0/variables").and_then(Value::as_object) {
        for (name, variable) in variables {
            if let Some(default) = text_at(variable, "default") {
                url = url.replace(&format!("{{{name}}}"), default);
            }
        }
    }
    let url = url.trim_end_matches('/');
    if url.contains("://") && !url.contains('{') {
        (Some(url.to_owned()), String::new())
    } else {
        // only a path (/api/v3): under the server of the document
        let path = text_at(root, "basePath").unwrap_or(url).trim_end_matches('/');
        (
            None,
            if path.starts_with('/') {
                path.to_owned()
            } else {
                String::new()
            },
        )
    }
}

/// Some documents write the query in the route (`/assets{?page,size}`), which its parameters say already: the route is
/// what goes before it, and the operations of the same one go together. Of two GET of a route, that of more parameters
/// is its list (`{?pageSize,page,sort}`), and the other looks for one (`{?name}`)
fn without_query(root: &mut Value) {
    let Some(paths) = root.get_mut("paths").and_then(Value::as_object_mut) else {
        return;
    };
    let mut templates: Vec<String> = paths.keys().filter(|path| path.contains("{?")).cloned().collect();
    templates.sort_by_key(|template| std::cmp::Reverse(template.matches(',').count()));
    for template in templates {
        let route = template.split("{?").next().unwrap_or_default().to_owned();
        let Some(Value::Object(operations)) = paths.remove(&template) else {
            continue;
        };
        if let Some(of_the_route) = paths.entry(route).or_insert_with(|| json!({})).as_object_mut() {
            for (method, operation) in operations {
                of_the_route.entry(method).or_insert(operation);
            }
        }
    }
}

/// The entities of an API. `from`: the URL of its document, for a server that is only a path
pub(super) fn read(text: &str, from: Option<&str>) -> GatewayResult<Api> {
    if text.trim_start().starts_with("<") {
        return Err(validation(
            "that is a web page, not an OpenAPI document: give the URL of its JSON or YAML (often /openapi.json or /swagger.json)",
        ));
    }
    // a JSON document as JSON: read as YAML, an emoji of its texts (`\\ud83d\\ude80`) is an error
    let mut root = serde_json::from_str::<Value>(text)
        .or_else(|_| serde_yaml_ng::from_str::<serde_yaml_ng::Value>(text).map(to_json))
        .map_err(|e| validation(format!("the OpenAPI document is not JSON nor YAML: {e}")))?;
    if root.get("openapi").is_none() && root.get("swagger").is_none() {
        return Err(validation(
            "it is not an OpenAPI document: it has no openapi (3.x) nor swagger (2.0)",
        ));
    }
    without_query(&mut root);
    let (url, base) = server(&root);
    let url = url.or_else(|| {
        let mut own = reqwest::Url::parse(from?).ok()?;
        own.set_path(&base);
        own.set_query(None);
        own.set_fragment(None);
        Some(own.as_str().trim_end_matches('/').to_owned())
    });
    let document = Document { root };
    let empty = Map::new();
    let paths = document.root.get("paths").and_then(Value::as_object).unwrap_or(&empty);

    let mut listings: Vec<Listing> = Vec::new();
    // the GET of one by its key: the path without its key, by the whole one
    let mut items: Vec<(String, String, Value, Option<String>)> = Vec::new();
    let mut left_out: Vec<&str> = Vec::new();
    for (path, operations) in paths {
        let Some(answer) = operations.get("get").and_then(|get| document.answer(get)) else {
            if operations.get("get").is_some() {
                left_out.push(path);
            }
            continue;
        };
        // /users/{id}, and /users/{id}/ too
        let whole = path.trim_end_matches('/');
        let last = whole.rsplit('/').next().unwrap_or_default();
        let parent = is_param(last).then(|| whole[..whole.len() - last.len()].trim_end_matches('/'));
        let one = document.schema(answer, 0);
        // one of the rows of its list, that has a list inside (a user and its roles), is not a list
        let of_its_list = parent.is_some_and(|parent| {
            [parent.to_owned(), format!("{parent}/")]
                .iter()
                .filter_map(|list| Some((list, document.answer(paths.get(list)?.get("get")?)?)))
                .filter_map(|(list, answer)| document.rows(list, answer, 0))
                .any(|(_, row, _)| alike(&row, &one))
        });
        if let Some((inside, item, of)) = document.rows(path, answer, 0).filter(|_| !of_its_list) {
            listings.push(Listing {
                path: path.clone(),
                items: inside,
                item,
                of,
                single: false,
            });
            continue;
        }
        if one.get("properties").is_none() {
            left_out.push(path);
        } else if let Some(parent) = parent {
            items.push((parent.to_owned(), path.clone(), one, Document::name_of_schema(answer)));
        } else {
            listings.push(Listing {
                path: path.clone(),
                items: None,
                item: one,
                of: Document::name_of_schema(answer),
                single: true,
            });
        }
    }

    // each GET by key goes with its list: the one of its path, or the first one of the same rows
    let mut keyed: BTreeMap<usize, usize> = BTreeMap::new();
    let mut alone = Vec::new();
    for (i, (parent, ..)) in items.iter().enumerate() {
        match listings.iter().position(|l| !l.single && goes_with(&l.path, parent)) {
            Some(at) => {
                keyed.insert(at, i);
            }
            None => alone.push(i),
        }
    }
    for i in std::mem::take(&mut alone) {
        let of = &items[i].3;
        // one level only: the key of the list is the only one of the route
        let same = (0..listings.len()).find(|at| {
            let l = &listings[*at];
            !l.single && !keyed.contains_key(at) && of.is_some() && l.of == *of && param_names(&l.path).is_empty()
        });
        match same.filter(|_| param_names(&items[i].1).len() == 1) {
            Some(at) => {
                keyed.insert(at, i);
            }
            None => alone.push(i),
        }
    }

    let mut made = Made::default();
    // the shortest routes first: /users is Users, and /roles/{role}/users is RoleUsers
    let mut order: Vec<(Option<usize>, Option<usize>, &str)> = listings
        .iter()
        .enumerate()
        .map(|(at, l)| (Some(at), keyed.get(&at).copied(), l.path.as_str()))
        .chain(alone.iter().map(|i| (None, Some(*i), items[*i].1.as_str())))
        .collect();
    order.sort_by_key(|(at, _, path)| (at.is_none(), param_names(path).len(), path.split('/').count()));
    for (at, one, path) in order {
        if !made.add(&document, paths, at.map(|at| &listings[at]), one.map(|i| &items[i])) {
            left_out.push(path);
        }
    }
    if made.entities.is_empty() {
        return Err(validation(
            "the OpenAPI document has no GET that answers a list or an object with its fields",
        ));
    }
    made.relate();
    let info = &document.root["info"];
    let title = text_at(info, "title").unwrap_or("API").to_owned();
    let mut warnings = Vec::new();
    if !made.paged.is_empty() {
        warnings.push(format!(
            "the API gives these in pages, and a query gets one: a count or a sort is of that page ({})",
            made.paged.join(", ")
        ));
    }
    if !left_out.is_empty() {
        warnings.push(format!(
            "without entities, as the document doesn't say the fields they answer, or which one is their key: {}",
            some_of(&left_out)
        ));
    }
    Ok(Api {
        version: match info.get("version") {
            Some(Value::String(version)) => version.clone(),
            Some(Value::Number(version)) => version.to_string(),
            _ => String::new(),
        },
        title: one_line(&title),
        url,
        schema: json!({
            "domain": { "entities": made.entities },
            "infrastructure": { "mappings": [{ "name": "api", "entities": made.mapped }] }
        }),
        warnings,
    })
}

fn some_of(names: &[&str]) -> String {
    let shown = names.iter().take(10).copied().collect::<Vec<_>>().join(", ");
    if names.len() > 10 {
        format!("{shown} and {} more", names.len() - 10)
    } else {
        shown
    }
}

#[derive(Default)]
struct Made {
    entities: Vec<Value>,
    mapped: Vec<Value>,
    names: BTreeSet<String>,
    paged: Vec<String>,
}

impl Made {
    /// The last word of the route, in plural; with what it is of when it is taken (/users/{id}/groups: UserGroups), and
    /// after the one before it when it is a verb (findByTags)
    fn name(&mut self, path: &str, single: bool) -> String {
        let mut words = literals(path);
        let last = words.pop().unwrap_or("Root");
        let word = camel(last);
        let verb = ["find", "search", "list", "get", "query", "by", "all"].iter().any(|v| {
            word.strip_prefix(v)
                .is_some_and(|rest| rest.chars().next().is_none_or(|c| c.is_ascii_uppercase()))
        });
        let mut name = match words.last() {
            Some(before) if verb => {
                let name = format!("{}{}", plural(&pascal(before)), pascal(last));
                words.pop();
                name
            }
            _ if single => pascal(last),
            _ => plural(&pascal(last)),
        };
        while self.names.contains(&name)
            && let Some(before) = words.pop()
        {
            name = format!("{}{name}", singular(&pascal(before)));
        }
        let name = free_name(&name, &self.names);
        self.names.insert(name.clone());
        name
    }

    /// The entity of a list, of the route of one by its key, or of both; `false`: there is no way to ask for it
    fn add(
        &mut self,
        document: &Document,
        paths: &Map<String, Value>,
        listing: Option<&Listing>,
        by_key: Option<&(String, String, Value, Option<String>)>,
    ) -> bool {
        let single = listing.is_some_and(|l| l.single);
        let main = match (listing, by_key) {
            // a list with another route (/pet/findByStatus) is named by the one of its key (/pet/{petId})
            (_, Some((parent, ..))) => parent,
            (Some(listing), None) => &listing.path,
            (None, None) => return false,
        };
        let name = self.name(main, single);
        let mut fields: Vec<(String, Value, bool)> = Vec::new();
        let item = listing.map(|l| &l.item);
        for source in item.into_iter().chain(by_key.map(|(_, _, one, _)| one)) {
            let required: Vec<&str> = source
                .get("required")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            for (field, schema) in source
                .get("properties")
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
            {
                if !fields.iter().any(|(f, ..)| f == field) {
                    fields.push((
                        field.clone(),
                        document.schema(schema, 0),
                        required.contains(&field.as_str()),
                    ));
                }
            }
        }
        let mut http = Map::new();
        // a list of texts or numbers: each one is the key of its row
        let scalar = fields.is_empty();
        if scalar {
            fields.push(("value".into(), item.cloned().unwrap_or_default(), true));
            http.insert("get".into(), json!("none"));
        }

        let mut taken = BTreeSet::new();
        let mut properties: Vec<Value> = Vec::new();
        let mut rows: Vec<Value> = Vec::new();
        for (field, schema, required) in &fields {
            let property = free_name(&camel(field), &taken);
            taken.insert(property.clone());
            let kind = Document::type_of(schema);
            let mut out = json!({ "name": property, "type": kind });
            if let Some(length) = schema.get("maxLength").filter(|l| kind == "string" && l.is_u64()) {
                out["length"] = length.clone();
            }
            if *required {
                out["required"] = Value::Bool(true);
            }
            if let Some(description) = text_at(schema, "description") {
                out["description"] = Value::from(one_line(description));
            }
            properties.push(out);
            if property != *field {
                rows.push(json!({ "name": property, "mapping": field }));
            }
        }

        // the key: the field the route of one takes (/users/{username}), or the field id
        let has = |n: &str| {
            properties
                .iter()
                .filter(|p| p["type"] != "json")
                .filter_map(|p| p["name"].as_str())
                .find(|p| p.eq_ignore_ascii_case(n))
                .map(str::to_owned)
        };
        let singular = camel(&singular(&name)).to_lowercase();
        let by_route = by_key
            .and_then(|(_, path, ..)| param_names(path).pop())
            .and_then(|param| {
                let param = camel(param).to_lowercase();
                // {petId}, {variablename}: of a pet, its id; of a variable, its name; {charge}: the id of a charge
                has(&param)
                    .or_else(|| param.strip_prefix(&singular).filter(|p| !p.is_empty()).and_then(has))
                    .or_else(|| {
                        let by_id = ["id", "uuid", "idorname", "nameorid", "idorslug", "idorcode"]
                            .contains(&param.as_str())
                            || param.ends_with("orid");
                        (param == singular || by_id || param.ends_with(&format!("{singular}id")))
                            .then(|| has("id"))
                            .flatten()
                    })
            });
        // a route by something the rows don't have can't be used: they are found in the list
        let by_key = by_key.filter(|_| by_route.is_some());
        if by_key.is_none() && listing.is_none() {
            return false;
        }
        let key = (!single)
            .then(|| {
                by_route
                    .or_else(|| has("id"))
                    .or_else(|| has(&format!("{singular}id")))
                    .or_else(|| if scalar { has("value") } else { None })
            })
            .flatten();

        let list = listing.map(|l| l.path.as_str());
        let route = by_key.map_or(main.as_str(), |(parent, ..)| parent.as_str());
        let route = if route.is_empty() { "/" } else { route };
        match list {
            Some(list) if list != route => {
                http.insert("list".into(), Value::from(format!("GET {list}")));
            }
            None => {
                http.insert("list".into(), json!("none"));
            }
            _ => {}
        }
        match by_key {
            // one with the key of another before it (/users/{id}/orders/{orderId}) takes only one: it is in the list
            Some((_, path, ..)) if param_names(path).len() == 1 && key.is_some() => {}
            _ if key.is_some() => {
                http.insert("get".into(), json!("none"));
            }
            _ => {}
        }
        if let Some(inside) = listing.and_then(|l| l.items.clone()) {
            http.insert("items".into(), Value::from(inside));
        }

        // the parameters of the list: one of a field filters by it; the others are only sent
        let mut filters = Vec::new();
        let mut params = Vec::new();
        if let Some(list) = list
            && let Some(operations) = paths.get(list)
        {
            for (parameter, place, schema, required, description) in document.parameters(operations, &operations["get"])
            {
                let in_route = place == "path";
                if !in_route && place != "query" {
                    continue;
                }
                let paging = plain(&parameter);
                if PAGING.contains(&paging.as_str()) && !self.paged.contains(&name) {
                    self.paged.push(name.clone());
                }
                let same = fields.iter().any(|(f, ..)| *f == parameter);
                // a JSON is not compared by equality
                let field = properties
                    .iter()
                    .find(|p| p["type"] != "json" && p["name"].as_str().is_some_and(|n| column(&rows, n) == parameter));
                if let Some(property) = field.filter(|_| same && !in_route) {
                    filters.push(property["name"].clone());
                    continue;
                }
                let wanted = camel(&parameter);
                let property = if taken.contains(&wanted) {
                    free_name(&format!("{wanted}Param"), &taken)
                } else {
                    wanted
                };
                taken.insert(property.clone());
                let kind = Document::type_of(&schema);
                let said = description.map(|d| format!(": {}", one_line(&d))).unwrap_or_default();
                let needed = if required || in_route { " (required)" } else { "" };
                properties.push(json!({
                    "name": property, "type": if kind == "json" { "string" } else { kind },
                    "description": format!("Parameter of the list{needed}{said}")
                }));
                if property != parameter {
                    rows.push(json!({ "name": property, "mapping": parameter }));
                }
                params.push(property);
            }
        }
        if !filters.is_empty() {
            http.insert("filters".into(), Value::from(filters));
        }
        if !params.is_empty() {
            http.insert("params".into(), Value::from(params));
        }

        // the writes: one that is not the convention is said, and one the API doesn't have too. In a route with other
        // parameters before the key there is no place for them
        let operations = |path: &str| paths.get(path);
        let has = |path: Option<&str>, method: &str| path.and_then(operations).is_some_and(|o| o.get(method).is_some());
        let one = by_key
            .map(|(_, path, ..)| path.as_str())
            .filter(|p| param_names(p).len() == 1 && key.is_some());
        let slashed = format!("{route}/");
        let container = (param_names(route).is_empty() && !single).then(|| {
            if operations(route).is_none() && operations(&slashed).is_some() {
                slashed.as_str()
            } else {
                route
            }
        });
        if !has(container, "post") {
            http.insert("insert".into(), json!("none"));
        } else if container == Some(slashed.as_str()) {
            http.insert("insert".into(), Value::from(format!("POST {slashed}")));
        }
        // the convention has no / at the end
        let slash = one.filter(|path| path.ends_with('/'));
        if let Some(path) = slash {
            http.insert("get".into(), Value::from(format!("GET {path}")));
        }
        if has(one, "patch") {
            if let Some(path) = slash {
                http.insert("update".into(), Value::from(format!("PATCH {path}")));
            }
        } else {
            let put = one
                .filter(|_| has(one, "put"))
                .map_or_else(|| "none".to_owned(), |path| format!("PUT {path}"));
            http.insert("update".into(), Value::from(put));
        }
        if !has(one, "delete") {
            http.insert("delete".into(), json!("none"));
        } else if let Some(path) = slash {
            http.insert("delete".into(), Value::from(format!("DELETE {path}")));
        }
        if let Some(key) = &key
            && let Some(container) = container.and_then(operations)
            && let Some(post) = container.get("post")
        {
            // the API makes the key when an insert doesn't take it
            let body = document.body(container, post);
            let field = column(&rows, key);
            let asked = body
                .as_ref()
                .and_then(|b| b.pointer(&format!("/properties/{}", field.replace('~', "~0").replace('/', "~1"))));
            let read_only = asked.is_some_and(|f| document.schema(f, 0).get("readOnly") == Some(&Value::Bool(true)));
            if body.is_some()
                && (asked.is_none() || read_only)
                && let Some(property) = properties
                    .iter_mut()
                    .find(|p| p["name"] == key.as_str() && p["type"] == "integer")
            {
                property["autoIncrement"] = Value::Bool(true);
            }
        }

        let mut entity = json!({ "name": name });
        let about = paths
            .get(list.unwrap_or(main))
            .or_else(|| by_key.and_then(|(_, path, ..)| paths.get(path)));
        if let Some(text) =
            about.and_then(|o| text_at(&o["get"], "summary").or_else(|| text_at(&o["get"], "description")))
        {
            entity["description"] = Value::from(one_line(text));
        }
        if let Some(key) = key {
            entity["primaryKey"] = json!([key]);
        }
        entity["properties"] = Value::from(properties);
        let mut mapped = json!({ "name": name, "mapping": route });
        if !http.is_empty() {
            mapped["http"] = Value::Object(http);
        }
        if !rows.is_empty() {
            mapped["properties"] = Value::from(rows);
        }
        self.entities.push(entity);
        self.mapped.push(mapped);
        true
    }

    /// `customerId` of an entity goes to the key of `Customers`: the document doesn't say it, its name does
    fn relate(&mut self) {
        let targets: Vec<(String, String, String, Value)> = self
            .entities
            .iter()
            .zip(&self.mapped)
            // one whose list needs a parameter can't be read by an include
            .filter(|(_, m)| {
                m.pointer("/http/list")
                    .unwrap_or(&m["mapping"])
                    .as_str()
                    .is_some_and(|l| !l.contains('{'))
            })
            .filter_map(|(e, _)| {
                let [key] = e.get("primaryKey")?.as_array()?.as_slice() else {
                    return None;
                };
                let kind = e["properties"].as_array()?.iter().find(|p| p["name"] == *key)?["type"].clone();
                let name = e["name"].as_str()?;
                Some((
                    singular(name).to_lowercase(),
                    name.to_owned(),
                    key.as_str()?.to_owned(),
                    kind,
                ))
            })
            .collect();
        for entity in &mut self.entities {
            let properties = entity["properties"].as_array().cloned().unwrap_or_default();
            let names: BTreeSet<&str> = properties.iter().filter_map(|p| p["name"].as_str()).collect();
            let mut relations = Vec::new();
            for property in &properties {
                let Some(base) = property["name"]
                    .as_str()
                    .and_then(|n| n.strip_suffix("Id"))
                    .filter(|b| !b.is_empty())
                else {
                    continue;
                };
                let found = targets.iter().find(|(singular, target, _, kind)| {
                    *singular == base.to_lowercase() && entity["name"] != target.as_str() && property["type"] == *kind
                });
                if let Some((_, target, to, _)) = found
                    && !names.contains(base)
                {
                    relations.push(
                        json!({ "name": base, "from": property["name"], "entity": target, "to": to, "weak": true }),
                    );
                }
            }
            if !relations.is_empty() {
                entity["relations"] = Value::from(relations);
            }
        }
    }
}

fn singular(name: &str) -> String {
    let lower = name.to_lowercase();
    if lower.ends_with("ies") && name.len() > 4 {
        format!("{}y", &name[..name.len() - 3])
    } else if ["sses", "tuses", "xes", "ches", "shes"]
        .iter()
        .any(|e| lower.ends_with(e))
    {
        name[..name.len() - 2].to_owned()
    } else if lower.ends_with('s') && !lower.ends_with("ss") && !lower.ends_with("us") {
        name[..name.len() - 1].to_owned()
    } else {
        name.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entity<'a>(api: &'a Api, name: &str) -> (&'a Value, &'a Value) {
        let of = |pointer: &str| {
            api.schema
                .pointer(pointer)
                .and_then(Value::as_array)
                .and_then(|all| all.iter().find(|e| e["name"] == name))
                .unwrap_or_else(|| panic!("{name}: {:#}", api.schema))
        };
        (of("/domain/entities"), of("/infrastructure/mappings/0/entities"))
    }

    const SHOP: &str = r##"
openapi: 3.1.0
info: { title: Shop, version: "2.1" }
servers: [{ url: /api/v2 }]
paths:
  /customers:
    get:
      summary: The customers
      parameters:
        - { name: status, in: query, schema: { type: string } }
        - { name: q, in: query, description: a text, schema: { type: string } }
        - { name: page_size, in: query, schema: { type: integer } }
      responses:
        200: { content: { application/json: { schema: { type: object, properties: { total: { type: integer }, customers: { type: array, items: { $ref: "#/components/schemas/Customer" } } } } } } }
    post:
      requestBody: { content: { application/json: { schema: { $ref: "#/components/schemas/Customer" } } } }
  /customers/{customerId}:
    get: { responses: { "200": { content: { application/json: { schema: { $ref: "#/components/schemas/Customer" } } } } } }
    put: {}
  /customers/{customerId}/orders:
    parameters: [{ name: customerId, in: path, required: true, schema: { type: integer } }]
    get: { responses: { "200": { content: { application/json: { schema: { type: array, items: { $ref: "#/components/schemas/Order" } } } } } } }
    post: {}
  /customers/{customerId}/orders/{id}:
    get: { responses: { "200": { content: { application/json: { schema: { $ref: "#/components/schemas/Order" } } } } } }
    delete: {}
  /members:
    get: { responses: { "200": { content: { application/json: { schema: { type: array, items: { $ref: "#/components/schemas/Member" } } } } } } }
  /members/{login}:
    get: { responses: { "200": { content: { application/json: { schema: { $ref: "#/components/schemas/Member" } } } } } }
  /tags:
    get: { responses: { "200": { content: { application/json: { schema: { type: array, items: { type: string } } } } } } }
  /stats:
    get: { responses: { "200": { content: { application/json: { schema: { type: object } } } } } }
components:
  schemas:
    Base: { type: object, required: [id], properties: { id: { type: integer, readOnly: true } } }
    Customer:
      allOf:
        - $ref: "#/components/schemas/Base"
        - type: object
          properties:
            full_name: { type: string, maxLength: 80, description: "The  name" }
            status: { type: [string, "null"] }
            born: { type: string, format: date }
            credit: { anyOf: [{ type: number }, { type: "null" }] }
            address: { type: object, properties: { city: { type: string } } }
            parent: { $ref: "#/components/schemas/Customer" }
    Order: { type: object, properties: { id: { type: integer }, customerId: { type: integer }, at: { type: string, format: date-time } } }
    Member: { type: object, properties: { id: { type: integer }, name: { type: string } } }
"##;

    #[test]
    fn a_list_and_its_route_by_key_are_an_entity() {
        let api = read(SHOP, Some("https://shop.example/docs/openapi.yaml?x=1")).unwrap();
        assert_eq!((api.title.as_str(), api.version.as_str()), ("Shop", "2.1"));
        assert_eq!(api.url.as_deref(), Some("https://shop.example/api/v2"));
        let (customers, mapped) = entity(&api, "Customers");
        assert_eq!(customers["primaryKey"], json!(["id"]));
        assert_eq!(customers["description"], "The customers");
        let types: Vec<(&str, &str)> = customers["properties"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| (p["name"].as_str().unwrap(), p["type"].as_str().unwrap()))
            .collect();
        let has = |name: &str, kind: &str| assert!(types.contains(&(name, kind)), "{name} {kind}: {types:?}");
        has("id", "integer");
        has("fullName", "string");
        has("status", "string");
        has("born", "date");
        has("credit", "decimal");
        has("address", "json");
        has("parent", "json");
        // the parameters that are not a field
        has("q", "string");
        has("pageSize", "integer");
        let id = customers["properties"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["name"] == "id")
            .unwrap();
        assert_eq!((&id["autoIncrement"], &id["required"]), (&json!(true), &json!(true)));
        assert_eq!(
            mapped["http"],
            json!({
                "items": "customers", "filters": ["status"], "params": ["q", "pageSize"],
                "update": "PUT /customers/{customerId}", "delete": "none"
            })
        );
        assert_eq!(mapped["mapping"], "/customers");
        assert!(
            mapped["properties"]
                .as_array()
                .unwrap()
                .contains(&json!({ "name": "fullName", "mapping": "full_name" }))
        );
        assert!(api.warnings[0].contains("Customers"), "{:?}", api.warnings);
        assert!(api.warnings[1].contains("/stats"), "{:?}", api.warnings);
    }

    #[test]
    fn what_the_api_can_not_do_is_said() {
        let api = read(SHOP, None).unwrap();
        // only a path, and it is not known of which server
        assert_eq!(api.url, None);
        // under a customer: its list needs it, and there is no place for the key of a customer in the writes
        let (orders, mapped) = entity(&api, "Orders");
        assert_eq!(mapped["http"]["get"], "none");
        for write in ["insert", "update", "delete"] {
            assert_eq!(mapped["http"][write], "none", "{write}");
        }
        assert_eq!(mapped["mapping"], "/customers/{customerId}/orders");
        assert_eq!(mapped["http"]["params"], json!(["customerIdParam"]));
        assert_eq!(
            orders["relations"],
            json!([{ "name": "customer", "from": "customerId", "entity": "Customers", "to": "id", "weak": true }])
        );
        // by a login the rows don't have: its key is found in the list
        let (members, mapped) = entity(&api, "Members");
        assert_eq!(
            (&members["primaryKey"], &mapped["http"]["get"]),
            (&json!(["id"]), &json!("none"))
        );
        // texts: each one is its key
        let (tags, mapped) = entity(&api, "Tags");
        assert_eq!(
            (&tags["primaryKey"], &mapped["http"]["get"]),
            (&json!(["value"]), &json!("none"))
        );
    }

    #[test]
    fn swagger_2_with_a_list_by_another_route() {
        let text = json!({
            "swagger": "2.0", "info": { "title": "Pets", "version": 1 },
            "host": "pets.example", "basePath": "/v2", "schemes": ["http", "https"],
            "paths": {
                "/pet/findByStatus": { "get": { "parameters": [{ "name": "status", "in": "query", "type": "string" }],
                    "responses": { "200": { "schema": { "type": "array", "items": { "$ref": "#/definitions/Pet" } } } } } },
                "/pet/{petId}": { "get": { "responses": { "200": { "schema": { "$ref": "#/definitions/Pet" } } } }, "delete": {} },
                "/pet": { "post": { "parameters": [{ "name": "body", "in": "body", "schema": { "$ref": "#/definitions/Pet" } }] } },
                "/order/{orderId}": { "get": { "responses": { "200": { "schema": { "$ref": "#/definitions/Order" } } } } }
            },
            "definitions": {
                "Pet": { "properties": { "id": { "type": "integer" }, "status": { "type": "string" } } },
                "Order": { "properties": { "id": { "type": "integer" }, "petId": { "type": "integer" } } }
            }
        });
        let api = read(&text.to_string(), None).unwrap();
        assert_eq!(api.url.as_deref(), Some("https://pets.example/v2"));
        let (_, pets) = entity(&api, "Pets");
        assert_eq!(pets["mapping"], "/pet");
        assert_eq!(
            pets["http"],
            json!({ "list": "GET /pet/findByStatus", "filters": ["status"], "update": "none" })
        );
        let (_, orders) = entity(&api, "Orders");
        assert_eq!(orders["http"]["list"], "none");
    }

    #[test]
    fn what_is_not_a_document_is_refused() {
        for (text, expected) in [
            ("<!doctype html><html></html>", "web page"),
            ("{\"a\": 1}", "not an OpenAPI document"),
            ("openapi: 3.0.0\npaths: {}\n", "no GET"),
        ] {
            let error = read(text, None).err().unwrap().message;
            assert!(error.contains(expected), "{error}");
        }
        // a schema inside itself ends
        let text = r##"{"openapi":"3.0.0","paths":{"/a":{"get":{"responses":{"200":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/A"}}}}}}}},"components":{"schemas":{"A":{"allOf":[{"$ref":"#/components/schemas/A"}]}}}}"##;
        assert!(read(text, None).is_err());
    }

    #[test]
    fn one_with_a_list_inside_and_routes_that_end_in_a_slash() {
        let user = json!({ "properties": { "id": { "type": "integer" }, "name": { "type": "string" }, "count": { "type": "integer" },
            "roles": { "type": "array", "items": { "properties": { "code": { "type": "string" } } } } } });
        let answer = |schema: &Value| json!({ "responses": { "200": { "content": { "application/json": { "schema": schema } } } } });
        let page =
            json!({ "properties": { "total": { "type": "integer" }, "users": { "type": "array", "items": user } } });
        let text = json!({ "openapi": "3.0.0", "paths": {
            "/users/": { "get": answer(&page), "post": answer(&user) },
            "/users/{name_or_id}/": { "get": answer(&user), "patch": answer(&user), "delete": answer(&user) }
        } })
        .to_string();
        let api = read(&text, None).unwrap();
        assert_eq!(api.schema["domain"]["entities"].as_array().unwrap().len(), 1);
        let (users, mapped) = entity(&api, "Users");
        assert_eq!(users["primaryKey"], json!(["id"]));
        assert_eq!(
            (&mapped["mapping"], &mapped["http"]["list"], &mapped["http"]["insert"]),
            (&json!("/users"), &json!("GET /users/"), &json!("POST /users/"))
        );
        assert_eq!(
            (
                &mapped["http"]["get"],
                &mapped["http"]["update"],
                &mapped["http"]["delete"]
            ),
            (
                &json!("GET /users/{name_or_id}/"),
                &json!("PATCH /users/{name_or_id}/"),
                &json!("DELETE /users/{name_or_id}/")
            )
        );
    }

    #[test]
    fn a_route_with_its_query_written_in_it() {
        let rows = json!({ "content": { "application/json": { "schema": { "type": "object", "properties": {
            "data": { "type": "array", "items": { "type": "object", "properties": { "name": { "type": "string" } } } },
            "hasNext": { "type": "boolean" }
        } } } } });
        let text = json!({ "openapi": "3.1.0", "paths": {
            "/assets{?name}": { "get": { "responses": { "200": { "content": { "application/json": { "schema": {
                "type": "object", "properties": { "name": { "type": "string" } } } } } } } } },
            "/assets{?pageSize,page}": { "get": { "responses": { "200": rows } } },
            "/assets": { "post": { "requestBody": { "content": { "application/json": { "schema": { "type": "object" } } } },
                "responses": { "200": { "description": "ok" } } } }
        } })
        .to_string();
        let api = read(&text, None).unwrap();
        let (_, mapping) = entity(&api, "Assets");
        assert_eq!(mapping["mapping"], "/assets");
        assert_eq!(mapping["http"]["items"], "data");
    }

    #[test]
    fn the_list_of_what_failed_is_not_the_rows() {
        let list = |fields: &str| format!(r#"{{"type":"array","items":{{"type":"object","properties":{fields}}}}}"#);
        let text = format!(
            r#"{{"openapi":"3.0.0","info":{{"title":"A","version":"1"}},"paths":{{"/rules":{{"get":{{"responses":{{"200":{{"content":{{"application/json":{{"schema":{{"type":"object","properties":{{"data":{{"type":"object","properties":{{"failed_items":{},"affected_items":{},"total_affected_items":{{"type":"integer"}}}}}}}}}}}}}}}}}}}}}}}}}}"#,
            list(r#"{"error":{"type":"string"}}"#),
            list(r#"{"id":{"type":"integer"},"level":{"type":"integer"}}"#)
        );
        let api = read(&text, None).unwrap();
        let (_, mapping) = entity(&api, "Rules");
        assert_eq!(mapping["http"]["items"], "data.affected_items");
    }

    #[test]
    fn a_name_that_is_taken_says_what_it_is_of() {
        let mut made = Made::default();
        for (path, single, name) in [
            ("/admin/users", false, "Users"),
            ("/admin/groups", false, "Groups"),
            ("/admin/users/{id}/groups", false, "UserGroups"),
            ("/admin/teams/{id}/users/{user}/groups", false, "TeamUserGroups"),
            ("/admin/groups/{id}/settings", true, "Settings"),
            ("/admin/users/{id}/settings", true, "UserSettings"),
            ("/pet/findByStatus", false, "PetsFindByStatus"),
        ] {
            assert_eq!(made.name(path, single), name);
        }
    }

    #[test]
    fn names() {
        for (from, to) in [
            ("full_name", "fullName"),
            ("ID", "id"),
            ("URLPath", "urlPath"),
            ("messageID", "messageID"),
            ("2fa", "_2fa"),
        ] {
            assert_eq!(camel(from), to);
        }
        for (one, many) in [
            ("Pet", "Pets"),
            ("Company", "Companies"),
            ("Key", "Keys"),
            ("Status", "Statuses"),
            ("Box", "Boxes"),
        ] {
            assert_eq!((plural(one).as_str(), singular(many).as_str()), (many, one));
        }
        assert_eq!(plural("Pets"), "Pets");
    }

    #[test]
    fn a_json_document_with_an_emoji() {
        let text = r#"{ "openapi": "3.0.0", "info": { "title": "Deploys \ud83d\ude80" }, "paths": { "/pets": { "get": { "responses": { "200": {
            "content": { "application/json": { "schema": { "type": "array", "items": { "type": "object", "properties": {
                "id": { "type": "integer" }, "name": { "type": "string" } } } } } } } } } } } }"#;
        let api = read(text, None).unwrap();
        assert_eq!(api.title, "Deploys \u{1F680}");
    }
}
