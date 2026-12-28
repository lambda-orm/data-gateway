//! The methods of the WebSocket API (orig: `application/rpc/rpcDispatcher.ts`): `{section}.{method}` → an operation of
//! the schema, with the params of the equivalent REST body.

use serde_json::{Value, json};

use super::operations::Ctx;
use super::schemas::ServedSchema;
use crate::domain::error::{GatewayError, GatewayResult};

/// Every method, as the asyncapi document lists them
pub const METHODS: &[&str] = &[
    "general.version",
    "general.health",
    "general.ping",
    "query.execute",
    "query.executeQueued",
    "query.script",
    "procedure.call",
    "query.plan",
    "query.metadata",
    "query.model",
    "query.parameters",
    "query.constraints",
    "queries.list",
    "queries.execute",
    "approvals.status",
    "files.list",
    "files.upload",
    "files.url",
    "schema.schema",
    "schema.version",
    "schema.domain",
    "schema.sources",
    "schema.source",
    "schema.entities",
    "schema.entity",
    "schema.search",
    "schema.describe",
    "schema.enums",
    "schema.enum",
    "schema.mappings",
    "schema.mapping",
    "schema.entityMapping",
    "schema.stages",
    "schema.stage",
    "schema.views",
    "schema.typings",
    "stage.exists",
    "stage.export",
    "stage.import",
    "backups.list",
    "backups.get",
    "backups.start",
    "backups.stop",
    "backups.resume",
    "backups.cancel",
    "backups.delete",
    "backups.restore",
    "stageBackups.list",
    "stageBackups.get",
    "stageBackups.start",
    "stageBackups.stop",
    "stageBackups.resume",
    "stageBackups.cancel",
    "stageBackups.delete",
];

fn text<'a>(params: &'a Value, name: &str) -> GatewayResult<&'a str> {
    params
        .get(name)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| GatewayError::rpc(-32602, format!("params.{name} is required (a string)")))
}

fn names(params: &Value, name: &str) -> GatewayResult<Vec<String>> {
    let list = params
        .get(name)
        .and_then(Value::as_array)
        .filter(|l| !l.is_empty() && l.iter().all(Value::is_string))
        .ok_or_else(|| GatewayError::rpc(-32602, format!("params.{name} is required (a list of names)")))?;
    Ok(list.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect())
}

/// A method of a schema; `uptime`, of the gateway (for general.health)
pub async fn dispatch(
    schema: &ServedSchema,
    ctx: &Ctx,
    method: &str,
    params: &Value,
    uptime: f64,
) -> GatewayResult<Value> {
    if !(params.is_null() || params.is_object()) {
        return Err(GatewayError::rpc(-32602, "params must be an object"));
    }
    let empty = json!({});
    let p = if params.is_null() { &empty } else { params };
    let result = match method {
        "general.version" => schema.version(),
        "general.health" => schema.health(uptime),
        "general.ping" => schema.ping(),
        "general.whoami" => schema.whoami(ctx),
        // in an interactive transaction (G1): params.transaction, its id
        "query.execute" => match p.get("transaction").and_then(Value::as_str) {
            Some(id) => schema.execute_in(ctx, id, p).await?,
            None => schema.execute(ctx, p).await?,
        },
        "procedure.call" => schema.call(ctx, text(p, "name")?, p).await?,
        "query.script" => match p.get("transaction").and_then(Value::as_str) {
            Some(id) => schema.script_in(ctx, id, p).await?,
            None => schema.script(ctx, p).await?,
        },
        "transaction.begin" => schema.begin(ctx, p).await?,
        "transaction.commit" => schema.commit(ctx, text(p, "id")?).await?,
        "transaction.rollback" => schema.rollback(ctx, text(p, "id")?).await?,
        "query.plan" | "query.metadata" | "query.model" | "query.parameters" | "query.constraints" => {
            schema.describe_query(ctx, &method["query.".len()..], p)?
        }
        "queries.list" => schema.queries(ctx)?,
        "queries.execute" => {
            let name = text(p, "name")?.to_owned();
            schema.query(ctx, &name, p).await?
        }
        "query.executeQueued" => {
            return Err(GatewayError::not_implemented("query.executeQueued (queue)"));
        }
        "approvals.status" => return Err(GatewayError::not_implemented("approvals")),
        "files.list" => schema.files(ctx)?,
        "files.upload" => schema.file_upload(ctx, text(p, "entity")?, text(p, "property")?, p)?,
        "files.url" => {
            schema
                .file_url(ctx, text(p, "entity")?, text(p, "property")?, text(p, "key")?)
                .await?
        }
        "schema.schema" => schema.schema(ctx)?,
        "schema.version" => schema.schema_version(ctx)?,
        "schema.domain" => schema.domain_in(ctx, p.get("view").and_then(Value::as_str))?,
        "schema.sources" => schema.sources(ctx)?,
        "schema.source" => schema.source(ctx, text(p, "source")?)?,
        "schema.entities" => schema.entities_in(ctx, p.get("view").and_then(Value::as_str))?,
        "schema.entity" => schema.entity_in(ctx, text(p, "entity")?, p.get("view").and_then(Value::as_str))?,
        "schema.search" => schema.search(ctx, text(p, "text")?)?,
        "schema.describe" => schema.describe(ctx, &names(p, "entities")?)?,
        "schema.enums" => schema.enums(ctx)?,
        "schema.enum" => schema.enum_(ctx, text(p, "enum")?)?,
        "schema.mappings" => schema.mappings(ctx)?,
        "schema.mapping" => schema.mapping(ctx, text(p, "mapping")?)?,
        "schema.entityMapping" => schema.entity_mapping(ctx, text(p, "mapping")?, text(p, "entity")?)?,
        "schema.stages" => schema.stages(ctx)?,
        "schema.stage" => schema.stage(ctx, text(p, "stage")?)?,
        "schema.views" => schema.views(ctx)?,
        "schema.typings" => Value::String(schema.typings(ctx)?),
        "stage.exists" => schema.stage_exists(ctx, text(p, "stage")?)?,
        "stage.export" => schema.stage_export(ctx, text(p, "stage")?).await?,
        "stage.import" => {
            let stage = text(p, "stage")?.to_owned();
            schema
                .stage_import(ctx, &stage, p.get("data").unwrap_or(&Value::Null))
                .await?;
            Value::Null
        }
        stage if METHODS.contains(&stage) && stage.starts_with("stageBackups.") => {
            schema.stage_backup(ctx, &stage["stageBackups.".len()..], p).await?
        }
        backups if METHODS.contains(&backups) && backups.starts_with("backups.") => {
            schema.backup(ctx, &backups["backups.".len()..], p).await?
        }
        other => {
            return Err(GatewayError::rpc(-32601, format!("method \"{other}\" not found")));
        }
    };
    Ok(result)
}
