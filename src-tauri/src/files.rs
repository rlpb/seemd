//! Documents on disk: reading them in whatever encoding they were written, saving them back the same way, and the
//! small file chores of the editor (inserting files and pasted images, listing a folder, finding a [[wiki link]]).

use crate::lang::{tr, trf};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const MD_EXT: [&str; 9] = ["md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdtxt", "mdtext", "rmd"];
pub const IMAGE_EXT: [&str; 8] = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];
/// A link in a document opens another program only for these plain document and media types; anything else is shown
/// in the file manager instead.
pub const SAFE_OPEN: [&str; 51] = [
    "pdf", "txt", "log", "csv", "tsv", "json", "xml", "yaml", "yml", "toml", "ini", "tex", "bib", "rtf", "epub", "png",
    "jpg", "jpeg", "jfif", "gif", "webp", "avif", "svg", "bmp", "ico", "tif", "tiff", "heic", "mp3", "wav", "ogg",
    "flac", "m4a", "mp4", "m4v", "mov", "mkv", "webm", "avi", "docx", "xlsx", "pptx", "doc", "xls", "ppt", "odt",
    "ods", "odp", "html", "htm", "zip",
];

pub fn ext(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

pub fn is_markdown(path: &Path) -> bool {
    MD_EXT.contains(&ext(path).as_str())
}

pub fn safe_to_open(path: &Path) -> bool {
    let e = ext(path);
    SAFE_OPEN.contains(&e.as_str()) || e == "7z"
}

pub fn name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

pub fn stem(path: &Path) -> String {
    path.file_stem().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

/// Two paths name the same file (letter case does not count on Windows and macOS).
pub fn same(a: &Path, b: &Path) -> bool {
    if cfg!(target_os = "linux") {
        a == b
    } else {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    }
}

// ---------- reading and saving ----------

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
}

#[derive(Clone, Copy, Debug)]
struct Fmt {
    kind: Kind,
    crlf: bool,
}

/// How each file was stored, so saving writes it back the same way (encoding, byte order mark, line endings).
static FORMATS: Mutex<Option<HashMap<PathBuf, Fmt>>> = Mutex::new(None);

pub fn read_text(path: &Path) -> io::Result<String> {
    let meta = fs::metadata(path).map_err(|_| io::Error::new(io::ErrorKind::NotFound, tr("file non trovato")))?;
    if meta.len() > 64 * 1024 * 1024 {
        return Err(io::Error::other(tr("il file supera 64 MB")));
    }
    let mut b = Vec::with_capacity(meta.len() as usize);
    fs::File::open(path)?.read_to_end(&mut b)?;
    let (text, kind) = decode(&b);
    let fmt = Fmt { kind, crlf: text.contains("\r\n") };
    FORMATS.lock().unwrap().get_or_insert_with(HashMap::new).insert(path.to_path_buf(), fmt);
    Ok(text)
}

fn decode(b: &[u8]) -> (String, Kind) {
    if b.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return (String::from_utf8_lossy(&b[3..]).into_owned(), Kind::Utf8Bom);
    }
    if b.starts_with(&[0xFF, 0xFE]) {
        let (t, _, _) = encoding_rs::UTF_16LE.decode(&b[2..]);
        return (t.into_owned(), Kind::Utf16Le);
    }
    if b.starts_with(&[0xFE, 0xFF]) {
        let (t, _, _) = encoding_rs::UTF_16BE.decode(&b[2..]);
        return (t.into_owned(), Kind::Utf16Be);
    }
    match std::str::from_utf8(b) {
        Ok(t) => (t.to_string(), Kind::Utf8),
        // an older file in the Western Windows code page: saved back as UTF-8 with a byte order mark
        Err(_) => (encoding_rs::WINDOWS_1252.decode(b).0.into_owned(), Kind::Utf8Bom),
    }
}

/// Writes a document as it was stored, through a hidden file next to it that then replaces it, so a failure half way
/// never leaves a truncated document behind.
pub fn save_text(path: &Path, text: &str) -> io::Result<()> {
    if path.as_os_str().is_empty() {
        return Err(io::Error::other(tr("percorso non valido")));
    }
    let fmt = FORMATS
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|m| m.get(path).copied())
        .unwrap_or(Fmt { kind: Kind::Utf8, crlf: cfg!(windows) });
    let norm = text.replace("\r\n", "\n");
    let out = if fmt.crlf { norm.replace('\n', "\r\n") } else { norm };
    let mut all: Vec<u8> = Vec::with_capacity(out.len() + 3);
    match fmt.kind {
        Kind::Utf8 => all.extend_from_slice(out.as_bytes()),
        Kind::Utf8Bom => {
            all.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            all.extend_from_slice(out.as_bytes());
        }
        Kind::Utf16Le => {
            all.extend_from_slice(&[0xFF, 0xFE]);
            for u in out.encode_utf16() {
                all.extend_from_slice(&u.to_le_bytes());
            }
        }
        Kind::Utf16Be => {
            all.extend_from_slice(&[0xFE, 0xFF]);
            for u in out.encode_utf16() {
                all.extend_from_slice(&u.to_be_bytes());
            }
        }
    }
    if let Ok(meta) = fs::metadata(path) {
        if meta.permissions().readonly() {
            return Err(io::Error::other(tr("il file è di sola lettura")));
        }
    }
    // A symbolic link is saved through: the file it points to gets the new text, the link stays a link.
    let path = &match fs::symlink_metadata(path) {
        Ok(m) if m.file_type().is_symlink() => fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()),
        _ => path.to_path_buf(),
    };
    // A file with other names (hard links) is written in place, or the other names would keep the old text.
    if has_other_names(path) {
        return fs::write(path, &all);
    }
    let dir = path.parent().ok_or_else(|| io::Error::other(tr("percorso non valido")))?;
    let tmp = dir.join(format!(".{}.seemd~", name(path)));
    let mut created = false;
    let result = (|| {
        let _ = fs::remove_file(&tmp);
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        created = true;
        hide(&tmp); // a crash before the rename leaves nothing visible behind
        f.write_all(&all)?;
        drop(f);
        if let Ok(meta) = fs::metadata(path) {
            let _ = fs::set_permissions(&tmp, meta.permissions());
        }
        attributes_like(&tmp, path);
        if fs::rename(&tmp, path).is_err() {
            // some file systems refuse to replace a file by renaming: write it in place
            fs::write(path, &all)?;
        }
        Ok(())
    })();
    let _ = fs::remove_file(&tmp);
    match result {
        // a folder where only the document itself may be written (no new files): write it in place
        Err(_) if !created => fs::write(path, &all),
        r => r,
    }
}

#[cfg(unix)]
fn has_other_names(path: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    fs::metadata(path).map(|m| m.nlink() > 1).unwrap_or(false)
}

#[cfg(not(unix))]
fn has_other_names(_: &Path) -> bool {
    false
}

#[cfg(windows)]
fn hide(p: &Path) {
    use std::os::windows::ffi::OsStrExt;
    let w: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    extern "system" {
        fn SetFileAttributesW(name: *const u16, attrs: u32) -> i32;
    }
    unsafe {
        SetFileAttributesW(w.as_ptr(), 0x2); // FILE_ATTRIBUTE_HIDDEN
    }
}

#[cfg(not(windows))]
fn hide(_: &Path) {} // the leading dot already hides it

/// Before the temporary file takes the document's place it gets the document's attributes back: left hidden, the
/// saved document would be hidden too, and other programs could no longer overwrite it.
#[cfg(windows)]
fn attributes_like(tmp: &Path, original: &Path) {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| -> Vec<u16> { p.as_os_str().encode_wide().chain(Some(0)).collect() };
    extern "system" {
        fn GetFileAttributesW(name: *const u16) -> u32;
        fn SetFileAttributesW(name: *const u16, attrs: u32) -> i32;
    }
    unsafe {
        let a = GetFileAttributesW(wide(original).as_ptr());
        // INVALID_FILE_ATTRIBUTES (a new file): plain; otherwise the original's, as far as SetFileAttributes takes them
        let keep = if a == u32::MAX { 0x80 } else { a & (0x1 | 0x2 | 0x4 | 0x20 | 0x2000) };
        SetFileAttributesW(wide(tmp).as_ptr(), if keep == 0 { 0x80 } else { keep });
    }
}

#[cfg(not(windows))]
fn attributes_like(_: &Path, _: &Path) {}

// ---------- inserting files and images ----------

/// The path of `path` relative to the folder `from_dir`, with "/" separators; None when there is no such path (another
/// drive on Windows).
pub fn relative(from_dir: &Path, path: &Path) -> Option<String> {
    let a: Vec<Component> = from_dir.components().collect();
    let b: Vec<Component> = path.components().collect();
    if a.first() != b.first() {
        return None;
    }
    let mut i = 0;
    while i < a.len() && i + 1 < b.len() && eq_component(&a[i], &b[i]) {
        i += 1;
    }
    let mut parts: Vec<String> = Vec::new();
    for _ in i..a.len() {
        parts.push("..".into());
    }
    for c in &b[i..] {
        parts.push(c.as_os_str().to_string_lossy().to_string());
    }
    Some(parts.join("/"))
}

fn eq_component(a: &Component, b: &Component) -> bool {
    if cfg!(target_os = "linux") {
        a == b
    } else {
        a.as_os_str().to_string_lossy().to_lowercase() == b.as_os_str().to_string_lossy().to_lowercase()
    }
}

pub fn unique_name(dir: &Path, file: &str) -> String {
    let p = Path::new(file);
    let st = stem(p);
    let e = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let mut cand = file.to_string();
    let mut n = 2;
    while dir.join(&cand).exists() {
        cand = format!("{}-{}{}", st, n, e);
        n += 1;
    }
    cand
}

/// Items for the page to insert as links or images, for files dropped on or picked for a document. A file the document
/// cannot reach with a relative path is copied into an "assets" folder next to it.
pub fn insert_items(doc: &Path, files: &[PathBuf], errors: &mut Vec<String>) -> Vec<Value> {
    let Some(doc_dir) = doc.parent() else { return vec![] };
    let mut items = Vec::new();
    for f in files {
        if !f.is_file() {
            continue;
        }
        let rel = match relative(doc_dir, f) {
            Some(r) => r,
            None => {
                let assets = doc_dir.join("assets");
                let copied = fs::create_dir_all(&assets).and_then(|_| {
                    let n = unique_name(&assets, &name(f));
                    fs::copy(f, assets.join(&n)).map(|_| n)
                });
                match copied {
                    Ok(n) => format!("assets/{}", n),
                    Err(e) => {
                        errors.push(trf("Impossibile inserire {0}: {1}", &[&name(f), &e.to_string()]));
                        continue;
                    }
                }
            }
        };
        let e = ext(f);
        let kind = if IMAGE_EXT.contains(&e.as_str()) {
            "image"
        } else if is_markdown(f) {
            "md"
        } else {
            "file"
        };
        items.push(json!({ "rel": rel, "name": stem(f), "kind": kind }));
    }
    items
}

/// A pasted image, saved in the "assets" folder next to the document.
pub fn save_image(doc: &Path, ext: &str, data: &[u8]) -> io::Result<String> {
    let ext = match ext.to_ascii_lowercase().as_str() {
        e @ ("png" | "jpg" | "gif" | "webp" | "bmp") => e.to_string(),
        _ => "png".into(),
    };
    let dir = doc.parent().ok_or_else(|| io::Error::other(tr("percorso non valido")))?.join("assets");
    fs::create_dir_all(&dir)?;
    let stamp = chrono_like_stamp();
    let n = unique_name(&dir, &format!("immagine-{}.{}", stamp, ext));
    fs::write(dir.join(&n), data)?;
    Ok(format!("assets/{}", n))
}

/// yyyyMMdd-HHmmss in local time, without pulling in a date library: the system's own clock through std is UTC only,
/// so the local offset comes from the platform.
fn chrono_like_stamp() -> String {
    let secs =
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let t = secs + local_offset_seconds();
    let days = t.div_euclid(86400);
    let rem = t.rem_euclid(86400);
    let (y, m, d) = civil_from_days(days);
    format!("{:04}{:02}{:02}-{:02}{:02}{:02}", y, m, d, rem / 3600, (rem % 3600) / 60, rem % 60)
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    // Howard Hinnant's algorithm
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(windows)]
fn local_offset_seconds() -> i64 {
    #[repr(C)]
    struct Tzi {
        bias: i32,
        rest: [u8; 168],
    }
    extern "system" {
        fn GetTimeZoneInformation(tzi: *mut Tzi) -> u32;
    }
    let mut tzi = Tzi { bias: 0, rest: [0; 168] };
    let r = unsafe { GetTimeZoneInformation(&mut tzi) };
    // 2 = daylight time in force: the daylight bias sits at offset 168 in the structure
    let daylight =
        if r == 2 { i32::from_ne_bytes([tzi.rest[164], tzi.rest[165], tzi.rest[166], tzi.rest[167]]) } else { 0 };
    -((tzi.bias + daylight) as i64) * 60
}

#[cfg(unix)]
fn local_offset_seconds() -> i64 {
    #[repr(C)]
    struct Tm {
        tm_sec: i32,
        tm_min: i32,
        tm_hour: i32,
        tm_mday: i32,
        tm_mon: i32,
        tm_year: i32,
        tm_wday: i32,
        tm_yday: i32,
        tm_isdst: i32,
        tm_gmtoff: std::os::raw::c_long,
        tm_zone: *const std::os::raw::c_char,
    }
    extern "C" {
        fn localtime_r(t: *const i64, out: *mut Tm) -> *mut Tm;
    }
    let now =
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let mut tm: Tm = unsafe { std::mem::zeroed() };
    let r = unsafe { localtime_r(&now, &mut tm) };
    if r.is_null() {
        0
    } else {
        tm.tm_gmtoff as i64
    }
}

// ---------- folder listing ----------

pub fn list_dir(dir: &Path) -> Value {
    let read = || -> io::Result<Value> {
        let mut folders = Vec::new();
        let mut files = Vec::new();
        for e in fs::read_dir(dir)? {
            let Ok(e) = e else { continue };
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with('.') || is_hidden(&e) {
                continue;
            }
            let p = e.path();
            if p.is_dir() {
                folders.push((n, p));
            } else if is_markdown(&p) {
                files.push((n, p));
            }
        }
        let key = |s: &str| s.to_lowercase();
        folders.sort_by_key(|x| key(&x.0));
        files.sort_by_key(|x| key(&x.0));
        let f: Vec<Value> = folders.into_iter().take(300).map(|(n, p)| json!({ "name": n, "path": p })).collect();
        let d: Vec<Value> = files.into_iter().take(600).map(|(n, p)| json!({ "name": n, "path": p })).collect();
        Ok(json!({
            "t": "dir", "dir": dir, "name": name(dir), "parent": dir.parent().filter(|p| !p.as_os_str().is_empty()),
            "folders": f, "files": d,
        }))
    };
    read().unwrap_or_else(|e| json!({ "t": "dir", "dir": dir, "error": e.to_string() }))
}

#[cfg(windows)]
fn is_hidden(e: &fs::DirEntry) -> bool {
    use std::os::windows::fs::MetadataExt;
    e.metadata().map(|m| m.file_attributes() & 0x6 != 0).unwrap_or(false) // hidden or system
}

#[cfg(not(windows))]
fn is_hidden(_: &fs::DirEntry) -> bool {
    false
}

// ---------- [[wiki link]] resolution: search the folders around the document, bounded in time ----------

/// Files found by name, and when each folder was last searched.
type Found = (HashMap<PathBuf, PathBuf>, HashMap<PathBuf, Instant>);
static NEARBY: Mutex<Option<Found>> = Mutex::new(None);

pub fn nearby(missing: &Path) -> Option<PathBuf> {
    {
        let mut g = NEARBY.lock().unwrap();
        let (hits, misses) = g.get_or_insert_with(Default::default);
        if let Some(h) = hits.get(missing) {
            if h.is_file() {
                return Some(h.clone());
            }
        }
        if let Some(until) = misses.get(missing) {
            if Instant::now() < *until {
                return None;
            }
        }
    }
    let target = missing.file_name()?.to_os_string();
    let start = Instant::now();
    let budget = Duration::from_millis(350);
    let mut root = missing.parent().map(Path::to_path_buf);
    for _ in 0..3 {
        let Some(r) = root.clone() else { break };
        if start.elapsed() > budget {
            break;
        }
        let mut q = VecDeque::from([r.clone()]);
        let mut n = 0;
        while let Some(d) = q.pop_front() {
            n += 1;
            if n > 2500 || start.elapsed() > budget {
                break;
            }
            let f = d.join(&target);
            if f.is_file() {
                NEARBY.lock().unwrap().get_or_insert_with(Default::default).0.insert(missing.to_path_buf(), f.clone());
                return Some(f);
            }
            if let Ok(rd) = fs::read_dir(&d) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().to_string();
                    if n.starts_with('.') || n == "node_modules" {
                        continue;
                    }
                    if e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                        q.push_back(e.path());
                    }
                }
            }
        }
        root = r.parent().map(Path::to_path_buf);
    }
    NEARBY
        .lock()
        .unwrap()
        .get_or_insert_with(Default::default)
        .1
        .insert(missing.to_path_buf(), Instant::now() + Duration::from_secs(8));
    None
}

/// The content type of a file served to the page.
pub fn mime(path: &Path) -> &'static str {
    match ext(path).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("seemd-test-{}-{}", std::process::id(), name));
        let _ = fs::create_dir_all(&d);
        d
    }

    #[test]
    fn saves_back_as_it_was_stored() {
        let d = temp("fmt");
        for (bytes, label) in [
            (b"# A\r\nb\r\n".to_vec(), "crlf"),
            (b"\xEF\xBB\xBF# A\nb\n".to_vec(), "bom"),
            (vec![0xFF, 0xFE, b'#', 0, b' ', 0, b'A', 0, b'\n', 0], "utf16"),
            (b"caf\xE9\n".to_vec(), "ansi"),
        ] {
            let p = d.join(format!("{}.md", label));
            fs::write(&p, &bytes).unwrap();
            let t = read_text(&p).unwrap();
            save_text(&p, &t.replace("\r\n", "\n")).unwrap();
            let again = fs::read(&p).unwrap();
            if label == "ansi" {
                assert_eq!(again, "\u{FEFF}café\n".as_bytes(), "{}", label);
            } else {
                assert_eq!(again, bytes, "{}", label);
            }
            assert!(!d.join(format!(".{}.md.seemd~", label)).exists());
        }
    }

    #[cfg(unix)]
    #[test]
    fn links_are_saved_through() {
        let d = temp("links");
        let real = d.join("real.md");
        fs::write(&real, "old\n").unwrap();
        let sym = d.join("sym.md");
        std::os::unix::fs::symlink(&real, &sym).unwrap();
        save_text(&sym, "via symlink\n").unwrap();
        assert!(fs::symlink_metadata(&sym).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "via symlink\n");
        let hard = d.join("hard.md");
        fs::hard_link(&real, &hard).unwrap();
        save_text(&hard, "via hard link\n").unwrap();
        assert_eq!(fs::read_to_string(&real).unwrap(), "via hard link\n");
    }

    #[test]
    fn relative_paths() {
        #[cfg(not(windows))]
        {
            assert_eq!(relative(Path::new("/a/b"), Path::new("/a/b/c.png")).as_deref(), Some("c.png"));
            assert_eq!(relative(Path::new("/a/b"), Path::new("/a/x/c.png")).as_deref(), Some("../x/c.png"));
        }
        #[cfg(windows)]
        {
            assert_eq!(relative(Path::new(r"C:\a\b"), Path::new(r"C:\a\x\c.png")).as_deref(), Some("../x/c.png"));
            assert_eq!(relative(Path::new(r"C:\a"), Path::new(r"D:\c.png")), None);
        }
    }

    #[test]
    fn unique_names() {
        let d = temp("uniq");
        fs::write(d.join("a.png"), b"").unwrap();
        assert_eq!(unique_name(&d, "a.png"), "a-2.png");
        assert_eq!(unique_name(&d, "b.png"), "b.png");
    }

    #[test]
    fn dates() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20801), (2026, 12, 14));
    }
}
