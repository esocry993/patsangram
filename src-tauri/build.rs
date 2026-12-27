fn main() {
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
        std::fs::write(target, source).expect("Close Rustgram before building");
    }
    tauri_build::build()
}
