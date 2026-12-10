//! Append-only diagnostic log: `<data_dir>/printbox.log`, one line per event. When it grows
//! past ~1 MB the old file is moved to `printbox.log.1` (replacing the previous one), so the
//! total stays bounded. Logging never fails the caller.

use std::io::Write;
use std::path::Path;
use std::sync::Mutex;

pub const MAX_BYTES: u64 = 1024 * 1024;
const FILE: &str = "printbox.log";

static LOCK: Mutex<()> = Mutex::new(());

/// `2026-12-07T12:34:56Z` from unix seconds (UTC).
pub fn format_time(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    // Civil-from-days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

/// One log line (no trailing newline); newlines inside `msg` are flattened.
pub fn format_line(secs: u64, msg: &str) -> String {
    format!("{} {}", format_time(secs), msg.replace(['\r', '\n'], " "))
}

/// Append a line to `<dir>/printbox.log`, rotating first if the file is already over `max`.
pub fn append_in(dir: &Path, line: &str, max: u64) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join(FILE);
    if std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0) >= max {
        let old = dir.join(format!("{FILE}.1"));
        let _ = std::fs::remove_file(&old); // rename onto an existing file fails on Windows
        let _ = std::fs::rename(&path, &old);
    }
    let mut f = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    writeln!(f, "{line}")
}

pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// True in unit tests and when `PRINTBOX_NO_LOG` is set: nothing may touch the real data folder.
pub fn disabled() -> bool {
    cfg!(test) || std::env::var_os("PRINTBOX_NO_LOG").is_some()
}

/// Log one event to the app's data folder. Errors are ignored.
pub fn log(msg: &str) {
    if disabled() {
        return;
    }
    let Some(dir) = crate::config::data_dir() else {
        return;
    };
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _ = append_in(&dir, &format_line(now_secs(), msg), MAX_BYTES);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_time_and_line() {
        assert_eq!(format_time(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_time(1_700_000_000), "2023-11-14T22:13:20Z");
        assert_eq!(format_time(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(format_line(0, "a\nb"), "1970-01-01T00:00:00Z a b");
    }

    #[test]
    fn appends_and_rotates() {
        let dir = std::env::temp_dir().join(format!("pb-log-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        append_in(&dir, "one", 40).unwrap();
        append_in(&dir, "two", 40).unwrap();
        let t = std::fs::read_to_string(dir.join(FILE)).unwrap();
        assert_eq!(t, "one\ntwo\n");
        append_in(&dir, &"x".repeat(50), 40).unwrap();
        append_in(&dir, "after", 40).unwrap(); // over the cap: rotates first
        assert_eq!(std::fs::read_to_string(dir.join(FILE)).unwrap(), "after\n");
        let old = std::fs::read_to_string(dir.join("printbox.log.1")).unwrap();
        assert!(old.starts_with("one\ntwo\nxxx"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
