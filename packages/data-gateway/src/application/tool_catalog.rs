//! Every tool of the two MCP servers of the gateway (a schema's and management's) with the permissions that show it,
//! for GET /admin/access: the IDE lists them on its page of permissions (Administration › Security › Authorization ›
//! Permissions), so that whoever gives a role to an agent sees which tools it will have.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use super::admin_mcp::{admin_tools, tool_permissions};
use super::mcp::{schema_tool_requires, schema_tools};
use super::work_tools::tools as work_tools;
use crate::domain::auth::{DATA_PERMISSIONS, GATEWAY_ACTIONS, SECTION_PERMISSIONS};

/// The tools: { name, server (schema | management), title, permissions (any of them shows it; none: every
/// credential), writes, requires (what the configuration must say too) }
pub fn tools() -> Vec<Value> {
    let mut out = Vec::new();
    for (name, title, permissions, writes) in schema_tools() {
        out.push(json!({ "name": name, "server": "schema", "title": title, "permissions": permissions, "writes": writes, "requires": schema_tool_requires(name) }));
    }
    out.push(json!({
        "name": "query_<project>__<name>", "server": "schema", "title": "A named query of the projects",
        "permissions": ["read", "write"], "writes": false,
        "requires": ["a query in application.projects (read for one that reads, write for one that writes)"]
    }));
    for t in work_tools() {
        let requires: Vec<&str> = if t.writes { vec!["mcp.workWrites"] } else { vec![] };
        out.push(json!({ "name": t.name, "server": "schema", "title": t.title, "permissions": t.permissions, "writes": t.writes, "requires": requires }));
    }
    for (name, title, writes) in admin_tools() {
        let mut requires = vec!["management"];
        if writes {
            requires.push("mcp.adminWrites");
        }
        out.push(json!({ "name": name, "server": "management", "title": title, "permissions": tool_permissions(name), "writes": writes, "requires": requires }));
    }
    out
}

/// By permission, the tools it shows (`*`: the ones every credential has)
pub fn by_permission(tools: &[Value]) -> BTreeMap<String, Vec<String>> {
    let mut out: BTreeMap<String, Vec<String>> = DATA_PERMISSIONS
        .iter()
        .chain(SECTION_PERMISSIONS)
        .chain(&["workbench.write", "ddl", "approve", "destructive"])
        .chain(GATEWAY_ACTIONS)
        .map(|p| ((*p).to_owned(), Vec::new()))
        .collect();
    for tool in tools {
        let name = tool["name"].as_str().unwrap_or_default().to_owned();
        let permissions: Vec<&str> = tool["permissions"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        if permissions.is_empty() {
            out.entry("*".to_owned()).or_default().push(name);
        } else {
            for p in permissions {
                out.entry(p.to_owned()).or_default().push(name.clone());
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_is_in_the_catalog() {
        let all = tools();
        let names: Vec<&str> = all.iter().filter_map(|t| t["name"].as_str()).collect();
        for name in [
            "orm_execute",
            "schema_describe",
            "workbench_save",
            "model_patch",
            "docs_search",
            "admin_schema_patch",
            "admin_command_run",
        ] {
            assert!(names.contains(&name), "{name}");
        }
        let by = by_permission(&all);
        assert!(by["workbench.write"].contains(&"workbench_save".to_owned()));
        assert!(by["read"].contains(&"orm_execute".to_owned()));
        assert!(by["write"].contains(&"orm_execute".to_owned()));
        assert!(by["*"].contains(&"docs_search".to_owned()));
        assert!(by["ddl"].contains(&"command_preview".to_owned()));
        assert!(by.contains_key("approve"), "every permission, also one without tools");
        let patch = all.iter().find(|t| t["name"] == "admin_schema_patch").unwrap();
        assert_eq!(patch["requires"], json!(["management", "mcp.adminWrites"]));
    }
}
