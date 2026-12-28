//! What the gateway is, without I/O: its configuration, who calls and what it may do, its errors.

pub mod access;
pub mod agents;
pub mod auth;
pub mod capabilities;
pub mod config;
pub mod error;
pub mod files;
pub mod jwt_config;
pub mod line_diff;
pub mod schema_patch;
pub mod settings;
pub mod source_removal;
pub mod trace;
