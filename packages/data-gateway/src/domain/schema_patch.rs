//! One change of one element of a schema (orig: `domain/admin/schemaPatch.ts` of @lambdaorm/data-gateway-node): what a
//! form of the IDE, or `dgw schema set|add|remove|rename`, sends instead of the whole file, so that two people who
//! change different elements don't collide.
//!
//! `at` names the element by names, not positions: `["domain", "entities", "Products", "properties", "price"]` is the
//! property price of the entity Products. A segment after a list is the name of an item of it.

use serde::Deserialize;
use serde_json::{Map, Value};

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct SchemaPatch {
    /// set, add, remove or rename
    pub op: String,
    pub at: Vec<String>,
    /// set: the element as it will be; add: the new item (with its name)
    pub value: Option<Value>,
    /// rename: the new name
    pub to: Option<String>,
    /// the element as it was read (set, remove, rename): another value now, and nothing is changed
    pub expected: Option<Value>,
}

#[derive(Debug, PartialEq)]
pub enum PatchError {
    Invalid(String),
    NotFound(String),
    /// the element changed since it was read: what it is now
    Conflict(String, Value),
}

/// The schema with the change, and what pointed to the element (a remove leaves them pointing to nothing; a rename
/// renamed them too)
#[derive(Debug)]
pub struct Patched {
    pub schema: Value,
    pub references: Vec<String>,
}

fn where_(at: &[String]) -> String {
    at.join("/")
}

/// The element at a path of names
pub fn element_at<'a>(schema: &'a Value, at: &[String]) -> Option<&'a Value> {
    let mut current = schema;
    for segment in at {
        current = match current {
            Value::Array(list) => list
                .iter()
                .find(|item| item.get("name").and_then(Value::as_str) == Some(segment))?,
            Value::Object(map) => map.get(segment)?,
            _ => return None,
        };
    }
    Some(current)
}

fn element_at_mut<'a>(schema: &'a mut Value, at: &[String]) -> Option<&'a mut Value> {
    let mut current = schema;
    for segment in at {
        current = match current {
            Value::Array(list) => list
                .iter_mut()
                .find(|item| item.get("name").and_then(Value::as_str) == Some(segment))?,
            Value::Object(map) => map.get_mut(segment)?,
            _ => return None,
        };
    }
    Some(current)
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value
        .get(key)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

fn name(value: &Value) -> &str {
    value.get("name").and_then(Value::as_str).unwrap_or_default()
}

fn entities(schema: &Value) -> &[Value] {
    schema.get("domain").map(|d| list(d, "entities")).unwrap_or(&[])
}

fn infrastructure<'a>(schema: &'a Value, key: &str) -> &'a [Value] {
    schema.get("infrastructure").map(|i| list(i, key)).unwrap_or(&[])
}

/// A field or a list of fields (primaryKey: id, or [id, line])
fn fields_of(value: Option<&Value>) -> Vec<&str> {
    match value {
        Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).collect(),
        Some(Value::String(s)) => vec![s.as_str()],
        _ => vec![],
    }
}

fn str_of<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

/// Who uses an element: what a remove leaves pointing to nothing, and what a rename changes
pub fn references_of(schema: &Value, at: &[String]) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let seg = |i: usize| at.get(i).map(String::as_str).unwrap_or_default();
    let (section, collection, element, sub, sub_name) = (seg(0), seg(1), seg(2), seg(3), seg(4));
    if section == "domain" && collection == "entities" && at.len() == 3 {
        for e in entities(schema) {
            if str_of(e, "extends") == Some(element) {
                found.push(format!("domain/entities/{}/extends", name(e)));
            }
            for r in list(e, "relations") {
                if str_of(r, "entity") == Some(element) && name(e) != element {
                    found.push(format!("domain/entities/{}/relations/{}", name(e), name(r)));
                }
            }
        }
        for kind in ["mappings", "views"] {
            for m in infrastructure(schema, kind) {
                if list(m, "entities").iter().any(|e| name(e) == element) {
                    found.push(format!("infrastructure/{kind}/{}/entities/{element}", name(m)));
                }
            }
        }
        for v in infrastructure(schema, "views") {
            for r in list(v, "roles") {
                if list(r, "entities").iter().any(|e| name(e) == element) {
                    found.push(format!(
                        "infrastructure/views/{}/roles/{}/entities/{element}",
                        name(v),
                        name(r)
                    ));
                }
            }
        }
    }
    if section == "domain" && collection == "entities" && sub == "properties" && at.len() == 5 {
        if let Some(owner) = entities(schema).iter().find(|e| name(e) == element) {
            for key in ["primaryKey", "uniqueKey"] {
                if fields_of(owner.get(key)).contains(&sub_name) {
                    found.push(format!("domain/entities/{element}/{key}"));
                }
            }
            for i in list(owner, "indexes") {
                if fields_of(i.get("fields")).contains(&sub_name) {
                    found.push(format!("domain/entities/{element}/indexes/{}", name(i)));
                }
            }
            for r in list(owner, "relations") {
                if fields_of(r.get("from")).contains(&sub_name) {
                    found.push(format!("domain/entities/{element}/relations/{}", name(r)));
                }
            }
        }
        for e in entities(schema) {
            for r in list(e, "relations") {
                if str_of(r, "entity") == Some(element) && fields_of(r.get("to")).contains(&sub_name) {
                    found.push(format!("domain/entities/{}/relations/{}", name(e), name(r)));
                }
            }
        }
        for v in infrastructure(schema, "views") {
            let says = |of: &Value| {
                list(of, "entities")
                    .iter()
                    .any(|e| name(e) == element && list(e, "properties").iter().any(|p| name(p) == sub_name))
            };
            let mut places = Vec::new();
            if says(v) {
                places.push(format!("infrastructure/views/{}", name(v)));
            }
            for r in list(v, "roles").iter().filter(|r| says(r)) {
                places.push(format!("infrastructure/views/{}/roles/{}", name(v), name(r)));
            }
            found.extend(
                places
                    .into_iter()
                    .map(|p| format!("{p}/entities/{element}/properties/{sub_name}")),
            );
        }
        for m in infrastructure(schema, "mappings") {
            for e in list(m, "entities") {
                if name(e) == element && list(e, "properties").iter().any(|p| name(p) == sub_name) {
                    found.push(format!(
                        "infrastructure/mappings/{}/entities/{element}/properties/{sub_name}",
                        name(m)
                    ));
                }
            }
        }
    }
    if section == "domain" && collection == "enums" && at.len() == 3 {
        for e in entities(schema) {
            for p in list(e, "properties") {
                if str_of(p, "enum") == Some(element) {
                    found.push(format!("domain/entities/{}/properties/{}", name(e), name(p)));
                }
            }
        }
    }
    if section == "infrastructure" && collection == "sources" && at.len() == 3 {
        for s in infrastructure(schema, "stages") {
            if list(s, "sources").iter().any(|x| name(x) == element) {
                found.push(format!("infrastructure/stages/{}", name(s)));
            }
        }
    }
    if section == "infrastructure" && collection == "mappings" && at.len() == 3 {
        for s in infrastructure(schema, "sources") {
            if str_of(s, "mapping") == Some(element) {
                found.push(format!("infrastructure/sources/{}", name(s)));
            }
        }
        for m in infrastructure(schema, "mappings") {
            if str_of(m, "extends") == Some(element) {
                found.push(format!("infrastructure/mappings/{}", name(m)));
            }
        }
    }
    // a role of a view: the roles of the same view that extend it
    if section == "infrastructure"
        && collection == "views"
        && sub == "roles"
        && at.len() == 5
        && let Some(view) = infrastructure(schema, "views").iter().find(|v| name(v) == element)
    {
        for r in list(view, "roles") {
            if str_of(r, "extends") == Some(sub_name) {
                found.push(format!("infrastructure/views/{element}/roles/{}", name(r)));
            }
        }
    }
    let mut unique = Vec::new();
    for f in found {
        if !unique.contains(&f) {
            unique.push(f);
        }
    }
    unique
}

/// Each item of schema[path…] (lists of named items, or a map)
fn each_mut<'a>(value: &'a mut Value, path: &[&str]) -> Vec<&'a mut Value> {
    let Some((first, rest)) = path.split_first() else {
        return vec![value];
    };
    match value.get_mut(*first) {
        Some(Value::Array(list)) => list.iter_mut().flat_map(|item| each_mut(item, rest)).collect(),
        Some(other) if rest.is_empty() => vec![other],
        Some(other) => each_mut(other, rest),
        None => vec![],
    }
}

fn rename_field(value: &mut Value, from: &str, to: &str) {
    match value {
        Value::String(s) if s == from => *s = to.to_owned(),
        Value::Array(list) => {
            for v in list {
                rename_field(v, from, to);
            }
        }
        _ => {}
    }
}

fn set_if(value: &mut Value, key: &str, from: &str, to: &str) {
    if let Some(v) = value.get_mut(key)
        && v.as_str() == Some(from)
    {
        *v = Value::from(to);
    }
}

/// What a view and each of its roles say of the entities
const VIEW_ENTITIES: [&[&str]; 2] = [
    &["infrastructure", "views", "entities"],
    &["infrastructure", "views", "roles", "entities"],
];

/// A rename and what points to the element, renamed too
fn rename_references(schema: &mut Value, at: &[String], to: &str) {
    let seg = |i: usize| at.get(i).cloned().unwrap_or_default();
    let (section, collection, element, sub, sub_name) = (seg(0), seg(1), seg(2), seg(3), seg(4));
    let (section, collection, sub) = (section.as_str(), collection.as_str(), sub.as_str());
    if section == "domain" && collection == "entities" && at.len() == 3 {
        for e in each_mut(schema, &["domain", "entities"]) {
            set_if(e, "extends", &element, to);
            for r in each_mut(e, &["relations"]) {
                set_if(r, "entity", &element, to);
            }
        }
        for e in each_mut(schema, &["infrastructure", "mappings", "entities"]) {
            set_if(e, "name", &element, to);
        }
        for path in VIEW_ENTITIES {
            for e in each_mut(schema, path) {
                set_if(e, "name", &element, to);
            }
        }
    }
    if section == "domain" && collection == "entities" && sub == "properties" && at.len() == 5 {
        for e in each_mut(schema, &["domain", "entities"]) {
            if name(e) == element {
                for key in ["primaryKey", "uniqueKey"] {
                    if let Some(v) = e.get_mut(key) {
                        rename_field(v, &sub_name, to);
                    }
                }
                for i in each_mut(e, &["indexes"]) {
                    if let Some(v) = i.get_mut("fields") {
                        rename_field(v, &sub_name, to);
                    }
                }
                for r in each_mut(e, &["relations"]) {
                    if let Some(v) = r.get_mut("from") {
                        rename_field(v, &sub_name, to);
                    }
                }
            }
            for r in each_mut(e, &["relations"]) {
                if str_of(r, "entity") == Some(element.as_str())
                    && let Some(v) = r.get_mut("to")
                {
                    rename_field(v, &sub_name, to);
                }
            }
        }
        for path in [
            VIEW_ENTITIES[0],
            VIEW_ENTITIES[1],
            &["infrastructure", "mappings", "entities"],
        ] {
            for e in each_mut(schema, path) {
                if name(e) == element {
                    for p in each_mut(e, &["properties"]) {
                        set_if(p, "name", &sub_name, to);
                    }
                }
            }
        }
    }
    if section == "domain" && collection == "entities" && sub == "relations" && at.len() == 5 {
        // the relation of the other side names this one as its target
        let other = entities(schema)
            .iter()
            .find(|e| name(e) == element)
            .and_then(|e| list(e, "relations").iter().find(|r| name(r) == sub_name))
            .and_then(|r| str_of(r, "entity"))
            .map(str::to_owned);
        if let Some(other) = other {
            for e in each_mut(schema, &["domain", "entities"]) {
                if name(e) == other {
                    for r in each_mut(e, &["relations"]) {
                        if str_of(r, "entity") == Some(element.as_str()) {
                            set_if(r, "target", &sub_name, to);
                        }
                    }
                }
            }
        }
    }
    if section == "domain" && collection == "enums" && at.len() == 3 {
        for p in each_mut(schema, &["domain", "entities", "properties"]) {
            set_if(p, "enum", &element, to);
        }
    }
    if section == "infrastructure" && collection == "sources" && at.len() == 3 {
        for x in each_mut(schema, &["infrastructure", "stages", "sources"]) {
            set_if(x, "name", &element, to);
        }
    }
    if section == "infrastructure" && collection == "mappings" && at.len() == 3 {
        for s in each_mut(schema, &["infrastructure", "sources"]) {
            set_if(s, "mapping", &element, to);
        }
        for m in each_mut(schema, &["infrastructure", "mappings"]) {
            set_if(m, "extends", &element, to);
        }
    }
    if section == "infrastructure" && collection == "views" && sub == "roles" && at.len() == 5 {
        for v in each_mut(schema, &["infrastructure", "views"]) {
            if name(v) == element {
                for r in each_mut(v, &["roles"]) {
                    set_if(r, "extends", &sub_name, to);
                }
            }
        }
    }
}

/// The parent of an element, and the last segment of its path
fn parent_mut<'a>(schema: &'a mut Value, at: &'a [String]) -> Option<(&'a mut Value, &'a String)> {
    let (last, owner) = at.split_last()?;
    Some((element_at_mut(schema, owner)?, last))
}

/// The schema with one change (the one given is not changed). Problems: an element that is not there, one that changed
/// since it was read (with what there is now), a name taken.
pub fn apply_patch(schema: &Value, patch: &SchemaPatch) -> Result<Patched, PatchError> {
    if !["set", "add", "remove", "rename"].contains(&patch.op.as_str()) {
        return Err(PatchError::Invalid("op is set, add, remove or rename".into()));
    }
    if patch.at.is_empty() || patch.at.iter().any(String::is_empty) {
        return Err(PatchError::Invalid(
            "at is the path of names of the element ([\"domain\", \"entities\", \"Products\"])".into(),
        ));
    }
    let mut copy = if schema.is_object() {
        schema.clone()
    } else {
        Value::Object(Map::new())
    };
    let at = &patch.at;
    if patch.op == "add" {
        let value = patch.value.clone().unwrap_or(Value::Null);
        let new_name = value
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or_default()
            .to_owned();
        if !value.is_object() || new_name.is_empty() {
            return Err(PatchError::Invalid("the new item has a name".into()));
        }
        // the list doesn't exist yet (or is null): created in its owner (domain.enums, an entity's indexes…)
        if element_at(&copy, at).is_none_or(Value::is_null) {
            let (owner, key) = parent_mut(&mut copy, at)
                .ok_or_else(|| PatchError::NotFound(format!("{} is not in the schema", where_(&at[..at.len() - 1]))))?;
            let Value::Object(owner) = owner else {
                return Err(PatchError::NotFound(format!(
                    "{} is not in the schema",
                    where_(&at[..at.len() - 1])
                )));
            };
            owner.insert(key.clone(), Value::Array(vec![]));
        }
        let Some(Value::Array(list)) = element_at_mut(&mut copy, at) else {
            return Err(PatchError::Invalid(format!("{} is not a list", where_(at))));
        };
        if list.iter().any(|item| name(item) == new_name) {
            return Err(PatchError::Invalid(format!(
                "{} already has \"{new_name}\"",
                where_(at)
            )));
        }
        list.push(value);
        return Ok(Patched {
            schema: copy,
            references: vec![],
        });
    }
    let found = element_at(&copy, at).cloned();
    // a section the file doesn't have yet (application:): created in its owner
    let creatable = found.is_none()
        && patch.op == "set"
        && (at.len() == 1 || element_at(&copy, &at[..at.len() - 1]).is_some_and(Value::is_object));
    if found.is_none() && !creatable {
        return Err(PatchError::NotFound(format!("{} is not in the schema", where_(at))));
    }
    if let Some(expected) = &patch.expected
        && found.as_ref() != Some(expected)
    {
        return Err(PatchError::Conflict(
            format!("{} changed since it was read", where_(at)),
            found.unwrap_or(Value::Null),
        ));
    }
    let named = at.len() > 1 && element_at(&copy, &at[..at.len() - 1]).is_some_and(Value::is_array);
    let last = at[at.len() - 1].clone();
    match patch.op.as_str() {
        "set" => {
            let value = patch.value.clone().unwrap_or(Value::Null);
            if named && value.get("name").and_then(Value::as_str) != Some(last.as_str()) {
                return Err(PatchError::Invalid(
                    "set keeps the name of the element: to change it, rename".into(),
                ));
            }
            match (parent_mut(&mut copy, at), at.len()) {
                (Some((Value::Array(list), _)), _) => {
                    if let Some(item) = list.iter_mut().find(|i| name(i) == last) {
                        *item = value;
                    }
                }
                (Some((Value::Object(map), key)), _) => {
                    map.insert(key.clone(), value);
                }
                _ => return Err(PatchError::NotFound(format!("{} is not in the schema", where_(at)))),
            }
            Ok(Patched {
                schema: copy,
                references: vec![],
            })
        }
        "remove" => {
            let references = references_of(&copy, at);
            match parent_mut(&mut copy, at) {
                Some((Value::Array(list), _)) => list.retain(|i| name(i) != last),
                Some((Value::Object(map), key)) => {
                    map.shift_remove(key);
                }
                _ => return Err(PatchError::NotFound(format!("{} is not in the schema", where_(at)))),
            }
            Ok(Patched {
                schema: copy,
                references,
            })
        }
        _ => {
            if !named {
                return Err(PatchError::Invalid(
                    "only a named element (an entity, a property, a source…) is renamed".into(),
                ));
            }
            let to = patch.to.as_deref().map(str::trim).unwrap_or_default();
            if to.is_empty() {
                return Err(PatchError::Invalid("to is the new name".into()));
            }
            if let Some(Value::Array(list)) = element_at(&copy, &at[..at.len() - 1])
                && list.iter().any(|i| name(i) == to)
            {
                return Err(PatchError::Invalid(format!("\"{to}\" is taken")));
            }
            let references = references_of(&copy, at);
            rename_references(&mut copy, at, to);
            if let Some(element) = element_at_mut(&mut copy, at) {
                element["name"] = Value::from(to);
            }
            Ok(Patched {
                schema: copy,
                references,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn schema() -> Value {
        json!({
            "domain": {
                "entities": [
                    { "name": "Products", "primaryKey": ["id"], "properties": [{ "name": "id" }, { "name": "category" }],
                      "relations": [{ "name": "category", "from": "category", "entity": "Categories", "to": "id", "target": "products" }] },
                    { "name": "Categories", "primaryKey": ["id"], "properties": [{ "name": "id" }],
                      "relations": [{ "name": "products", "from": "id", "entity": "Products", "to": "category", "target": "category" }] }
                ]
            },
            "infrastructure": { "mappings": [{ "name": "default", "entities": [{ "name": "Products", "mapping": "PRODUCTS" }] }] }
        })
    }

    fn patch(op: &str, at: &[&str]) -> SchemaPatch {
        SchemaPatch {
            op: op.into(),
            at: at.iter().map(|s| s.to_string()).collect(),
            ..SchemaPatch::default()
        }
    }

    #[test]
    fn rename_with_its_references() {
        let p = SchemaPatch {
            to: Some("Items".into()),
            ..patch("rename", &["domain", "entities", "Products"])
        };
        let out = apply_patch(&schema(), &p).unwrap();
        assert_eq!(
            out.references,
            [
                "domain/entities/Categories/relations/products",
                "infrastructure/mappings/default/entities/Products"
            ]
        );
        assert_eq!(out.schema["domain"]["entities"][0]["name"], "Items");
        assert_eq!(out.schema["domain"]["entities"][1]["relations"][0]["entity"], "Items");
        assert_eq!(
            out.schema["infrastructure"]["mappings"][0]["entities"][0]["name"],
            "Items"
        );
        let p = SchemaPatch {
            to: Some("categoryId".into()),
            ..patch("rename", &["domain", "entities", "Products", "properties", "category"])
        };
        let out = apply_patch(&schema(), &p).unwrap();
        assert_eq!(
            out.schema["domain"]["entities"][0]["relations"][0]["from"],
            "categoryId"
        );
        assert_eq!(out.schema["domain"]["entities"][1]["relations"][0]["to"], "categoryId");
        let p = SchemaPatch {
            to: Some("kind".into()),
            ..patch("rename", &["domain", "entities", "Products", "relations", "category"])
        };
        let out = apply_patch(&schema(), &p).unwrap();
        assert_eq!(out.schema["domain"]["entities"][1]["relations"][0]["target"], "kind");
        let p = SchemaPatch {
            to: Some("Categories".into()),
            ..patch("rename", &["domain", "entities", "Products"])
        };
        assert_eq!(
            apply_patch(&schema(), &p).unwrap_err(),
            PatchError::Invalid("\"Categories\" is taken".into())
        );
    }

    #[test]
    fn a_rename_in_the_views_and_their_roles() {
        let mut schema = schema();
        let entities = json!([{ "name": "Products", "properties": [{ "name": "category", "exclude": true }] }]);
        schema["infrastructure"]["views"] =
            json!([{ "name": "crm", "entities": entities, "roles": [{ "name": "reader", "entities": entities }] }]);
        let entity = ["domain", "entities", "Products"];
        let property = ["domain", "entities", "Products", "properties", "category"];
        for (at, to, read) in [
            (&entity[..], "Items", "/name"),
            (&property[..], "kind", "/properties/0/name"),
        ] {
            let p = SchemaPatch {
                to: Some(to.into()),
                ..patch("rename", at)
            };
            let out = apply_patch(&schema, &p).unwrap();
            let view = &out.schema["infrastructure"]["views"][0];
            for of in [view, &view["roles"][0]] {
                assert_eq!(of["entities"][0].pointer(read).unwrap(), to);
            }
            for place in [
                "infrastructure/views/crm/entities/",
                "infrastructure/views/crm/roles/reader/",
            ] {
                assert!(
                    out.references.iter().any(|r| r.starts_with(place)),
                    "{place} {:?}",
                    out.references
                );
            }
        }
    }

    #[test]
    fn set_add_remove() {
        let p = SchemaPatch {
            value: Some(json!({ "name": "price", "type": "decimal" })),
            ..patch("add", &["domain", "entities", "Products", "properties"])
        };
        let out = apply_patch(&schema(), &p).unwrap();
        assert_eq!(out.schema["domain"]["entities"][0]["properties"][2]["name"], "price");
        assert!(apply_patch(&out.schema, &p).is_err());
        // a list that is not there yet
        let p = SchemaPatch {
            value: Some(json!({ "name": "Color", "values": [] })),
            ..patch("add", &["domain", "enums"])
        };
        assert_eq!(
            apply_patch(&schema(), &p).unwrap().schema["domain"]["enums"][0]["name"],
            "Color"
        );
        // a section that is not there yet
        let p = SchemaPatch {
            value: Some(json!({ "listeners": [] })),
            ..patch("set", &["application"])
        };
        assert_eq!(
            apply_patch(&schema(), &p).unwrap().schema["application"],
            json!({ "listeners": [] })
        );
        let p = SchemaPatch {
            value: Some(json!({ "name": "other" })),
            ..patch("set", &["domain", "entities", "Products"])
        };
        assert!(matches!(apply_patch(&schema(), &p), Err(PatchError::Invalid(_))));
        let out = apply_patch(&schema(), &patch("remove", &["domain", "entities", "Categories"])).unwrap();
        assert_eq!(out.references, ["domain/entities/Products/relations/category"]);
        assert_eq!(out.schema["domain"]["entities"].as_array().unwrap().len(), 1);
        let out = apply_patch(&schema(), &patch("remove", &["infrastructure", "mappings"])).unwrap();
        assert!(out.schema["infrastructure"].get("mappings").is_none());
        assert!(matches!(
            apply_patch(&schema(), &patch("remove", &["domain", "entities", "Nope"])),
            Err(PatchError::NotFound(_))
        ));
    }

    #[test]
    fn expected_is_what_it_was() {
        let at = ["domain", "entities", "Products", "properties", "id"];
        let p = SchemaPatch {
            expected: Some(json!({ "name": "id", "type": "integer" })),
            value: Some(json!({ "name": "id", "type": "string" })),
            ..patch("set", &at)
        };
        match apply_patch(&schema(), &p) {
            Err(PatchError::Conflict(_, current)) => assert_eq!(current, json!({ "name": "id" })),
            other => panic!("{other:?}"),
        }
        let p = SchemaPatch {
            expected: Some(json!({ "name": "id" })),
            ..p
        };
        assert!(apply_patch(&schema(), &p).is_ok());
    }
}
