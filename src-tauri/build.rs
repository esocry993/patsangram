fn main() {
    // A build of one's own may have another name, the folder local never gets into Git.
    println!("cargo:rerun-if-changed=../local/name.txt");
    let name = std::fs::read_to_string("../local/name.txt").unwrap_or_default();
    let name = name.trim_start_matches('\u{feff}').trim();
    let name = if name.is_empty() {
        "Поцанграмм"
    } else {
        name
    };
    println!("cargo:rustc-env=APP_NAME={name}");
    let dll = "../node_modules/@prebuilt-tdlib/win32-x64/tdjson.dll";
    println!("cargo:rerun-if-changed={dll}");
    println!("cargo:rerun-if-changed=../dist");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let name = std::env::var("PROFILE").unwrap();
    let profile = out.ancestors().find(|p| p.ends_with(&name)).unwrap();
    // A running copy keeps the library open, but there is nothing to replace then.
    let (source, target) = (std::fs::read(dll), profile.join("tdjson.dll"));
    let source = source.expect("Install npm dependencies before building");
    if std::fs::read(&target).ok().as_ref() != Some(&source) {
        std::fs::write(target, source).expect("Close the program before building");
    }
    tauri_build::build()
}
