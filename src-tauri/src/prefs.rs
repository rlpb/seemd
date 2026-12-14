//! Where settings live, and the few the host keeps itself (the page keeps its own in the web view's storage).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The settings folder: SEEMD_DATA (tests), else a writable "data" folder next to the program (that is what makes a copy
/// portable: the portable package ships with the folder), else the per-user folder of the platform.
pub fn data_dir() -> &'static Path {
    static DIR: OnceLock<PathBuf> = OnceLock::new();
    DIR.get_or_init(|| {
        let dir = custom_dir().unwrap_or_else(|| {
            dirs::data_local_dir().unwrap_or_else(std::env::temp_dir).join("SeeMD")
        });
        let _ = fs::create_dir_all(&dir);
        dir
    })
}

/// A test profile or a portable copy: a separate application that never talks to the user's running SeeMD.
pub fn custom_dir() -> Option<PathBuf> {
    static DIR: OnceLock<Option<PathBuf>> = OnceLock::new();
    DIR.get_or_init(|| {
        if let Ok(d) = std::env::var("SEEMD_DATA") {
            if !d.is_empty() {
                return Some(PathBuf::from(d));
            }
        }
        let exe = std::env::current_exe().ok()?;
        let p = exe.parent()?.join("data");
        if !p.is_dir() {
            return None;
        }
        // a copy unpacked where the user cannot write (Program Files, a read-only share) falls back to the profile
        let probe = p.join(format!("write-{}.tmp", std::process::id()));
        fs::write(&probe, b"").ok()?;
        let _ = fs::remove_file(&probe);
        Some(p)
    })
    .clone()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Clone, Debug)]
pub struct Prefs {
    pub lang: String, // "" = the language of the system
    pub bounds: Option<Bounds>, // logical pixels
    pub max: bool,
    pub dark: Option<bool>,
    pub bg: Option<String>, // #RRGGBB
    pub resident: bool, // opt-in: nothing runs in the background unless the user asks for it
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs { lang: String::new(), bounds: None, max: false, dark: None, bg: None, resident: false }
    }
}

fn file() -> PathBuf {
    data_dir().join("window.ini")
}

impl Prefs {
    pub fn load() -> Prefs {
        let mut p = Prefs::default();
        let Ok(text) = fs::read_to_string(file()) else { return p };
        for line in text.lines() {
            let Some((k, v)) = line.split_once('=') else { continue };
            let v = v.trim();
            match k.trim() {
                "bounds" => {
                    let n: Vec<f64> = v.split(',').filter_map(|x| x.trim().parse().ok()).collect();
                    if n.len() == 4 && n[2] > 200.0 && n[3] > 150.0 {
                        p.bounds = Some(Bounds { x: n[0], y: n[1], w: n[2], h: n[3] });
                    }
                }
                "max" => p.max = v == "1",
                "dark" => p.dark = Some(v == "1"),
                "bg" => {
                    if v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit()) {
                        p.bg = Some(v.to_string());
                    }
                }
                "resident" => p.resident = v == "1",
                "lang" => p.lang = v.to_string(),
                _ => {}
            }
        }
        p
    }

    pub fn save(&self) {
        let b = self.bounds.clone().map(|b| format!("{},{},{},{}", b.x.round(), b.y.round(), b.w.round(), b.h.round())).unwrap_or_default();
        let text = format!(
            "bounds={}\nmax={}\ndark={}\nbg={}\nresident={}\nlang={}\n",
            b,
            self.max as u8,
            self.dark.unwrap_or(false) as u8,
            self.bg.clone().unwrap_or_default(),
            self.resident as u8,
            self.lang
        );
        let _ = fs::write(file(), text);
    }

    /// The colour a window is filled with before its page paints.
    pub fn background(&self) -> (u8, u8, u8) {
        if let Some(bg) = &self.bg {
            if let Some(c) = parse_hex(bg) {
                return c;
            }
        }
        if self.dark.unwrap_or(false) { (22, 22, 23) } else { (251, 251, 253) }
    }
}

pub fn parse_hex(s: &str) -> Option<(u8, u8, u8)> {
    let s = s.strip_prefix('#')?;
    if s.len() != 6 {
        return None;
    }
    let n = u32::from_str_radix(s, 16).ok()?;
    Some(((n >> 16) as u8, (n >> 8) as u8, n as u8))
}
