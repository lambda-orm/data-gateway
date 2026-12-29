//! The roles and the users of the AI agents that every gateway has (docs/AI_MCP_TOOL_WORK.md §10): five roles of a
//! schema (`<schema>.agents.<role>`: what each kind of agent may do besides reading), a role of the administration
//! (`agent_admin`) and one user per role (`agent-<role>`, `agent-admin`), without a key unless the environment gives
//! it one (`DATA_GATEWAY_AGENT_<ROLE>_KEY`) or someone creates it in the IDE.
//!
//! What each role reads is λORM's: the view `agents` of the lambdaORM.yaml (`agents_view`), every entity read only and
//! the personal data masked (`pii: mask`). A new workspace is born with it; to an existing schema it is added with
//! `model_agents_view` or from the IDE. The configuration overrides a role or a user by naming it, and turns them off
//! with `authorization.agents: false` (the users) or `orm.schemas[].authorization.agents: false` (the roles of that
//! schema).

use serde_json::{Value, json};

use super::config::RoleConfig;

/// The view of λORM the roles of the agents are of
pub const AGENTS_VIEW: &str = "agents";
/// The role of the administration of the user agent-admin
pub const AGENT_ADMIN_ROLE: &str = "agent_admin";
/// The user that does everything
pub const AGENT_ADMIN_USER: &str = "agent-admin";

/// A kind of agent: its role (in the view agents), what it is for and what it may do besides reading
pub struct AgentRole {
    pub name: &'static str,
    pub description: &'static str,
    pub stages: &'static [&'static str],
    pub actions: &'static [&'static str],
    pub max_rows: u64,
}

pub const AGENT_ROLES: &[AgentRole] = &[
    AgentRole {
        name: "security",
        description: "Configures the views and their roles and protects the personal data (pii); doesn't touch the databases",
        stages: &["default"],
        actions: &[
            "config.read",
            "domain.write",
            "infrastructure.write",
            "metadata.read",
            "workbench.write",
        ],
        max_rows: 1000,
    },
    AgentRole {
        name: "modeler",
        description: "Models the domain, mappings, sources and stages and takes them to the databases (push, pull) with a preview; never what loses data",
        stages: &["*"],
        actions: &[
            "config.write",
            "domain.write",
            "infrastructure.write",
            "application.read",
            "sourceCode.write",
            "metadata.read",
            "ddl",
            "workbench.write",
            "script",
            "transaction",
        ],
        max_rows: 1000,
    },
    AgentRole {
        name: "developer",
        description: "Works in the workbench and the projects: queries, scripts, diagrams, functions",
        stages: &["default"],
        actions: &[
            "config.read",
            "application.write",
            "sourceCode.read",
            "metadata.read",
            "workbench.write",
            "script",
            "transaction",
        ],
        max_rows: 1000,
    },
    AgentRole {
        name: "performance",
        description: "Measures queries and tunes indexes, mappings and sources (push included)",
        stages: &["*"],
        actions: &[
            "config.read",
            "domain.write",
            "infrastructure.write",
            "metadata.read",
            "ddl",
            "workbench.write",
            "script",
            "transaction",
            "state.read",
        ],
        max_rows: 10000,
    },
    AgentRole {
        name: "analyst",
        description: "Queries the data, the personal data masked",
        stages: &["default"],
        actions: &["script"],
        max_rows: 5000,
    },
];

impl AgentRole {
    /// `agents.<role>`: its name in a schema
    pub fn local(&self) -> String {
        format!("{AGENTS_VIEW}.{}", self.name)
    }

    pub fn user(&self) -> String {
        format!("agent-{}", self.name)
    }

    /// The variable of the environment with the key of its user
    pub fn key_variable(&self) -> String {
        format!("DATA_GATEWAY_AGENT_{}_KEY", self.name.to_uppercase())
    }

    pub fn config(&self) -> RoleConfig {
        RoleConfig {
            stages: self.stages.iter().map(|s| (*s).to_owned()).collect(),
            actions: self.actions.iter().map(|s| (*s).to_owned()).collect(),
            max_rows: Some(self.max_rows),
            ..RoleConfig::default()
        }
    }
}

/// The variable of the environment with the key of agent-admin
pub const AGENT_ADMIN_KEY_VARIABLE: &str = "DATA_GATEWAY_AGENT_ADMIN_KEY";

/// The view agents of λORM, as an item of `infrastructure.views`: every entity, the personal data masked, one role per
/// kind of agent that only reads
pub fn agents_view() -> Value {
    json!({
        "name": AGENTS_VIEW,
        "description": "What the AI agents see: every entity, the personal data masked (the properties with pii)",
        "pii": "mask",
        "entities": [{ "name": "*" }],
        "roles": AGENT_ROLES.iter().map(|r| json!({
            "name": r.name,
            "description": r.description,
            "entities": [{ "name": "*", "read": true }]
        })).collect::<Vec<_>>()
    })
}

/// The view agents as YAML, for the schema of a new workspace (under `infrastructure.views`, 2 spaces of indentation)
pub fn agents_view_yaml() -> String {
    let mut out = format!(
        "    # the AI agents (data-gateway's docs/AI_MCP_TOOL_WORK.md §10): every entity, the personal data masked (mark\n    \
         # the properties with pii); each role reads only, what else it may do is the gateway's\n    \
         - name: {AGENTS_VIEW}\n      \
         description: 'What the AI agents see: every entity, the personal data masked (the properties with pii)'\n      \
         pii: mask\n      entities:\n        - name: \"*\"\n      roles:\n"
    );
    for r in AGENT_ROLES {
        out.push_str(&format!(
            "        - name: {}\n          description: '{}'\n          entities:\n            - {{ name: \"*\", read: true }}\n",
            r.name,
            r.description.replace('\'', "''")
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_view_in_yaml_is_the_view() {
        let text = format!("views:\n{}", agents_view_yaml());
        let parsed: serde_yaml_ng::Value = serde_yaml_ng::from_str(&text).unwrap();
        let parsed: Value = serde_json::to_value(parsed).unwrap();
        assert_eq!(parsed["views"][0], agents_view());
    }

    #[test]
    fn no_role_destroys_or_approves() {
        for r in AGENT_ROLES {
            assert!(
                !r.actions.contains(&"destructive") && !r.actions.contains(&"approve"),
                "{}",
                r.name
            );
            assert_eq!(
                r.key_variable(),
                format!("DATA_GATEWAY_AGENT_{}_KEY", r.name.to_uppercase())
            );
        }
    }
}
