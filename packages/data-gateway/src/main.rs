//! The λORM Data Gateway on lambdaorm (Rust): reads `DATA_GATEWAY_CONFIG_PATH` (default
//! `/config/data-gateway.config.yaml`), serves the schemas of its workspaces on its transports and stops them on
//! SIGTERM / Ctrl+C.

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use lambdaorm_data_gateway::application::access::{AccessAdmin, AccessStore, MemoryAccessStore, StateDescription};
use lambdaorm_data_gateway::application::admin::UiStateStore;
use lambdaorm_data_gateway::application::admin::settings::SettingsFile;
use lambdaorm_data_gateway::application::admin::{
    AdminService, SchemaMaker, Workspaces, load_from_repository, open_vault,
};
use lambdaorm_data_gateway::application::catalog::Catalog;
use lambdaorm_data_gateway::application::commands::CommandService;
use lambdaorm_data_gateway::application::schemas::{Directory, ServedSchema};
use lambdaorm_data_gateway::application::sessions::{MemorySessionStore, SessionService, SessionStore};
use lambdaorm_data_gateway::application::settings::{Secrets, Settings, value_of};
use lambdaorm_data_gateway::domain::config::{Config, SchemaConfig, read_config};
use lambdaorm_data_gateway::infrastructure::http::HttpTransport;
use lambdaorm_data_gateway::infrastructure::loader::{SchemaDescriptor, environment, resolve, settings_of};
use lambdaorm_data_gateway::infrastructure::log;
use lambdaorm_data_gateway::infrastructure::mcp_http::McpHttpTransport;
use lambdaorm_data_gateway::infrastructure::mcp_websocket::McpWebSocketTransport;
use lambdaorm_data_gateway::infrastructure::repositories::Repositories;
use lambdaorm_data_gateway::infrastructure::secret_files::SecretFiles;
use lambdaorm_data_gateway::infrastructure::state::{
    OrmAccessStore, OrmSessionStore, OrmState, OrmUiStates, system_schema_text,
};
use lambdaorm_data_gateway::infrastructure::telemetry;
use lambdaorm_data_gateway::infrastructure::vaults::KnownVaults;
use lambdaorm_data_gateway::infrastructure::web::{Gateway, serve};
use lambdaorm_data_gateway::infrastructure::websocket::WebSocketTransport;

/// how often the secrets of the deployment are read again
const SECRETS_EVERY: std::time::Duration = std::time::Duration::from_secs(2);
const DEFAULT_CONFIG_PATH: &str = "/config/data-gateway.config.yaml";

struct Prepared {
    config: Config,
    schemas: Vec<SchemaDescriptor>,
    settings: Arc<Settings>,
    file: PathBuf,
    /// what the start from a repository did
    from: Option<serde_json::Value>,
}

/// The configuration and its schemas, read before the runtime starts: the variables of the workspaces go into the
/// environment of the process, which is safe only while there is one thread
fn prepare() -> Result<Prepared, Vec<String>> {
    let location = std::env::var("DATA_GATEWAY_CONFIG_PATH")
        .ok()
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| DEFAULT_CONFIG_PATH.into());
    // the secrets of the deployment, before the rest: they win over the environment, that can't change while it runs
    let secrets = SecretFiles::of_environment()
        .map_err(|e| vec![e])?
        .map(|files| Arc::new(files) as Arc<dyn Secrets>);
    let settings = Settings::new(secrets).with_vaults(Arc::new(KnownVaults));
    // the configuration of the repository goes to its place before it is read; this runtime starts no thread, and ends here
    let from = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| vec![e.to_string()])?
        .block_on(async {
            let file = std::path::Path::new(&location);
            // first what the others may need: the credential of the repository is a variable
            open_vault(file, &settings)
                .await
                .map_err(|e| format!("the variables: {}", e.message))?;
            load_from_repository(file, &settings, &Repositories)
                .await
                .map_err(|e| format!("the configuration of the repository: {}", e.message))
        })
        .map_err(|e| vec![e])?;
    let text = std::fs::read_to_string(&location).map_err(|_| {
        vec![format!(
            "configuration file not found: {location} (mount it, set DATA_GATEWAY_CONFIG_PATH, or start from a repository with DATA_GATEWAY_REPOSITORY_URL)"
        )]
    })?;
    let raw: serde_json::Value =
        serde_yaml_ng::from_str(&text).map_err(|e| vec![format!("the configuration is not YAML: {e}")])?;
    settings.apply(&raw)?;
    let given = settings.secret_values();
    let read = read_config(&text, &|name| value_of(name, &given)).map_err(|e| vec![e])?;
    log::set_level(&read.config.log_level);
    log::set_format(&read.config.log_format);
    log::set_audit(read.config.audit, read.config.audit_include_data);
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
    Ok(Prepared {
        config: read.config,
        schemas,
        settings: Arc::new(settings),
        file: PathBuf::from(location),
        from,
    })
}

/// Where the sessions of management are kept: in the state of the gateway (`state.source`, else SQLite in
/// `<orm.workspacePath>/.data-gateway/state.sqlite`), else in memory. A state that doesn't start stops the gateway:
/// with several replicas, sessions in memory would not be seen by the others.
/// The state of the UI goes where the sessions are: the state of the gateway when there is one.
/// The users and the roles of the administration go there too.
struct Stores {
    sessions: Arc<dyn SessionStore>,
    ui: Option<Arc<dyn UiStateStore>>,
    access: Arc<dyn AccessStore>,
    described: StateDescription,
}

fn memory_stores(config: &Config) -> Stores {
    Stores {
        sessions: Arc::new(MemorySessionStore::default()),
        ui: None,
        access: Arc::new(MemoryAccessStore::default()),
        described: StateDescription {
            kind: "memory".into(),
            r#where: "memory".into(),
            managed_by: "memory".into(),
            refresh_ms: config.state.refresh_ms,
            available: true,
            ..StateDescription::default()
        },
    }
}

async fn session_store(config: &Config, memory: bool) -> Result<Stores, String> {
    if memory {
        return Ok(memory_stores(config));
    }
    if config.state.source.is_none() && config.orm.workspace_path.is_none() {
        log::warn(
            "management: without state.source nor orm.workspacePath, the sessions are in memory: a restart ends them, and another replica doesn't see them",
        );
        return Ok(memory_stores(config));
    }
    // the folder of the state: in the volume, else a temporary one of this replica (where λORM keeps the model of
    // the tables, to know what push has to add)
    let dir = match &config.orm.workspace_path {
        Some(path) => std::path::absolute(std::path::Path::new(path).join(".data-gateway")),
        None => Ok(std::env::temp_dir().join("data-gateway-state")),
    }
    .map_err(|e| format!("the folder of the state of the gateway: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("the state of the gateway in {}: {e}", dir.display()))?;
    let sqlite_file = dir.join("state.sqlite").to_string_lossy().into_owned();
    let (dialect, connection, described) = match &config.state.source {
        Some(source) => (
            source.dialect.clone(),
            source.connection.clone(),
            format!("state.source, {}", source.dialect),
        ),
        None => {
            let file = dir.join("state.sqlite").to_string_lossy().into_owned();
            (
                "SQLjs".to_owned(),
                serde_json::json!({ "file": file }),
                format!("SQLite, {file}"),
            )
        }
    };
    let described_state = StateDescription {
        kind: if config.state.source.is_some() { "orm" } else { "sqlite" }.into(),
        dialect: Some(if dialect == "SQLjs" {
            "SQLite".into()
        } else {
            dialect.clone()
        }),
        file: config.state.source.is_none().then(|| sqlite_file.clone()),
        r#where: described.clone(),
        managed_by: "lambdaORM".into(),
        configured: config.state.source.is_some(),
        refresh_ms: config.state.refresh_ms,
        available: true,
        schema: Some(system_schema_text()),
        ..StateDescription::default()
    };
    let state = OrmState::start(
        &dialect,
        connection,
        &dir.join("orm_state").to_string_lossy(),
        described,
    )
    .await
    .map_err(|e| format!("the state of the gateway did not start: {}", e.message))?;
    let state = Arc::new(state);
    Ok(Stores {
        sessions: Arc::new(OrmSessionStore::new(Arc::clone(&state))),
        ui: Some(Arc::new(OrmUiStates::new(Arc::clone(&state)))),
        access: Arc::new(OrmAccessStore::new(state)),
        described: described_state,
    })
}

/// The administration; with orm.workspacePath, the workspaces it creates go there, served with the settings of the
/// configuration (an entry of orm.schemas at their route, else the global ones)
fn admin_service(
    config: &Arc<Config>,
    directory: &Arc<Directory>,
    catalog: &Arc<Catalog>,
    settings: &Arc<Settings>,
    file: PathBuf,
    from: Option<serde_json::Value>,
) -> AdminService {
    let mut own = SettingsFile::new(file, Arc::clone(settings), Arc::new(Repositories));
    own.from = from;
    let admin = AdminService::new(Arc::clone(directory), Arc::clone(catalog), config.admin.clone()).with_settings(own);
    let settings = Arc::clone(settings);
    let Some(root) = config.orm.workspace_path.as_deref() else {
        return admin;
    };
    let root = std::path::absolute(root).unwrap_or_else(|_| PathBuf::from(root));
    let (config, catalog, events) = (Arc::clone(config), Arc::clone(catalog), directory.events.clone());
    let make: SchemaMaker = Arc::new(move |path: &str, workspace: PathBuf| {
        let overrides = config
            .orm
            .schemas
            .iter()
            .find(|s| s.path.trim_matches('/') == path)
            .cloned()
            .unwrap_or_else(|| SchemaConfig {
                path: path.to_owned(),
                ..SchemaConfig::default()
            });
        let descriptor = SchemaDescriptor {
            path: path.to_owned(),
            workspace,
            overrides,
        };
        Arc::new(ServedSchema::new(
            path.to_owned(),
            descriptor.workspace.clone(),
            settings_of(&config, &descriptor, &settings),
            Arc::clone(&catalog),
            events.clone(),
        ))
    });
    admin.with_workspaces(Workspaces { root, make })
}

fn main() -> ExitCode {
    let prepared = match prepare() {
        Ok(prepared) => prepared,
        Err(issues) => {
            for issue in issues {
                log::error(&issue);
            }
            return ExitCode::from(1);
        }
    };
    // OpenTelemetry before the runtime (its exporters have clients and threads of their own) and before the schemas
    let signals = telemetry::start(prepared.config.observability.as_ref());
    if !signals.is_empty() {
        log::info(&format!("OpenTelemetry: {}", signals.join(", ")));
    }
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        // a deep expression takes stack (λORM limits it); it is virtual memory until it is used
        .thread_stack_size(8 << 20)
        .build()
        .expect("the tokio runtime");
    let code = runtime.block_on(run(prepared));
    drop(runtime);
    // what is pending is exported before the process ends
    telemetry::shutdown();
    code
}

async fn run(prepared: Prepared) -> ExitCode {
    let Prepared {
        config,
        schemas: descriptors,
        settings,
        file,
        from,
    } = prepared;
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
                settings_of(&config, d, &settings),
                Arc::clone(&catalog),
                events.clone(),
            ))
        })
        .collect();
    let directory = Arc::new(Directory::new(schemas, events));
    log::info(&format!(
        "data-gateway {} serving {} schema(s): {}",
        directory.version,
        directory.all().len(),
        directory
            .all()
            .iter()
            .map(|s| s.label().to_owned())
            .collect::<Vec<_>>()
            .join(", ")
    ));
    // a schema that doesn't start is "failed": the others are served, and it says why
    for schema in &directory.all() {
        if let Err(error) = schema.load().await {
            log::error(&format!(
                "schema \"{}\" did not start: {}",
                schema.label(),
                error.message
            ));
        }
    }
    if let Some(place) = settings.secrets_place() {
        log::info(&format!(
            "the secrets of {place} are followed: a schema is loaded again when one it uses changes"
        ));
    }
    if let Some(vault) = settings.vault() {
        log::info(&format!(
            "the variables of the vault {} are followed: a schema is loaded again when one it uses changes",
            vault.place()
        ));
    }
    // also without them: a vault may be set while it runs
    directory.spawn_follow_secrets(SECRETS_EVERY);
    settings.spawn_follow_vault();
    let mut ui_states: Option<Arc<dyn UiStateStore>> = None;
    let mut access: Option<Arc<AccessAdmin>> = None;
    let sessions = match &config.transports.management {
        Some((transport, settings)) => {
            let store = match session_store(&config, settings.memory).await {
                Ok(stores) => {
                    ui_states = stores.ui;
                    let admin = Arc::new(AccessAdmin::new(stores.access, Arc::clone(&catalog), stores.described));
                    // the users and the roles of the state before the first request; then every state.refresh
                    if let Err(error) = admin.reload().await {
                        log::warn(&format!(
                            "state: the authorization of the state can't be read ({}): the YAML alone",
                            error.message
                        ));
                    }
                    admin.spawn_refresh(std::time::Duration::from_millis(config.state.refresh_ms.max(1000)));
                    access = Some(admin);
                    stores.sessions
                }
                Err(message) => {
                    log::error(&message);
                    return ExitCode::FAILURE;
                }
            };
            let authentication = transport.authentication.as_ref().unwrap_or(&config.authentication);
            let service = Arc::new(
                SessionService::new(settings.clone(), store).admitting_anonymous(authentication.admits_anonymous()),
            );
            log::info(&format!("management: the sessions in {}", service.described()));
            service.spawn_upkeep();
            Some(service)
        }
        None => None,
    };
    let gateway = Arc::new(Gateway {
        config: Arc::clone(&config),
        directory: Arc::clone(&directory),
        catalog: Arc::clone(&catalog),
        admin: Arc::new({
            let admin = admin_service(&config, &directory, &catalog, &settings, file, from);
            let admin = match ui_states {
                Some(store) => admin.with_ui_states(store),
                None => admin,
            };
            match access {
                Some(access) => admin.with_access(access),
                None => admin,
            }
        }),
        commands: Arc::new(CommandService::new(Arc::clone(&directory))),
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
    if let Some(c) = &t.mcp_web_socket {
        let app = McpWebSocketTransport::new(c.clone(), Arc::clone(&gateway)).router();
        let (c, s) = (c.clone(), stopped.clone());
        servers.spawn(async move { ("mcpWebSocket", serve("mcpWebSocket", &c, app, s).await) });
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
    for schema in &directory.all() {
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
