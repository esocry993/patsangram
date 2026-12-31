// How Telegram knows the program. The numbers are never in Git: GitHub Actions takes them
// from the secrets of the repository, a build of one's own from local/telegram.txt, the ID in
// the first line and the hash in the second. Without them the program asks its user.
fn keys() {
    const FILE: &str = "../local/telegram.txt";
    println!("cargo:rerun-if-changed={FILE}");
    let own = std::fs::read_to_string(FILE).unwrap_or_default();
    let mut own = own.trim_start_matches('\u{feff}').split_whitespace();
    let mut take = |name: &str| {
        println!("cargo:rerun-if-env-changed={name}");
        let given = std::env::var(name).unwrap_or_default();
        let own = own.next().unwrap_or_default();
        let given = given.trim();
        if given.is_empty() { own } else { given }.to_owned()
    };
    let (id, hash) = (take("TELEGRAM_API_ID"), take("TELEGRAM_API_HASH"));
    if id.is_empty() && hash.is_empty() {
        return;
    }
    // The values themselves are not printed: the output of a build is open to everybody.
    let good = id.parse::<i32>().is_ok_and(|n| n > 0)
        && hash.len() == 32
        && hash.bytes().all(|c| c.is_ascii_hexdigit());
    assert!(good, "TELEGRAM_API_ID or TELEGRAM_API_HASH is wrong");
    println!("cargo:rustc-env=APP_API_ID={id}");
    println!("cargo:rustc-env=APP_API_HASH={hash}");
}
// Where the anonymous count of installations goes, see tally.rs. GitHub Actions has the name in the
// variables of the repository, a build of one's own in local/stats.txt. Without it nothing is
// counted and nothing is asked.
fn stats() {
    const FILE: &str = "../local/stats.txt";
    println!("cargo:rerun-if-changed={FILE}");
    println!("cargo:rerun-if-env-changed=STATS_HOST");
    let host = std::env::var("STATS_HOST")
        .or_else(|_| std::fs::read_to_string(FILE))
        .unwrap_or_default();
    let host = host.trim_start_matches('\u{feff}').trim();
    let good = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '.';
    assert!(
        host.is_empty()
            || host.len() <= 253
                && host.contains('.')
                && host.chars().all(good)
                && host.split('.').all(|s| !s.is_empty()
                    && s.len() <= 63
                    && !s.starts_with('-')
                    && !s.ends_with('-')),
        "STATS_HOST is a name like counter.example.com"
    );
    println!("cargo:rustc-env=STATS_HOST={}", host.to_ascii_lowercase());

}
fn main() {
    // A build of one's own may have another name, the folder local never gets into Git.
    println!("cargo:rerun-if-changed=../local/name.txt");
    let name = std::fs::read_to_string("../local/name.txt").unwrap_or_default();
    let name = name.trim_start_matches('\u{feff}').trim();
    let name = if name.is_empty() { "Potsangram" } else { name };
    println!("cargo:rustc-env=APP_NAME={name}");
    println!("cargo:rerun-if-env-changed=APP_COPY");
    keys();
    stats();
    // Where new versions come from. Only GitHub Actions and the author's own build know it:
    // a copy of that build given to a friend finds the releases as well.
    const REPO: &str = "../local/updates.txt";
    println!("cargo:rerun-if-changed={REPO}");
    println!("cargo:rerun-if-env-changed=UPDATE_REPO");
    let repo = std::env::var("UPDATE_REPO")
        .or_else(|_| std::fs::read_to_string(REPO))
        .unwrap_or_default();
    let repo = repo.trim_start_matches('\u{feff}').trim();
    println!("cargo:rustc-env=UPDATE_REPO={repo}");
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
