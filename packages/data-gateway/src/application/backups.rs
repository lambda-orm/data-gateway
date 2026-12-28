//! The backups of the sources of a schema and their restores (docs/BACKUP.md): λORM copies a source to where it
//! says (its `backup`, or the one of its connection: a folder of the gateway, an FTP or an S3) and brings it back. Each one runs on
//! its own: it is asked for by its id, stopped, resumed or cancelled, by REST, WebSocket and MCP.
//!
//! The action `backup` of a role lets it make them and see them; `restore`, bring one back. What loses data (deleting
//! a backup, a restore with `replace`), and restoring one that nobody signed, needs `destructive` too. A role works on the sources of its stages.

use std::sync::Arc;
use std::time::Duration;

use futures::future::BoxFuture;
use lambdaorm::Orm;
use lambdaorm::backup::infrastructure::DefaultBackupStores;
use lambdaorm::backup::{
    BackupEvent, BackupIdentity, BackupKind, BackupListener, BackupMoment, BackupOptions, BackupStatus, BackupStores,
    Backups, Compression, RestoreOptions, ResumeOptions, StageBackupEvent, StageBackupOptions, StageBackupStatus,
};
use lambdaorm::orm::infrastructure::default_dependencies;
use serde_json::{Value, json};
use tokio::sync::broadcast;

use super::operations::Ctx;
use super::schemas::{GatewayEvent, ServedSchema};
use crate::domain::error::{GatewayError, GatewayResult};

/// What can be asked of the backups, as the tools of MCP (`backup_<name>`) and the WebSocket (`backups.<name>`) name it
pub const OPERATIONS: &[&str] = &["list", "get", "start", "stop", "resume", "cancel", "delete", "restore"];

/// What can be asked of the backups of a stage (all its sources at once): `stage_backup_<name>` and `stageBackups.<name>`
pub const STAGE_OPERATIONS: &[&str] = &["list", "get", "start", "stop", "resume", "cancel", "delete"];

/// How long a gateway that ends waits for the backups running to stop
const STOP_WAIT: Duration = Duration::from_secs(10);

/// Tells the events of management how each backup goes: `backup.started`, `backup.finished`, and those of a stage,
/// `stageBackup.started`, `stageBackup.finished`
struct Told {
    path: String,
    events: broadcast::Sender<GatewayEvent>,
}

impl Told {
    fn tell(&self, of: &str, moment: BackupMoment, event: serde_json::Result<Value>) {
        let how = if moment == BackupMoment::Start {
            "started"
        } else {
            "finished"
        };
        let mut params = event.unwrap_or_default();
        params["schema"] = Value::from(self.path.as_str());
        let _ = self.events.send(GatewayEvent {
            method: format!("{of}.{how}"),
            params,
            path: self.path.clone(),
        });
    }
}

impl BackupListener for Told {
    fn notify<'a>(&'a self, event: &'a BackupEvent) -> BoxFuture<'a, lambdaorm::Result<()>> {
        self.tell("backup", event.moment, serde_json::to_value(event));
        Box::pin(async { Ok(()) })
    }

    fn notify_stage<'a>(&'a self, event: &'a StageBackupEvent) -> BoxFuture<'a, lambdaorm::Result<()>> {
        self.tell(event.kind, event.moment, serde_json::to_value(event));
        Box::pin(async { Ok(()) })
    }
}

/// The backups of a schema: the same ones when it is loaded again
pub(super) fn of_schema(path: &str, events: &broadcast::Sender<GatewayEvent>) -> Arc<Backups> {
    let backups = default_dependencies().backups;
    backups.subscribe(Arc::new(Told {
        path: path.to_owned(),
        events: events.clone(),
    }));
    backups
}

/// Waits until none runs: they use the connections of the λORM that is closed
pub(super) async fn ended(backups: &Backups) {
    while !backups.is_idle() {
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
}

/// Stops the ones running, which can be resumed, before the gateway ends
pub(super) async fn stop_all(backups: &Backups) {
    for running in backups.running() {
        // a restore isn't left halfway without saying it: it is cancelled
        let _ = match running.kind {
            BackupKind::Backup => backups.stop(&running.source, &running.id),
            BackupKind::Restore => backups.cancel(running.kind, &running.source, &running.id),
        };
    }
    let _ = tokio::time::timeout(STOP_WAIT, ended(backups)).await;
}

pub(super) fn validation(message: impl Into<String>) -> GatewayError {
    GatewayError::new(400, "ValidationError", message)
}

pub(super) fn text<'a>(params: &'a Value, name: &str) -> Option<&'a str> {
    params.get(name).and_then(Value::as_str).filter(|s| !s.is_empty())
}

pub(super) fn required<'a>(params: &'a Value, name: &str) -> GatewayResult<&'a str> {
    text(params, name).ok_or_else(|| validation(format!("{name} is required (a string)")))
}

fn objects_of(params: &Value) -> GatewayResult<Vec<String>> {
    match params.get("objects") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(list)) => list
            .iter()
            .map(|name| name.as_str().map(str::to_owned))
            .collect::<Option<_>>()
            .ok_or_else(|| validation("objects is a list of names of tables or collections")),
        Some(_) => Err(validation("objects is a list of names of tables or collections")),
    }
}

fn kind_of(params: &Value) -> GatewayResult<BackupKind> {
    match params.get("kind") {
        None | Some(Value::Null) => Ok(BackupKind::Backup),
        Some(Value::String(kind)) if kind == "backup" => Ok(BackupKind::Backup),
        Some(Value::String(kind)) if kind == "restore" => Ok(BackupKind::Restore),
        Some(_) => Err(validation("kind is backup or restore")),
    }
}

pub(super) fn flag(params: &Value, name: &str) -> GatewayResult<Option<bool>> {
    match params.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        Some(_) => Err(validation(format!("{name} is true or false"))),
    }
}

/// How one that starts is compressed: `zstd`, or `{ algorithm, level }`
pub(super) fn compression_of(params: &Value) -> GatewayResult<Option<Compression>> {
    match params.get("compression") {
        None | Some(Value::Null) => Ok(None),
        Some(asked) => Compression::parse(asked).map(Some).map_err(validation),
    }
}

/// Who asks for it: who is connected, never what the request says
fn who(ctx: &Ctx) -> Option<String> {
    Some(ctx.principal.name.clone()).filter(|name| !name.is_empty())
}

/// The private key of an encrypted backup: only passed on, never written nor kept
fn identity_of(params: &Value) -> Option<BackupIdentity> {
    text(params, "identity").map(BackupIdentity::new)
}

/// What an agent can't give: a private key would stay in its conversation, and what nobody signed runs whatever it has
pub fn refuse_for_agents(params: &Value) -> GatewayResult<()> {
    for name in ["identity", "unsigned"] {
        if params.get(name).is_some() {
            return Err(validation(format!(
                "{name} isn't taken by MCP: a person restores or resumes that backup, in the IDE or by REST"
            )));
        }
    }
    Ok(())
}

/// What the source says of its own backups: `encrypt` of its destination
fn asked_by(source: &lambdaorm_base::Source) -> Option<bool> {
    let config: Value = serde_json::from_str(&source.backup_destination()?.to_json()).ok()?;
    config.get("encrypt").and_then(Value::as_bool)
}

/// Whether what a source keeps can be encrypted, whether it has to and whether it is when nobody says it; null: nothing
/// is said of it. What the source says never loosens what its storage requires.
pub(super) fn encryption(source: &lambdaorm_base::Source) -> Value {
    let asked = asked_by(source);
    match DefaultBackupStores.protection(source) {
        Ok(of) => {
            let encrypts = of.as_ref().is_some_and(|of| of.encrypts());
            let required = of.as_ref().is_some_and(|of| of.required());
            if asked == Some(true) && !encrypts {
                let error = format!(
                    "{}: its backups have to be encrypted, and where they go has no keys",
                    source.name
                );
                return json!({ "encrypts": false, "required": true, "default": true, "error": error });
            }
            if of.is_none() {
                return Value::Null;
            }
            json!({ "encrypts": encrypts, "required": required, "default": required || (encrypts && asked != Some(false)) })
        }
        // λORM says it as well when one starts, with its own code
        Err(error) => json!({ "encrypts": false, "required": true, "error": error.to_string() }),
    }
}

/// Whether one that starts is encrypted: what is asked, or else what says where it goes
pub(super) fn encrypt_in(asked: Option<bool>, encryption: &Value) -> GatewayResult<Option<bool>> {
    if let (true, Some(error)) = (encryption["default"] == true, encryption["error"].as_str()) {
        return Err(GatewayError::conflict(error));
    }
    Ok(asked.or_else(|| encryption["default"].as_bool()))
}

/// How the backups of a source are compressed when nobody says it; null: what it says is wrong, and none starts
fn compression(source: &lambdaorm_base::Source) -> Value {
    DefaultBackupStores
        .compression(source)
        .ok()
        .and_then(|of| serde_json::to_value(of).ok())
        .unwrap_or(Value::Null)
}

fn json_of(status: &BackupStatus) -> Value {
    serde_json::to_value(status).unwrap_or_default()
}

/// Where the backups of a source go, without its credentials; None: it doesn't say it
fn destination(source: &lambdaorm_base::Source) -> Option<Value> {
    let config: Value = serde_json::from_str(&source.backup_destination()?.to_json()).ok()?;
    let of = |key: &str| match config.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    };
    let kind = of("type");
    let path = of("path");
    let folder = path.trim_matches('/');
    let place = match kind.as_str() {
        "file" => path.clone(),
        "ftp" => {
            let port = Some(of("port")).filter(|p| !p.is_empty()).map(|p| format!(":{p}"));
            format!("ftp://{}{}/{folder}", of("host"), port.unwrap_or_default())
        }
        "s3" => format!("s3://{}/{folder}", of("bucket")),
        _ => return None,
    };
    Some(json!({ "type": kind, "place": place }))
}

/// The sources of a stage that say where their backups go
fn stage_sources(orm: &Orm, stage: &str) -> Vec<lambdaorm_base::Source> {
    orm.state()
        .get_schema_stage(stage)
        .into_iter()
        .flat_map(|s| s.sources.iter().flatten())
        .filter_map(|of| orm.connections().source(&of.name))
        .filter(|source| destination(source).is_some())
        .collect()
}

/// The compression of a stage; null: its sources don't have the same
fn stage_compression(orm: &Orm, stage: &str) -> Value {
    let mut all = stage_sources(orm, stage).iter().map(compression).collect::<Vec<_>>();
    all.dedup();
    if all.len() == 1 { all.remove(0) } else { Value::Null }
}

/// The encryption of a stage: it can when all its sources can, and it has to when one of them has to
fn stage_encryption(orm: &Orm, stage: &str) -> Value {
    let all: Vec<Value> = stage_sources(orm, stage).iter().map(encryption).collect();
    if all.iter().all(Value::is_null) {
        return Value::Null;
    }
    let is = |of: &Value, key: &str| of[key] == true;
    json!({
        "encrypts": all.iter().all(|of| is(of, "encrypts")), "required": all.iter().any(|of| is(of, "required")),
        "default": all.iter().any(|of| is(of, "default")),
        "error": all.iter().find_map(|of| of.get("error"))
    })
}

impl ServedSchema {
    /// The λORM of the schema, if who calls has these actions and its stages reach the source
    fn backup_orm(&self, ctx: &Ctx, source: &str, actions: &[&str]) -> GatewayResult<Arc<Orm>> {
        let r = self.resolve(ctx, None)?;
        for action in actions {
            r.require(ctx, action)?;
        }
        let state = r.orm.state();
        if !state.get_schema_sources().iter().any(|(name, _)| name == source) {
            return Err(GatewayError::not_found(format!("the schema has no source {source}")));
        }
        let stages = state.get_schema_stages();
        let every = stages.iter().all(|s| r.scope.stages.contains(&s.name));
        let reached = stages
            .iter()
            .filter(|s| r.scope.stages.contains(&s.name))
            .any(|s| s.sources.iter().flatten().any(|of| of.name == source));
        if every || reached {
            Ok(r.orm)
        } else {
            Err(GatewayError::forbidden(format!(
                "\"{}\" has no stage with the source {source}",
                ctx.principal.name
            )))
        }
    }

    /// The λORM of the schema, if who calls has these actions and the stage is one of its own
    fn stage_backup_orm(&self, ctx: &Ctx, stage: &str, actions: &[&str]) -> GatewayResult<Arc<Orm>> {
        let r = self.resolve(ctx, None)?;
        for action in actions {
            r.require(ctx, action)?;
        }
        if r.orm.state().get_schema_stage(stage).is_none() {
            return Err(GatewayError::not_found(format!("the schema has no stage {stage}")));
        }
        if !r.scope.stages.iter().any(|s| s == stage) {
            return Err(GatewayError::forbidden(format!(
                "\"{}\" doesn't have the stage {stage}",
                ctx.principal.name
            )));
        }
        Ok(r.orm)
    }

    /// One of the `STAGE_OPERATIONS` on the backups of a stage: all its sources at once, with the same id
    pub async fn stage_backup(&self, ctx: &Ctx, operation: &str, params: &Value) -> GatewayResult<Value> {
        let stage = required(params, "stage")?;
        let id = || required(params, "id");
        let actions: &[&str] = if operation == "delete" {
            &["backup", "destructive"]
        } else {
            &["backup"]
        };
        let orm = self.stage_backup_orm(ctx, stage, actions)?;
        let json_of = |status: StageBackupStatus| serde_json::to_value(status).unwrap_or_default();
        let (done, answer) = match operation {
            "list" => {
                let all: Vec<Value> = orm.stage_backup_list(stage).await?.into_iter().map(json_of).collect();
                return Ok(
                    json!({ "stage": stage, "encryption": stage_encryption(&orm, stage), "compression": stage_compression(&orm, stage), "backups": all }),
                );
            }
            "get" => return Ok(json_of(orm.stage_backup_status(stage, id()?).await?)),
            "start" => {
                let encryption = stage_encryption(&orm, stage);
                let asked = encrypt_in(flag(params, "encrypt")?, &encryption)?;
                // one that can't be encrypted doesn't keep the others from being it: each one as its destination says
                let encrypt = asked.filter(|on| !on || encryption["encrypts"] == true || !params["encrypt"].is_null());
                let options = StageBackupOptions {
                    encrypt,
                    compression: compression_of(params)?,
                    by: who(ctx),
                };
                ("starts", json_of(orm.stage_backup_with(stage, options).await?))
            }
            "resume" => {
                let options = ResumeOptions {
                    identity: identity_of(params),
                };
                (
                    "resumes",
                    json_of(orm.stage_backup_resume_with(stage, id()?, options).await?),
                )
            }
            "stop" => ("stops", json_of(orm.stage_backup_stop(stage, id()?)?)),
            "cancel" => ("cancels", json_of(orm.stage_backup_cancel(stage, id()?)?)),
            "delete" => {
                orm.stage_backup_delete(stage, id()?).await?;
                ("deletes", json!({ "id": id()?, "stage": stage, "deleted": true }))
            }
            other => {
                return Err(GatewayError::not_found(format!(
                    "\"{other}\" isn't an operation of the backups of a stage ({})",
                    STAGE_OPERATIONS.join(", ")
                )));
            }
        };
        super::admin::tracing_info(&format!(
            "backup: \"{}\" {done} the backup {} of the stage \"{stage}\" of {}",
            ctx.principal.name,
            answer["id"].as_str().unwrap_or_default(),
            self.label()
        ));
        Ok(answer)
    }

    /// Whether who calls is told how the backups go
    pub fn sees_backups(&self, ctx: &Ctx) -> bool {
        self.resolve(ctx, None).is_ok_and(|r| r.require(ctx, "backup").is_ok())
    }

    /// One of the `OPERATIONS` on the backups of a source: `params` has the source and what each one takes
    pub async fn backup(&self, ctx: &Ctx, operation: &str, params: &Value) -> GatewayResult<Value> {
        let source = required(params, "source")?;
        let log = |what: String| {
            super::admin::tracing_info(&format!(
                "backup: \"{}\" {what} of the source \"{source}\" of {}",
                ctx.principal.name,
                self.label()
            ));
        };
        match operation {
            "list" => {
                let orm = self.backup_orm(ctx, source, &["backup"])?;
                let place = orm.connections().source(source).and_then(|s| {
                    let mut place = destination(&s)?;
                    place["encryption"] = encryption(&s);
                    place["compression"] = compression(&s);
                    Some(place)
                });
                let all = if place.is_some() {
                    orm.backup_list(source).await?
                } else {
                    Vec::new()
                };
                let (backups, restores): (Vec<_>, Vec<_>) =
                    all.iter().partition(|status| status.kind == BackupKind::Backup);
                let list = |all: Vec<&BackupStatus>| all.into_iter().map(json_of).collect::<Vec<_>>();
                Ok(json!({
                    "source": source, "destination": place, "backups": list(backups), "restores": list(restores)
                }))
            }
            "get" => {
                let orm = self.backup_orm(ctx, source, &["backup"])?;
                let id = required(params, "id")?;
                Ok(json_of(&match kind_of(params)? {
                    BackupKind::Backup => orm.backup_status(source, id).await?,
                    BackupKind::Restore => orm.restore_status(source, id).await?,
                }))
            }
            "start" => {
                let objects = objects_of(params)?;
                let asked = flag(params, "encrypt")?;
                let orm = self.backup_orm(ctx, source, &["backup"])?;
                let encryption = orm.connections().source(source).map_or(Value::Null, |s| encryption(&s));
                let options = BackupOptions {
                    objects,
                    encrypt: encrypt_in(asked, &encryption)?,
                    compression: compression_of(params)?,
                    by: who(ctx),
                };
                let status = orm.backup(source, options).await?;
                log(format!("starts the backup {}", status.id));
                Ok(json_of(&status))
            }
            "resume" => {
                let orm = self.backup_orm(ctx, source, &["backup"])?;
                let options = ResumeOptions {
                    identity: identity_of(params),
                };
                let status = orm.backup_resume_with(source, required(params, "id")?, options).await?;
                log(format!("resumes the backup {}", status.id));
                Ok(json_of(&status))
            }
            "stop" => {
                let orm = self.backup_orm(ctx, source, &["backup"])?;
                let status = orm.backup_stop(source, required(params, "id")?)?;
                log(format!("stops the backup {}", status.id));
                Ok(json_of(&status))
            }
            "cancel" => {
                let id = required(params, "id")?;
                let kind = kind_of(params)?;
                let orm = self.backup_orm(ctx, source, &[kind.as_str()])?;
                let status = match kind {
                    BackupKind::Backup => orm.backup_cancel(source, id)?,
                    BackupKind::Restore => orm.restore_cancel(source, id)?,
                };
                log(format!("cancels the {} {id}", kind.as_str()));
                Ok(json_of(&status))
            }
            "delete" => {
                let orm = self.backup_orm(ctx, source, &["backup", "destructive"])?;
                let id = required(params, "id")?;
                orm.backup_delete(source, id).await?;
                log(format!("deletes the backup {id}"));
                Ok(json!({ "id": id, "source": source, "deleted": true }))
            }
            "restore" => {
                let id = required(params, "id")?;
                let options = RestoreOptions {
                    objects: objects_of(params)?,
                    replace: flag(params, "replace")?.unwrap_or(false),
                    target: text(params, "target").map(str::to_owned),
                    identity: identity_of(params),
                    unsigned: flag(params, "unsigned")?.unwrap_or(false),
                    by: who(ctx),
                };
                let mut actions = vec!["restore"];
                if options.replace || options.unsigned {
                    actions.push("destructive");
                }
                // it reads the backup of one and writes in the other
                let orm = self.backup_orm(ctx, source, &actions)?;
                if let Some(target) = &options.target {
                    self.backup_orm(ctx, target, &actions)?;
                }
                let status = orm.restore(source, id, options).await?;
                let unsigned = if params["unsigned"] == true {
                    ", accepting it unsigned,"
                } else {
                    ""
                };
                log(format!("restores in \"{}\" the backup {id}{unsigned}", status.source));
                Ok(json_of(&status))
            }
            other => Err(GatewayError::not_found(format!(
                "\"{other}\" isn't an operation of the backups ({})",
                OPERATIONS.join(", ")
            ))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_destination_never_shows_its_credentials() {
        let of =
            |config: Value| destination(&serde_json::from_value(json!({ "name": "main", "backup": config })).unwrap());
        assert_eq!(
            of(json!({ "type": "file", "path": "/var/backups" })),
            Some(json!({ "type": "file", "place": "/var/backups" }))
        );
        let ftp = json!({ "type": "ftp", "host": "h", "port": 2121, "user": "u", "password": "secret", "path": "/a/" });
        assert_eq!(of(ftp), Some(json!({ "type": "ftp", "place": "ftp://h:2121/a" })));
        let s3 = json!({ "type": "s3", "bucket": "b", "path": "p", "accessKeyId": "k", "secretAccessKey": "secret" });
        assert_eq!(of(s3), Some(json!({ "type": "s3", "place": "s3://b/p" })));
        assert_eq!(destination(&lambdaorm_base::Source::default()), None);
    }
}
