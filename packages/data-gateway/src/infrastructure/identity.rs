//! Who the gateway is for a cloud: with a credential, or with the identity the cloud gives to its machine or its pod, that
//! needs none. The addresses of the machine are the usual ones, and the usual variables of each cloud change them: only the
//! deployment does.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use serde_json::{Value, json};

use super::outgoing::{client, direct_client, encoded, sent};

const MAX_BYTES: usize = 1024 * 1024;

/// A token, and until when it is used: before it ends
#[derive(Clone)]
pub struct Token {
    pub value: String,
    pub until: Instant,
}

impl Token {
    fn of(value: &str, seconds: u64) -> Self {
        Token {
            value: value.to_owned(),
            until: Instant::now() + Duration::from_secs(seconds) * 2 / 3,
        }
    }

    pub fn is_good(&self) -> bool {
        Instant::now() < self.until
    }
}

fn environment(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.trim().is_empty())
}

fn file_of(name: &str) -> Result<Option<String>, String> {
    let Some(file) = environment(name) else { return Ok(None) };
    std::fs::read_to_string(&file)
        .map(|text| Some(text.trim().to_owned()))
        .map_err(|e| format!("{name}, {file}, can't be read: {e}"))
}

/// The JSON it answers; what it says of an error may have the credential, so only its status is said
async fn answer(who: &str, request: reqwest::RequestBuilder) -> Result<Value, String> {
    let answer = sent(request, MAX_BYTES).await.map_err(|e| format!("{who}: {e}"))?;
    if !(200..300).contains(&answer.status) {
        return Err(format!("{who} answers {}", answer.status));
    }
    serde_json::from_slice(&answer.body.unwrap_or_default()).map_err(|_| format!("{who} doesn't answer JSON"))
}

fn form(fields: &[(&str, &str)]) -> String {
    let pairs: Vec<String> = fields.iter().map(|(k, v)| format!("{k}={}", encoded(v))).collect();
    pairs.join("&")
}

fn posted(request: reqwest::RequestBuilder, fields: &[(&str, &str)]) -> reqwest::RequestBuilder {
    request
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(form(fields))
}

/// `access_token` and `expires_in`, that some say as text
fn token_in(who: &str, answer: &Value) -> Result<Token, String> {
    let seconds = &answer["expires_in"];
    let seconds = seconds.as_u64().or_else(|| seconds.as_str()?.parse().ok());
    let value = answer["access_token"].as_str();
    value
        .map(|value| Token::of(value, seconds.unwrap_or(300)))
        .ok_or_else(|| format!("{who} gives no token"))
}

// ─── Google ─────────────────────────────────────────────────────────────────

/// A token for a service account, with its key: the whole JSON Google gives. An error never says it
pub async fn google_token(key: &str, scope: &str) -> Result<Token, String> {
    let wrong = || "it is not the key of a service account (the JSON that Google gives)".to_owned();
    let key: Value = serde_json::from_str(key).map_err(|_| wrong())?;
    let text = |name: &str| key[name].as_str().ok_or_else(wrong);
    let (email, pem, issuer) = (text("client_email")?, text("private_key")?, text("token_uri")?);
    let der: String = pem.lines().filter(|l| !l.starts_with("-----")).map(str::trim).collect();
    let der = STANDARD.decode(der).map_err(|_| wrong())?;
    let pair = ring::signature::RsaKeyPair::from_pkcs8(&der).map_err(|_| wrong())?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let part = |value: Value| URL_SAFE_NO_PAD.encode(value.to_string());
    let head = part(json!({ "alg": "RS256", "typ": "JWT", "kid": key["private_key_id"] }));
    let claims = part(json!({ "iss": email, "scope": scope, "aud": issuer, "iat": now, "exp": now + 3600 }));
    let unsigned = format!("{head}.{claims}");
    let mut signature = vec![0; pair.public().modulus_len()];
    pair.sign(
        &ring::signature::RSA_PKCS1_SHA256,
        &ring::rand::SystemRandom::new(),
        unsigned.as_bytes(),
        &mut signature,
    )
    .map_err(|_| wrong())?;
    let assertion = format!("{unsigned}.{}", URL_SAFE_NO_PAD.encode(signature));
    let who = "the token of Google";
    let fields = [
        ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
        ("assertion", assertion.as_str()),
    ];
    token_in(who, &answer(who, posted(client()?.post(issuer), &fields)).await?)
}

/// The one of the machine, the pod or the service that runs in Google
pub async fn google_identity() -> Result<Token, String> {
    let host = environment("GCE_METADATA_HOST").unwrap_or_else(|| "metadata.google.internal".into());
    let who = "the identity of Google (is the gateway running there?)";
    let url = format!("http://{host}/computeMetadata/v1/instance/service-accounts/default/token");
    let request = direct_client()?.get(url).header("Metadata-Flavor", "Google");
    token_in(who, &answer(who, request).await?)
}

// ─── Azure ──────────────────────────────────────────────────────────────────

const KEY_VAULT: &str = "https://vault.azure.net";

async fn entra(tenant: &str, client_id: &str, proof: &[(&str, &str)]) -> Result<Token, String> {
    let authority = environment("AZURE_AUTHORITY_HOST").unwrap_or_else(|| "https://login.microsoftonline.com".into());
    let url = format!(
        "{}/{}/oauth2/v2.0/token",
        authority.trim_end_matches('/'),
        encoded(tenant)
    );
    let scope = format!("{KEY_VAULT}/.default");
    let mut fields = vec![
        ("grant_type", "client_credentials"),
        ("client_id", client_id),
        ("scope", scope.as_str()),
    ];
    fields.extend(proof);
    let who = "the token of Azure";
    token_in(who, &answer(who, posted(client()?.post(url), &fields)).await?)
}

/// A token for Key Vault, with an application and its secret
pub async fn azure_token(tenant: &str, client_id: &str, secret: &str) -> Result<Token, String> {
    entra(tenant, client_id, &[("client_secret", secret)]).await
}

/// The one of the pod (workload identity), of the service (App Service, Container Apps) or of the machine
pub async fn azure_identity(client_id: &str) -> Result<Token, String> {
    let given = environment("AZURE_CLIENT_ID").unwrap_or_default();
    let id = if client_id.is_empty() {
        given.as_str()
    } else {
        client_id
    };
    if let (Some(jwt), Some(tenant)) = (file_of("AZURE_FEDERATED_TOKEN_FILE")?, environment("AZURE_TENANT_ID")) {
        let proof = [
            (
                "client_assertion_type",
                "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
            ),
            ("client_assertion", jwt.as_str()),
        ];
        return entra(&tenant, id, &proof).await;
    }
    let of_client = if client_id.is_empty() {
        String::new()
    } else {
        format!("&client_id={}", encoded(client_id))
    };
    let resource = encoded(KEY_VAULT);
    let who = "the identity of Azure (is the gateway running there?)";
    let request = match (environment("IDENTITY_ENDPOINT"), environment("IDENTITY_HEADER")) {
        (Some(url), Some(header)) => direct_client()?
            .get(format!("{url}?api-version=2019-08-01&resource={resource}{of_client}"))
            .header("X-IDENTITY-HEADER", header),
        _ => {
            let host =
                environment("AZURE_POD_IDENTITY_AUTHORITY_HOST").unwrap_or_else(|| "http://169.254.169.254".into());
            let host = host.trim_end_matches('/');
            direct_client()?
                .get(format!(
                    "{host}/metadata/identity/oauth2/token?api-version=2018-02-01&resource={resource}{of_client}"
                ))
                .header("Metadata", "true")
        }
    };
    token_in(who, &answer(who, request).await?)
}

// ─── AWS ────────────────────────────────────────────────────────────────────

#[derive(Clone)]
pub struct AwsKeys {
    pub id: String,
    pub secret: String,
    pub session: String,
    /// none: they don't end
    pub until: Option<Instant>,
}

impl AwsKeys {
    /// Asked again long before the hour they last at least
    fn given(id: &str, secret: &str, session: &str) -> Self {
        AwsKeys {
            id: id.to_owned(),
            secret: secret.to_owned(),
            session: session.to_owned(),
            until: Some(Instant::now() + Duration::from_secs(600)),
        }
    }

    fn in_json(who: &str, answer: &Value) -> Result<Self, String> {
        let text = |key: &str| answer[key].as_str().filter(|v| !v.is_empty());
        match (text("AccessKeyId"), text("SecretAccessKey"), text("Token")) {
            (Some(id), Some(secret), session) => Ok(Self::given(id, secret, session.unwrap_or_default())),
            _ => Err(format!("{who} gives no credential")),
        }
    }

    pub fn is_good(&self) -> bool {
        self.until.is_none_or(|until| Instant::now() < until)
    }
}

/// What is between `<name>` and `</name>`
fn element<'a>(xml: &'a str, name: &str) -> Option<&'a str> {
    let rest = xml.split_once(&format!("<{name}>"))?.1;
    rest.split_once(&format!("</{name}>")).map(|(own, _)| own)
}

/// The credential of the role of the pod (IRSA, Pod Identity), of the task (ECS) or of the machine (EC2)
pub async fn aws_identity(region: &str) -> Result<AwsKeys, String> {
    if let (Some(jwt), Some(role)) = (file_of("AWS_WEB_IDENTITY_TOKEN_FILE")?, environment("AWS_ROLE_ARN")) {
        let url = environment("AWS_ENDPOINT_URL_STS").unwrap_or_else(|| aws_address("sts", region));
        let fields = [
            ("Action", "AssumeRoleWithWebIdentity"),
            ("Version", "2011-06-15"),
            ("RoleArn", role.as_str()),
            ("RoleSessionName", "data-gateway"),
            ("WebIdentityToken", jwt.as_str()),
        ];
        let answer = sent(posted(client()?.post(url), &fields), MAX_BYTES).await?;
        let xml = String::from_utf8_lossy(&answer.body.unwrap_or_default()).into_owned();
        let of = |name: &str| element(&xml, name);
        return match (of("AccessKeyId"), of("SecretAccessKey"), of("SessionToken")) {
            (Some(id), Some(secret), Some(session)) => Ok(AwsKeys::given(id, secret, session)),
            _ => Err(format!("AWS refuses the role of the pod ({})", answer.status)),
        };
    }
    let who = "the identity of AWS (is the gateway running there?)";
    let container = environment("AWS_CONTAINER_CREDENTIALS_FULL_URI").or_else(|| {
        environment("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI").map(|path| format!("http://169.254.170.2{path}"))
    });
    if let Some(url) = container {
        let mut request = direct_client()?.get(url);
        let token = match file_of("AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE")? {
            Some(token) => Some(token),
            None => environment("AWS_CONTAINER_AUTHORIZATION_TOKEN"),
        };
        if let Some(token) = token {
            request = request.header("Authorization", token);
        }
        return AwsKeys::in_json(who, &answer(who, request).await?);
    }
    let host = environment("AWS_EC2_METADATA_SERVICE_ENDPOINT").unwrap_or_else(|| "http://169.254.169.254".into());
    let host = host.trim_end_matches('/');
    let text = async |request: reqwest::RequestBuilder| -> Result<String, String> {
        let answer = sent(request, MAX_BYTES).await.map_err(|e| format!("{who}: {e}"))?;
        if answer.status != 200 {
            return Err(format!("{who} answers {}", answer.status));
        }
        Ok(String::from_utf8_lossy(&answer.body.unwrap_or_default())
            .trim()
            .to_owned())
    };
    let http = direct_client()?;
    let token = text(
        http.put(format!("{host}/latest/api/token"))
            .header("X-aws-ec2-metadata-token-ttl-seconds", "300"),
    )
    .await?;
    let get = |path: &str| {
        http.get(format!("{host}/latest/meta-data/iam/security-credentials/{path}"))
            .header("X-aws-ec2-metadata-token", &token)
    };
    let role = text(get("")).await?;
    let role = role.lines().next().unwrap_or_default().to_owned();
    AwsKeys::in_json(who, &answer(who, get(&encoded(&role))).await?)
}

/// The address of a service of AWS in a region
pub fn aws_address(service: &str, region: &str) -> String {
    let china = if region.starts_with("cn-") { ".cn" } else { "" };
    format!("https://{service}.{region}.amazonaws.com{china}")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The `Authorization` of a request to the root of a service of AWS (its version 4). `headers`, in the order of their
/// names, with `host` and `x-amz-date` (`20260101T000000Z`)
pub fn aws_signature(
    keys: &AwsKeys,
    region: &str,
    service: &str,
    method: &str,
    headers: &[(&str, &str)],
    body: &[u8],
) -> String {
    use ring::{digest, hmac};
    let sha = |bytes: &[u8]| hex(digest::digest(&digest::SHA256, bytes).as_ref());
    let date = headers.iter().find(|(k, _)| *k == "x-amz-date").map_or("", |(_, v)| *v);
    let day = date.get(..8).unwrap_or_default();
    let names: Vec<&str> = headers.iter().map(|(name, _)| *name).collect();
    let names = names.join(";");
    let written: String = headers.iter().map(|(k, v)| format!("{k}:{}\n", v.trim())).collect();
    let canonical = format!("{method}\n/\n\n{written}\n{names}\n{}", sha(body));
    let scope = format!("{day}/{region}/{service}/aws4_request");
    let to_sign = format!("AWS4-HMAC-SHA256\n{date}\n{scope}\n{}", sha(canonical.as_bytes()));
    let sign = |key: &[u8], text: &str| {
        let key = hmac::Key::new(hmac::HMAC_SHA256, key);
        hmac::sign(&key, text.as_bytes()).as_ref().to_vec()
    };
    let key = [day, region, service, "aws4_request"]
        .iter()
        .fold(format!("AWS4{}", keys.secret).into_bytes(), |key, part| {
            sign(&key, part)
        });
    let signature = hex(&sign(&key, &to_sign));
    format!(
        "AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={names}, Signature={signature}",
        keys.id
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_signed_as_aws_says() {
        // `get-vanilla` of its test suite of the signature
        let keys = AwsKeys {
            id: "AKIDEXAMPLE".into(),
            secret: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY".into(),
            session: String::new(),
            until: None,
        };
        let headers = [("host", "example.amazonaws.com"), ("x-amz-date", "20150830T123600Z")];
        let signed = aws_signature(&keys, "us-east-1", "service", "GET", &headers, b"");
        assert!(
            signed.ends_with("Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31"),
            "{signed}"
        );
    }
}
