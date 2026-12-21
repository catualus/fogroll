//! Puts the helper's installer inside the setup, and its version beside it.
//!
//! FOGROLL_INSTALLER names the helper's NSIS installer (the release build sets it). Without it the
//! setup is built empty, which is fine for working on its window: a debug build then only
//! pretends to install.
use std::{env, fs, path::PathBuf};

fn main() {
    let out = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR")).join("installer.exe");
    println!("cargo:rerun-if-env-changed=FOGROLL_INSTALLER");
    match env::var("FOGROLL_INSTALLER") {
        Ok(path) if !path.is_empty() => {
            println!("cargo:rerun-if-changed={path}");
            fs::copy(&path, &out).unwrap_or_else(|e| panic!("FOGROLL_INSTALLER {path}: {e}"));
        }
        _ => fs::write(&out, []).expect("an empty installer"),
    }

    // The version it installs: the helper's.
    let conf = "../../helper/src-tauri/tauri.conf.json";
    println!("cargo:rerun-if-changed={conf}");
    let conf: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(conf).expect("the helper's tauri.conf.json"))
            .expect("the helper's tauri.conf.json as JSON");
    let version = conf["version"].as_str().expect("the helper's version");
    println!("cargo:rustc-env=HELPER_VERSION={version}");

    tauri_build::build()
}
