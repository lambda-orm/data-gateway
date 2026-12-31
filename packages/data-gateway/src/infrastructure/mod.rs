//! The I/O of the gateway: its transports (axum), the authentication of requests, the discovery of the workspaces and
//! the log.

pub mod admin_mcp_streams;
pub mod auth;
pub mod connection_test;
pub mod endpoint_page;
pub mod events;
pub mod http;
pub mod identity;
pub mod jwt;
pub mod loader;
pub mod log;
pub mod mcp_http;
pub mod mcp_websocket;
pub mod outgoing;
pub mod repositories;
pub mod rows;
pub mod secret_files;
pub mod state;
pub mod telemetry;
pub mod vaults;
pub mod web;
pub mod websocket;
pub mod zip;
