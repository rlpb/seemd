//! SeeMD: a small, fast Markdown reader and editor.
//!
//! The page (web/) does the reading, editing and drawing; this program gives it windows, files and the system.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
#[cfg(windows)]
mod assoc;
mod docurl;
mod files;
mod ipc;
mod lang;
mod pdf;
mod prefs;

use std::path::PathBuf;
use tauri::{DragDropEvent, RunEvent, WebviewWindow, WindowEvent};

/// A file named on the command line: a path (relative to where SeeMD was started) or a file:// address.
fn file_arg(arg: &str) -> Option<PathBuf> {
    if arg.is_empty() {
        return None;
    }
    if arg.starts_with("file:") {
        return tauri::Url::parse(arg).ok()?.to_file_path().ok();
    }
    let p = PathBuf::from(arg);
    if p.is_absolute() {
        Some(p)
    } else {
        Some(std::env::current_dir().ok()?.join(p))
    }
}

/// The page asks its host for something: every message goes through this one command.
#[tauri::command]
fn host(window: WebviewWindow, m: serde_json::Value) {
    let label = window.label().to_string();
    app::later(move || app::on_message(&label, m));
}

fn main() {
    app::mark_start();
    let mut background = false;
    let mut associate: Option<bool> = None; // Windows: --register / --unregister for .md files, then end
    let mut files: Vec<PathBuf> = Vec::new();
    for a in std::env::args_os().skip(1) {
        let a = a.to_string_lossy().to_string();
        match a.as_str() {
            "--background" => background = true,
            "--register" => associate = Some(true),
            "--unregister" => associate = Some(false),
            // the test hook (see app::start_debug_hooks): a folder through which a test drives the page
            _ if a.starts_with("--snapshot-dir=") => {
                std::env::set_var("SEEMD_SNAPSHOT_DIR", &a["--snapshot-dir=".len()..])
            }
            _ if a.starts_with("--") => {} // a switch of the system's (macOS adds -psn_..., a desktop may add others)
            _ if a.starts_with("-psn_") => {}
            _ => files.extend(file_arg(&a)),
        }
    }

    // SeeMD is already running: hand it the files and stop here
    let mut lines: Vec<String> = files.iter().map(|f| f.to_string_lossy().to_string()).collect();
    if background {
        lines.push("@bg".to_string());
    }
    if associate.is_none() && ipc::send(&lines) {
        return;
    }

    let launch_files = files.clone();
    let builder = tauri::Builder::default();
    // macOS: SeeMD's own menu bar (app::mac_menu), whose Quit asks about unsaved edits like closing a window does
    #[cfg(target_os = "macos")]
    let builder = builder.enable_macos_default_menu(false);
    let built = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .register_uri_scheme_protocol(docurl::SCHEME, |ctx, req| {
            app::serve_doc(ctx.webview_label(), &req.uri().to_string())
        })
        .invoke_handler(tauri::generate_handler![host])
        .setup(move |a| {
            let h = a.handle().clone();
            if let Some(on) = associate {
                #[cfg(windows)]
                {
                    lang::load(&h, &prefs::Prefs::load().lang);
                    if on {
                        if let Err(e) = assoc::register() {
                            app::log(&format!("--register: {}", e));
                            std::process::exit(1);
                        }
                    } else {
                        assoc::unregister();
                    }
                }
                let _ = on;
                std::process::exit(0);
            }
            let serving = ipc::serve(|lines| app::later(move || app::incoming(lines)));
            #[cfg(windows)]
            if tauri::webview_version().is_err() {
                app::need_webview2(&h);
                return Ok(());
            }
            if !app::start(&h, launch_files, serving, background) {
                ipc::release();
                std::process::exit(0);
            }
            #[cfg(target_os = "macos")]
            if let Ok(menu) = app::mac_menu(&h) {
                let _ = h.set_menu(menu);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            match event {
                WindowEvent::Focused(on) => app::on_focus(label, *on),
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => app::on_geometry(label),
                WindowEvent::CloseRequested { api, .. } => {
                    if !app::close_requested(label) {
                        api.prevent_close();
                    }
                }
                WindowEvent::Destroyed => {
                    let label = label.to_string();
                    app::later(move || app::closed(&label));
                }
                WindowEvent::DragDrop(ev) => {
                    // The page works in CSS pixels. Windows reports physical ones; macOS (points) and Linux (GTK's
                    // logical pixels) already report CSS pixels.
                    let scale = if cfg!(windows) { window.scale_factor().unwrap_or(1.0) } else { 1.0 };
                    match ev {
                        DragDropEvent::Enter { paths, position } => app::on_drag_drop(
                            label,
                            "enter",
                            position.x / scale,
                            position.y / scale,
                            Some(paths.clone()),
                        ),
                        DragDropEvent::Over { position } => {
                            app::on_drag_drop(label, "over", position.x / scale, position.y / scale, None)
                        }
                        DragDropEvent::Drop { paths, position } => app::on_drag_drop(
                            label,
                            "drop",
                            position.x / scale,
                            position.y / scale,
                            Some(paths.clone()),
                        ),
                        DragDropEvent::Leave => app::on_drag_drop(label, "leave", 0.0, 0.0, None),
                        _ => {}
                    }
                }
                _ => {}
            }
        })
        .on_menu_event(|_, e| {
            let id = e.id().as_ref().to_string();
            app::later(move || app::on_menu(&id));
        })
        .build(tauri::generate_context!());
    let tauri_app = match built {
        Ok(a) => a,
        Err(e) => {
            app::log(&format!("SeeMD could not start: {}", e));
            ipc::release();
            std::process::exit(1);
        }
    };
    tauri_app.run(|_, event| match event {
        // the last window closing does not end SeeMD by itself: app::closed decides (it may stay in the tray)
        RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            let lines: Vec<String> =
                urls.iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().to_string()).collect();
            if !lines.is_empty() {
                app::later(move || app::incoming(lines));
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => app::later(|| app::incoming(Vec::new())),
        RunEvent::Exit => ipc::release(),
        _ => {}
    });
}
