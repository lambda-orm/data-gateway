//! A source removed with what is only its own (domain/source_removal.rs): first what that is, then what was chosen of
//! it, in one write. All of it, or nothing when the schema doesn't load without it.

use serde_json::{Value, json};

use super::projects::is_workspace_config_file;
use super::view_files::FileChange;
use super::{AdminService, tracing_info, version_of};
use crate::application::schemas::ServedSchema;
use crate::domain::auth::Principal;
use crate::domain::error::{GatewayError, GatewayResult};
use crate::domain::source_removal::{Chosen, Project, Related, related, without};

/// The projects of the application, each with its content: that of its file, or what is written in the schema
fn projects_of(schema: &ServedSchema, written: &Value) -> GatewayResult<Vec<Project>> {
    written
        .pointer("/application/projects")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|project| Some((project["name"].as_str()?.to_owned(), project)))
        .map(|(name, project)| {
            let file = project["file"].as_str().filter(|f| is_workspace_config_file(f));
            let content = match file {
                None => project["content"].clone(),
                // one that can't be read is not offered: what it works with isn't known
                Some(file) => std::fs::read_to_string(schema.workspace.join(file))
                    .ok()
                    .and_then(|text| serde_yaml_ng::from_str::<Value>(&text).ok())
                    .map_or(Value::Null, |read| read["content"].clone()),
            };
            Ok(Project {
                name,
                file: file.map(str::to_owned),
                content,
            })
        })
        .collect()
}

impl AdminService {
    fn related_to(schema: &ServedSchema, written: &Value, complete: &Value, source: &str) -> GatewayResult<Related> {
        related(complete, source, &projects_of(schema, written)?)
            .ok_or_else(|| GatewayError::not_found(format!("no source \"{source}\" in \"{}\"", schema.label())))
    }

    /// What is only of a source, to choose what goes with it; `version` is the one of the schema it was read from
    pub fn source_related(&self, principal: &Principal, path: &str, source: &str) -> GatewayResult<Value> {
        for permission in ["infrastructure.read", "domain.read", "application.read"] {
            self.require(principal, permission, path)?;
        }
        let schema = self.schema(path)?;
        let text = Self::read_file(&schema, path)?;
        let written = Self::parsed(&text)?;
        let complete = super::view_files::with_views(written.clone(), &schema.workspace);
        let mut found = Self::related_to(&schema, &written, &complete, source)?.to_json();
        found["source"] = Value::from(source);
        found["version"] = Value::from(version_of(text.as_bytes()));
        Ok(found)
    }

    /// Removes a source, its rules in the stages and what the body chooses: `views`, `projects`, `entities`, `mapping`.
    /// With `version`, only if the schema is still the one that was read.
    pub async fn remove_source(
        &self,
        principal: &Principal,
        path: &str,
        source: &str,
        body: &Value,
    ) -> GatewayResult<Value> {
        let chosen: Chosen = serde_json::from_value(body.clone()).map_err(|e| {
            GatewayError::bad_request(format!("views, projects, entities and mapping are true or false: {e}"))
        })?;
        for (needed, permission) in [
            (true, "infrastructure.write"),
            (chosen.entities, "domain.write"),
            (chosen.projects, "application.write"),
        ] {
            if needed {
                self.require(principal, permission, path)?;
            }
        }
        let schema = self.schema(path)?;
        let _guard = self.lock.lock().await;
        let before = Self::read_file(&schema, path)?;
        let version = version_of(before.as_bytes());
        if let Some(read) = body["version"].as_str().filter(|read| *read != version) {
            return Err(GatewayError::new(
                412,
                "PreconditionFailedError",
                format!("the schema changed since it was read ({read}): look again at what goes with {source}"),
            )
            .with_details(json!({ "version": version })));
        }
        let written = Self::parsed(&before)?;
        let complete = super::view_files::with_views(written.clone(), &schema.workspace);
        let found = Self::related_to(&schema, &written, &complete, source)?;
        // λORM refuses a view that names an entity that is not there
        if chosen.entities && !chosen.views && !found.views.is_empty() {
            let views: Vec<&str> = found.views.iter().map(|v| v.name.as_str()).collect();
            return Err(GatewayError::bad_request(format!(
                "the views {} name entities of {source}: to remove the entities, remove views too",
                views.join(", ")
            )));
        }
        let after = without(&complete, source, &found, chosen);
        // the file of a project that goes, unless another one has it too
        let kept: Vec<&str> = after
            .pointer("/application/projects")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|p| p["file"].as_str())
            .collect();
        let files = found
            .projects
            .iter()
            .filter(|_| chosen.projects)
            .filter_map(|(_, file)| file.clone())
            .filter(|file| !kept.contains(&file.as_str()))
            .map(|file| FileChange { file, content: None })
            .collect();
        let text = self
            .save_complete(&schema, &before, &written, &complete, &after, files)
            .await?;
        let after_version = version_of(text.as_bytes());
        self.changed(
            principal,
            &schema,
            json!({
                "kind": "schema.patch",
                "target": format!("infrastructure/sources/{source}"),
                "op": "remove",
                "diff": super::history::json_diff(&complete, &after, ""),
                "version": { "before": super::history::short(&version), "after": super::history::short(&after_version) }
            }),
            Some(&super::history::short(&after_version)),
        );
        let what: Vec<&str> = [
            (chosen.views, "views"),
            (chosen.projects, "projects"),
            (chosen.entities, "entities"),
            (chosen.mapping, "mapping"),
        ]
        .into_iter()
        .filter_map(|(yes, name)| yes.then_some(name))
        .collect();
        tracing_info(&format!(
            "admin: \"{}\" removed the source {source} of {} with its: {}",
            principal.name,
            schema.label(),
            if what.is_empty() {
                "nothing else".to_owned()
            } else {
                what.join(", ")
            }
        ));
        Ok(json!({ "version": after_version }))
    }
}
