//! The Rust client of the λORM Data Gateway: one API, five transports. The scheme of the connection string chooses
//! REST (`http://`, `https://`), JSON-RPC over WebSocket (`ws://`, `wss://`), MCP Streamable HTTP (`mcp+http://`), MCP
//! HTTP+SSE (`mcp+sse://`) or MCP over WebSocket (`mcp+ws://`); the same query gives the same result, and the same
//! error the same code, whichever you use.
//!
//! ```no_run
//! use lambdaorm_gateway::{Client, ErrorCode, Options};
//! use serde::Deserialize;
//! use serde_json::json;
//!
//! #[derive(Deserialize)]
//! struct Product {
//!     name: String,
//!     price: f64,
//! }
//!
//! # async fn run() -> lambdaorm_gateway::Result<()> {
//! let gw = Client::connect("http://localhost:8080/northwind", Options::new().api_key("reader-demo-key")).await?;
//! let products: Vec<Product> = gw
//!     .execute_as(
//!         "Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
//!         json!({ "minPrice": 50 }),
//!         None,
//!     )
//!     .await?;
//! match gw.execute("Categories.insert()", json!({ "name": "Beverages" }), None).await {
//!     Err(e) if e.is(ErrorCode::Unique) => println!("it is there already"),
//!     other => println!("{other:?}"),
//! }
//! gw.close().await;
//! # Ok(())
//! # }
//! ```
//!
//! Every operation that fails returns an [`Error`]; branch on its [`ErrorCode`].

// the fields of Error are public, to match on them: it is not boxed
#![allow(clippy::result_large_err)]

pub mod admin;
mod client;
mod connection;
mod error;
mod operations;
mod repository;
mod stream;
mod transaction;
mod transport;
pub mod typed;

pub use client::{
    events, is_approval_pending, Approval, ApprovalPending, Client, DescribedEntities, DomainSearch, Event, FileOperations, FileProperty,
    FileUpload, FileUploadRequest, FileUrl, GeneralOperations, Health, NamedQuery, Object, Off, Pong, QueryOptions, SchemaOperations,
    SchemaState, ScriptOptions, Source, StageOperations, SubscribeTarget, Subscription, VersionInfo, Whoami,
};
#[cfg(feature = "opentelemetry")]
pub use connection::active_traceparent;
pub use connection::{Options, TokenFn, TokenFuture, TraceparentFn, Transport, DEFAULT_TIMEOUT};
pub use error::{Error, ErrorCode, Result, Suggestion};
pub use repository::{Query, Repository, RepositoryOptions};
pub use stream::RowStream;
pub use transaction::{Transaction, TransactionOptions};

/// The version of this client.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
