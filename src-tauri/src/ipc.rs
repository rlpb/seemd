//! One SeeMD per user and profile: a later launch hands its files to the running one and exits.
//!
//! The running SeeMD listens on a loopback port it writes, with two random keys, into its settings folder (a file only
//! its owner can read on macOS and Linux; on Windows the folder's own permissions apply, which for the per-user profile
//! means the same user). A launch reads them, connects and sends the first key followed by its lines, and the running
//! SeeMD answers with the second. A connection without the first key is ignored, so nobody else can make SeeMD open
//! files; an answer without the second means the port now belongs to another program (SeeMD ended without removing the
//! file), so the launch starts a SeeMD of its own, which replaces the file. A test profile or
//! a portable copy has its own settings folder, so it is a separate application.

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

fn lock_file() -> PathBuf {
    crate::prefs::data_dir().join("instance.lock")
}

/// Tries to hand the lines to a running SeeMD. True when it took them.
pub fn send(lines: &[String]) -> bool {
    let Ok(text) = fs::read_to_string(lock_file()) else { return false };
    let mut it = text.lines();
    let (Some(port), Some(key), Some(proof)) =
        (it.next().and_then(|p| p.trim().parse::<u16>().ok()), it.next(), it.next())
    else {
        return false;
    };
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_millis(1500)) else { return false };
    let _ = s.set_write_timeout(Some(Duration::from_secs(3)));
    let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
    let mut msg = format!("{}\n", key.trim());
    for l in lines {
        msg.push_str(l);
        msg.push('\n');
    }
    if s.write_all(msg.as_bytes()).is_err() || s.shutdown(std::net::Shutdown::Write).is_err() {
        return false;
    }
    // the running SeeMD answers with the second key once it has the lines
    let mut answer = String::new();
    let _ = s.read_to_string(&mut answer);
    // anything else: a SeeMD that ended left the file behind and the port is someone else's now; this launch starts
    // a SeeMD of its own, which writes a new file
    answer.trim() == proof.trim()
}

/// Writes a file only its owner can read (the key must not reach other users of the computer).
fn write_private(path: &std::path::Path, data: &[u8]) -> std::io::Result<()> {
    let _ = fs::remove_file(path);
    let mut o = fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o.open(path)?.write_all(data)
}

/// Starts listening; each batch of lines received is passed to `on_lines` (on a background thread).
pub fn serve(on_lines: impl Fn(Vec<String>) + Send + 'static) -> bool {
    let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)) else { return false };
    let Ok(port) = listener.local_addr().map(|a| a.port()) else { return false };
    let key = random_key();
    let proof = random_key();
    if write_private(&lock_file(), format!("{}\n{}\n{}\n", port, key, proof).as_bytes()).is_err() {
        return false;
    }
    std::thread::spawn(move || {
        for conn in listener.incoming() {
            let Ok(mut s) = conn else { continue };
            let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
            let mut lines = Vec::new();
            let mut reader = BufReader::new(match s.try_clone() {
                Ok(c) => c,
                Err(_) => continue,
            });
            let mut first = String::new();
            if reader.read_line(&mut first).is_err() || first.trim() != key {
                continue;
            }
            for l in reader.lines() {
                match l {
                    Ok(l) => {
                        let l = l.trim_end_matches('\r').to_string();
                        if !l.is_empty() {
                            lines.push(l);
                        }
                    }
                    Err(_) => break,
                }
            }
            let _ = s.write_all(format!("{}\n", proof).as_bytes());
            on_lines(lines);
        }
    });
    true
}

pub fn release() {
    let _ = fs::remove_file(lock_file());
}

fn random_key() -> String {
    // 128 bits from the operating system's source of randomness (std seeds its hash keys from it)
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut out = String::new();
    for _ in 0..2 {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0),
        );
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}
