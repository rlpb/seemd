//! Languages. The interface is written in Italian in the source; web/i18n/<code>.json maps each Italian text to another
//! language. The host translates its own texts (dialogs, menus, messages) with tr(), the page with the same dictionary.

use serde_json::{json, Map, Value};
use std::sync::RwLock;
use tauri::{AppHandle, Runtime};

pub const CODES: [&str; 16] =
    ["it", "en", "es", "fr", "de", "pt", "nl", "pl", "tr", "ru", "ar", "hi", "zh-Hans", "zh-Hant", "ja", "ko"];

struct State {
    code: String,
    pref: String,
    dict: Option<Map<String, Value>>,
}

static STATE: RwLock<State> = RwLock::new(State { code: String::new(), pref: String::new(), dict: None });

/// Loads the language chosen in the menu, otherwise the one the system is shown in; English when that one is not available.
pub fn load<R: Runtime>(app: &AppHandle<R>, pref: &str) {
    let code = resolve(pref);
    let mut dict = None;
    if code != "it" {
        if let Some(asset) = app.asset_resolver().get(format!("i18n/{}.json", code)) {
            if let Ok(Value::Object(m)) = serde_json::from_slice::<Value>(&asset.bytes) {
                dict = Some(m);
            }
        }
    }
    let mut s = STATE.write().unwrap();
    s.code = if code != "it" && dict.is_none() { "it".into() } else { code };
    s.pref = pref.to_string();
    s.dict = dict;
}

fn resolve(pref: &str) -> String {
    for c in CODES {
        if c.eq_ignore_ascii_case(pref) {
            return c.to_string();
        }
    }
    let mut wanted: Vec<String> = Vec::new();
    if let Ok(forced) = std::env::var("SEEMD_UI_CULTURE") {
        // tests only
        if !forced.is_empty() {
            wanted.push(forced);
        }
    }
    if wanted.is_empty() {
        wanted.extend(sys_locale::get_locales());
    }
    for tag in wanted {
        let tag = tag.replace('_', "-");
        let tag = tag.split(['.', '@']).next().unwrap_or("").to_string(); // "it_IT.UTF-8" on Linux
        let lower = tag.to_ascii_lowercase();
        if lower.starts_with("zh") {
            let trad =
                lower.contains("hant") || lower.ends_with("-tw") || lower.ends_with("-hk") || lower.ends_with("-mo");
            return if trad { "zh-Hant".into() } else { "zh-Hans".into() };
        }
        let primary = lower.split('-').next().unwrap_or("");
        for c in CODES {
            if c.eq_ignore_ascii_case(primary) {
                return c.to_string();
            }
        }
    }
    "en".into()
}

/// A text of the host in the language in use. "{0}", "{1}" are filled by trf().
pub fn tr(s: &str) -> String {
    let st = STATE.read().unwrap();
    if let Some(d) = &st.dict {
        if let Some(Value::String(r)) = d.get(s) {
            if !r.is_empty() {
                return r.clone();
            }
        }
    }
    s.to_string()
}

pub fn trf(s: &str, args: &[&str]) -> String {
    let mut r = tr(s);
    for (i, a) in args.iter().enumerate() {
        r = r.replace(&format!("{{{}}}", i), a);
    }
    r
}

/// What the page receives: the language in use, the one chosen ("" = like the system) and the dictionary.
pub fn message() -> Value {
    let st = STATE.read().unwrap();
    json!({ "t": "lang", "code": st.code, "pref": st.pref, "dict": st.dict })
}

/// Script that hands the language to a page before it starts (the page is written in Italian).
pub fn page_script() -> String {
    format!("window.__seemdLang={};", message())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_choice_wins() {
        assert_eq!(resolve("de"), "de");
        assert_eq!(resolve("ZH-hant"), "zh-Hant");
    }
}
