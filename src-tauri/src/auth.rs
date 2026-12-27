use crate::session::Session;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

#[derive(Clone, Copy, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    Starting,
    Setup,
    Phone,
    Code,
    Password,
    Ready,
    Unsupported,
    Closing,
    Closed,
    Failed,
}

#[derive(Serialize, Clone)]
pub struct View {
    pub revision: u64,
    pub step: Step,
    pub busy: bool,
    pub error: Option<&'static str>,
    pub network: &'static str,
}
impl Default for View {
    fn default() -> Self {
        Self {
            step: Step::Starting,
            revision: 0,
            busy: false,
            error: None,
            network: "connecting",
        }
    }
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Setup { id: i32, hash: String },
    Phone { value: String },
    Code { value: String },
    Password { value: String },
    Logout,
}

pub fn state(name: &str) -> Step {
    match name {
        "authorizationStateWaitTdlibParameters" => Step::Setup,
        "authorizationStateWaitPhoneNumber" => Step::Phone,
        "authorizationStateWaitCode" => Step::Code,
        "authorizationStateWaitPassword" => Step::Password,
        "authorizationStateReady" => Step::Ready,
        "authorizationStateLoggingOut" | "authorizationStateClosing" => Step::Closing,
        "authorizationStateClosed" => Step::Closed,
        _ => Step::Unsupported,
    }
}

pub fn parameters(s: &Session, dir: &Path) -> Value {
    json!({"@type":"setTdlibParameters","api_id":s.api_id,"api_hash":s.api_hash,
        "database_encryption_key":s.key,"database_directory":dir.join("td"),
        "files_directory":dir.join("files"),"use_test_dc":false,"use_secret_chats":false,
        "use_file_database":false,"use_chat_info_database":false,"use_message_database":false,
        "system_language_code":"ru","device_model":"Patsangram Desktop",
        "system_version":std::env::consts::OS,"application_version":env!("CARGO_PKG_VERSION")})
}
pub fn request(
    step: Step,
    action: Action,
    s: &mut Session,
    dir: &Path,
) -> Result<Value, &'static str> {
    match (step, action) {
        (Step::Setup, Action::Setup { id, hash })
            if id > 0 && hash.len() == 32 && hash.bytes().all(|c| c.is_ascii_hexdigit()) =>
        {
            s.api_id = id;
            s.api_hash = hash;
            s.save(dir).map_err(|_| "storage")?;
            Ok(parameters(s, dir))
        }
        (Step::Phone, Action::Phone { value })
            if value.starts_with('+')
                && (5..=16).contains(&value.len())
                && value[1..].bytes().all(|c| c.is_ascii_digit()) =>
        {
            Ok(
                json!({"@type":"setAuthenticationPhoneNumber","phone_number":value,"settings":{"@type":"phoneNumberAuthenticationSettings"}}),
            )
        }
        (Step::Code, Action::Code { value }) if !value.is_empty() && value.len() <= 128 => {
            Ok(json!({"@type":"checkAuthenticationCode","code":value}))
        }
        (Step::Password, Action::Password { value })
            if !value.is_empty() && value.len() <= 4096 =>
        {
            Ok(json!({"@type":"checkAuthenticationPassword","password":value}))
        }
        (Step::Ready, Action::Logout) => Ok(json!({"@type":"logOut"})),
        _ => Err("invalid"),
    }
}
pub fn error(v: &Value) -> &'static str {
    match v["code"].as_i64() {
        Some(429) => "limit",
        Some(500..) => "network",
        _ => match v["message"].as_str() {
            Some("API_ID_INVALID" | "API_ID_PUBLISHED_FLOOD") => "api",
            Some("PHONE_NUMBER_INVALID") => "phone",
            Some("PHONE_CODE_INVALID" | "PHONE_CODE_EXPIRED") => "code",
            Some("PASSWORD_HASH_INVALID") => "password",
            _ => "rejected",
        },
    }
}

#[test]
fn transitions_and_requests() {
    let mut s = Session::new().unwrap();
    let dir = Path::new(".");
    let password = || Action::Password {
        value: "  sample  ".into(),
    };
    assert!(request(Step::Code, password(), &mut s, dir).is_err());
    assert_eq!(
        request(Step::Password, password(), &mut s, dir).unwrap()["password"],
        "  sample  "
    );
    assert!(request(
        Step::Phone,
        Action::Phone {
            value: "abc".into()
        },
        &mut s,
        dir
    )
    .is_err());
    assert_eq!(state("authorizationStateWaitPassword"), Step::Password);
    assert_eq!(
        state("authorizationStateWaitRegistration"),
        Step::Unsupported
    );
    assert_eq!(state("authorizationStateReady"), Step::Ready);
    assert_eq!(error(&json!({"code":429,"message":"sensitive"})), "limit");
    assert_eq!(parameters(&s, dir)["use_secret_chats"], false);
}
