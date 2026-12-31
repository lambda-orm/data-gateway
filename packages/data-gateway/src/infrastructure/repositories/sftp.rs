//! SFTP: the files of a server of SSH. Its key has to be the one that is said (`hostKey`): otherwise its credential would be
//! given to who answers in its place.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::future::BoxFuture;
use russh::client::{AuthResult, Handle, Handler};
use russh::keys::{
    HashAlg, PrivateKeyWithHashAlg, PublicKey, PublicKeyOrCertificate, decode_secret_key, parse_public_key_base64,
};
use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error;
use russh_sftp::protocol::StatusCode;

use super::listed::{Entry, Place};
use super::{ByFile, failed, is_file_of_configuration};
use crate::application::admin::settings::RepositoryConfig;
use crate::domain::error::{GatewayError, GatewayResult};

const TIMEOUT: Duration = Duration::from_secs(30);
/// A link that points to a folder over it would never end
const DEPTH: usize = 16;

/// The key the server has to have
struct Known {
    fingerprints: Vec<String>,
    /// the one it has, to say it
    seen: Arc<Mutex<String>>,
}

impl Handler for Known {
    type Error = russh::Error;

    async fn check_server_key(&mut self, key: &PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return Ok(false);
        };
        let own = fingerprint(key);
        let known = self.fingerprints.contains(&own);
        if let Ok(mut seen) = self.seen.lock() {
            *seen = own;
        }
        Ok(known)
    }
}

fn fingerprint(key: &PublicKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

/// `SHA256:…`, or the key as `known_hosts` has it (`ssh-ed25519 AAAA…`); several, with commas
fn fingerprints_of(written: &str) -> GatewayResult<Vec<String>> {
    written
        .split([',', '\n'])
        .map(str::trim)
        .filter(|one| !one.is_empty())
        .map(|one| {
            if one.starts_with("SHA256:") {
                return Ok(one.trim_end_matches('=').to_owned());
            }
            one.split_whitespace()
                .find(|word| word.starts_with("AAAA"))
                .and_then(|word| parse_public_key_base64(word).ok())
                .map(|key| fingerprint(&key))
                .ok_or_else(|| failed("its hostKey is not a key of a server: SHA256:… or ssh-ed25519 AAAA…"))
        })
        .collect()
}

pub(super) struct Sftp {
    files: SftpSession,
    root: String,
    /// the connection, open while it is used
    _connection: Handle<Known>,
}

fn wrong(e: impl std::fmt::Display) -> GatewayError {
    failed(format!("SFTP: {e}"))
}

fn is_missing(e: &Error) -> bool {
    matches!(e, Error::Status(status) if status.status_code == StatusCode::NoSuchFile)
}

async fn connected(config: &RepositoryConfig) -> GatewayResult<Handle<Known>> {
    let host = config.get("host");
    let port: u16 = config
        .or("port", "22")
        .parse()
        .map_err(|_| failed("its port is not a number"))?;
    let seen = Arc::new(Mutex::new(String::new()));
    let known = Known {
        fingerprints: fingerprints_of(&config.get("hostKey"))?,
        seen: Arc::clone(&seen),
    };
    let mut ssh = russh::client::Config::default();
    ssh.inactivity_timeout = Some(TIMEOUT);
    ssh.nodelay = true;
    russh::client::connect(Arc::new(ssh), (host.as_str(), port), known)
        .await
        .map_err(|e| {
            let seen = seen.lock().map(|s| s.clone()).unwrap_or_default();
            match (e, seen.is_empty()) {
                (russh::Error::UnknownKey, false) if config.get("hostKey").is_empty() => failed(format!(
                    "the key of the server {host} is {seen}: write it in hostKey if it is the right one"
                )),
                (russh::Error::UnknownKey, false) => failed(format!(
                    "the key of the server {host} is {seen}, not the one of hostKey"
                )),
                (e, _) => wrong(e),
            }
        })
}

async fn authenticated(config: &RepositoryConfig, connection: &mut Handle<Known>) -> GatewayResult<()> {
    let user = config.get("user");
    let key = config.get("privateKey");
    let result = if key.is_empty() {
        connection.authenticate_password(user, config.get("password")).await
    } else {
        // in a variable of one line its ends of line are written
        let key = if key.contains('\n') {
            key
        } else {
            key.replace("\\n", "\n")
        };
        let passphrase = Some(config.get("passphrase")).filter(|p| !p.is_empty());
        let key = decode_secret_key(&key, passphrase.as_deref())
            .map_err(|_| failed("its privateKey can't be read: it isn't a key of SSH, or its passphrase is another"))?;
        let hash = connection.best_supported_rsa_hash().await.map_err(wrong)?.flatten();
        let key = PrivateKeyWithHashAlg::new(Arc::new(key), hash);
        connection.authenticate_publickey(user, key).await
    };
    match result.map_err(wrong)? {
        AuthResult::Success => Ok(()),
        AuthResult::Failure { .. } => Err(failed("SFTP refuses its user or its credential")),
    }
}

pub(super) async fn open(config: &RepositoryConfig) -> GatewayResult<Sftp> {
    let opening = async {
        let mut connection = connected(config).await?;
        authenticated(config, &mut connection).await?;
        let channel = connection.channel_open_session().await.map_err(wrong)?;
        channel.request_subsystem(true, "sftp").await.map_err(wrong)?;
        let files = SftpSession::new(channel.into_stream()).await.map_err(wrong)?;
        Ok(Sftp {
            files,
            root: if config.folder.is_empty() {
                ".".to_owned()
            } else {
                config.folder.clone()
            },
            _connection: connection,
        })
    };
    tokio::time::timeout(TIMEOUT, opening)
        .await
        .map_err(|_| wrong("it doesn't answer"))?
}

impl Sftp {
    fn path(&self, name: &str) -> String {
        if name.is_empty() {
            self.root.clone()
        } else {
            format!("{}/{name}", self.root)
        }
    }

    async fn walked(&self) -> GatewayResult<Vec<Entry>> {
        let mut out = Vec::new();
        let mut folders = vec![(String::new(), 0)];
        while let Some((folder, depth)) = folders.pop() {
            let entries = match self.files.read_dir(self.path(&folder)).await {
                Ok(entries) => entries,
                Err(e) if is_missing(&e) => continue,
                Err(e) => return Err(wrong(format!("{folder}: {e}"))),
            };
            for entry in entries {
                // one that isn't UTF-8 is not of the configuration
                let Ok(own) = String::from_utf8(entry.file_name().into()) else {
                    continue;
                };
                if own == "." || own == ".." {
                    continue;
                }
                let name = if folder.is_empty() {
                    own
                } else {
                    format!("{folder}/{own}")
                };
                let is_index = name == crate::application::admin::INDEX_FILE;
                if !is_index && !is_file_of_configuration(&name) {
                    continue;
                }
                let mut data = entry.metadata();
                if data.is_symlink() {
                    match self.files.metadata(self.path(&name)).await {
                        Ok(target) => data = target,
                        Err(e) if is_missing(&e) => continue,
                        Err(e) => return Err(wrong(format!("{name}: {e}"))),
                    }
                }
                if !data.is_dir() {
                    out.push((name, data.size.unwrap_or_default()));
                } else if depth < DEPTH {
                    folders.push((name, depth + 1));
                }
            }
        }
        Ok(out)
    }

    /// The folders on the way to a file
    async fn make_folders(&self, path: &str) -> GatewayResult<()> {
        let mut at = String::new();
        let Some((folder, _)) = path.rsplit_once('/') else {
            return Ok(());
        };
        for part in folder.split('/') {
            at = if at.is_empty() {
                part.to_owned()
            } else {
                format!("{at}/{part}")
            };
            if !self.files.try_exists(at.as_str()).await.map_err(wrong)? {
                self.files
                    .create_dir(at.as_str())
                    .await
                    .map_err(|e| wrong(format!("{at}: {e}")))?;
            }
        }
        Ok(())
    }

    async fn replace(&self, partial: &str, target: &str) -> Result<(), Error> {
        // at once, where the server has it (OpenSSH does)
        if self.files.posix_rename(partial, target).await? {
            return Ok(());
        }
        if self.files.try_exists(target).await? {
            self.files.remove_file(target).await?;
        }
        self.files.rename(partial, target).await
    }
}

impl ByFile for Sftp {
    fn get<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<Option<Vec<u8>>>> {
        Box::pin(async move {
            match self.files.read(self.path(name)).await {
                Ok(content) => Ok(Some(content)),
                Err(e) if is_missing(&e) => Ok(None),
                Err(e) => Err(wrong(format!("{name}: {e}"))),
            }
        })
    }
}

impl Place for Sftp {
    fn list(&self) -> BoxFuture<'_, GatewayResult<Vec<Entry>>> {
        Box::pin(self.walked())
    }

    fn put<'a>(&'a self, name: &'a str, content: &'a [u8]) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            let target = self.path(name);
            self.make_folders(&target).await?;
            // written next to it and renamed: who reads it sees the one before or the new one
            let folder = target.rsplit_once('/').map_or(".", |(folder, _)| folder);
            let partial = format!("{folder}/.{}.partial", uuid::Uuid::new_v4().simple());
            let written = match self.files.write(partial.as_str(), content).await {
                Ok(()) => self.replace(&partial, &target).await,
                Err(e) => Err(e),
            };
            if let Err(e) = written {
                let _ = self.files.remove_file(partial.as_str()).await;
                return Err(wrong(format!("{name}: {e}")));
            }
            Ok(())
        })
    }

    fn delete<'a>(&'a self, name: &'a str) -> BoxFuture<'a, GatewayResult<()>> {
        Box::pin(async move {
            match self.files.remove_file(self.path(name)).await {
                Err(e) if !is_missing(&e) => Err(wrong(format!("{name}: {e}"))),
                _ => Ok(()),
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_of_a_server_is_written_in_two_ways() {
        let line = "sftp.acme.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";
        // the one of github.com, that it publishes
        let own = "SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU";
        assert_eq!(fingerprints_of(line).unwrap(), [own]);
        assert_eq!(fingerprints_of(&format!("{own}, {line}")).unwrap(), [own, own]);
        assert!(fingerprints_of("hunter2").is_err());
        assert!(fingerprints_of("").unwrap().is_empty());
    }
}
