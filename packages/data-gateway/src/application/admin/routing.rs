//! Where the entities of a stage go (the view of a source and the diagram of a stage): each source of the stage, in its
//! order, with its condition and the entities it takes. As λORM routes a sentence: the first source whose condition is
//! true takes it, and one without condition takes whatever reaches it. An entity lives (its table, what push creates)
//! in the source that takes it as λORM's DDL asks (an undefined action of dml); its reads and writes may go to others.

use std::collections::BTreeSet;

use serde_json::{Value, json};

use super::{AdminService, expressions};
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

/// The sentence asked for: where an entity lives, its reads, its writes
fn sentence(entity: &str, action: &str, kind: &str) -> Value {
    let read = kind == "dql";
    json!({ "entity": entity, "action": action, "category": action, "type": kind,
        "read": read, "write": !read, "ddl": false, "dml": true })
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[], Vec::as_slice)
}

fn text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value[key].as_str().filter(|t| !t.trim().is_empty())
}

fn named<'a>(all: &'a [Value], name: &str) -> Option<&'a Value> {
    all.iter().find(|v| v["name"] == name)
}

/// The table of an entity in a mapping, looked for in it and in those it extends; its name when none says it
fn table_of(mappings: &[Value], mapping: Option<&str>, entity: &str) -> String {
    let mut seen = BTreeSet::new();
    let mut current = mapping;
    while let Some(found) = current
        .filter(|name| seen.insert(*name))
        .and_then(|name| named(mappings, name))
    {
        if let Some(table) = named(list(found, "entities"), entity).and_then(|e| text(e, "mapping")) {
            return table.to_owned();
        }
        current = text(found, "extends");
    }
    entity.to_owned()
}

struct Rule<'a> {
    name: &'a str,
    condition: Option<&'a str>,
    /// it doesn't evaluate: what the expression says (it is taken as false)
    error: Option<String>,
}

fn takes(rule: &mut Rule, sentence: &Value) -> bool {
    let Some(condition) = rule.condition else {
        return true;
    };
    let result = h3lp::Value::from_json(&sentence.to_string())
        .map_err(|e| e.to_string())
        .and_then(|data| expressions().eval(condition, data).map_err(|e| e.to_string()));
    match result {
        Ok(value) => expr3::js::truthy(&value),
        Err(error) => {
            rule.error.get_or_insert(error);
            false
        }
    }
}

/// The routing of a stage of a schema (its lambdaORM.yaml as data); `None`: it has no such stage. The abstract
/// entities have no table: they are left out.
fn routing_of(schema: &Value, stage: &str) -> Option<Value> {
    let infrastructure = &schema["infrastructure"];
    let found = named(list(infrastructure, "stages"), stage)?;
    let mappings = list(infrastructure, "mappings");
    let mut rules: Vec<Rule> = list(found, "sources")
        .iter()
        .filter_map(|s| {
            Some(Rule {
                name: s["name"].as_str()?,
                condition: text(s, "condition"),
                error: None,
            })
        })
        .collect();
    let declared: Vec<Option<&Value>> = rules
        .iter()
        .map(|r| named(list(infrastructure, "sources"), r.name))
        .collect();
    let mut lives: Vec<Vec<Value>> = vec![Vec::new(); rules.len()];
    let mut unrouted = Vec::new();
    for entity in list(&schema["domain"], "entities") {
        let Some(name) = entity["name"].as_str().filter(|_| entity["abstract"] != true) else {
            continue;
        };
        let mut route = |action, kind| {
            let asked = sentence(name, action, kind);
            rules.iter_mut().position(|rule| takes(rule, &asked))
        };
        let Some(home) = route("undefined", "dml") else {
            unrouted.push(name);
            continue;
        };
        let (read, write) = (route("select", "dql"), route("insert", "dml"));
        let mapping = declared[home].and_then(|s| text(s, "mapping"));
        let mut routed = json!({ "entity": name, "table": table_of(mappings, mapping, name) });
        if entity["view"] == true {
            routed["view"] = Value::Bool(true);
        }
        for (key, other) in [("read", read), ("write", write)] {
            if let Some(other) = other.filter(|o| *o != home) {
                routed[key] = Value::from(rules[other].name);
            }
        }
        lives[home].push(routed);
    }
    let sources: Vec<Value> = rules
        .iter()
        .zip(&declared)
        .zip(lives)
        .map(|((rule, source), entities)| {
            let mut out = json!({ "name": rule.name, "entities": entities });
            for key in ["dialect", "mapping"] {
                if let Some(value) = source.and_then(|s| text(s, key)) {
                    out[key] = Value::from(value);
                }
            }
            if let Some(condition) = rule.condition {
                out["condition"] = Value::from(condition);
            }
            if let Some(error) = &rule.error {
                out["error"] = Value::from(error.as_str());
            }
            out
        })
        .collect();
    Some(json!({ "stage": stage, "sources": sources, "unrouted": unrouted }))
}

impl AdminService {
    pub fn stage_routing(&self, principal: &Principal, path: &str, stage: &str) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.read", path)?;
        let schema = Self::parsed(&Self::read_file(&*self.schema(path)?, path)?)?;
        routing_of(&schema, stage)
            .ok_or_else(|| GatewayError::not_found(format!("schema \"{path}\" has no stage \"{stage}\"")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn schema() -> Value {
        json!({
            "domain": { "entities": [
                { "name": "Base", "abstract": true }, { "name": "Products" }, { "name": "Orders" },
                { "name": "Customers" }, { "name": "Sales", "view": true }
            ] },
            "infrastructure": {
                "mappings": [
                    { "name": "base", "entities": [{ "name": "Products", "mapping": "TBL_PRODUCTS" }] },
                    { "name": "docs", "extends": "base", "entities": [{ "name": "Orders", "mapping": "orders" }] }
                ],
                "sources": [
                    { "name": "documents", "dialect": "MongoDB", "mapping": "docs" },
                    { "name": "replica", "dialect": "PostgreSQL", "mapping": "base" },
                    { "name": "main", "dialect": "PostgreSQL", "mapping": "base" }
                ],
                "stages": [
                    { "name": "default", "sources": [
                        { "name": "documents", "condition": "entity.in([\"Orders\",\"Products\"])" },
                        { "name": "replica", "condition": "read && entity == \"Customers\"" },
                        { "name": "main" }
                    ] },
                    { "name": "strict", "sources": [
                        { "name": "main", "condition": "entity == \"Orders\"" },
                        { "name": "replica", "condition": "entity.in([" }
                    ] }
                ]
            }
        })
    }

    #[test]
    fn each_source_with_its_condition_and_the_entities_that_live_in_it() {
        let routing = routing_of(&schema(), "default").unwrap();
        // documents: its mapping extends base, the table of Products comes from there; the abstract entity has none.
        // replica takes only the reads of Customers, that lives in main
        assert_eq!(
            routing,
            json!({ "stage": "default", "unrouted": [], "sources": [
                { "name": "documents", "dialect": "MongoDB", "mapping": "docs",
                  "condition": "entity.in([\"Orders\",\"Products\"])",
                  "entities": [{ "entity": "Products", "table": "TBL_PRODUCTS" }, { "entity": "Orders", "table": "orders" }] },
                { "name": "replica", "dialect": "PostgreSQL", "mapping": "base",
                  "condition": "read && entity == \"Customers\"", "entities": [] },
                { "name": "main", "dialect": "PostgreSQL", "mapping": "base", "entities": [
                    { "entity": "Customers", "table": "Customers", "read": "replica" },
                    { "entity": "Sales", "table": "Sales", "view": true }
                ] }
            ] })
        );
    }

    #[test]
    fn a_condition_that_does_not_evaluate_is_false_and_said() {
        let routing = routing_of(&schema(), "strict").unwrap();
        assert_eq!(routing["sources"][0]["entities"][0]["entity"], "Orders");
        assert!(routing["sources"][1]["error"].is_string());
        assert_eq!(routing["unrouted"], json!(["Products", "Customers", "Sales"]));
    }

    #[test]
    fn a_stage_that_is_not_in_the_schema() {
        assert!(routing_of(&schema(), "nowhere").is_none());
        assert!(routing_of(&json!({}), "default").is_none());
    }
}
