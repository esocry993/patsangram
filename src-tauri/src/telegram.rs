use serde_json::{json, Value};
use std::ffi::{c_char, CStr, CString};
use zeroize::Zeroizing;

// On the phone TDLib is a part of the program itself, see scripts/ios-tdlib.sh.
#[cfg(target_os = "ios")]
unsafe extern "C" {
    fn td_create_client_id() -> i32;
    fn td_send(client: i32, request: *const c_char);
    fn td_receive(timeout: f64) -> *const c_char;
    fn td_execute(request: *const c_char) -> *const c_char;
}
#[cfg(windows)]
const LIBRARY: (&str, &str, &str) = (
    "win32-x64",
    "tdjson.dll",
    "32a08a95422315259654ef8857c2cebc419d8afa3795af105c84dcf778bf2501",
);
// For tests and for work on the phone version, nothing is published for Linux.
#[cfg(not(any(windows, target_os = "ios")))]
const LIBRARY: (&str, &str, &str) = (
    "linux-x64-glibc",
    "libtdjson.so",
    "235c6eb447a27ef21ccc62446d8993c54f7a01833fe56ecfc25fb7c795b905fc",
);

type CreateFn = unsafe extern "C" fn() -> i32;
type SendFn = unsafe extern "C" fn(i32, *const c_char);
type ReceiveFn = unsafe extern "C" fn(f64) -> *const c_char;
type ExecuteFn = unsafe extern "C" fn(*const c_char) -> *const c_char;
type Library = (unsafe extern "C" fn() -> i32, SendFn, ReceiveFn, ExecuteFn);

// One library serves all accounts: each of them is a client with its own number, and what
// comes for all of them comes through one door.
#[derive(Clone, Copy)]
pub struct Telegram {
    create: CreateFn,
    send: SendFn,
    receive: ReceiveFn,
}

impl Telegram {
    pub fn open() -> Result<Self, &'static str> {
        let (create, send, receive, execute) = Self::library()?;
        unsafe {
            let result = execute(
                c"{\"@type\":\"setLogStream\",\"log_stream\":{\"@type\":\"logStreamEmpty\"}}"
                    .as_ptr(),
            );
            if result.is_null()
                || serde_json::from_slice::<Value>(CStr::from_ptr(result).to_bytes())
                    .map_err(|_| "log")?["@type"]
                    != "ok"
            {
                return Err("log");
            }
            Ok(Self {
                create,
                send,
                receive,
            })
        }
    }
    #[cfg(target_os = "ios")]
    fn library() -> Result<Library, &'static str> {
        Ok((td_create_client_id, td_send, td_receive, td_execute))
    }
    #[cfg(not(target_os = "ios"))]
    fn library() -> Result<Library, &'static str> {
        use sha2::{Digest, Sha256};
        let (package, name, sum) = LIBRARY;
        let path = if cfg!(test) {
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../node_modules/@prebuilt-tdlib")
                .join(package)
                .join(name)
        } else {
            std::env::current_exe()
                .map_err(|_| "path")?
                .with_file_name(name)
        };
        let digest = Sha256::digest(std::fs::read(&path).map_err(|_| "dll")?);
        if digest
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
            != sum
        {
            return Err("checksum");
        }
        // Keep the DLL loaded for the process lifetime. TDLib owns native worker threads.
        unsafe {
            let lib = libloading::Library::new(path).map_err(|_| "dll")?;
            let lib = Box::leak(Box::new(lib));
            Ok((
                *lib.get(b"td_create_client_id\0").map_err(|_| "abi")?,
                *lib.get(b"td_send\0").map_err(|_| "abi")?,
                *lib.get(b"td_receive\0").map_err(|_| "abi")?,
                *lib.get(b"td_execute\0").map_err(|_| "abi")?,
            ))
        }
    }
    // A client says nothing until it is asked something for the first time.
    pub fn client(&self) -> i32 {
        let id = unsafe { (self.create)() };
        self.send(
            id,
            json!({"@type":"getOption","name":"version","@extra":"version"}),
        );
        id
    }
    pub fn send(&self, client: i32, request: Value) {
        let encoded = Zeroizing::new(
            CString::new(request.to_string())
                .unwrap()
                .into_bytes_with_nul(),
        );
        unsafe { (self.send)(client, encoded.as_ptr().cast()) }
    }
    // Only one thread may wait here. The client is named in "@client_id".
    pub fn next(&self) -> Option<Value> {
        // The pointer expires on the next receive/execute on this thread.
        unsafe {
            let ptr = (self.receive)(0.04);
            if ptr.is_null() {
                return None;
            }
            serde_json::from_slice(CStr::from_ptr(ptr).to_bytes()).ok()
        }
    }
}

// TDLib allows one receiver in the whole process, so the tests that use it take turns.
#[cfg(test)]
pub static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn native_handshake_of_two_accounts() {
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    let lib = Telegram::open().expect("tdjson");
    let clients = [lib.client(), lib.client()];
    assert_ne!(clients[0], clients[1]);
    for id in clients {
        lib.send(
            id,
            json!({"@type":"getOption","name":"online","@extra":"online"}),
        );
    }
    let start = std::time::Instant::now();
    // What each of them has said: the version, the first state, the last one.
    let mut said = [[false; 3]; 2];
    while start.elapsed().as_secs() < 10 {
        let Some(v) = lib.next() else { continue };
        let Some(who) = clients.iter().position(|id| v["@client_id"] == *id) else {
            continue;
        };
        if v["@extra"] == "version" {
            said[who][0] = v["value"] == "1.8.72";
        }
        if v["@extra"] == "online" {
            println!("online by default: {}", v["value"]);
        }
        match v["authorization_state"]["@type"].as_str() {
            Some("authorizationStateWaitTdlibParameters") => {
                said[who][1] = true;
                // The second one is closed only after the first one is gone.
                if who == 0 {
                    lib.send(clients[0], json!({"@type":"close"}))
                }
            }
            Some("authorizationStateClosed") => {
                said[who][2] = true;
                if who == 0 {
                    assert!(!said[1][2], "closing one account has closed another");
                    lib.send(clients[1], json!({"@type":"close"}))
                } else {
                    break;
                }
            }
            _ => {}
        }
    }
    assert_eq!(said, [[true; 3]; 2]);
}

// Writes the countries as Telegram knows them, with their codes and the way their numbers are
// written: TEST_API=<id:hash> COUNTRIES=<file> cargo test
// list_of_countries -- --ignored, then node scripts/countries.cjs.
// Nobody signs in, the test servers are enough.
#[test]
#[ignore = "only when the list is renewed"]
fn list_of_countries() {
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    let program = std::env::var("TEST_API").expect("TEST_API");
    let (id, hash) = program.split_once(':').unwrap();
    let id: i32 = id.parse().unwrap();
    let lib = Telegram::open().expect("tdjson");
    let client = lib.client();
    let dir = tempfile::tempdir().unwrap();
    let ask = |request: Value| {
        lib.send(client, request);
        let start = std::time::Instant::now();
        while start.elapsed().as_secs() < 60 {
            if let Some(v) = lib.next().filter(|v| v["@extra"] == "ask") {
                return v;
            }
        }
        panic!("no answer")
    };
    let ok = ask(
        json!({"@type":"setTdlibParameters","use_test_dc":true,"database_directory":dir.path(),
        "files_directory":dir.path().join("files"),"api_id":id,"api_hash":hash,
        "system_language_code":"ru","device_model":"PC","application_version":"1","@extra":"ask"}),
    );
    assert_eq!(ok["@type"], "ok", "{ok}");
    ask(
        json!({"@type":"setOption","name":"language_pack_id","value":{"@type":"optionValueString","value":"ru"},"@extra":"ask"}),
    );
    let all = ask(json!({"@type":"getCountries","@extra":"ask"}));
    let list = all["countries"].as_array().expect("countries").clone();
    let mut codes: Vec<String> = list
        .iter()
        .flat_map(|c| c["calling_codes"].as_array().unwrap().clone())
        .map(|c| c.as_str().unwrap().to_owned())
        .collect();
    codes.sort();
    codes.dedup();
    let mut numbers = serde_json::Map::new();
    for code in &codes {
        // Every beginning of up to three digits: several countries may share one code.
        let mut begins = vec![code.clone()];
        for size in 1..=3 {
            begins
                .extend((0..10_u32.pow(size)).map(|n| format!("{code}{n:0w$}", w = size as usize)));
        }
        for begin in begins {
            let v = ask(
                json!({"@type":"getPhoneNumberInfo","phone_number_prefix":begin,"@extra":"ask"}),
            );
            numbers.insert(
                begin,
                json!([
                    v["country"]["country_code"],
                    v["country_calling_code"],
                    v["formatted_phone_number"]
                ]),
            );
        }
    }
    let file = std::env::var("COUNTRIES").expect("COUNTRIES");
    std::fs::write(
        file,
        json!({"countries":list,"numbers":numbers}).to_string(),
    )
    .unwrap();
    lib.send(client, json!({"@type":"close"}));
    let start = std::time::Instant::now();
    while start.elapsed().as_secs() < 10 {
        if lib
            .next()
            .is_some_and(|v| v["authorization_state"]["@type"] == "authorizationStateClosed")
        {
            break;
        }
    }
}
