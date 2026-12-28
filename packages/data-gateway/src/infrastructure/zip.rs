//! A `.zip` of some files (build.zip, the configuration): each one deflated, with its CRC-32; no folders, no timestamps
//! (1980-01-01). And the files of one that comes.

use std::io::{Read, Write};

/// The bytes of a `.zip` with these files (their path inside it, with `/`)
pub fn zip_of(files: &[(String, Vec<u8>)]) -> std::io::Result<Vec<u8>> {
    let mut out: Vec<u8> = Vec::new();
    let mut central: Vec<u8> = Vec::new();
    for (path, content) in files {
        let mut encoder = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(content)?;
        let deflated = encoder.finish()?;
        let crc = crc32fast::hash(content);
        let offset = u32::try_from(out.len()).map_err(std::io::Error::other)?;
        let (name, size, packed) = (path.as_bytes(), len32(content.len())?, len32(deflated.len())?);
        let name_len = u16::try_from(name.len()).map_err(std::io::Error::other)?;
        // the local header: version 2.0, flag 0x0800 (UTF-8 names), deflate, the date 1980-01-01
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&[20, 0, 0, 8, 8, 0, 0, 0, 0x21, 0]);
        for n in [crc, packed, size] {
            out.extend_from_slice(&n.to_le_bytes());
        }
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(&deflated);
        // its entry in the central directory
        central.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central.extend_from_slice(&[20, 0, 20, 0, 0, 8, 8, 0, 0, 0, 0x21, 0]);
        for n in [crc, packed, size] {
            central.extend_from_slice(&n.to_le_bytes());
        }
        central.extend_from_slice(&name_len.to_le_bytes());
        central.extend_from_slice(&[0; 12]);
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name);
    }
    let count = u16::try_from(files.len()).map_err(std::io::Error::other)?;
    let (at, central_len) = (len32(out.len())?, len32(central.len())?);
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&[0; 4]);
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&central_len.to_le_bytes());
    out.extend_from_slice(&at.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    Ok(out)
}

fn len32(len: usize) -> std::io::Result<u32> {
    u32::try_from(len).map_err(|_| std::io::Error::other("a .zip of more than 4 GB"))
}

/// The files of a `.zip`, stored or deflated; all of them together, at most `limit` bytes
pub fn files_of(zip: &[u8], limit: usize) -> Result<Vec<(String, Vec<u8>)>, String> {
    let wrong = || "it isn't a .zip that can be read".to_owned();
    let bytes = |at: usize, len: usize| at.checked_add(len).and_then(|end| zip.get(at..end)).ok_or_else(wrong);
    let u16_at = |at: usize| bytes(at, 2).map(|b| usize::from(u16::from_le_bytes([b[0], b[1]])));
    let u32_at = |at: usize| bytes(at, 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    // the end of the central directory: the last 22 bytes, or before a comment
    let from = zip.len().saturating_sub(22 + 65_535);
    let end = (from..zip.len().saturating_sub(21))
        .rev()
        .find(|at| zip[*at..].starts_with(&0x0605_4b50u32.to_le_bytes()))
        .ok_or_else(wrong)?;
    let (count, mut at) = (u16_at(end + 10)?, u32_at(end + 16)?);
    let mut files = Vec::new();
    let mut total = 0;
    for _ in 0..count {
        if u32_at(at)? != 0x0201_4b50 {
            return Err(wrong());
        }
        let (flags, method, crc) = (u16_at(at + 8)?, u16_at(at + 10)?, u32_at(at + 16)?);
        let (packed, name_len) = (u32_at(at + 20)?, u16_at(at + 28)?);
        let (extra, comment, local) = (u16_at(at + 30)?, u16_at(at + 32)?, u32_at(at + 42)?);
        let name = std::str::from_utf8(bytes(at + 46, name_len)?)
            .map_err(|_| wrong())?
            .to_owned();
        at += 46 + name_len + extra + comment;
        if name.ends_with('/') {
            continue;
        }
        if flags & 1 != 0 {
            return Err("the .zip has a password".into());
        }
        let data = bytes(local + 30 + u16_at(local + 26)? + u16_at(local + 28)?, packed)?;
        let left = limit.saturating_sub(total) as u64 + 1;
        let mut content = Vec::new();
        match method {
            0 => data.take(left).read_to_end(&mut content),
            8 => flate2::read::DeflateDecoder::new(data)
                .take(left)
                .read_to_end(&mut content),
            _ => return Err(format!("{name} is compressed in a way that isn't read (only deflate)")),
        }
        .map_err(|_| wrong())?;
        total += content.len();
        if total > limit {
            return Err(format!("its files are more than {} MB", limit / 1024 / 1024));
        }
        if crc32fast::hash(&content) as usize != crc {
            return Err(format!("{name} is damaged"));
        }
        files.push((name, content));
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    #[test]
    fn what_is_zipped_is_read() {
        let files = vec![
            ("a.yaml".to_owned(), b"a: 1\n".repeat(100)),
            ("b/c.txt".to_owned(), Vec::new()),
        ];
        let zip = super::zip_of(&files).unwrap();
        assert_eq!(super::files_of(&zip, 1000).unwrap(), files);
        assert!(super::files_of(&zip, 100).unwrap_err().contains("more than"));
        assert!(super::files_of(&zip[..zip.len() - 30], 1000).is_err());
        assert!(super::files_of(b"a: 1", 1000).is_err());
        let mut damaged = zip.clone();
        damaged[36] ^= 0xff;
        assert!(super::files_of(&damaged, 1000).is_err());
    }

    #[test]
    fn a_file_comes_back() {
        let zip = super::zip_of(&[("src/a.ts".into(), b"export const a = 1\n".to_vec())]).unwrap();
        assert_eq!(&zip[..4], &[0x50, 0x4b, 0x03, 0x04]);
        let u32_at = |at: usize| u32::from_le_bytes(zip[at..at + 4].try_into().unwrap());
        let (crc, packed, name_len) = (u32_at(14), u32_at(18) as usize, usize::from(zip[26]));
        assert_eq!(&zip[30..30 + name_len], b"src/a.ts");
        let mut content = String::new();
        flate2::read::DeflateDecoder::new(&zip[30 + name_len..30 + name_len + packed])
            .read_to_string(&mut content)
            .unwrap();
        assert_eq!(content, "export const a = 1\n");
        assert_eq!(crc, crc32fast::hash(content.as_bytes()));
        // the end: one entry
        let end = zip.len() - 22;
        assert_eq!(&zip[end..end + 4], &[0x50, 0x4b, 0x05, 0x06]);
        assert_eq!(zip[end + 10], 1);
    }
}
