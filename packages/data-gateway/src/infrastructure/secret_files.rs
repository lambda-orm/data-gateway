//! The secrets a deployment leaves in files (`DATA_GATEWAY_SECRETS_DIR`, docs/SETTINGS.md): a folder with a file for each
//! variable, its name the one of the variable. It is what Docker and Kubernetes mount, and what an agent writes again when
//! it rotates one; who writes them is not known here.

use std::collections::BTreeMap;
use std::path::PathBuf;

use crate::application::settings::{Secret, Secrets};

/// Where they are when nothing says so: the folder of the secrets of Docker
const DEFAULT_DIR: &str = "/run/secrets";
/// a secret is a password, a key, a certificate: a larger file is another thing
const MAX_BYTES: u64 = 1 << 20;

pub struct SecretFiles {
    dir: PathBuf,
}

impl SecretFiles {
    pub fn new(dir: PathBuf) -> Self {
        SecretFiles { dir }
    }

    /// The folder the environment says, that has to be there, or the one of Docker if there is one
    pub fn of_environment() -> Result<Option<Self>, String> {
        match std::env::var_os("DATA_GATEWAY_SECRETS_DIR").filter(|d| !d.is_empty()) {
            Some(dir) => {
                let files = SecretFiles::new(PathBuf::from(dir));
                std::fs::read_dir(&files.dir)
                    .map_err(|e| format!("DATA_GATEWAY_SECRETS_DIR, {}, can't be read: {e}", files.dir.display()))?;
                Ok(Some(files))
            }
            None => Ok(Some(SecretFiles::new(PathBuf::from(DEFAULT_DIR))).filter(|f| f.dir.is_dir())),
        }
    }
}

fn is_name(name: &str) -> bool {
    !name.starts_with(|c: char| c.is_ascii_digit())
        && !name.is_empty()
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

impl Secrets for SecretFiles {
    /// A file that can't be read, or is empty (it is being written), is not there: who had its value keeps it
    fn read(&self) -> BTreeMap<String, Secret> {
        let mut out = BTreeMap::new();
        for entry in std::fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            // through its link: Kubernetes mounts them as links
            let Ok(meta) = std::fs::metadata(entry.path()) else {
                continue;
            };
            if !is_name(&name) || !meta.is_file() || meta.len() > MAX_BYTES {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(entry.path()) else {
                continue;
            };
            // the end of line an editor or `echo` adds is not of the secret
            let value = text.strip_suffix('\n').unwrap_or(&text);
            let value = value.strip_suffix('\r').unwrap_or(value);
            if !value.is_empty() {
                out.insert(
                    name,
                    Secret {
                        value: value.to_owned(),
                        changed: Some(crate::application::admin::modified_of(&meta)),
                    },
                );
            }
        }
        out
    }

    fn place(&self) -> String {
        self.dir.to_string_lossy().into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_for_each_variable() {
        let dir = std::env::temp_dir().join(format!("dgw-secrets-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("folder")).unwrap();
        for (name, text) in [
            ("KEY", "a b\n"),
            ("LINES", "1\n2\n\n"),
            ("EMPTY", "\n"),
            (".hidden", "x"),
            ("no-name", "x"),
            ("9X", "x"),
        ] {
            std::fs::write(dir.join(name), text).unwrap();
        }
        let read = SecretFiles::new(dir.clone()).read();
        let values: Vec<(&str, &str)> = read.iter().map(|(n, s)| (n.as_str(), s.value.as_str())).collect();
        assert_eq!(values, [("KEY", "a b"), ("LINES", "1\n2\n")]);
        assert!(read["KEY"].changed.is_some());
        assert!(!format!("{:?}", read["KEY"]).contains("a b"));
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(SecretFiles::new(dir).read().is_empty());
    }
}
