//! The λORM Data Gateway on the Rust port of λORM (`lambdaorm`): the same configuration and the same transports
//! (REST, WebSocket, MCP, management) as `@lambdaorm/data-gateway-node`, so the data-gateway-ide and the clients connect to
//! either image.

// a GatewayError carries what the answer says (name, message, details): the error path is cold, not worth a Box
#![allow(clippy::result_large_err)]

pub mod application;
pub mod domain;
pub mod infrastructure;
