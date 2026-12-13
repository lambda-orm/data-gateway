//! The code of a schema and the structure of its databases (orig: `adminService.build`, `commandService.structure`;
//! docs/CLI.md §3.2): what `dgw build` and `dgw read` use, and the IDE.
//!
//! `build` is the code of an application that consumes the gateway with its Node client
//! (`@lambdaorm/data-gateway-client-node`, lambdaorm-cli's `NodeLanguage::for_client`): `model.ts`, `queries.ts` and a
//! repository per entity, taking the client, under `<paths.src>/node/<paths.domain>` (`src/node/domain`). It answers the files; with
//! `write`, in the workspace too: the model and the queries rewritten, a repository only when it is not there (it is
//! the user's once written). No package is installed: that is for the project that uses the code.
//!
//! With `language` go, csharp, java or kotlin, the code for the client of that language (lambdaorm-base's
//! `ClientCodeBuilder`): the model (a struct or a class per entity, the values of the enums as constants) and a repository
//! per entity on the `Repository` of the client, in the package (Go, Java, Kotlin) or namespace (C#) of `namespace`, by
//! default the one of `paths.domain` (`countries/domain`: `domain` in Go, `countries.domain` in Java and Kotlin,
//! `Countries.Domain` in C#). With `rust`, `model.rs` (a serde struct per entity and its metamodel for the typed
//! queries of the client, the one of `lambdaorm build -l rust`), a `<entity>_repository.rs` per entity and `mod.rs`.
//! With `python`, `model.py` (a dataclass per entity and its metamodel for the typed queries of the client), a
//! `<entity>_repository.py` per entity and `__init__.py`.
//! With `jpa` (java, kotlin), the classes carry the annotations of JPA the provider of the
//! gateway (`data-gateway-jpa`) reads: `@Entity(name)`, `@Id`, `@GeneratedValue`, `@OneToMany`, `@ManyToOne`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use lambdaorm::{FileStore, QueryOptions};
use lambdaorm_base::{ClientCodeBuilder, ClientCodeOptions, ClientLanguage};
use lambdaorm_cli::domain::ports::PackageManager;
use lambdaorm_cli::languages::node::NodeLanguage;
use serde_json::{Value, json};

use super::{AdminService, tracing_info, write_atomic};
use crate::application::schemas::now_iso;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};

/// The files the code builder writes, kept in memory (as if the folder were empty: every repository is made)
#[derive(Debug)]
struct Captured {
    files: Mutex<BTreeMap<PathBuf, Vec<u8>>>,
}

impl FileStore for Captured {
    fn exists(&self, path: &Path) -> bool {
        self.files.lock().expect("files").contains_key(path)
    }
    fn read(&self, path: &Path) -> std::io::Result<Vec<u8>> {
        self.files
            .lock()
            .expect("files")
            .get(path)
            .cloned()
            .ok_or_else(|| std::io::Error::from(std::io::ErrorKind::NotFound))
    }
    fn read_to_string(&self, path: &Path) -> std::io::Result<String> {
        String::from_utf8(self.read(path)?).map_err(std::io::Error::other)
    }
    fn write(&self, path: &Path, content: &[u8]) -> std::io::Result<()> {
        self.files
            .lock()
            .expect("files")
            .insert(path.to_owned(), content.to_vec());
        Ok(())
    }
    fn create_dir_all(&self, _path: &Path) -> std::io::Result<()> {
        Ok(())
    }
    fn remove_file(&self, path: &Path) -> std::io::Result<()> {
        self.files.lock().expect("files").remove(path);
        Ok(())
    }
}

/// No package manager: the gateway installs nothing
#[derive(Debug)]
struct NoPackages;

impl PackageManager for NoPackages {
    fn version(&self, _name: &str, _workspace: &Path) -> String {
        String::new()
    }
    fn run(&self, _workspace: &Path, args: &[&str]) -> Result<(), String> {
        Err(format!("the gateway doesn't run npm {}", args.join(" ")))
    }
}

/// A file built: its path in the workspace and its content; written: created, updated, kept (or none)
pub struct BuiltFile {
    pub path: String,
    pub content: Vec<u8>,
    pub written: Option<&'static str>,
}

pub struct Built {
    pub language: String,
    /// the folder of the code in the workspace (src/node/domain)
    pub base: String,
    pub files: Vec<BuiltFile>,
}

impl Built {
    /// The answer of POST …/build: the files, their size and what was written; with content, their text too
    pub fn to_json(&self, content: bool) -> Value {
        let files: Vec<Value> = self
            .files
            .iter()
            .map(|f| {
                let mut file = json!({ "path": f.path, "bytes": f.content.len() });
                if let Some(written) = f.written {
                    file["written"] = Value::from(written);
                }
                if content {
                    file["content"] = Value::from(String::from_utf8_lossy(&f.content).into_owned());
                }
                file
            })
            .collect();
        json!({ "language": self.language, "base": self.base, "files": files })
    }
}

fn flag(body: &Value, key: &str, default: bool) -> GatewayResult<bool> {
    match body.get(key) {
        None | Some(Value::Null) => Ok(default),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(GatewayError::new(
            400,
            "ValidationError",
            format!("{key} is true or false"),
        )),
    }
}

impl AdminService {
    /// The code of the domain for a language, as `lambdaorm build` (sourceCode.write): { language: node, model,
    /// repositories (both by default), view: a view.role (its domain), allRoles: each role of the view in its folder,
    /// write: also in the workspace }
    pub async fn build(&self, principal: &Principal, path: &str, body: &Value) -> GatewayResult<Built> {
        self.require(principal, "sourceCode.write", path)?;
        let language = body.get("language").and_then(Value::as_str).unwrap_or("node");
        let client = if language == "node" {
            None
        } else {
            Some(ClientLanguage::parse(language).ok_or_else(|| {
                GatewayError::new(
                    400,
                    "ValidationError",
                    "language is node, go, csharp, java, kotlin, rust or python",
                )
            })?)
        };
        let language = client.map_or("node", ClientLanguage::name);
        let namespace = body.get("namespace").and_then(Value::as_str).filter(|n| !n.is_empty());
        let (model, repositories) = (flag(body, "model", true)?, flag(body, "repositories", true)?);
        let write = flag(body, "write", false)?;
        let jpa = flag(body, "jpa", false)?;
        if jpa && !matches!(client, Some(ClientLanguage::Java | ClientLanguage::Kotlin)) {
            return Err(GatewayError::new(400, "ValidationError", "jpa is for java and kotlin"));
        }
        let all_roles = flag(body, "allRoles", false)?;
        let view = body.get("view").and_then(Value::as_str).filter(|v| !v.is_empty());
        let schema = self.schema(path)?;
        let _guard = if write { Some(self.lock.lock().await) } else { None };
        let orm = schema.orm()?;
        let state = orm.state();
        let paths = state.schema.infrastructure.as_ref().and_then(|i| i.paths.as_ref());
        let pick = |configured: Option<&Option<String>>, default: &str| {
            configured
                .and_then(Clone::clone)
                .filter(|p| !p.is_empty())
                .unwrap_or_else(|| default.to_owned())
        };
        let domain_path = pick(paths.map(|p| &p.domain), "domain");
        let base = format!("{}/{language}/{domain_path}", pick(paths.map(|p| &p.src), "src")).replace("//", "/");
        let options: Vec<String> = [(model, "model"), (repositories, "repositories")]
            .iter()
            .filter(|(on, _)| *on)
            .map(|(_, o)| (*o).to_owned())
            .collect();
        let files = Arc::new(Captured {
            files: Mutex::new(BTreeMap::new()),
        });
        let node = NodeLanguage::for_client(Arc::clone(&files) as Arc<dyn FileStore>, Arc::new(NoPackages));
        let invalid = |e: String| GatewayError::new(400, "ValidationError", e);
        let base_dir = PathBuf::from(&base);
        // the code of a client of another language, in a folder: the model and the repositories of a view.role
        let generate = |language: ClientLanguage, dir: &Path, folder: &str, view: Option<&str>| -> GatewayResult<()> {
            let domain = state.get_schema_domain(view).map_err(|e| invalid(e.to_string()))?;
            let namespace = namespace.map_or_else(|| language.namespace_of(folder), str::to_owned);
            let generated = ClientCodeBuilder::new(language)
                .files(
                    &domain,
                    &ClientCodeOptions {
                        model,
                        repositories,
                        namespace: &namespace,
                        view,
                        jpa,
                    },
                )
                .map_err(|e| invalid(e.to_string()))?;
            let mut captured = files.files.lock().expect("files");
            for file in generated {
                captured.insert(dir.join(file.file), file.content.into_bytes());
            }
            Ok(())
        };
        if all_roles {
            let view = view.ok_or_else(|| invalid("allRoles needs a view (a view with roles)".into()))?;
            let roles: Vec<String> = state
                .views()
                .names()
                .iter()
                .filter(|p| p.starts_with(&format!("{view}.")))
                .cloned()
                .collect();
            if roles.is_empty() {
                return Err(invalid(format!("the view {view} has no roles")));
            }
            for role in &roles {
                if let Some(language) = client {
                    let name = &role[view.len() + 1..];
                    generate(
                        language,
                        &base_dir.join(name),
                        &format!("{domain_path}/{name}"),
                        Some(role),
                    )?;
                    continue;
                }
                node.build_domain(
                    state,
                    &base_dir.join(&role[view.len() + 1..]),
                    &state.schema,
                    &options,
                    Some(role),
                )
                .map_err(invalid)?;
            }
        } else if let Some(language) = client {
            generate(language, &base_dir, &domain_path, view)?;
        } else {
            node.build_domain(state, &base_dir, &state.schema, &options, view)
                .map_err(invalid)?;
        }
        let captured = std::mem::take(&mut *files.files.lock().expect("files"));
        let mut built = Vec::with_capacity(captured.len());
        for (file, content) in captured {
            let relative = file.to_string_lossy().replace('\\', "/");
            let written = if write {
                let target = schema.workspace.join(&file);
                let existed = target.exists();
                // a repository is the user's once written
                let repository = ClientCodeBuilder::is_repository(&relative);
                if existed && repository {
                    built.push(BuiltFile {
                        path: relative,
                        content,
                        written: Some("kept"),
                    });
                    continue;
                }
                if let Some(dir) = target.parent() {
                    std::fs::create_dir_all(dir).map_err(|e| GatewayError::internal(e.to_string()))?;
                }
                write_atomic(&target, &content)?;
                Some(if existed { "updated" } else { "created" })
            } else {
                None
            };
            built.push(BuiltFile {
                path: relative,
                content,
                written,
            });
        }
        if write {
            tracing_info(&format!(
                "admin: \"{}\" built the {language} code of {} ({} files in {base})",
                principal.name,
                schema.label(),
                built.len()
            ));
            let written: Vec<String> = built.iter().map(|f| f.path.clone()).collect();
            schema.workspace_changed("code", &written);
        }
        Ok(Built {
            language: language.to_owned(),
            base,
            files: built,
        })
    }

    /// The databases of a source (none: every source of the stage) as λORM reads them (infrastructure.read): their
    /// tables, columns, keys and relations, in a stage (the first one by default), without writing anything
    pub async fn structure(
        &self,
        principal: &Principal,
        path: &str,
        source: Option<&str>,
        stage: Option<&str>,
    ) -> GatewayResult<Value> {
        self.require(principal, "infrastructure.read", path)?;
        let schema = self.schema(path)?;
        let orm = schema.orm()?;
        let stages: Vec<String> = orm.state().get_schema_stages().iter().map(|s| s.name.clone()).collect();
        let stage = match stage.filter(|s| !s.is_empty()) {
            Some(s) if stages.iter().any(|n| n == s) => s.to_owned(),
            Some(s) => {
                return Err(GatewayError::new(
                    400,
                    "ValidationError",
                    format!("unknown stage \"{s}\" ({})", stages.join(", ")),
                ));
            }
            None => stages.first().cloned().unwrap_or_default(),
        };
        let options = QueryOptions {
            stage: Some(stage.clone()),
            sources: source.map(|s| vec![s.to_owned()]),
            ..QueryOptions::default()
        };
        let mappings = Box::pin(orm.stage_read(&options)).await?;
        let mappings = serde_json::to_value(&mappings).map_err(|e| GatewayError::internal(e.to_string()))?;
        let mut out = json!({ "stage": stage, "mappings": mappings, "readAt": now_iso() });
        if let Some(source) = source {
            out["source"] = Value::from(source);
        }
        Ok(out)
    }
}
