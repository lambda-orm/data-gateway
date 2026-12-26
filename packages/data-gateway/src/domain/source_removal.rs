//! What goes with a source when it is removed: the entities that are only its own, its mapping, and the views, the roles
//! and the projects that only work with those entities. What another source, view or project also uses is never offered.

use std::collections::BTreeSet;

use serde::Deserialize;
use serde_json::{Value, json};

/// The project of an application with its content, as its file (or the schema) has it
pub struct Project {
    pub name: String,
    pub file: Option<String>,
    pub content: Value,
}

/// A view that names entities of the source: whole, or only those entities and the roles that have nothing else
#[derive(Debug, Clone, PartialEq)]
pub struct RelatedView {
    pub name: String,
    pub whole: bool,
    pub entities: Vec<String>,
    pub roles: Vec<String>,
}

#[derive(Debug, Default)]
pub struct Related {
    /// the stages with a rule of the source: the rule always goes
    pub stages: Vec<String>,
    pub entities: Vec<String>,
    /// the relations of entities that stay to those that go ("Orders.account"): they go with them
    pub relations: Vec<(String, String)>,
    pub mapping: Option<String>,
    /// who else uses its mapping, that then stays
    pub mapping_used_by: Vec<String>,
    pub views: Vec<RelatedView>,
    pub projects: Vec<(String, Option<String>)>,
    /// the projects that also work with entities that stay
    pub shared_projects: Vec<String>,
}

/// What was chosen to remove with the source
#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(default)]
pub struct Chosen {
    pub views: bool,
    pub projects: bool,
    pub entities: bool,
    pub mapping: bool,
}

impl Related {
    pub fn to_json(&self) -> Value {
        json!({
            "stages": self.stages,
            "entities": self.entities,
            "relations": self.relations.iter().map(|(e, r)| format!("{e}.{r}")).collect::<Vec<_>>(),
            "mapping": self.mapping,
            "mappingUsedBy": self.mapping_used_by,
            "views": self.views.iter().map(|v| json!({
                "name": v.name, "whole": v.whole, "entities": v.entities, "roles": v.roles
            })).collect::<Vec<_>>(),
            "projects": self.projects.iter().map(|(name, file)| json!({ "name": name, "file": file })).collect::<Vec<_>>(),
            "sharedProjects": self.shared_projects,
        })
    }
}

fn list<'a>(value: &'a Value, pointer: &str) -> &'a [Value] {
    value
        .pointer(pointer)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

fn text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

fn name(value: &Value) -> &str {
    text(value, "name").unwrap_or_default()
}

fn names(value: &Value, pointer: &str) -> Vec<String> {
    list(value, pointer).iter().map(|e| name(e).to_owned()).collect()
}

/// The names in an `entity.in([...])`; `None`: another condition
pub fn listed(condition: &str) -> Option<Vec<String>> {
    let inner = condition
        .trim()
        .strip_prefix("entity.in(")?
        .trim()
        .strip_prefix('[')?
        .trim_end()
        .strip_suffix(')')?
        .trim_end()
        .strip_suffix(']')?;
    inner
        .split(',')
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(|n| {
            let quote = n.chars().next().filter(|c| "\"'".contains(*c))?;
            n.strip_prefix(quote)?.strip_suffix(quote).map(str::to_owned)
        })
        .collect()
}

/// The source a stage takes an entity to: its first rule that has it. A condition that isn't a list of names is known by
/// the entities of the mapping of its source.
fn routed<'a>(schema: &Value, stage: &'a Value, entity: &str) -> Option<&'a str> {
    list(stage, "/sources")
        .iter()
        .find(|rule| match text(rule, "condition").filter(|c| !c.trim().is_empty()) {
            None => true,
            Some(condition) => match listed(condition) {
                Some(all) => all.iter().any(|e| e == entity),
                None => {
                    let mapping = list(schema, "/infrastructure/sources")
                        .iter()
                        .find(|s| name(s) == name(rule))
                        .and_then(|s| text(s, "mapping"));
                    list(schema, "/infrastructure/mappings")
                        .iter()
                        .filter(|m| Some(name(m)) == mapping)
                        .any(|m| list(m, "/entities").iter().any(|e| name(e) == entity))
                }
            },
        })
        .map(name)
}

/// The words of the queries of a project: not those of its names and its descriptions
fn words(value: &Value, found: &mut BTreeSet<String>) {
    match value {
        Value::String(s) => found.extend(
            s.split(|c: char| !c.is_alphanumeric() && c != '_')
                .filter(|w| !w.is_empty())
                .map(str::to_owned),
        ),
        Value::Array(items) => items.iter().for_each(|v| words(v, found)),
        Value::Object(map) => map
            .iter()
            .filter(|(key, _)| !["name", "description", "signature", "type"].contains(&key.as_str()))
            .for_each(|(_, v)| words(v, found)),
        _ => {}
    }
}

/// What is only of a source (`None`: there is no such source). The schema has its views complete.
pub fn related(schema: &Value, source: &str, projects: &[Project]) -> Option<Related> {
    let sources = list(schema, "/infrastructure/sources");
    let mapping = text(sources.iter().find(|s| name(s) == source)?, "mapping").map(str::to_owned);
    let stages = list(schema, "/infrastructure/stages");
    let all = list(schema, "/domain/entities");

    // its own: some stage takes it to the source, and none to another
    let mut own: BTreeSet<&str> = all
        .iter()
        .map(name)
        .filter(|entity| {
            let homes: Vec<&str> = stages.iter().filter_map(|s| routed(schema, s, entity)).collect();
            !homes.is_empty() && homes.iter().all(|home| *home == source)
        })
        .collect();
    // one that an entity that stays extends, stays
    while let Some(base) = all
        .iter()
        .filter(|e| !own.contains(name(e)))
        .filter_map(|e| text(e, "extends"))
        .find(|base| own.contains(base))
    {
        own.remove(base);
    }

    let relations = all
        .iter()
        .filter(|e| !own.contains(name(e)))
        .flat_map(|e| {
            list(e, "/relations")
                .iter()
                .filter(|r| text(r, "entity").is_some_and(|to| own.contains(to)))
                .map(|r| (name(e).to_owned(), name(r).to_owned()))
        })
        .collect();

    let mapping_used_by: Vec<String> = match &mapping {
        None => vec![],
        Some(mapping) => sources
            .iter()
            .filter(|s| name(s) != source && text(s, "mapping") == Some(mapping))
            .chain(
                list(schema, "/infrastructure/mappings")
                    .iter()
                    .filter(|m| text(m, "extends") == Some(mapping)),
            )
            .map(|s| name(s).to_owned())
            .collect(),
    };
    let exists = |m: &String| names(schema, "/infrastructure/mappings").contains(m);

    let only_own = |of: &Value| {
        let named = list(of, "/entities");
        !named.is_empty() && named.iter().all(|e| own.contains(name(e)))
    };
    let views = list(schema, "/infrastructure/views")
        .iter()
        .filter_map(|view| {
            let mut entities: BTreeSet<String> = names(view, "/entities").into_iter().collect();
            for role in list(view, "/roles") {
                entities.extend(names(role, "/entities"));
            }
            entities.retain(|e| own.contains(e.as_str()));
            if entities.is_empty() {
                return None;
            }
            // default is the one of who has no other: it stays, without them
            let whole = name(view) != "default" && only_own(view);
            Some(RelatedView {
                name: name(view).to_owned(),
                whole,
                entities: entities.into_iter().collect(),
                roles: list(view, "/roles")
                    .iter()
                    .filter(|r| whole || only_own(r))
                    .map(|r| name(r).to_owned())
                    .collect(),
            })
        })
        .collect();

    let mut found = Related {
        stages: stages
            .iter()
            .filter(|s| list(s, "/sources").iter().any(|r| name(r) == source))
            .map(|s| name(s).to_owned())
            .collect(),
        entities: all
            .iter()
            .map(name)
            .filter(|e| own.contains(e))
            .map(str::to_owned)
            .collect(),
        relations,
        mapping: mapping.filter(|m| mapping_used_by.is_empty() && exists(m)),
        mapping_used_by,
        views,
        ..Related::default()
    };
    for project in projects {
        let mut said = BTreeSet::new();
        words(&project.content, &mut said);
        let used: Vec<&str> = all.iter().map(name).filter(|e| said.contains(*e)).collect();
        let of_it = used.iter().filter(|e| own.contains(*e)).count();
        if of_it > 0 && of_it == used.len() {
            found.projects.push((project.name.clone(), project.file.clone()));
        } else if of_it > 0 {
            found.shared_projects.push(project.name.clone());
        }
    }
    Some(found)
}

fn retain(schema: &mut Value, pointer: &str, keep: impl Fn(&Value) -> bool) {
    if let Some(items) = schema.pointer_mut(pointer).and_then(Value::as_array_mut) {
        items.retain(keep);
    }
}

fn each<'a>(schema: &'a mut Value, pointer: &str) -> impl Iterator<Item = &'a mut Value> {
    schema
        .pointer_mut(pointer)
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
}

/// The schema without the source, its rules in the stages, and what was chosen of what is only its own
pub fn without(schema: &Value, source: &str, related: &Related, chosen: Chosen) -> Value {
    let mut after = schema.clone();
    let goes = |e: &Value| related.entities.iter().any(|own| own == name(e));
    retain(&mut after, "/infrastructure/sources", |s| name(s) != source);
    for stage in each(&mut after, "/infrastructure/stages") {
        retain(stage, "/sources", |rule| name(rule) != source);
    }
    if chosen.mapping
        && let Some(mapping) = &related.mapping
    {
        retain(&mut after, "/infrastructure/mappings", |m| name(m) != mapping);
    }
    if chosen.views {
        retain(&mut after, "/infrastructure/views", |v| {
            !related.views.iter().any(|r| r.whole && r.name == name(v))
        });
        for view in each(&mut after, "/infrastructure/views") {
            let Some(part) = related.views.iter().find(|r| r.name == name(view)) else {
                continue;
            };
            retain(view, "/roles", |r| !part.roles.iter().any(|gone| gone == name(r)));
            retain(view, "/entities", |e| !goes(e));
            for role in each(view, "/roles") {
                retain(role, "/entities", |e| !goes(e));
            }
        }
    }
    if chosen.projects {
        retain(&mut after, "/application/projects", |p| {
            !related.projects.iter().any(|(gone, _)| gone == name(p))
        });
    }
    if chosen.entities {
        retain(&mut after, "/domain/entities", |e| !goes(e));
        for entity in each(&mut after, "/domain/entities") {
            retain(entity, "/relations", |r| {
                !text(r, "entity").is_some_and(|to| related.entities.iter().any(|own| own == to))
            });
        }
    }
    after
}

#[cfg(test)]
mod tests {
    use super::*;

    fn schema() -> Value {
        json!({
            "domain": { "entities": [
                { "name": "Orders", "relations": [{ "name": "bill", "entity": "Bills" }, { "name": "parent", "entity": "Orders" }] },
                { "name": "Bills" }, { "name": "Payments" }, { "name": "Base" }, { "name": "Memos", "extends": "Base" }
            ] },
            "infrastructure": {
                "sources": [{ "name": "shop", "mapping": "shop" }, { "name": "billing", "mapping": "billing" }],
                "mappings": [{ "name": "shop" }, { "name": "billing", "entities": [{ "name": "Bills" }] }],
                "stages": [{ "name": "default", "sources": [
                    { "name": "billing", "condition": "entity.in([\"Bills\",\"Payments\",\"Base\"])" }, { "name": "shop" }
                ] }],
                "views": [
                    { "name": "default", "entities": [{ "name": "*" }], "roles": [{ "name": "owner", "entities": [{ "name": "*" }] }] },
                    { "name": "accounting", "entities": [{ "name": "Bills" }], "roles": [{ "name": "clerk", "entities": [{ "name": "Bills" }] }] },
                    { "name": "all", "entities": [{ "name": "Orders" }, { "name": "Bills" }], "roles": [
                        { "name": "seller", "entities": [{ "name": "Orders" }, { "name": "Bills" }] },
                        { "name": "payer", "entities": [{ "name": "Bills" }] }
                    ] }
                ]
            },
            "application": { "projects": [{ "name": "Billing" }, { "name": "Mixed" }, { "name": "Shop" }] }
        })
    }

    fn projects() -> Vec<Project> {
        let of = |name: &str, body: &str| Project {
            name: name.into(),
            file: Some(format!("projects/{name}.yaml")),
            content: json!([{ "type": "folder", "content": [{ "name": "q", "description": "of Orders and Bills", "body": body }] }]),
        };
        vec![
            of("Billing", "Bills.filter(p => p.id == 1).include(p => p.Payments)"),
            of("Mixed", "Bills.map(p => Orders)"),
            of("Shop", "Orders.page(1, 5)"),
        ]
    }

    #[test]
    fn what_is_only_of_a_source() {
        let found = related(&schema(), "billing", &projects()).unwrap();
        assert_eq!(found.stages, ["default"]);
        // Base stays: Memos, of the other source, extends it
        assert_eq!(found.entities, ["Bills", "Payments"]);
        assert_eq!(found.relations, [("Orders".to_owned(), "bill".to_owned())]);
        assert_eq!(found.mapping.as_deref(), Some("billing"));
        let views: Vec<(&str, bool, usize)> = found
            .views
            .iter()
            .map(|v| (v.name.as_str(), v.whole, v.roles.len()))
            .collect();
        assert_eq!(views, [("accounting", true, 1), ("all", false, 1)]);
        assert_eq!(
            found.projects,
            [("Billing".to_owned(), Some("projects/Billing.yaml".to_owned()))]
        );
        assert_eq!(found.shared_projects, ["Mixed"]);
        assert!(related(&schema(), "nothing", &[]).is_none());
    }

    #[test]
    fn what_others_use_stays() {
        let mut shared = schema();
        shared["infrastructure"]["sources"][0]["mapping"] = json!("billing");
        // the stage of tests takes everything to shop
        shared["infrastructure"]["stages"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "name": "test", "sources": [{ "name": "shop" }] }));
        let found = related(&shared, "billing", &projects()).unwrap();
        assert!(found.entities.is_empty() && found.views.is_empty() && found.projects.is_empty());
        assert_eq!((found.mapping, found.mapping_used_by), (None, vec!["shop".to_owned()]));
    }

    #[test]
    fn another_condition_goes_by_the_mapping() {
        let mut other = schema();
        other["infrastructure"]["stages"][0]["sources"][0]["condition"] = json!("entity.startsWith(\"Bi\")");
        assert_eq!(related(&other, "billing", &[]).unwrap().entities, ["Bills"]);
    }

    #[test]
    fn removed_what_was_chosen() {
        let schema = schema();
        let found = related(&schema, "billing", &projects()).unwrap();
        // nothing chosen: the source and its rule
        let only = without(&schema, "billing", &found, Chosen::default());
        assert_eq!(names(&only, "/infrastructure/sources"), ["shop"]);
        assert_eq!(
            only["infrastructure"]["stages"][0]["sources"],
            json!([{ "name": "shop" }])
        );
        for same in [
            "/domain",
            "/application",
            "/infrastructure/views",
            "/infrastructure/mappings",
        ] {
            assert_eq!(only.pointer(same), schema.pointer(same));
        }
        let all = Chosen {
            views: true,
            projects: true,
            entities: true,
            mapping: true,
        };
        let after = without(&schema, "billing", &found, all);
        assert_eq!(names(&after, "/domain/entities"), ["Orders", "Base", "Memos"]);
        assert_eq!(names(&after, "/domain/entities/0/relations"), ["parent"]);
        assert_eq!(names(&after, "/infrastructure/mappings"), ["shop"]);
        assert_eq!(names(&after, "/infrastructure/views"), ["default", "all"]);
        assert_eq!(names(&after, "/infrastructure/views/1/roles"), ["seller"]);
        assert_eq!(names(&after, "/infrastructure/views/1/roles/0/entities"), ["Orders"]);
        assert_eq!(names(&after, "/application/projects"), ["Mixed", "Shop"]);
    }
}
