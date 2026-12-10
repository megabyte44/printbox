//! Bottom-right toasts. Provided as context by the root; replaces inline banners.

use crate::logic::Action;
use dioxus::core::spawn_forever;
use dioxus::prelude::*;
use std::time::Duration;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Ok,
    Info,
    Error,
}

/// "Try again" request carried by an error toast; the queue screen executes it.
#[derive(Clone, PartialEq)]
pub struct RetryReq {
    pub job_id: String,
    pub action: Action,
}

#[derive(Clone, PartialEq)]
pub struct Toast {
    pub id: u64,
    pub kind: Kind,
    pub text: String,
    pub retry: Option<RetryReq>,
}

#[derive(Clone, Copy, PartialEq)]
pub struct Toasts {
    items: Signal<Vec<Toast>>,
    next: Signal<u64>,
    /// Set when the user presses Retry; consumed by the queue screen.
    pub retry: Signal<Option<RetryReq>>,
}

impl Toasts {
    pub fn new() -> Self {
        Self {
            items: Signal::new(Vec::new()),
            next: Signal::new(0),
            retry: Signal::new(None),
        }
    }

    fn push(mut self, kind: Kind, text: String, retry: Option<RetryReq>) {
        let id = *self.next.peek() + 1;
        self.next.set(id);
        {
            let mut items = self.items.write();
            items.push(Toast {
                id,
                kind,
                text,
                retry,
            });
            // never stack more than 4
            while items.len() > 4 {
                items.remove(0);
            }
        }
        let life = match kind {
            Kind::Error => Duration::from_secs(9),
            _ => Duration::from_millis(4200),
        };
        spawn_forever(async move {
            tokio::time::sleep(life).await;
            self.dismiss(id);
        });
    }

    pub fn ok(self, text: impl Into<String>) {
        self.push(Kind::Ok, text.into(), None);
    }

    pub fn info(self, text: impl Into<String>) {
        self.push(Kind::Info, text.into(), None);
    }

    pub fn error(self, text: impl Into<String>, retry: Option<RetryReq>) {
        self.push(Kind::Error, text.into(), retry);
    }

    pub fn dismiss(mut self, id: u64) {
        self.items.write().retain(|t| t.id != id);
    }
}

impl Default for Toasts {
    fn default() -> Self {
        Self::new()
    }
}

#[component]
pub fn ToastHost() -> Element {
    let toasts = use_context::<Toasts>();
    let items = toasts.items.read().clone();
    rsx! {
        div { class: "toasts", role: "status", "aria-live": "polite",
            for t in items {
                {
                    let id = t.id;
                    let retry = t.retry.clone();
                    let (class, icon) = match t.kind {
                        Kind::Ok => ("toast ok", "\u{2713}"),
                        Kind::Info => ("toast info", "i"),
                        Kind::Error => ("toast err", "!"),
                    };
                    rsx! {
                        div { key: "{id}", class: "{class}",
                            span { class: "ticon", "{icon}" }
                            span { class: "ttext", "{t.text}" }
                            if let Some(r) = retry {
                                button {
                                    class: "tbtn",
                                    onclick: move |_| {
                                        let mut tt = toasts;
                                        tt.retry.set(Some(r.clone()));
                                        tt.dismiss(id);
                                    },
                                    "Retry"
                                }
                            }
                            button {
                                class: "tclose",
                                "aria-label": "Dismiss",
                                onclick: move |_| toasts.dismiss(id),
                                "\u{00D7}"
                            }
                        }
                    }
                }
            }
        }
    }
}
