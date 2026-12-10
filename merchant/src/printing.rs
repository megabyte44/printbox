//! Printing: pure argument builders (unit-tested) plus blocking executors.
//! Call the executors from `tokio::task::spawn_blocking`.

use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, PartialEq)]
pub struct PrintSpec {
    pub file: PathBuf,
    pub printer: String,
    pub copies: u32,
    /// Normalized page range, e.g. "1-4,7".
    pub range: String,
    pub color: bool,
    pub duplex: bool,
}

/// SumatraPDF: `-print-to "{printer}" -print-settings "{range},{copies}x,{duplexlong|simplex},{color|monochrome}" -silent "{file}"`
pub fn sumatra_args(s: &PrintSpec) -> Vec<String> {
    let mut parts: Vec<String> = Vec::new();
    if !s.range.is_empty() {
        parts.push(s.range.clone());
    }
    parts.push(format!("{}x", s.copies));
    parts.push(if s.duplex { "duplexlong" } else { "simplex" }.into());
    parts.push(if s.color { "color" } else { "monochrome" }.into());
    vec![
        "-print-to".into(),
        s.printer.clone(),
        "-print-settings".into(),
        parts.join(","),
        "-silent".into(),
        s.file.to_string_lossy().into_owned(),
    ]
}

/// CUPS: `lp -d {printer} -n {copies} -o sides=... -o page-ranges={range} {file}`
pub fn lp_args(s: &PrintSpec) -> Vec<String> {
    let mut a: Vec<String> = vec![
        "-d".into(),
        s.printer.clone(),
        "-n".into(),
        s.copies.to_string(),
        "-o".into(),
        format!(
            "sides={}",
            if s.duplex {
                "two-sided-long-edge"
            } else {
                "one-sided"
            }
        ),
    ];
    if !s.range.is_empty() {
        a.push("-o".into());
        a.push(format!("page-ranges={}", s.range));
    }
    a.push(s.file.to_string_lossy().into_owned());
    a
}

/// Extract printer names from `lpstat -a` output ("name accepting requests since ...").
pub fn parse_lpstat(out: &str) -> Vec<String> {
    out.lines()
        .filter_map(|l| l.split_whitespace().next())
        .map(str::to_string)
        .collect()
}

/// One printer per non-empty line (PowerShell output).
pub fn parse_lines(out: &str) -> Vec<String> {
    out.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_string)
        .collect()
}

/// SumatraPDF location: configured path, else next to our exe, else rely on PATH.
pub fn resolve_sumatra(configured: &str) -> PathBuf {
    let configured = configured.trim();
    if !configured.is_empty() {
        return PathBuf::from(configured);
    }
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
    {
        // The installer may place bundled resources next to the exe or in a subfolder.
        for sub in ["", "resources", "assets"] {
            let candidate = dir.join(sub).join("SumatraPDF.exe");
            if candidate.exists() {
                return candidate;
            }
        }
    }
    PathBuf::from("SumatraPDF.exe")
}

fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

fn run(mut cmd: Command, what: &str) -> Result<String, String> {
    let out = cmd
        .output()
        .map_err(|e| format!("Could not start {what}: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr);
        Err(format!("{what} failed ({}): {}", out.status, stderr.trim()))
    }
}

/// Send the job to the printer (blocking).
pub fn print(spec: &PrintSpec, sumatra_path: &str) -> Result<(), String> {
    if cfg!(windows) {
        let exe = resolve_sumatra(sumatra_path);
        let mut c = command(&exe);
        c.args(sumatra_args(spec));
        run(c, "SumatraPDF (is SumatraPDF.exe next to the app?)").map(|_| ())
    } else {
        let mut c = command("lp");
        c.args(lp_args(spec));
        run(c, "lp").map(|_| ())
    }
}

/// List installed printers (blocking).
pub fn list_printers() -> Result<Vec<String>, String> {
    if cfg!(windows) {
        let mut c = command("powershell");
        c.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-Printer | Select -Expand Name",
        ]);
        run(c, "PowerShell").map(|o| parse_lines(&o))
    } else {
        let mut c = command("lpstat");
        c.arg("-a");
        run(c, "lpstat").map(|o| parse_lpstat(&o))
    }
}

/// Name from `lpstat -d` ("system default destination: HP_LaserJet"); `None` when no default.
pub fn parse_lpstat_default(out: &str) -> Option<String> {
    let (_, name) = out.split_once("default destination:")?;
    let name = name.trim();
    (!name.is_empty()).then(|| name.to_string())
}

/// The OS default printer, if it can be detected (blocking).
pub fn default_printer() -> Option<String> {
    if cfg!(windows) {
        let mut c = command("powershell");
        c.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "(Get-CimInstance Win32_Printer | Where-Object { $_.Default }).Name",
        ]);
        run(c, "PowerShell")
            .ok()
            .and_then(|o| parse_lines(&o).into_iter().next())
    } else {
        let mut c = command("lpstat");
        c.arg("-d");
        run(c, "lpstat").ok().and_then(|o| parse_lpstat_default(&o))
    }
}

/// Which printer the picker starts on: the saved one if still installed, else the OS default
/// if installed, else the first in the list.
pub fn preselect(list: &[String], saved: &str, os_default: Option<&str>) -> Option<String> {
    let has = |n: &str| list.iter().any(|p| p == n);
    if !saved.is_empty() && has(saved) {
        return Some(saved.to_string());
    }
    match os_default {
        Some(d) if has(d) => Some(d.to_string()),
        _ => list.first().cloned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_printer_parsing_and_choice() {
        assert_eq!(
            parse_lpstat_default("system default destination: HP_LaserJet\n").as_deref(),
            Some("HP_LaserJet")
        );
        assert_eq!(
            parse_lpstat_default("no system default destination\n"),
            None
        );
        let l = vec!["A".to_string(), "B".to_string()];
        assert_eq!(preselect(&l, "B", Some("A")).as_deref(), Some("B"));
        assert_eq!(preselect(&l, "", Some("B")).as_deref(), Some("B"));
        assert_eq!(preselect(&l, "gone", Some("gone2")).as_deref(), Some("A"));
        assert_eq!(preselect(&[], "", Some("A")), None);
    }

    fn spec(color: bool, duplex: bool, range: &str) -> PrintSpec {
        PrintSpec {
            file: PathBuf::from("C:/tmp/a.pdf"),
            printer: "HP LaserJet".into(),
            copies: 2,
            range: range.into(),
            color,
            duplex,
        }
    }

    #[test]
    fn sumatra() {
        assert_eq!(
            sumatra_args(&spec(false, true, "1-4,7")),
            vec![
                "-print-to",
                "HP LaserJet",
                "-print-settings",
                "1-4,7,2x,duplexlong,monochrome",
                "-silent",
                "C:/tmp/a.pdf"
            ]
        );
        assert_eq!(sumatra_args(&spec(true, false, ""))[3], "2x,simplex,color");
    }

    #[test]
    fn lp() {
        assert_eq!(
            lp_args(&spec(false, true, "1-4,7")),
            vec![
                "-d",
                "HP LaserJet",
                "-n",
                "2",
                "-o",
                "sides=two-sided-long-edge",
                "-o",
                "page-ranges=1-4,7",
                "C:/tmp/a.pdf"
            ]
        );
        assert!(!lp_args(&spec(false, false, ""))
            .iter()
            .any(|a| a.starts_with("page-ranges")));
        assert!(lp_args(&spec(false, false, "")).contains(&"sides=one-sided".to_string()));
    }

    #[test]
    fn parse_printers() {
        let out =
            "HP_LaserJet accepting requests since Mon 01 Jan\nPDF accepting requests since Tue\n";
        assert_eq!(parse_lpstat(out), vec!["HP_LaserJet", "PDF"]);
        assert_eq!(
            parse_lines("A\r\n\r\nB Printer \r\n"),
            vec!["A", "B Printer"]
        );
        assert!(parse_lpstat("").is_empty());
    }
}
