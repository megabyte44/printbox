//! Settings: the wizard's forms on one tidy two-column page. Saving shows a toast.

use super::forms::{api_for, Inline, PriceForm, PrinterForm, ShopNameForm, Switch};
use super::toast::Toasts;
use super::{log_out, open_link, LogoutDialog, Screen, Session};
use crate::activation;
use crate::api::{ApiError, ShopInfo};
use crate::config::Config;
use dioxus::prelude::*;

#[component]
fn Section(title: String, sub: String, children: Element) -> Element {
    rsx! {
        section { class: "scard",
            h2 { "{title}" }
            p { class: "sub", "{sub}" }
            {children}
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
    let shop = use_signal(|| None::<ShopInfo>);
    let err = use_signal(|| None::<ApiError>);
    let mut confirm = use_signal(|| false);
    let toasts = use_context::<Toasts>();
    let session = use_context::<Session>();
    use_hook(move || load_shop(config, shop, err, session));
    let mut shop = shop;

    rsx! {
        div { class: "settings-page",
            header { class: "topbar slim",
                button { class: "btn ghost", onclick: move |_| screen.set(Screen::Queue), "\u{2190} Back to queue" }
                h1 { "Settings" }
            }
            div { class: "settings-body",
                match shop() {
                    Some(s) => {
                        let (dashboard, poster) = activation::site_links(&s.dashboard_url, &s.poster_url, &config.read().server_url);
                        rsx! {
                        div { class: "cols",
                            div { class: "col",
                                Section { title: "Shop", sub: "How students see you.",
                                    ShopNameForm { config, shop: s.clone(), label: "Save name",
                                        on_saved: move |s| { shop.set(Some(s)); toasts.ok("Shop name saved"); } }
                                }
                                Section { title: "Prices", sub: "Per printed page side.",
                                    PriceForm { config, shop: s.clone(), label: "Save prices",
                                        on_saved: move |s| { shop.set(Some(s)); toasts.ok("Prices saved"); } }
                                }
                            }
                            div { class: "col",
                                Section { title: "Printer", sub: "Where jobs are sent.",
                                    PrinterForm { config, label: "Save printer",
                                        on_saved: move |_| toasts.ok("Printer saved") }
                                }
                                Section { title: "Sound", sub: "A chime when a new order arrives.",
                                    Switch {
                                        on: config.read().sound_on,
                                        label: "Play a sound for new orders",
                                        sub: None,
                                        on_toggle: move |on| {
                                            let mut cfg = config.peek().clone();
                                            cfg.sound_on = on;
                                            let _ = cfg.save();
                                            config.set(cfg);
                                            toasts.ok(if on { "Order sound on" } else { "Order sound off" });
                                        },
                                    }
                                }
                                Section { title: "Your shop on the website", sub: "Activation codes, connected computers, poster and more.",
                                    div { class: "btn-row",
                                        button { class: "btn", onclick: move |_| open_link(toasts, dashboard.clone()), "Manage your shop on the website" }
                                        button { class: "btn", onclick: move |_| open_link(toasts, poster.clone()), "Open poster" }
                                    }
                                }
                            }
                        }
                        Section { title: "Account", sub: "Disconnect this computer from your shop.",
                            button { class: "btn danger", onclick: move |_| confirm.set(true), "Log out" }
                        }
                        }
                    }
                    None => match err() {
                        Some(e) => rsx! {
                            Inline { msg: Some(e.to_string()) }
                            div { class: "inline-retry",
                                button { class: "btn primary", onclick: move |_| load_shop(config, shop, err, session), "Retry" }
                                button { class: "btn danger", onclick: move |_| confirm.set(true), "Log out" }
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
