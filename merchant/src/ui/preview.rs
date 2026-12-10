//! Dev-only UI preview harness (`--features preview`): renders each app screen with realistic
//! fixture data to a static HTML document via SSR, so it can be screenshotted in headless
//! Chromium without running the app. See `just ui-shots`.
//!
//! Nothing here runs I/O: the VirtualDom is built once (`rebuild_in_place`) and rendered; spawned
//! tasks and effects are never polled. Screens that load data in production (wizard printer list,
//! settings shop, wizard shop) read it from the [`Fixture`] context instead.

use super::main_screen::{MainPreview, PreviewState};
use super::toast::{RetryReq, ToastHost, Toasts};
use super::{settings, wizard, Disconnected, Screen, Session, CSS};
use crate::api::{Job, ShopInfo, Storage, Summary};
use crate::config::Config;
use crate::logic::{Action, Failed};
use dioxus::prelude::*;
use serde_json::json;

/// Data the real screens would fetch (shop, printers) plus start-state overrides; provided as
/// context by the preview root and read via `try_use_context` in preview builds only.
#[derive(Clone, PartialEq)]
pub struct Fixture {
    pub shop: ShopInfo,
    pub printers: Vec<String>,
    /// 0-based wizard step to open on.
    pub wizard_step: usize,
    /// Open the log out confirmation (Settings).
    pub logout_open: bool,
}

#[derive(Clone, PartialEq)]
pub struct Scenario {
    pub config: Config,
    pub fixture: Fixture,
    pub main: PreviewState,
    pub screen: Screen,
    pub revoked: bool,
    /// `(kind, text)` with kind `ok | info | err`.
    pub toasts: Vec<(&'static str, String)>,
}

const SERVER_TIME: &str = "2026-12-10T10:30:00.000Z";

fn file(
    id: &str,
    name: &str,
    pages: u32,
    range: Option<&str>,
    selected: u32,
    actual: Option<u32>,
) -> serde_json::Value {
    json!({
        "fileId": id, "name": name, "pages": pages, "pageRange": range,
        "normalizedRange": range.map(String::from).unwrap_or_else(|| format!("1-{pages}")),
        "selectedPages": selected, "actualPages": actual,
    })
}

struct J<'a> {
    id: &'a str,
    token: &'a str,
    name: &'a str,
    note: Option<&'a str>,
    copies: u32,
    color: bool,
    duplex: bool,
    price_p: i64,
    status: &'a str,
    mismatch: bool,
    submitted: &'a str,
    done: Option<&'a str>,
    pay: (&'a str, &'a str),
    files: Vec<serde_json::Value>,
}

fn job(j: J) -> Job {
    serde_json::from_value(json!({
        "jobId": j.id, "token": j.token, "studentName": j.name, "message": j.note,
        "copies": j.copies, "color": j.color, "duplex": j.duplex, "priceP": j.price_p,
        "status": j.status, "pageMismatch": j.mismatch, "submittedAt": j.submitted,
        "doneAt": j.done, "payment": { "mode": j.pay.0, "status": j.pay.1 }, "files": j.files,
    }))
    .expect("fixture job")
}

fn shop(status: &str, storage: serde_json::Value) -> ShopInfo {
    serde_json::from_value(json!({
        "shopId": "shop_demo", "name": "Sri Lakshmi Xerox & Prints", "slug": "sri-lakshmi-xerox",
        "publicUrl": "https://printbox.example/s/sri-lakshmi-xerox",
        "prices": { "bwSingleP": 200, "bwDoubleP": 150, "colorSingleP": 1000, "colorDoubleP": 800 },
        "status": status, "storageDriver": "gdrive", "googleConnected": true,
        "dashboardUrl": "https://printbox.example/dashboard",
        "posterUrl": "https://printbox.example/poster/sri-lakshmi-xerox",
        "storage": storage, "realtime": null,
    }))
    .expect("fixture shop")
}

fn ok_storage() -> serde_json::Value {
    json!({ "status": "ok" })
}

fn to_print() -> Vec<Job> {
    vec![
        job(J {
            id: "j-a17",
            token: "A-17",
            name: "Priya",
            note: None,
            copies: 2,
            color: false,
            duplex: true,
            price_p: 7200,
            status: "uploaded",
            mismatch: false,
            submitted: "2026-12-10T10:27:10.000Z",
            done: None,
            pay: ("upi", "paid"),
            files: vec![file(
                "f1",
                "DBMS Unit 3 notes.pdf",
                42,
                Some("1-24"),
                24,
                Some(42),
            )],
        }),
        job(J {
            id: "j-a18",
            token: "A-18",
            name: "Rahul S.",
            note: Some("Staple each set"),
            copies: 3,
            color: false,
            duplex: false,
            price_p: 7200,
            status: "uploaded",
            mismatch: false,
            submitted: "2026-12-10T10:25:40.000Z",
            done: None,
            pay: ("counter", "pending"),
            files: vec![file(
                "f2",
                "Lab record \u{2013} Exp 5.pdf",
                12,
                None,
                12,
                Some(12),
            )],
        }),
        job(J {
            id: "j-a19",
            token: "A-19",
            name: "Ananya",
            note: None,
            copies: 5,
            color: true,
            duplex: false,
            price_p: 15000,
            status: "uploaded",
            mismatch: false,
            submitted: "2026-12-10T10:21:00.000Z",
            done: None,
            pay: ("upi", "paid"),
            files: vec![
                file("f3", "Resume_final_v3.pdf", 2, None, 2, Some(2)),
                file("f4", "Cover letter.pdf", 1, None, 1, Some(1)),
            ],
        }),
        job(J {
            id: "j-a20",
            token: "A-20",
            name: "Mohammed Irfan",
            note: Some("Urgent \u{2013} exam at 2"),
            copies: 1,
            color: false,
            duplex: true,
            price_p: 2700,
            status: "uploaded",
            mismatch: true,
            submitted: "2026-12-10T10:18:30.000Z",
            done: None,
            pay: ("counter", "pending"),
            files: vec![file("f5", "Assignment-2.pdf", 18, None, 18, Some(24))],
        }),
        job(J {
            id: "j-a21",
            token: "A-21",
            name: "Karthik",
            note: None,
            copies: 1,
            color: false,
            duplex: true,
            price_p: 1350,
            status: "uploaded",
            mismatch: false,
            submitted: "2026-12-10T10:29:20.000Z",
            done: None,
            pay: ("upi", "pending"),
            files: vec![file(
                "f6",
                "DBMS Unit 3 notes.pdf",
                42,
                Some("5-12,20"),
                9,
                Some(42),
            )],
        }),
    ]
}

fn printing() -> Job {
    job(J {
        id: "j-a15",
        token: "A-15",
        name: "Divya",
        note: None,
        copies: 2,
        color: false,
        duplex: true,
        price_p: 3600,
        status: "printing",
        mismatch: false,
        submitted: "2026-12-10T10:14:00.000Z",
        done: None,
        pay: ("upi", "paid"),
        files: vec![file(
            "f7",
            "Lab record \u{2013} Exp 5.pdf",
            12,
            None,
            12,
            Some(12),
        )],
    })
}

fn failed() -> Failed {
    Failed {
        job: job(J {
            id: "j-a13",
            token: "A-13",
            name: "Vikram",
            note: Some("Spiral bind"),
            copies: 1,
            color: false,
            duplex: false,
            price_p: 400,
            status: "uploaded",
            mismatch: false,
            submitted: "2026-12-10T10:09:00.000Z",
            done: None,
            pay: ("counter", "pending"),
            files: vec![file("f8", "Resume_final_v3.pdf", 2, None, 2, Some(2))],
        }),
        reason: "The printer is not responding \u{2014} check it is on and has paper".into(),
    }
}

fn ready_jobs() -> Vec<Job> {
    vec![
        job(J {
            id: "j-a12",
            token: "A-12",
            name: "Sana",
            note: None,
            copies: 1,
            color: false,
            duplex: true,
            price_p: 1800,
            status: "ready",
            mismatch: false,
            submitted: "2026-12-10T10:05:00.000Z",
            done: None,
            pay: ("upi", "paid"),
            files: vec![file("f9", "Assignment-2.pdf", 24, None, 24, Some(24))],
        }),
        job(J {
            id: "j-a11",
            token: "A-11",
            name: "Arjun",
            note: None,
            copies: 4,
            color: false,
            duplex: false,
            price_p: 4800,
            status: "ready",
            mismatch: false,
            submitted: "2026-12-10T09:58:00.000Z",
            done: None,
            pay: ("counter", "pending"),
            files: vec![file(
                "f10",
                "Lab record \u{2013} Exp 5.pdf",
                6,
                None,
                6,
                Some(6),
            )],
        }),
    ]
}

fn done_jobs() -> Vec<Job> {
    let d = |id: &str, tok: &str, name: &str, f: &str, pages: u32, price: i64, at: &str| {
        job(J {
            id,
            token: tok,
            name,
            note: None,
            copies: 1,
            color: false,
            duplex: true,
            price_p: price,
            status: "done",
            mismatch: false,
            submitted: "2026-12-10T08:00:00.000Z",
            done: Some(at),
            pay: ("upi", "paid"),
            files: vec![file(
                &format!("fd-{id}"),
                f,
                pages,
                None,
                pages,
                Some(pages),
            )],
        })
    };
    vec![
        d(
            "j-a10",
            "A-10",
            "Meera",
            "DBMS Unit 3 notes.pdf",
            42,
            3150,
            "2026-12-10T09:40:00.000Z",
        ),
        d(
            "j-a9",
            "A-9",
            "Naveen",
            "Assignment-2.pdf",
            18,
            1350,
            "2026-12-10T09:22:00.000Z",
        ),
        d(
            "j-a8",
            "A-8",
            "Lakshmi",
            "Resume_final_v3.pdf",
            2,
            400,
            "2026-12-10T09:05:00.000Z",
        ),
        d(
            "j-a7",
            "A-7",
            "Priya",
            "Lab record \u{2013} Exp 5.pdf",
            12,
            900,
            "2026-12-10T08:31:00.000Z",
        ),
    ]
}

fn main_busy_state() -> PreviewState {
    let mut jobs = to_print();
    jobs.push(printing());
    jobs.extend(ready_jobs());
    PreviewState {
        jobs,
        recent: done_jobs(),
        failed: vec![failed()],
        shop: Some(shop("open", ok_storage())),
        shop_status: "open".into(),
        storage: Storage::default(),
        server_time: SERVER_TIME.into(),
        connected: true,
        live: true,
        summary: Some(Summary {
            today_done_count: 14,
            today_earnings_p: 28450,
        }),
        show_today: true,
        ..Default::default()
    }
}

fn config() -> Config {
    Config {
        api_key: "pq_preview".into(),
        printer_name: "HP LaserJet Pro M404dn".into(),
        setup_done: true,
        ..Config::default()
    }
}

fn fixture() -> Fixture {
    Fixture {
        shop: shop("open", ok_storage()),
        printers: vec![
            "HP LaserJet Pro M404dn".into(),
            "Canon iR2006N".into(),
            "Microsoft Print to PDF".into(),
        ],
        wizard_step: 0,
        logout_open: false,
    }
}

fn base(main: PreviewState) -> Scenario {
    Scenario {
        config: config(),
        fixture: fixture(),
        main,
        screen: Screen::Queue,
        revoked: false,
        toasts: vec![],
    }
}

fn wizard_at(step: usize) -> Scenario {
    let mut sc = base(PreviewState::default());
    sc.config = Config {
        api_key: String::new(),
        printer_name: String::new(),
        setup_done: false,
        ..Config::default()
    };
    if step > 0 {
        sc.config.api_key = "pq_preview".into();
        sc.config.printer_name = "HP LaserJet Pro M404dn".into();
    }
    sc.fixture.wizard_step = step;
    sc
}

/// Every scenario, in output order: `(file stem, scenario)`.
pub fn scenarios() -> Vec<(&'static str, Scenario)> {
    let busy = main_busy_state();
    let mut out: Vec<(&'static str, Scenario)> = Vec::new();

    out.push(("main-busy", base(busy.clone())));

    let mut s = busy.clone();
    s.selected = Some("j-a18".into());
    s.menu = Some("j-a18".into());
    out.push(("main-busy-selected-menu", base(s)));

    // An order with a note and a page mismatch selected, no menu open.
    let mut s = busy.clone();
    s.selected = Some("j-a20".into());
    out.push(("main-selected", base(s)));

    // Only printing rows (nothing waiting, nothing finished).
    let mut s = busy.clone();
    s.jobs = vec![printing()];
    s.recent.clear();
    s.failed.clear();
    out.push(("main-printing-only", base(s)));

    let mut s = busy.clone();
    s.jobs.clear();
    s.recent.clear();
    s.failed.clear();
    s.summary = Some(Summary {
        today_done_count: 0,
        today_earnings_p: 0,
    });
    out.push(("main-empty", base(s)));

    let mut s = busy.clone();
    s.jobs = to_print().into_iter().take(3).collect();
    s.failed.clear();
    s.connected = false;
    s.live = false;
    s.fails = 4;
    s.last_error =
        "Cannot reach the server (error sending request). Check the internet connection.".into();
    out.push(("main-offline", base(s)));

    for (name, status) in [("main-paused", "paused"), ("main-closed", "closed")] {
        let mut s = busy.clone();
        s.jobs = to_print().into_iter().take(2).collect();
        s.failed.clear();
        s.shop_status = status.into();
        s.shop = Some(shop(status, ok_storage()));
        out.push((name, base(s)));
    }

    let mut s = busy.clone();
    let st = Storage {
        status: "disconnected".into(),
        message: Some("Google Drive is disconnected, so students can't send files. Reconnect it to start taking orders again.".into()),
        fix_url: Some("https://printbox.example/dashboard".into()),
    };
    s.storage = st.clone();
    s.shop = Some(shop(
        "open",
        json!({ "status": "disconnected", "message": st.message, "fixUrl": st.fix_url }),
    ));
    out.push(("main-storage", base(s)));

    let mut s = busy.clone();
    s.block = to_print().into_iter().find(|j| j.job_id == "j-a20");
    out.push(("main-block-dialog", base(s)));

    let mut s = busy.clone();
    s.reprint = ready_jobs().into_iter().next();
    out.push(("main-reprint-dialog", base(s)));

    let mut sc = base(busy.clone());
    sc.toasts = vec![
        (
            "ok",
            "A-12 marked ready. Hand it over when the student arrives.".into(),
        ),
        (
            "err",
            "Could not print A-13: the printer is not responding.".into(),
        ),
    ];
    out.push(("main-toasts", sc));

    for step in 0..3 {
        let name = ["wizard-1", "wizard-2", "wizard-3"][step];
        out.push((name, wizard_at(step)));
    }

    let mut sc = base(PreviewState::default());
    sc.screen = Screen::Settings;
    out.push(("settings", sc.clone()));

    let mut sc = base(PreviewState::default());
    sc.revoked = true;
    out.push(("disconnected", sc));

    // The log out dialog lives on the Settings screen in the real app.
    let mut sc = base(PreviewState::default());
    sc.screen = Screen::Settings;
    sc.fixture.logout_open = true;
    out.push(("logout-dialog", sc));

    out
}

#[component]
fn PreviewRoot(sc: Scenario) -> Element {
    let config = use_signal(|| sc.config.clone());
    let screen = use_signal(|| sc.screen);
    let revoked = use_signal(|| sc.revoked);
    use_context_provider(Toasts::new);
    use_context_provider(|| Session { config, revoked });
    use_context_provider(|| sc.fixture.clone());
    let toasts = use_context::<Toasts>();
    use_hook(|| {
        for (kind, text) in &sc.toasts {
            match *kind {
                "ok" => toasts.ok(text.clone()),
                "info" => toasts.info(text.clone()),
                _ => toasts.error(
                    text.clone(),
                    Some(RetryReq {
                        job_id: "j-a13".into(),
                        action: Action::Print,
                    }),
                ),
            }
        }
    });

    let setup_done = config.read().setup_done && !config.read().api_key.is_empty();
    rsx! {
        div { class: "app",
            if revoked() {
                Disconnected {}
            } else if !setup_done {
                wizard::Wizard { config }
            } else if screen() == Screen::Settings {
                settings::Settings { config, screen }
            } else {
                MainPreview { state: sc.main.clone(), config, screen }
            }
            ToastHost {}
        }
    }
}

/// Render one scenario to a complete HTML document.
pub fn render_html(sc: &Scenario) -> String {
    let mut vdom = VirtualDom::new_with_props(PreviewRoot, PreviewRootProps { sc: sc.clone() });
    vdom.rebuild_in_place();
    let body = dioxus::ssr::render(&vdom);
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><style>{CSS}</style></head><body>{body}</body></html>"
    )
}
