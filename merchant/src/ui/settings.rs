//! Settings: one column of setting rows in the Windows 11 Settings style. Saving shows a toast.

use super::forms::{api_for, Inline, PriceForm, PrinterForm, SettingRow, ShopNameForm};
use super::icons::{self, Ico};
use super::toast::Toasts;
use super::{log_out, open_link, LogoutDialog, Screen, Session};
use crate::activation;
use crate::api::{ApiError, ShopInfo};
use crate::config::Config;
use dioxus::prelude::*;

/// A titled group of setting rows (Windows 11 Settings pattern).
#[component]
fn Group(title: String, children: Element) -> Element {
    rsx! {
        section { class: "sgroup",
            h2 { "{title}" }
            div { class: "srows", {children} }
        }
    }
}

/// Fetch the shop; a rejected key flips the app into the "no longer connected" state.
fn load_shop(
    config: Signal<Config>,
    mut shop: Signal<Option<ShopInfo>>,
    mut err: Signal<Option<ApiError>>,
    mut session: Session,
) {
    err.set(None);
    spawn(async move {
        let api = api_for(&config.peek());
        // Hard cap: the skeleton can only ever be on screen while this request is in flight.
        let res =
            match tokio::time::timeout(std::time::Duration::from_secs(15), api.get_shop()).await {
                Ok(r) => r,
                Err(_) => {
                    crate::api::reset_client();
                    Err(ApiError::Network("timed out".into()))
                }
            };
        match res {
            Ok(s) => shop.set(Some(s)),
            Err(e) => {
                if e.is_unauthorized() {
                    session.revoked.set(true);
                }
                err.set(Some(e));
            }
        }
    });
}

#[component]
pub fn Settings(config: Signal<Config>, screen: Signal<Screen>) -> Element {
    #[cfg(feature = "preview")]
    let pv = try_use_context::<super::preview::Fixture>();
    let shop = use_signal(|| {
        #[cfg(feature = "preview")]
        if let Some(f) = &pv {
            return Some(f.shop.clone());
        }
        None::<ShopInfo>
    });
    let err = use_signal(|| None::<ApiError>);
    let mut confirm = use_signal(|| {
        #[cfg(feature = "preview")]
        if let Some(f) = &pv {
            return f.logout_open;
        }
        false
    });
    let toasts = use_context::<Toasts>();
    let session = use_context::<Session>();
    use_hook(move || {
        #[cfg(feature = "preview")]
        if pv.is_some() {
            return; // preview fixture: no network
        }
        load_shop(config, shop, err, session)
    });
    let mut shop = shop;

    let sound_on = config.read().sound_on;
    rsx! {
        div { class: "settings-page",
            header { class: "sethead",
                button {
                    class: "btn ghost icon",
                    title: "Back to the queue",
                    "aria-label": "Back to the queue",
                    onclick: move |_| screen.set(Screen::Queue),
                    Ico { svg: icons::ARROW_LEFT }
                }
                h1 { "Settings" }
            }
            div { class: "settings-body",
                match shop() {
                    Some(s) => {
                        let (dashboard, poster) = activation::site_links(&s.dashboard_url, &s.poster_url, &config.read().server_url);
                        rsx! {
                            Group { title: "Shop",
                                ShopNameForm { config, shop: s.clone(), label: "Save name", rows: true,
                                    on_saved: move |s| { shop.set(Some(s)); toasts.ok("Shop name saved"); } }
                            }
                            Group { title: "Prices",
                                PriceForm { config, shop: s.clone(), label: "Save prices", rows: true,
                                    on_saved: move |s| { shop.set(Some(s)); toasts.ok("Prices saved"); } }
                            }
                            Group { title: "Printing",
                                PrinterForm { config, label: "Save printer", rows: true,
                                    on_saved: move |_| toasts.ok("Printer saved") }
                            }
                            Group { title: "Sound",
                                SettingRow { title: "Play a sound for new orders", desc: "A chime when a new order arrives.",
                                    button {
                                        class: if sound_on { "tgl on" } else { "tgl" },
                                        role: "switch",
                                        "aria-checked": "{sound_on}",
                                        "aria-label": "Play a sound for new orders",
                                        onclick: move |_| {
                                            let on = !sound_on;
                                            let mut cfg = config.peek().clone();
                                            cfg.sound_on = on;
                                            let _ = cfg.save();
                                            config.set(cfg);
                                            toasts.ok(if on { "Order sound on" } else { "Order sound off" });
                                        },
                                        span { class: "knob" }
                                    }
                                }
                            }
                            Group { title: "Your shop on the website",
                                SettingRow { title: "Manage your shop", desc: "Activation codes, connected computers, poster and more.",
                                    div { class: "btn-row",
                                        button { class: "btn", onclick: move |_| open_link(toasts, dashboard.clone()), "Open website" }
                                        button { class: "btn", onclick: move |_| open_link(toasts, poster.clone()), "Open poster" }
                                    }
                                }
                            }
                            div { class: "sfoot",
                                button { class: "btn ghost danger", onclick: move |_| confirm.set(true), "Log out" }
                            }
                        }
                    }
                    None => match err() {
                        Some(e) => rsx! {
                            Inline { msg: Some(e.to_string()) }
                            div { class: "inline-retry",
                                button { class: "btn primary", onclick: move |_| load_shop(config, shop, err, session), "Retry" }
                                button { class: "btn ghost danger", onclick: move |_| confirm.set(true), "Log out" }
                            }
                        },
                        None => rsx! { div { class: "skeleton-block" } },
                    },
                }
            }
            if confirm() {
                LogoutDialog {
                    shop_name: shop().map(|s| s.name).unwrap_or_else(|| "your shop".to_string()),
                    on_cancel: move |_| confirm.set(false),
                    on_confirm: move |_| { confirm.set(false); log_out(session, toasts, true); },
                }
            }
        }
    }
}
