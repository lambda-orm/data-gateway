//! The files of some properties (docs/FILES_AND_PANELS.md §1): the storages (S3, Azure Blob) and the properties whose
//! value is the key of an object of one. The gateway only signs URLs of short life; the bytes go between who uploads or
//! reads and the storage. Signed here, without the SDKs: SigV4 in the query string of S3 (AWS, MinIO, R2…) and the
//! service SAS of Azure Blob (orig: `urlSigners.ts`, `configReader.ts` files).

use std::collections::BTreeMap;

use base64::Engine;
use ring::hmac;
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::config::{parse_duration, parse_size};

/// The storages and the properties that keep their keys (`Entity.property` → the name of its storage)
#[derive(Clone, Debug, Default)]
pub struct FilesConfig {
    pub storages: BTreeMap<String, FileStorage>,
    pub properties: BTreeMap<String, String>,
}

/// A storage: how it signs and what it takes
#[derive(Clone, Debug)]
pub struct FileStorage {
    pub signer: Signer,
    /// the keys it creates go under this
    pub prefix: String,
    pub max_bytes: u64,
    /// the types it takes (image/png); none, any
    pub types: Option<Vec<String>>,
    /// the life of a URL it signs
    pub expires_ms: u64,
}

#[derive(Clone, Debug)]
pub enum Signer {
    S3 {
        bucket: String,
        region: String,
        /// another S3 (MinIO, R2…): its URL, the bucket in the path; without it, AWS with the bucket in the host
        endpoint: Option<String>,
        access_key_id: String,
        secret_access_key: String,
    },
    AzureBlob {
        account: String,
        container: String,
        account_key: String,
        /// another Blob service (Azurite); without it, https://<account>.blob.core.windows.net
        endpoint: Option<String>,
    },
}

/// A request signed for a storage: its URL, its method and the headers it must send as signed
#[derive(Clone, Debug)]
pub struct SignedRequest {
    pub url: String,
    pub method: &'static str,
    pub headers: BTreeMap<String, String>,
}

fn is_name(text: &str) -> bool {
    let mut chars = text.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `Entity.property`
pub fn is_property(text: &str) -> bool {
    text.split_once('.').is_some_and(|(e, p)| is_name(e) && is_name(p))
}

/// The section `files` (global, or of a schema): its problems in issues
pub fn read_files(raw: Option<&Value>, key: &str, issues: &mut Vec<String>) -> FilesConfig {
    let mut out = FilesConfig::default();
    let Some(raw) = raw.filter(|v| !v.is_null()) else {
        return out;
    };
    let Some(raw) = raw.as_object() else {
        issues.push(format!("{key} must be an object: {{ storages, properties }}"));
        return out;
    };
    if let Some(storages) = raw.get("storages").and_then(Value::as_object) {
        for (name, entry) in storages {
            let at = format!("{key}.storages.{name}");
            let Some(entry) = entry.as_object() else {
                issues.push(format!("{at} must be an object"));
                continue;
            };
            let text = |field: &str| entry.get(field).and_then(Value::as_str).map(str::trim).unwrap_or("");
            let mut need = |field: &str| {
                let value = text(field);
                if value.is_empty() {
                    issues.push(format!("{at}.{field} is required (a variable not given?)"));
                }
                value.to_owned()
            };
            let endpoint = entry.get("endpoint").and_then(Value::as_str).map(str::to_owned);
            let signer = match entry.get("type").and_then(Value::as_str) {
                Some("s3") => Signer::S3 {
                    bucket: need("bucket"),
                    region: Some(text("region"))
                        .filter(|r| !r.is_empty())
                        .unwrap_or("us-east-1")
                        .to_owned(),
                    endpoint: endpoint.clone(),
                    access_key_id: need("accessKeyId"),
                    secret_access_key: need("secretAccessKey"),
                },
                Some("azureBlob") => Signer::AzureBlob {
                    account: need("account"),
                    container: need("container"),
                    account_key: need("accountKey"),
                    endpoint: endpoint.clone(),
                },
                _ => {
                    issues.push(format!("{at}.type must be s3 or azureBlob"));
                    continue;
                }
            };
            if let Some(endpoint) = &endpoint
                && split_url(endpoint).is_none()
            {
                issues.push(format!("{at}.endpoint \"{endpoint}\" is not an http(s) URL"));
            }
            let types = match entry.get("types") {
                None | Some(Value::Null) => None,
                Some(Value::Array(list)) => Some(
                    list.iter()
                        .map(|t| t.as_str().map_or_else(|| t.to_string(), str::to_owned))
                        .collect(),
                ),
                Some(_) => {
                    issues.push(format!("{at}.types must be a list (image/png)"));
                    None
                }
            };
            let max_bytes = match entry.get("maxBytes") {
                None | Some(Value::Null) => 10 * 1024 * 1024,
                Some(v) => parse_size(v).map_or_else(
                    || {
                        issues.push(format!("{at}.maxBytes: a size (bytes, or 512kb, 10MB)"));
                        10 * 1024 * 1024
                    },
                    |n| n as u64,
                ),
            };
            let expires_ms = match entry.get("expires") {
                None | Some(Value::Null) => 5 * 60_000,
                Some(v) => parse_duration(v).unwrap_or_else(|| {
                    issues.push(format!("{at}.expires: a duration (ms, or 30s, 5m, 12h)"));
                    5 * 60_000
                }),
            };
            out.storages.insert(
                name.clone(),
                FileStorage {
                    signer,
                    prefix: text("prefix").trim_start_matches('/').to_owned(),
                    max_bytes,
                    types,
                    expires_ms,
                },
            );
        }
    }
    if let Some(properties) = raw.get("properties").and_then(Value::as_object) {
        for (property, storage) in properties {
            if !is_property(property) {
                issues.push(format!("{key}.properties: \"{property}\" must be Entity.property"));
                continue;
            }
            match storage.as_str() {
                Some(name) if out.storages.contains_key(name) => {
                    out.properties.insert(property.clone(), name.to_owned());
                }
                _ => issues.push(format!(
                    "{key}.properties.{property}: \"{}\" is not one of its storages",
                    storage.as_str().unwrap_or_default()
                )),
            }
        }
    }
    out
}

/// (protocol, host, path without its last /) of an http(s) URL
fn split_url(url: &str) -> Option<(&str, &str, &str)> {
    let (protocol, rest) = url.split_once("://")?;
    if protocol != "http" && protocol != "https" {
        return None;
    }
    let (host, path) = rest.split_once('/').map_or((rest, ""), |(h, p)| (h, p));
    if host.is_empty() {
        return None;
    }
    let path = path.split(['?', '#']).next().unwrap_or_default().trim_end_matches('/');
    Some((protocol, host, path))
}

/// RFC 3986, as SigV4 wants it: everything but A-Z a-z 0-9 - _ . ~ (and / in a path) percent-encoded
pub fn encode(text: &str, path: bool) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') || (path && b == b'/') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn sha256_hex(text: &str) -> String {
    hex(&Sha256::digest(text.as_bytes()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hmac_of(key: &[u8], text: &str) -> Vec<u8> {
    hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, key), text.as_bytes())
        .as_ref()
        .to_vec()
}

/// `YYYY-MM-DDTHH:MM:SS.mmmZ` → `YYYY-MM-DDTHH:MM:SSZ`
fn without_ms(iso: &str) -> String {
    match iso.find('.') {
        Some(dot) => format!("{}Z", &iso[..dot]),
        None => iso.to_owned(),
    }
}

impl Signer {
    /// A URL to upload key: S3 signs its type and its size, so neither can change
    pub fn upload(
        &self,
        key: &str,
        kind: &str,
        size: u64,
        expires_secs: u64,
        now_ms: i64,
        iso: fn(i64) -> String,
    ) -> SignedRequest {
        match self {
            Signer::S3 { .. } => self.s3(
                "PUT",
                key,
                expires_secs,
                &[("Content-Type", kind.to_owned()), ("Content-Length", size.to_string())],
                &iso(now_ms),
            ),
            Signer::AzureBlob { .. } => SignedRequest {
                url: format!(
                    "{}?{}",
                    self.azure_url(key),
                    self.sas(key, "cw", expires_secs, now_ms, iso)
                ),
                method: "PUT",
                headers: BTreeMap::from([
                    ("x-ms-blob-type".to_owned(), "BlockBlob".to_owned()),
                    ("Content-Type".to_owned(), kind.to_owned()),
                ]),
            },
        }
    }

    /// A URL to read key
    pub fn read(&self, key: &str, expires_secs: u64, now_ms: i64, iso: fn(i64) -> String) -> SignedRequest {
        match self {
            Signer::S3 { .. } => self.s3("GET", key, expires_secs, &[], &iso(now_ms)),
            Signer::AzureBlob { .. } => SignedRequest {
                url: format!(
                    "{}?{}",
                    self.azure_url(key),
                    self.sas(key, "r", expires_secs, now_ms, iso)
                ),
                method: "GET",
                headers: BTreeMap::new(),
            },
        }
    }

    /// The presigned URL (SigV4, in the query string) of method on key, with the headers it signs besides host
    fn s3(
        &self,
        method: &'static str,
        key: &str,
        expires_secs: u64,
        headers: &[(&str, String)],
        now_iso: &str,
    ) -> SignedRequest {
        let Signer::S3 {
            bucket,
            region,
            endpoint,
            access_key_id,
            secret_access_key,
        } = self
        else {
            unreachable!("s3 is of an S3 storage");
        };
        let (host, origin, path) = match endpoint.as_deref().and_then(split_url) {
            Some((protocol, host, base)) => {
                let base = if base.is_empty() {
                    String::new()
                } else {
                    format!("/{base}")
                };
                (
                    host.to_owned(),
                    format!("{protocol}://{host}"),
                    format!("{base}/{}/{}", encode(bucket, false), encode(key, true)),
                )
            }
            None => {
                // us-east-1 answers at the global endpoint (the one of the examples of AWS)
                let host = if region == "us-east-1" {
                    format!("{bucket}.s3.amazonaws.com")
                } else {
                    format!("{bucket}.s3.{region}.amazonaws.com")
                };
                (
                    host.clone(),
                    format!("https://{host}"),
                    format!("/{}", encode(key, true)),
                )
            }
        };
        let time: String = without_ms(now_iso).chars().filter(|c| *c != '-' && *c != ':').collect();
        let day = &time[..8];
        let scope = format!("{day}/{region}/s3/aws4_request");
        let mut signed: BTreeMap<String, String> = BTreeMap::from([("host".to_owned(), host)]);
        for (name, value) in headers {
            signed.insert(name.to_lowercase(), value.trim().to_owned());
        }
        let names: Vec<&str> = signed.keys().map(String::as_str).collect();
        let query = BTreeMap::from([
            ("X-Amz-Algorithm", "AWS4-HMAC-SHA256".to_owned()),
            ("X-Amz-Credential", format!("{access_key_id}/{scope}")),
            ("X-Amz-Date", time.clone()),
            ("X-Amz-Expires", expires_secs.to_string()),
            ("X-Amz-SignedHeaders", names.join(";")),
        ]);
        let canonical_query = query
            .iter()
            .map(|(k, v)| format!("{}={}", encode(k, false), encode(v, false)))
            .collect::<Vec<_>>()
            .join("&");
        let canonical_headers: String = signed.iter().map(|(n, v)| format!("{n}:{v}\n")).collect();
        let canonical = [
            method,
            &path,
            &canonical_query,
            &canonical_headers,
            &names.join(";"),
            "UNSIGNED-PAYLOAD",
        ]
        .join("\n");
        let to_sign = ["AWS4-HMAC-SHA256", &time, &scope, &sha256_hex(&canonical)].join("\n");
        let mut signing = hmac_of(format!("AWS4{secret_access_key}").as_bytes(), day);
        for part in [region.as_str(), "s3", "aws4_request"] {
            signing = hmac_of(&signing, part);
        }
        let signature = hex(&hmac_of(&signing, &to_sign));
        SignedRequest {
            url: format!("{origin}{path}?{canonical_query}&X-Amz-Signature={signature}"),
            method,
            headers: headers.iter().map(|(n, v)| ((*n).to_owned(), v.clone())).collect(),
        }
    }

    fn azure_url(&self, key: &str) -> String {
        let Signer::AzureBlob {
            account,
            container,
            endpoint,
            ..
        } = self
        else {
            unreachable!("azure_url is of an Azure Blob storage");
        };
        let base = endpoint
            .clone()
            .unwrap_or_else(|| format!("https://{account}.blob.core.windows.net"));
        format!(
            "{}/{}/{}",
            base.trim_end_matches('/'),
            encode(container, false),
            encode(key, true)
        )
    }

    /// The service SAS of a blob (version 2022-11-02): permissions from a minute ago to expires_secs from now
    fn sas(&self, key: &str, permissions: &str, expires_secs: u64, now_ms: i64, iso: fn(i64) -> String) -> String {
        const VERSION: &str = "2022-11-02";
        let Signer::AzureBlob {
            account,
            container,
            account_key,
            ..
        } = self
        else {
            unreachable!("sas is of an Azure Blob storage");
        };
        let start = without_ms(&iso(now_ms - 60_000));
        let end = without_ms(&iso(now_ms + expires_secs as i64 * 1000));
        let resource = format!("/blob/{account}/{container}/{key}");
        // the fields of a service SAS of version 2020-12-06 and later, in their order
        let to_sign = [
            permissions,
            &start,
            &end,
            &resource,
            "",
            "",
            "https,http",
            VERSION,
            "b",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
        ]
        .join("\n");
        let key_bytes = base64::engine::general_purpose::STANDARD
            .decode(account_key)
            .unwrap_or_default();
        let signature = base64::engine::general_purpose::STANDARD.encode(hmac_of(&key_bytes, &to_sign));
        let form = |v: &str| encode(v, false);
        format!(
            "sv={VERSION}&st={}&se={}&sr=b&sp={}&spr={}&sig={}",
            form(&start),
            form(&end),
            form(permissions),
            form("https,http"),
            form(&signature)
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn iso(ms: i64) -> String {
        // 2013-05-24T00:00:00Z, the date of the example of AWS
        assert_eq!(ms, 1_369_353_600_000);
        "2013-05-24T00:00:00.000Z".to_owned()
    }

    /// the example of AWS (GET of test.txt, presigned for 86400 s) gives its signature
    #[test]
    fn s3_signs_as_the_example_of_aws() {
        let signer = Signer::S3 {
            bucket: "examplebucket".into(),
            region: "us-east-1".into(),
            endpoint: None,
            access_key_id: "AKIAIOSFODNN7EXAMPLE".into(),
            secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
        };
        let signed = signer.read("test.txt", 86_400, 1_369_353_600_000, iso);
        assert!(
            signed
                .url
                .starts_with("https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=")
        );
        assert!(
            signed
                .url
                .ends_with("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"),
            "{}",
            signed.url
        );
    }

    #[test]
    fn reads_its_storages_and_properties() {
        let mut issues = Vec::new();
        let files = read_files(
            Some(&json!({
                "storages": { "pictures": { "type": "s3", "bucket": "b", "accessKeyId": "a", "secretAccessKey": "s",
                    "endpoint": "http://127.0.0.1:19900", "prefix": "/categories/", "maxBytes": "1MB",
                    "types": ["image/png"], "expires": "5m" } },
                "properties": { "Categories.name": "pictures", "Bad": "pictures", "Products.name": "nope" }
            })),
            "files",
            &mut issues,
        );
        let storage = &files.storages["pictures"];
        assert_eq!(storage.max_bytes, 1_048_576);
        assert_eq!(storage.expires_ms, 300_000);
        assert_eq!(storage.prefix, "categories/");
        assert_eq!(files.properties.len(), 1);
        assert_eq!(issues.len(), 2, "{issues:?}");
        let signed = storage
            .signer
            .upload("categories/k.png", "image/png", 10, 300, 1_369_353_600_000, iso);
        assert!(signed.url.starts_with("http://127.0.0.1:19900/b/categories/k.png?"));
        assert!(
            signed
                .url
                .contains("X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost")
        );
    }
}
