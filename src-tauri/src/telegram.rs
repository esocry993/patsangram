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

type SendFn = unsafe extern "C" fn(i32, *const c_char);
type ReceiveFn = unsafe extern "C" fn(f64) -> *const c_char;
type ExecuteFn = unsafe extern "C" fn(*const c_char) -> *const c_char;
type Library = (unsafe extern "C" fn() -> i32, SendFn, ReceiveFn, ExecuteFn);

pub struct Client {
    id: i32,
    send: SendFn,
    receive: ReceiveFn,
}

impl Client {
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
            let client = Self {
                send,
                receive,
                id: create(),
            };
            client.send(json!({"@type":"getOption","name":"version","@extra":"version"}));
            Ok(client)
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
    pub fn send(&self, request: Value) {
        let encoded = Zeroizing::new(
            CString::new(request.to_string())
                .unwrap()
                .into_bytes_with_nul(),
        );
        unsafe { (self.send)(self.id, encoded.as_ptr().cast()) }
    }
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

#[test]
fn native_handshake() {
    let client = Client::open().expect("tdjson");
    let start = std::time::Instant::now();
    let (mut version, mut initial, mut closing) = (false, false, false);
    while start.elapsed().as_secs() < 10 {
        let Some(v) = client.next() else { continue };
        if v["@extra"] == "version" {
            version = v["value"] == "1.8.72";
        }
        match v["authorization_state"]["@type"].as_str() {
            Some("authorizationStateWaitTdlibParameters") => initial = true,
            Some("authorizationStateClosed") => {
                assert!(version && initial && closing);
                return;
            }
            _ => {}
        }
        if initial && version && !closing {
            closing = true;
            client.send(json!({"@type":"close"}));
        }
    }
    panic!("TDLib handshake failed: version={version}, initial={initial}, closing={closing}")
}
