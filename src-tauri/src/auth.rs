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
    // The code for another device of the same account.
    Qr,
    Email,
    EmailCode,
    Code,
    Password,
    // The number has no account yet. Only the official programs can make one.
    Unregistered,
    Ready,
    Unsupported,
    Closing,
    Closed,
    Failed,
}
impl Step {
    // The account is not entered yet, so everything that is here can be thrown away.
    pub fn entering(self) -> bool {
        matches!(
            self,
            Step::Setup
                | Step::Phone
                | Step::Qr
                | Step::Email
                | Step::EmailCode
                | Step::Code
                | Step::Password
                | Step::Unregistered
                | Step::Unsupported
        )
    }
}

#[derive(Serialize, Clone)]
pub struct View {
    pub revision: u64,
    pub step: Step,
    pub busy: bool,
    pub error: Option<&'static str>,
    // How many seconds Telegram asks to wait after too many attempts.
    pub pause: i64,
    pub network: &'static str,
    pub details: Details,
}
impl Default for View {
    fn default() -> Self {
        Self {
            step: Step::Starting,
            revision: 0,
            busy: false,
            error: None,
            pause: 0,
            network: "connecting",
            details: Details::default(),
        }
    }
}
// What the current step has to tell.
#[derive(Serialize, Clone, Default, PartialEq, Debug)]
pub struct Details {
    pub link: String,
    phone: String,
    // How the code was sent, how long it is, and how it can be sent again.
    pub way: &'static str,
    pub length: i64,
    next: &'static str,
    wait: i64,
    // What is known about it: the beginning of a word, the last digits of a number.
    clue: String,
    hint: String,
    recover: bool,
    mail: String,
    // Where the computer is, as Telegram sees it: the first guess for the code of the number.
    pub country: String,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Setup {
        id: i32,
        hash: String,
    },
    Phone {
        value: String,
    },
    Qr,
    Email {
        value: String,
    },
    EmailCode {
        value: String,
    },
    Code {
        value: String,
    },
    // The code once more, in the next way.
    Resend,
    Password {
        value: String,
    },
    // A letter with a code for those who have forgotten the password, and the new password.
    Recover,
    Renew {
        code: String,
        value: String,
        hint: String,
    },
    // Back to the number. See Core::again.
    Restart,
    Logout,
}

pub fn state(name: &str) -> Step {
    match name {
        "authorizationStateWaitTdlibParameters" => Step::Setup,
        "authorizationStateWaitPhoneNumber" => Step::Phone,
        "authorizationStateWaitOtherDeviceConfirmation" => Step::Qr,
        "authorizationStateWaitEmailAddress" => Step::Email,
        "authorizationStateWaitEmailCode" => Step::EmailCode,
        "authorizationStateWaitCode" => Step::Code,
        "authorizationStateWaitPassword" => Step::Password,
        "authorizationStateWaitRegistration" => Step::Unregistered,
        "authorizationStateReady" => Step::Ready,
        "authorizationStateLoggingOut" | "authorizationStateClosing" => Step::Closing,
        "authorizationStateClosed" => Step::Closed,
        _ => Step::Unsupported,
    }
}

fn way(t: &Value) -> &'static str {
    match t["@type"].as_str().unwrap_or_default() {
        "" => "",
        "authenticationCodeTypeTelegramMessage" => "app",
        "authenticationCodeTypeSms"
        | "authenticationCodeTypeFirebaseAndroid"
        | "authenticationCodeTypeFirebaseIos" => "sms",
        "authenticationCodeTypeSmsWord" => "word",
        "authenticationCodeTypeSmsPhrase" => "phrase",
        "authenticationCodeTypeCall" => "call",
        "authenticationCodeTypeMissedCall" => "missed",
        "authenticationCodeTypeFragment" => "fragment",
        _ => "other",
    }
}
pub fn details(state: &Value) -> Details {
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    let (info, sent) = (&state["code_info"], &state["code_info"]["type"]);
    Details {
        link: text(&state["link"]),
        phone: text(&info["phone_number"]),
        way: way(sent),
        length: sent["length"]
            .as_i64()
            .or(info["length"].as_i64())
            .unwrap_or_default(),
        next: way(&info["next_type"]),
        wait: info["timeout"].as_i64().unwrap_or_default(),
        clue: ["first_letter", "first_word", "phone_number_prefix"]
            .iter()
            .map(|k| text(&sent[k]))
            .find(|t| !t.is_empty())
            .unwrap_or_default(),
        hint: text(&state["password_hint"]),
        recover: state["has_recovery_email_address"] == true,
        mail: [
            &info["email_address_pattern"],
            &state["recovery_email_address_pattern"],
        ]
        .iter()
        .map(|v| text(v))
        .find(|t| !t.is_empty())
        .unwrap_or_default(),
        country: String::new(),
    }
}

// The servers where Telegram lets clients be tried out, with people that do not exist.
// Only a build made for a check uses them, see CONTRIBUTING.md.
pub const TEST_SERVER: bool = option_env!("TELEGRAM_TEST_SERVER").is_some();
// The journal of TDLib in the folder "td". Where it is, there is a session.
pub const JOURNAL: &str = if TEST_SERVER {
    "td/td_test.binlog"
} else {
    "td/td.binlog"
};
pub fn parameters(s: &Session, dir: &Path) -> Value {
    json!({"@type":"setTdlibParameters","api_id":s.api_id,"api_hash":s.api_hash,
        "database_encryption_key":s.key,"database_directory":dir.join("td"),
        "files_directory":dir.join("files"),"use_test_dc":TEST_SERVER,"use_secret_chats":false,
        "use_file_database":false,"use_chat_info_database":false,"use_message_database":false,
        "system_language_code":crate::words::lang(),"device_model":"Potsangram Desktop",
        "system_version":std::env::consts::OS,"application_version":crate::releases::called(env!("CARGO_PKG_VERSION"))})
}
// What Telegram itself says, its notices and the terms of a subscription, comes in this language.
pub fn language() -> Value {
    json!({"@type":"setOption","name":"language_pack_id",
        "value":{"@type":"optionValueString","value":crate::words::lang()}})
}
// `others` are the accounts that are entered already: their phones do not have to be asked.
pub fn request(
    step: Step,
    action: Action,
    s: &mut Session,
    dir: &Path,
    others: &[i64],
) -> Result<Value, &'static str> {
    let code = |value: &str| !value.is_empty() && value.len() <= 128;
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
        (Step::Phone, Action::Qr) => {
            Ok(json!({"@type":"requestQrCodeAuthentication","other_user_ids":others}))
        }
        (Step::Email, Action::Email { value })
            if value.len() <= 254
                && value
                    .split_once('@')
                    .is_some_and(|(a, b)| !a.is_empty() && b.contains('.')) =>
        {
            Ok(json!({"@type":"setAuthenticationEmailAddress","email_address":value}))
        }
        (Step::EmailCode, Action::EmailCode { value }) if code(&value) => Ok(
            json!({"@type":"checkAuthenticationEmailCode","code":{"@type":"emailAddressAuthenticationCode","code":value}}),
        ),
        (Step::Code, Action::Code { value }) if code(&value) => {
            Ok(json!({"@type":"checkAuthenticationCode","code":value}))
        }
        (Step::Code | Step::EmailCode, Action::Resend) => Ok(
            json!({"@type":"resendAuthenticationCode","reason":{"@type":"resendCodeReasonUserRequest"}}),
        ),
        (Step::Password, Action::Password { value })
            if !value.is_empty() && value.len() <= 4096 =>
        {
            Ok(json!({"@type":"checkAuthenticationPassword","password":value}))
        }
        (Step::Password, Action::Recover) => {
            Ok(json!({"@type":"requestAuthenticationPasswordRecovery"}))
        }
        // Without a new password Telegram would switch the second step off, so it is asked for.
        (
            Step::Password,
            Action::Renew {
                code: sent,
                value,
                hint,
            },
        ) if code(&sent) && !value.is_empty() && value.len() <= 4096 && hint != value => Ok(
            json!({"@type":"recoverAuthenticationPassword","recovery_code":sent,"new_password":value,"new_hint":hint}),
        ),
        (Step::Ready, Action::Logout) => Ok(json!({"@type":"logOut"})),
        _ => Err("invalid"),
    }
}
pub fn error(v: &Value) -> &'static str {
    match v["code"].as_i64() {
        Some(429) => "limit",
        Some(500..) => "network",
        _ => match v["message"].as_str().unwrap_or_default() {
            "API_ID_INVALID" | "API_ID_PUBLISHED_FLOOD" => "api",
            "PHONE_NUMBER_INVALID" => "phone",
            "PHONE_NUMBER_BANNED" => "banned",
            "PHONE_NUMBER_FLOOD" | "PHONE_PASSWORD_FLOOD" => "limit",
            "PHONE_CODE_INVALID" | "PHONE_CODE_EMPTY" | "EMAIL_CODE_INVALID" | "CODE_INVALID" => {
                "code"
            }
            "PHONE_CODE_EXPIRED" | "EMAIL_VERIFY_EXPIRED" | "PASSWORD_RECOVERY_EXPIRED" => {
                "expired"
            }
            "PASSWORD_HASH_INVALID" => "password",
            "EMAIL_INVALID" | "EMAIL_NOT_ALLOWED" => "email",
            _ => "rejected",
        },
    }
}
// "Too Many Requests: retry after 35"
pub fn pause(v: &Value) -> i64 {
    let words = v["message"].as_str().unwrap_or_default();
    match v["code"].as_i64() {
        Some(429) => words
            .rsplit(' ')
            .next()
            .and_then(|n| n.parse().ok())
            .unwrap_or_default(),
        _ => 0,
    }
}

#[test]
fn transitions_and_requests() {
    let mut s = Session::new().unwrap();
    let dir = Path::new(".");
    let password = || Action::Password {
        value: "  sample  ".into(),
    };
    let mut ask = |step, action| request(step, action, &mut s, dir, &[7]);
    assert!(ask(Step::Code, password()).is_err());
    assert_eq!(
        ask(Step::Password, password()).unwrap()["password"],
        "  sample  "
    );
    let phone = |value: &str| Action::Phone {
        value: value.into(),
    };
    assert!(ask(Step::Phone, phone("abc")).is_err());
    assert!(ask(Step::Ready, phone("+99966")).is_err());
    assert_eq!(
        ask(Step::Phone, Action::Qr).unwrap()["other_user_ids"],
        json!([7])
    );
    assert!(ask(Step::Code, Action::Qr).is_err());
    assert_eq!(
        ask(Step::Code, Action::Resend).unwrap()["@type"],
        "resendAuthenticationCode"
    );
    assert!(ask(Step::Password, Action::Resend).is_err());
    let renew = |value: &str| Action::Renew {
        code: "12345".into(),
        value: value.into(),
        hint: String::new(),
    };
    // An empty password would take the protection off.
    assert!(ask(Step::Password, renew("")).is_err());
    assert_eq!(
        ask(Step::Password, renew("sample")).unwrap()["recovery_code"],
        "12345"
    );
    let mail = |value: &str| Action::Email {
        value: value.into(),
    };
    assert!(ask(Step::Email, mail("nobody")).is_err());
    assert!(ask(Step::Email, mail("a@example.org")).is_ok());
    // Nothing that is entered can be started over or thrown away by mistake.
    assert!(!Step::Ready.entering() && !Step::Closing.entering() && !Step::Starting.entering());
    assert!(ask(Step::Phone, Action::Logout).is_err());
    assert!(ask(Step::Ready, Action::Restart).is_err());
}
#[test]
fn states_tell_what_is_needed() {
    for (name, step) in [
        ("authorizationStateWaitPassword", Step::Password),
        ("authorizationStateWaitRegistration", Step::Unregistered),
        ("authorizationStateWaitOtherDeviceConfirmation", Step::Qr),
        ("authorizationStateWaitPremiumPurchase", Step::Unsupported),
        ("authorizationStateReady", Step::Ready),
    ] {
        assert_eq!(state(name), step);
    }
    let d = details(
        &json!({"@type":"authorizationStateWaitCode","code_info":{"phone_number":"99966","timeout":60,
        "type":{"@type":"authenticationCodeTypeTelegramMessage","length":5},"next_type":{"@type":"authenticationCodeTypeSms","length":5}}}),
    );
    assert_eq!((d.way, d.length, d.next, d.wait), ("app", 5, "sms", 60));
    let d = details(
        &json!({"@type":"authorizationStateWaitEmailCode","code_info":{"email_address_pattern":"a**@example.org","length":6}}),
    );
    assert_eq!(
        (d.way, d.length, d.mail.as_str()),
        ("", 6, "a**@example.org")
    );
    let d = details(
        &json!({"password_hint":"как всегда","has_recovery_email_address":true,"recovery_email_address_pattern":""}),
    );
    assert!(d.recover && d.hint == "как всегда" && d.mail.is_empty());
    let flood = json!({"code":429,"message":"Too Many Requests: retry after 35"});
    assert_eq!((error(&flood), pause(&flood)), ("limit", 35));
    assert_eq!(
        error(&json!({"code":400,"message":"sensitive"})),
        "rejected"
    );
    let s = Session::new().unwrap();
    assert_eq!(parameters(&s, Path::new("."))["use_secret_chats"], false);
}
