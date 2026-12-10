//! Pure UI-state logic for the queue screen: lifecycle actions, filters and counts,
//! relative time, new-job detection, keyboard shortcuts. No I/O, fully unit-tested.

use crate::api::{Job, JobFile};
use std::collections::HashSet;
use std::time::Duration;

/// Everything the owner can do to a job.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Preview,
    Print,
    Ready,
    Done,
    Block,
    /// "Problem" on a job in Printing now: back to the queue and onto the failed list.
    Problem,
}

impl Action {
    /// Label of the big primary button on a card.
    pub fn primary_label(self) -> &'static str {
        match self {
            Action::Print => "Print",
            Action::Ready => "Printed \u{2014} ready",
            Action::Done => "Hand over",
            Action::Preview => "Preview",
            Action::Block => "Block",
            Action::Problem => "Problem",
        }
    }
}

/// Is `action` meaningful for a job in `status`? (Used by keyboard shortcuts and the menu.)
pub fn action_allowed(status: &str, action: Action) -> bool {
    let live = matches!(status, "uploaded" | "printing" | "ready");
    match action {
        Action::Preview | Action::Block | Action::Print => live,
        Action::Done => status == "ready",
        Action::Ready | Action::Problem => status == "printing",
    }
}

/// Items of a card's "..." menu, in order. (The destructive Block is always last.)
pub fn menu_actions(status: &str) -> Vec<Action> {
    let mut v = vec![Action::Preview];
    if matches!(status, "printing" | "ready") {
        v.push(Action::Print); // "Print again"
    }
    v.push(Action::Block);
    v
}

/// Label of a menu item.
pub fn menu_label(a: Action) -> &'static str {
    match a {
        Action::Preview => "Preview files",
        Action::Print => "Print again",
        Action::Ready => "Printed \u{2014} ready",
        Action::Done => "Hand over",
        Action::Block => "Block\u{2026}",
        Action::Problem => "Problem",
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Counts {
    pub all: usize,
    pub waiting: usize,
    pub printing: usize,
    pub ready: usize,
}

pub fn counts(jobs: &[Job]) -> Counts {
    let mut c = Counts {
        all: jobs.len(),
        ..Default::default()
    };
    for j in jobs {
        match j.status.as_str() {
            "uploaded" => c.waiting += 1,
            "printing" => c.printing += 1,
            "ready" => c.ready += 1,
            _ => {}
        }
    }
    c
}

/// Job ids that were not seen before. Empty on the very first load (`loaded == false`),
/// so opening the app never chimes for the existing queue.
pub fn new_job_ids(seen: &HashSet<String>, jobs: &[Job], loaded: bool) -> Vec<String> {
    if !loaded {
        return Vec::new();
    }
    jobs.iter()
        .filter(|j| !seen.contains(&j.job_id))
        .map(|j| j.job_id.clone())
        .collect()
}

/// Server-side housekeeping is triggered by the app: first run shortly after start, then periodically.
pub const MAINTENANCE_FIRST_DELAY: Duration = Duration::from_secs(30);
pub const MAINTENANCE_INTERVAL: Duration = Duration::from_secs(600);

/// Wait before the next maintenance call (`first` = none has run yet in this loop).
pub fn maintenance_delay(first: bool) -> Duration {
    if first {
        MAINTENANCE_FIRST_DELAY
    } else {
        MAINTENANCE_INTERVAL
    }
}

/// Offline this long (seconds) counts as "away": orders that arrived meanwhile get a toast.
pub const AWAY_SECS: u64 = 60;

/// Was the owner away: first successful poll since startup, or a reconnect after being
/// offline for more than `AWAY_SECS`.
pub fn is_away(loaded: bool, offline_secs: Option<u64>) -> bool {
    !loaded || offline_secs.is_some_and(|s| s > AWAY_SECS)
}

/// Waiting jobs not seen before, when the owner was away (else 0).
pub fn away_arrivals(seen: &HashSet<String>, jobs: &[Job], away: bool) -> usize {
    if !away {
        return 0;
    }
    jobs.iter()
        .filter(|j| j.status == "uploaded" && !seen.contains(&j.job_id))
        .count()
}

/// Toast text for orders that arrived while the app was closed/offline.
pub fn away_message(n: usize) -> String {
    if n == 1 {
        "1 order arrived while you were away".to_string()
    } else {
        format!("{n} orders arrived while you were away")
    }
}

/// "(2) Printbox" when 2 jobs are waiting, plain "Printbox" otherwise.
pub fn window_title(waiting: usize) -> String {
    if waiting == 0 {
        crate::config::APP_NAME.to_string()
    } else {
        format!("({waiting}) {}", crate::config::APP_NAME)
    }
}

/// Persistent warning banner content.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Banner {
    pub text: String,
    pub fix_url: Option<String>,
}

/// Banner to show for the server's storage health; `None` when healthy.
pub fn storage_banner(storage: &crate::api::Storage) -> Option<Banner> {
    if storage.status == "ok" {
        return None;
    }
    let fallback = match storage.status.as_str() {
        "disconnected" => {
            "Printbox lost access to your Google Drive. Reconnect to keep taking orders."
        }
        "drive_full" => "Your Google Drive is full. Free up space to keep taking orders.",
        _ => "Google Drive is having trouble. Printbox will keep retrying.",
    };
    let text = storage
        .message
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .unwrap_or(fallback)
        .to_string();
    let fix_url = storage
        .fix_url
        .as_deref()
        .map(str::trim)
        .filter(|u| !u.is_empty())
        .map(str::to_string);
    Some(Banner { text, fix_url })
}

/// Delay before the next poll after `failures` consecutive failed polls:
/// 3 s normally, doubling per failure up to 15 s. Success resets `failures` to 0.
pub fn poll_delay(failures: u32) -> std::time::Duration {
    const BASE: u64 = 3;
    const CAP: u64 = 15;
    let secs = BASE.saturating_mul(1u64 << failures.min(5));
    std::time::Duration::from_secs(secs.min(CAP))
}

/// Delay before the next poll. With the realtime doorbell the poll is only a safety net:
/// 60 s while the socket is joined, 10 s while it is not; 3 s when realtime is not offered.
/// Failures shorten it per `poll_delay` (so a broken connection is retried within 15 s).
pub fn poll_interval(failures: u32, has_realtime: bool, joined: bool) -> std::time::Duration {
    if !has_realtime {
        return poll_delay(failures);
    }
    let base = std::time::Duration::from_secs(if joined { 60 } else { 10 });
    if failures == 0 {
        base
    } else {
        base.min(poll_delay(failures))
    }
}

/// Overall cap for one card action, so its button can never spin forever. API-only actions
/// get 15 s; actions that download files get the download cap plus a margin for the API
/// calls and the printer hand-off.
pub fn action_timeout(a: Action) -> std::time::Duration {
    match a {
        Action::Ready | Action::Done | Action::Block | Action::Problem => Duration::from_secs(15),
        Action::Preview | Action::Print => crate::api::DOWNLOAD_TIMEOUT + Duration::from_secs(30),
    }
}

/// Delay before background status-update retry number `attempt` (0-based) after a job was
/// printed but the server could not be told. `None` once the bounded retries are used up.
pub fn status_retry_delay(attempt: u32) -> Option<std::time::Duration> {
    const SECS: [u64; 5] = [5, 15, 30, 60, 120];
    SECS.get(attempt as usize)
        .map(|s| std::time::Duration::from_secs(*s))
}

/// What the queue area shows before/without a successful load.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueueView {
    /// A request is (about to be) in flight and nothing has loaded yet.
    Skeleton,
    /// First load failed and nothing is in flight: calm error + Retry.
    Error,
    /// Jobs have loaded at least once (keep showing them even if a later poll fails).
    List,
}

pub fn queue_view(loaded: bool, failed_polls: u32, refreshing: bool) -> QueueView {
    if loaded {
        QueueView::List
    } else if failed_polls > 0 && !refreshing {
        QueueView::Error
    } else {
        QueueView::Skeleton
    }
}

/// The connection pill, derived from the real result of the last poll.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pill {
    /// No poll has finished yet.
    Connecting,
    Connected,
    Live,
    Reconnecting,
}

pub fn conn_pill(polled: bool, last_ok: bool, live: bool) -> Pill {
    if !polled {
        Pill::Connecting
    } else if !last_ok {
        Pill::Reconnecting
    } else if live {
        Pill::Live
    } else {
        Pill::Connected
    }
}

/// Move the selection by `delta` rows, clamped. No selection + any move selects the first row.
pub fn move_selection(ids: &[String], current: Option<&str>, delta: i32) -> Option<String> {
    if ids.is_empty() {
        return None;
    }
    let idx = current.and_then(|c| ids.iter().position(|i| i == c));
    let next = match idx {
        None => 0,
        Some(i) => (i as i32 + delta).clamp(0, ids.len() as i32 - 1) as usize,
    };
    ids.get(next).cloned()
}

/// Keep the selection valid after the list changed: stays if still present, else the first row.
pub fn reconcile_selection(ids: &[String], current: Option<&str>) -> Option<String> {
    match current {
        Some(c) if ids.iter().any(|i| i == c) => Some(c.to_string()),
        _ => ids.first().cloned(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shortcut {
    Do(Action),
    Up,
    Down,
}

/// Map a key (`"p"`, `"ArrowUp"`, `" "`) to a shortcut.
pub fn shortcut(key: &str) -> Option<Shortcut> {
    match key {
        "p" | "P" => Some(Shortcut::Do(Action::Print)),
        "r" | "R" => Some(Shortcut::Do(Action::Ready)),
        "d" | "D" => Some(Shortcut::Do(Action::Done)),
        " " | "Space" => Some(Shortcut::Do(Action::Preview)),
        "ArrowUp" => Some(Shortcut::Up),
        "ArrowDown" => Some(Shortcut::Down),
        _ => None,
    }
}

/// Plain-English page-count warnings, e.g. "Browser counted 24 pages, file has 26 — check before printing".
pub fn mismatch_messages(job: &Job) -> Vec<String> {
    let mut out: Vec<String> = job.files.iter().filter_map(file_mismatch).collect();
    if out.is_empty() && job.page_mismatch {
        out.push("Page count differs from the order - check before printing".into());
    }
    out
}

fn file_mismatch(f: &JobFile) -> Option<String> {
    let actual = f.actual_pages.filter(|a| *a != f.pages)?;
    Some(format!(
        "Browser counted {} pages, file has {actual} \u{2014} check before printing",
        f.pages
    ))
}

/// "2 copies", "1 copy".
pub fn copies_label(copies: u32) -> String {
    if copies == 1 {
        "1 copy".into()
    } else {
        format!("{copies} copies")
    }
}

/// "1 page", "24 pages".
pub fn pages_label(n: u32) -> String {
    if n == 1 {
        "1 page".into()
    } else {
        format!("{n} pages")
    }
}

/// "pages 1-3" chip suffix: `None` when the whole file is printed.
pub fn range_label(f: &JobFile) -> Option<String> {
    if f.selected_pages == f.pages || f.normalized_range == format!("1-{}", f.pages) {
        None
    } else if f.normalized_range.contains(['-', ',']) {
        Some(format!("pages {}", f.normalized_range))
    } else {
        Some(format!("page {}", f.normalized_range))
    }
}

// ---------------------------------------------------------------- columns, batches, failed list

/// "Recent" shows at most this many orders.
pub const RECENT_LIMIT: usize = 10;

/// The student's note, if there is a non-blank one.
pub fn note_of(job: &Job) -> Option<&str> {
    job.message
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
}

/// Orders the owner must look at before they print: a student note, or a page-count mismatch
/// (reported by the server or found by this app when the owner tried to print).
pub fn is_special(job: &Job, held: &HashSet<String>) -> bool {
    note_of(job).is_some() || job.page_mismatch || held.contains(&job.job_id)
}

/// A print that failed in this app session and needs the owner.
#[derive(Debug, Clone, PartialEq)]
pub struct Failed {
    pub job: Job,
    pub reason: String,
}

/// Add (or replace) the failed entry of `job`.
pub fn failed_add(list: &mut Vec<Failed>, job: &Job, reason: String) {
    list.retain(|f| f.job.job_id != job.job_id);
    list.push(Failed {
        job: job.clone(),
        reason,
    });
}

pub fn failed_dismiss(list: &mut Vec<Failed>, job_id: &str) {
    list.retain(|f| f.job.job_id != job_id);
}

/// Drop entries whose order is no longer waiting or printing on the server (blocked, expired,
/// handed over elsewhere): there is nothing left for the owner to retry. Entries stay refreshed
/// with the latest server copy of the job.
pub fn failed_prune(list: &mut Vec<Failed>, jobs: &[Job]) {
    list.retain_mut(|f| {
        match jobs.iter().find(|j| {
            j.job_id == f.job.job_id && matches!(j.status.as_str(), "uploaded" | "printing")
        }) {
            Some(j) => {
                f.job = j.clone();
                true
            }
            None => false,
        }
    });
}

pub fn failed_ids(list: &[Failed]) -> HashSet<String> {
    list.iter().map(|f| f.job.job_id.clone()).collect()
}

/// "To print": orders the server holds as `uploaded` (oldest first, as sent), minus failed ones
/// (those are shown in the failed section until dismissed).
pub fn to_print(jobs: &[Job], failed: &HashSet<String>) -> Vec<Job> {
    jobs.iter()
        .filter(|j| j.status == "uploaded" && !failed.contains(&j.job_id))
        .cloned()
        .collect()
}

/// "Printing now": orders the server holds as `printing`, minus failed ones.
pub fn printing_now(jobs: &[Job], failed: &HashSet<String>) -> Vec<Job> {
    jobs.iter()
        .filter(|j| j.status == "printing" && !failed.contains(&j.job_id))
        .cloned()
        .collect()
}

/// "Recent / last 10": orders ready to hand over (newest submitted first), then finished ones
/// (the server sends those newest first), at most `RECENT_LIMIT`.
pub fn recent(jobs: &[Job], done: &[Job]) -> Vec<Job> {
    let mut ready: Vec<Job> = jobs
        .iter()
        .filter(|j| j.status == "ready")
        .cloned()
        .collect();
    ready.sort_by_key(|j| {
        std::cmp::Reverse(
            j.submitted_at
                .as_deref()
                .and_then(parse_timestamp)
                .unwrap_or(0),
        )
    });
    ready
        .into_iter()
        .chain(done.iter().filter(|j| j.status == "done").cloned())
        .take(RECENT_LIMIT)
        .collect()
}

/// Everything that decides whether an order may be printed in bulk or automatically.
pub struct BatchState<'a> {
    pub failed: &'a HashSet<String>,
    pub held: &'a HashSet<String>,
    pub busy: &'a HashSet<String>,
    pub journal: &'a crate::journal::Journal,
}

/// May "Print all" / auto print take this order? Waiting on the server, no note, no page
/// mismatch, not failed, not busy, and NO journal entry at all: an order this device already
/// printed (fully or partly) is never printed again without the owner pressing its own button.
pub fn batch_eligible(job: &Job, st: &BatchState) -> bool {
    job.status == "uploaded"
        && !is_special(job, st.held)
        && !st.failed.contains(&job.job_id)
        && !st.busy.contains(&job.job_id)
        && st.journal.get(&job.job_id).is_none()
}

/// The orders "Print all" would print, in queue order.
pub fn batch_candidates(jobs: &[Job], st: &BatchState) -> Vec<Job> {
    jobs.iter()
        .filter(|j| batch_eligible(j, st))
        .cloned()
        .collect()
}

/// "2 copies · B&W · Both sides".
pub fn spec_line(job: &Job) -> String {
    format!(
        "{} \u{00B7} {} \u{00B7} {}",
        copies_label(job.copies),
        if job.color { "Colour" } else { "B&W" },
        if job.duplex { "Both sides" } else { "One side" }
    )
}

/// "Unit 3 notes.pdf", or "a.pdf +2 more" for several files.
pub fn file_names(job: &Job) -> String {
    match job.files.as_slice() {
        [] => "No files".to_string(),
        [f] => f.name.clone(),
        [f, rest @ ..] => format!("{} +{} more", f.name, rest.len()),
    }
}

/// Total pages to print across the order's files, as "24 pages".
pub fn total_pages_label(job: &Job) -> String {
    pages_label(job.files.iter().map(|f| f.pages).sum())
}

/// Payment line for a row: `(text, paid)`; `None` when the server sent no payment.
pub fn payment_label(job: &Job) -> Option<(&'static str, bool)> {
    let p = job.payment.as_ref()?;
    Some(match (p.status.as_str(), p.mode.as_str()) {
        ("paid", _) => ("Paid", true),
        (_, "counter") => ("Pay at counter", false),
        (_, "upi") => ("UPI not confirmed", false),
        _ => ("Not paid", false),
    })
}

/// The "Today" button: hidden by default (`••••`), revealed as "\u{20B9}38 \u{00B7} 5 orders".
pub fn today_label(s: Option<&crate::api::Summary>, shown: bool) -> String {
    if !shown {
        return "\u{2022}\u{2022}\u{2022}\u{2022}".into();
    }
    match s {
        Some(s) => format!(
            "{} \u{00B7} {}",
            crate::money::format_rupees(s.today_earnings_p),
            if s.today_done_count == 1 {
                "1 order".to_string()
            } else {
                format!("{} orders", s.today_done_count)
            }
        ),
        None => "\u{2014}".into(),
    }
}

/// Status button: `(label, tone)` where tone is `open | paused | closed`. While storage is
/// unhealthy an "open" shop is effectively not taking orders and says so.
pub fn status_button(status: &str, storage_bad: bool) -> (&'static str, &'static str) {
    match status {
        "open" if storage_bad => (NOT_TAKING_ORDERS, "paused"),
        "open" => ("Accepting orders", "open"),
        "paused" => ("Paused", "paused"),
        _ => ("Closed", "closed"),
    }
}

/// Subline text while storage is unhealthy: the shop is effectively closed to students.
pub const NOT_TAKING_ORDERS: &str = "Not taking orders";

/// Entries of the status dropdown: `(status sent to the server, label)`.
pub const STATUS_OPTIONS: [(&str, &str); 3] = [
    ("open", "Open \u{00B7} students can send"),
    ("paused", "Paused \u{00B7} back soon"),
    ("closed", "Closed"),
];

/// InfoBar `(title, message)` for a paused / closed shop (shown at the top of the queue).
pub fn status_banner(status: &str) -> Option<(&'static str, &'static str)> {
    match status {
        "paused" => Some((
            "Shop is paused",
            "Students can see you are busy and can\u{2019}t send new orders.",
        )),
        "closed" => Some((
            "Shop is closed",
            "Students can\u{2019}t send files until you open again.",
        )),
        _ => None,
    }
}

/// Short age for queue rows: "Just now", "2 min", "3 h", "4 d".
pub fn age_short(secs: i64) -> String {
    let s = secs.max(0);
    if s < 60 {
        "Just now".into()
    } else if s < 3600 {
        format!("{} min", s / 60)
    } else if s < 86_400 {
        format!("{} h", s / 3600)
    } else {
        format!("{} d", s / 86_400)
    }
}

pub fn relative_age_short(submitted_at: Option<&str>, server_time: &str) -> Option<String> {
    let then = parse_timestamp(submitted_at?)?;
    let now = parse_timestamp(server_time)?;
    Some(age_short(now - then))
}

/// "When" column of a Recent row: how long ago it was finished (done) or sent (ready).
pub fn recent_when(job: &Job, server_time: &str) -> String {
    let at = job.done_at.as_deref().or(job.submitted_at.as_deref());
    relative_age(at, server_time).unwrap_or_default()
}

/// Rows of the screen in reading order, for keyboard selection: failed, to print, printing,
/// then recent orders that are ready.
pub fn selectable_ids(
    failed: &[Failed],
    to_print: &[Job],
    printing: &[Job],
    recent: &[Job],
) -> Vec<String> {
    failed
        .iter()
        .map(|f| &f.job.job_id)
        .chain(to_print.iter().map(|j| &j.job_id))
        .chain(printing.iter().map(|j| &j.job_id))
        .chain(
            recent
                .iter()
                .filter(|j| j.status == "ready")
                .map(|j| &j.job_id),
        )
        .cloned()
        .collect()
}

// ---------------------------------------------------------------- time

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Parse an RFC 3339 / ISO 8601 timestamp (`2026-01-01T00:00:00.123Z`, `+05:30`) to epoch seconds.
pub fn parse_timestamp(s: &str) -> Option<i64> {
    let s = s.trim();
    let (date, rest) = s.split_once(['T', ' '])?;
    let mut dp = date.split('-');
    let y: i64 = dp.next()?.parse().ok()?;
    let m: i64 = dp.next()?.parse().ok()?;
    let d: i64 = dp.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let tz_at = rest.find(['Z', 'z', '+', '-']);
    let (time, tz) = match tz_at {
        Some(i) => rest.split_at(i),
        None => (rest, "Z"),
    };
    let mut tp = time.split(':');
    let hh: i64 = tp.next()?.parse().ok()?;
    let mm: i64 = tp.next()?.parse().ok()?;
    let ss: i64 = tp
        .next()
        .map(|x| x.split('.').next().unwrap_or("0"))
        .unwrap_or("0")
        .parse()
        .ok()?;
    let offset = match tz.chars().next() {
        Some(sign @ ('+' | '-')) => {
            let body = &tz[1..];
            let (oh, om) = body.split_once(':').unwrap_or((body, "0"));
            let secs = oh.parse::<i64>().ok()? * 3600 + om.parse::<i64>().ok()? * 60;
            if sign == '+' {
                secs
            } else {
                -secs
            }
        }
        _ => 0,
    };
    Some(days_from_civil(y, m, d) * 86_400 + hh * 3600 + mm * 60 + ss - offset)
}

/// "Just now", "3 min ago", "2 h ago", "4 d ago".
pub fn age_label(secs: i64) -> String {
    let s = secs.max(0);
    if s < 60 {
        "Just now".into()
    } else if s < 3600 {
        format!("{} min ago", s / 60)
    } else if s < 86_400 {
        format!("{} h ago", s / 3600)
    } else {
        format!("{} d ago", s / 86_400)
    }
}

/// Age of a job relative to the server clock (immune to a wrong PC clock).
pub fn relative_age(submitted_at: Option<&str>, server_time: &str) -> Option<String> {
    let then = parse_timestamp(submitted_at?)?;
    let now = parse_timestamp(server_time)?;
    Some(age_label(now - then))
}

#[cfg(test)]
mod tests {
    #[test]
    fn maintenance_schedule() {
        assert_eq!(maintenance_delay(true).as_secs(), 30);
        assert_eq!(maintenance_delay(false).as_secs(), 600);
    }

    #[test]
    fn action_timeouts() {
        use std::time::Duration;
        for a in [Action::Ready, Action::Done, Action::Block, Action::Problem] {
            assert_eq!(action_timeout(a), Duration::from_secs(15));
        }
        for a in [Action::Print, Action::Preview] {
            assert!(action_timeout(a) > crate::api::DOWNLOAD_TIMEOUT);
        }
    }

    #[test]
    fn status_retries_are_bounded_and_grow() {
        let all: Vec<_> = (0..20).map_while(status_retry_delay).collect();
        assert_eq!(all.len(), 5);
        assert!(all.windows(2).all(|w| w[0] < w[1]));
        assert!(status_retry_delay(5).is_none());
    }

    #[test]
    fn queue_view_never_skeleton_after_failure() {
        assert_eq!(queue_view(false, 0, false), QueueView::Skeleton);
        assert_eq!(queue_view(false, 0, true), QueueView::Skeleton);
        assert_eq!(queue_view(false, 1, false), QueueView::Error);
        assert_eq!(queue_view(false, 3, true), QueueView::Skeleton); // retry in flight
        assert_eq!(queue_view(true, 0, false), QueueView::List);
        assert_eq!(queue_view(true, 4, false), QueueView::List);
    }

    #[test]
    fn pill_reflects_last_poll() {
        assert_eq!(conn_pill(false, true, true), Pill::Connecting);
        assert_eq!(conn_pill(true, false, true), Pill::Reconnecting);
        assert_eq!(conn_pill(true, true, true), Pill::Live);
        assert_eq!(conn_pill(true, true, false), Pill::Connected);
    }
    use super::*;

    fn job(id: &str, status: &str) -> Job {
        Job {
            job_id: id.into(),
            token: Some("A-1".into()),
            student_name: "Priya".into(),
            message: None,
            copies: 1,
            color: false,
            duplex: false,
            price_p: 100,
            status: status.into(),
            page_mismatch: false,
            submitted_at: None,
            done_at: None,
            payment: None,
            files: vec![],
        }
    }

    fn file(pages: u32, range: &str, actual: Option<u32>) -> JobFile {
        JobFile {
            file_id: "f".into(),
            name: "a.pdf".into(),
            pages,
            page_range: None,
            normalized_range: range.into(),
            selected_pages: if range == format!("1-{pages}") {
                pages
            } else {
                1
            },
            actual_pages: actual,
        }
    }

    #[test]
    fn button_labels() {
        assert_eq!(Action::Print.primary_label(), "Print");
        assert_eq!(Action::Ready.primary_label(), "Printed \u{2014} ready");
        assert_eq!(Action::Done.primary_label(), "Hand over");
        assert_eq!(Action::Problem.primary_label(), "Problem");
    }

    #[test]
    fn allowed_actions() {
        assert!(!action_allowed("uploaded", Action::Ready));
        assert!(action_allowed("printing", Action::Ready));
        assert!(action_allowed("printing", Action::Problem));
        assert!(!action_allowed("ready", Action::Ready));
        assert!(action_allowed("ready", Action::Done));
        assert!(!action_allowed("uploaded", Action::Done));
        assert!(action_allowed("ready", Action::Print));
        assert!(!action_allowed("done", Action::Print));
        assert!(!action_allowed("expired", Action::Done));
    }

    #[test]
    fn counts_by_status() {
        let jobs = vec![
            job("1", "uploaded"),
            job("2", "uploaded"),
            job("3", "printing"),
            job("4", "ready"),
        ];
        let c = counts(&jobs);
        assert_eq!((c.all, c.waiting, c.printing, c.ready), (4, 2, 1, 1));
        assert_eq!(counts(&[]), Counts::default());
    }

    fn noted(id: &str, note: &str) -> Job {
        let mut j = job(id, "uploaded");
        j.message = Some(note.into());
        j
    }

    fn set(ids: &[&str]) -> HashSet<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn columns_by_server_status() {
        let jobs = vec![
            job("1", "uploaded"),
            job("2", "printing"),
            job("3", "uploaded"),
            job("4", "ready"),
        ];
        let none = HashSet::new();
        let ids = |v: Vec<Job>| v.into_iter().map(|j| j.job_id).collect::<Vec<_>>();
        assert_eq!(ids(to_print(&jobs, &none)), ["1", "3"]);
        assert_eq!(ids(printing_now(&jobs, &none)), ["2"]);
        // failed orders leave both columns until dismissed
        assert_eq!(ids(to_print(&jobs, &set(&["1"]))), ["3"]);
        assert_eq!(ids(printing_now(&jobs, &set(&["2"]))), Vec::<String>::new());
    }

    #[test]
    fn recent_is_ready_first_then_done_capped_at_ten() {
        let mut a = job("a", "ready");
        a.submitted_at = Some("2026-01-01T10:00:00Z".into());
        let mut b = job("b", "ready");
        b.submitted_at = Some("2026-01-01T11:00:00Z".into());
        let done: Vec<Job> = (0..12).map(|i| job(&format!("d{i}"), "done")).collect();
        let r = recent(&[a, job("x", "uploaded"), b], &done);
        assert_eq!(r.len(), RECENT_LIMIT);
        assert_eq!(r[0].job_id, "b");
        assert_eq!(r[1].job_id, "a");
        assert_eq!(r[2].job_id, "d0");
        assert_eq!(r[9].job_id, "d7");
        // a non-done job in the done list is ignored
        assert!(recent(&[], &[job("p", "printing")]).is_empty());
    }

    #[test]
    fn special_orders_wait_for_the_owner() {
        let none = HashSet::new();
        assert!(!is_special(&job("1", "uploaded"), &none));
        assert!(is_special(&noted("2", "staple please"), &none));
        assert!(
            !is_special(&noted("3", "   "), &none),
            "blank note is no note"
        );
        let mut m = job("4", "uploaded");
        m.page_mismatch = true;
        assert!(is_special(&m, &none));
        assert!(
            is_special(&job("5", "uploaded"), &set(&["5"])),
            "mismatch found locally"
        );
        assert_eq!(note_of(&noted("6", "  hi ")), Some("hi"));
    }

    #[test]
    fn batch_and_auto_print_eligibility() {
        let mut jr = crate::journal::Journal::default();
        let none = HashSet::new();
        let mut mismatch = job("m", "uploaded");
        mismatch.page_mismatch = true;
        let jobs = vec![
            job("ok1", "uploaded"),
            noted("note", "spiral"),
            mismatch,
            job("printing", "printing"),
            job("ready", "ready"),
            job("failed", "uploaded"),
            job("busy", "uploaded"),
            job("held", "uploaded"),
            job("old", "uploaded"),
            job("ok2", "uploaded"),
        ];
        // `old` was already printed by this device (e.g. problem/restart): never auto-reprint
        jr.claim("old", vec!["f".into()], 1);
        jr.mark_printed("old", "f", 2);
        let st = BatchState {
            failed: &set(&["failed"]),
            held: &set(&["held"]),
            busy: &set(&["busy"]),
            journal: &jr,
        };
        let ids: Vec<String> = batch_candidates(&jobs, &st)
            .into_iter()
            .map(|j| j.job_id)
            .collect();
        assert_eq!(ids, ["ok1", "ok2"]);
        // a part-printed claim also keeps the order out of bulk printing
        jr.claim("ok2", vec!["f1".into(), "f2".into()], 3);
        let st = BatchState {
            failed: &none,
            held: &none,
            busy: &none,
            journal: &jr,
        };
        assert!(!batch_eligible(&job("ok2", "uploaded"), &st));
        assert!(batch_eligible(&job("ok1", "uploaded"), &st));
    }

    #[test]
    fn failed_list_handling() {
        let mut list = Vec::new();
        let a = job("a", "uploaded");
        failed_add(&mut list, &a, "Printer offline".into());
        failed_add(&mut list, &job("b", "printing"), "Problem".into());
        failed_add(&mut list, &a, "Paper jam".into()); // replaces, no duplicate
        assert_eq!(list.len(), 2);
        assert_eq!(
            list.iter().find(|f| f.job.job_id == "a").unwrap().reason,
            "Paper jam"
        );
        assert_eq!(failed_ids(&list), set(&["a", "b"]));
        // b was handed over / blocked elsewhere: nothing to retry any more
        failed_prune(&mut list, &[job("a", "uploaded"), job("b", "ready")]);
        assert_eq!(failed_ids(&list), set(&["a"]));
        failed_dismiss(&mut list, "zzz");
        assert_eq!(list.len(), 1);
        failed_dismiss(&mut list, "a");
        assert!(list.is_empty());
    }

    #[test]
    fn row_texts() {
        let mut j = job("1", "uploaded");
        j.copies = 2;
        j.duplex = true;
        assert_eq!(spec_line(&j), "2 copies \u{00B7} B&W \u{00B7} Both sides");
        j.copies = 1;
        j.color = true;
        j.duplex = false;
        assert_eq!(spec_line(&j), "1 copy \u{00B7} Colour \u{00B7} One side");
        assert_eq!(file_names(&j), "No files");
        j.files = vec![file(24, "1-24", None)];
        assert_eq!(file_names(&j), "a.pdf");
        assert_eq!(total_pages_label(&j), "24 pages");
        j.files.push(file(1, "1", None));
        j.files.push(file(2, "1-2", None));
        assert_eq!(file_names(&j), "a.pdf +2 more");
        assert_eq!(total_pages_label(&j), "27 pages");
        assert_eq!(age_short(5), "Just now");
        assert_eq!(age_short(120), "2 min");
        assert_eq!(age_short(3 * 3600), "3 h");
        assert_eq!(age_short(2 * 86_400), "2 d");
        assert_eq!(
            relative_age_short(Some("2026-01-01T00:00:00Z"), "2026-01-01T00:02:10Z").as_deref(),
            Some("2 min")
        );
        j.submitted_at = Some("2026-01-01T00:00:00Z".into());
        assert_eq!(recent_when(&j, "2026-01-01T00:18:00Z"), "18 min ago");
        j.done_at = Some("2026-01-01T00:10:00Z".into());
        assert_eq!(recent_when(&j, "2026-01-01T00:18:00Z"), "8 min ago");
    }

    #[test]
    fn payment_text_is_kept() {
        use crate::api::JobPayment;
        let mut j = job("1", "uploaded");
        assert_eq!(payment_label(&j), None);
        let pay = |mode: &str, status: &str| JobPayment {
            mode: mode.into(),
            status: status.into(),
        };
        j.payment = Some(pay("counter", "pending"));
        assert_eq!(payment_label(&j), Some(("Pay at counter", false)));
        j.payment = Some(pay("counter", "paid"));
        assert_eq!(payment_label(&j), Some(("Paid", true)));
        j.payment = Some(pay("upi", "pending"));
        assert_eq!(payment_label(&j), Some(("UPI not confirmed", false)));
    }

    #[test]
    fn today_button_and_status_menu() {
        let s = crate::api::Summary {
            today_done_count: 5,
            today_earnings_p: 3800,
        };
        assert_eq!(
            today_label(Some(&s), false),
            "\u{2022}\u{2022}\u{2022}\u{2022}"
        );
        assert_eq!(today_label(None, false), "\u{2022}\u{2022}\u{2022}\u{2022}");
        assert_eq!(today_label(Some(&s), true), "\u{20B9}38 \u{00B7} 5 orders");
        let one = crate::api::Summary {
            today_done_count: 1,
            today_earnings_p: 7250,
        };
        assert_eq!(
            today_label(Some(&one), true),
            "\u{20B9}72.50 \u{00B7} 1 order"
        );
        assert_eq!(today_label(None, true), "\u{2014}");
        assert_eq!(status_button("open", false), ("Accepting orders", "open"));
        assert_eq!(status_button("open", true), (NOT_TAKING_ORDERS, "paused"));
        assert_eq!(status_button("paused", false), ("Paused", "paused"));
        assert_eq!(status_button("closed", false), ("Closed", "closed"));
        assert!(status_banner("open").is_none());
        assert_eq!(status_banner("paused").unwrap().0, "Shop is paused");
        assert_eq!(status_banner("closed").unwrap().0, "Shop is closed");
        assert_eq!(STATUS_OPTIONS.map(|o| o.0), ["open", "paused", "closed"]);
    }

    #[test]
    fn keyboard_rows_follow_reading_order() {
        let f = vec![Failed {
            job: job("f", "uploaded"),
            reason: String::new(),
        }];
        let ids = selectable_ids(
            &f,
            &[job("t", "uploaded")],
            &[job("p", "printing")],
            &[job("r", "ready"), job("d", "done")],
        );
        assert_eq!(ids, ["f", "t", "p", "r"]);
    }

    #[test]
    fn new_job_diff() {
        let jobs = vec![job("1", "uploaded"), job("2", "uploaded")];
        let mut seen = HashSet::new();
        assert!(new_job_ids(&seen, &jobs, false).is_empty());
        assert_eq!(new_job_ids(&seen, &jobs, true), vec!["1", "2"]);
        seen.insert("1".to_string());
        assert_eq!(new_job_ids(&seen, &jobs, true), vec!["2"]);
        seen.insert("2".to_string());
        assert!(new_job_ids(&seen, &jobs, true).is_empty());
    }

    #[test]
    fn away_logic() {
        assert!(is_away(false, None));
        assert!(!is_away(true, None));
        assert!(!is_away(true, Some(60)));
        assert!(is_away(true, Some(61)));
        let jobs = vec![
            job("1", "uploaded"),
            job("2", "ready"),
            job("3", "uploaded"),
        ];
        let mut seen = HashSet::new();
        assert_eq!(away_arrivals(&seen, &jobs, false), 0);
        assert_eq!(away_arrivals(&seen, &jobs, true), 2);
        seen.insert("1".to_string());
        assert_eq!(away_arrivals(&seen, &jobs, true), 1);
        assert_eq!(away_message(1), "1 order arrived while you were away");
        assert_eq!(away_message(3), "3 orders arrived while you were away");
    }

    #[test]
    fn banner_selection() {
        use crate::api::Storage;
        let st = |status: &str, message: Option<&str>, fix: Option<&str>| Storage {
            status: status.into(),
            message: message.map(Into::into),
            fix_url: fix.map(Into::into),
        };
        assert_eq!(storage_banner(&Storage::default()), None);
        assert_eq!(storage_banner(&st("ok", Some("x"), Some("y"))), None);
        let b = storage_banner(&st("disconnected", None, Some("https://h/r"))).unwrap();
        assert!(b.text.starts_with("Printbox lost access"));
        assert_eq!(b.fix_url.as_deref(), Some("https://h/r"));
        let b = storage_banner(&st("drive_full", Some("  "), Some(""))).unwrap();
        assert!(b.text.starts_with("Your Google Drive is full"));
        assert_eq!(b.fix_url, None);
        let b = storage_banner(&st("error", Some("Server says hi"), None)).unwrap();
        assert_eq!(b.text, "Server says hi");
        let b = storage_banner(&st("weird", None, None)).unwrap();
        assert!(b.text.contains("having trouble"));
    }

    #[test]
    fn backoff_grows_and_caps() {
        let s = |n| poll_delay(n).as_secs();
        assert_eq!([s(0), s(1), s(2), s(3), s(4)], [3, 6, 12, 15, 15]);
        assert_eq!(s(5), 15);
        assert_eq!(s(u32::MAX), 15);
    }

    #[test]
    fn interval_follows_realtime_state() {
        let s = |f, rt, j| poll_interval(f, rt, j).as_secs();
        assert_eq!(
            [s(0, true, true), s(0, true, false), s(0, false, false)],
            [60, 10, 3]
        );
        assert_eq!(s(0, false, true), 3);
        // Failures shorten the wait but never exceed the 15 s cap.
        assert_eq!(
            [s(1, true, true), s(3, true, true), s(9, true, true)],
            [6, 15, 15]
        );
        assert_eq!([s(1, true, false), s(2, true, false)], [6, 10]);
        assert_eq!(
            [s(0, false, false), s(1, false, false), s(4, false, false)],
            [3, 6, 15]
        );
    }

    #[test]
    fn title_badge() {
        let name = crate::config::APP_NAME;
        assert_eq!(window_title(0), name);
        assert_eq!(window_title(2), format!("(2) {name}"));
    }

    #[test]
    fn selection_moves_and_clamps() {
        let ids: Vec<String> = ["a", "b", "c"].iter().map(|s| s.to_string()).collect();
        assert_eq!(move_selection(&ids, None, 1).as_deref(), Some("a"));
        assert_eq!(move_selection(&ids, Some("a"), 1).as_deref(), Some("b"));
        assert_eq!(move_selection(&ids, Some("c"), 1).as_deref(), Some("c"));
        assert_eq!(move_selection(&ids, Some("a"), -1).as_deref(), Some("a"));
        assert_eq!(move_selection(&[], Some("a"), 1), None);
        assert_eq!(reconcile_selection(&ids, Some("b")).as_deref(), Some("b"));
        assert_eq!(reconcile_selection(&ids, Some("x")).as_deref(), Some("a"));
        assert_eq!(reconcile_selection(&[], Some("x")), None);
    }

    #[test]
    fn shortcuts() {
        assert_eq!(shortcut("p"), Some(Shortcut::Do(Action::Print)));
        assert_eq!(shortcut("R"), Some(Shortcut::Do(Action::Ready)));
        assert_eq!(shortcut("d"), Some(Shortcut::Do(Action::Done)));
        assert_eq!(shortcut(" "), Some(Shortcut::Do(Action::Preview)));
        assert_eq!(shortcut("ArrowUp"), Some(Shortcut::Up));
        assert_eq!(shortcut("ArrowDown"), Some(Shortcut::Down));
        assert_eq!(shortcut("x"), None);
    }

    #[test]
    fn mismatch_text() {
        let mut j = job("1", "uploaded");
        assert!(mismatch_messages(&j).is_empty());
        j.page_mismatch = true;
        assert_eq!(mismatch_messages(&j).len(), 1);
        j.files = vec![file(24, "1-24", Some(26))];
        assert_eq!(
            mismatch_messages(&j),
            vec!["Browser counted 24 pages, file has 26 \u{2014} check before printing"]
        );
    }

    #[test]
    fn labels() {
        assert_eq!(copies_label(1), "1 copy");
        assert_eq!(copies_label(3), "3 copies");
        assert_eq!(pages_label(1), "1 page");
        assert_eq!(pages_label(24), "24 pages");
        assert_eq!(range_label(&file(24, "1-24", None)), None);
        assert_eq!(
            range_label(&file(24, "1-3,5", None)).as_deref(),
            Some("pages 1-3,5")
        );
        assert_eq!(range_label(&file(24, "7", None)).as_deref(), Some("page 7"));
        let mut one = file(1, "1", None);
        one.selected_pages = 1;
        assert_eq!(range_label(&one), None);
    }

    #[test]
    fn menu_items() {
        assert_eq!(
            menu_actions("uploaded"),
            vec![Action::Preview, Action::Block]
        );
        assert_eq!(
            menu_actions("ready"),
            vec![Action::Preview, Action::Print, Action::Block]
        );
        assert_eq!(menu_label(Action::Print), "Print again");
    }

    #[test]
    fn timestamps_parse() {
        assert_eq!(parse_timestamp("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_timestamp("1970-01-02T00:00:00.500Z"), Some(86_400));
        assert_eq!(
            parse_timestamp("2026-01-01T05:30:00+05:30"),
            parse_timestamp("2026-01-01T00:00:00Z")
        );
        assert_eq!(parse_timestamp("2000-03-01T00:00:00Z"), Some(951_868_800));
        assert_eq!(parse_timestamp("garbage"), None);
        assert_eq!(parse_timestamp("2026-13-01T00:00:00Z"), None);
    }

    #[test]
    fn relative_time() {
        assert_eq!(age_label(5), "Just now");
        assert_eq!(age_label(-30), "Just now");
        assert_eq!(age_label(120), "2 min ago");
        assert_eq!(age_label(3 * 3600 + 5), "3 h ago");
        assert_eq!(age_label(2 * 86_400), "2 d ago");
        assert_eq!(
            relative_age(Some("2026-01-01T00:00:00Z"), "2026-01-01T00:07:10Z").as_deref(),
            Some("7 min ago")
        );
        assert_eq!(relative_age(None, "2026-01-01T00:07:10Z"), None);
    }
}
