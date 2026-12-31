//! How the files are kept in a repository of any type: as they are, compressed with zstd (`.zst`), encrypted with age
//! (`.age`), or both (`.zst.age`), one by one and in their place. What is read says by its name how it is kept, so turning
//! either on or off is only a push.

use std::io::{Read, Write};
use std::str::FromStr;

use super::{MAX_BYTES, failed, too_large};
use crate::application::admin::ConfigFiles as Files;
use crate::application::admin::settings::RepositoryConfig;
use crate::domain::error::GatewayResult;

const COMPRESSED: &str = ".zst";
const ENCRYPTED: &str = ".age";
const LEVEL: i32 = 3;

/// The name of a file as the gateway has it, and whether it is kept compressed and encrypted
pub(super) fn logical(kept: &str) -> (&str, bool, bool) {
    let (name, encrypted) = kept.strip_suffix(ENCRYPTED).map_or((kept, false), |n| (n, true));
    let (name, compressed) = name.strip_suffix(COMPRESSED).map_or((name, false), |n| (n, true));
    (name, compressed, encrypted)
}

fn name_of(name: &str, compress: bool, encrypt: bool) -> String {
    let (zst, age) = (
        if compress { COMPRESSED } else { "" },
        if encrypt { ENCRYPTED } else { "" },
    );
    format!("{name}{zst}{age}")
}

/// The names a file may have: first as the configuration says
pub(super) fn variants(name: &str, config: &RepositoryConfig) -> Vec<String> {
    let mut out = vec![name_of(name, config.compress, config.encrypt)];
    for (compress, encrypt) in [(false, false), (true, false), (false, true), (true, true)] {
        let other = name_of(name, compress, encrypt);
        if !out.contains(&other) {
            out.push(other);
        }
    }
    out
}

/// The key; an error never says it
fn identity(config: &RepositoryConfig) -> GatewayResult<age::pq::Identity> {
    let key = config
        .encryption_key
        .as_deref()
        .ok_or_else(|| failed("its files are encrypted: it needs encryptionKey"))?;
    age::pq::Identity::from_str(key.trim())
        .map_err(|_| failed("its encryptionKey is not a key of age (AGE-SECRET-KEY-PQ-1…)"))
}

/// A new key, to give it in the deployment
pub fn new_key() -> String {
    use age::secrecy::ExposeSecret;
    age::pq::Identity::generate().to_string().expose_secret().to_owned()
}

fn limited(mut from: impl Read) -> std::io::Result<Vec<u8>> {
    let mut out = Vec::new();
    from.by_ref().take(MAX_BYTES as u64 + 1).read_to_end(&mut out)?;
    Ok(out)
}

/// The content of a file, by the name it is kept with
pub(super) fn open(kept: &str, content: &[u8], config: &RepositoryConfig) -> GatewayResult<Vec<u8>> {
    let (_, compressed, encrypted) = logical(kept);
    let mut content = content.to_vec();
    if encrypted {
        let identity = identity(config)?;
        let plain = age::Decryptor::new(content.as_slice())
            .and_then(|d| d.decrypt(std::iter::once(&identity as &dyn age::Identity)))
            .map_err(|_| failed(format!("{kept} can't be opened with its encryptionKey")))?;
        content = limited(plain).map_err(|_| failed(format!("{kept} is damaged")))?;
    }
    if compressed {
        content = zstd::stream::read::Decoder::new(content.as_slice())
            .and_then(limited)
            .map_err(|_| failed(format!("{kept} is damaged")))?;
    }
    if content.len() > MAX_BYTES {
        return Err(too_large());
    }
    Ok(content)
}

fn seal(content: &[u8], config: &RepositoryConfig) -> GatewayResult<Vec<u8>> {
    let mut content = content.to_vec();
    if config.compress {
        content = zstd::stream::encode_all(content.as_slice(), LEVEL).map_err(failed)?;
    }
    if config.encrypt {
        let recipient = identity(config)?.to_public();
        let mut out = Vec::new();
        let mut writer = age::Encryptor::with_recipients(std::iter::once(&recipient as &dyn age::Recipient))
            .map_err(failed)?
            .wrap_output(&mut out)
            .map_err(failed)?;
        writer.write_all(&content).map_err(failed)?;
        writer.finish().map_err(failed)?;
        content = out;
    }
    Ok(content)
}

/// The files as the gateway has them. One kept in two ways is the one the configuration says
pub(super) fn opened(kept: &Files, config: &RepositoryConfig) -> GatewayResult<Files> {
    let mut out = Files::new();
    for name in kept.keys() {
        let (own, ..) = logical(name);
        if out.contains_key(own) {
            continue;
        }
        let chosen = variants(own, config).into_iter().find(|v| kept.contains_key(v));
        let chosen = chosen.as_deref().unwrap_or(name);
        out.insert(own.to_owned(), open(chosen, &kept[chosen], config)?);
    }
    Ok(crate::application::admin::recognized(out))
}

/// The files as they are kept. What didn't change stays as it is there: encrypting it again would give another content
pub(super) fn sealed(files: &Files, there: &Files, config: &RepositoryConfig) -> GatewayResult<Files> {
    let mut out = Files::new();
    for (path, content) in files {
        let name = name_of(path, config.compress, config.encrypt);
        let same = there
            .get(&name)
            .filter(|kept| open(&name, kept, config).is_ok_and(|c| c == *content));
        let kept = match same {
            Some(kept) => kept.clone(),
            None => seal(content, config)?,
        };
        out.insert(name, kept);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(compress: bool, key: Option<&str>) -> RepositoryConfig {
        RepositoryConfig {
            compress,
            encrypt: key.is_some(),
            encryption_key: key.map(str::to_owned),
            ..RepositoryConfig::default()
        }
    }

    #[test]
    fn what_is_kept_is_opened_whatever_it_says_now() {
        let key = new_key();
        let files = Files::from([
            ("data-gateway.config.yaml".to_owned(), b"orm: {}".to_vec()),
            ("schemas/a/lambdaORM.yaml".to_owned(), vec![b'a'; 9000]),
        ]);
        for (compress, encrypt, suffix) in [
            (false, false, ""),
            (true, false, ".zst"),
            (false, true, ".age"),
            (true, true, ".zst.age"),
        ] {
            let own = config(compress, encrypt.then_some(key.as_str()));
            let kept = sealed(&files, &Files::new(), &own).unwrap();
            let schema = &kept[&format!("schemas/a/lambdaORM.yaml{suffix}")];
            assert_eq!(schema.iter().all(|b| *b == b'a'), suffix.is_empty());
            assert_eq!(compress, schema.len() < 5000);
            // read by one that says the opposite, with the key
            let mut other = config(!compress, Some(&key));
            other.encrypt = !encrypt;
            assert_eq!(opened(&kept, &other).unwrap(), files);
            // what didn't change is not written again
            assert_eq!(sealed(&files, &kept, &own).unwrap(), kept);
        }
    }

    #[test]
    fn another_key_opens_nothing() {
        let kept = sealed(
            &Files::from([("data-gateway.config.yaml".to_owned(), b"orm: {}".to_vec())]),
            &Files::new(),
            &config(true, Some(&new_key())),
        )
        .unwrap();
        let other = new_key();
        for (key, why) in [(Some(other.as_str()), "can't be opened"), (None, "needs encryptionKey")] {
            let error = opened(&kept, &config(true, key)).unwrap_err();
            assert!(
                error.message.contains(why) && !error.message.contains(&other),
                "{}",
                error.message
            );
        }
    }
}
