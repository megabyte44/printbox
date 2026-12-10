//! First-run setup: (1) activation code, (2) printer, (3) ready. The shop itself is created on
//! the website; the app only exchanges the code for its API key.

use super::forms::{api_for, Inline, PrinterForm, Spinner};
use super::icons::{self, Ico};
use super::{open_link, Session};
use crate::activation;
use crate::api::{Api, PatchShop, ShopInfo};
use crate::brand::MARK_SVG;
use crate::config::{Config, DEFAULT_SERVER_URL};
use dioxus::prelude::*;

/// Release builds hide the server address from shop owners; debug builds keep it for development.
const SHOW_SERVER_ADDRESS: bool = cfg!(debug_assertions);

pub const STEPS: [(&str, &str, &str); 3] = [
    (
        "Activation code",
        "Enter your activation code",
        "You'll find it on your Printbox dashboard, right under the download button.",
    ),
    (
        "Printer",
        "Pick your printer",
        "Printbox sends jobs to it silently, no dialogs.",
    ),
    (
        "Ready",
        "You're ready",
        "Just one more click and you're live.",
    ),
];

/// Step to show when the wizard opens: a key already saved means the code step is done.
pub fn initial_step(api_key: &str) -> usize {
    if api_key.is_empty() {
        0
    } else {
        1
    }
}

#[component]
pub fn Wizard(config: Signal<Config>) -> Element {
    #[cfg(feature = "preview")]
    let pv = try_use_context::<super::preview::Fixture>();
    let mut step = use_signal(|| {
        #[cfg(feature = "preview")]
        if let Some(f) = &pv {
            return f.wizard_step;
        }
        initial_step(&config.read().api_key)
    });
    let shop = use_signal(|| {
        #[cfg(feature = "preview")]
        if let Some(f) = &pv {
            return Some(f.shop.clone());
        }
        None::<ShopInfo>
    });
    let s = step().min(STEPS.len() - 1);
    let (_, heading, lead) = STEPS[s];

    rsx! {
        div { class: "wiz",
            aside { class: "wiz-side",
                div { class: "wiz-brand",
                    span { class: "logo", dangerous_inner_html: MARK_SVG }
                    span { "Set up Printbox" }
                }
                ol { class: "steps",
                    for (i, (name, _, _)) in STEPS.iter().enumerate() {
                        li {
                            key: "{i}",
                            class: if i == s { "step cur" } else if i < s { "step done" } else { "step" },
                            "aria-current": if i == s { "step" } else { "false" },
                            span { class: "sn",
                                if i < s {
                                    Ico { svg: icons::CHECK }
                                } else {
                                    "{i + 1}"
                                }
                            }
                            span { class: "sl", "{name}" }
                        }
                    }
                }
            }
            main { class: "wiz-main",
                div { class: "wiz-content",
                    h1 { "{heading}" }
                    p { class: "lead", "{lead}" }
                    match s {
                        0 => rsx! { StepCode { config, shop, on_done: move |_| step.set(1) } },
                        1 => rsx! { PrinterForm { config, label: "Next", on_back: Some(EventHandler::new(move |_| step.set(0))), on_saved: move |_| step.set(2) } },
                        _ => rsx! { StepReady { config, shop, on_back: move |_| step.set(1) } },
                    }
                }
            }
        }
    }
}

#[component]
fn StepCode(
    config: Signal<Config>,
    shop: Signal<Option<ShopInfo>>,
    on_done: EventHandler<()>,
) -> Element {
    let toasts = use_context::<super::toast::Toasts>();
    let mut server = use_signal(|| config.read().server_url.clone());
    let mut code = use_signal(String::new);
    let mut err = use_signal(|| None::<String>);
    let mut busy = use_signal(|| false);

    let activate = use_callback(move |_: ()| {
        if busy() {
            return;
        }
        if let Some(p) = activation::problem(&code.read()) {
            err.set(Some(p.into()));
            return;
        }
        let url = match activation::clean_server_url(&server.read()) {
            Ok(u) => u,
            Err(e) => {
                err.set(Some(e.into()));
                return;
            }
        };
        let code_v = code.read().clone();
        busy.set(true);
        err.set(None);
        spawn(async move {
            let api = Api::new(&url, "");
            match api.activate(&code_v, &activation::this_device_name()).await {
                Ok(done) => {
                    let mut cfg = config.read().clone();
                    cfg.server_url = url;
                    cfg.api_key = done.api_key;
                    cfg.setup_done = false;
                    match cfg.save() {
                        Ok(()) => {
                            config.set(cfg);
                            shop.set(Some(done.shop));
                            on_done.call(());
                        }
                        Err(e) => err.set(Some(e)),
                    }
                }
                Err(e) => err.set(Some(e.to_string())),
            }
            busy.set(false);
        });
    });

    let signup = move |_| {
        let target = activation::signup_url(&server.read());
        open_link(toasts, target);
    };
    let is_default = *server.read() == DEFAULT_SERVER_URL;
    let signup_text = if SHOW_SERVER_ADDRESS {
        format!("Sign up at {}/signup", server.read().trim_end_matches('/'))
    } else {
        "Sign up on the Printbox website".to_string()
    };

    rsx! {
        div { class: "field",
            input {
                class: "codeinput",
                value: "{code}",
                placeholder: "XXXX-XXXX",
                autofocus: true,
                autocomplete: "off",
                spellcheck: false,
                maxlength: "12",
                "aria-label": "Activation code",
                oninput: move |e| code.set(activation::format_input(&e.value())),
                onkeydown: move |e| {
                    if e.key() == Key::Enter {
                        activate.call(());
                    }
                },
            }
        }
        p { class: "hint",
            "Don't have a code? "
            a { class: "link", href: "#", onclick: move |e| { e.prevent_default(); signup(()); },
                "{signup_text}"
            }
        }
        if SHOW_SERVER_ADDRESS {
            details { class: "adv", open: !is_default,
                summary { "Advanced: server address" }
                div { class: "field",
                    input { value: "{server}", oninput: move |e| server.set(e.value()) }
                    small { "Only change this if you were given a different address." }
                }
            }
        }
        Inline { msg: err() }
        div { class: "actions-row",
            span { class: "grow" }
            button { class: "btn primary", disabled: busy(), onclick: move |_| activate.call(()),
                if busy() { Spinner {} }
                "Activate"
            }
        }
    }
}

#[component]
fn StepReady(
    config: Signal<Config>,
    shop: Signal<Option<ShopInfo>>,
    on_back: EventHandler<()>,
) -> Element {
    let toasts = use_context::<super::toast::Toasts>();
    let mut session = use_context::<Session>();
    let mut err = use_signal(|| None::<String>);
    let mut busy = use_signal(|| false);

    // Resumed after a restart: fetch the shop (name, poster link).
    use_future(move || async move {
        if shop.peek().is_some() {
            return;
        }
        match api_for(&config.peek()).get_shop().await {
            Ok(s) => shop.set(Some(s)),
            Err(e) => {
                if e.is_unauthorized() {
                    session.revoked.set(true);
                }
                err.set(Some(e.to_string()));
            }
        }
    });

    let open_poster = move |_| {
        let given = shop
            .read()
            .as_ref()
            .map(|s| s.poster_url.clone())
            .unwrap_or_default();
        let (_, poster) = activation::site_links("", &given, &config.read().server_url);
        open_link(toasts, poster);
    };

    let start = move |_| {
        let cfg = config.read().clone();
        let api = api_for(&cfg);
        busy.set(true);
        err.set(None);
        spawn(async move {
            let patch = PatchShop {
                status: Some("open".into()),
                ..Default::default()
            };
            match api.patch_shop(&patch).await {
                Ok(_) => {
                    let mut cfg = cfg;
                    cfg.setup_done = true;
                    match cfg.save() {
                        Ok(()) => config.set(cfg),
                        Err(e) => err.set(Some(e)),
                    }
                }
                Err(e) => {
                    if e.is_unauthorized() {
                        session.revoked.set(true);
                    }
                    err.set(Some(e.to_string()));
                }
            }
            busy.set(false);
        });
    };

    let name = shop.read().as_ref().map(|s| s.name.clone());
    rsx! {
        div { class: "ready-box",
            div { class: "bigcheck",
                svg { view_box: "0 0 52 52", width: "64", height: "64",
                    circle { cx: "26", cy: "26", r: "24", fill: "none", stroke: "currentColor", stroke_width: "3" }
                    path { class: "tick", d: "M15 27l8 8 14-16", fill: "none", stroke: "currentColor", stroke_width: "4", stroke_linecap: "round", stroke_linejoin: "round" }
                }
            }
            if let Some(n) = name {
                div { class: "shopchip", "{n}" }
            } else {
                div { class: "readonly", Spinner { dark: true } "Loading your shop..." }
            }
            p { class: "hint", "Print the QR poster and put it on your counter. Students scan it to send files." }
        }
        Inline { msg: err() }
        div { class: "actions-row",
            button { class: "btn", onclick: open_poster, "Open poster" }
            span { class: "grow" }
            button { class: "btn", onclick: move |_| on_back.call(()), "Back" }
            button { class: "btn primary", disabled: busy(), onclick: start,
                if busy() { Spinner {} }
                "Start taking orders"
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_steps() {
        assert_eq!(STEPS.len(), 3);
    }

    #[test]
    fn resumes_after_activation() {
        assert_eq!(initial_step(""), 0);
        assert_eq!(initial_step("pq_x"), 1);
    }
}
