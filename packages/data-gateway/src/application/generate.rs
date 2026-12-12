//! The schema a client generates (G10 of the analysis of JPA, `docs/pending/JPA/CLIENT_JAVA_JPA_ANALISYS.md`): the
//! entities of its domain and their mappings, from the annotations of the classes of a unit of JPA. The command
//! `generate` puts them in the domain of the lambdaORM.yaml and in the mapping of each source of the stage (the sources
//! it affects), and applies their DDL there: `create` is their push, `drop` their drop, `drop-and-create` both; `none`
//! only shows the SQL (the scripts of JPA), it never runs. Only the owner role of the schema (`<schema>.default.owner`)
//! runs it, whatever other actions a role has. It is added to the commands: the others don't change.

use serde_json::{Map, Value, json};

use super::schemas::{SCHEMA_FILE, ServedSchema, load_orm};
use super::yaml_merge;
use crate::domain::auth::{Principal, is_owner};
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::line_diff::line_diff;
use lambdaorm::{Orm, Query, QueryOptions};

/// What the client asks the gateway to do with the schema it generated
pub const ACTIONS: &[&str] = &["none", "create", "drop", "drop-and-create"];

/// What a preview of generate keeps to run it
pub struct Generated {
    /// the lambdaORM.yaml with the entities
    pub text: String,
    /// the entities generated: the push and the drop are of them only
    pub entities: Vec<String>,
    /// what is shown: the diff of the lambdaORM.yaml, the sentences of the push and of the drop
    pub shown: Value,
    pub action: String,
}

fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message.into())
}

/// Only the owner role of the schema; a principal without roles (`adapter: none`, a gateway without authentication)
/// has every permission of every schema
pub fn require_owner(schema: &ServedSchema, principal: &Principal) -> GatewayResult<()> {
    let Some(roles) = &principal.roles else {
        return Ok(());
    };
    let owner = roles.iter().any(|role| {
        schema
            .catalog
            .split(role)
            .is_some_and(|(path, local)| path == schema.path && is_owner(&local))
    });
    if owner {
        Ok(())
    } else {
        Err(GatewayError::new(
            403,
            "AuthorizationError",
            format!(
                "generate writes the schema \"{}\" and its databases: only its owner role ({}default.owner) runs it",
                schema.label(),
                if schema.path.is_empty() {
                    String::new()
                } else {
                    format!("{}.", schema.path)
                }
            ),
        ))
    }
}

/// The entities of a list by name: the one with the name of a given one is replaced, the others are added
fn upsert(list: &mut Vec<Value>, given: &[Value]) {
    for entity in given {
        let name = entity.get("name");
        match list.iter_mut().find(|e| e.get("name") == name) {
            Some(current) => *current = entity.clone(),
            None => list.push(entity.clone()),
        }
    }
}

fn list_at<'a>(value: &'a mut Value, path: &[&str]) -> &'a mut Vec<Value> {
    let mut at = value;
    for key in path {
        if !at.is_object() {
            *at = Value::Object(Map::new());
        }
        at = at
            .as_object_mut()
            .expect("an object")
            .entry((*key).to_owned())
            .or_insert(Value::Null);
    }
    if !at.is_array() {
        *at = Value::Array(Vec::new());
    }
    at.as_array_mut().expect("a list")
}

/// The mappings of the sources of a stage: the mapping of each source (its own, or the first of the schema)
fn mappings_of_stage(schema: &Value, stage: &str) -> GatewayResult<Vec<String>> {
    let infrastructure = &schema["infrastructure"];
    let first = infrastructure["mappings"]
        .as_array()
        .and_then(|m| m.first())
        .and_then(|m| m["name"].as_str())
        .map(str::to_owned);
    let sources: Vec<String> = infrastructure["stages"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|s| s["name"].as_str() == Some(stage))
        .and_then(|s| s["sources"].as_array())
        .map(|list| {
            list.iter()
                .filter_map(|s| s["name"].as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default();
    let mut mappings: Vec<String> = Vec::new();
    for source in &sources {
        let mapping = infrastructure["sources"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|s| s["name"].as_str() == Some(source))
            .and_then(|s| s["mapping"].as_str().map(str::to_owned))
            .or_else(|| first.clone());
        if let Some(mapping) = mapping
            && !mappings.contains(&mapping)
        {
            mappings.push(mapping);
        }
    }
    if mappings.is_empty() {
        return Err(validation(format!("the stage {stage} has no sources with a mapping")));
    }
    Ok(mappings)
}

/// The lambdaORM.yaml with the entities of the body in the domain and their mappings in the mapping of each source of
/// the stage, and the names of those entities
pub fn merged(current: &str, body: &Value, stage: &str) -> GatewayResult<(String, Value, Vec<String>)> {
    let generated = body
        .get("schema")
        .filter(|s| s.is_object())
        .ok_or_else(|| validation("schema is what was generated: { entities: [...], mappings: [...] }"))?;
    let entities: Vec<Value> = generated["entities"].as_array().cloned().unwrap_or_default();
    if entities.is_empty() {
        return Err(validation("schema.entities: no entity was generated"));
    }
    let names: Vec<String> = entities
        .iter()
        .map(|e| {
            e["name"]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| validation("an entity without name"))
        })
        .collect::<GatewayResult<_>>()?;
    let mapped: Vec<Value> = generated["mappings"].as_array().cloned().unwrap_or_default();
    let mut value: Value = serde_yaml_ng::from_str(current)
        .map_err(|e| GatewayError::internal(format!("{SCHEMA_FILE} is not YAML: {e}")))?;
    upsert(list_at(&mut value, &["domain", "entities"]), &entities);
    for mapping in mappings_of_stage(&value, stage)? {
        let mappings = list_at(&mut value, &["infrastructure", "mappings"]);
        let index = match mappings.iter().position(|m| m["name"].as_str() == Some(&mapping)) {
            Some(i) => i,
            None => {
                mappings.push(json!({ "name": mapping }));
                mappings.len() - 1
            }
        };
        upsert(list_at(&mut mappings[index], &["entities"]), &mapped);
    }
    let text = yaml_merge::merge(current, &value);
    Ok((text, value, names))
}

fn sentences(queries: &[Query]) -> Value {
    Value::Array(
        queries
            .iter()
            .map(|q| json!({ "source": q.source, "entity": q.entity, "sentence": q.sentence }))
            .collect(),
    )
}

/// What generate would do: the diff of the lambdaORM.yaml and the SQL of the push and of the drop of the entities on
/// the stage; nothing is written
pub async fn preview(orm: &Orm, current: &str, body: &Value, options: &QueryOptions) -> GatewayResult<Generated> {
    let action = body.get("action").and_then(Value::as_str).unwrap_or("none").to_owned();
    if !ACTIONS.contains(&action.as_str()) {
        return Err(validation(format!("action is one of {}", ACTIONS.join(", "))));
    }
    let stage = options.stage.clone().unwrap_or_default();
    let (text, value, entities) = merged(current, body, &stage)?;
    let schema: lambdaorm_base::Schema = serde_json::from_value(value)
        .map_err(|e| validation(format!("the schema generated is not a schema of λORM: {e}")))?;
    let scoped = QueryOptions {
        entities: Some(entities.clone()),
        ..options.clone()
    };
    let plan = orm.schema_plan(schema, &scoped).await?;
    let diff = line_diff(current, &text, 3);
    let shown = json!({
        "action": action,
        "entities": entities,
        "diff": serde_json::to_value(&diff).unwrap_or(Value::Null),
        // the scripts of JPA: the whole DDL of the entities; what running it does on the databases: push and drop
        "create": sentences(&plan.create),
        "drop": sentences(&plan.drop_all),
        "push": sentences(&plan.push),
        "dropExisting": sentences(&plan.drop),
    });
    Ok(Generated {
        text,
        entities,
        shown,
        action,
    })
}

/// Runs what its preview showed: writes the lambdaORM.yaml (if it is still the one it was made from), serves it again
/// and applies the drop and/or the push of its entities on the stage
pub async fn run(
    schema: &ServedSchema,
    options: &QueryOptions,
    action: &str,
    text: &str,
    expected: &str,
    entities: Vec<String>,
) -> GatewayResult<Value> {
    if action == "none" {
        return Err(validation(
            "generate with action none only shows its SQL: it doesn't run",
        ));
    }
    let file = schema.workspace.join(SCHEMA_FILE);
    let before = std::fs::read(&file).unwrap_or_default();
    if super::admin::version_of(&before) != expected {
        return Err(GatewayError::new(
            409,
            "PreviewRequiredError",
            format!("{SCHEMA_FILE} changed since the preview: see it again"),
        ));
    }
    std::fs::write(&file, text.as_bytes()).map_err(|e| GatewayError::internal(e.to_string()))?;
    let restore = |error: GatewayError| {
        let _ = std::fs::write(&file, &before);
        error
    };
    let orm = load_orm(&schema.workspace).await.map_err(restore)?;
    let scoped = QueryOptions {
        entities: Some(entities.clone()),
        ..options.clone()
    };
    let mut results = Vec::new();
    let ran: GatewayResult<()> =
        async {
            if action == "drop" || action == "drop-and-create" {
                results.extend(Box::pin(orm.drop(&scoped)).await?.into_iter().map(
                    |r| json!({ "description": r.description, "error": r.error.as_ref().map(ToString::to_string) }),
                ));
            }
            if action == "create" || action == "drop-and-create" {
                results.extend(Box::pin(orm.push(&scoped)).await?.into_iter().map(
                    |r| json!({ "description": r.description, "error": r.error.as_ref().map(ToString::to_string) }),
                ));
            }
            Ok(())
        }
        .await;
    let _ = orm.end().await;
    ran.map_err(restore)?;
    if let Err(error) = schema.load().await {
        let _ = std::fs::write(&file, &before);
        let _ = schema.load().await;
        return Err(error);
    }
    schema.workspace_changed("schema", &[SCHEMA_FILE.to_owned()]);
    Ok(json!({
        "file": SCHEMA_FILE,
        "version": super::admin::version_of(text.as_bytes()),
        "action": action,
        "entities": entities,
        "results": results,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const CURRENT: &str = "\
domain:
  entities:
    - name: Countries
      primaryKey: [iso3]
      properties:
        - name: iso3
infrastructure:
  mappings:
    - name: main
    - name: other
  sources:
    - name: db
      dialect: PostgreSQL
      mapping: main
    - name: db2
      dialect: PostgreSQL
      mapping: other
  stages:
    - name: default
      sources:
        - name: db
";

    #[test]
    fn the_entities_go_to_the_domain_and_to_the_mapping_of_each_source_of_the_stage() {
        let body = json!({ "schema": {
            "entities": [{ "name": "Simples", "primaryKey": ["id"], "properties": [{ "name": "id", "type": "integer" }] }],
            "mappings": [{ "name": "Simples", "mapping": "SCHEMAGENSIMPLE" }]
        }});
        let (text, value, names) = merged(CURRENT, &body, "default").unwrap();
        assert_eq!(names, ["Simples"]);
        assert_eq!(value["domain"]["entities"][1]["name"], "Simples");
        assert_eq!(
            value["infrastructure"]["mappings"][0]["entities"][0]["mapping"],
            "SCHEMAGENSIMPLE"
        );
        // the mapping of a source that is not in the stage stays as it was
        assert!(value["infrastructure"]["mappings"][1].get("entities").is_none());
        assert!(text.contains("SCHEMAGENSIMPLE") && text.contains("Countries"), "{text}");
        // again: replaced, not repeated
        let (_, again, _) = merged(&text, &body, "default").unwrap();
        assert_eq!(again["domain"]["entities"].as_array().unwrap().len(), 2);
        assert_eq!(
            again["infrastructure"]["mappings"][0]["entities"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn nothing_generated_says_so() {
        let error = merged(CURRENT, &json!({ "schema": { "entities": [] } }), "default").unwrap_err();
        assert!(error.message.contains("no entity was generated"), "{}", error.message);
    }
}
