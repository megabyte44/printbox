//! Forms shared by the setup wizard and the Settings screen.
//! They render fields + an action row only; the caller supplies heading and card.

use super::Session;
use crate::api::{Api, ApiError, PatchShop, Prices, ShopInfo};
use crate::config::Config;
use crate::money::{parse_rupees, plain_rupees};
use crate::printing;
use dioxus::prelude::*;

pub fn api_for(cfg: &Config) -> Api {
    Api::new(&cfg.server_url, &cfg.api_key)
}

/// Turn an API error into the message to show; a rejected key flips the app to the
/// "no longer connected" state.
fn report(e: &ApiError, mut session: Session) -> String {
    if e.is_unauthorized() {
        session.revoked.set(true);
    }
    e.to_string()
}

#[component]
pub fn Inline(msg: Option<String>) -> Element {
    match msg {
        Some(m) => rsx! { div { class: "inline-err", role: "alert", "{m}" } },
        None => rsx! {},
    }
}

#[component]
pub fn Spinner(#[props(default = false)] dark: bool) -> Element {
    rsx! { span { class: if dark { "spin dark" } else { "spin" } } }
}

#[component]
fn Actions(
    label: String,
    busy: bool,
    on_click: EventHandler<()>,
    on_back: Option<EventHandler<()>>,
) -> Element {
    rsx! {
        div { class: "actions-row",
            if let Some(back) = on_back {
                button { class: "btn ghost", onclick: move |_| back.call(()), "Back" }
            }
            span { class: "grow" }
            button { class: "btn primary lg", disabled: busy, onclick: move |_| on_click.call(()),
                if busy { Spinner {} }
                "{label}"
            }
        }
    }
}

#[component]
pub fn Switch(
    on: bool,
    label: String,
    sub: Option<String>,
    on_toggle: EventHandler<bool>,
) -> Element {
    rsx! {
        button {
            class: if on { "switch on" } else { "switch" },
            role: "switch",
            "aria-checked": "{on}",
            onclick: move |_| on_toggle.call(!on),
            span { class: "track", span { class: "thumb" } }
            span { class: "swtext",
                strong { "{label}" }
                if let Some(s) = sub { small { "{s}" } }
            }
        }
    }
}

#[component]
pub fn ShopNameForm(
    config: Signal<Config>,
    shop: ShopInfo,
    label: String,
    on_saved: EventHandler<ShopInfo>,
) -> Element {
    let mut name = use_signal(|| shop.name.clone());
    let mut err = use_signal(|| None::<String>);
    let mut busy = use_signal(|| false);
    let session = use_context::<Session>();
    let save = move |_| {
        let n = name.read().trim().to_string();
        if n.is_empty() {
            err.set(Some("Type your shop name.".into()));
            return;
        }
        let api = api_for(&config.read());
        busy.set(true);
        err.set(None);
        spawn(async move {
            let patch = PatchShop {
                name: Some(n),
                ..Default::default()
            };
            match api.patch_shop(&patch).await {
                Ok(s) => on_saved.call(s),
                Err(e) => err.set(Some(report(&e, session))),
            }
            busy.set(false);
        });
    };
    rsx! {
        div { class: "field",
            label { "Shop name" }
            input { value: "{name}", oninput: move |e| name.set(e.value()) }
            small { "Students see this on the upload page and on your poster." }
        }
        div { class: "field",
            label { "Student link" }
            div { class: "readonly", "{shop.public_url}" }
        }
        Inline { msg: err() }
        Actions { label, busy: busy(), on_click: save, on_back: None }
    }
}

#[component]
pub fn PriceForm(
    config: Signal<Config>,
    shop: ShopInfo,
    label: String,
    on_saved: EventHandler<ShopInfo>,
    on_back: Option<EventHandler<()>>,
) -> Element {
    let p = shop.prices;
    let mut bw1 = use_signal(|| plain_rupees(p.bw_single_p));
    let mut bw2 = use_signal(|| plain_rupees(p.bw_double_p));
    let mut c1 = use_signal(|| plain_rupees(p.color_single_p));
    let mut c2 = use_signal(|| plain_rupees(p.color_double_p));
    let mut err = use_signal(|| None::<String>);
    let mut busy = use_signal(|| false);
    let session = use_context::<Session>();

    let save = move |_| {
        let parsed = (|| -> Result<Prices, String> {
            Ok(Prices {
                bw_single_p: parse_rupees(&bw1.read())?,
                bw_double_p: parse_rupees(&bw2.read())?,
                color_single_p: parse_rupees(&c1.read())?,
                color_double_p: parse_rupees(&c2.read())?,
            })
        })();
        let prices = match parsed {
            Ok(p) => p,
            Err(e) => {
                err.set(Some(e));
                return;
            }
        };
        let api = api_for(&config.read());
        busy.set(true);
        err.set(None);
        spawn(async move {
            let patch = PatchShop {
                prices: Some(prices),
                ..Default::default()
            };
            match api.patch_shop(&patch).await {
                Ok(shop) => on_saved.call(shop),
                Err(e) => err.set(Some(report(&e, session))),
            }
            busy.set(false);
        });
    };

    rsx! {
        div { class: "pricegrid",
            span {}
            span { class: "colhead", "One side" }
            span { class: "colhead", "Both sides" }
            span { class: "rowhead", "Black & white" }
            div { class: "money", span { "\u{20B9}" } input { value: "{bw1}", inputmode: "decimal", oninput: move |e| bw1.set(e.value()) } }
            div { class: "money", span { "\u{20B9}" } input { value: "{bw2}", inputmode: "decimal", oninput: move |e| bw2.set(e.value()) } }
            span { class: "rowhead", "Colour" }
            div { class: "money", span { "\u{20B9}" } input { value: "{c1}", inputmode: "decimal", oninput: move |e| c1.set(e.value()) } }
            div { class: "money", span { "\u{20B9}" } input { value: "{c2}", inputmode: "decimal", oninput: move |e| c2.set(e.value()) } }
        }
        p { class: "hint", "Price for each printed page side, in rupees (for example 2 or 2.50)." }
        Inline { msg: err() }
        Actions { label, busy: busy(), on_click: save, on_back }
    }
}

#[component]
pub fn PrinterForm(
    config: Signal<Config>,
    label: String,
    on_saved: EventHandler<()>,
    on_back: Option<EventHandler<()>>,
) -> Element {
    let mut printers = use_signal(Vec::<String>::new);
    let mut chosen = use_signal(|| config.read().printer_name.clone());
    let mut sumatra = use_signal(|| config.read().sumatra_path.clone());
    let mut err = use_signal(|| None::<String>);
    let mut loading = use_signal(|| true);

    use_future(move || async move {
        match tokio::task::spawn_blocking(printing::list_printers).await {
            Ok(Ok(list)) => {
                let os_default = tokio::task::spawn_blocking(printing::default_printer)
                    .await
                    .ok()
                    .flatten();
                let saved = chosen.read().clone();
                if let Some(p) = printing::preselect(&list, &saved, os_default.as_deref()) {
                    chosen.set(p);
                }
                printers.set(list);
            }
            Ok(Err(e)) => err.set(Some(format!("Could not list printers: {e}"))),
            Err(e) => err.set(Some(format!("Could not list printers: {e}"))),
        }
        loading.set(false);
    });

    let save = move |_| {
        if chosen.read().trim().is_empty() {
            err.set(Some("Choose a printer first.".into()));
            return;
        }
        let mut cfg = config.read().clone();
        cfg.printer_name = chosen.read().trim().to_string();
        cfg.sumatra_path = sumatra.read().trim().to_string();
        match cfg.save() {
            Ok(()) => {
                config.set(cfg);
                err.set(None);
                on_saved.call(());
            }
            Err(e) => err.set(Some(e)),
        }
    };

    rsx! {
        div { class: "field",
            label { "Printer" }
            if loading() {
                div { class: "readonly", Spinner { dark: true } "Looking for printers..." }
            } else if !printers.read().is_empty() {
                select {
                    value: "{chosen}",
                    onchange: move |e| chosen.set(e.value()),
                    for name in printers.read().iter() {
                        option { value: "{name}", selected: *name == *chosen.read(), "{name}" }
                    }
                }
            } else {
                input { value: "{chosen}", placeholder: "Printer name", oninput: move |e| chosen.set(e.value()) }
                small { "No printers found. Type the printer name exactly as Windows shows it." }
            }
        }
        if cfg!(windows) {
            div { class: "field",
                label { "SumatraPDF.exe location" }
                input { value: "{sumatra}", placeholder: "Leave empty if it is next to Printbox", oninput: move |e| sumatra.set(e.value()) }
            }
        }
        Inline { msg: err() }
        Actions { label, busy: false, on_click: save, on_back }
    }
}
