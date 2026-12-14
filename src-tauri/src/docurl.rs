//! Local files are served to the page under one address per file: <root><encoded absolute path>. The root depends on
//! how the platform's web view reaches a custom scheme (Windows: an https host; macOS and Linux: the scheme itself).

use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use std::path::{Path, PathBuf};

pub const SCHEME: &str = "doc";

#[cfg(windows)]
pub const ROOT: &str = "https://doc.localhost/";
#[cfg(not(windows))]
pub const ROOT: &str = "doc://localhost/";

/// Everything but unreserved characters is encoded, as encodeURIComponent does.
const SEGMENT: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'~');

fn encode(seg: &str) -> String {
    utf8_percent_encode(seg, SEGMENT).to_string()
}

/// The address of a file.
pub fn to(path: &Path) -> String {
    let p = path.to_string_lossy().replace('\\', "/");
    let (prefix, rest) = if let Some(r) = p.strip_prefix("//") { ("~unc/", r.to_string()) } else { ("", p) };
    let segs: Vec<String> = rest.split('/').filter(|s| !s.is_empty()).map(encode).collect();
    format!("{}{}{}", ROOT, prefix, segs.join("/"))
}

/// The address of the folder that holds a file, with its closing slash (the base of the document's relative links).
pub fn dir(file: &Path) -> String {
    let d = file.parent().unwrap_or(file);
    let mut s = to(d);
    if !s.ends_with('/') {
        s.push('/');
    }
    s
}

/// The file an address names, or None when it is not one of ours or tries to climb out with "..".
pub fn from(url: &str) -> Option<PathBuf> {
    let rest = strip_root(url)?;
    let rest = rest.split(['?', '#']).next().unwrap_or("");
    let mut segs = Vec::new();
    for s in rest.split('/').filter(|s| !s.is_empty()) {
        let d = percent_decode_str(s).decode_utf8().ok()?.to_string();
        if d == ".." || d == "." || d.contains('/') || d.contains('\\') || d.contains('\0') {
            return None;
        }
        segs.push(d);
    }
    if segs.is_empty() {
        return None;
    }
    Some(join(segs))
}

fn strip_root(url: &str) -> Option<&str> {
    // The web view may present the address with or without the host, or with another letter case.
    let lower = url.to_ascii_lowercase();
    for root in [ROOT, "doc://localhost/", "https://doc.localhost/", "http://doc.localhost/"] {
        if lower.starts_with(root) {
            return Some(&url[root.len()..]);
        }
    }
    None
}

#[cfg(windows)]
fn join(segs: Vec<String>) -> PathBuf {
    if segs[0] == "~unc" {
        return PathBuf::from(format!(r"\\{}", segs[1..].join(r"\")));
    }
    let mut p = segs.join(r"\");
    if p.len() == 2 && p.ends_with(':') {
        p.push('\\');
    }
    PathBuf::from(p)
}

#[cfg(not(windows))]
fn join(segs: Vec<String>) -> PathBuf {
    PathBuf::from(format!("/{}", segs.join("/")))
}

/// The "#section" part of an address, if any.
pub fn hash(url: &str) -> Option<String> {
    url.find('#').map(|i| url[i..].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        #[cfg(windows)]
        let p = PathBuf::from(r"C:\Notes\Ana Bò\note #1.md");
        #[cfg(not(windows))]
        let p = PathBuf::from("/srv/notes/ana bò/note #1.md");
        let u = to(&p);
        assert!(u.starts_with(ROOT));
        assert!(!u.contains(' ') && !u.contains('#'));
        assert_eq!(from(&u), Some(p.clone()));
        assert_eq!(from(&format!("{}#intro", u)), Some(p));
    }

    #[test]
    fn refuses_climbing_and_other_addresses() {
        assert_eq!(from(&format!("{}a/%2E%2E/b.md", ROOT)), None);
        assert_eq!(from(&format!("{}a/..%2Fb.md", ROOT)), None);
        assert_eq!(from("https://example.com/a.md"), None);
        assert_eq!(from(ROOT), None);
    }

    #[test]
    fn folder_address_ends_with_a_slash() {
        #[cfg(windows)]
        let p = PathBuf::from(r"C:\docs\a.md");
        #[cfg(not(windows))]
        let p = PathBuf::from("/docs/a.md");
        assert!(dir(&p).ends_with("docs/"));
    }
}
