//! Persistent app configuration: `<config_dir>/Printbox/config.json`.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DEFAULT_SERVER_URL: &str = match option_env!("PQ_SERVER_URL") {
    Some(v) => v,
    None => "http://localhost:3000",
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    #[serde(default = "default_server_url")]
    pub server_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub printer_name: String,
    #[serde(default)]
    pub sumatra_path: String,
    /// True once the setup wizard has been completed.
    #[serde(default)]
    pub setup_done: bool,
    /// New-order chime on/off.
    #[serde(default = "default_true")]
    pub sound_on: bool,
    /// Print new orders by themselves (orders with a note or a page mismatch still wait).
    #[serde(default)]
    pub auto_print: bool,
}

fn default_true() -> bool {
    true
}

fn default_server_url() -> String {
    DEFAULT_SERVER_URL.to_string()
}

impl Default for Config {
    fn default() -> Self {
        Self {
            server_url: default_server_url(),
            api_key: String::new(),
            printer_name: String::new(),
            sumatra_path: String::new(),
            setup_done: false,
            sound_on: true,
            auto_print: false,
        }
    }
}

/// Per-user data folder name. A dev installer ("Printbox Dev") sets `PQ_APP_DIR` at build time
/// so it can run next to the real app without sharing its config, journal or log.
pub const APP_DIR: &str = match option_env!("PQ_APP_DIR") {
    Some(d) => d,
    None => "Printbox",
};
/// User-visible app name (window title). Set `PQ_APP_NAME` at build time for a dev variant.
pub const APP_NAME: &str = match option_env!("PQ_APP_NAME") {
    Some(n) => n,
    None => "Printbox",
};
/// Folder name used before the app was renamed.
const LEGACY_APP_DIR: &str = "PrintQueue";

fn config_file(base: &Path, app_dir: &str) -> PathBuf {
    base.join(app_dir).join("config.json")
}

/// The app's data folder (`<config_dir>/Printbox`): config, print journal and log live here.
pub fn data_dir() -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join(APP_DIR))
}

pub fn config_path() -> Option<PathBuf> {
    dirs::config_dir().map(|d| config_file(&d, APP_DIR))
}

/// Suffix the old config is renamed to once migrated (or on logout), so it never comes back.
const MIGRATED_NAME: &str = "config.json.migrated";

fn retire_legacy(old: &Path) -> std::io::Result<()> {
    let target = old.with_file_name(MIGRATED_NAME);
    let _ = std::fs::remove_file(&target); // rename onto an existing file fails on Windows
    std::fs::rename(old, target)
}

/// If `<base>/Printbox/config.json` is missing but the old `<base>/PrintQueue/config.json`
/// exists, copy it over and rename the old file to `config.json.migrated` so this never runs
/// again. Returns true when a copy was made.
pub fn migrate_legacy_config(base: &Path) -> std::io::Result<bool> {
    migrate_legacy_config_for(base, APP_DIR)
}

/// Legacy migration only applies to the real app; a dev variant never touches `PrintQueue`.
fn migrate_legacy_config_for(base: &Path, app_dir: &str) -> std::io::Result<bool> {
    if app_dir != "Printbox" {
        return Ok(false);
    }
    let new = config_file(base, app_dir);
    let old = config_file(base, LEGACY_APP_DIR);
    if new.exists() || !old.exists() {
        return Ok(false);
    }
    if let Some(dir) = new.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::copy(&old, &new)?;
    let _ = retire_legacy(&old);
    Ok(true)
}

impl Config {
    pub fn load() -> Self {
        match dirs::config_dir() {
            Some(base) => Self::load_from(&base),
            None => Self::default(),
        }
    }

    pub fn load_from(base: &Path) -> Self {
        let _ = migrate_legacy_config(base);
        std::fs::read_to_string(config_file(base, APP_DIR))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self) -> Result<(), String> {
        let base = dirs::config_dir().ok_or("No config folder available on this system")?;
        self.save_to(&base)
    }

    /// Writes the config. A config without an API key is never written: it is the logged-out
    /// state, and saving it from a stale handle must not bring a session back.
    pub fn save_to(&self, base: &Path) -> Result<(), String> {
        if self.api_key.is_empty() {
            return Ok(());
        }
        let path = config_file(base, APP_DIR);
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)
                .map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
        }
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(&path, json)
            .map_err(|e| format!("Cannot save settings to {}: {e}", path.display()))
    }

    /// Forget this shop on this computer.
    pub fn logout() -> Result<(), String> {
        match dirs::config_dir() {
            Some(base) => Self::logout_in(&base),
            None => Ok(()),
        }
    }

    /// Deletes `Printbox/config.json` and retires any legacy `PrintQueue/config.json`.
    pub fn logout_in(base: &Path) -> Result<(), String> {
        let new = config_file(base, APP_DIR);
        match std::fs::remove_file(&new) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("Cannot remove {}: {e}", new.display())),
        }
        let old = config_file(base, LEGACY_APP_DIR);
        if old.exists() {
            retire_legacy(&old).map_err(|e| format!("Cannot retire {}: {e}", old.display()))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_defaults() {
        let c: Config = serde_json::from_str("{}").unwrap();
        assert_eq!(c.server_url, DEFAULT_SERVER_URL);
        assert!(c.api_key.is_empty());
        let json = serde_json::to_string(&c).unwrap();
        assert!(json.contains("serverUrl") && json.contains("printerName"));
        let back: Config = serde_json::from_str(&json).unwrap();
        assert_eq!(back, c);
        assert!(c.sound_on);
        assert!(!c.auto_print, "auto print is off by default");
    }

    #[test]
    fn dev_variant_skips_legacy_migration() {
        let base = tmp("mig-dev");
        let old = base.join("PrintQueue");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("config.json"), r#"{"apiKey":"pq_x"}"#).unwrap();
        assert!(!migrate_legacy_config_for(&base, "Printbox Dev").unwrap());
        assert!(old.join("config.json").exists(), "legacy file left alone");
        assert!(!base.join("Printbox Dev").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn default_identity_is_printbox() {
        // Only holds for a normal build; a dev build sets PQ_APP_DIR / PQ_APP_NAME.
        if option_env!("PQ_APP_DIR").is_none() {
            assert_eq!(APP_DIR, "Printbox");
        }
        if option_env!("PQ_APP_NAME").is_none() {
            assert_eq!(APP_NAME, "Printbox");
        }
    }

    #[test]
    fn migrates_old_folder_once() {
        let base = tmp("mig");
        // nothing to migrate
        assert!(!migrate_legacy_config_for(&base, "Printbox").unwrap());
        let old = base.join("PrintQueue");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("config.json"), r#"{"apiKey":"pq_x"}"#).unwrap();
        assert!(migrate_legacy_config_for(&base, "Printbox").unwrap());
        let copied = std::fs::read_to_string(base.join("Printbox/config.json")).unwrap();
        assert!(copied.contains("pq_x"));
        // new config wins, never overwritten
        std::fs::write(base.join("Printbox/config.json"), "{}").unwrap();
        assert!(!migrate_legacy_config_for(&base, "Printbox").unwrap());
        assert_eq!(
            std::fs::read_to_string(base.join("Printbox/config.json")).unwrap(),
            "{}"
        );
        // old file was renamed, not left to migrate again
        assert!(!old.join("config.json").exists());
        assert!(old.join("config.json.migrated").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    fn tmp(name: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!("pb-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        base
    }

    #[test]
    fn logout_removes_config_and_blocks_resurrection() {
        let base = tmp("logout");
        let old = base.join("PrintQueue");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("config.json"), r#"{"apiKey":"pq_old"}"#).unwrap();
        // old file still pending (as if migration had not run yet)
        Config::logout_in(&base).unwrap();
        assert!(!old.join("config.json").exists());
        assert!(old.join("config.json.migrated").exists());
        assert_eq!(Config::load_from(&base), Config::default());
        assert!(!config_file(&base, APP_DIR).exists());

        // a normal session, then logout
        let c = Config {
            api_key: "pq_new".into(),
            setup_done: true,
            ..Config::default()
        };
        c.save_to(&base).unwrap();
        assert_eq!(Config::load_from(&base).api_key, "pq_new");
        Config::logout_in(&base).unwrap();
        assert_eq!(Config::load_from(&base), Config::default());
        // logging out twice is fine
        Config::logout_in(&base).unwrap();
        // stale logged-out config never writes a file
        Config::default().save_to(&base).unwrap();
        assert!(!config_file(&base, APP_DIR).exists());
        let _ = std::fs::remove_dir_all(&base);
    }
}
