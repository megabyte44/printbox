//! Supabase Realtime "doorbell": a Phoenix-protocol WebSocket that tells the app *something
//! changed* (an empty broadcast). Data never travels over it; the app then polls the HTTP API.
//! Polling stays as a slow safety net, so a dead or unconfigured socket only costs freshness.

use crate::api::Realtime;
use futures_util::{SinkExt, StreamExt};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{watch, Notify};
use tokio::time::{sleep, sleep_until, timeout, Instant};
use tokio_tungstenite::tungstenite::Message;

const HEARTBEAT_EVERY: Duration = Duration::from_secs(25);
/// How long a join or heartbeat may go unanswered before the socket counts as dead.
const REPLY_TIMEOUT: Duration = Duration::from_secs(10);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

// ---------- pure helpers (unit tested) ----------

fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// `https://x.supabase.co` -> `wss://x.supabase.co/realtime/v1/websocket?apikey=..&vsn=1.0.0`.
/// `http` maps to `ws` (local test servers). Other schemes are rejected.
pub fn websocket_url(cfg: &Realtime) -> Option<String> {
    let base = cfg.url.trim().trim_end_matches('/');
    let rest = if let Some(r) = base.strip_prefix("https://") {
        format!("wss://{r}")
    } else {
        format!("ws://{}", base.strip_prefix("http://")?)
    };
    Some(format!(
        "{rest}/realtime/v1/websocket?apikey={}&vsn=1.0.0",
        pct_encode(&cfg.anon_key)
    ))
}

pub fn join_message(topic: &str, msg_ref: &str) -> String {
    serde_json::json!({
        "topic": format!("realtime:{topic}"),
        "event": "phx_join",
        "payload": {"config": {
            "broadcast": {"self": false},
            "presence": {"key": ""},
            "private": false
        }},
        "ref": msg_ref,
        "join_ref": msg_ref,
    })
    .to_string()
}

pub fn heartbeat_message(msg_ref: &str) -> String {
    serde_json::json!({"topic": "phoenix", "event": "heartbeat", "payload": {}, "ref": msg_ref})
        .to_string()
}

#[derive(Debug, PartialEq, Eq)]
pub enum Incoming {
    /// Answer to one of our messages; `ok` is `payload.status == "ok"`.
    Reply {
        msg_ref: String,
        ok: bool,
    },
    /// The doorbell rang on our topic.
    Broadcast,
    /// The server closed or errored our channel: reconnect.
    ChannelDown,
    Other,
}

/// Classify one text frame. Messages for other topics are `Other` (except phoenix heartbeat replies).
pub fn parse_incoming(text: &str, topic: &str) -> Incoming {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else {
        return Incoming::Other;
    };
    let ours = format!("realtime:{topic}");
    let t = v["topic"].as_str().unwrap_or("");
    match v["event"].as_str().unwrap_or("") {
        "phx_reply" if t == ours || t == "phoenix" => Incoming::Reply {
            msg_ref: v["ref"].as_str().unwrap_or("").to_string(),
            ok: v["payload"]["status"].as_str() == Some("ok"),
        },
        "broadcast" if t == ours => Incoming::Broadcast,
        "phx_close" | "phx_error" if t == ours => Incoming::ChannelDown,
        _ => Incoming::Other,
    }
}

/// Reconnect delay after `attempt` consecutive failures (0-based): 1, 2, 4, ... capped at 30 s,
/// scaled by `jitter` in [0,1] to between 80% and 100% so clients do not stampede.
pub fn backoff(attempt: u32, jitter: f64) -> Duration {
    let secs = (1u64 << attempt.min(5)).min(30) as f64;
    Duration::from_secs_f64(secs * (0.8 + 0.2 * jitter.clamp(0.0, 1.0)))
}

fn jitter() -> f64 {
    let n = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    (n % 1000) as f64 / 1000.0
}

// ---------- connection task ----------

/// Owns the background connection. Dropping it stops the task.
pub struct Doorbell {
    cfg: watch::Sender<Option<Realtime>>,
    joined: watch::Receiver<bool>,
    ring: Arc<Notify>,
}

impl Doorbell {
    /// Must be called inside a tokio runtime. Idle until `set_config(Some(..))`.
    pub fn spawn() -> Self {
        let (cfg_tx, cfg_rx) = watch::channel(None);
        let (joined_tx, joined_rx) = watch::channel(false);
        let ring = Arc::new(Notify::new());
        tokio::spawn(run(cfg_rx, joined_tx, ring.clone()));
        Doorbell {
            cfg: cfg_tx,
            joined: joined_rx,
            ring,
        }
    }

    /// Point the doorbell at a (possibly different) channel; `None` disconnects. Unchanged = no-op.
    pub fn set_config(&self, cfg: Option<Realtime>) {
        self.cfg.send_if_modified(|cur| {
            if *cur == cfg {
                false
            } else {
                *cur = cfg;
                true
            }
        });
    }

    /// True while the channel is joined (Joined vs NotJoined).
    pub fn is_joined(&self) -> bool {
        *self.joined.borrow()
    }

    /// Watch Joined/NotJoined changes.
    pub fn joined_watch(&self) -> watch::Receiver<bool> {
        self.joined.clone()
    }

    /// Completes when a broadcast arrived (a ring that came earlier is remembered once).
    pub async fn rang(&self) {
        self.ring.notified().await
    }

    /// Swallow a pending ring (used after debouncing so a burst causes one poll).
    pub fn drain_ring(&self) {
        use futures_util::FutureExt;
        let _ = self.ring.notified().now_or_never();
    }
}

async fn run(
    mut cfg_rx: watch::Receiver<Option<Realtime>>,
    joined: watch::Sender<bool>,
    ring: Arc<Notify>,
) {
    let mut attempt = 0u32;
    loop {
        let cfg = cfg_rx.borrow_and_update().clone();
        let Some(cfg) = cfg else {
            let _ = joined.send(false);
            attempt = 0;
            if cfg_rx.changed().await.is_err() {
                return;
            }
            continue;
        };
        // A session ends on error or config change; `changed` flags the latter.
        let did_join = tokio::select! {
            r = session(&cfg, &joined, &ring) => r,
            c = cfg_rx.changed() => {
                if c.is_err() { return; }
                let _ = joined.send(false);
                attempt = 0;
                continue;
            }
        };
        let _ = joined.send(false);
        if did_join {
            attempt = 0;
        }
        let wait = backoff(attempt, jitter());
        crate::applog::log(&format!(
            "realtime disconnected (joined={did_join}); retry in {:.1}s",
            wait.as_secs_f64()
        ));
        attempt = attempt.saturating_add(1);
        tokio::select! {
            _ = sleep(wait) => {}
            c = cfg_rx.changed() => {
                if c.is_err() { return; }
                attempt = 0;
            }
        }
    }
}

/// One connection. Returns whether the channel was ever joined (resets the backoff).
async fn session(cfg: &Realtime, joined: &watch::Sender<bool>, ring: &Notify) -> bool {
    let Some(url) = websocket_url(cfg) else {
        return false;
    };
    let Ok(Ok((mut ws, _))) = timeout(CONNECT_TIMEOUT, tokio_tungstenite::connect_async(url)).await
    else {
        crate::applog::log("realtime connect failed");
        return false;
    };
    crate::applog::log("realtime connected");
    let mut seq = 1u64;
    let join_ref = seq.to_string();
    if ws
        .send(Message::text(join_message(&cfg.topic, &join_ref)))
        .await
        .is_err()
    {
        return false;
    }
    // The one reply we are waiting for, and when to give up on it.
    let mut pending: Option<(String, Instant)> =
        Some((join_ref.clone(), Instant::now() + REPLY_TIMEOUT));
    let mut next_beat = Instant::now() + HEARTBEAT_EVERY;
    let mut ever_joined = false;
    loop {
        let deadline = pending.as_ref().map(|p| p.1);
        tokio::select! {
            msg = ws.next() => {
                let Some(Ok(msg)) = msg else { return ever_joined };
                match msg {
                    Message::Text(t) => match parse_incoming(t.as_str(), &cfg.topic) {
                        Incoming::Reply { msg_ref, ok } => {
                            if pending.as_ref().is_some_and(|p| p.0 == msg_ref) {
                                pending = None;
                                if !ok { return ever_joined; }
                                if msg_ref == join_ref {
                                    ever_joined = true;
                                    let _ = joined.send(true);
                                    crate::applog::log("realtime joined");
                                    // Orders may have arrived while the socket was down:
                                    // ring once so the app refreshes and catches up.
                                    ring.notify_one();
                                }
                            }
                        }
                        Incoming::Broadcast => ring.notify_one(),
                        Incoming::ChannelDown => return ever_joined,
                        Incoming::Other => {}
                    },
                    Message::Close(_) => return ever_joined,
                    _ => {} // pings are answered by tungstenite itself
                }
            }
            _ = sleep_until(next_beat) => {
                next_beat = Instant::now() + HEARTBEAT_EVERY;
                if pending.is_none() {
                    seq += 1;
                    let r = seq.to_string();
                    if ws.send(Message::text(heartbeat_message(&r))).await.is_err() {
                        return ever_joined;
                    }
                    pending = Some((r, Instant::now() + REPLY_TIMEOUT));
                }
            }
            _ = async { sleep_until(deadline.unwrap()).await }, if deadline.is_some() => {
                return ever_joined; // unanswered join/heartbeat: treat as dead
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(url: &str) -> Realtime {
        Realtime {
            url: url.into(),
            anon_key: "sb_pub key+1".into(),
            topic: "pb-shop-abc".into(),
        }
    }

    #[test]
    fn url_derivation() {
        assert_eq!(
            websocket_url(&cfg("https://ref.supabase.co/")).unwrap(),
            "wss://ref.supabase.co/realtime/v1/websocket?apikey=sb_pub%20key%2B1&vsn=1.0.0"
        );
        assert!(websocket_url(&cfg("http://127.0.0.1:9"))
            .unwrap()
            .starts_with("ws://127.0.0.1:9/realtime"));
        assert_eq!(websocket_url(&cfg("ftp://x")), None);
    }

    #[test]
    fn join_and_heartbeat_encoding() {
        let v: serde_json::Value = serde_json::from_str(&join_message("pb-shop-abc", "1")).unwrap();
        assert_eq!(v["topic"], "realtime:pb-shop-abc");
        assert_eq!(v["event"], "phx_join");
        assert_eq!(v["ref"], "1");
        assert_eq!(v["payload"]["config"]["broadcast"]["self"], false);
        assert_eq!(v["payload"]["config"]["presence"]["key"], "");
        assert_eq!(v["payload"]["config"]["private"], false);
        let h: serde_json::Value = serde_json::from_str(&heartbeat_message("7")).unwrap();
        assert_eq!(h["topic"], "phoenix");
        assert_eq!(h["event"], "heartbeat");
        assert_eq!(h["ref"], "7");
    }

    #[test]
    fn incoming_classification() {
        let t = "pb-shop-abc";
        let reply = r#"{"topic":"realtime:pb-shop-abc","event":"phx_reply","payload":{"status":"ok","response":{}},"ref":"1"}"#;
        assert_eq!(
            parse_incoming(reply, t),
            Incoming::Reply {
                msg_ref: "1".into(),
                ok: true
            }
        );
        let bad = r#"{"topic":"realtime:pb-shop-abc","event":"phx_reply","payload":{"status":"error"},"ref":"1"}"#;
        assert_eq!(
            parse_incoming(bad, t),
            Incoming::Reply {
                msg_ref: "1".into(),
                ok: false
            }
        );
        let hb = r#"{"topic":"phoenix","event":"phx_reply","payload":{"status":"ok"},"ref":"2"}"#;
        assert_eq!(
            parse_incoming(hb, t),
            Incoming::Reply {
                msg_ref: "2".into(),
                ok: true
            }
        );
        let b =
            r#"{"topic":"realtime:pb-shop-abc","event":"broadcast","payload":{"event":"changed"}}"#;
        assert_eq!(parse_incoming(b, t), Incoming::Broadcast);
        let other = r#"{"topic":"realtime:other","event":"broadcast","payload":{}}"#;
        assert_eq!(parse_incoming(other, t), Incoming::Other);
        let down = r#"{"topic":"realtime:pb-shop-abc","event":"phx_error","payload":{}}"#;
        assert_eq!(parse_incoming(down, t), Incoming::ChannelDown);
        assert_eq!(parse_incoming("not json", t), Incoming::Other);
    }

    #[test]
    fn backoff_grows_caps_and_jitters() {
        let s = |n, j| backoff(n, j).as_secs_f64();
        assert!((s(0, 1.0) - 1.0).abs() < 1e-9);
        assert!((s(0, 0.0) - 0.8).abs() < 1e-9);
        assert!((s(2, 1.0) - 4.0).abs() < 1e-9);
        assert!((s(4, 1.0) - 16.0).abs() < 1e-9);
        assert!((s(5, 1.0) - 30.0).abs() < 1e-9);
        assert!((s(u32::MAX, 1.0) - 30.0).abs() < 1e-9);
    }
}
