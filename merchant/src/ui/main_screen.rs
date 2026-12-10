//! The one-screen shop dashboard: top bar, failed orders, "To print" / "Printing now" columns and
//! the "Recent" list. Orders are only ever moved along by the owner (or by auto print, which uses
//! the same journal + server claim as the Print button).

use super::forms::{api_for, Spinner};
use super::toast::{RetryReq, Toasts};
use super::{open_link, Screen, Session};
use crate::activation;
use crate::api::{reset_client, ApiError, Job, PatchShop, Realtime, ShopInfo, Storage, Summary};
use crate::applog::log;
use crate::config::Config;
use crate::files;
use crate::journal;
use crate::logic::{self, Action, Failed, Pill, QueueView, Shortcut};
use crate::money::format_rupees;
use crate::pagerange;
use crate::pdf;
use crate::printing::{self, PrintSpec};
use crate::realtime::Doorbell;
use crate::sound;
use dioxus::core::spawn_forever;
use dioxus::desktop::tao::event::{Event, WindowEvent};
use dioxus::desktop::tao::window::UserAttentionType;
use dioxus::desktop::{use_window, use_wry_event_handler};
use dioxus::prelude::*;
use futures_util::{FutureExt, StreamExt};
use std::collections::HashSet;
use std::time::{Duration, Instant};

const WARN_ICON: &str = r##"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20z"/><path d="M12 10v5M12 18h.01"/></svg>"##;
const PRINTER_ICON: &str = r##"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg>"##;
const CHEVRON_ICON: &str = r##"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>"##;
const POSTER_ICON: &str = r##"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M20 20h.01M17 20v-.01"/></svg>"##;
const GEAR_ICON: &str = r##"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>"##;

const GENERIC_MISMATCH: &str = "Page count differs from the order \u{2014} check before printing";

#[derive(Clone, Copy, PartialEq)]
struct Ctx {
    config: Signal<Config>,
    toasts: Toasts,
    jobs: Signal<Vec<Job>>,
    shop: Signal<Option<ShopInfo>>,
    shop_status: Signal<String>,
    storage: Signal<Storage>,
    server_time: Signal<String>,
    connected: Signal<bool>,
    /// True once any poll has finished (success or failure); drives the "Connecting" pill.
    polled: Signal<bool>,
    /// A poll is in flight right now (skeletons only show while this or the first poll is pending).
    refreshing: Signal<bool>,
    /// Realtime doorbell config from the last poll, and whether its socket is joined.
    realtime: Signal<Option<Realtime>>,
    live: Signal<bool>,
    /// Consecutive failed polls and the last short error, for the "Reconnecting" pill.
    fails: Signal<u32>,
    last_error: Signal<String>,
    /// Set when the server rejected our key; the root shows the "no longer connected" card.
    revoked: Signal<bool>,
    summary: Signal<Option<Summary>>,
    summary_ok: Signal<bool>,
    busy: Signal<HashSet<String>>,
    /// Jobs whose page mismatch was shown to the owner (so "Print anyway" is allowed).
    held: Signal<HashSet<String>>,
    seen: Signal<HashSet<String>>,
    fresh: Signal<HashSet<String>>,
    loaded: Signal<bool>,
    /// When the connection was first lost (cleared on the next successful poll).
    offline_since: Signal<Option<Instant>>,
    selected: Signal<Option<String>>,
    menu: Signal<Option<String>>,
    block: Signal<Option<Job>>,
    /// Job awaiting the "print again?" confirmation.
    reprint: Signal<Option<Job>>,
    attention: Signal<u32>,
    /// Finished orders from the server (`recent`), newest first.
    recent: Signal<Vec<Job>>,
    /// Prints that failed in this session (or were reported as a problem), awaiting the owner.
    failed: Signal<Vec<Failed>>,
    /// A "Print all" / auto-print run is in progress (they never overlap).
    runner: Signal<bool>,
    /// "Today" total revealed (hidden by default).
    show_today: Signal<bool>,
    /// Status dropdown open.
    status_menu: Signal<bool>,
}

/// At most one maintenance loop per app instance, even if the main screen is rebuilt.
static MAINTENANCE_RUNNING: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

struct MaintenanceGuard;

impl MaintenanceGuard {
    fn acquire() -> Option<Self> {
        use std::sync::atomic::Ordering::SeqCst;
        MAINTENANCE_RUNNING
            .compare_exchange(false, true, SeqCst, SeqCst)
            .ok()
            .map(|_| Self)
    }
}

impl Drop for MaintenanceGuard {
    fn drop(&mut self) {
        MAINTENANCE_RUNNING.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

enum Outcome {
    Message(Option<String>),
    /// Page counts differ: nothing printed, the card now shows the amber callout.
    Held,
}

/// Error text for toasts; a rejected key also flips the app to the "no longer connected" state.
fn fail(mut revoked: Signal<bool>, e: ApiError) -> String {
    if e.is_unauthorized() {
        revoked.set(true);
    }
    e.to_string()
}

/// Fetch the queue once; update signals; chime on genuinely new jobs.
/// Returns whether the poll succeeded (drives the backoff).
/// A hung request can never stall the caller: the whole refresh is capped, and a timeout
/// counts as a failure and drops the connection pool.
async fn refresh(mut ctx: Ctx) -> bool {
    ctx.refreshing.set(true);
    let result = tokio::time::timeout(REFRESH_TIMEOUT, refresh_inner(ctx)).await;
    // Whatever happened, this poll is over: skeletons must not outlive it.
    ctx.refreshing.set(false);
    ctx.polled.set(true);
    match result {
        Ok(ok) => {
            if ok {
                ctx.fails.set(0);
            } else {
                let n = *ctx.fails.peek() + 1;
                ctx.fails.set(n);
            }
            ok
        }
        Err(_) => {
            reset_client();
            if ctx.offline_since.peek().is_none() {
                ctx.offline_since.set(Some(Instant::now()));
            }
            ctx.connected.set(false);
            ctx.last_error.set("timed out".into());
            let n = *ctx.fails.peek() + 1;
            ctx.fails.set(n);
            false
        }
    }
}

const REFRESH_TIMEOUT: Duration = Duration::from_secs(30);

async fn refresh_inner(mut ctx: Ctx) -> bool {
    let api = api_for(&ctx.config.read());
    match api.jobs().await {
        Ok(r) => {
            if !*ctx.connected.peek() {
                ctx.connected.set(true);
            }
            let offline_secs = (*ctx.offline_since.peek()).map(|t| t.elapsed().as_secs());
            if offline_secs.is_some() {
                ctx.offline_since.set(None);
            }
            let away = logic::is_away(*ctx.loaded.peek(), offline_secs);
            let arrived = logic::away_arrivals(&ctx.seen.peek(), &r.jobs, away);
            let new = logic::new_job_ids(&ctx.seen.peek(), &r.jobs, *ctx.loaded.peek());
            // Keep only ids still in the queue so these sets cannot grow without bound.
            let current: HashSet<String> = r.jobs.iter().map(|j| j.job_id.clone()).collect();
            ctx.seen.set(current.clone());
            ctx.held.write().retain(|id| current.contains(id));
            if !*ctx.loaded.peek() {
                // First successful load: drop temp files of jobs no longer in the queue.
                files::prune_except(&current).await;
            }
            ctx.loaded.set(true);
            if *ctx.realtime.peek() != r.realtime {
                ctx.realtime.set(r.realtime.clone());
            }
            if *ctx.storage.peek() != r.storage {
                ctx.storage.set(r.storage);
            }
            if arrived > 0 {
                ctx.toasts.info(logic::away_message(arrived));
            }
            if (!new.is_empty() || arrived > 0) && ctx.config.peek().sound_on {
                sound::chime();
            }
            if !new.is_empty() {
                let n = *ctx.attention.peek() + 1;
                ctx.attention.set(n);
                ctx.fresh.write().extend(new.iter().cloned());
                spawn_forever(async move {
                    tokio::time::sleep(Duration::from_secs(6)).await;
                    // The queue screen may be gone by now (Settings, logout): never write a
                    // dropped signal.
                    let mut f = ctx.fresh;
                    if let Ok(mut f) = f.try_write() {
                        for id in &new {
                            f.remove(id);
                        }
                    };
                });
            }
            if *ctx.shop_status.peek() != r.shop_status {
                ctx.shop_status.set(r.shop_status);
            }
            if *ctx.server_time.peek() != r.server_time {
                ctx.server_time.set(r.server_time);
            }
            if *ctx.recent.peek() != r.recent {
                ctx.recent.set(r.recent);
            }
            let mut failed = ctx.failed.peek().clone();
            logic::failed_prune(&mut failed, &r.jobs);
            if *ctx.failed.peek() != failed {
                ctx.failed.set(failed);
            }
            if *ctx.jobs.peek() != r.jobs {
                ctx.jobs.set(r.jobs);
            }
            if *ctx.summary_ok.peek() {
                match api.summary().await {
                    Ok(s) => {
                        if *ctx.summary.peek() != Some(s) {
                            ctx.summary.set(Some(s));
                        }
                    }
                    // Older server without the endpoint: hide the earnings tile.
                    Err(ApiError::Server { status: 404, .. }) => {
                        ctx.summary_ok.set(false);
                        ctx.summary.set(None);
                    }
                    Err(_) => {}
                }
            }
            // Shop name is cosmetic: fetched after the queue so it can never delay it.
            if ctx.shop.peek().is_none() {
                if let Ok(s) = api.get_shop().await {
                    ctx.shop.set(Some(s));
                }
            }
            true
        }
        Err(e) => {
            if ctx.offline_since.peek().is_none() {
                ctx.offline_since.set(Some(Instant::now()));
            }
            ctx.connected.set(false);
            ctx.last_error.set(e.to_string());
            if e.is_unauthorized() {
                ctx.revoked.set(true);
            }
            false
        }
    }
}

fn join_err<T>(r: Result<T, tokio::task::JoinError>) -> Result<T, String> {
    r.map_err(|e| format!("Internal error: {e}"))
}

fn tok(job: &Job) -> String {
    job.token.clone().unwrap_or_else(|| "order".into())
}

async fn perform(ctx: Ctx, job: &Job, action: Action) -> Result<Outcome, String> {
    let cfg = ctx.config.read().clone();
    let api = api_for(&cfg);
    let id = job.job_id.as_str();
    let msg = |s: String| Ok(Outcome::Message(Some(s)));
    match action {
        Action::Preview => {
            for f in &job.files {
                let path = files::ensure_downloaded(&api, id, f).await?;
                join_err(tokio::task::spawn_blocking(move || crate::open::open(path)).await)?
                    .map_err(|e| format!("Could not open the file: {e}"))?;
            }
            Ok(Outcome::Message(None))
        }
        Action::Ready => {
            // The owner said it is printed. Remember that until the server confirms, so a crash
            // or a network blip cannot lose it (the journal replays it on the next start).
            journal::update(|j| j.request_ready(id, crate::applog::now_secs()));
            api.set_status(id, "ready")
                .await
                .map_err(|e| fail(ctx.revoked, e))?;
            journal::update(|j| j.mark_synced(id, crate::applog::now_secs()));
            msg(format!("{} is ready to collect", tok(job)))
        }
        Action::Problem => {
            api.set_status(id, "uploaded")
                .await
                .map_err(|e| fail(ctx.revoked, e))?;
            msg(format!("{} is back in the queue", tok(job)))
        }
        Action::Done => {
            api.set_status(id, "done")
                .await
                .map_err(|e| fail(ctx.revoked, e))?;
            files::cleanup_job(id).await;
            msg(format!("{} handed over \u{00B7} file deleted", tok(job)))
        }
        Action::Block => {
            api.block(id).await.map_err(|e| fail(ctx.revoked, e))?;
            files::cleanup_job(id).await;
            msg(format!("{} blocked \u{00B7} file deleted", tok(job)))
        }
        Action::Print => print_job(ctx, &api, &cfg, job).await,
    }
}

async fn print_job(
    mut ctx: Ctx,
    api: &crate::api::Api,
    cfg: &Config,
    job: &Job,
) -> Result<Outcome, String> {
    if cfg.printer_name.trim().is_empty() {
        return Err("No printer chosen. Open Settings and pick your printer.".into());
    }
    let id = job.job_id.as_str();

    // 1. download
    let mut paths = Vec::new();
    for f in &job.files {
        paths.push(files::ensure_downloaded(api, id, f).await?);
    }
    // 2. recount pages locally
    let mut actual: Vec<(String, u32)> = Vec::new();
    for (f, p) in job.files.iter().zip(&paths) {
        let p = p.clone();
        let n = join_err(tokio::task::spawn_blocking(move || pdf::page_count(&p)).await)??;
        actual.push((f.file_id.clone(), n));
    }
    // 3. page-check: the owner must have seen the amber callout before printing anyway
    let mismatch = api
        .page_check(id, &actual)
        .await
        .map_err(|e| fail(ctx.revoked, e))?;
    let acknowledged = job.page_mismatch || ctx.held.peek().contains(id);
    if mismatch && !acknowledged {
        ctx.held.write().insert(id.to_string());
        return Ok(Outcome::Held);
    }
    // Ranges validated against the real page counts.
    let mut specs = Vec::new();
    for ((f, p), (_, n)) in job.files.iter().zip(&paths).zip(&actual) {
        let range =
            pagerange::normalize(f.page_range.as_deref().unwrap_or(""), *n).map_err(|e| {
                format!(
                    "Page range for {} does not fit the file ({n} pages): {e}",
                    f.name
                )
            })?;
        specs.push((
            f.file_id.clone(),
            PrintSpec {
                file: p.clone(),
                printer: cfg.printer_name.trim().to_string(),
                copies: job.copies,
                range,
                color: job.color,
                duplex: job.duplex,
            },
        ));
    }
    // 4. claim the job on the server, unless this device already did (resuming a part-printed
    // order). A 409 means another device is printing it: stop and show the server's message.
    if journal::needs_claim(&job.status, journal::snapshot().get(id)) {
        api.set_status(id, "printing")
            .await
            .map_err(|e| fail(ctx.revoked, e))?;
    }
    let expected: Vec<String> = job.files.iter().map(|f| f.file_id.clone()).collect();
    journal::update(|j| j.claim(id, expected, crate::applog::now_secs()));
    // 5. print, skipping files the journal says already went out
    for (file_id, spec) in specs {
        if journal::snapshot()
            .get(id)
            .is_some_and(|e| e.is_printed(&file_id))
        {
            continue;
        }
        let sumatra = cfg.sumatra_path.clone();
        let r =
            join_err(tokio::task::spawn_blocking(move || printing::print(&spec, &sumatra)).await)
                .and_then(|r| r);
        if let Err(e) = r {
            log(&format!("print failed job={id} file={file_id}: {e}"));
            journal::update(|j| j.release_if_empty(id));
            let _ = api.set_status(id, "uploaded").await;
            return Err(format!("Printing {} failed: {e}", tok(job)));
        }
        journal::update(|j| j.mark_printed(id, &file_id, crate::applog::now_secs()));
    }
    log(&format!("print ok job={id}"));
    // Everything is with the printer. The job stays "printing" until the owner presses
    // "Printed - ready": only they know the paper actually came out.
    ctx.held.write().remove(id);
    Ok(Outcome::Message(Some(format!(
        "Sent {} to {}",
        tok(job),
        cfg.printer_name.trim()
    ))))
}

/// Clears a job's busy flag on drop, so no exit path (error, timeout, panic, the task being
/// cancelled) can leave a button spinning.
struct BusyGuard {
    busy: Signal<HashSet<String>>,
    id: String,
}

impl BusyGuard {
    fn new(mut busy: Signal<HashSet<String>>, id: String) -> Self {
        busy.write().insert(id.clone());
        Self { busy, id }
    }
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        // The signal's owner may already be gone (screen closed): nothing to clear then.
        if let Ok(mut set) = self.busy.try_write() {
            set.remove(&self.id);
        }
    }
}

/// The owner pressed "Printed - ready" but the server did not hear about it (app closed, network
/// down): keep trying in the background (bounded), independent of which screen is showing.
/// Marks the journal synced on success.
fn spawn_status_retry(cfg: Config, job_id: String) {
    spawn_forever(async move {
        let api = api_for(&cfg);
        let mut attempt = 0;
        while let Some(delay) = logic::status_retry_delay(attempt) {
            tokio::time::sleep(delay).await;
            attempt += 1;
            let r = tokio::time::timeout(Duration::from_secs(15), api.set_status(&job_id, "ready"))
                .await;
            let settled = match &r {
                Ok(Ok(_)) => true,
                // Key revoked: stop. Job gone / already moved on: nothing left to sync.
                Ok(Err(e)) if e.is_unauthorized() => false,
                Ok(Err(ApiError::Server {
                    status: 404 | 409, ..
                })) => true,
                _ => false,
            };
            match &r {
                Ok(Ok(_)) => log(&format!("status retry #{attempt} job={job_id}: ok")),
                Ok(Err(e)) => log(&format!("status retry #{attempt} job={job_id}: {e}")),
                Err(_) => log(&format!("status retry #{attempt} job={job_id}: timed out")),
            }
            if settled {
                journal::update(|j| j.mark_synced(&job_id, crate::applog::now_secs()));
                return;
            }
            match r {
                Ok(Err(e)) if e.is_unauthorized() => return,
                Err(_) => reset_client(),
                _ => {}
            }
        }
        log(&format!("status retry job={job_id}: gave up"));
    });
}

/// Print needs an extra "print again?" confirmation first (see `journal::needs_reprint_confirm`).
fn run_action(mut ctx: Ctx, job: Job, action: Action) {
    if action == Action::Print
        && !ctx.busy.peek().contains(&job.job_id)
        && journal::needs_reprint_confirm(&job.status, journal::snapshot().get(&job.job_id))
    {
        ctx.menu.set(None);
        ctx.reprint.set(Some(job));
        return;
    }
    run_action_now(ctx, job, action);
}

fn run_action_now(mut ctx: Ctx, job: Job, action: Action) {
    let id = job.job_id.clone();
    if ctx.busy.peek().contains(&id) {
        return; // double click guard
    }
    let guard = BusyGuard::new(ctx.busy, id);
    ctx.menu.set(None);
    spawn(async move {
        execute(ctx, job, action, guard).await;
    });
}

/// Run one action to completion: bounded in time, never panics the UI, reports the outcome as a
/// toast, keeps the failed list up to date, then shows the card's real server state.
/// Returns false when it failed (callers running a batch stop there).
async fn execute(ctx: Ctx, job: Job, action: Action, guard: BusyGuard) -> bool {
    let id = job.job_id.clone();
    let toasts = ctx.toasts;
    let mut failed_list = ctx.failed;
    // Held for the whole task; also dropped explicitly on failure, before the refresh.
    let guard = guard;
    let work = std::panic::AssertUnwindSafe(tokio::time::timeout(
        logic::action_timeout(action),
        perform(ctx, &job, action),
    ));
    let result = match work.catch_unwind().await {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => {
            reset_client();
            Err("Cannot reach the server (timed out). Check the internet connection.".into())
        }
        Err(_) => Err("Something went wrong inside Printbox. Please try again.".into()),
    };
    let ok = result.is_ok();
    // A job the owner just printed (or retried) is no longer "failed".
    if ok && action != Action::Problem {
        if let Ok(mut l) = failed_list.try_write() {
            logic::failed_dismiss(&mut l, &id);
        }
    }
    match result {
        Ok(Outcome::Message(Some(m))) => {
            if action == Action::Problem {
                if let Ok(mut l) = failed_list.try_write() {
                    logic::failed_add(&mut l, &job, PROBLEM_REASON.to_string());
                }
            }
            toasts.ok(m)
        }
        Ok(Outcome::Message(None)) => {}
        Ok(Outcome::Held) => toasts.info(format!(
            "{}: the page count is different from the order. Check the card before printing.",
            tok(&job)
        )),
        Err(text) => {
            if action == Action::Print {
                // Shown in "failed - needs you" with Try again; no second Retry on the toast.
                if let Ok(mut l) = failed_list.try_write() {
                    logic::failed_add(&mut l, &job, text.clone());
                }
                toasts.error(text, None);
            } else {
                toasts.error(
                    text,
                    Some(RetryReq {
                        job_id: id.clone(),
                        action,
                    }),
                );
            }
        }
    }
    if !ok {
        drop(guard); // restore the button now; the refresh below may be slow
    }
    // Show the card's real server state; bounded so it can never hold the button.
    if tokio::time::timeout(Duration::from_secs(20), refresh(ctx))
        .await
        .is_err()
    {
        reset_client();
    }
    ok
}

const PROBLEM_REASON: &str = "Marked as a problem \u{2014} check the printer, then try again.";

/// Clears the `runner` flag when a batch ends, however it ends.
struct RunnerGuard(Signal<bool>);

impl Drop for RunnerGuard {
    fn drop(&mut self) {
        if let Ok(mut r) = self.0.try_write() {
            *r = false;
        }
    }
}

/// Next order a batch may print right now (see `logic::batch_eligible`), never one already tried
/// in this run. `only` limits the run to the orders "Print all" was pressed for.
fn next_batch_job(ctx: &Ctx, only: Option<&[String]>, tried: &HashSet<String>) -> Option<Job> {
    let failed = logic::failed_ids(&ctx.failed.peek());
    let held = ctx.held.peek().clone();
    let busy = ctx.busy.peek().clone();
    let journal = journal::snapshot();
    let st = logic::BatchState {
        failed: &failed,
        held: &held,
        busy: &busy,
        journal: &journal,
    };
    logic::batch_candidates(&ctx.jobs.peek(), &st)
        .into_iter()
        .find(|j| {
            !tried.contains(&j.job_id) && only.is_none_or(|o| o.iter().any(|i| i == &j.job_id))
        })
}

/// Print orders one at a time through the normal Print path (download, page check, server
/// claim, journal). `only = None` is auto print: it follows the toggle, and pauses while a
/// failed order needs the owner. A failure ends the run, so a broken printer cannot fail every
/// waiting order one after another.
fn start_runner(mut ctx: Ctx, only: Option<Vec<String>>) {
    if *ctx.runner.peek() {
        return;
    }
    ctx.runner.set(true);
    spawn(async move {
        let _guard = RunnerGuard(ctx.runner);
        let mut tried = HashSet::new();
        loop {
            if only.is_none() && (!ctx.config.peek().auto_print || !ctx.failed.peek().is_empty()) {
                break;
            }
            if *ctx.revoked.peek() {
                break;
            }
            let Some(job) = next_batch_job(&ctx, only.as_deref(), &tried) else {
                break;
            };
            tried.insert(job.job_id.clone());
            let guard = BusyGuard::new(ctx.busy, job.job_id.clone());
            if !execute(ctx, job, Action::Print, guard).await {
                break;
            }
        }
    });
}

/// Forwards queue shortcut keys to Rust. Space/arrows are swallowed so they never click a
/// focused button or scroll the page; typing in form fields is left alone.
const KEY_LISTENER_JS: &str = r#"
if (window.__pbkey) {
  document.removeEventListener('keydown', window.__pbkey, true);
  document.removeEventListener('keyup', window.__pbkeyup, true);
}
const wanted = new Set(['p','P','r','R','d','D',' ','ArrowUp','ArrowDown','Escape']);
const typing = (t) => t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
window.__pbkey = (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || typing(e.target) || !wanted.has(e.key)) return;
  e.preventDefault();
  if (e.repeat) return;
  try { dioxus.send(e.key); } catch (_) {}
};
window.__pbkeyup = (e) => {
  if (e.key === ' ' && !typing(e.target)) e.preventDefault();
};
document.addEventListener('keydown', window.__pbkey, true);
document.addEventListener('keyup', window.__pbkeyup, true);
"#;

/// Apply a shortcut key to the current selection.
fn handle_key(mut ctx: Ctx, key: &str) {
    if key == "Escape" {
        ctx.menu.set(None);
        ctx.block.set(None);
        ctx.reprint.set(None);
        return;
    }
    if ctx.block.peek().is_some() || ctx.reprint.peek().is_some() {
        return;
    }
    let Some(sc) = logic::shortcut(key) else {
        return;
    };
    let ids = visible_ids(&ctx);
    let selected = logic::reconcile_selection(&ids, ctx.selected.peek().as_deref());
    match sc {
        Shortcut::Up => ctx
            .selected
            .set(logic::move_selection(&ids, selected.as_deref(), -1)),
        Shortcut::Down => ctx
            .selected
            .set(logic::move_selection(&ids, selected.as_deref(), 1)),
        Shortcut::Do(a) => {
            let job = selected
                .as_ref()
                .and_then(|id| ctx.jobs.peek().iter().find(|j| &j.job_id == id).cloned());
            if let Some(job) = job {
                if logic::action_allowed(&job.status, a) {
                    run_action(ctx, job, a);
                }
            }
        }
    }
}

/// Ids of the rows on screen in reading order (for the keyboard selection).
fn visible_ids(ctx: &Ctx) -> Vec<String> {
    let jobs = ctx.jobs.peek();
    let failed = ctx.failed.peek();
    let fids = logic::failed_ids(&failed);
    logic::selectable_ids(
        &failed,
        &logic::to_print(&jobs, &fids),
        &logic::printing_now(&jobs, &fids),
        &logic::recent(&jobs, &ctx.recent.peek()),
    )
}

fn dom_safe(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect()
}

#[component]
pub fn MainScreen(config: Signal<Config>, screen: Signal<Screen>) -> Element {
    let toasts = use_context::<Toasts>();
    let session = use_context::<Session>();
    let mut ctx = Ctx {
        config,
        toasts,
        jobs: use_signal(Vec::new),
        shop: use_signal(|| None),
        shop_status: use_signal(|| "closed".to_string()),
        storage: use_signal(Storage::default),
        server_time: use_signal(String::new),
        connected: use_signal(|| true),
        polled: use_signal(|| false),
        refreshing: use_signal(|| false),
        realtime: use_signal(|| None),
        live: use_signal(|| false),
        fails: use_signal(|| 0),
        last_error: use_signal(String::new),
        revoked: session.revoked,
        summary: use_signal(|| None),
        summary_ok: use_signal(|| true),
        busy: use_signal(HashSet::new),
        held: use_signal(HashSet::new),
        seen: use_signal(HashSet::new),
        fresh: use_signal(HashSet::new),
        loaded: use_signal(|| false),
        offline_since: use_signal(|| None),
        selected: use_signal(|| None),
        menu: use_signal(|| None),
        block: use_signal(|| None),
        reprint: use_signal(|| None),
        attention: use_signal(|| 0),
        recent: use_signal(Vec::new),
        failed: use_signal(Vec::new),
        runner: use_signal(|| false),
        show_today: use_signal(|| false),
        status_menu: use_signal(|| false),
    };
    let window = use_window();

    // The owner pressed "Printed - ready" but the server was never told (app closed or crashed
    // meanwhile): tell it now. Printing alone never marks an order ready.
    use_hook(move || {
        for id in journal::snapshot().pending_sync() {
            log(&format!("replaying ready sync job={id}"));
            spawn_status_retry(ctx.config.peek().clone(), id);
        }
    });

    // Server-side housekeeping for this shop (expiry, purge, storage check): quiet, never blocks the UI.
    use_hook(move || {
        let Some(guard) = MaintenanceGuard::acquire() else {
            return;
        };
        spawn(async move {
            let _guard = guard; // released when the screen goes away or the loop ends
            let mut first = true;
            loop {
                tokio::time::sleep(logic::maintenance_delay(first)).await;
                first = false;
                let api = api_for(&ctx.config.peek().clone());
                match api.run_maintenance().await {
                    Ok(m) => log(&format!(
                        "maintenance: ok retried={} expired={} purged={} storageChecked={}",
                        m.retried, m.expired, m.purged, m.storage_checked
                    )),
                    Err(e) if e.is_unauthorized() => {
                        log("maintenance: key rejected; stopping");
                        return;
                    }
                    Err(e) => {
                        // Network errors already reset the client pool inside the API layer.
                        log(&format!("maintenance: failed: {e}"));
                    }
                }
            }
        });
    });

    let poll = use_coroutine(move |mut rx: UnboundedReceiver<()>| async move {
        let bell = Doorbell::spawn();
        let mut joined = bell.joined_watch();
        let mut failures = 0u32;
        loop {
            if refresh(ctx).await {
                failures = 0;
            } else {
                failures = failures.saturating_add(1);
                log(&format!(
                    "poll failed (#{failures}): {}; next in {}s",
                    ctx.last_error.peek(),
                    logic::poll_delay(failures).as_secs()
                ));
            }
            // Key rejected: stop hammering the server; the root shows the reconnect card.
            if *ctx.revoked.peek() {
                break;
            }
            // (Re)point the doorbell if the server's realtime config changed; no-op otherwise.
            let rt = ctx.realtime.peek().clone();
            bell.set_config(rt.clone());
            // Sleep until the next poll, a doorbell ring (debounced), or a "retry now" /
            // window-wake request. A joined/not-joined flip only changes the interval.
            let started = tokio::time::Instant::now();
            loop {
                let is_joined = *joined.borrow_and_update();
                if *ctx.live.peek() != is_joined {
                    ctx.live.set(is_joined);
                }
                let wake = started + logic::poll_interval(failures, rt.is_some(), is_joined);
                tokio::select! {
                    _ = tokio::time::sleep_until(wake) => break,
                    _ = bell.rang() => {
                        tokio::time::sleep(Duration::from_millis(300)).await;
                        bell.drain_ring();
                        break;
                    }
                    _ = joined.changed() => {}
                    _ = rx.next() => { failures = 0; break; }
                }
            }
        }
    });

    // Waking up (PC sleep, Wi-Fi change): connections are probably dead, so start clean and
    // poll right away when the window regains focus after being away for a while.
    let unfocused_at = use_hook(|| std::rc::Rc::new(std::cell::Cell::new(None::<Instant>)));
    use_wry_event_handler(move |event, _| {
        if let Event::WindowEvent {
            event: WindowEvent::Focused(focused),
            ..
        } = event
        {
            if !*focused {
                unfocused_at.set(Some(Instant::now()));
            } else if let Some(t) = unfocused_at.take() {
                if t.elapsed() > Duration::from_secs(60) {
                    reset_client();
                    poll.send(());
                }
            }
        }
    });

    // Window title badge "(2) Printbox".
    let jobs_now = ctx.jobs.read().clone();
    let counts = logic::counts(&jobs_now);
    let w = window.clone();
    use_effect(use_reactive!(|counts| {
        w.set_title(&logic::window_title(counts.waiting));
    }));
    let w = window.clone();
    use_drop(move || w.set_title(crate::config::APP_NAME));
    // Taskbar flash on a new order (only visible when the window is not focused).
    let w = window.clone();
    use_effect(move || {
        if *ctx.attention.read() > 0 {
            w.request_user_attention(Some(UserAttentionType::Informational));
        }
    });

    // Retry button on an error toast.
    use_effect(move || {
        let req = toasts.retry.read().clone();
        if let Some(req) = req {
            let mut t = toasts;
            t.retry.set(None);
            let job = ctx
                .jobs
                .peek()
                .iter()
                .find(|j| j.job_id == req.job_id)
                .cloned();
            if let Some(job) = job {
                run_action(ctx, job, req.action);
            }
        }
    });

    // Keyboard shortcuts via a document-level listener (independent of which element has focus).
    use_future(move || async move {
        let mut ev = document::eval(KEY_LISTENER_JS);
        while let Ok(key) = ev.recv::<String>().await {
            handle_key(ctx, &key);
        }
    });
    use_drop(|| {
        let _ = document::eval("if (window.__pbkey) { document.removeEventListener('keydown', window.__pbkey, true); document.removeEventListener('keyup', window.__pbkeyup, true); window.__pbkey = null; }");
    });

    let status = ctx.shop_status.read().clone();
    let banner = logic::storage_banner(&ctx.storage.read());
    let (status_label, status_tone) = logic::status_button(&status, banner.is_some());
    let shop_name = ctx
        .shop
        .read()
        .as_ref()
        .map(|s| s.name.clone())
        .unwrap_or_else(|| "Your shop".to_string());

    let set_shop_status = move |new: &'static str| {
        let mut ctx = ctx;
        ctx.status_menu.set(false);
        spawn(async move {
            let api = api_for(&ctx.config.read());
            let patch = PatchShop {
                status: Some(new.into()),
                ..Default::default()
            };
            match api.patch_shop(&patch).await {
                Ok(s) => {
                    ctx.shop_status.set(s.status.clone());
                    ctx.shop.set(Some(s));
                }
                Err(e) => ctx.toasts.error(fail(ctx.revoked, e), None),
            }
        });
    };

    let open_poster = move |_| {
        let (server, poster) = {
            let cfg = ctx.config.peek();
            let url = ctx
                .shop
                .peek()
                .as_ref()
                .map(|s| s.poster_url.clone())
                .unwrap_or_default();
            (cfg.server_url.clone(), url)
        };
        let (_, poster) = activation::site_links("", &poster, &server);
        open_link(ctx.toasts, poster);
    };

    let toggle_auto = move |_| {
        let mut cfg = ctx.config.peek().clone();
        cfg.auto_print = !cfg.auto_print;
        let _ = cfg.save();
        let on = cfg.auto_print;
        let mut c = ctx.config;
        c.set(cfg);
        ctx.toasts.info(if on {
            "Auto print on. New orders print by themselves."
        } else {
            "Auto print off. Orders wait until you press Print."
        });
    };

    // The three lists. A failed order is shown only in the failed section until dismissed.
    let failed_list = ctx.failed.read().clone();
    let failed_set = logic::failed_ids(&failed_list);
    let to_print = logic::to_print(&jobs_now, &failed_set);
    let printing = logic::printing_now(&jobs_now, &failed_set);
    let recent = logic::recent(&jobs_now, &ctx.recent.read());
    let ids = logic::selectable_ids(&failed_list, &to_print, &printing, &recent);
    let selected = logic::reconcile_selection(&ids, ctx.selected.read().as_deref());

    // Print all / auto print eligibility (needs the journal: an order this device already
    // printed is never offered for bulk printing).
    let auto_on = config.read().auto_print;
    let runner = *ctx.runner.read();
    let batch: Vec<String> = {
        let held = ctx.held.read().clone();
        let busy = ctx.busy.read().clone();
        let journal = journal::snapshot();
        let st = logic::BatchState {
            failed: &failed_set,
            held: &held,
            busy: &busy,
            journal: &journal,
        };
        logic::batch_candidates(&to_print, &st)
            .into_iter()
            .map(|j| j.job_id)
            .collect()
    };

    // Auto print: whenever the queue, the toggle or the failed list changes, take the next
    // eligible order. One run at a time; it pauses while a failed order needs the owner.
    {
        let has_batch = !batch.is_empty();
        let paused = !failed_list.is_empty();
        let connected_now = *ctx.connected.read();
        let loaded = *ctx.loaded.read();
        use_effect(use_reactive!(|auto_on,
                                  has_batch,
                                  paused,
                                  runner,
                                  connected_now,
                                  loaded| {
            if auto_on && has_batch && !paused && !runner && connected_now && loaded {
                start_runner(ctx, None);
            }
        }));
    }

    // Keep the selected row in view.
    let sel_for_scroll = selected.clone();
    use_effect(use_reactive!(|sel_for_scroll| {
        if let Some(id) = sel_for_scroll {
            let js = format!(
                "document.getElementById('job-{}')?.scrollIntoView({{block:'nearest'}})",
                dom_safe(&id)
            );
            let _ = document::eval(&js);
        }
    }));

    // Make sure an opened "..." menu is fully visible, even on the last row.
    use_effect(move || {
        if let Some(id) = ctx.menu.read().clone() {
            let js = format!(
                "setTimeout(() => document.getElementById('menu-{}')?.scrollIntoView({{block:'nearest'}}), 30)",
                dom_safe(&id)
            );
            let _ = document::eval(&js);
        }
    });

    let summary = *ctx.summary.read();
    let today_shown = *ctx.show_today.read();
    let today_text = logic::today_label(summary.as_ref(), today_shown);
    let connected = *ctx.connected.read();
    let live = *ctx.live.read();
    let pill = logic::conn_pill(*ctx.polled.read(), connected, live);
    let conn_title = if *ctx.fails.read() >= 3 {
        format!("Retry now. Last error: {}", ctx.last_error.read())
    } else {
        "Retry now".to_string()
    };
    let queue_view = logic::queue_view(
        *ctx.loaded.read(),
        *ctx.fails.read(),
        *ctx.refreshing.read(),
    );
    let block_job = ctx.block.read().clone();
    let reprint_job = ctx.reprint.read().clone();
    let any_menu = ctx.menu.read().is_some() || *ctx.status_menu.read();
    let status_menu = *ctx.status_menu.read();
    let print_all_label = format!("Print all {}", batch.len());
    let batch_for_click = batch.clone();

    rsx! {
        div {
            class: "main",
            header { class: "topbar",
                div { class: "shopname",
                    span { class: "shoplogo", "aria-hidden": "true", dangerous_inner_html: PRINTER_ICON }
                    h1 { "{shop_name}" }
                }
                div { class: "topmid",
                    if pill == Pill::Connecting {
                        span { class: "conn ok",
                            i {}
                            "Connecting\u{2026}"
                        }
                    } else if matches!(pill, Pill::Live | Pill::Connected) {
                        span { class: "conn ok",
                            i {}
                            if pill == Pill::Live { "Live" } else { "Connected" }
                        }
                    } else {
                        button {
                            class: "conn bad",
                            title: "{conn_title}",
                            "aria-label": "Reconnecting. Retry now",
                            onclick: move |_| {
                                reset_client();
                                poll.send(());
                            },
                            i {}
                            "Reconnecting\u{2026}"
                            span { class: "retry", "Retry now" }
                        }
                    }
                }
                div { class: "topright",
                    button {
                        class: "chip-btn",
                        "aria-label": "Show or hide today's total",
                        "aria-pressed": "{today_shown}",
                        onclick: move |_| {
                            let v = *ctx.show_today.peek();
                            ctx.show_today.set(!v);
                        },
                        span { "Today" }
                        strong { class: "today-val", "{today_text}" }
                    }
                    div { class: "autobox",
                        span { id: "auto-label", "Auto print" }
                        button {
                            class: if auto_on { "tgl on" } else { "tgl" },
                            role: "switch",
                            "aria-checked": "{auto_on}",
                            "aria-labelledby": "auto-label",
                            onclick: toggle_auto,
                            span { class: "knob" }
                        }
                    }
                    div { class: "statuswrap",
                        button {
                            class: "chip-btn status",
                            "aria-haspopup": "true",
                            "aria-expanded": "{status_menu}",
                            onclick: move |e| {
                                e.stop_propagation();
                                let v = *ctx.status_menu.peek();
                                ctx.menu.set(None);
                                ctx.status_menu.set(!v);
                            },
                            i { class: "sdot {status_tone}" }
                            span { "{status_label}" }
                            span { class: "chev", dangerous_inner_html: CHEVRON_ICON }
                        }
                        if status_menu {
                            div { class: "menu statusmenu", role: "menu",
                                for (value, label) in logic::STATUS_OPTIONS {
                                    button {
                                        key: "{value}",
                                        class: if status == value { "mitem on" } else { "mitem" },
                                        role: "menuitem",
                                        onclick: move |_| set_shop_status(value),
                                        "{label}"
                                    }
                                }
                            }
                        }
                    }
                    button { class: "chip-btn", "aria-label": "QR poster", onclick: open_poster,
                        span { class: "bi", dangerous_inner_html: POSTER_ICON }
                        "QR poster"
                    }
                    button {
                        class: "chip-btn iconly",
                        title: "Settings",
                        "aria-label": "Settings",
                        onclick: move |_| screen.set(Screen::Settings),
                        span { class: "bi", dangerous_inner_html: GEAR_ICON }
                    }
                }
            }
            if let Some(b) = banner.clone() {
                div { class: "storage-banner", role: "alert",
                    span { class: "bi", dangerous_inner_html: WARN_ICON }
                    span { class: "msg", "{b.text}" }
                    if let Some(url) = b.fix_url.clone() {
                        button {
                            class: "btn warn-btn",
                            onclick: move |_| open_link(ctx.toasts, url.clone()),
                            "Fix now"
                        }
                    }
                }
            }
            div { class: "content",
                if let Some(t) = logic::status_banner(&status) {
                    div { class: "note-banner", role: "status", "{t}" }
                }
                if queue_view == QueueView::Skeleton {
                    div { class: "cols2",
                        div { class: "panel", div { class: "row skeleton", span { class: "sk a" } span { class: "sk b" } span { class: "sk c" } } }
                        div { class: "panel", div { class: "row skeleton", span { class: "sk a" } span { class: "sk b" } span { class: "sk c" } } }
                    }
                } else if queue_view == QueueView::Error {
                    div { class: "empty", role: "alert",
                        h2 { "Can't reach Printbox right now" }
                        p { "Your orders will show up as soon as the connection is back." }
                        button {
                            class: "btn primary lg",
                            onclick: move |_| {
                                reset_client();
                                poll.send(());
                            },
                            "Retry"
                        }
                    }
                } else {
                    if !failed_list.is_empty() {
                        section { class: "failed", "aria-label": "Failed orders",
                            div { class: "failed-head",
                                span { class: "bi", dangerous_inner_html: WARN_ICON }
                                "{failed_list.len()} failed \u{2014} needs you"
                            }
                            for f in failed_list.iter() {
                                FailedRow {
                                    key: "{f.job.job_id}",
                                    entry: f.clone(),
                                    ctx,
                                    selected: selected.as_deref() == Some(f.job.job_id.as_str()),
                                }
                            }
                        }
                    }
                    div { class: "cols2",
                        section { class: "panel wide", "aria-label": "To print",
                            div { class: "panel-head",
                                div { class: "phtitle",
                                    h2 { "To print" }
                                    span { class: "pcount", "{to_print.len()}" }
                                    if auto_on && failed_list.is_empty() {
                                        span { class: "autonote", "Auto print is on" }
                                    } else if auto_on {
                                        span { class: "autonote paused", "Auto print is paused until failed orders are handled" }
                                    }
                                }
                                if !batch.is_empty() && !auto_on {
                                    div { class: "printall",
                                        span { class: "except", "except with special ones" }
                                        button {
                                            class: "btn primary big",
                                            disabled: runner,
                                            onclick: move |_| start_runner(ctx, Some(batch_for_click.clone())),
                                            if runner { Spinner {} } else { span { class: "bi", dangerous_inner_html: PRINTER_ICON } }
                                            "{print_all_label}"
                                        }
                                    }
                                }
                            }
                            if to_print.is_empty() {
                                div { class: "panel-empty", "Nothing waiting. New orders show up here." }
                            }
                            for job in to_print.iter() {
                                QueueRow {
                                    key: "{job.job_id}",
                                    job: job.clone(),
                                    ctx,
                                    selected: selected.as_deref() == Some(job.job_id.as_str()),
                                }
                            }
                        }
                        section { class: "panel", "aria-label": "Printing now",
                            div { class: "panel-head",
                                div { class: "phtitle",
                                    h2 { "Printing now" }
                                    span { class: "pcount", "{printing.len()}" }
                                }
                            }
                            if printing.is_empty() {
                                div { class: "panel-empty", "Printer is idle." }
                            }
                            for job in printing.iter() {
                                PrintingRow {
                                    key: "{job.job_id}",
                                    job: job.clone(),
                                    ctx,
                                    selected: selected.as_deref() == Some(job.job_id.as_str()),
                                }
                            }
                        }
                    }
                    section { class: "panel", "aria-label": "Recent orders",
                        div { class: "panel-head",
                            div { class: "phtitle",
                                h2 { "Recent" }
                                span { class: "plabel", "last 10" }
                            }
                        }
                        if recent.is_empty() {
                            div { class: "panel-empty", "Finished orders show up here." }
                        }
                        for job in recent.iter() {
                            RecentRow {
                                key: "{job.job_id}",
                                job: job.clone(),
                                ctx,
                                selected: selected.as_deref() == Some(job.job_id.as_str()),
                            }
                        }
                    }
                    div { class: "keys",
                        kbd { "P" } " print  "
                        kbd { "R" } " printed \u{2014} ready  "
                        kbd { "D" } " hand over  "
                        kbd { "\u{2191}" } kbd { "\u{2193}" } " select  "
                        kbd { "Space" } " preview"
                    }
                }
            }
            if any_menu {
                div {
                    class: "backdrop clear",
                    onclick: move |_| {
                        ctx.menu.set(None);
                        ctx.status_menu.set(false);
                    },
                }
            }
            if let Some(job) = block_job {
                BlockDialog { job, ctx }
            }
            if let Some(job) = reprint_job {
                ReprintDialog { job, ctx }
            }
        }
    }
}

#[component]
fn BlockDialog(job: Job, ctx: Ctx) -> Element {
    let token = tok(&job);
    let job_run = job.clone();
    rsx! {
        div { class: "backdrop", onclick: move |_| ctx.block.set(None),
            div { class: "dialog", role: "alertdialog", onclick: move |e| e.stop_propagation(),
                h2 { "Block {token}?" }
                p { "{job.student_name}'s order will be cancelled and its files deleted. This can't be undone." }
                div { class: "dlg-actions",
                    button { class: "btn", onclick: move |_| ctx.block.set(None), "Keep order" }
                    button {
                        class: "btn danger-solid",
                        onclick: move |_| {
                            let mut b = ctx.block;
                            b.set(None);
                            run_action(ctx, job_run.clone(), Action::Block);
                        },
                        "Block and delete"
                    }
                }
            }
        }
    }
}

/// Confirmed reprint. A job the server still holds as "printing" is released back to
/// "uploaded" first, so the normal claim cannot be refused with a 409.
fn confirm_reprint(ctx: Ctx, job: Job) {
    if !journal::needs_release_before_reprint(&job.status) {
        run_action_now(ctx, job, Action::Print);
        return;
    }
    let guard = BusyGuard::new(ctx.busy, job.job_id.clone());
    spawn(async move {
        let _guard = guard;
        let api = api_for(&ctx.config.read());
        let r = tokio::time::timeout(
            Duration::from_secs(15),
            api.set_status(&job.job_id, "uploaded"),
        )
        .await;
        match r {
            Ok(Ok(_)) => {
                drop(_guard);
                let mut j = job;
                j.status = "uploaded".into();
                run_action_now(ctx, j, Action::Print);
                return;
            }
            Ok(Err(ApiError::Server { status: 409, .. })) => ctx.toasts.info(format!(
                "{} changed on another device. Showing the latest state.",
                tok(&job)
            )),
            Ok(Err(e)) => ctx.toasts.error(fail(ctx.revoked, e), None),
            Err(_) => {
                reset_client();
                ctx.toasts.error(
                    "Cannot reach the server (timed out). Check the internet connection.",
                    None,
                );
            }
        }
        log(&format!("reprint release failed job={}", job.job_id));
        drop(_guard);
        if tokio::time::timeout(Duration::from_secs(20), refresh(ctx))
            .await
            .is_err()
        {
            reset_client();
        }
    });
}

#[component]
fn ReprintDialog(job: Job, ctx: Ctx) -> Element {
    let token = tok(&job);
    let job_run = job.clone();
    rsx! {
        div { class: "backdrop", onclick: move |_| ctx.reprint.set(None),
            div { class: "dialog", role: "alertdialog", onclick: move |e| e.stop_propagation(),
                h2 { "Print {token} again?" }
                p { "{journal::REPRINT_MESSAGE}" }
                div { class: "dlg-actions",
                    button { class: "btn", onclick: move |_| ctx.reprint.set(None), "Don't print" }
                    button {
                        class: "btn primary",
                        onclick: move |_| {
                            let mut r = ctx.reprint;
                            r.set(None);
                            journal::update(|j| j.remove(&job_run.job_id));
                            confirm_reprint(ctx, job_run.clone());
                        },
                        "Print again"
                    }
                }
            }
        }
    }
}

/// Shared "..." menu of a row: Preview, Print again (once printed), Block.
#[component]
fn RowMenu(job: Job, ctx: Ctx) -> Element {
    let id = job.job_id.clone();
    let menu_here = ctx.menu.read().as_deref() == Some(id.as_str());
    let j = job.clone();
    rsx! {
        div { class: "more",
            button {
                class: "btn icon dots",
                "aria-label": "More actions",
                onclick: {
                    let id = id.clone();
                    move |e| {
                        e.stop_propagation();
                        ctx.selected.set(Some(id.clone()));
                        let mut sm = ctx.status_menu;
                        sm.set(false);
                        let open = ctx.menu.peek().as_deref() == Some(id.as_str());
                        ctx.menu.set(if open { None } else { Some(id.clone()) });
                    }
                },
                "\u{22EF}"
            }
            if menu_here {
                div { class: "menu", id: "menu-{dom_safe(&id)}", onclick: move |e| e.stop_propagation(),
                    for a in logic::menu_actions(&job.status) {
                        if a == Action::Block {
                            div { class: "msep" }
                            button {
                                class: "mitem danger",
                                onclick: {
                                    let j = j.clone();
                                    move |_| {
                                        ctx.menu.set(None);
                                        ctx.block.set(Some(j.clone()));
                                    }
                                },
                                "{logic::menu_label(a)}"
                            }
                        } else {
                            button {
                                key: "{logic::menu_label(a)}",
                                class: "mitem",
                                onclick: {
                                    let j = j.clone();
                                    move |_| run_action(ctx, j.clone(), a)
                                },
                                "{logic::menu_label(a)}"
                            }
                        }
                    }
                }
            }
        }
    }
}

/// Price (bold) with the payment line under it. Money stays visible on every row.
#[component]
fn Money(job: Job) -> Element {
    let price = format_rupees(job.price_p);
    let pay = logic::payment_label(&job);
    rsx! {
        div { class: "money",
            span { class: "price", "{price}" }
            if let Some((text, paid)) = pay {
                span { class: if paid { "pay paid" } else { "pay" }, "{text}" }
            }
        }
    }
}

/// Per-file lines: name, pages, selected page range.
#[component]
fn FileLines(job: Job) -> Element {
    rsx! {
        for f in job.files.iter() {
            div { key: "{f.file_id}", class: "fline",
                span { class: "fname", "{f.name}" }
                span { class: "fmeta", "\u{00B7} {logic::pages_label(f.pages)}" }
                if let Some(r) = logic::range_label(f) {
                    span { class: "range", "{r}" }
                }
            }
        }
    }
}

fn row_class(base: &str, selected: bool, fresh: bool, menu_here: bool) -> String {
    format!(
        "{base}{}{}{}",
        if selected { " sel" } else { "" },
        if fresh { " fresh" } else { "" },
        if menu_here { " menu-open" } else { "" }
    )
}

/// A waiting order in "To print".
#[component]
fn QueueRow(job: Job, ctx: Ctx, selected: bool) -> Element {
    let id = job.job_id.clone();
    let busy = ctx.busy.read().contains(&id);
    let fresh = ctx.fresh.read().contains(&id);
    let held = ctx.held.read().contains(&id);
    let menu_here = ctx.menu.read().as_deref() == Some(id.as_str());
    let token = job.token.clone().unwrap_or_else(|| "-".into());
    let age = logic::relative_age_short(job.submitted_at.as_deref(), &ctx.server_time.read());
    let note = logic::note_of(&job).map(str::to_string);
    let spec = logic::spec_line(&job);
    let msgs = if job.page_mismatch || held {
        let m = logic::mismatch_messages(&job);
        if m.is_empty() {
            vec![GENERIC_MISMATCH.to_string()]
        } else {
            m
        }
    } else {
        Vec::new()
    };
    let class = row_class("row qrow", selected, fresh, menu_here);
    let j = job.clone();
    rsx! {
        div {
            id: "job-{dom_safe(&id)}",
            class: "{class}",
            onclick: {
                let id = id.clone();
                move |_| ctx.selected.set(Some(id.clone()))
            },
            div { class: "token", "{token}" }
            div { class: "rbody",
                div { class: "who",
                    span { class: "name", "{job.student_name}" }
                    if let Some(a) = age {
                        span { class: "age", "{a}" }
                    }
                }
                FileLines { job: job.clone() }
                div { class: "spec", "{spec}" }
                if let Some(n) = note {
                    div { class: "note", "Note: {n} " span { class: "yourself", "\u{00B7} print this one yourself" } }
                }
                if !msgs.is_empty() {
                    div { class: "callout warn",
                        span { class: "cico", dangerous_inner_html: WARN_ICON }
                        div { class: "ctext",
                            for m in msgs.iter() { div { "{m}" } }
                        }
                        button {
                            class: "btn warn-btn",
                            disabled: busy,
                            onclick: {
                                let j = j.clone();
                                move |_| run_action(ctx, j.clone(), Action::Print)
                            },
                            "Print anyway"
                        }
                    }
                }
            }
            div { class: "rside",
                Money { job: job.clone() }
                div { class: "ractions",
                    button {
                        class: "btn outline big",
                        disabled: busy,
                        onclick: {
                            let j = j.clone();
                            move |_| run_action(ctx, j.clone(), Action::Print)
                        },
                        if busy { Spinner { dark: true } }
                        if busy { "Printing\u{2026}" } else { "Print" }
                    }
                    RowMenu { job: job.clone(), ctx }
                }
            }
        }
    }
}

/// An order the printer has (or is about to have) in "Printing now".
#[component]
fn PrintingRow(job: Job, ctx: Ctx, selected: bool) -> Element {
    let id = job.job_id.clone();
    let busy = ctx.busy.read().contains(&id);
    let menu_here = ctx.menu.read().as_deref() == Some(id.as_str());
    let token = job.token.clone().unwrap_or_else(|| "-".into());
    let spec = logic::spec_line(&job);
    let class = row_class("row prow", selected, false, menu_here);
    let j = job.clone();
    rsx! {
        div {
            id: "job-{dom_safe(&id)}",
            class: "{class}",
            onclick: {
                let id = id.clone();
                move |_| ctx.selected.set(Some(id.clone()))
            },
            div { class: "phead",
                div { class: "token", "{token}" }
                div { class: "rbody",
                    div { class: "who", span { class: "name", "{job.student_name}" } }
                    FileLines { job: job.clone() }
                    div { class: "spec", "{spec}" }
                }
                Money { job: job.clone() }
            }
            div { class: "bar", "aria-hidden": "true", i {} }
            div { class: "pactions",
                button {
                    class: "btn dark big grow",
                    disabled: busy,
                    onclick: {
                        let j = j.clone();
                        move |_| run_action(ctx, j.clone(), Action::Ready)
                    },
                    if busy { Spinner {} }
                    if busy { "Working\u{2026}" } else { "Printed \u{2014} ready" }
                }
                button {
                    class: "btn problem big",
                    disabled: busy,
                    onclick: {
                        let j = j.clone();
                        move |_| run_action(ctx, j.clone(), Action::Problem)
                    },
                    "Problem"
                }
                RowMenu { job: job.clone(), ctx }
            }
        }
    }
}

/// A print that failed in this session, in the "failed - needs you" section.
#[component]
fn FailedRow(entry: Failed, ctx: Ctx, selected: bool) -> Element {
    let job = entry.job.clone();
    let id = job.job_id.clone();
    let busy = ctx.busy.read().contains(&id);
    let menu_here = ctx.menu.read().as_deref() == Some(id.as_str());
    let token = job.token.clone().unwrap_or_else(|| "-".into());
    let files = logic::file_names(&job);
    let class = row_class("frow", selected, false, menu_here);
    rsx! {
        div {
            id: "job-{dom_safe(&id)}",
            class: "{class}",
            onclick: {
                let id = id.clone();
                move |_| ctx.selected.set(Some(id.clone()))
            },
            div { class: "token small", "{token}" }
            div { class: "rbody",
                div { class: "who",
                    span { class: "name", "{job.student_name}" }
                    span { class: "fmeta", "\u{00B7} {files}" }
                }
                div { class: "reason", "{entry.reason}" }
            }
            Money { job: job.clone() }
            div { class: "ractions",
                button {
                    class: "btn dark",
                    disabled: busy,
                    onclick: {
                        let job = job.clone();
                        move |_| run_action(ctx, job.clone(), Action::Print)
                    },
                    if busy { Spinner {} }
                    if busy { "Printing\u{2026}" } else { "Try again" }
                }
                button {
                    class: "btn dismiss",
                    onclick: {
                        let id = id.clone();
                        move |_| {
                            let mut f = ctx.failed;
                            logic::failed_dismiss(&mut f.write(), &id);
                        }
                    },
                    "Dismiss"
                }
                RowMenu { job: job.clone(), ctx }
            }
        }
    }
}

/// A ready (Hand over) or finished (Collected) order in "Recent".
#[component]
fn RecentRow(job: Job, ctx: Ctx, selected: bool) -> Element {
    let id = job.job_id.clone();
    let busy = ctx.busy.read().contains(&id);
    let menu_here = ctx.menu.read().as_deref() == Some(id.as_str());
    let token = job.token.clone().unwrap_or_else(|| "-".into());
    let ready = job.status == "ready";
    let when = logic::recent_when(&job, &ctx.server_time.read());
    let line = format!(
        "{} \u{00B7} {}",
        logic::file_names(&job),
        logic::spec_line(&job)
    );
    let class = row_class(
        if ready { "row rrow ready" } else { "row rrow" },
        selected,
        false,
        menu_here,
    );
    let j = job.clone();
    rsx! {
        div {
            id: "job-{dom_safe(&id)}",
            class: "{class}",
            onclick: {
                let id = id.clone();
                move |_| ctx.selected.set(Some(id.clone()))
            },
            div { class: "token small", "{token}" }
            div { class: "rname", "{job.student_name}" }
            div { class: "rfile", "{line}" }
            Money { job: job.clone() }
            div { class: "rwhen", "{when}" }
            div { class: "ract",
                if ready {
                    button {
                        class: "btn green",
                        disabled: busy,
                        onclick: {
                            let j = j.clone();
                            move |_| run_action(ctx, j.clone(), Action::Done)
                        },
                        if busy { Spinner {} }
                        if busy { "Working\u{2026}" } else { "Hand over" }
                    }
                    RowMenu { job: job.clone(), ctx }
                } else {
                    span { class: "collected", "Collected" }
                }
            }
        }
    }
}
