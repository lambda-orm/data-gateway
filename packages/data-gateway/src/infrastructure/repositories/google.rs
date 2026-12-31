//! Google Cloud Storage, by its JSON API, with the key of a service account

use futures::future::BoxFuture;
use reqwest::Method;
use serde_json::Value;

use super::listed::{Entry, Place};
use super::web::{client, encoded, sent};
use super::{ByFile, failed};
use crate::application::admin::settings::RepositoryConfig;
use crate::domain::error::GatewayResult;
use crate::infrastructure::identity::google_token;

const WHO: &str = "Google Cloud Storage";
const SCOPE: &str = "https://www.googleapis.com/auth/devstorage.read_write";

pub(super) struct Google {
    client: reqwest::Client,
    endpoint: String,
    bucket: String,
    /// what goes before the names: `folder/`
    prefix: String,
    /// none: an emulator, that asks for nothing
    token: Option<String>,
}

pub(super) async fn open(config: &RepositoryConfig) -> GatewayResult<Google> {
    let client = client()?;
    let key = config.get("serviceAccountKey");
    let token = if key.is_empty() {
        None
    } else {
        let token = google_token(&key, SCOPE).await;
        Some(token.map_err(|e| failed(format!("its serviceAccountKey: {e}")))?.value)
    };
    Ok(Google {
        endpoint: config
            .or("endpoint", "https://storage.googleapis.com")
            .trim_end_matches('/')
            .to_owned(),
        bucket: config.get("bucket"),
        prefix: config.path(""),
        client,
        token,
    })
}

impl Google {
    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        let request = self.client.request(method, format!("{}{path}", self.endpoint));
        match &self.token {
            Some(token) => request.bearer_auth(token),
            None => request,
        }
    }

    /// The path of an object: its name is one segment
    fn object(&self, name: &str) -> String {
        format!(
            "/storage/v1/b/{}/o/{}",
            encoded(&self.bucket),
            encoded(&format!("{}{name}", self.prefix))
        )
    }

    fn no_bucket(&self) -> crate::domain::error::GatewayError {
        failed(format!("{WHO} has no bucket {}", self.bucket))
    }
}

impl ByFile for Google {
    fn get<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<Option<Vec<u8>>>> {
        Box::pin(async move {
            let path = format!("{}?alt=media", self.object(name));
            sent(WHO, self.request(Method::GET, &path)).await
        })
    }
}

impl Place for Google {
    fn list(&self) -> BoxFuture<'_, GatewayResult<Vec<Entry>>> {
        Box::pin(async move {
            let mut out = Vec::new();
            let mut page = String::new();
            loop {
                let mut path = format!(
                    "/storage/v1/b/{}/o?fields={}&prefix={}",
                    encoded(&self.bucket),
                    encoded("nextPageToken,items(name,size)"),
                    encoded(&self.prefix)
                );
                if !page.is_empty() {
                    path.push_str(&format!("&pageToken={}", encoded(&page)));
                }
                let Some(body) = sent(WHO, self.request(Method::GET, &path)).await? else {
                    return Err(self.no_bucket());
                };
                let body: Value = serde_json::from_slice(&body).map_err(|e| failed(format!("{WHO}: {e}")))?;
                for item in body["items"].as_array().into_iter().flatten() {
                    let name = item["name"].as_str().and_then(|n| n.strip_prefix(&self.prefix));
                    // a folder made in its console is an empty object: `schemas/`
                    if let Some(name) = name.filter(|n| !n.is_empty() && !n.ends_with('/')) {
                        let size = item["size"].as_str().and_then(|s| s.parse().ok());
                        out.push((name.to_owned(), size.unwrap_or_default()));
                    }
                }
                match body["nextPageToken"].as_str() {
                    Some(next) if !next.is_empty() => next.clone_into(&mut page),
                    _ => return Ok(out),
                }
            }
        })
    }

    fn put<'a>(&'a self, name: &'a str, content: &'a [u8]) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            let path = format!(
                "/upload/storage/v1/b/{}/o?uploadType=media&name={}",
                encoded(&self.bucket),
                encoded(&format!("{}{name}", self.prefix))
            );
            let request = self
                .request(Method::POST, &path)
                .header("Content-Type", "application/octet-stream")
                .body(content.to_vec());
            sent(WHO, request).await?.map(|_| ()).ok_or_else(|| self.no_bucket())
        })
    }

    fn delete<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            sent(WHO, self.request(Method::DELETE, &self.object(name)))
                .await
                .map(|_| ())
        })
    }
}
