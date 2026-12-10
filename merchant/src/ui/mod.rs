//! UI root: routing between setup wizard, queue screen and settings.

mod forms;
mod main_screen;
mod settings;
mod toast;
mod wizard;

use crate::api::Api;
use crate::config::Config;
use dioxus::core::spawn_forever;
use dioxus::prelude::*;
use std::time::Duration;

const CSS: &str = include_str!("style.css");
/// Inter + Space Grotesk (latin, variable) embedded as data URIs: the app never needs the internet for type.
const FONTS: &str = include_str!("fonts.css");

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Screen {
    Queue,
    Settings,
}

/// App-wide session state, provided as context by the root.
#[derive(Clone, Copy, PartialEq)]
pub struct Session {
    pub config: Signal<Config>,
    /// Set when the server rejected our API key (401 `unauthorized`).
    pub revoked: Signal<bool>,
}

/// Open a website link in the browser; failures become a toast.
pub fn open_link(toasts: toast::Toasts, url: String) {
    spawn(async move {
        match tokio::task::spawn_blocking(move || crate::open::open(url)).await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => toasts.error(format!("Could not open the browser: {e}"), None),
            Err(e) => toasts.error(e.to_string(), None),
        }
    });
}

/// Log out: best-effort tell the server (`POST /logout` revokes this computer's key and closes
/// the shop; skipped when the key is known to be rejected), forget the saved config, and reset
/// the in-memory state so the wizard shows from step 1.
pub fn log_out(session: Session, toasts: toast::Toasts, close_first: bool) {
    spawn_forever(async move {
        let mut s = session;
        let cfg = s.config.peek().clone();
        if close_first && !*s.revoked.peek() && !cfg.api_key.is_empty() {
            let api = Api::fresh(&cfg.server_url, &cfg.api_key);
            let _ = tokio::time::timeout(Duration::from_secs(3), api.logout()).await;
        }
        if let Err(e) = Config::logout() {
            toasts.error(e, None);
        }
        s.revoked.set(false);
        s.config.set(Config::default());
    });
}

/// Full-page state shown whenever the server rejects our key.
#[component]
fn Disconnected() -> Element {
    let session = use_context::<Session>();
    let toasts = use_context::<toast::Toasts>();
    let mut busy = use_signal(|| false);
    rsx! {
        div { class: "blocked",
            div { class: "blocked-card", role: "alert",
                h2 { "This computer is no longer connected to your shop" }
                p { "The server did not accept this computer's key. The shop may have been deleted or the key reset. Set up again to reconnect or start a new shop." }
                button {
                    class: "btn primary lg",
                    disabled: busy(),
                    onclick: move |_| {
                        busy.set(true);
                        log_out(session, toasts, false);
                    },
                    "Set up again"
                }
            }
        }
    }
}

/// Confirm dialog for the Log out action.
#[component]
pub fn LogoutDialog(
    shop_name: String,
    on_cancel: EventHandler<()>,
    on_confirm: EventHandler<()>,
) -> Element {
    rsx! {
        div { class: "backdrop", onclick: move |_| on_cancel.call(()),
            div { class: "dialog", role: "alertdialog", onclick: move |e| e.stop_propagation(),
                h2 { "Log out of {shop_name}?" }
                p { "The app will forget this shop on this computer. Your shop and its orders stay on the server \u{2014} you'll need to set up again to reconnect." }
                div { class: "dlg-actions",
                    button { class: "btn", onclick: move |_| on_cancel.call(()), "Cancel" }
                    button { class: "btn danger-solid", onclick: move |_| on_confirm.call(()), "Log out" }
                }
            }
        }
    }
}

pub fn app() -> Element {
    let config = use_signal(Config::load);
    let screen = use_signal(|| Screen::Queue);
    let revoked = use_signal(|| false);
    use_context_provider(toast::Toasts::new);
    use_context_provider(|| Session { config, revoked });

    let setup_done = config.read().setup_done && !config.read().api_key.is_empty();
    rsx! {
        style { "{FONTS}" }
        style { "{CSS}" }
        div { class: "app",
            if revoked() {
                Disconnected {}
            } else if !setup_done {
                wizard::Wizard { config }
            } else if screen() == Screen::Settings {
                settings::Settings { config, screen }
            } else {
                main_screen::MainScreen { config, screen }
            }
            toast::ToastHost {}
        }
    }
}
