//! Open a URL or file with the OS default handler, with a WSL fallback.

use std::ffi::OsStr;

/// Blocking. Tries `opener` first; on Linux under WSL falls back to Windows.
pub fn open(target: impl AsRef<OsStr>) -> Result<(), String> {
    let target = target.as_ref();
    match opener::open(target) {
        Ok(()) => Ok(()),
        Err(e) => {
            #[cfg(target_os = "linux")]
            if is_wsl() {
                return wsl_open(target).map_err(|w| format!("{e}; WSL fallback also failed: {w}"));
            }
            Err(e.to_string())
        }
    }
}

#[cfg(any(target_os = "linux", test))]
fn is_url(s: &str) -> bool {
    let s = s.trim_start().to_ascii_lowercase();
    s.starts_with("http://") || s.starts_with("https://")
}

#[cfg(any(target_os = "linux", test))]
fn wsl_from(distro_env: Option<&str>, interop_exists: bool) -> bool {
    distro_env.is_some_and(|v| !v.is_empty()) || interop_exists
}

#[cfg(target_os = "linux")]
fn is_wsl() -> bool {
    wsl_from(
        std::env::var("WSL_DISTRO_NAME").ok().as_deref(),
        std::path::Path::new("/proc/sys/fs/binfmt_misc/WSLInterop").exists(),
    )
}

/// URLs go to `rundll32.exe url.dll,FileProtocolHandler <url>` as a single arg:
/// no shell parsing, so `&` in query strings survives (`cmd.exe /c start`
/// would split on it). Paths go through `wslpath` + `explorer.exe`.
/// Spawn failure is the only error: explorer.exe exits 1 even on success.
#[cfg(target_os = "linux")]
fn wsl_open(target: &OsStr) -> Result<(), String> {
    use std::process::{Command, Stdio};
    let quiet = |mut c: Command| {
        c.current_dir("/mnt/c")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        c
    };
    match target.to_str().filter(|s| is_url(s)) {
        Some(url) => {
            let mut c = Command::new("rundll32.exe");
            c.args(["url.dll,FileProtocolHandler", url]);
            quiet(c)
                .spawn()
                .map(drop)
                .map_err(|e| format!("rundll32.exe: {e}"))
        }
        None => {
            let out = Command::new("wslpath")
                .arg("-w")
                .arg(target)
                .output()
                .map_err(|e| format!("wslpath: {e}"))?;
            if !out.status.success() {
                return Err("wslpath could not convert the path".into());
            }
            let win = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let mut c = Command::new("explorer.exe");
            c.arg(win);
            quiet(c)
                .spawn()
                .map(drop)
                .map_err(|e| format!("explorer.exe: {e}"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_detection() {
        assert!(is_url("https://x.com/a?b=1&c=2"));
        assert!(is_url("HTTP://x.com"));
        assert!(!is_url("/tmp/poster.html"));
        assert!(!is_url("file:///tmp/a"));
    }

    #[test]
    fn wsl_detection() {
        assert!(wsl_from(Some("Ubuntu"), false));
        assert!(wsl_from(None, true));
        assert!(!wsl_from(Some(""), false));
        assert!(!wsl_from(None, false));
    }
}
