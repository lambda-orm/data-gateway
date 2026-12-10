//! A `.zip` of some files (build.zip): each one deflated, with its CRC-32; no folders, no timestamps (1980-01-01).

use std::io::Write;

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

#[cfg(test)]
mod tests {
    use std::io::Read;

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
