// Paying with a card. The number goes only to the payment system of the form, over HTTPS,
// and Telegram receives a one-time token instead of it. Nothing here is logged or stored.
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Provider {
    Smart {
        token: String,
        url: String,
        #[serde(default)]
        test: bool,
    },
    Stripe {
        token: String,
    },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Card {
    #[serde(deserialize_with = "secret")]
    number: Zeroizing<String>,
    month: u8,
    year: u16,
    #[serde(deserialize_with = "secret")]
    code: Zeroizing<String>,
    #[serde(default)]
    name: String,
    #[serde(default)]
    country: String,
    #[serde(default)]
    zip: String,
}
fn secret<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Zeroizing<String>, D::Error> {
    String::deserialize(d).map(Zeroizing::new)
}
struct Request {
    host: String,
    path: String,
    headers: String,
    body: Zeroizing<Vec<u8>>,
}

fn digits(s: &str, from: usize, to: usize) -> bool {
    (from..=to).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}
fn luhn(number: &str) -> bool {
    let sum: u32 = number
        .bytes()
        .rev()
        .enumerate()
        .map(|(i, b)| {
            let n = u32::from(b - b'0') * if i % 2 == 1 { 2 } else { 1 };
            n / 10 + n % 10
        })
        .sum();
    sum % 10 == 0
}
// A key becomes a part of a header.
fn key(s: &str) -> bool {
    !s.is_empty() && s.len() <= 512 && s.bytes().all(|b| b.is_ascii_graphic())
}
fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'0'..=b'9' | b'A'..=b'Z' | b'a'..=b'z' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}
// Cards are sent only to the addresses of the two payment systems.
fn smart_host(url: &str, test: bool) -> String {
    let fallback = if test {
        "tgb-playground.smart-glocal.com"
    } else {
        "tgb.smart-glocal.com"
    };
    Url::parse(url)
        .ok()
        .filter(|u| {
            u.scheme() == "https"
                && u.path() == "/cds/v1/tokenize/card"
                && u.port().is_none()
                && u.username().is_empty()
                && u.password().is_none()
                && u.query().is_none()
                && u.fragment().is_none()
        })
        .and_then(|u| u.host_str().map(str::to_owned))
        .filter(|h| h.ends_with(".smart-glocal.com"))
        .unwrap_or_else(|| fallback.into())
}
fn request(provider: &Provider, card: &Card) -> Option<Request> {
    if !digits(&card.number, 12, 19)
        || !luhn(&card.number)
        || !digits(&card.code, 3, 4)
        || !(1..=12).contains(&card.month)
        || !(2020..2100).contains(&card.year)
    {
        return None;
    }
    let (month, year) = (
        format!("{:02}", card.month),
        format!("{:02}", card.year % 100),
    );
    Some(match provider {
        Provider::Smart { token, url, test } if key(token) => {
            let body = Zeroizing::new(json!({"card":{"number":&*card.number,"expiration_month":month,"expiration_year":year,"security_code":&*card.code}})
                .to_string());
            Request {
                host: smart_host(url, *test),
                path: "/cds/v1/tokenize/card".into(),
                headers: format!("Content-Type: application/json\r\nX-PUBLIC-TOKEN: {token}\r\n"),
                body: Zeroizing::new(body.as_bytes().to_vec()),
            }
        }
        Provider::Stripe { token } if key(token) => {
            let mut body = Zeroizing::new(String::with_capacity(512));
            for (name, value) in [
                ("number", card.number.as_str()),
                ("cvc", &card.code),
                ("exp_month", &month),
                ("exp_year", &year),
                ("name", &card.name),
                ("address_country", &card.country),
                ("address_zip", &card.zip),
            ] {
                if !value.is_empty() {
                    if !body.is_empty() {
                        body.push('&')
                    }
                    body.push_str(&format!("card%5B{name}%5D={}", encode(value)));
                }
            }
            Request {
                host: "api.stripe.com".into(),
                path: "/v1/tokens".into(),
                headers: format!(
                    "Content-Type: application/x-www-form-urlencoded\r\nStripe-Version: 2015-10-12\r\nAuthorization: Bearer {token}\r\n"
                ),
                body: Zeroizing::new(body.as_bytes().to_vec()),
            }
        }
        _ => return None,
    })
}
// What Telegram gets instead of the card.
fn credentials(provider: &Provider, answer: &Value) -> Option<String> {
    let (field, id) = match provider {
        Provider::Smart { .. } => ("token", answer["data"]["token"].as_str()?),
        Provider::Stripe { .. } => ("id", answer["id"].as_str()?),
    };
    (!id.is_empty()).then(|| json!({"type":"card",field:id}).to_string())
}

#[tauri::command]
pub async fn card_token(provider: Provider, card: Card) -> Result<String, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let r = request(&provider, &card).ok_or("card")?;
        let (_, body) = post(&r).ok_or("network")?;
        let answer: Value = serde_json::from_slice(&body).map_err(|_| "network")?;
        credentials(&provider, &answer).ok_or("card")
    })
    .await
    .map_err(|_| "network")?
}

#[cfg(windows)]
fn post(r: &Request) -> Option<(u32, Vec<u8>)> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut core::ffi::c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe { WinHttpCloseHandle(self.0) };
        }
    }
    let open = |h: *mut core::ffi::c_void| (!h.is_null()).then_some(Handle(h));
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain([0]).collect() };
    let length = u32::try_from(r.body.len()).ok()?;
    // The certificate is checked by Windows, and a redirect would carry the card elsewhere.
    unsafe {
        let session = open(WinHttpOpen(
            wide("Rustgram").as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ))?;
        WinHttpSetTimeouts(session.0, 15_000, 15_000, 30_000, 60_000);
        let connection = open(WinHttpConnect(session.0, wide(&r.host).as_ptr(), 443, 0))?;
        let request = open(WinHttpOpenRequest(
            connection.0,
            wide("POST").as_ptr(),
            wide(&r.path).as_ptr(),
            null(),
            null(),
            null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        let never = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
        let set = WinHttpSetOption(
            request.0,
            WINHTTP_OPTION_REDIRECT_POLICY,
            (&raw const never).cast(),
            4,
        );
        let headers = wide(&r.headers);
        if set == 0
            || WinHttpSendRequest(
                request.0,
                headers.as_ptr(),
                u32::MAX,
                r.body.as_ptr().cast(),
                length,
                length,
                0,
            ) == 0
            || WinHttpReceiveResponse(request.0, null_mut()) == 0
        {
            return None;
        }
        let (mut status, mut size) = (0u32, 4u32);
        if WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            (&raw mut status).cast(),
            &mut size,
            null_mut(),
        ) == 0
        {
            return None;
        }
        let mut body = vec![];
        let mut part = [0u8; 8192];
        loop {
            let mut read = 0;
            if WinHttpReadData(
                request.0,
                part.as_mut_ptr().cast(),
                part.len() as u32,
                &mut read,
            ) == 0
                || body.len() > 256 * 1024
            {
                return None;
            }
            if read == 0 {
                return Some((status, body));
            }
            body.extend_from_slice(&part[..read as usize]);
        }
    }
}
#[cfg(not(windows))]
fn post(_: &Request) -> Option<(u32, Vec<u8>)> {
    None
}

// How the page of a payment system or of a bank ended.
#[derive(Debug, PartialEq)]
enum Step {
    Stay,
    Refuse,
    // The page came back to Telegram: everything has been done.
    Back,
    Form(Value),
}
const RESULT: &str = "result.rustgram.invalid";
// The page reports to Telegram through this object. The window has no access to the
// application, so the report leaves as an address that is never opened.
const BRIDGE: &str = r#"(() => {
  const postEvent = (type, data) => {
    if (type === "payment_form_submit")
      location.href = "https://result.rustgram.invalid/?d=" +
        encodeURIComponent(typeof data === "string" ? data : JSON.stringify(data))
  }
  Object.defineProperty(window, "TelegramWebviewProxy", { value: { postEvent } })
})()"#;
fn step(url: &Url) -> Step {
    let host = url.host_str().unwrap_or_default();
    match url.scheme() {
        "tg" => Step::Back,
        "https" if matches!(host, "t.me" | "telegram.me" | "telegram.dog") => Step::Back,
        "https" if host == RESULT => {
            let data = url.query_pairs().find(|(k, _)| k == "d").map(|(_, v)| v);
            let root: Value = data
                .and_then(|d| serde_json::from_str(&d).ok())
                .unwrap_or_default();
            if root["credentials"].is_object() {
                Step::Form(json!({"title":root["title"].as_str().unwrap_or_default(),
                    "credentials":root["credentials"].to_string()}))
            } else {
                Step::Refuse
            }
        }
        "https" => Step::Stay,
        "about" if url.path() == "blank" => Step::Stay,
        _ => Step::Refuse,
    }
}

type Answer = std::sync::Arc<Mutex<Option<oneshot::Sender<Value>>>>;
fn finish(answer: &Answer, value: Value) {
    if let Some(tx) = answer.lock().ok().and_then(|mut a| a.take()) {
        let _ = tx.send(value);
    }
}
#[tauri::command]
pub async fn pay_page(app: AppHandle, url: String) -> Result<Value, ()> {
    let url = Url::parse(&url).map_err(|_| ())?;
    if url.scheme() != "https"
        || step(&url) != Step::Stay
        || app.get_webview_window("pay").is_some()
    {
        return Err(());
    }
    let title = |u: &Url| format!("Оплата · {}", u.host_str().unwrap_or_default());
    let (tx, rx) = oneshot::channel();
    let answer: Answer = std::sync::Arc::new(Mutex::new(Some(tx)));
    let (moved, closed) = (answer.clone(), answer);
    let window = WebviewWindowBuilder::new(&app, "pay", WebviewUrl::External(url.clone()))
        .title(title(&url))
        .inner_size(480.0, 720.0)
        .min_inner_size(360.0, 480.0)
        .center()
        .incognito(true)
        // The page with a card is not seen in a stream or in a recording.
        .content_protected(true)
        .initialization_script(BRIDGE)
        .on_navigation(move |url| match step(url) {
            Step::Stay => true,
            Step::Refuse => false,
            Step::Back => {
                finish(&moved, json!({"kind":"back"}));
                false
            }
            Step::Form(mut form) => {
                form["kind"] = json!("form");
                finish(&moved, form);
                false
            }
        })
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        // There is no address bar, so the title tells whose page this is.
        .on_page_load(move |window, page| {
            if page.url().scheme() == "https" {
                let _ = window.set_title(&title(page.url()));
            }
        })
        .build()
        .map_err(|_| ())?;
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            finish(&closed, json!({"kind":"closed"}))
        }
    });
    let result = rx.await.map_err(|_| ())?;
    if let Some(w) = app.get_webview_window("pay") {
        let _ = w.close();
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn card(number: &str) -> Card {
        serde_json::from_value(
            json!({"number":number,"month":3,"year":2031,"code":"123","name":"IVAN & CO"}),
        )
        .unwrap()
    }
    #[test]
    fn cards_go_only_to_the_payment_system() {
        let smart = |url: &str| Provider::Smart {
            token: "pub_1".into(),
            url: url.into(),
            test: false,
        };
        let good = "https://eu.smart-glocal.com/cds/v1/tokenize/card";
        let r = request(&smart(good), &card("4242424242424242")).unwrap();
        assert_eq!(r.host, "eu.smart-glocal.com");
        let body: Value = serde_json::from_slice(&r.body).unwrap();
        assert_eq!(
            body["card"],
            json!({"number":"4242424242424242","expiration_month":"03","expiration_year":"31","security_code":"123"})
        );
        for bad in [
            "",
            "http://eu.smart-glocal.com/cds/v1/tokenize/card",
            "https://evil.com/cds/v1/tokenize/card",
            "https://evilsmart-glocal.com/cds/v1/tokenize/card",
            "https://a@eu.smart-glocal.com/cds/v1/tokenize/card",
            "https://eu.smart-glocal.com:8443/cds/v1/tokenize/card",
            "https://eu.smart-glocal.com/other",
        ] {
            let r = request(&smart(bad), &card("4242424242424242")).unwrap();
            assert_eq!(r.host, "tgb.smart-glocal.com", "{bad}");
        }
        assert!(request(&smart(good), &card("4242424242424241")).is_none());
        assert!(request(&smart(good), &card("4242 4242")).is_none());
        let split = Provider::Stripe {
            token: "pk\r\nHost: evil".into(),
        };
        assert!(request(&split, &card("4242424242424242")).is_none());
        let stripe = Provider::Stripe { token: "pk".into() };
        let r = request(&stripe, &card("4242424242424242")).unwrap();
        assert_eq!(
            String::from_utf8(r.body.to_vec()).unwrap(),
            "card%5Bnumber%5D=4242424242424242&card%5Bcvc%5D=123&card%5Bexp_month%5D=03&card%5Bexp_year%5D=31&card%5Bname%5D=IVAN%20%26%20CO"
        );
        assert_eq!(
            credentials(&stripe, &json!({"id":"tok_1"})).unwrap(),
            r#"{"id":"tok_1","type":"card"}"#
        );
        let data = json!({"status":"ok","data":{"token":"t1"}});
        assert_eq!(
            credentials(&smart(good), &data).unwrap(),
            r#"{"token":"t1","type":"card"}"#
        );
        assert!(credentials(&stripe, &json!({"error":{"code":"card_declined"}})).is_none());
    }
    #[test]
    fn the_page_can_only_report() {
        let at = |s: &str| step(&Url::parse(s).unwrap());
        assert_eq!(at("https://bank.example/3ds?x=1"), Step::Stay);
        assert_eq!(at("https://t.me/PremiumBot"), Step::Back);
        assert_eq!(at("tg://resolve?domain=x"), Step::Back);
        for bad in [
            "http://tauri.localhost/",
            "http://bank.example/",
            "file:///c:/windows/",
            "javascript:alert(1)",
            "https://result.rustgram.invalid/?d=no",
        ] {
            assert_eq!(at(bad), Step::Refuse, "{bad}");
        }
        let data = encode(r#"{"title":"Visa *4242","credentials":{"type":"card","id":"я"}}"#);
        assert_eq!(
            at(&format!("https://result.rustgram.invalid/?d={data}")),
            Step::Form(json!({"title":"Visa *4242","credentials":r#"{"id":"я","type":"card"}"#}))
        );
    }
}
