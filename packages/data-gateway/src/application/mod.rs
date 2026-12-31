//! What the gateway does: the schemas it serves and their operations, the authorization, the sessions of management,
//! the JSON-RPC and MCP dispatchers and the administration of the workspaces.

pub mod access;
pub mod admin;
pub mod admin_mcp;
pub mod backups;
pub mod catalog;
pub mod commands;
pub mod docs;
mod docs_pages;
pub mod domain_text;
pub mod exports;
pub mod files;
pub mod generate;
pub mod limits;
pub mod mcp;
pub mod operations;
pub mod prompts;
pub mod rows;
pub mod rpc;
pub mod schemas;
pub mod sessions;
pub mod settings;
pub mod subscriptions;
pub mod tool_catalog;
pub mod tool_examples;
pub mod tool_outputs;
pub mod transactions;
pub mod vault;
pub mod work_tools;
pub mod yaml_merge;
