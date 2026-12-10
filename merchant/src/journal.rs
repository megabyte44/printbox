//! Local print journal: `<data_dir>/journal.json`. Remembers which files of which job went to
//! the printer and whether the owner's "Printed - ready" reached the server, so a restart or a
//! retry can never print a file twice or lose that status sync. Printing everything does NOT
//! mark a job ready any more: the owner presses "Printed - ready", and only then is `ready`
//! requested (and replayed after a crash until the server accepts it). Written atomically;
//! entries older than 48 hours are dropped on load.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

pub const MAX_AGE_SECS: u64 = 48 * 3600;
const FILE: &str = "journal.json";

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Every file id of the job (what "fully printed" means).
    #[serde(default)]
    pub expected: Vec<String>,
    /// File ids already sent to the printer, in order.
    #[serde(default)]
    pub printed: Vec<String>,
    /// Unix seconds when the last file was printed (set once all are done).
    #[serde(default)]
    pub printed_at: Option<u64>,
    /// The owner pressed "Printed - ready" (so `ready` must reach the server, even after a restart).
    #[serde(default)]
    pub ready_requested: bool,
    /// True once the server accepted status "ready".
    #[serde(default)]
    pub synced: bool,
    /// Unix seconds of the last change; drives the 48 h expiry.
    #[serde(default)]
    pub updated_at: u64,
}

impl Entry {
    pub fn is_printed(&self, file_id: &str) -> bool {
        self.printed.iter().any(|f| f == file_id)
    }

    /// Every expected file was printed (and there was at least one).
    pub fn complete(&self) -> bool {
        !self.expected.is_empty() && self.expected.iter().all(|f| self.is_printed(f))
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct Journal {
    #[serde(default)]
    pub jobs: BTreeMap<String, Entry>,
}

impl Journal {
    pub fn get(&self, job: &str) -> Option<&Entry> {
        self.jobs.get(job)
    }

    /// This device starts (or resumes) printing `job`. Keeps what was already printed.
    pub fn claim(&mut self, job: &str, expected: Vec<String>, now: u64) {
        let e = self.jobs.entry(job.to_string()).or_default();
        e.expected = expected;
        e.updated_at = now;
    }

    pub fn mark_printed(&mut self, job: &str, file_id: &str, now: u64) {
        let e = self.jobs.entry(job.to_string()).or_default();
        if !e.is_printed(file_id) {
            e.printed.push(file_id.to_string());
        }
        e.updated_at = now;
        if e.complete() && e.printed_at.is_none() {
            e.printed_at = Some(now);
        }
    }

    /// The owner pressed "Printed - ready": remember it until the server accepts it.
    pub fn request_ready(&mut self, job: &str, now: u64) {
        if let Some(e) = self.jobs.get_mut(job) {
            e.ready_requested = true;
            e.synced = false;
            e.updated_at = now;
        }
    }

    pub fn mark_synced(&mut self, job: &str, now: u64) {
        if let Some(e) = self.jobs.get_mut(job) {
            e.synced = true;
            e.updated_at = now;
        }
    }

    pub fn remove(&mut self, job: &str) {
        self.jobs.remove(job);
    }

    /// Release a claim that printed nothing (so a retry starts from scratch).
    pub fn release_if_empty(&mut self, job: &str) {
        if self.jobs.get(job).is_some_and(|e| e.printed.is_empty()) {
            self.jobs.remove(job);
        }
    }

    /// Jobs whose "ready" the owner asked for but the server never confirmed. A fully printed job
    /// that the owner has not marked ready is a normal state and is NOT listed here.
    pub fn pending_sync(&self) -> Vec<String> {
        self.jobs
            .iter()
            .filter(|(_, e)| e.ready_requested && !e.synced)
            .map(|(id, _)| id.clone())
            .collect()
    }

    pub fn prune(&mut self, now: u64) {
        self.jobs
            .retain(|_, e| now.saturating_sub(e.updated_at) <= MAX_AGE_SECS);
    }

    pub fn load_from(dir: &Path, now: u64) -> Self {
        let mut j: Journal = std::fs::read_to_string(dir.join(FILE))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        j.prune(now);
        j
    }

    /// Write to a temp file, then rename over the real one.
    pub fn save_to(&self, dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        let tmp = dir.join(format!("{FILE}.tmp"));
        std::fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        match std::fs::rename(&tmp, dir.join(FILE)) {
            Ok(()) => Ok(()),
            Err(_) => {
                // Older Windows cannot rename onto an existing file.
                let _ = std::fs::remove_file(dir.join(FILE));
                std::fs::rename(&tmp, dir.join(FILE))
            }
        }
    }
}

/// Should pressing Print first ask "print again?" The journal wins over server status:
/// a fully printed job always asks; a part-printed or claimed one is a resume and does not;
/// with no record, a job the server already shows as printing/ready asks.
pub fn needs_reprint_confirm(status: &str, entry: Option<&Entry>) -> bool {
    match entry {
        Some(e) => e.complete(),
        None => matches!(status, "printing" | "ready"),
    }
}

/// Must this device send status "printing" before printing? Only a resume (this device has a
/// journal entry) on a job the server already shows as "printing" may skip it; otherwise the
/// claim is re-sent so another device cannot slip in (a 409 then stops us).
pub fn needs_claim(server_status: &str, entry: Option<&Entry>) -> bool {
    !(entry.is_some() && server_status == "printing")
}

/// Confirmed reprint of a job the server still shows as "printing": its claim (possibly a dead
/// device or an earlier install) must be released first, or the new claim would get a 409.
/// "ready" can go straight back to "printing".
pub fn needs_release_before_reprint(server_status: &str) -> bool {
    server_status == "printing"
}

pub const REPRINT_MESSAGE: &str = "This order was already printed. Print again?";

static LOCK: Mutex<()> = Mutex::new(());

/// Load, change and save the journal in `dir` under a process-wide lock.
pub fn update_in<R>(dir: &Path, now: u64, f: impl FnOnce(&mut Journal) -> R) -> R {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut j = Journal::load_from(dir, now);
    let r = f(&mut j);
    if let Err(e) = j.save_to(dir) {
        crate::applog::log(&format!("journal save failed: {e}"));
    }
    r
}

/// `update_in` on the app's data folder; without one the change is made on an empty journal
/// and dropped.
pub fn update<R>(f: impl FnOnce(&mut Journal) -> R) -> R {
    let now = crate::applog::now_secs();
    match crate::config::data_dir().filter(|_| !crate::applog::disabled()) {
        Some(dir) => update_in(&dir, now, f),
        None => f(&mut Journal::default()),
    }
}

/// Read-only snapshot.
pub fn snapshot() -> Journal {
    let now = crate::applog::now_secs();
    match crate::config::data_dir().filter(|_| !crate::applog::disabled()) {
        Some(dir) => {
            let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
            Journal::load_from(&dir, now)
        }
        None => Journal::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    fn tmp(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("pb-jr-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn partial_then_complete_then_synced() {
        let mut j = Journal::default();
        j.claim("a", ids(&["f1", "f2"]), 10);
        j.mark_printed("a", "f1", 11);
        let e = j.get("a").unwrap();
        assert!(e.is_printed("f1") && !e.is_printed("f2"));
        assert!(!e.complete() && e.printed_at.is_none());
        assert!(j.pending_sync().is_empty());
        // resume keeps what was printed
        j.claim("a", ids(&["f1", "f2"]), 12);
        assert!(j.get("a").unwrap().is_printed("f1"));
        j.mark_printed("a", "f2", 13);
        j.mark_printed("a", "f2", 14); // idempotent
        let e = j.get("a").unwrap();
        assert_eq!(e.printed, ids(&["f1", "f2"]));
        assert!(e.complete());
        assert_eq!(e.printed_at, Some(13));
        // fully printed but not yet marked ready by the owner: normal, nothing to replay
        assert!(j.pending_sync().is_empty());
        j.request_ready("a", 14);
        assert_eq!(j.pending_sync(), ids(&["a"]));
        j.mark_synced("a", 15);
        assert!(j.pending_sync().is_empty());
    }

    #[test]
    fn release_only_when_nothing_printed() {
        let mut j = Journal::default();
        j.claim("a", ids(&["f1"]), 1);
        j.release_if_empty("a");
        assert!(j.get("a").is_none());
        j.claim("b", ids(&["f1", "f2"]), 1);
        j.mark_printed("b", "f1", 2);
        j.release_if_empty("b");
        assert!(j.get("b").is_some());
        j.remove("b");
        assert!(j.get("b").is_none());
    }

    #[test]
    fn claim_skipped_only_when_resuming_a_printing_job() {
        let mut j = Journal::default();
        assert!(needs_claim("uploaded", None));
        assert!(needs_claim("printing", None));
        j.claim("a", vec!["f".into()], 1);
        assert!(!needs_claim("printing", j.get("a")));
        assert!(needs_claim("uploaded", j.get("a")));
        assert!(needs_claim("ready", j.get("a")));
    }

    #[test]
    fn release_only_for_printing() {
        assert!(needs_release_before_reprint("printing"));
        assert!(!needs_release_before_reprint("ready"));
        assert!(!needs_release_before_reprint("uploaded"));
    }

    #[test]
    fn reprint_guard_rules() {
        let mut j = Journal::default();
        assert!(!needs_reprint_confirm("uploaded", None));
        assert!(needs_reprint_confirm("printing", None));
        assert!(needs_reprint_confirm("ready", None));
        j.claim("a", ids(&["f1", "f2"]), 1);
        // claimed / part printed: a resume, even if the server still says printing
        assert!(!needs_reprint_confirm("printing", j.get("a")));
        j.mark_printed("a", "f1", 2);
        assert!(!needs_reprint_confirm("uploaded", j.get("a")));
        j.mark_printed("a", "f2", 3);
        assert!(needs_reprint_confirm("uploaded", j.get("a")));
        assert!(needs_reprint_confirm("ready", j.get("a")));
    }

    #[test]
    fn expires_after_48h_on_load_and_roundtrips_atomically() {
        let dir = tmp("exp");
        let now = 1_000_000;
        update_in(&dir, now, |j| {
            j.claim("old", ids(&["f"]), now - MAX_AGE_SECS - 1);
            j.claim("edge", ids(&["f"]), now - MAX_AGE_SECS);
            j.claim("new", ids(&["f"]), now);
            j.mark_printed("new", "f", now);
            j.request_ready("new", now);
        });
        // The "old" entry was saved (pruning happens on load), then dropped here.
        let j = Journal::load_from(&dir, now);
        assert!(j.get("old").is_none());
        assert!(j.get("edge").is_some());
        assert!(j.get("new").unwrap().complete());
        assert!(!dir.join("journal.json.tmp").exists());
        // survives a "restart"
        assert_eq!(
            Journal::load_from(&dir, now + 1).pending_sync(),
            ids(&["new"])
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ready_replay_only_after_the_owner_asked() {
        let mut j = Journal::default();
        j.claim("a", ids(&["f1"]), 1);
        j.mark_printed("a", "f1", 2);
        assert!(j.get("a").unwrap().complete());
        assert!(
            j.pending_sync().is_empty(),
            "printed alone never replays ready"
        );
        // owner pressed the button but the request failed: replay until synced
        j.request_ready("a", 3);
        assert_eq!(j.pending_sync(), ids(&["a"]));
        // pressing for a job with no entry is a no-op
        j.request_ready("zzz", 3);
        assert!(j.get("zzz").is_none());
        j.mark_synced("a", 4);
        assert!(j.pending_sync().is_empty());
        // part-printed job the owner declared ready is replayed too
        j.claim("b", ids(&["f1", "f2"]), 5);
        j.mark_printed("b", "f1", 5);
        j.request_ready("b", 6);
        assert_eq!(j.pending_sync(), ids(&["b"]));
        // an old journal.json without the flag deserializes as "not requested"
        let old: Journal = serde_json::from_str(
            r#"{"jobs":{"x":{"expected":["f"],"printed":["f"],"printedAt":1,"synced":false,"updatedAt":1}}}"#,
        )
        .unwrap();
        assert!(old.pending_sync().is_empty());
    }

    #[test]
    fn corrupt_file_is_an_empty_journal() {
        let dir = tmp("bad");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("journal.json"), "{not json").unwrap();
        assert_eq!(Journal::load_from(&dir, 5), Journal::default());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
