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
    println!("cargo:rerun-if-changed=../dist");
    match std::env::var("CARGO_CFG_TARGET_OS").as_deref() {
        Ok("ios") => built_in(),
        Ok("windows") => beside("win32-x64/tdjson.dll"),
        _ => beside("linux-x64-glibc/libtdjson.so"),
    }
    tauri_build::build()
}
// TDLib with everything it needs in one file, made by scripts/ios-tdlib.sh.
fn built_in() {
    println!("cargo:rerun-if-env-changed=TDLIB_IOS");
    if let Ok(folder) = std::env::var("TDLIB_IOS") {
        println!("cargo:rustc-link-search=native={folder}");
        println!("cargo:rustc-link-lib=static=tdjson_all");
        println!("cargo:rustc-link-lib=c++");
        println!("cargo:rustc-link-lib=z");
    }
}
fn beside(file: &str) {
    let dll = format!("../node_modules/@prebuilt-tdlib/{file}");
    println!("cargo:rerun-if-changed={dll}");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let name = std::env::var("PROFILE").unwrap();
    let profile = out.ancestors().find(|p| p.ends_with(&name)).unwrap();
    // A running copy keeps the library open, but there is nothing to replace then.
    let title = std::path::Path::new(&dll).file_name().unwrap();
    let (source, target) = (std::fs::read(&dll), profile.join(title));
    let source = source.expect("Install npm dependencies before building");
    if std::fs::read(&target).ok().as_ref() != Some(&source) {
        std::fs::write(target, source).expect("Close the program before building");
    }
}
