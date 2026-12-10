//! Doorbell client against a local Phoenix-style WebSocket server (no network, no GUI).

use futures_util::{SinkExt, StreamExt};
use printbox::api::Realtime;
use printbox::realtime::Doorbell;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::watch;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;

/// Keep the app log and journal out of the real config folder.
fn quiet() {
    std::env::set_var("PRINTBOX_NO_LOG", "1");
}

const T: Duration = Duration::from_secs(5);

/// Accept one client: expect phx_join, reply ok, then ring once. Holds the socket open until
/// the returned task is aborted (which drops it).
fn serve(listener: TcpListener) -> tokio::task::JoinHandle<()> {
    serve_with(listener, true)
}

fn serve_with(listener: TcpListener, broadcast: bool) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let (sock, _) = listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(sock).await.unwrap();
        while let Some(Ok(Message::Text(t))) = ws.next().await {
            let v: serde_json::Value = serde_json::from_str(t.as_str()).unwrap();
            if v["event"] == "phx_join" {
                assert_eq!(v["topic"], "realtime:pb-shop-test");
                let reply = serde_json::json!({"topic": v["topic"], "event": "phx_reply",
                    "payload": {"status": "ok", "response": {}}, "ref": v["ref"]});
                ws.send(Message::text(reply.to_string())).await.unwrap();
                if !broadcast {
                    continue;
                }
                let ring = serde_json::json!({"topic": v["topic"], "event": "broadcast",
                    "payload": {"event": "changed", "payload": {}, "type": "broadcast"}});
                ws.send(Message::text(ring.to_string())).await.unwrap();
            }
        }
    })
}

async fn wait_for(rx: &mut watch::Receiver<bool>, want: bool) {
    timeout(T, rx.wait_for(|j| *j == want))
        .await
        .expect("timed out waiting for state")
        .unwrap();
}

#[tokio::test]
async fn joins_rings_drops_and_reconnects() {
    quiet();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = serve(listener);

    let bell = Doorbell::spawn();
    let mut joined = bell.joined_watch();
    assert!(!bell.is_joined());
    bell.set_config(Some(Realtime {
        url: format!("http://127.0.0.1:{port}"),
        anon_key: "anon".into(),
        topic: "pb-shop-test".into(),
    }));

    wait_for(&mut joined, true).await;
    timeout(T, bell.rang()).await.expect("no ring");

    // Server vanishes: the client must notice and report NotJoined.
    server.abort();
    let _ = server.await;
    wait_for(&mut joined, false).await;

    // A new server on the same port: the client reconnects on its own (backoff <= 1 s).
    let listener = TcpListener::bind(("127.0.0.1", port)).await.unwrap();
    let server = serve(listener);
    wait_for(&mut joined, true).await;
    timeout(T, bell.rang())
        .await
        .expect("no ring after reconnect");

    // Config removed: disconnects and stays down.
    bell.set_config(None);
    wait_for(&mut joined, false).await;
    server.abort();
}

/// Joining alone rings once (no broadcast from the server), so the app catches up on
/// anything that arrived while the socket was down.
#[tokio::test]
async fn join_rings_without_any_broadcast() {
    quiet();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = serve_with(listener, false);

    let bell = Doorbell::spawn();
    let mut joined = bell.joined_watch();
    bell.set_config(Some(Realtime {
        url: format!("http://127.0.0.1:{port}"),
        anon_key: "anon".into(),
        topic: "pb-shop-test".into(),
    }));
    wait_for(&mut joined, true).await;
    timeout(T, bell.rang()).await.expect("no ring on join");
    // Exactly one: nothing further arrives.
    assert!(timeout(Duration::from_millis(300), bell.rang())
        .await
        .is_err());
    bell.set_config(None);
    server.abort();
}
