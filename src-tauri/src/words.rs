//! The language of the program. Phrases are written in Russian where they are said, the other
//! languages are in the folder words, one file for the page and for Rust.
use std::{
    collections::HashMap,
    fmt::Display,
    path::Path,
    sync::{
        atomic::{AtomicUsize, Ordering},
        OnceLock,
    },
};

// The first one is the language of the sources.
const LANGUAGES: [(&str, &str); 4] = [
    ("ru", "{}"),
    ("en", include_str!("../../words/en.json")),
    ("de", include_str!("../../words/de.json")),
    ("uk", include_str!("../../words/uk.json")),
];
const FILE: &str = "language";
static NOW: AtomicUsize = AtomicUsize::new(0);
type Words = HashMap<String, String>;
static WORDS: [OnceLock<Words>; LANGUAGES.len()] = [const { OnceLock::new() }; LANGUAGES.len()];

fn known(name: &str) -> Option<usize> {
    LANGUAGES.iter().position(|(l, _)| *l == name.trim())
}

// Before anything is shown. Who had the program before there was a choice keeps Russian.
pub fn start(profile: &Path) {
    let file = profile.join(FILE);
    let saved = std::fs::read_to_string(&file).ok().and_then(|s| known(&s));
    let lang = saved.unwrap_or_else(|| {
        // The page keeps its own things in the last one, also of who has not entered yet.
        let old = ["session.dpapi", "td", "EBWebView"];
        let old = old.iter().any(|name| profile.join(name).exists());
        let lang = if old { 0 } else { of_system() };
        let _ = std::fs::create_dir_all(profile);
        let _ = std::fs::write(&file, LANGUAGES[lang].0);
        lang
    });
    NOW.store(lang, Ordering::Relaxed);
}

pub fn lang() -> &'static str {
    LANGUAGES[NOW.load(Ordering::Relaxed)].0
}
// For the page, before its first line.
pub fn script() -> String {
    format!("window.words='{}';", lang())
}

pub fn say(phrase: &'static str) -> &'static str {
    let now = NOW.load(Ordering::Relaxed);
    if now == 0 {
        return phrase;
    }
    WORDS[now]
        .get_or_init(|| serde_json::from_str(LANGUAGES[now].1).unwrap_or_default())
        .get(phrase)
        .map_or(phrase, String::as_str)
}
/// A phrase with places {0}, {1} for what is put into it.
pub fn fill(phrase: &'static str, values: &[&dyn Display]) -> String {
    let mut out = String::new();
    let mut rest = say(phrase);
    while let Some(at) = rest.find('{') {
        let end = rest[at..].find('}').map(|n| at + n);
        let value = end.and_then(|end| values.get(rest[at + 1..end].parse::<usize>().ok()?));
        let (Some(end), Some(value)) = (end, value) else {
            break;
        };
        out += &rest[..at];
        out += &value.to_string();
        rest = &rest[end + 1..];
    }
    out + rest
}
#[macro_export]
macro_rules! say {
    ($phrase:literal, $($value:expr),+) => {
        $crate::words::fill($phrase, &[$(&$value as &dyn std::fmt::Display),+])
    };
}

#[cfg(windows)]
fn of_system() -> usize {
    use windows_sys::Win32::{
        Globalization::GetUserDefaultUILanguage, UI::Input::KeyboardAndMouse::GetKeyboardLayoutList,
    };
    let mut typed = [std::ptr::null_mut(); 16];
    let (shown, count) = unsafe {
        (
            GetUserDefaultUILanguage(),
            GetKeyboardLayoutList(typed.len() as i32, typed.as_mut_ptr()),
        )
    };
    let typed = typed.iter().take(count.max(0) as usize);
    known(best(shown, typed.map(|l| *l as usize as u16))).unwrap_or(0)
}
// The low ten bits are the language, the others are the country. Many who speak Russian or
// Ukrainian have Windows in English, but the keyboard gives them away.
#[cfg(any(windows, test))]
fn best(shown: u16, typed: impl Iterator<Item = u16>) -> &'static str {
    const RUSSIAN: u16 = 0x19;
    const UKRAINIAN: u16 = 0x22;
    // Russian, Belarusian, Kazakh, Kyrgyz, Tajik, Uzbek, Armenian.
    let near = [RUSSIAN, 0x23, 0x3f, 0x40, 0x28, 0x43, 0x2b];
    let shown = shown & 0x3ff;
    let typed: Vec<u16> = typed.map(|l| l & 0x3ff).collect();
    if shown == UKRAINIAN {
        "uk"
    } else if near.contains(&shown) || typed.contains(&RUSSIAN) {
        "ru"
    } else if typed.contains(&UKRAINIAN) {
        "uk"
    } else if shown == 7 {
        "de"
    } else {
        "en"
    }
}
#[cfg(not(windows))]
fn of_system() -> usize {
    0
}

// Messages already shown keep their words, so the program begins anew, as Telegram Desktop does.
#[tauri::command]
pub fn speak(app: tauri::AppHandle, language: String) -> Result<(), &'static str> {
    let lang = known(&language).ok_or("unknown")?;
    let dir = crate::desktop::profile(&app).map_err(|_| "folder")?;
    let file = dir.join(FILE);
    let before = std::fs::read(&file).ok();
    std::fs::write(&file, LANGUAGES[lang].0).map_err(|_| "folder")?;
    if cfg!(windows) {
        crate::update::anew(&app).map_err(|_| {
            // Nothing has changed on the screen, so the next start must not surprise either.
            let _ = match before {
                Some(text) => std::fs::write(&file, text),
                None => std::fs::remove_file(&file),
            };
            "restart"
        })
    } else {
        NOW.store(lang, Ordering::Relaxed);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_language_is_read_and_filled() {
        for (name, text) in LANGUAGES {
            let words: Words = serde_json::from_str(text).unwrap();
            assert!(name == "ru" || words.len() > 1000, "{name}");
        }
        assert_eq!(say("Фото"), "Фото");
        assert_eq!(fill("Опрос · {0}", &[&"{0} и {1}"]), "Опрос · {0} и {1}");
        assert_eq!(fill("нет {7} такого", &[&1]), "нет {7} такого");
    }
    #[test]
    fn a_new_profile_speaks_as_its_computer() {
        assert_eq!(best(0x0419, [].into_iter()), "ru");
        assert_eq!(best(0x0409, [0x0409, 0x0419].into_iter()), "ru");
        assert_eq!(best(0x0c07, [0x0407].into_iter()), "de");
        assert_eq!(best(0x0409, [0x0409, 0x0407].into_iter()), "en");
        assert_eq!(best(0x0411, [].into_iter()), "en");
        assert_eq!(best(0x0422, [0x0419].into_iter()), "uk");
        assert_eq!(best(0x0409, [0x0409, 0x0422].into_iter()), "uk");
        assert_eq!(best(0x0409, [0x0422, 0x0419].into_iter()), "ru");
    }
    #[test]
    fn the_choice_is_kept_and_old_profiles_stay_russian() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("session.dpapi"), "x").unwrap();
        start(dir.path());
        assert_eq!(lang(), "ru");
        assert_eq!(
            std::fs::read_to_string(dir.path().join(FILE)).unwrap(),
            "ru"
        );
    }
}
