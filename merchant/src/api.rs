//! Typed client for the merchant API (see docs/SPEC.md).

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::sync::RwLock;
use std::time::Duration;

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum ApiError {
    #[error("{message}")]
    Server {
        status: u16,
        code: String,
        message: String,
    },
    #[error("Cannot reach the server ({0}). Check the internet connection.")]
    Network(String),
    #[error("Unexpected reply from the server: {0}")]
    Decode(String),
}

impl ApiError {
    pub fn code(&self) -> Option<&str> {
        match self {
            ApiError::Server { code, .. } => Some(code),
            _ => None,
        }
    }

    /// True when the server rejected our API key (shop deleted, key revoked).
    pub fn is_unauthorized(&self) -> bool {
        self.code() == Some("unauthorized")
    }
}

#[derive(Deserialize)]
struct ErrorBody {
    error: String,
    message: String,
}

pub fn parse_error(status: u16, body: &[u8]) -> ApiError {
    match serde_json::from_slice::<ErrorBody>(body) {
        Ok(b) => ApiError::Server {
            status,
            code: b.error,
            message: b.message,
        },
        Err(_) => ApiError::Server {
            status,
            code: "http_error".into(),
            message: format!("The server returned an error (HTTP {status})."),
        },
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prices {
    pub bw_single_p: i64,
    pub bw_double_p: i64,
    pub color_single_p: i64,
    pub color_double_p: i64,
}

/// Health of the shop's Google Drive storage (`ok | disconnected | drive_full | error`).
/// Absent on older servers, which parse as healthy.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Storage {
    pub status: String,
    pub message: Option<String>,
    pub fix_url: Option<String>,
}

impl Default for Storage {
    fn default() -> Self {
        Self {
            status: "ok".into(),
            message: None,
            fix_url: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShopInfo {
    pub shop_id: String,
    pub name: String,
    pub slug: String,
    pub public_url: String,
    pub prices: Prices,
    pub status: String,
    #[serde(default)]
    pub storage_driver: String,
    #[serde(default)]
    pub google_connected: bool,
    /// Website dashboard (manage the shop, activation codes). Empty on older servers.
    #[serde(default)]
    pub dashboard_url: String,
    /// Print-ready QR poster page. Empty on older servers.
    #[serde(default)]
    pub poster_url: String,
    #[serde(default)]
    pub storage: Storage,
    /// Supabase Realtime doorbell for this shop; absent/null on older servers or when disabled.
    #[serde(default)]
    pub realtime: Option<Realtime>,
}

/// Where to listen for the "something changed" doorbell (see the Realtime section of the spec).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Realtime {
    pub url: String,
    pub anon_key: String,
    pub topic: String,
}

/// `POST /api/merchant/maintenance` reply (counts of what the server cleaned up).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Maintenance {
    pub retried: u32,
    pub expired: u32,
    pub purged: u32,
    pub storage_checked: u32,
}

/// `POST /api/merchant/activate` reply.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activated {
    pub api_key: String,
    pub shop: ShopInfo,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ActivateReq<'a> {
    code: &'a str,
    device_name: &'a str,
}

/// Subset of fields for `PATCH /api/merchant/shop`.
#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchShop {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prices: Option<Prices>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobFile {
    pub file_id: String,
    pub name: String,
    pub pages: u32,
    pub page_range: Option<String>,
    pub normalized_range: String,
    pub selected_pages: u32,
    pub actual_pages: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub job_id: String,
    pub token: Option<String>,
    pub student_name: String,
    pub message: Option<String>,
    pub copies: u32,
    pub color: bool,
    pub duplex: bool,
    pub price_p: i64,
    pub status: String,
    pub page_mismatch: bool,
    pub submitted_at: Option<String>,
    /// When the job was marked done (only on the `recent` list).
    #[serde(default)]
    pub done_at: Option<String>,
    /// Payment mode/status; absent from very old servers.
    #[serde(default)]
    pub payment: Option<JobPayment>,
    pub files: Vec<JobFile>,
}

/// `payment` of a job: `counter`/`upi` and `pending`/`paid`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct JobPayment {
    pub mode: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobsResponse {
    pub server_time: String,
    pub shop_status: String,
    pub jobs: Vec<Job>,
    /// Last finished (`done`) jobs, newest first. Older servers do not send it.
    #[serde(default)]
    pub recent: Vec<Job>,
    #[serde(default)]
    pub storage: Storage,
    #[serde(default)]
    pub realtime: Option<Realtime>,
}

/// `GET /api/merchant/summary` (Asia/Kolkata day). Older servers answer 404.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub today_done_count: u32,
    pub today_earnings_p: i64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct FileAccess {
    pub url: String,
    pub authorization: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PageCheckFile<'a> {
    file_id: &'a str,
    actual_pages: u32,
}

#[derive(Serialize)]
struct PageCheckReq<'a> {
    files: Vec<PageCheckFile<'a>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageCheckResp {
    page_mismatch: bool,
}

#[derive(Deserialize)]
struct OkResp {}

#[cfg(test)]
mod okresp_tests {
    use super::*;

    #[test]
    fn ok_reply_tolerates_extra_fields() {
        assert!(serde_json::from_str::<OkResp>(r#"{"ok":true,"alreadyInState":true}"#).is_ok());
    }
}

static CLIENT: RwLock<Option<reqwest::Client>> = RwLock::new(None);

/// Builds a client that never funnels everything through one long-lived multiplexed
/// connection: HTTP/1.1 only, short idle pool, TCP keepalive so dead sockets are noticed.
fn build_client() -> reqwest::Client {
    reqwest::Client::builder()
        .http1_only()
        .tcp_keepalive(Duration::from_secs(15))
        .pool_idle_timeout(Duration::from_secs(20))
        .pool_max_idle_per_host(2)
        .connect_timeout(CONNECT_TIMEOUT)
        .user_agent(concat!("printbox/", env!("CARGO_PKG_VERSION")))
        .build()
        .unwrap_or_default()
}

fn shared_client() -> reqwest::Client {
    if let Some(c) = CLIENT.read().unwrap_or_else(|e| e.into_inner()).as_ref() {
        return c.clone();
    }
    CLIENT
        .write()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(build_client)
        .clone()
}

/// Drop the shared client (and with it every pooled connection) so the next request opens
/// a brand-new connection. Called after any network-class failure.
pub fn reset_client() {
    crate::applog::log("client reset");
    *CLIENT.write().unwrap_or_else(|e| e.into_inner()) = None;
}

#[derive(Clone)]
pub struct Api {
    /// Own pool (`fresh`); otherwise the current shared client is fetched per request.
    own: Option<reqwest::Client>,
    timeout: Duration,
    base: String,
    key: String,
}

const TIMEOUT: Duration = Duration::from_secs(12);
/// Whole-request limit for the maintenance call (the server allows it up to 60 s).
pub const MAINTENANCE_TIMEOUT: Duration = Duration::from_secs(60);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// Whole-request limit for file downloads (large PDFs on slow connections).
pub const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);

impl Api {
    pub fn new(server_url: &str, api_key: &str) -> Self {
        Self {
            own: None,
            timeout: TIMEOUT,
            base: server_url.trim().trim_end_matches('/').to_string(),
            key: api_key.to_string(),
        }
    }

    /// Same as `new` but with its own connection pool (for use on a separate runtime).
    pub fn fresh(server_url: &str, api_key: &str) -> Self {
        Self {
            own: Some(build_client()),
            ..Self::new(server_url, api_key)
        }
    }

    /// Plain HTTP client (used for file downloads, which need no total timeout).
    pub fn http(&self) -> reqwest::Client {
        self.client()
    }

    fn client(&self) -> reqwest::Client {
        self.own.clone().unwrap_or_else(shared_client)
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    fn req(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        self.client()
            .request(method, self.url(path))
            .bearer_auth(&self.key)
            .timeout(self.timeout)
    }

    async fn send<T: DeserializeOwned>(rb: reqwest::RequestBuilder) -> Result<T, ApiError> {
        let resp = rb.send().await.map_err(network_err)?;
        let status = resp.status();
        let bytes = resp.bytes().await.map_err(network_err)?;
        if status.is_success() {
            serde_json::from_slice(&bytes).map_err(|e| ApiError::Decode(e.to_string()))
        } else {
            Err(parse_error(status.as_u16(), &bytes))
        }
    }

    /// Exchange an activation code for this computer's API key (no auth). `code` may be
    /// formatted any way; it is normalized first.
    pub async fn activate(&self, code: &str, device_name: &str) -> Result<Activated, ApiError> {
        let code = crate::activation::normalize(code);
        let rb = self
            .client()
            .post(self.url("/api/merchant/activate"))
            .timeout(self.timeout)
            .json(&ActivateReq {
                code: &code,
                device_name,
            });
        Self::send(rb).await
    }

    /// Revoke this computer's key on the server (it also closes the shop).
    pub async fn logout(&self) -> Result<(), ApiError> {
        Self::send::<OkResp>(self.req(reqwest::Method::POST, "/api/merchant/logout"))
            .await
            .map(|_| ())
    }

    pub async fn get_shop(&self) -> Result<ShopInfo, ApiError> {
        Self::send(self.req(reqwest::Method::GET, "/api/merchant/shop")).await
    }

    pub async fn patch_shop(&self, patch: &PatchShop) -> Result<ShopInfo, ApiError> {
        Self::send(
            self.req(reqwest::Method::PATCH, "/api/merchant/shop")
                .json(patch),
        )
        .await
    }

    pub async fn jobs(&self) -> Result<JobsResponse, ApiError> {
        Self::send(self.req(reqwest::Method::GET, "/api/merchant/jobs")).await
    }

    pub async fn summary(&self) -> Result<Summary, ApiError> {
        Self::send(self.req(reqwest::Method::GET, "/api/merchant/summary")).await
    }

    pub async fn file_access(&self, job_id: &str, file_id: &str) -> Result<FileAccess, ApiError> {
        let path = format!("/api/merchant/jobs/{job_id}/files/{file_id}/access");
        Self::send(self.req(reqwest::Method::GET, &path)).await
    }

    pub async fn page_check(
        &self,
        job_id: &str,
        actual: &[(String, u32)],
    ) -> Result<bool, ApiError> {
        let body = PageCheckReq {
            files: actual
                .iter()
                .map(|(id, n)| PageCheckFile {
                    file_id: id,
                    actual_pages: *n,
                })
                .collect(),
        };
        let path = format!("/api/merchant/jobs/{job_id}/page-check");
        let r: PageCheckResp =
            Self::send(self.req(reqwest::Method::POST, &path).json(&body)).await?;
        Ok(r.page_mismatch)
    }

    pub async fn set_status(&self, job_id: &str, status: &str) -> Result<(), ApiError> {
        let path = format!("/api/merchant/jobs/{job_id}/status");
        let body = serde_json::json!({ "status": status });
        Self::send::<OkResp>(self.req(reqwest::Method::POST, &path).json(&body))
            .await
            .map(|_| ())
    }

    /// Ask the server to run housekeeping for this shop (expiry, purge, storage check). Can take
    /// a while on the server, so it has its own longer timeout.
    pub async fn run_maintenance(&self) -> Result<Maintenance, ApiError> {
        Self::send(
            self.req(reqwest::Method::POST, "/api/merchant/maintenance")
                .timeout(MAINTENANCE_TIMEOUT),
        )
        .await
    }

    pub async fn block(&self, job_id: &str) -> Result<(), ApiError> {
        let path = format!("/api/merchant/jobs/{job_id}/block");
        Self::send::<OkResp>(self.req(reqwest::Method::POST, &path))
            .await
            .map(|_| ())
    }
}

/// Network-class failure: also discard the pooled connections so the retry starts clean.
fn network_err(e: reqwest::Error) -> ApiError {
    reset_client();
    ApiError::Network(short(e))
}

fn short(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "timed out".into()
    } else if e.is_connect() {
        "connection failed".into()
    } else {
        e.without_url().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_body() {
        let e = parse_error(409, br#"{"error":"conflict","message":"Nope"}"#);
        assert_eq!(e.code(), Some("conflict"));
        assert_eq!(e.to_string(), "Nope");
        let e = parse_error(502, b"<html>");
        assert_eq!(e.code(), Some("http_error"));
    }

    #[test]
    fn storage_parses_and_defaults() {
        let old: JobsResponse =
            serde_json::from_str(r#"{"serverTime":"t","shopStatus":"open","jobs":[]}"#).unwrap();
        assert_eq!(old.storage.status, "ok");
        let new: JobsResponse = serde_json::from_str(
            r#"{"serverTime":"t","shopStatus":"open","jobs":[],
            "storage":{"status":"drive_full","message":"Full","fixUrl":"https://h/x"}}"#,
        )
        .unwrap();
        assert_eq!(new.storage.status, "drive_full");
        assert_eq!(new.storage.fix_url.as_deref(), Some("https://h/x"));
        let partial: Storage = serde_json::from_str(r#"{"message":null}"#).unwrap();
        assert_eq!(partial.status, "ok");
    }

    #[test]
    fn jobs_response_matches_spec() {
        let json = r#"{ "serverTime": "2026-01-01T00:00:00Z", "shopStatus": "open",
          "jobs": [ { "jobId": "u1", "token": "A-17", "studentName": "Priya", "message": "staple please",
            "copies": 2, "color": false, "duplex": true, "priceP": 7200, "status": "uploaded",
            "pageMismatch": false, "submittedAt": "2026-01-01T00:00:00Z",
            "payment": { "mode": "counter", "status": "pending" },
            "files": [ { "fileId": "f1", "name": "notes.pdf", "pages": 24, "pageRange": null,
                         "normalizedRange": "1-24", "selectedPages": 24, "actualPages": null } ] } ] }"#;
        let r: JobsResponse = serde_json::from_str(json).unwrap();
        assert_eq!(r.jobs[0].token.as_deref(), Some("A-17"));
        assert_eq!(r.jobs[0].files[0].normalized_range, "1-24");
        assert_eq!(r.jobs[0].price_p, 7200);
        let pay = r.jobs[0].payment.as_ref().unwrap();
        assert_eq!(
            (pay.mode.as_str(), pay.status.as_str()),
            ("counter", "pending")
        );
        // `recent` is additive: absent on older servers
        assert!(r.recent.is_empty());
    }

    #[test]
    fn jobs_response_with_recent_done_jobs() {
        let json = r#"{ "serverTime": "t", "shopStatus": "open", "jobs": [],
          "recent": [ { "jobId": "d1", "token": "A-3", "studentName": "Ritu", "message": null,
            "copies": 1, "color": false, "duplex": false, "priceP": 600, "status": "done",
            "pageMismatch": false, "submittedAt": "2026-01-01T00:00:00Z",
            "doneAt": "2026-01-01T00:20:00Z", "payment": null,
            "files": [ { "fileId": "f", "name": "t.pdf", "pages": 6, "pageRange": null,
                         "normalizedRange": "1-6", "selectedPages": 6, "actualPages": null } ] } ] }"#;
        let r: JobsResponse = serde_json::from_str(json).unwrap();
        assert_eq!(r.recent.len(), 1);
        assert_eq!(r.recent[0].status, "done");
        assert_eq!(r.recent[0].done_at.as_deref(), Some("2026-01-01T00:20:00Z"));
        assert!(r.recent[0].payment.is_none());
    }

    #[test]
    fn shop_and_patch_shapes() {
        let json = r#"{ "shopId": "u", "name": "Ravi", "slug": "k3x9ab2q", "publicUrl": "https://h/s/k3x9ab2q",
          "prices": { "bwSingleP": 200, "bwDoubleP": 150, "colorSingleP": 1000, "colorDoubleP": 800 },
          "status": "open", "storageDriver": "gdrive", "googleConnected": true,
          "dashboardUrl": "https://h/dashboard", "posterUrl": "https://h/dashboard/poster" }"#;
        let s: ShopInfo = serde_json::from_str(json).unwrap();
        assert_eq!(s.prices.color_double_p, 800);
        assert!(s.google_connected);
        assert_eq!(s.dashboard_url, "https://h/dashboard");
        assert_eq!(s.poster_url, "https://h/dashboard/poster");

        // Older shape (with prepay/upi, without the new urls) still parses.
        let old = r#"{ "shopId": "u", "name": "Ravi", "slug": "k", "publicUrl": "https://h/s/k",
          "prices": { "bwSingleP": 1, "bwDoubleP": 1, "colorSingleP": 1, "colorDoubleP": 1 },
          "prepayRequired": true, "upiId": "a@b", "status": "closed" }"#;
        let o: ShopInfo = serde_json::from_str(old).unwrap();
        assert!(o.dashboard_url.is_empty() && o.poster_url.is_empty());

        let p = PatchShop {
            name: Some("X".into()),
            ..Default::default()
        };
        assert_eq!(serde_json::to_string(&p).unwrap(), r#"{"name":"X"}"#);
        let p = PatchShop {
            status: Some("open".into()),
            ..Default::default()
        };
        assert_eq!(serde_json::to_string(&p).unwrap(), r#"{"status":"open"}"#);
    }

    #[test]
    fn summary_shape() {
        let s: Summary = serde_json::from_str(
            r#"{ "todayDoneCount": 4, "todayEarningsP": 12050, "todayPaidP": 9000 }"#,
        )
        .unwrap();
        assert_eq!((s.today_done_count, s.today_earnings_p), (4, 12050));
    }

    #[test]
    fn activate_shapes() {
        let body = ActivateReq {
            code: "7K3Q9M2D",
            device_name: "SHOP-PC",
        };
        assert_eq!(
            serde_json::to_string(&body).unwrap(),
            r#"{"code":"7K3Q9M2D","deviceName":"SHOP-PC"}"#
        );
        let a: Activated = serde_json::from_str(
            r#"{ "apiKey": "pq_abc", "shop": { "shopId": "u", "name": "Ravi", "slug": "k",
              "publicUrl": "https://h/s/k", "status": "closed",
              "prices": { "bwSingleP": 1, "bwDoubleP": 1, "colorSingleP": 1, "colorDoubleP": 1 },
              "dashboardUrl": "https://h/dashboard", "posterUrl": "https://h/dashboard/poster" } }"#,
        )
        .unwrap();
        assert_eq!(a.api_key, "pq_abc");
        assert_eq!(a.shop.name, "Ravi");
        let e = parse_error(
            404,
            br#"{"error":"not_found","message":"That code isn't right. Check it on your Printbox dashboard."}"#,
        );
        assert!(e.to_string().starts_with("That code isn't right"));
    }

    #[test]
    fn page_check_body() {
        let body = PageCheckReq {
            files: vec![PageCheckFile {
                file_id: "f",
                actual_pages: 3,
            }],
        };
        assert_eq!(
            serde_json::to_string(&body).unwrap(),
            r#"{"files":[{"fileId":"f","actualPages":3}]}"#
        );
    }

    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    /// Minimal keep-alive HTTP/1.1 server answering every request with `{}`.
    async fn tiny_server() -> std::net::SocketAddr {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = l.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = l.accept().await.unwrap();
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 8192];
                    loop {
                        match sock.read(&mut buf).await {
                            Ok(0) | Err(_) => return,
                            Ok(_) => {}
                        }
                        let resp = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\n\r\n{}";
                        if sock.write_all(resp.as_bytes()).await.is_err() {
                            return;
                        }
                    }
                });
            }
        });
        addr
    }

    /// TCP proxy. Bumping `epoch` blackholes every connection accepted before the bump
    /// (bytes are swallowed, sockets stay open); new connections forward normally.
    async fn proxy(
        upstream: std::net::SocketAddr,
        epoch: Arc<AtomicUsize>,
    ) -> std::net::SocketAddr {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = l.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let (client, _) = l.accept().await.unwrap();
                let born = epoch.load(Ordering::SeqCst);
                let server = TcpStream::connect(upstream).await.unwrap();
                let (mut cr, mut cw) = client.into_split();
                let (mut sr, mut sw) = server.into_split();
                let e1 = epoch.clone();
                tokio::spawn(async move {
                    let mut b = vec![0u8; 8192];
                    while let Ok(n) = cr.read(&mut b).await {
                        if n == 0 {
                            break;
                        }
                        if e1.load(Ordering::SeqCst) == born && sw.write_all(&b[..n]).await.is_err()
                        {
                            break;
                        }
                    }
                });
                let e2 = epoch.clone();
                tokio::spawn(async move {
                    let mut b = vec![0u8; 8192];
                    while let Ok(n) = sr.read(&mut b).await {
                        if n == 0 {
                            break;
                        }
                        if e2.load(Ordering::SeqCst) == born && cw.write_all(&b[..n]).await.is_err()
                        {
                            break;
                        }
                    }
                });
            }
        });
        addr
    }

    #[tokio::test]
    async fn recovers_after_connection_silently_dies() {
        reset_client();
        let epoch = Arc::new(AtomicUsize::new(0));
        let addr = proxy(tiny_server().await, epoch.clone()).await;
        let mut api = Api::new(&format!("http://{addr}"), "k");
        api.timeout = Duration::from_millis(800);

        api.logout().await.expect("first request works");
        api.logout().await.expect("pooled connection reused");

        // The pooled connection now silently dies (no FIN, no RST).
        epoch.fetch_add(1, Ordering::SeqCst);
        let err = api.logout().await.expect_err("dead connection must fail");
        assert!(matches!(err, ApiError::Network(_)), "{err:?}");

        // The network error reset the shared client: the next request uses a new connection.
        api.logout().await.expect("recovers on a fresh connection");
    }
}
