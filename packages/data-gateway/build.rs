//! Embeds the prompts of the MCP: every `assets/prompts/<name>.md` becomes an item of `FILES`
//! (`src/application/prompts.rs`), so a new prompt is only a new file.

use std::fmt::Write as _;
use std::path::Path;
use std::{env, fs};

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=assets/prompts");
    let dir = Path::new(&env::var("CARGO_MANIFEST_DIR").unwrap()).join("assets/prompts");
    let mut files: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|e| e == "md"))
        .collect();
    files.sort();
    let mut code = String::from("&[\n");
    for path in files {
        let name = path.file_stem().unwrap().to_str().unwrap();
        writeln!(code, "    ({name:?}, include_str!({:?})),", path.to_str().unwrap()).unwrap();
    }
    code.push(']');
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("prompts.rs"), code).unwrap();
}
