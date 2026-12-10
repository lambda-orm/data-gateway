//! The λORM Data Gateway on lambdaorm (Rust): reads `DATA_GATEWAY_CONFIG_PATH` (default
//! `/config/data-gateway.config.yaml`), serves the schemas of its workspaces on its transports and stops them on
//! SIGTERM / Ctrl+C.

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

use std::process::ExitCode;
use std::sync::Arc;

use lambdaorm_data_gateway::application::admin::AdminService;
use lambdaorm_data_gateway::application::catalog::Catalog;
use lambdaorm_data_gateway::application::schemas::{Directory, ServedSchema};
use lambdaorm_data_gateway::application::sessions::SessionService;
use lambdaorm_data_gateway::domain::config::{Config, read_config};
use lambdaorm_data_gateway::infrastructure::http::HttpTransport;
use lambdaorm_data_gateway::infrastructure::loader::{SchemaDescriptor, environment, resolve, settings_of};
use lambdaorm_data_gateway::infrastructure::log;
use lambdaorm_data_gateway::infrastructure::mcp_http::McpHttpTransport;
use lambdaorm_data_gateway::infrastructure::web::{Gateway, serve};
use lambdaorm_data_gateway::infrastructure::websocket::WebSocketTransport;

const DEFAULT_CONFIG_PATH: &str = "/config/data-gateway.config.yaml";

/// The configuration and its schemas, read before the runtime starts: the variables of the workspaces go into the
/// environment of the process, which is safe only while there is one thread
fn prepare() -> Result<(Config, Vec<SchemaDescriptor>), Vec<String>> {
    let location = std::env::var("DATA_GATEWAY_CONFIG_PATH")
        .ok()
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| DEFAULT_CONFIG_PATH.into());
    let text = std::fs::read_to_string(&location).map_err(|_| {
        vec![format!(
            "configuration file not found: {location} (mount it, or set DATA_GATEWAY_CONFIG_PATH)"
        )]
    })?;
    let read = read_config(&text, &|name| std::env::var(name).ok()).map_err(|e| vec![e])?;
    log::set_level(&read.config.log_level);
    if !read.issues.is_empty() {
        return Err(read.issues);
    }
    let mut warnings = read.warnings;
    let (schemas, issues) = resolve(&read.config);
    if !issues.is_empty() {
        return Err(issues);
    }
    for (name, value) in environment(&schemas, &mut warnings) {
        if std::env::var_os(&name).is_none() {
            // SAFETY: no other thread exists yet (the runtime is built after this)
            unsafe { std::env::set_var(&name, value) };
        }
    }
    for warning in warnings {
        log::warn(&warning);
    }
    Ok((read.config, schemas))
}

fn main() -> ExitCode {
    let (config, schemas) = match prepare() {
        Ok(prepared) => prepared,
        Err(issues) => {
            for issue in issues {
                log::error(&issue);
            }
            return ExitCode::from(1);
        }
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("the tokio runtime");
    runtime.block_on(run(config, schemas))
}

async fn run(config: Config, descriptors: Vec<SchemaDescriptor>) -> ExitCode {
    let config = Arc::new(config);
    let catalog = Arc::new(Catalog::new(
        &config,
        descriptors.iter().map(|d| d.path.clone()).collect(),
    ));
    let (events, _) = tokio::sync::broadcast::channel(256);
    let schemas: Vec<Arc<ServedSchema>> = descriptors
        .iter()
        .map(|d| {
            Arc::new(ServedSchema::new(
                d.path.clone(),
                d.workspace.clone(),
                settings_of(&config, d),
                Arc::clone(&catalog),
                events.clone(),
            ))
        })
        .collect();
    let directory = Arc::new(Directory::new(schemas, events));
    log::info(&format!(
        "data-gateway-rust {} serving {} schema(s): {}",
        directory.version,
        directory.schemas.len(),
        directory
            .schemas
            .iter()
            .map(|s| s.label().to_owned())
            .collect::<Vec<_>>()
            .join(", ")
    ));
    // a schema that doesn't start is "failed": the others are served, and it says why
    for schema in &directory.schemas {
        if let Err(error) = schema.load().await {
            log::error(&format!(
                "schema \"{}\" did not start: {}",
                schema.label(),
                error.message
            ));
        }
    }
    let sessions = config
        .transports
        .management
        .as_ref()
        .map(|(_, s)| Arc::new(SessionService::new(s.clone())));
    let gateway = Arc::new(Gateway {
        config: Arc::clone(&config),
        directory: Arc::clone(&directory),
        catalog: Arc::clone(&catalog),
        admin: Arc::new(AdminService::new(
            Arc::clone(&directory),
            Arc::clone(&catalog),
            config.admin.clone(),
        )),
        sessions,
    });
    let (stop, stopped) = tokio::sync::watch::channel(false);
    let mut servers = tokio::task::JoinSet::new();
    let t = &config.transports;
    if let Some(c) = &t.http {
        let app = HttpTransport::new("http", c.clone(), Arc::clone(&gateway)).router();
        let (c, s) = (c.clone(), stopped.clone());
        servers.spawn(async move { ("http", serve("http", &c, app, s).await) });
    }
    if let Some((c, _)) = &t.management {
        let app = HttpTransport::new("management", c.clone(), Arc::clone(&gateway)).router();
        let (c, s) = (c.clone(), stopped.clone());
        servers.spawn(async move { ("management", serve("management", &c, app, s).await) });
    }
    if let Some(c) = &t.web_socket {
        let app = WebSocketTransport::new(c.clone(), Arc::clone(&gateway)).router();
        let (c, s) = (c.clone(), stopped.clone());
        servers.spawn(async move { ("webSocket", serve("webSocket", &c, app, s).await) });
    }
    if let Some(c) = &t.mcp_http {
        let app = McpHttpTransport::new(c.clone(), Arc::clone(&gateway)).router();
        let (c, s) = (c.clone(), stopped.clone());
        servers.spawn(async move { ("mcpHttp", serve("mcpHttp", &c, app, s).await) });
    }
    let mut code = ExitCode::SUCCESS;
    tokio::select! {
        () = shutdown_signal() => log::info("stopping: closing the transports and the pools"),
        Some(Ok((name, result))) = servers.join_next() => {
            if let Err(error) = result {
                log::error(&format!("{name} could not listen: {error}"));
                code = ExitCode::from(1);
            }
        }
    }
    let _ = stop.send(true);
    let drain = async { while servers.join_next().await.is_some() {} };
    let _ = tokio::time::timeout(std::time::Duration::from_secs(10), drain).await;
    for schema in &directory.schemas {
        schema.stop().await;
    }
    log::info("stopped");
    code
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {}
        () = term => {}
    }
}
