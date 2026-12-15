//! Windows, portable copy: SeeMD.exe --register makes SeeMD available for Markdown files for the current user (no
//! administrator rights), --unregister takes it back. The installer registers the installed copy by itself.

use crate::lang::tr;
use std::io;
use winreg::enums::{RegType, HKEY_CURRENT_USER, KEY_ALL_ACCESS};
use winreg::{RegKey, RegValue};

const EXTS: [&str; 9] = [".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".mdwn", ".mdtxt", ".mdtext", ".rmd"];
const PROG_ID: &str = "SeeMD.Markdown";

fn changed() {
    use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

pub fn register() -> io::Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let exe = std::env::current_exe()?.to_string_lossy().to_string();
    let cmd = format!("\"{}\" \"%1\"", exe);
    let name = tr("Documento Markdown");

    let (k, _) = hkcu.create_subkey(format!(r"Software\Classes\{}", PROG_ID))?;
    k.set_value("", &name)?;
    k.set_value("FriendlyTypeName", &name)?;
    k.create_subkey("DefaultIcon")?.0.set_value("", &format!("\"{}\",0", exe))?;
    k.create_subkey(r"shell\open\command")?.0.set_value("", &cmd)?;

    let (a, _) = hkcu.create_subkey(r"Software\Classes\Applications\SeeMD.exe")?;
    a.set_value("FriendlyAppName", &"SeeMD")?;
    a.create_subkey(r"shell\open\command")?.0.set_value("", &cmd)?;
    let (types, _) = a.create_subkey("SupportedTypes")?;
    for e in EXTS {
        types.set_value(e, &"")?;
    }

    for e in EXTS {
        let (k, _) = hkcu.create_subkey(format!(r"Software\Classes\{}", e))?;
        // the default stays with the app the user chose, if any: SeeMD is offered in "Open with"
        if k.get_value::<String, _>("").map(|v| v.is_empty()).unwrap_or(true) {
            k.set_value("", &PROG_ID)?;
        }
        k.create_subkey("OpenWithProgids")?
            .0
            .set_raw_value(PROG_ID, &RegValue { bytes: Vec::new().into(), vtype: RegType::REG_NONE })?;
    }

    let (cap, _) = hkcu.create_subkey(r"Software\SeeMD\Capabilities")?;
    cap.set_value("ApplicationName", &"SeeMD")?;
    cap.set_value("ApplicationDescription", &tr("Lettore Markdown leggero"))?;
    let (fa, _) = cap.create_subkey("FileAssociations")?;
    for e in EXTS {
        fa.set_value(e, &PROG_ID)?;
    }
    hkcu.create_subkey(r"Software\RegisteredApplications")?.0.set_value("SeeMD", &r"Software\SeeMD\Capabilities")?;
    changed();
    Ok(())
}

pub fn unregister() {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let _ = hkcu.delete_subkey_all(format!(r"Software\Classes\{}", PROG_ID));
    let _ = hkcu.delete_subkey_all(r"Software\Classes\Applications\SeeMD.exe");
    let _ = hkcu.delete_subkey_all(r"Software\SeeMD");
    if let Ok(ra) = hkcu.open_subkey_with_flags(r"Software\RegisteredApplications", KEY_ALL_ACCESS) {
        let _ = ra.delete_value("SeeMD");
    }
    for e in EXTS {
        if let Ok(k) = hkcu.open_subkey_with_flags(format!(r"Software\Classes\{}", e), KEY_ALL_ACCESS) {
            if k.get_value::<String, _>("").map(|v| v == PROG_ID).unwrap_or(false) {
                let _ = k.delete_value("");
            }
            if let Ok(o) = k.open_subkey_with_flags("OpenWithProgids", KEY_ALL_ACCESS) {
                let _ = o.delete_value(PROG_ID);
            }
        }
    }
    changed();
}
