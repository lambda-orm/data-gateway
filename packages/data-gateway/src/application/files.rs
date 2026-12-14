//! The files of some properties of a schema (docs/FILES_AND_PANELS.md §1): a URL to upload one (write: its type and its
//! size within what its storage takes, its key made here) and a URL to read the one a row names (read: only a key that
//! a row of its view has, so nobody reads what its view doesn't show). Orig: `application/files/files.ts`.

use serde_json::{Value, json};

use super::operations::Ctx;
use super::schemas::{ServedSchema, iso_of_ms};
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::files::FileStorage;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

impl ServedSchema {
    /// The properties of an entity in the view of who calls; an entity out of it, a ViewError
    fn visible_properties(&self, ctx: &Ctx, entity: &str) -> GatewayResult<Vec<String>> {
        let found = self.entity_in(ctx, entity, None).map_err(|error| {
            if error.status == 404 {
                GatewayError::new(
                    403,
                    "ViewError",
                    format!(
                        "{entity} is not in the view of the credential \"{}\"",
                        ctx.principal.name
                    ),
                )
            } else {
                error
            }
        })?;
        Ok(found
            .get("properties")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .filter_map(|p| p.get("name").and_then(Value::as_str).map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default())
    }

    /// Its storage, when the property keeps files and who calls sees it
    fn storage_of(&self, ctx: &Ctx, entity: &str, property: &str) -> GatewayResult<&FileStorage> {
        let files = &self.settings.files;
        let storage = files
            .properties
            .get(&format!("{entity}.{property}"))
            .and_then(|name| files.storages.get(name))
            .ok_or_else(|| GatewayError::not_found(format!("{entity}.{property} keeps no files (files.properties)")))?;
        if !self.visible_properties(ctx, entity)?.iter().any(|p| p == property) {
            return Err(GatewayError::new(
                403,
                "ViewError",
                format!(
                    "{entity}.{property} is not in the view of the credential \"{}\"",
                    ctx.principal.name
                ),
            ));
        }
        Ok(storage)
    }

    /// The properties that keep files that who calls sees
    pub fn files(&self, ctx: &Ctx) -> GatewayResult<Value> {
        let r = self.resolve(ctx, None)?;
        r.require(ctx, "read")?;
        let files = &self.settings.files;
        let mut out = Vec::new();
        for (key, name) in &files.properties {
            let Some((entity, property)) = key.split_once('.') else {
                continue;
            };
            let Ok(visible) = self.visible_properties(ctx, entity) else {
                continue;
            };
            if !visible.iter().any(|p| p == property) {
                continue;
            }
            let storage = &files.storages[name];
            let mut item =
                json!({ "entity": entity, "property": property, "storage": name, "maxBytes": storage.max_bytes });
            if let Some(types) = &storage.types {
                item["types"] = json!(types);
            }
            out.push(item);
        }
        Ok(Value::Array(out))
    }

    /// A URL to upload a file of a property: `{ name, type, size }` → `{ key, url, method, headers, expiresAt }`
    pub fn file_upload(&self, ctx: &Ctx, entity: &str, property: &str, body: &Value) -> GatewayResult<Value> {
        let r = self.resolve(ctx, None)?;
        r.require(ctx, "write")?;
        if !r.scope.can(entity, true) {
            return Err(GatewayError::forbidden(format!(
                "\"{}\" may not write {entity}",
                ctx.principal.name
            )));
        }
        let storage = self.storage_of(ctx, entity, property)?;
        let kind = body
            .get("type")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map_or_else(|| "application/octet-stream".to_owned(), str::to_lowercase);
        let size = body
            .get("size")
            .and_then(Value::as_u64)
            .filter(|n| *n > 0)
            .ok_or_else(|| GatewayError::new(400, "ValidationError", "size is the number of bytes of the file"))?;
        if size > storage.max_bytes {
            return Err(GatewayError::new(
                413,
                "FileTooLargeError",
                format!(
                    "the file has {size} bytes: {entity}.{property} takes up to {}",
                    storage.max_bytes
                ),
            ));
        }
        if let Some(types) = &storage.types
            && !types.contains(&kind)
        {
            return Err(GatewayError::new(
                415,
                "FileTypeError",
                format!("{entity}.{property} takes {}, not {kind}", types.join(", ")),
            ));
        }
        // the key is made here (nobody chooses it: nobody overwrites the object of another)
        let extension = body
            .get("name")
            .and_then(Value::as_str)
            .and_then(|name| name.rsplit_once('.'))
            .map(|(_, ext)| ext)
            .filter(|ext| (1..=10).contains(&ext.len()) && ext.chars().all(|c| c.is_ascii_alphanumeric()))
            .map(|ext| format!(".{}", ext.to_lowercase()))
            .unwrap_or_default();
        let key = format!(
            "{}{entity}/{property}/{}{extension}",
            storage.prefix,
            uuid::Uuid::new_v4()
        );
        let secs = storage.expires_ms.div_ceil(1000);
        let now = now_ms();
        let signed = storage.signer.upload(&key, &kind, size, secs, now, iso_of_ms);
        Ok(json!({
            "key": key,
            "url": signed.url,
            "method": signed.method,
            "headers": signed.headers,
            "expiresAt": iso_of_ms(now + secs as i64 * 1000)
        }))
    }

    /// A URL to read the file a row of its view names: `{ url, expiresAt }`
    pub async fn file_url(&self, ctx: &Ctx, entity: &str, property: &str, key: &str) -> GatewayResult<Value> {
        let storage = self.storage_of(ctx, entity, property)?;
        if key.is_empty() {
            return Err(GatewayError::new(400, "ValidationError", "key is the one a row keeps"));
        }
        // only a key that a row of its view has
        let rows = self
            .execute(
                ctx,
                &json!({
                    "query": format!("{entity}.filter(p => p.{property} == k).map(p => ({{ key: p.{property} }})).page(1, 1)"),
                    "data": { "k": key }
                }),
            )
            .await?;
        if rows.as_array().is_none_or(Vec::is_empty) {
            return Err(GatewayError::not_found(format!(
                "no row of {entity} has the file \"{key}\""
            )));
        }
        let secs = storage.expires_ms.div_ceil(1000);
        let now = now_ms();
        let signed = storage.signer.read(key, secs, now, iso_of_ms);
        Ok(json!({ "url": signed.url, "expiresAt": iso_of_ms(now + secs as i64 * 1000) }))
    }
}
