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
    #[props(default = true)] accent: bool,
) -> Element {
    rsx! {
        div { class: "actions-row",
            span { class: "grow" }
            if let Some(back) = on_back {
                button { class: "btn", onclick: move |_| back.call(()), "Back" }
            }
            button { class: if accent { "btn primary" } else { "btn" }, disabled: busy, onclick: move |_| on_click.call(()),
                if busy { Spinner {} }
                "{label}"
            }
        }
    }
}

/// One setting on the Settings screen: title and description left, the control right.
#[component]
pub fn SettingRow(title: String, #[props(default)] desc: String, children: Element) -> Element {
    rsx! {
        div { class: "srow",
            div { class: "stext",
                div { class: "stitle", "{title}" }
                if !desc.is_empty() {
                    div { class: "sdesc", "{desc}" }
                }
            }
            div { class: "sctl", {children} }
        }
    }
}

#[component]
pub fn ShopNameForm(
    config: Signal<Config>,
    shop: ShopInfo,
    label: String,
    on_saved: EventHandler<ShopInfo>,
    #[props(default = false)] rows: bool,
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
    if rows {
        return rsx! {
            SettingRow { title: "Shop name", desc: "Students see this on the upload page and on your poster.",
                input { value: "{name}", "aria-label": "Shop name", oninput: move |e| name.set(e.value()) }
            }
            SettingRow { title: "Student link", desc: "Where students send their files.",
                div { class: "readonly", "{shop.public_url}" }
            }
            Inline { msg: err() }
            Actions { label, busy: busy(), on_click: save, on_back: None, accent: false }
        };
    }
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
    #[props(default = false)] rows: bool,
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

    if rows {
        return rsx! {
            SettingRow { title: "Price per page side", desc: "In rupees, for example 2 or 2.50.",
                div { class: "pricegrid compact",
                    span {}
                    span { class: "colhead", "One side" }
                    span { class: "colhead", "Both sides" }
                    span { class: "rowhead", "Black & white" }
                    div { class: "money", span { "\u{20B9}" } input { value: "{bw1}", inputmode: "decimal", "aria-label": "Black and white, one side", oninput: move |e| bw1.set(e.value()) } }
                    div { class: "money", span { "\u{20B9}" } input { value: "{bw2}", inputmode: "decimal", "aria-label": "Black and white, both sides", oninput: move |e| bw2.set(e.value()) } }
                    span { class: "rowhead", "Colour" }
                    div { class: "money", span { "\u{20B9}" } input { value: "{c1}", inputmode: "decimal", "aria-label": "Colour, one side", oninput: move |e| c1.set(e.value()) } }
                    div { class: "money", span { "\u{20B9}" } input { value: "{c2}", inputmode: "decimal", "aria-label": "Colour, both sides", oninput: move |e| c2.set(e.value()) } }
                }
            }
            Inline { msg: err() }
            Actions { label, busy: busy(), on_click: save, on_back, accent: false }
        };
    }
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
    #[props(default = false)] rows: bool,
) -> Element {
    #[cfg(feature = "preview")]
    let pv = try_use_context::<super::preview::Fixture>();
    let mut printers = use_signal(|| {
        #[cfg(feature = "preview")]
        if let Some(f) = &pv {
            return f.printers.clone();
        }
        Vec::<String>::new()
    });
    let mut chosen = use_signal(|| config.read().printer_name.clone());
    let mut sumatra = use_signal(|| config.read().sumatra_path.clone());
    let mut err = use_signal(|| None::<String>);
    #[cfg(feature = "preview")]
    let preloaded = pv.is_some();
    #[cfg(not(feature = "preview"))]
    let preloaded = false;
    let mut loading = use_signal(|| !preloaded);

    use_future(move || async move {
        #[cfg(feature = "preview")]
        if !*loading.peek() {
            return; // preview fixture: the printer list is already filled in
        }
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

    if rows {
        return rsx! {
            SettingRow { title: "Printer", desc: "Where jobs are sent.",
                if loading() {
                    div { class: "readonly", Spinner { dark: true } "Looking for printers..." }
                } else if !printers.read().is_empty() {
                    select {
                        value: "{chosen}",
                        "aria-label": "Printer",
                        onchange: move |e| chosen.set(e.value()),
                        for name in printers.read().iter() {
                            option { value: "{name}", selected: *name == *chosen.read(), "{name}" }
                        }
                    }
                } else {
                    input { value: "{chosen}", placeholder: "Printer name", "aria-label": "Printer", oninput: move |e| chosen.set(e.value()) }
                }
            }
            if cfg!(windows) {
                SettingRow { title: "SumatraPDF.exe location", desc: "Leave empty if it is next to Printbox.",
                    input { value: "{sumatra}", "aria-label": "SumatraPDF.exe location", oninput: move |e| sumatra.set(e.value()) }
                }
            }
            Inline { msg: err() }
            Actions { label, busy: false, on_click: save, on_back, accent: false }
        };
    }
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
