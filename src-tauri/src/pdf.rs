//! Export as PDF: the page is printed, without a print dialog, straight into a file.
//!
//! Each system has its own way: WebView2 prints to PDF itself (Windows), WebKitGTK prints through GTK's "Print to File"
//! printer (Linux), and WKWebView runs a print operation that saves to a file (macOS). The page has already been made
//! ready for paper (light colours, every image loaded) before this is called.

use std::path::Path;
use tauri::WebviewWindow;

type Done = Box<dyn FnOnce(Result<(), String>) + Send + 'static>;

pub fn print_to_pdf<F>(w: &WebviewWindow, path: &Path, done: F)
where
    F: FnOnce(Result<(), String>) + Send + 'static,
{
    let done: Done = Box::new(done);
    let path = path.to_path_buf();
    // a file left from before would make it look done at once
    if path.exists() {
        if let Err(e) = std::fs::remove_file(&path) {
            done(Err(e.to_string()));
            return;
        }
    }
    let shared = std::sync::Arc::new(std::sync::Mutex::new(Some(done)));
    let fallback = shared.clone();
    let res = w.with_webview(move |wv| {
        let done = shared.lock().unwrap().take();
        if let Some(done) = done {
            platform::print(wv, &path, done);
        }
    });
    if let Err(e) = res {
        if let Some(done) = fallback.lock().unwrap().take() {
            done(Err(e.to_string()));
        }
    }
}

#[cfg(windows)]
mod platform {
    use super::Done;
    use std::path::Path;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    pub fn print(wv: tauri::webview::PlatformWebview, path: &Path, done: Done) {
        let shared = std::sync::Arc::new(std::sync::Mutex::new(Some(done)));
        let on_error = shared.clone();
        let result = (|| -> windows::core::Result<()> {
            unsafe {
                let core = wv.controller().CoreWebView2()?.cast::<ICoreWebView2_7>()?;
                let settings = wv.environment().cast::<ICoreWebView2Environment6>()?.CreatePrintSettings()?;
                settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                settings.SetShouldPrintBackgrounds(true)?;
                settings.SetShouldPrintHeaderAndFooter(false)?;
                // A4, in inches (WebView2's own default is Letter)
                settings.SetPageWidth(8.27)?;
                settings.SetPageHeight(11.69)?;
                // half an inch on every side, as on the other systems
                settings.SetMarginTop(0.5)?;
                settings.SetMarginBottom(0.5)?;
                settings.SetMarginLeft(0.5)?;
                settings.SetMarginRight(0.5)?;
                let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                    let result = match hr {
                        Err(e) => Err(e.message().to_string()),
                        Ok(()) if !ok => Err("PDF not written".to_string()),
                        Ok(()) => Ok(()),
                    };
                    if let Some(done) = shared.lock().unwrap().take() {
                        done(result);
                    }
                    Ok(())
                }));
                core.PrintToPdf(&HSTRING::from(path.as_os_str()), &settings, &handler)
            }
        })();
        if let Err(e) = result {
            if let Some(done) = on_error.lock().unwrap().take() {
                done(Err(e.message().to_string()));
            }
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::Done;
    use std::cell::RefCell;
    use std::path::Path;
    use std::rc::Rc;
    use webkit2gtk::PrintOperationExt;

    pub fn print(wv: tauri::webview::PlatformWebview, path: &Path, done: Done) {
        let uri = match gtk::glib::filename_to_uri(path, None) {
            Ok(u) => u,
            Err(e) => {
                done(Err(e.to_string()));
                return;
            }
        };
        let settings = gtk::PrintSettings::new();
        // GTK names its file printer in the language of the desktop
        settings.set_printer(&gtk::glib::dgettext(Some("gtk30"), "Print to File"));
        settings.set(gtk::PRINT_SETTINGS_OUTPUT_FILE_FORMAT, Some("pdf"));
        settings.set(gtk::PRINT_SETTINGS_OUTPUT_URI, Some(uri.as_str()));
        let a4 = gtk::PaperSize::new(Some("iso_a4"));
        settings.set_paper_size(&a4);
        let setup = gtk::PageSetup::new();
        setup.set_paper_size(&a4);
        let mm = gtk::Unit::Mm;
        setup.set_top_margin(12.7, mm);
        setup.set_bottom_margin(12.7, mm);
        setup.set_left_margin(12.7, mm);
        setup.set_right_margin(12.7, mm);
        let op = webkit2gtk::PrintOperation::new(&wv.inner());
        op.set_print_settings(&settings);
        op.set_page_setup(&setup);
        // "failed" is followed by "finished": whichever comes first answers
        let done = Rc::new(RefCell::new(Some(done)));
        let d1 = done.clone();
        op.connect_failed(move |_, e| {
            if let Some(d) = d1.borrow_mut().take() {
                d(Err(e.to_string()));
            }
        });
        let d2 = done.clone();
        op.connect_finished(move |_| {
            if let Some(d) = d2.borrow_mut().take() {
                d(Ok(()));
            }
        });
        op.print();
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::Done;
    use objc2::runtime::{AnyObject, ProtocolObject};
    use objc2::AnyThread;
    use objc2_app_kit::{
        NSPrintInfo, NSPrintInfoAttributeKey, NSPrintJobDisposition, NSPrintJobSavingURL, NSPrintSaveJob,
        NSPrintingPaginationMode, NSWindow,
    };
    use objc2_foundation::{NSMutableDictionary, NSSize, NSString, NSURL};
    use objc2_web_kit::WKWebView;
    use std::path::{Path, PathBuf};
    use std::time::{Duration, Instant};

    pub fn print(wv: tauri::webview::PlatformWebview, path: &Path, done: Done) {
        unsafe {
            let webview: &WKWebView = &*(wv.inner() as *const WKWebView);
            let window: &NSWindow = &*(wv.ns_window() as *const NSWindow);
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            let dict = NSMutableDictionary::<NSPrintInfoAttributeKey, AnyObject>::new();
            let save: &AnyObject = NSPrintSaveJob;
            dict.setObject_forKey(save, ProtocolObject::from_ref(NSPrintJobDisposition));
            let target: &AnyObject = &url;
            dict.setObject_forKey(target, ProtocolObject::from_ref(NSPrintJobSavingURL));
            let info = NSPrintInfo::initWithDictionary(NSPrintInfo::alloc(), &dict);
            info.setPaperSize(NSSize::new(595.28, 841.89)); // A4, in points
            info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
            info.setVerticallyCentered(false);
            // half an inch (36 points) on every side
            info.setTopMargin(36.0);
            info.setBottomMargin(36.0);
            info.setLeftMargin(36.0);
            info.setRightMargin(36.0);
            let op = webview.printOperationWithPrintInfo(&info);
            op.setShowsPrintPanel(false);
            op.setShowsProgressPanel(false);
            // without a frame the operation draws empty pages
            if let Some(view) = op.view() {
                view.setFrame(webview.bounds());
            }
            op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(window, None, None, std::ptr::null_mut());
        }
        wait_for(path.to_path_buf(), done);
    }

    /// The operation tells a delegate when it is over; watching the file is simpler and as reliable: it is done once
    /// it exists and has stopped growing.
    fn wait_for(path: PathBuf, done: Done) {
        std::thread::spawn(move || {
            let start = Instant::now();
            let mut last = None;
            let mut steady = 0;
            while start.elapsed() < Duration::from_secs(60) {
                std::thread::sleep(Duration::from_millis(250));
                let size = std::fs::metadata(&path).map(|m| m.len()).ok();
                if size.is_some() && size == last && size != Some(0) {
                    steady += 1;
                    if steady >= 2 {
                        done(Ok(()));
                        return;
                    }
                } else {
                    steady = 0;
                }
                last = size;
            }
            done(Err("PDF not written".to_string()));
        });
    }
}
