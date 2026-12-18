//! The prompts of the MCP of a schema: each one is a file `assets/prompts/<name>.md` (embedded by `build.rs`), with a
//! YAML header (title, description, arguments, the tools it can't do without) and a body that is a template:
//!
//! - `{{argument}}`: its value (or its `default`)
//! - `{{#argument}}…{{/argument}}` / `{{^argument}}…{{/argument}}`: only with a value / only without one
//! - `{{entities}}`: the names of the entities the caller reads
//! - `{{>guide/start}}`: a page of the documentation
//!
//! What an argument brings is text, never a template. The prompts speak of any schema: they name no entity.

use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::{Value, json};

/// The prompt files: their name and their text
const FILES: &[(&str, &str)] = include!(concat!(env!("OUT_DIR"), "/prompts.rs"));
/// How many names of entities a prompt gives
const ENTITIES_MAX: usize = 400;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Argument {
    name: String,
    description: String,
    #[serde(default)]
    required: bool,
    default: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    title: String,
    description: String,
    #[serde(default)]
    arguments: Vec<Argument>,
    /// without one of these the prompt can't be done: it is not listed
    #[serde(default)]
    tools: Vec<String>,
}

struct Prompt {
    name: &'static str,
    header: Header,
    body: &'static str,
}

/// The header and the body of a prompt file
fn parse(name: &'static str, text: &'static str) -> Result<Prompt, String> {
    let (header, body) = text
        .strip_prefix("---\n")
        .and_then(|rest| rest.split_once("\n---\n"))
        .ok_or_else(|| format!("{name}: no header between ---"))?;
    let header = serde_yaml_ng::from_str(header).map_err(|e| format!("{name}: {e}"))?;
    Ok(Prompt { name, header, body })
}

/// A file that is not right is left out here: the tests read every one
static PROMPTS: LazyLock<Vec<Prompt>> =
    LazyLock::new(|| FILES.iter().filter_map(|(name, text)| parse(name, text).ok()).collect());

/// prompts/list: the ones whose tools the caller has, start first
pub(crate) fn list(tools: &HashSet<String>) -> Value {
    let mut prompts: Vec<&Prompt> = PROMPTS
        .iter()
        .filter(|p| p.header.tools.iter().all(|t| tools.contains(t)))
        .collect();
    prompts.sort_by_key(|p| (p.name != "start", p.name));
    prompts
        .iter()
        .map(|p| {
            let arguments: Vec<Value> = p
                .header
                .arguments
                .iter()
                .map(|a| json!({ "name": a.name, "description": a.description, "required": a.required }))
                .collect();
            json!({ "name": p.name, "title": p.header.title, "description": p.header.description, "arguments": arguments })
        })
        .collect()
}

/// prompts/get: the message of a prompt with its arguments, or why there is none (invalid params)
pub(crate) fn get(name: &str, arguments: &Value, domain: &Value, tools: &HashSet<String>) -> Result<Value, String> {
    let prompt = PROMPTS
        .iter()
        .find(|p| p.name == name)
        .ok_or_else(|| format!("unknown prompt \"{name}\""))?;
    let lacking: Vec<&str> = prompt
        .header
        .tools
        .iter()
        .filter(|t| !tools.contains(*t))
        .map(String::as_str)
        .collect();
    if !lacking.is_empty() {
        return Err(format!(
            "the prompt \"{name}\" needs tools you don't have here: {}",
            lacking.join(", ")
        ));
    }
    let mut values: BTreeMap<&str, String> = BTreeMap::new();
    for a in &prompt.header.arguments {
        let given = match arguments.get(&a.name) {
            None | Some(Value::Null) => String::new(),
            Some(Value::String(text)) => text.trim().to_owned(),
            Some(other) => other.to_string(),
        };
        if given.is_empty() && a.required {
            return Err(format!("the prompt \"{name}\" needs the argument \"{}\"", a.name));
        }
        let value = if given.is_empty() {
            a.default.clone().unwrap_or_default()
        } else {
            given
        };
        values.insert(&a.name, value);
    }
    values.insert("entities", entities(domain));
    let text = render(prompt.body, &values)?;
    Ok(json!({
        "description": prompt.header.title,
        "messages": [{ "role": "user", "content": { "type": "text", "text": text.trim() } }]
    }))
}

/// The template with its values, read once: what a value brings is never read as a template
fn render(template: &str, values: &BTreeMap<&str, String>) -> Result<String, String> {
    let value = |name: &str| {
        values
            .get(name)
            .ok_or_else(|| format!("{{{{{name}}}}} is not an argument"))
    };
    let mut out = String::new();
    let mut rest = template;
    while let Some((before, after)) = rest.split_once("{{") {
        out.push_str(before);
        let (tag, after) = after.split_once("}}").ok_or("a {{ with no }}")?;
        rest = after;
        if let Some(page) = tag.strip_prefix('>') {
            let page = super::docs::page(page).ok_or_else(|| format!("no page {page}"))?;
            out.push_str(page.text.trim());
        } else if let Some(name) = tag.strip_prefix(['#', '^']) {
            let (inside, after) = rest
                .split_once(&format!("{{{{/{name}}}}}"))
                .ok_or_else(|| format!("{{{{{tag}}}}} is not closed"))?;
            // the line of a tag alone leaves no empty line
            rest = after.strip_prefix('\n').unwrap_or(after);
            if value(name)?.is_empty() == tag.starts_with('^') {
                out.push_str(&render(inside.strip_prefix('\n').unwrap_or(inside), values)?);
            }
        } else {
            out.push_str(value(tag)?);
        }
    }
    out.push_str(rest);
    Ok(out)
}

/// The names of the entities, so none is guessed
fn entities(domain: &Value) -> String {
    let mut names: Vec<&str> = domain
        .get("entities")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|e| e.get("abstract") != Some(&Value::Bool(true)))
        .filter_map(|e| e.get("name").and_then(Value::as_str))
        .collect();
    names.sort_unstable();
    let total = names.len();
    names.truncate(ENTITIES_MAX);
    let shown = names.join(", ");
    match total {
        0 => "This schema has no entities your view can read yet.".to_owned(),
        n if n > ENTITIES_MAX => format!(
            "The entities of this schema ({n}; the first {ENTITIES_MAX}, search the rest with schema_search): {shown}."
        ),
        n => format!("The entities of this schema ({n}): {shown}."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all_tools() -> HashSet<String> {
        crate::application::mcp::tool_names()
            .into_iter()
            .map(str::to_owned)
            .collect()
    }

    fn text(prompt: &Value) -> &str {
        prompt["messages"][0]["content"]["text"].as_str().unwrap()
    }

    #[test]
    fn start_gives_the_guide_the_entities_and_the_task() {
        let domain = json!({ "entities": [
            { "name": "Orders" }, { "name": "Base", "abstract": true }, { "name": "Customers" }
        ]});
        let none = HashSet::new();
        let prompt = get("start", &json!({ "task": "count the orders" }), &domain, &none).unwrap();
        assert!(text(&prompt).starts_with("# Start here"));
        assert!(text(&prompt).contains("The entities of this schema (2): Customers, Orders."));
        assert!(text(&prompt).contains("Your task: count the orders"));
        assert!(!text(&prompt).contains("what you need to know to start"));
        let prompt = get("start", &json!({}), &domain, &none).unwrap();
        assert!(!text(&prompt).contains("Your task"));
        assert!(text(&prompt).ends_with("what you need to know to start."));
        assert_eq!(list(&none).as_array().unwrap().len(), 1);
    }

    #[test]
    fn every_file_is_a_prompt_that_can_be_given() {
        let tools = all_tools();
        for (name, file) in FILES {
            let prompt = parse(name, file).unwrap();
            for tool in &prompt.header.tools {
                assert!(tools.contains(tool), "{name}: {tool} is not a tool");
                assert!(
                    prompt.body.contains(tool.as_str()),
                    "{name}: it doesn't say what {tool} is for"
                );
            }
            for a in &prompt.header.arguments {
                assert!(
                    prompt.body.contains(&format!("{{{{{}}}}}", a.name)),
                    "{name}: {} is not used",
                    a.name
                );
            }
            // with every argument, and with the required ones only
            for optional in [true, false] {
                let arguments: Value = prompt
                    .header
                    .arguments
                    .iter()
                    .filter(|a| a.required || optional)
                    .map(|a| (a.name.clone(), Value::from("the value")))
                    .collect::<serde_json::Map<_, _>>()
                    .into();
                let given = get(name, &arguments, &json!({}), &tools).unwrap();
                assert!(!text(&given).contains("{{"), "{name}: {}", text(&given));
            }
        }
        let listed = list(&tools);
        assert_eq!(listed.as_array().unwrap().len(), FILES.len());
        assert_eq!(listed[0]["name"], "start");
    }

    #[test]
    fn a_prompt_needs_its_arguments_and_its_tools() {
        let error = get("ask", &json!({ "question": " " }), &json!({}), &all_tools()).unwrap_err();
        assert!(error.contains("needs the argument \"question\""), "{error}");
        let error = get("ask", &json!({ "question": "x" }), &json!({}), &HashSet::new()).unwrap_err();
        assert!(error.contains("orm_execute"), "{error}");
        assert!(get("nope", &json!({}), &json!({}), &all_tools()).is_err());
    }

    #[test]
    fn what_an_argument_brings_is_not_a_template() {
        let question = "what is {{entities}} and {{>guide/start}}?";
        let given = get("ask", &json!({ "question": question }), &json!({}), &all_tools()).unwrap();
        assert!(text(&given).contains(question));
    }

    #[test]
    fn an_optional_argument_takes_its_default() {
        let given = get("mock-stage", &json!({ "name": "demo" }), &json!({}), &all_tools()).unwrap();
        assert!(text(&given).contains("about 6 sample rows"));
        let given = get(
            "mock-stage",
            &json!({ "name": "demo", "rows": 20 }),
            &json!({}),
            &all_tools(),
        )
        .unwrap();
        assert!(text(&given).contains("about 20 sample rows"));
    }
}
