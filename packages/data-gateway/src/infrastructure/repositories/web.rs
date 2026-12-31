//! What the places that speak HTTP have in common

use super::{MAX_BYTES, failed, too_large};
use crate::domain::error::GatewayResult;
use crate::infrastructure::outgoing;

pub(super) use crate::infrastructure::outgoing::{encoded, encoded_path};

pub(super) fn client() -> GatewayResult<reqwest::Client> {
    outgoing::client().map_err(failed)
}

/// The body of the answer; none: it isn't there
pub(super) async fn sent(who: &str, request: reqwest::RequestBuilder) -> GatewayResult<Option<Vec<u8>>> {
    let answer = outgoing::sent(request, MAX_BYTES)
        .await
        .map_err(|e| failed(format!("{who}: {e}")))?;
    // Azure says there which one it is
    let code = answer.headers.get("x-ms-error-code").and_then(|c| c.to_str().ok());
    let code = code.map(|c| format!(" ({c})")).unwrap_or_default();
    match answer.status {
        200..=299 => answer.body.map(Some).ok_or_else(too_large),
        404 => Ok(None),
        401 | 403 => Err(failed(format!("{who} refuses its credential, or it is missing{code}"))),
        status => Err(failed(format!("{who} answers {status}{code}"))),
    }
}
