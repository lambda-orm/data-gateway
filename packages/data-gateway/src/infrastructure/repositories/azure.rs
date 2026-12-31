//! Azure Blob Storage, by its REST API: signed with the key of the account, or with a token (SAS)

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::future::BoxFuture;
use reqwest::Method;

use super::listed::{Entry, Place};
use super::web::{client, encoded, encoded_path, sent};
use super::{ByFile, failed};
use crate::application::admin::settings::RepositoryConfig;
use crate::domain::error::GatewayResult;

const VERSION: &str = "2021-12-02";
const WHO: &str = "Azure Blob Storage";

enum Credential {
    Key(ring::hmac::Key),
    Sas(String),
}

pub(super) struct Azure {
    client: reqwest::Client,
    account: String,
    container: String,
    /// the address of its container
    base: String,
    /// what goes before the names: `folder/`
    prefix: String,
    credential: Credential,
}

pub(super) fn open(config: &RepositoryConfig) -> GatewayResult<Azure> {
    let (account, container) = (config.get("account"), config.get("container"));
    let endpoint = config.or("endpoint", &format!("https://{account}.blob.core.windows.net"));
    let sas = config.get("sasToken");
    let credential = if sas.is_empty() {
        let key = STANDARD
            .decode(config.get("accountKey"))
            .map_err(|_| failed("its accountKey is not a key of Azure (base64)"))?;
        Credential::Key(ring::hmac::Key::new(ring::hmac::HMAC_SHA256, &key))
    } else {
        Credential::Sas(sas.trim_start_matches('?').to_owned())
    };
    Ok(Azure {
        client: client()?,
        base: format!("{}/{}", endpoint.trim_end_matches('/'), encoded(&container)),
        prefix: config.path(""),
        account,
        container,
        credential,
    })
}

/// What is signed. `path` is the one of the address; `headers` and `query`, in the order of their names
fn string_to_sign(
    method: &str,
    length: usize,
    headers: &[(&str, &str)],
    account: &str,
    path: &str,
    query: &[(&str, &str)],
) -> String {
    let length = if length == 0 { String::new() } else { length.to_string() };
    // Content-Encoding, Content-Language, Content-Length, Content-MD5, Content-Type, Date, If-* and Range
    let mut out = format!("{method}\n\n\n{length}\n\n\n\n\n\n\n\n\n");
    for (name, value) in headers {
        out.push_str(&format!("{name}:{value}\n"));
    }
    out.push_str(&format!("/{account}{path}"));
    for (name, value) in query {
        out.push_str(&format!("\n{name}:{value}"));
    }
    out
}

impl Azure {
    /// `query` in the order of its names
    async fn ask(
        &self,
        method: Method,
        blob: &str,
        query: &[(&str, &str)],
        body: Option<&[u8]>,
    ) -> GatewayResult<Option<Vec<u8>>> {
        let mut address = self.base.clone();
        if !blob.is_empty() {
            address.push('/');
            address.push_str(&encoded_path(blob));
        }
        let mut asked: Vec<String> = query.iter().map(|(k, v)| format!("{k}={}", encoded(v))).collect();
        let date = jiff::fmt::rfc2822::DateTimePrinter::new()
            .timestamp_to_rfc9110_string(&jiff::Timestamp::now())
            .map_err(failed)?;
        let mut headers = Vec::new();
        if body.is_some() {
            headers.push(("x-ms-blob-type", "BlockBlob"));
        }
        headers.extend([("x-ms-date", date.as_str()), ("x-ms-version", VERSION)]);
        let mut authorization = None;
        match &self.credential {
            Credential::Sas(token) => asked.push(token.clone()),
            Credential::Key(key) => {
                let url = reqwest::Url::parse(&address).map_err(|e| failed(format!("its endpoint: {e}")))?;
                let length = body.map_or(0, <[u8]>::len);
                let text = string_to_sign(method.as_str(), length, &headers, &self.account, url.path(), query);
                let signature = STANDARD.encode(ring::hmac::sign(key, text.as_bytes()));
                authorization = Some(format!("SharedKey {}:{signature}", self.account));
            }
        }
        if !asked.is_empty() {
            address = format!("{address}?{}", asked.join("&"));
        }
        let mut request = self.client.request(method, address);
        for (name, value) in headers {
            request = request.header(name, value);
        }
        if let Some(authorization) = authorization {
            request = request.header("Authorization", authorization);
        }
        if let Some(body) = body {
            request = request.body(body.to_vec());
        }
        sent(WHO, request).await
    }
}

/// What is between `<name …>` and `</name>`, and what goes after it
fn element<'a>(xml: &'a str, name: &str) -> Option<(&'a str, &'a str)> {
    let mut from = 0;
    loop {
        let start = from + xml[from..].find(&format!("<{name}"))? + name.len() + 1;
        // `<Blob>` is not `<Blobs>`, and `<NextMarker />` has nothing
        if xml[start..].starts_with(['>', ' ']) {
            let open = start + xml[start..].find('>')?;
            if xml[..open].ends_with('/') {
                return None;
            }
            let end = open + xml[open..].find(&format!("</{name}>"))?;
            return Some((&xml[open + 1..end], &xml[end + name.len() + 3..]));
        }
        from = start;
    }
}

fn unescaped(text: &str) -> String {
    [
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&apos;", "'"),
        ("&amp;", "&"),
    ]
    .iter()
    .fold(text.to_owned(), |out, (from, to)| out.replace(from, to))
}

/// The blobs of a page of the list, and the marker of the next one
fn page(xml: &str) -> (Vec<Entry>, String) {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some((blob, after)) = element(rest, "Blob") {
        rest = after;
        // the folders of an account with hierarchy are listed too
        let is_folder = element(blob, "ResourceType").is_some_and(|(kind, _)| kind == "directory");
        if let Some((name, _)) = element(blob, "Name").filter(|_| !is_folder) {
            let size = element(blob, "Content-Length").and_then(|(size, _)| size.parse().ok());
            out.push((unescaped(name), size.unwrap_or_default()));
        }
    }
    let marker = element(xml, "NextMarker").map(|(marker, _)| unescaped(marker));
    (out, marker.unwrap_or_default())
}

impl ByFile for Azure {
    fn get<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<Option<Vec<u8>>>> {
        Box::pin(async move {
            self.ask(Method::GET, &format!("{}{name}", self.prefix), &[], None)
                .await
        })
    }
}

impl Place for Azure {
    fn list(&self) -> BoxFuture<'_, GatewayResult<Vec<Entry>>> {
        Box::pin(async move {
            let mut out = Vec::new();
            let mut marker = String::new();
            loop {
                let mut query = vec![("comp", "list")];
                if !marker.is_empty() {
                    query.push(("marker", marker.as_str()));
                }
                if !self.prefix.is_empty() {
                    query.push(("prefix", self.prefix.as_str()));
                }
                query.push(("restype", "container"));
                let Some(body) = self.ask(Method::GET, "", &query, None).await? else {
                    return Err(failed(format!("{WHO} has no container {}", self.container)));
                };
                let (entries, next) = page(&String::from_utf8_lossy(&body));
                out.extend(
                    entries
                        .into_iter()
                        .filter_map(|(name, size)| Some((name.strip_prefix(&self.prefix)?.to_owned(), size))),
                );
                if next.is_empty() {
                    return Ok(out);
                }
                marker = next;
            }
        })
    }

    fn put<'a>(&'a self, name: &'a str, content: &'a [u8]) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.ask(Method::PUT, &format!("{}{name}", self.prefix), &[], Some(content))
                .await?
                .map(|_| ())
                .ok_or_else(|| failed(format!("{WHO} has no container {}", self.container)))
        })
    }

    fn delete<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            self.ask(Method::DELETE, &format!("{}{name}", self.prefix), &[], None)
                .await
                .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_signed() {
        // the example of its documentation (Authorize with Shared Key)
        assert_eq!(
            string_to_sign(
                "GET",
                0,
                &[
                    ("x-ms-date", "Fri, 26 Jun 2015 23:39:12 GMT"),
                    ("x-ms-version", "2015-02-21")
                ],
                "myaccount",
                "/mycontainer",
                &[("comp", "metadata"), ("restype", "container"), ("timeout", "20")]
            ),
            "GET\n\n\n\n\n\n\n\n\n\n\n\nx-ms-date:Fri, 26 Jun 2015 23:39:12 GMT\nx-ms-version:2015-02-21\n/myaccount/mycontainer\ncomp:metadata\nrestype:container\ntimeout:20"
        );
    }

    #[test]
    fn a_page_of_the_list() {
        let xml = "<?xml version=\"1.0\"?><EnumerationResults ContainerName=\"c\"><Blobs>\
            <Blob><Name>gw/a &amp;amp; b.yaml</Name><Properties><Content-Length>12</Content-Length></Properties></Blob>\
            <Blob><Name>gw/schemas</Name><Properties><ResourceType>directory</ResourceType></Properties></Blob>\
            </Blobs><NextMarker>2!8</NextMarker></EnumerationResults>";
        assert_eq!(
            page(xml),
            (vec![("gw/a &amp; b.yaml".to_owned(), 12)], "2!8".to_owned())
        );
        assert_eq!(
            page("<EnumerationResults><Blobs /><NextMarker /></EnumerationResults>").1,
            ""
        );
    }
}
