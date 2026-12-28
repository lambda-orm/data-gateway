//! The rows of a query to files of a storage of the gateway: JSON Lines, in one file or in several, compressed and
//! encrypted as the storage (or its path) says. The gateway writes them as it reads: they never go through the browser.
//!
//! It needs the action `export`, and the query runs as any other of who asks for it: its `read`, its stage and its view.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Instant;

use lambdaorm::backup::infrastructure::DefaultBackupStores;
use lambdaorm::backup::{
    BackupCompressor, BackupProtection, BackupStore, BackupStores, Compression, CompressionAlgorithm,
};
use serde_json::{Value, json};
use tokio::sync::{mpsc, watch};

use super::backups::{compression_of, encrypt_in, encryption, flag, required, text, validation};
use super::operations::{Batch, Ctx};
use super::schemas::ServedSchema;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::settings::{paths_compression, paths_encryption, storage_compression, storage_encryption};

/// What a file holds at most before it is compressed: it is in memory until it is written whole. One that would be
/// larger goes on in another.
const FILE_BYTES: u64 = 128 * 1024 * 1024;

/// Those running, by their id: how each is told to stop
pub type Running = Arc<Mutex<HashMap<String, watch::Sender<bool>>>>;

/// When a file is full
#[derive(Clone, Copy, Debug, PartialEq)]
struct Split {
    rows: u64,
    bytes: u64,
}

fn split_of(body: &Value) -> GatewayResult<Split> {
    let limit = |key: &str| match body.pointer(&format!("/split/{key}")) {
        None | Some(Value::Null) => Ok(None),
        Some(n) => n
            .as_u64()
            .filter(|n| *n > 0)
            .map(Some)
            .ok_or_else(|| validation(format!("split.{key} is a whole number greater than 0"))),
    };
    Ok(Split {
        rows: limit("rows")?.unwrap_or(u64::MAX),
        bytes: limit("bytes")?.unwrap_or(FILE_BYTES).min(FILE_BYTES),
    })
}

/// A name for every storage: it can't leave its folder
fn name_of(body: &Value) -> GatewayResult<&str> {
    let name = text(body, "name").unwrap_or("result");
    let valid = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.');
    if name.len() > 100 || name.starts_with('.') || !name.bytes().all(valid) {
        return Err(validation("name has letters, digits, - _ and . (100 at most)"));
    }
    Ok(name)
}

/// The files being written: the one in memory, and those already in the storage
struct Files {
    store: Arc<dyn BackupStore>,
    compressor: Arc<dyn BackupCompressor>,
    compression: Compression,
    /// for whom they are encrypted; None: they aren't
    protection: Option<Arc<dyn BackupProtection>>,
    /// where they go, to say it
    place: String,
    base: String,
    split: Split,
    buffer: Vec<u8>,
    /// the rows of the file in memory
    pending: u64,
    rows: u64,
    bytes: u64,
    names: Vec<String>,
    started: Instant,
}

impl Files {
    fn extension(&self) -> String {
        let compressed = match self.compression.algorithm {
            CompressionAlgorithm::None => "",
            CompressionAlgorithm::Gzip => ".gz",
            CompressionAlgorithm::Zstd => ".zst",
        };
        let encrypted = if self.protection.is_some() { ".age" } else { "" };
        format!(".jsonl{compressed}{encrypted}")
    }

    /// Whole lines, each in the file it goes to
    async fn write(&mut self, lines: &[u8]) -> GatewayResult<()> {
        for line in lines.split_inclusive(|b| *b == b'\n') {
            let full = self.pending >= self.split.rows || (self.buffer.len() + line.len()) as u64 > self.split.bytes;
            if self.pending > 0 && full {
                self.flush(false).await?;
            }
            self.buffer.extend_from_slice(line);
            self.pending += 1;
        }
        Ok(())
    }

    /// The file in memory to the storage. The only one there is has no number.
    async fn flush(&mut self, last: bool) -> GatewayResult<()> {
        let number = if last && self.names.is_empty() {
            String::new()
        } else {
            format!("_{}", self.names.len() + 1)
        };
        let name = format!("{}{number}{}", self.base, self.extension());
        let data = std::mem::take(&mut self.buffer);
        // if it can't be written, its rows aren't of any file
        let rows = std::mem::take(&mut self.pending);
        let (compressor, compression, protection) =
            (Arc::clone(&self.compressor), self.compression, self.protection.clone());
        let data = tokio::task::spawn_blocking(move || {
            let data = compressor.compress(&data, compression)?;
            match protection {
                Some(keys) => keys.encrypt(&data, false),
                None => Ok(data),
            }
        })
        .await
        .map_err(|e| GatewayError::internal(format!("a file could not be prepared: {e}")))??;
        let size = data.len() as u64;
        self.store.put(&format!("exports/{name}"), data).await?;
        self.names.push(name);
        self.rows += rows;
        self.bytes += size;
        Ok(())
    }

    fn progress(&self) -> Value {
        json!({ "@progress": { "rows": self.rows + self.pending, "files": self.names.len() } })
    }

    fn done(&self, stopped: bool) -> Value {
        json!({
            "place": self.place, "files": self.names, "rows": self.rows, "bytes": self.bytes, "stopped": stopped,
            "compression": self.compression, "encrypted": self.protection.is_some(),
            "elapsedMs": u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX)
        })
    }
}

/// The error of one, that also says what it left
fn failed(error: &Value) -> GatewayError {
    let said = |key: &str| error[key].as_str().unwrap_or_default().to_owned();
    let saved = &error["saved"];
    let mut message = said("message");
    if saved["files"].as_array().is_some_and(|files| !files.is_empty()) {
        message = format!(
            "{message} (incomplete: {} rows stayed in {} of {})",
            saved["rows"],
            saved["files"],
            said_place(saved)
        );
    }
    let status = error["status"]
        .as_u64()
        .and_then(|s| u16::try_from(s).ok())
        .unwrap_or(500);
    GatewayError::new(status, &said("error"), message)
}

fn said_place(saved: &Value) -> &str {
    saved["place"].as_str().unwrap_or_default()
}

impl ServedSchema {
    /// The storages it can leave files in: their names and their paths, never how they are reached
    pub fn export_storages(&self, ctx: &Ctx) -> GatewayResult<Value> {
        self.resolve(ctx, None)?.require(ctx, "export")?;
        let storages: Vec<Value> = self
            .settings
            .environment
            .storages()
            .iter()
            .map(|s| {
                let paths = s["paths"].as_array().into_iter().flatten();
                json!({
                    "name": s["name"], "type": s["type"], "description": s["description"],
                    "paths": paths.map(|p| &p["name"]).collect::<Vec<_>>(),
                    "encryption": storage_encryption(s, None), "pathEncryption": paths_encryption(s),
                    "compression": storage_compression(s, None), "pathCompression": paths_compression(s),
                })
            })
            .collect();
        Ok(json!({ "storages": storages }))
    }

    /// Where they go, how, and with which name
    fn export_files(&self, body: &Value) -> GatewayResult<Files> {
        let to = &body["to"];
        let storage =
            required(to, "storage").map_err(|_| validation("to says a storage: { storage, path, folder }"))?;
        let name = name_of(body)?;
        let mut written = json!({ "storage": storage });
        for key in ["path", "folder"] {
            if let Some(value) = text(to, key) {
                written[key] = value.into();
            }
        }
        let backup = h3lp::Value::from_json(&written.to_string()).map_err(|e| validation(e.to_string()))?;
        let solved = self
            .settings
            .environment
            .context(&self.path, &self.workspace)
            .destination(&backup)
            .map_err(GatewayError::bad_request)?;
        let source = lambdaorm_base::Source {
            name: "export".into(),
            backup: solved,
            ..Default::default()
        };
        let keys = encryption(&source);
        if let Some(error) = keys["error"].as_str() {
            return Err(GatewayError::conflict(error));
        }
        let encrypt = encrypt_in(flag(body, "encrypt")?, &keys)? == Some(true);
        if !encrypt && keys["required"] == true {
            return Err(GatewayError::conflict("the storage only keeps encrypted files"));
        }
        if encrypt && keys["encrypts"] != true {
            return Err(GatewayError::conflict("the storage has no keys to encrypt for"));
        }
        let place = [
            Some(storage),
            text(to, "path"),
            text(to, "folder").map(|f| f.trim_matches('/')),
        ];
        let place: Vec<&str> = place.into_iter().flatten().collect();
        // of its own: one never writes over another
        let own = &uuid::Uuid::new_v4().simple().to_string()[..8];
        Ok(Files {
            store: DefaultBackupStores.store(&source)?,
            compressor: DefaultBackupStores.compressor(),
            compression: match compression_of(body)? {
                Some(asked) => asked,
                None => DefaultBackupStores.compression(&source)?,
            },
            protection: DefaultBackupStores.protection(&source)?.filter(|_| encrypt),
            place: format!("{}/{}/exports", place.join("/"), self.path),
            base: format!("{name}-{own}"),
            split: split_of(body)?,
            buffer: Vec::new(),
            pending: 0,
            rows: 0,
            bytes: 0,
            names: Vec::new(),
            started: Instant::now(),
        })
    }

    /// Runs a query leaving its rows in files of a storage. It tells how it goes: `{"@start":{id}}`, `{"@progress":…}`
    /// and, at last, `{"@end":…}` or `{"@error":…}`; both say the files there are. Nobody listening any more stops it.
    pub async fn export(self: &Arc<Self>, ctx: &Ctx, body: &Value) -> GatewayResult<mpsc::Receiver<Value>> {
        self.resolve(ctx, body.get("options"))?.require(ctx, "export")?;
        let mut files = self.export_files(body)?;
        let mut query = json!({ "query": body["query"], "data": body["data"], "options": body["options"] });
        if let Some(options) = query["options"].as_object_mut() {
            options.remove("trace");
        }
        // a query that writes is refused here
        let mut batches = self.stream(ctx, &query).await?;
        let id = uuid::Uuid::new_v4().simple().to_string();
        let (stop, mut stopping) = watch::channel(false);
        let running = Arc::clone(&self.exports);
        running
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(id.clone(), stop);
        let (events, received) = mpsc::channel::<Value>(8);
        let (schema, ctx) = (Arc::clone(self), ctx.clone());
        tokio::spawn(async move {
            let _ = events.send(json!({ "@start": { "id": id } })).await;
            let ended = schema
                .export_rows(&ctx, &query, &mut batches, &mut files, &events, &mut stopping)
                .await;
            drop(batches);
            // what was read until it stopped or failed stays; one without rows leaves a file only if it ended well
            let kept = if files.pending > 0 || (files.names.is_empty() && matches!(ended, Ok(false))) {
                files.flush(true).await
            } else {
                Ok(())
            };
            running.lock().unwrap_or_else(PoisonError::into_inner).remove(&id);
            let last = match ended.and_then(|stopped| kept.map(|()| stopped)) {
                Ok(stopped) => json!({ "@end": files.done(stopped) }),
                Err(error) => {
                    let mut said = error.body();
                    said["status"] = error.status.into();
                    said["saved"] = files.done(false);
                    json!({ "@error": said })
                }
            };
            super::admin::tracing_info(&format!(
                "export: \"{}\" left {} rows of the schema {} in {} files of {}{}",
                ctx.principal.name,
                files.rows,
                schema.path,
                files.names.len(),
                files.place,
                if last.get("@error").is_some() {
                    ", and failed"
                } else {
                    ""
                }
            ));
            let _ = events.send(last).await;
        });
        Ok(received)
    }

    /// One that is waited for until its end: whoever stops waiting stops it
    pub async fn export_whole(self: &Arc<Self>, ctx: &Ctx, body: &Value) -> GatewayResult<Value> {
        let mut events = self.export(ctx, body).await?;
        while let Some(mut event) = events.recv().await {
            if let Some(done) = event.get_mut("@end") {
                return Ok(done.take());
            }
            if let Some(error) = event.get("@error") {
                return Err(failed(error));
            }
        }
        Err(GatewayError::internal("the export ended without saying how"))
    }

    /// Whether it was stopped before its end
    async fn export_rows(
        &self,
        ctx: &Ctx,
        query: &Value,
        batches: &mut mpsc::Receiver<GatewayResult<Batch>>,
        files: &mut Files,
        events: &mpsc::Sender<Value>,
        stopping: &mut watch::Receiver<bool>,
    ) -> GatewayResult<bool> {
        loop {
            // only a read is left halfway, never the writing of a file
            let batch = tokio::select! {
                biased;
                _ = stopping.wait_for(|stop| *stop) => return Ok(true),
                () = events.closed() => return Ok(true),
                batch = batches.recv() => batch,
            };
            let Some(batch) = batch else { return Ok(false) };
            match batch {
                Ok(batch) => files.write(&batch.lines).await?,
                // a read of several sources comes whole
                Err(error) if error.name == "StreamNotSupportedError" && files.rows + files.pending == 0 => {
                    let lines = match self.execute_rows(ctx, query).await? {
                        h3lp::Value::List(rows) => Batch::of(rows.to_vec()).await?,
                        one => Batch::of(vec![one]).await?,
                    };
                    files.write(&lines.lines).await?;
                }
                Err(error) => return Err(error),
            }
            // one nobody has read yet says enough
            let _ = events.try_send(files.progress());
        }
    }

    /// Ends one keeping the rows written until now: its last event says how many
    pub fn export_stop(&self, ctx: &Ctx, id: &str) -> GatewayResult<Value> {
        self.resolve(ctx, None)?.require(ctx, "export")?;
        let running = self.exports.lock().unwrap_or_else(PoisonError::into_inner);
        let stop = running
            .get(id)
            .ok_or_else(|| GatewayError::not_found(format!("there is no export {id} running")))?;
        stop.send_replace(true);
        Ok(json!({ "id": id, "stopping": true }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_error_says_what_stayed() {
        let mut error = json!({ "status": 502, "error": "ConnectionError", "message": "gone", "saved": { "place": "disk/shop/exports", "files": ["a_1.jsonl"], "rows": 10 } });
        let said = failed(&error);
        assert_eq!((said.status, said.name.as_str()), (502, "ConnectionError"));
        assert_eq!(
            said.message,
            "gone (incomplete: 10 rows stayed in [\"a_1.jsonl\"] of disk/shop/exports)"
        );
        error["saved"]["files"] = json!([]);
        assert_eq!(failed(&error).message, "gone");
    }

    #[test]
    fn what_is_asked() {
        assert_eq!(
            split_of(&json!({})).unwrap(),
            Split {
                rows: u64::MAX,
                bytes: FILE_BYTES
            }
        );
        assert_eq!(split_of(&json!({ "split": { "rows": 10 } })).unwrap().rows, 10);
        assert_eq!(
            split_of(&json!({ "split": { "bytes": u64::MAX } })).unwrap().bytes,
            FILE_BYTES
        );
        assert!(split_of(&json!({ "split": { "rows": 0 } })).is_err());
        assert_eq!(name_of(&json!({ "name": "Orders_2026.x" })).unwrap(), "Orders_2026.x");
        for name in ["../x", "a/b", ".hidden", "a b"] {
            assert!(name_of(&json!({ "name": name })).is_err(), "{name}");
        }
    }
}
