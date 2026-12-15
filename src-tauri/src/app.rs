//! The windows and everything the page asks of its host.
//!
//! One process, many borderless windows, each showing the same page. The page draws its own title bar and controls and
//! sends small messages ({t: "open", path: ...}); the host answers with messages of its own ({t: "doc", text: ...}).

use crate::docurl;
use crate::files;
use crate::lang::{self, tr, trf};
use crate::prefs::{self, Bounds, Prefs};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::window::Color;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

type Handle = AppHandle<Wry>;

static HANDLE: OnceLock<Handle> = OnceLock::new();

pub fn handle() -> &'static Handle {
    HANDLE.get().expect("app handle")
}

#[derive(Default)]
struct Win {
    paths: Vec<PathBuf>,
    ready: bool,
    pending: Vec<String>,
    has_doc_queued: bool,
    page_dirty: bool,
    force_close: bool,
    spare: bool,
    shown: bool,
    want_front: bool,
    maximize_on_show: bool,
    fullscreen: bool,
    last_state: Option<(bool, bool)>,
    normal: Option<Bounds>,
    min: (f64, f64),
    net_hosts: HashSet<String>,
    self_writes: HashMap<PathBuf, String>,
    watcher: Option<notify::RecommendedWatcher>,
    drop_paths: Vec<PathBuf>,
    index: usize, // for the test hooks: the window's number when it was created
}

#[derive(Default)]
struct State {
    wins: HashMap<String, Win>,
    order: Vec<String>, // open windows, oldest first (the spare one is not in it)
    last_active: Option<String>,
    spare: Option<String>,
    prefs: Prefs,
    quitting: bool,
    quit_asked: Option<Instant>,
    serving: bool,
    next: u32,
    ctx_window: Option<String>,
    shown_count: usize,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    let mut g = STATE.lock().unwrap();
    f(g.get_or_insert_with(State::default))
}

fn win(label: &str) -> Option<WebviewWindow> {
    handle().get_webview_window(label)
}

type Job = Box<dyn FnOnce() + Send>;
static JOBS: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();

/// Everything the page, the menus and the system ask of SeeMD runs on one thread of its own, one request at a time and
/// in the order they came: off the main thread, because on Windows creating a window from the main thread's event
/// handlers deadlocks, and in order, because the page's messages depend on each other ("ready" before "open").
pub fn later(job: impl FnOnce() + Send + 'static) {
    let tx = JOBS.get_or_init(|| {
        let (tx, rx) = channel::<Job>();
        std::thread::spawn(move || {
            for job in rx {
                job();
            }
        });
        Mutex::new(tx)
    });
    let _ = tx.lock().unwrap().send(Box::new(job));
}

pub fn snapshot_dir() -> Option<PathBuf> {
    std::env::var("SEEMD_SNAPSHOT_DIR").ok().filter(|s| !s.is_empty()).map(PathBuf::from)
}

// ---------- start ----------

pub fn start(app: &Handle, files: Vec<PathBuf>, serving: bool, background: bool) -> bool {
    let _ = HANDLE.set(app.clone());
    let prefs = Prefs::load();
    lang::load(app, &prefs.lang);
    with(|s| {
        s.prefs = prefs;
        s.serving = serving;
    });
    start_reloader();
    if background && files.is_empty() {
        // started with the system: no window, just get ready
        if !with(|s| s.prefs.resident) || !serving {
            return false;
        }
        ensure_spare();
        show_tray(true);
        return true;
    }
    let label = new_window(None, None, true);
    for (i, f) in files.iter().enumerate() {
        open_file(&label, f, if i == 0 { "replace" } else { "split" }, None, None, None);
    }
    true
}

/// Windows without the WebView2 Runtime (it is part of Windows 11 and of an up-to-date Windows 10; the installer adds it
/// where it is missing, a portable copy cannot): say so, offer the download page, and end.
#[cfg(windows)]
pub fn need_webview2(app: &Handle) {
    use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogKind};
    lang::load(app, &Prefs::load().lang);
    let _ = HANDLE.set(app.clone());
    app.dialog()
        .message(format!(
            "{}\n\n{}",
            tr("SeeMD ha bisogno di Microsoft Edge WebView2 Runtime."),
            tr("Vuoi aprire la pagina da cui scaricarlo?")
        ))
        .title("SeeMD")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNo)
        .show(|yes| {
            if yes {
                let _ = handle()
                    .opener()
                    .open_url("https://developer.microsoft.com/microsoft-edge/webview2/", None::<&str>);
            }
            crate::ipc::release();
            handle().exit(0);
        });
}

/// Lines from a later launch: "@bg" (started with the system) and the files to open.
pub fn incoming(lines: Vec<String>) {
    let bg = lines.iter().any(|l| l == "@bg");
    let files: Vec<PathBuf> = lines.iter().filter(|l| !l.starts_with('@')).map(PathBuf::from).collect();
    if bg && files.is_empty() {
        return;
    }
    let target = target();
    if files.is_empty() {
        match target {
            Some(t) => bring_up(&t),
            None => {
                new_window(None, None, false);
            }
        }
        return;
    }
    for f in files {
        let owner = with(|s| {
            s.order
                .iter()
                .find(|l| s.wins.get(*l).map(|w| w.paths.iter().any(|p| files::same(p, &f))).unwrap_or(false))
                .cloned()
        });
        if let Some(o) = owner {
            post(&o, json!({ "t": "focusDoc", "path": f }));
            bring_up(&o);
            continue;
        }
        match target_now() {
            None => {
                new_window(Some(&f), None, false);
            }
            Some(t) => {
                let has_docs = with(|s| s.wins.get(&t).map(|w| !w.paths.is_empty()).unwrap_or(false));
                if !has_docs {
                    open_file(&t, &f, "replace", None, None, None);
                } else {
                    post(&t, json!({ "t": "ask", "path": f, "name": files::name(&f) }));
                }
                bring_up(&t);
            }
        }
    }
}

fn target() -> Option<String> {
    target_now()
}

fn target_now() -> Option<String> {
    with(|s| {
        if let Some(l) = &s.last_active {
            if s.order.contains(l) {
                return Some(l.clone());
            }
        }
        s.order.last().cloned()
    })
}

// ---------- windows ----------

fn shim_script() -> String {
    let platform = if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    include_str!("shim.js")
        .replace("__DOC_ROOT__", &serde_json::to_string(docurl::ROOT).unwrap())
        .replace("__PLATFORM__", &serde_json::to_string(platform).unwrap())
}

fn page_url() -> WebviewUrl {
    let debug = if snapshot_dir().is_some() { "?debug" } else { "" };
    WebviewUrl::App(PathBuf::from(format!("index.html{}", debug)))
}

/// The page is the only thing a window shows: any other address (a link the page did not intercept) is refused.
fn is_app_page(url: &tauri::Url) -> bool {
    let host_ok = match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost") || (cfg!(debug_assertions) && url.host_str() == Some("localhost"))
        }
        _ => false,
    };
    host_ok && (url.path() == "/index.html" || url.path() == "/")
}

fn build_window(label: &str, bounds: &Bounds, spare: bool) -> Option<WebviewWindow> {
    let app = handle();
    let (bg, lang_script) = with(|s| (s.prefs.background(), lang::page_script()));
    let builder = WebviewWindowBuilder::new(app, label, page_url())
        .title("SeeMD")
        .visible(false)
        .inner_size(bounds.w, bounds.h)
        .position(bounds.x, bounds.y)
        .min_inner_size(380.0, 260.0)
        .background_color(Color(bg.0, bg.1, bg.2, 255))
        .use_https_scheme(true)
        .data_directory(prefs::data_dir().join("WebView"))
        .initialization_script(shim_script())
        .initialization_script(lang_script)
        .on_navigation(is_app_page)
        .focused(!spare);
    // WebView2: no translation offers, no SmartScreen lookups, nothing fetched in the background (every window shares
    // these, as they share one browser process)
    #[cfg(windows)]
    let builder = builder.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,msEdgeTranslate --disable-background-networking");
    // The page draws its own title bar. On a Mac the system's window buttons stay, over the page's top left corner,
    // where the page leaves room for them; elsewhere the page draws them too.
    #[cfg(target_os = "macos")]
    let builder = builder
        .decorations(true)
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(LogicalPosition::new(18.0, 20.0));
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false).shadow(true);
    match builder.build() {
        Ok(w) => Some(w),
        Err(e) => {
            log(&format!("window not created: {}", e));
            None
        }
    }
}

pub fn new_window(path: Option<&Path>, near: Option<&str>, first: bool) -> String {
    let bounds = next_bounds(near, first);
    let spare = with(|s| s.spare.take());
    let (label, was_ready) = match spare.filter(|l| win(l).is_some()) {
        Some(l) => {
            // already loaded: place it and show it
            if let Some(w) = win(&l) {
                let _ = w.set_size(LogicalSize::new(bounds.w, bounds.h));
                let _ = w.set_position(LogicalPosition::new(bounds.x, bounds.y));
            }
            let ready = with(|s| {
                let w = s.wins.get_mut(&l).unwrap();
                w.spare = false;
                w.ready
            });
            (l, ready)
        }
        None => {
            let (label, index) = with(|s| {
                s.next += 1;
                (format!("w{}", s.next), s.next as usize - 1)
            });
            with(|s| {
                s.wins.insert(label.clone(), Win { min: (340.0, 250.0), index, ..Default::default() });
            });
            if build_window(&label, &bounds, false).is_none() {
                with(|s| s.wins.remove(&label));
                return label;
            }
            (label, false)
        }
    };
    with(|s| {
        s.order.push(label.clone());
        let max = s.order.len() == 1 && s.prefs.max;
        if let Some(w) = s.wins.get_mut(&label) {
            w.maximize_on_show = max;
            w.normal = Some(bounds.clone());
        }
    });
    broadcast_state();
    if let Some(p) = path {
        open_file(&label, p, "replace", None, None, None);
    }
    if was_ready {
        show_now(&label);
    } else {
        show_when_ready(&label);
    }
    show_tray(false);
    schedule_spare();
    label
}

fn next_bounds(near: Option<&str>, first: bool) -> Bounds {
    let anchor = near.map(str::to_string).or_else(|| if first { None } else { target_now() });
    if let Some(a) = anchor {
        if let Some(mut b) = with(|s| s.wins.get(&a).and_then(|w| w.normal.clone())) {
            b.x += 36.0;
            b.y += 36.0;
            if let Some((ax, ay, aw, ah)) = work_area_at(b.x, b.y) {
                if b.x + b.w > ax + aw || b.y + b.h > ay + ah {
                    b.x = ax + 48.0;
                    b.y = ay + 48.0;
                }
            }
            return b;
        }
    }
    if let Some(b) = with(|s| s.prefs.bounds.clone()) {
        if work_area_at(b.x + 40.0, b.y + 20.0).is_some() {
            return b;
        }
    }
    let (ax, ay, aw, ah) = primary_work_area();
    let h = (ah * 0.86).round();
    let w = (aw * 0.9).min(h * 0.92).round();
    Bounds { x: (ax + (aw - w) / 2.0).round(), y: (ay + (ah - h) / 2.0).round(), w, h }
}

/// The work area (logical pixels) of the monitor that holds a point, if any.
fn work_area_at(x: f64, y: f64) -> Option<(f64, f64, f64, f64)> {
    let app = handle();
    let monitors = app.available_monitors().ok()?;
    for m in monitors {
        let sf = m.scale_factor();
        let wa = m.work_area();
        let (mx, my) = (wa.position.x as f64 / sf, wa.position.y as f64 / sf);
        let (mw, mh) = (wa.size.width as f64 / sf, wa.size.height as f64 / sf);
        if x >= mx && y >= my && x < mx + mw && y < my + mh {
            return Some((mx, my, mw, mh));
        }
    }
    None
}

fn primary_work_area() -> (f64, f64, f64, f64) {
    let app = handle();
    if let Ok(Some(m)) = app.primary_monitor() {
        let sf = m.scale_factor();
        let wa = m.work_area();
        return (
            wa.position.x as f64 / sf,
            wa.position.y as f64 / sf,
            wa.size.width as f64 / sf,
            wa.size.height as f64 / sf,
        );
    }
    (0.0, 0.0, 1280.0, 800.0)
}

/// No empty window, ever: it stays hidden while the page loads and appears with the text already in place.
fn show_when_ready(label: &str) {
    let l = label.to_string();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1600)); // safety net: never stay invisible
        let app = handle().clone();
        let _ = app.run_on_main_thread(move || show_now(&l));
    });
}

pub fn show_now(label: &str) {
    let go = with(|s| {
        let w = s.wins.get_mut(label)?;
        if w.shown || w.spare {
            return None;
        }
        w.shown = true;
        s.shown_count += 1;
        Some((w.maximize_on_show, std::mem::take(&mut w.want_front)))
    });
    let Some((max, front)) = go else { return };
    let Some(w) = win(label) else { return };
    if max {
        let _ = w.maximize();
    }
    let _ = w.show();
    trace("window shown");
    if front || with(|s| s.order.len()) == 1 {
        let _ = w.set_focus();
    }
}

pub fn bring_up(label: &str) {
    let shown = with(|s| {
        let Some(w) = s.wins.get_mut(label) else { return true };
        if !w.shown {
            w.want_front = true; // still loading: come to the front when shown
        }
        w.shown
    });
    if !shown {
        return;
    }
    if let Some(w) = win(label) {
        if w.is_minimized().unwrap_or(false) {
            let _ = w.unminimize();
        }
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// ---------- spare window and tray ----------

fn schedule_spare() {
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_millis(1200)); // prepare the next one once things are quiet
        let app = handle().clone();
        let _ = app.run_on_main_thread(ensure_spare);
    });
}

/// Instant opening: SeeMD stays in the background after its last window closes, with one window already created and its
/// page loaded. Opening a file then only has to show that window and hand it the text.
pub fn ensure_spare() {
    let go = with(|s| {
        if !s.prefs.resident || !s.serving || s.quitting {
            return None;
        }
        if let Some(l) = &s.spare {
            if s.wins.contains_key(l) {
                return None;
            }
        }
        s.next += 1;
        let label = format!("w{}", s.next);
        s.wins.insert(
            label.clone(),
            Win { spare: true, min: (340.0, 250.0), index: s.next as usize - 1, ..Default::default() },
        );
        s.spare = Some(label.clone());
        Some(label)
    });
    let Some(label) = go else { return };
    let b = Bounds { x: 0.0, y: 0.0, w: 900.0, h: 700.0 };
    if build_window(&label, &b, true).is_none() {
        with(|s| {
            s.wins.remove(&label);
            s.spare = None;
        });
    }
}

fn drop_spare() {
    if let Some(l) = with(|s| s.spare.take()) {
        with(|s| s.wins.remove(&l));
        if let Some(w) = win(&l) {
            let _ = w.destroy();
        }
    }
}

pub fn show_tray(on: bool) {
    let app = handle();
    if on && app.tray_by_id("seemd").is_none() {
        let menu = Menu::with_items(
            app,
            &[
                &MenuItem::with_id(app, "tray:open", tr("Apri file…"), true, None::<&str>).unwrap(),
                &MenuItem::with_id(app, "tray:new", tr("Nuova finestra"), true, None::<&str>).unwrap(),
                &PredefinedMenuItem::separator(app).unwrap(),
                &MenuItem::with_id(app, "tray:quit", tr("Esci da SeeMD"), true, None::<&str>).unwrap(),
            ],
        );
        if let Ok(menu) = menu {
            let mut b = tauri::tray::TrayIconBuilder::with_id("seemd")
                .tooltip(tr("SeeMD è pronto: i file si aprono all’istante"))
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|_, e| {
                    if let tauri::tray::TrayIconEvent::Click {
                        button: tauri::tray::MouseButton::Left,
                        button_state: tauri::tray::MouseButtonState::Up,
                        ..
                    } = e
                    {
                        later(|| {
                            let l = new_window(None, None, false);
                            bring_up(&l);
                        });
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                b = b.icon(icon.clone());
            }
            let _ = b.build(app);
        }
    }
    if let Some(t) = app.tray_by_id("seemd") {
        let _ = t.set_visible(on);
    }
}

/// The menu bar of macOS: SeeMD's own Quit (so unsaved edits are asked about, as when a window is closed) and the Edit
/// menu, whose standard items give the page ⌘C, ⌘V and the others.
#[cfg(target_os = "macos")]
pub fn mac_menu(app: &Handle) -> tauri::Result<Menu<Wry>> {
    use tauri::menu::Submenu;
    let quit = MenuItem::with_id(app, "app:quit", tr("Esci da SeeMD"), true, Some("CmdOrCtrl+Q"))?;
    let main = Submenu::with_items(
        app,
        "SeeMD",
        true,
        &[
            &PredefinedMenuItem::hide(app, Some(&tr("Nascondi SeeMD")))?,
            &PredefinedMenuItem::hide_others(app, Some(&tr("Nascondi altre")))?,
            &PredefinedMenuItem::show_all(app, Some(&tr("Mostra tutte")))?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        tr("Modifica"),
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(&tr("Annulla azione")))?,
            &PredefinedMenuItem::redo(app, Some(&tr("Ripeti azione")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(&tr("Taglia")))?,
            &PredefinedMenuItem::copy(app, Some(&tr("Copia")))?,
            &PredefinedMenuItem::paste(app, Some(&tr("Incolla")))?,
            &PredefinedMenuItem::select_all(app, Some(&tr("Seleziona tutto")))?,
        ],
    )?;
    Menu::with_items(app, &[&main, &edit])
}

pub fn on_menu(id: &str) {
    match id {
        "tray:open" => {
            let l = new_window(None, None, false);
            bring_up(&l);
            open_dialog(&l, "replace");
        }
        "tray:new" => {
            let l = new_window(None, None, false);
            bring_up(&l);
        }
        "tray:quit" | "app:quit" => quit(),
        _ => {
            if let Some(cmd) = id.strip_prefix("ctx:") {
                if let Some(l) = with(|s| s.ctx_window.clone()) {
                    post(&l, json!({ "t": "ctx", "cmd": cmd }));
                }
            }
        }
    }
}

// ---------- quitting and closing ----------

pub fn quit() {
    with(|s| s.quitting = true);
    let labels = with(|s| s.order.clone());
    for l in labels {
        if let Some(w) = win(&l) {
            let _ = w.close(); // each one saves or asks first
        }
    }
    let left = with(|s| s.order.len());
    if left > 0 {
        // a window is asking about unsaved changes first
        with(|s| {
            s.quitting = false;
            s.quit_asked = Some(Instant::now());
        });
        return;
    }
    finish_quit();
}

fn finish_quit() {
    with(|s| s.quitting = true);
    show_tray(false);
    drop_spare();
    crate::ipc::release();
    handle().exit(0);
}

/// The user asked to close a window. False when it must stay open: the page has unsaved edits and asks first.
pub fn close_requested(label: &str) -> bool {
    let ask = with(|s| {
        let w = s.wins.get(label)?;
        Some(w.page_dirty && !w.force_close && w.ready && !w.spare)
    });
    if ask == Some(true) {
        bring_up(label);
        post(label, json!({ "t": "confirmClose" }));
        return false;
    }
    // remember where the window was, if it is the one a new window should follow
    let save = with(|s| {
        let w = s.wins.get(label)?;
        if w.spare || !(s.order.len() == 1 || s.last_active.as_deref() == Some(label)) {
            return None;
        }
        Some(w.normal.clone())
    });
    if let Some(normal) = save {
        let max = win(label).map(|w| w.is_maximized().unwrap_or(false)).unwrap_or(false);
        let fs = with(|s| s.wins.get(label).map(|w| w.fullscreen).unwrap_or(false));
        with(|s| {
            if normal.is_some() {
                s.prefs.bounds = normal;
            }
            s.prefs.max = max && !fs;
            s.prefs.save();
        });
    }
    with(|s| {
        if let Some(w) = s.wins.get_mut(label) {
            w.watcher = None;
        }
    });
    true
}

pub fn closed(label: &str) {
    let (was_spare, left, quitting, recently_asked, resident, serving) = with(|s| {
        let spare = s.wins.remove(label).map(|w| w.spare).unwrap_or(false);
        s.order.retain(|l| l != label);
        if s.last_active.as_deref() == Some(label) {
            s.last_active = None;
        }
        if s.spare.as_deref() == Some(label) {
            s.spare = None;
        }
        (
            spare,
            s.order.len(),
            s.quitting,
            s.quit_asked.map(|t| t.elapsed() < Duration::from_secs(120)).unwrap_or(false),
            s.prefs.resident,
            s.serving,
        )
    });
    if was_spare {
        return;
    }
    broadcast_state();
    if left > 0 || quitting {
        return;
    }
    // "Quit" was chosen and the last window has now finished saving: quit, do not stay in the tray
    if recently_asked || !(resident && serving) {
        finish_quit();
        return;
    }
    ensure_spare();
    show_tray(true);
}

// ---------- messages to the page ----------

pub fn post(label: &str, v: Value) {
    let text = v.to_string();
    let send_now = with(|s| {
        let w = s.wins.get_mut(label)?;
        if !w.ready {
            if v.get("t").and_then(Value::as_str) == Some("doc") {
                w.has_doc_queued = true;
            }
            w.pending.push(text.clone());
            return None;
        }
        Some(())
    });
    if send_now.is_some() {
        eval_message(label, &text);
    }
}

fn eval_message(label: &str, json: &str) {
    if let Some(w) = win(label) {
        let _ = w.eval(format!("window.__seemd&&window.__seemd.receive({})", json));
    }
}

fn toast(label: &str, text: String) {
    post(label, json!({ "t": "toast", "text": text }));
}

fn app_state() -> Value {
    let autostart = autostart_enabled();
    with(
        |s| json!({ "t": "app", "resident": s.prefs.resident, "autostart": autostart, "windows": s.order.len(), "version": env!("CARGO_PKG_VERSION") }),
    )
}

fn broadcast_state() {
    let st = app_state();
    for l in with(|s| s.order.clone()) {
        post(&l, st.clone());
    }
}

fn send_state(label: &str) {
    let Some(w) = win(label) else { return };
    let max = w.is_maximized().unwrap_or(false);
    let fs = w.is_fullscreen().unwrap_or(false);
    let changed = with(|s| {
        let win = s.wins.get_mut(label)?;
        win.fullscreen = fs;
        if win.last_state == Some((max, fs)) {
            return None;
        }
        win.last_state = Some((max, fs));
        Some(())
    });
    if changed.is_some() {
        post(label, json!({ "t": "state", "max": max, "fs": fs }));
    }
}

// ---------- window events (from main.rs) ----------

pub fn on_focus(label: &str, focused: bool) {
    let ready = with(|s| {
        if focused && s.order.iter().any(|l| l == label) {
            s.last_active = Some(label.to_string());
        }
        s.wins.get(label).map(|w| w.ready).unwrap_or(false)
    });
    if ready {
        post(label, json!({ "t": "active", "v": focused }));
    }
}

pub fn on_geometry(label: &str) {
    let Some(w) = win(label) else { return };
    let normal =
        !w.is_maximized().unwrap_or(false) && !w.is_fullscreen().unwrap_or(false) && !w.is_minimized().unwrap_or(false);
    if normal && w.is_visible().unwrap_or(false) {
        if let (Ok(p), Ok(sz), Ok(sf)) = (w.outer_position(), w.inner_size(), w.scale_factor()) {
            let b =
                Bounds { x: p.x as f64 / sf, y: p.y as f64 / sf, w: sz.width as f64 / sf, h: sz.height as f64 / sf };
            with(|s| {
                if let Some(win) = s.wins.get_mut(label) {
                    win.normal = Some(b);
                }
            });
        }
    }
    send_state(label);
}

pub fn on_drag_drop(label: &str, phase: &str, x: f64, y: f64, paths: Option<Vec<PathBuf>>) {
    let files = paths.as_ref().map(|p| p.len()).unwrap_or(0);
    if let Some(p) = paths {
        with(|s| {
            if let Some(w) = s.wins.get_mut(label) {
                w.drop_paths = p;
            }
        });
    }
    post(label, json!({ "t": "dragNative", "phase": phase, "x": x, "y": y, "files": files }));
}

// ---------- messages from the page ----------

fn str_of<'a>(m: &'a Value, k: &str) -> Option<&'a str> {
    m.get(k).and_then(Value::as_str)
}

fn bool_of(m: &Value, k: &str) -> bool {
    m.get(k).and_then(Value::as_bool).unwrap_or(false)
}

fn path_of(m: &Value, k: &str) -> Option<PathBuf> {
    str_of(m, k).filter(|s| !s.is_empty()).map(PathBuf::from)
}

pub fn on_message(label: &str, m: Value) {
    let Some(t) = str_of(&m, "t") else { return };
    let w = win(label);
    match t {
        "ready" => {
            let (pending, has_doc) = with(|s| {
                let Some(w) = s.wins.get_mut(label) else { return (vec![], false) };
                w.ready = true;
                w.last_state = None;
                (std::mem::take(&mut w.pending), w.has_doc_queued)
            });
            for p in pending {
                eval_message(label, &p);
            }
            send_state(label);
            post(label, app_state());
            trace("page ready");
            if !has_doc {
                show_now(label); // nothing to wait for (welcome screen)
            }
            start_debug_hooks(label);
        }
        "drag" => {
            if let Some(w) = &w {
                if !w.is_fullscreen().unwrap_or(false) {
                    let _ = w.start_dragging();
                }
            }
        }
        "resize" => {
            use tauri_runtime::ResizeDirection::*;
            let dir = match str_of(&m, "edge").unwrap_or("") {
                "l" => Some(West),
                "r" => Some(East),
                "t" => Some(North),
                "tl" => Some(NorthWest),
                "tr" => Some(NorthEast),
                "b" => Some(South),
                "bl" => Some(SouthWest),
                "br" => Some(SouthEast),
                _ => None,
            };
            if let (Some(w), Some(d)) = (&w, dir) {
                if !w.is_fullscreen().unwrap_or(false) && !w.is_maximized().unwrap_or(false) {
                    let _ = w.as_ref().window().start_resize_dragging(d);
                }
            }
        }
        "min" => {
            if let Some(w) = &w {
                let _ = w.minimize();
            }
        }
        "max" => {
            if let Some(w) = &w {
                if w.is_fullscreen().unwrap_or(false) {
                    let _ = w.set_fullscreen(false);
                } else if w.is_maximized().unwrap_or(false) {
                    let _ = w.unmaximize();
                } else {
                    let _ = w.maximize();
                }
                send_state(label);
            }
        }
        "fs" => {
            if let Some(w) = &w {
                let on = !w.is_fullscreen().unwrap_or(false);
                let _ = w.set_fullscreen(on);
                send_state(label);
            }
        }
        "close" => {
            if let Some(w) = &w {
                let _ = w.close();
            }
        }
        "closeNow" => {
            with(|s| {
                if let Some(w) = s.wins.get_mut(label) {
                    w.force_close = true;
                }
            });
            if let Some(w) = &w {
                let _ = w.close();
            }
        }
        "newWindow" => {
            new_window(None, Some(label), false);
        }
        "open" => {
            if let Some(p) = path_of(&m, "path") {
                open_file(
                    label,
                    &p,
                    str_of(&m, "mode").unwrap_or("replace"),
                    str_of(&m, "pane"),
                    str_of(&m, "hash"),
                    str_of(&m, "tag"),
                );
            }
        }
        "link" => link(label, str_of(&m, "url").unwrap_or(""), str_of(&m, "mode"), str_of(&m, "pane")),
        "dialog" => open_dialog(label, str_of(&m, "mode").unwrap_or("replace")),
        "watch" => {
            let list: Vec<PathBuf> = m
                .get("paths")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).filter(|s| !s.is_empty()).map(PathBuf::from).collect())
                .unwrap_or_default();
            set_watched(label, list);
        }
        "detach" => {
            if let Some(p) = path_of(&m, "path") {
                new_window(Some(&p), Some(label), false);
            }
        }
        "mergeAll" => merge_into(label),
        "reveal" => {
            if let Some(p) = path_of(&m, "path") {
                reveal(&p);
            }
        }
        "title" => {
            if let Some(w) = &w {
                let _ = w.set_title(str_of(&m, "text").unwrap_or("SeeMD"));
            }
        }
        "theme" => {
            let dark = bool_of(&m, "dark");
            let bg = str_of(&m, "bg").and_then(prefs::parse_hex);
            if let (Some(w), Some(c)) = (&w, bg) {
                let _ = w.set_background_color(Some(Color(c.0, c.1, c.2, 255)));
            }
            with(|s| {
                s.prefs.dark = Some(dark);
                if let Some(c) = bg {
                    s.prefs.bg = Some(format!("#{:02X}{:02X}{:02X}", c.0, c.1, c.2));
                }
            });
        }
        "drop" => {
            let paths = take_drop(label);
            let mode = str_of(&m, "mode").unwrap_or("replace").to_string();
            let mut first = true;
            let mut skipped = Vec::new();
            for p in paths {
                if p.is_dir() {
                    continue;
                }
                if !files::is_markdown(&p) && files::ext(&p) != "txt" {
                    skipped.push(files::name(&p));
                    continue;
                }
                let md = if first {
                    mode.as_str()
                } else if mode == "window" {
                    "window"
                } else {
                    "split"
                };
                open_file(label, &p, md, None, None, None);
                first = false;
            }
            if !skipped.is_empty() {
                toast(label, trf("Non è un file Markdown: {0}", &[&skipped.join(", ")]));
            }
        }
        "dropInsert" => {
            let paths = take_drop(label);
            if let Some(doc) = path_of(&m, "doc") {
                insert_files(label, &doc, &paths, str_of(&m, "pane"));
            }
        }
        "save" => {
            let (Some(p), Some(text)) = (path_of(&m, "path"), str_of(&m, "text")) else { return };
            with(|s| {
                if let Some(w) = s.wins.get_mut(label) {
                    w.self_writes.insert(p.clone(), text.replace("\r\n", "\n"));
                }
            });
            let r = files::save_text(&p, text);
            post(
                label,
                json!({ "t": "saved", "path": p, "id": str_of(&m, "id"), "ok": r.is_ok(), "error": r.err().map(|e| e.to_string()) }),
            );
        }
        "saveImage" => {
            let (Some(doc), Some(data)) = (path_of(&m, "doc"), str_of(&m, "data")) else { return };
            match base64_decode(data)
                .ok_or_else(|| std::io::Error::other("base64"))
                .and_then(|b| files::save_image(&doc, str_of(&m, "ext").unwrap_or("png"), &b))
            {
                Ok(rel) => post(
                    label,
                    json!({ "t": "insertFiles", "pane": str_of(&m, "pane"), "items": [{ "rel": rel, "name": "immagine", "kind": "image" }] }),
                ),
                Err(e) => toast(label, trf("Impossibile salvare l’immagine: {0}", &[&e.to_string()])),
            }
        }
        "pickFile" => pick_file(label, path_of(&m, "doc"), str_of(&m, "pane").map(str::to_string)),
        "dirty" => with(|s| {
            if let Some(w) = s.wins.get_mut(label) {
                w.page_dirty = bool_of(&m, "v");
            }
        }),
        "pdf" => match path_of(&m, "to").filter(|_| snapshot_dir().is_some()) {
            // the test hook names the file itself: no dialog to answer
            Some(to) => print_pdf(label, to),
            None => export_pdf(label, path_of(&m, "path")),
        },
        "print" => {
            // macOS only: its web view has no window.print(), so the host opens the print sheet
            if let Some(w) = &w {
                let _ = w.print();
            }
        }
        "newFile" => new_file(label, path_of(&m, "near")),
        "listDir" => {
            if let Some(d) = path_of(&m, "dir") {
                if d.is_dir() {
                    post(label, files::list_dir(&d));
                }
            }
        }
        "clip" => {
            if let Some(text) = str_of(&m, "text").filter(|t| !t.is_empty()) {
                use tauri_plugin_clipboard_manager::ClipboardExt;
                let _ = handle().clipboard().write_text(text.to_string());
            }
        }
        "rendered" => match str_of(&m, "stage") {
            Some("dom") => {
                trace("text laid out");
                show_now(label);
            }
            Some("text") => trace("text on screen"),
            _ => trace("formulas, code colours, diagrams done"),
        },
        "minSize" => {
            let w_css = m.get("w").and_then(Value::as_f64).unwrap_or(340.0).max(340.0);
            let h_css = m.get("h").and_then(Value::as_f64).unwrap_or(250.0).max(250.0);
            with(|s| {
                if let Some(w) = s.wins.get_mut(label) {
                    w.min = (w_css, h_css);
                }
            });
            if let Some(w) = &w {
                // what the layout needs, but never more than the screen offers
                let (aw, ah) = w
                    .current_monitor()
                    .ok()
                    .flatten()
                    .map(|mo| {
                        let sf = mo.scale_factor();
                        (mo.work_area().size.width as f64 / sf, mo.work_area().size.height as f64 / sf)
                    })
                    .unwrap_or((w_css, h_css));
                let _ = w.set_min_size(Some(LogicalSize::new(w_css.min(aw), h_css.min(ah))));
            }
        }
        "setApp" => set_option(str_of(&m, "key").unwrap_or(""), bool_of(&m, "v")),
        "quit" => quit(),
        // the user kept a window open after being asked about its edits: a Quit asked for before is over
        "stay" => with(|s| s.quit_asked = None),
        "lang" => set_lang(str_of(&m, "v").unwrap_or("")),
        "ctxmenu" => context_menu(label, &m),
        "dbgout" => {
            if let (Some(dir), Some(n), Some(r)) = (snapshot_dir(), m.get("n").and_then(Value::as_u64), str_of(&m, "r"))
            {
                let _ = std::fs::write(dir.join(format!("cmd-{}.out", n)), r);
            }
        }
        "dbg" => {
            if let Some(dir) = snapshot_dir() {
                use std::io::Write;
                if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("debug.log")) {
                    let _ = writeln!(f, "{}", m);
                }
            }
        }
        _ => {}
    }
}

fn take_drop(label: &str) -> Vec<PathBuf> {
    with(|s| s.wins.get_mut(label).map(|w| std::mem::take(&mut w.drop_paths)).unwrap_or_default())
}

// ---------- documents ----------

/// A document elsewhere cannot make the app contact a server it was not asked to open a document from (on Windows an image
/// or link pointing to \\server\share would send the sign-in to it).
fn net_host(path: &Path) -> Option<String> {
    let s = path.to_string_lossy();
    if !(cfg!(windows) && (s.starts_with(r"\\") || s.starts_with("//"))) {
        return None;
    }
    let rest = &s[2..];
    Some(rest.split(['\\', '/']).next().unwrap_or("").to_ascii_lowercase())
}

fn net_ok(label: &str, path: &Path) -> bool {
    match net_host(path) {
        None => true,
        Some(h) => with(|s| s.wins.get(label).map(|w| w.net_hosts.contains(&h)).unwrap_or(false)),
    }
}

pub fn open_file(label: &str, path: &Path, mode: &str, pane: Option<&str>, hash: Option<&str>, tag: Option<&str>) {
    if mode == "window" {
        let l = new_window(None, Some(label), false);
        open_file(&l, path, "replace", None, hash, None);
        return;
    }
    let text = match files::read_text(path) {
        Ok(t) => t,
        Err(e) => {
            toast(label, trf("Impossibile aprire {0}: {1}", &[&files::name(path), &e.to_string()]));
            return;
        }
    };
    with(|s| {
        if let Some(w) = s.wins.get_mut(label) {
            if !w.paths.iter().any(|p| files::same(p, path)) {
                w.paths.push(path.to_path_buf());
            }
            if let Some(h) = net_host(path) {
                w.net_hosts.insert(h);
            }
        }
    });
    post(
        label,
        json!({
            "t": "doc", "path": path, "name": files::name(path), "base": docurl::dir(path), "text": text,
            "mode": mode, "pane": pane, "hash": hash, "tag": tag,
        }),
    );
}

fn merge_into(label: &str) {
    let others: Vec<(String, Vec<PathBuf>)> = with(|s| {
        s.order
            .iter()
            .filter(|l| *l != label)
            .map(|l| (l.clone(), s.wins.get(l).map(|w| w.paths.clone()).unwrap_or_default()))
            .collect()
    });
    for (l, paths) in others {
        for p in paths {
            open_file(label, &p, "split", None, None, None);
        }
        if let Some(w) = win(&l) {
            let _ = w.close();
        }
    }
}

fn link(label: &str, url: &str, mode: Option<&str>, pane: Option<&str>) {
    if url.is_empty() {
        return;
    }
    if let Some(mut path) = docurl::from(url) {
        let wiki = url.contains("?wiki");
        if !net_ok(label, &path) {
            toast(
                label,
                trf("Per sicurezza un documento non può aprire percorsi di rete: {0}", &[&path.to_string_lossy()]),
            );
            return;
        }
        if path.is_dir() {
            // a macOS application is a folder too, and opening it would start it: that one is only shown
            if path.join("Contents").join("Info.plist").exists() || files::ext(&path) == "app" {
                toast(label, revealed_text());
                reveal(&path);
            } else {
                let _ = handle().opener().open_path(path.to_string_lossy(), None::<&str>);
            }
            return;
        }
        if !path.is_file() {
            // [[wiki links]] name a note, not a path: look for it in the folders around the document
            match if wiki { files::nearby(&path) } else { None } {
                Some(found) => path = found,
                None => {
                    let msg = if wiki {
                        trf("Nota non trovata: {0}", &[&files::stem(&path)])
                    } else {
                        trf("File non trovato: {0}", &[&path.to_string_lossy()])
                    };
                    toast(label, msg);
                    return;
                }
            }
        }
        if files::is_markdown(&path) {
            let m = mode.unwrap_or("replace");
            let pane = if m == "replace" { pane } else { None };
            open_file(label, &path, m, pane, docurl::hash(url).as_deref(), Some("nav"));
            return;
        }
        if !files::safe_to_open(&path) {
            toast(label, revealed_text());
            reveal(&path);
            return;
        }
        let _ = handle().opener().open_path(path.to_string_lossy(), None::<&str>);
        return;
    }
    if let Ok(u) = tauri::Url::parse(url) {
        if matches!(u.scheme(), "http" | "https" | "mailto" | "tel") {
            let _ = handle().opener().open_url(u.as_str(), None::<&str>);
        }
    }
}

fn revealed_text() -> String {
    if cfg!(windows) {
        tr("Per sicurezza il file viene mostrato in Esplora file invece di essere aperto")
    } else {
        tr("Per sicurezza il file viene mostrato nella sua cartella invece di essere aperto")
    }
}

/// Shows a file selected in its folder. On its own thread: the file manager can take its time to answer, and nothing
/// else should wait for it.
fn reveal(path: &Path) {
    let p = path.to_path_buf();
    std::thread::spawn(move || {
        let _ = handle().opener().reveal_item_in_dir(p);
    });
}

fn insert_files(label: &str, doc: &Path, paths: &[PathBuf], pane: Option<&str>) {
    let mut errors = Vec::new();
    let items = files::insert_items(doc, paths, &mut errors);
    for e in errors {
        toast(label, e);
    }
    if !items.is_empty() {
        post(label, json!({ "t": "insertFiles", "pane": pane, "items": items }));
    }
}

// ---------- dialogs ----------

fn parent_of(label: &str) -> Option<WebviewWindow> {
    win(label)
}

fn open_dialog(label: &str, mode: &str) {
    let l = label.to_string();
    let mode = mode.to_string();
    let mut d = handle()
        .dialog()
        .file()
        .set_title(tr("Apri file Markdown"))
        .add_filter("Markdown", &files::MD_EXT)
        .add_filter(tr("Testo"), &["txt"])
        .add_filter(tr("Tutti i file"), &["*"]);
    if let Some(p) = parent_of(label) {
        d = d.set_parent(&p);
    }
    d.pick_files(move |picked| {
        let Some(list) = picked else { return };
        let mut first = true;
        for f in list {
            if let Ok(p) = f.into_path() {
                open_file(&l, &p, if first { &mode } else { "split" }, None, None, None);
                first = false;
            }
        }
    });
}

fn pick_file(label: &str, doc: Option<PathBuf>, pane: Option<String>) {
    let l = label.to_string();
    let mut d = handle()
        .dialog()
        .file()
        .set_title(tr("Inserisci immagine o file"))
        .add_filter(tr("Immagini"), &files::IMAGE_EXT)
        .add_filter(tr("Tutti i file"), &["*"]);
    if let Some(dir) = doc.as_ref().and_then(|d| d.parent()) {
        d = d.set_directory(dir);
    }
    if let Some(p) = parent_of(label) {
        d = d.set_parent(&p);
    }
    d.pick_files(move |picked| {
        let (Some(list), Some(doc)) = (picked, doc) else { return };
        let paths: Vec<PathBuf> = list.into_iter().filter_map(|f| f.into_path().ok()).collect();
        insert_files(&l, &doc, &paths, pane.as_deref());
    });
}

fn new_file(label: &str, near: Option<PathBuf>) {
    let l = label.to_string();
    let dir = near
        .as_ref()
        .filter(|p| p.is_absolute())
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .or_else(dirs::document_dir);
    let mut d = handle()
        .dialog()
        .file()
        .set_title(tr("Nuovo documento Markdown"))
        .add_filter("Markdown", &["md"])
        .set_file_name(format!("{}.md", tr("Senza titolo")));
    if let Some(dir) = dir {
        d = d.set_directory(dir);
    }
    if let Some(p) = parent_of(label) {
        d = d.set_parent(&p);
    }
    d.save_file(move |picked| {
        let Some(f) = picked else { return };
        let Ok(mut path) = f.into_path() else { return };
        if path.extension().is_none() {
            path.set_extension("md");
        }
        // an existing file is opened as it is, never overwritten
        if !path.exists() {
            let nl = if cfg!(windows) { "\r\n" } else { "\n" };
            if let Err(e) = std::fs::write(&path, format!("# {}{}{}", files::stem(&path), nl, nl)) {
                toast(&l, trf("Impossibile creare il file: {0}", &[&e.to_string()]));
                return;
            }
        }
        let has_docs = with(|s| s.wins.get(&l).map(|w| !w.paths.is_empty()).unwrap_or(false));
        open_file(&l, &path, if has_docs { "split" } else { "replace" }, None, None, Some("new"));
    });
}

// ---------- PDF ----------

fn export_pdf(label: &str, doc: Option<PathBuf>) {
    let l = label.to_string();
    let mut d = handle().dialog().file().set_title(tr("Esporta come PDF")).add_filter("PDF", &["pdf"]);
    if let Some(doc) = doc.as_ref().filter(|p| p.is_absolute()) {
        d = d.set_file_name(format!("{}.pdf", files::stem(doc)));
        if let Some(dir) = doc.parent() {
            d = d.set_directory(dir);
        }
    }
    if let Some(p) = parent_of(label) {
        d = d.set_parent(&p);
    }
    d.save_file(move |picked| {
        let Some(path) = picked.and_then(|f| f.into_path().ok()) else {
            post(&l, json!({ "t": "pdfDone", "ok": false, "cancelled": true }));
            return;
        };
        let path = if path.extension().is_none() { path.with_extension("pdf") } else { path };
        print_pdf(&l, path);
    });
}

fn print_pdf(label: &str, path: PathBuf) {
    let Some(w) = win(label) else { return };
    let l = label.to_string();
    let p = path.clone();
    crate::pdf::print_to_pdf(&w, &path, move |result| match result {
        Ok(()) => {
            post(&l, json!({ "t": "pdfDone", "ok": true, "path": p }));
            if snapshot_dir().is_none() {
                let _ = handle().opener().open_path(p.to_string_lossy(), None::<&str>);
            }
        }
        Err(e) => post(&l, json!({ "t": "pdfDone", "ok": false, "error": e })),
    });
}

// ---------- context menu ----------

fn context_menu(label: &str, m: &Value) {
    let app = handle();
    let has_docs = with(|s| {
        s.ctx_window = Some(label.to_string());
        s.wins.get(label).map(|w| !w.paths.is_empty()).unwrap_or(false)
    });
    let item = |id: &str, text: String| MenuItem::with_id(app, format!("ctx:{}", id), text, true, None::<&str>).ok();
    let mut mine: Vec<MenuItem<Wry>> = Vec::new();
    if bool_of(m, "link") {
        mine.extend(item("linkSplit", tr("Apri affiancato")));
        mine.extend(item("linkWindow", tr("Apri in una nuova finestra")));
        mine.extend(item("linkCopy", tr("Copia collegamento")));
    } else if bool_of(m, "image") {
        mine.extend(item("zoom", tr("Ingrandisci")));
    } else if !bool_of(m, "editable") && has_docs {
        mine.extend(item("edit", tr("Modifica")));
        let reveal = if cfg!(windows) {
            tr("Mostra in Esplora file")
        } else if cfg!(target_os = "macos") {
            tr("Mostra nel Finder")
        } else {
            tr("Mostra nella cartella")
        };
        mine.extend(item("reveal", reveal));
    }
    let Ok(menu) = Menu::new(app) else { return };
    for i in &mine {
        let _ = menu.append(i);
    }
    let mut edit: Vec<PredefinedMenuItem<Wry>> = Vec::new();
    if bool_of(m, "editable") {
        edit.extend(PredefinedMenuItem::cut(app, Some(&tr("Taglia"))).ok());
        edit.extend(PredefinedMenuItem::copy(app, Some(&tr("Copia"))).ok());
        edit.extend(PredefinedMenuItem::paste(app, Some(&tr("Incolla"))).ok());
        edit.extend(PredefinedMenuItem::select_all(app, Some(&tr("Seleziona tutto"))).ok());
    } else if bool_of(m, "selection") {
        edit.extend(PredefinedMenuItem::copy(app, Some(&tr("Copia"))).ok());
    }
    if !mine.is_empty() && !edit.is_empty() {
        if let Ok(sep) = PredefinedMenuItem::separator(app) {
            let _ = menu.append(&sep);
        }
    }
    for i in &edit {
        let _ = menu.append(i);
    }
    if mine.is_empty() && edit.is_empty() {
        return;
    }
    if let Some(w) = win(label) {
        let _ = w.popup_menu(&menu);
    }
}

// ---------- options and language ----------

fn autostart_enabled() -> bool {
    use tauri_plugin_autostart::ManagerExt;
    handle().autolaunch().is_enabled().unwrap_or(false)
}

fn set_autostart(on: bool) {
    use tauri_plugin_autostart::ManagerExt;
    let a = handle().autolaunch();
    let _ = if on { a.enable() } else { a.disable() };
}

fn set_option(key: &str, on: bool) {
    match key {
        "resident" => {
            with(|s| {
                s.prefs.resident = on;
                s.prefs.save();
            });
            if on {
                ensure_spare();
            } else {
                drop_spare();
                if autostart_enabled() {
                    set_autostart(false); // starting with the system only makes sense while staying ready
                }
            }
        }
        "autostart" => {
            set_autostart(on);
            if on && !with(|s| s.prefs.resident) {
                with(|s| {
                    s.prefs.resident = true;
                    s.prefs.save();
                });
                ensure_spare();
            }
        }
        _ => {}
    }
    broadcast_state();
}

fn set_lang(pref: &str) {
    with(|s| {
        s.prefs.lang = pref.to_string();
        s.prefs.save();
    });
    lang::load(handle(), pref);
    let msg = lang::message();
    for l in with(|s| s.order.clone()) {
        post(&l, msg.clone());
    }
    // the spare page was made with the old language: make a new one
    drop_spare();
    ensure_spare();
    #[cfg(target_os = "macos")]
    if let Ok(menu) = mac_menu(handle()) {
        let _ = handle().set_menu(menu);
    }
    if handle().tray_by_id("seemd").is_some() {
        let visible = with(|s| s.order.is_empty());
        let _ = handle().remove_tray_by_id("seemd");
        show_tray(visible);
    }
}

// ---------- live reload ----------

static RELOADS: OnceLock<Mutex<Sender<(String, PathBuf)>>> = OnceLock::new();

fn start_reloader() {
    let (tx, rx) = channel::<(String, PathBuf)>();
    let _ = RELOADS.set(Mutex::new(tx));
    std::thread::spawn(move || {
        let mut dirty: HashMap<(String, PathBuf), u32> = HashMap::new();
        loop {
            let got = if dirty.is_empty() { rx.recv().ok() } else { rx.recv_timeout(Duration::from_millis(160)).ok() };
            match got {
                Some(k) => {
                    dirty.entry(k).or_insert(0);
                    continue; // keep collecting until things are quiet for 160 ms
                }
                None if dirty.is_empty() => return,
                None => {}
            }
            let keys: Vec<(String, PathBuf)> = dirty.keys().cloned().collect();
            for k in keys {
                let (label, p) = &k;
                match files::read_text(p) {
                    Ok(text) => {
                        dirty.remove(&k);
                        let norm = text.replace("\r\n", "\n");
                        let mine = with(|s| s.wins.get(label).and_then(|w| w.self_writes.get(p).cloned()));
                        if mine.as_deref() == Some(norm.as_str()) {
                            continue; // our own save
                        }
                        post(label, json!({ "t": "reload", "path": p, "text": text }));
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                        dirty.remove(&k);
                    }
                    Err(_) => {
                        let n = dirty.get_mut(&k).unwrap();
                        *n += 1;
                        if *n > 10 {
                            dirty.remove(&k);
                        }
                    }
                }
            }
        }
    });
}

fn set_watched(label: &str, list: Vec<PathBuf>) {
    use notify::{RecursiveMode, Watcher};
    let l = label.to_string();
    let wanted = list.clone();
    let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if matches!(ev.kind, notify::EventKind::Access(_)) {
            return;
        }
        let Some(tx) = RELOADS.get() else { return };
        for p in ev.paths {
            if let Some(w) = wanted.iter().find(|x| files::same(x, &p)) {
                let _ = tx.lock().unwrap().send((l.clone(), w.clone()));
            }
        }
    });
    let mut watcher = match watcher {
        Ok(w) => w,
        Err(_) => return,
    };
    let mut dirs: Vec<PathBuf> = Vec::new();
    for p in &list {
        if let Some(d) = p.parent() {
            if !dirs.iter().any(|x| x == d) {
                dirs.push(d.to_path_buf());
            }
        }
    }
    for d in &dirs {
        let _ = watcher.watch(d, RecursiveMode::NonRecursive);
    }
    with(|s| {
        if let Some(w) = s.wins.get_mut(label) {
            w.paths = list;
            w.watcher = Some(watcher);
        }
    });
}

// ---------- the documents' files, served to the page ----------

pub fn serve_doc(label: &str, uri: &str) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::Response;
    let mut path = docurl::from(uri);
    if let Some(p) = &path {
        if !net_ok(label, p) {
            path = None;
        }
    }
    if let Some(p) = &path {
        if !p.is_file() && uri.contains("?wiki") {
            path = files::nearby(p);
        }
    }
    if let Some(p) = path.filter(|p| p.is_file()) {
        if let Ok(data) = std::fs::read(&p) {
            return Response::builder()
                .status(200)
                .header("Content-Type", files::mime(&p))
                .header("Cache-Control", "no-cache")
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "sandbox")
                .header("Access-Control-Allow-Origin", "*")
                .body(data)
                .unwrap();
        }
    }
    Response::builder().status(404).header("Content-Type", "text/plain").body(Vec::new()).unwrap()
}

// ---------- test hooks and traces ----------

/// With SEEMD_SNAPSHOT_DIR set: a script dropped there as cmd-N.js is run in window N's page and its result written as
/// cmd-N.out (JSON); window-N.txt tells the title, place and state of the window. Used by the tests.
fn start_debug_hooks(label: &str) {
    let Some(dir) = snapshot_dir() else { return };
    let _ = std::fs::create_dir_all(&dir);
    let l = label.to_string();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(250));
        let Some(w) = win(&l) else { return };
        let n = with(|s| s.wins.get(&l).map(|w| w.index));
        let Some(n) = n else { return };
        let cmd = dir.join(format!("cmd-{}.js", n));
        if let Ok(code) = std::fs::read_to_string(&cmd) {
            let _ = std::fs::remove_file(&cmd);
            let out = dir.join(format!("cmd-{}.out", n));
            let _ = w.eval_with_callback(code, move |r| {
                let _ = std::fs::write(&out, r);
            });
        }
        let title = w.title().unwrap_or_default();
        let (pos, size) = (w.outer_position().ok(), w.inner_size().ok());
        let text = format!(
            "{}\n{},{},{},{}\nstate={} fs={}\n",
            title,
            pos.map(|p| p.x).unwrap_or(0),
            pos.map(|p| p.y).unwrap_or(0),
            size.map(|s| s.width).unwrap_or(0),
            size.map(|s| s.height).unwrap_or(0),
            if w.is_minimized().unwrap_or(false) {
                "Minimized"
            } else if w.is_maximized().unwrap_or(false) {
                "Maximized"
            } else {
                "Normal"
            },
            w.is_fullscreen().unwrap_or(false)
        );
        let _ = std::fs::write(dir.join(format!("window-{}.txt", n)), text);
    });
}

static TRACED: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static STARTED: OnceLock<Instant> = OnceLock::new();

pub fn mark_start() {
    let _ = STARTED.set(Instant::now());
}

/// Start-up timeline, written only when SEEMD_TRACE names a file.
pub fn trace(what: &str) {
    let Ok(file) = std::env::var("SEEMD_TRACE") else { return };
    if !TRACED.lock().unwrap().get_or_insert_with(HashSet::new).insert(what.to_string()) {
        return;
    }
    let ms = STARTED.get().map(|s| s.elapsed().as_millis()).unwrap_or(0);
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) {
        let _ = writeln!(f, "{:6} ms  {}", ms, what);
    }
}

pub fn log(line: &str) {
    if let Ok(file) = std::env::var("SEEMD_TRACE") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) {
            let _ = writeln!(f, "{}", line);
        }
    }
}

fn base64_decode(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a' + 26) as u32),
            b'0'..=b'9' => Some((c - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let bytes: Vec<u8> = s.bytes().filter(|c| !c.is_ascii_whitespace() && *c != b'=').collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut n = 0u32;
        for (i, c) in chunk.iter().enumerate() {
            n |= val(*c)? << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64() {
        assert_eq!(super::base64_decode("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(super::base64_decode("aGk=").unwrap(), b"hi");
        assert!(super::base64_decode("a$==").is_none());
    }
}
