//! What the gateway asks of other services over HTTP (the repository of its configuration, its vault)

use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(30);

pub fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(TIMEOUT)
        // its credential isn't sent to where it is redirected
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())
}

pub struct Answer {
    pub status: u16,
    pub headers: reqwest::header::HeaderMap,
    /// none: it is more than what was accepted
    pub body: Option<Vec<u8>>,
}

/// For what answers inside the machine (its identity): never by a proxy, and at once
pub fn direct_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()
        .map_err(|e| e.to_string())
}

/// The answer, with a body of `max` bytes at most. An error never has the address, that may have a credential
pub async fn sent(request: reqwest::RequestBuilder, max: usize) -> Result<Answer, String> {
    let wrong = |e: reqwest::Error| {
        let e = e.without_url();
        let mut out = e.to_string();
        let mut cause = std::error::Error::source(&e);
        while let Some(inner) = cause {
            out.push_str(&format!(": {inner}"));
            cause = inner.source();
        }
        out
    };
    let mut response = request.send().await.map_err(wrong)?;
    let (status, headers) = (response.status().as_u16(), response.headers().clone());
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(wrong)? {
        body.extend_from_slice(&chunk);
        if body.len() > max {
            return Ok(Answer {
                status,
                headers,
                body: None,
            });
        }
    }
    Ok(Answer {
        status,
        headers,
        body: Some(body),
    })
}

/// A segment of a path, or a value of the query
pub fn encoded(text: &str) -> String {
    text.bytes().fold(String::with_capacity(text.len()), |mut out, b| {
        if b.is_ascii_alphanumeric() || b"-._~()".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
        out
    })
}

/// A path, by its segments
pub fn encoded_path(path: &str) -> String {
    let segments: Vec<String> = path.split('/').filter(|s| !s.is_empty()).map(encoded).collect();
    segments.join("/")
}
