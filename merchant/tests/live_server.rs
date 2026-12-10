//! End-to-end contract test against a running dev server (`cd web && npm run dev`).
//! Run: `cargo test --test live_server -- --ignored --nocapture`
//! Server URL from `PQ_TEST_SERVER` (default http://localhost:3000).
//! Shops are created on the website now, so the test needs a fresh activation code of a
//! dev shop in `PQ_TEST_ACTIVATION_CODE` (single use, valid 24 h). Without it the test skips.

use lopdf::{dictionary, Document, Object, Stream};
use printbox::api::{Api, PatchShop, Prices};
use printbox::{files, pdf};
use serde_json::{json, Value};

fn server() -> String {
    std::env::var("PQ_TEST_SERVER")
        .unwrap_or_else(|_| "http://localhost:3000".into())
        .trim_end_matches('/')
        .to_string()
}

/// `pages`-page PDF padded with a junk stream so it is > `min_bytes`.
fn make_pdf(pages: usize, min_bytes: usize) -> Vec<u8> {
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut kids = Vec::new();
    for _ in 0..pages {
        let content = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
        let page = doc.add_object(dictionary! {
            "Type" => "Page", "Parent" => pages_id, "Contents" => content,
            "MediaBox" => vec![0.into(), 0.into(), 200.into(), 200.into()],
        });
        kids.push(Object::Reference(page));
    }
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages", "Kids" => kids, "Count" => pages as i64,
        }),
    );
    if min_bytes > 0 {
        let mut s = Stream::new(dictionary! {}, vec![b'x'; min_bytes]);
        s.allows_compression = false;
        doc.add_object(s);
    }
    let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog);
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

struct Student {
    http: reqwest::Client,
    base: String,
    cookie: Option<String>,
}

impl Student {
    fn new() -> Self {
        Self {
            http: reqwest::Client::new(),
            base: server(),
            cookie: None,
        }
    }

    async fn create_job(&mut self, slug: &str, body: Value) -> (u16, Value) {
        let mut rb = self
            .http
            .post(format!("{}/api/shops/{slug}/jobs", self.base))
            .json(&body);
        if let Some(c) = &self.cookie {
            rb = rb.header("cookie", c);
        }
        let r = rb.send().await.unwrap();
        if let Some(sc) = r.headers().get("set-cookie") {
            let c = sc.to_str().unwrap().split(';').next().unwrap().to_string();
            assert!(c.starts_with("pq_client="), "unexpected cookie {c}");
            self.cookie = Some(c);
        }
        let st = r.status().as_u16();
        (st, r.json().await.unwrap_or(Value::Null))
    }

    /// Resumable upload in two chunks (split at 256 KiB).
    async fn upload(&self, url: &str, data: &[u8]) -> String {
        let total = data.len();
        let split = 256 * 1024;
        assert!(total > split, "test pdf must exceed one chunk");
        let r = self
            .http
            .put(url)
            .header("content-range", format!("bytes 0-{}/{total}", split - 1))
            .body(data[..split].to_vec())
            .send()
            .await
            .unwrap();
        assert_eq!(r.status().as_u16(), 308, "first chunk should be 308");
        let range = r
            .headers()
            .get("range")
            .map(|v| v.to_str().unwrap().to_string());
        assert_eq!(
            range.as_deref(),
            Some(format!("bytes=0-{}", split - 1).as_str())
        );
        let r = self
            .http
            .put(url)
            .header(
                "content-range",
                format!("bytes {split}-{}/{total}", total - 1),
            )
            .body(data[split..].to_vec())
            .send()
            .await
            .unwrap();
        assert!(
            matches!(r.status().as_u16(), 200 | 201),
            "final chunk status {}",
            r.status()
        );
        let v: Value = r.json().await.unwrap();
        v["id"].as_str().expect("final response has id").to_string()
    }

    async fn post(&self, path: &str, body: Value) -> (u16, Value) {
        let r = self
            .http
            .post(format!("{}{path}", self.base))
            .json(&body)
            .send()
            .await
            .unwrap();
        let st = r.status().as_u16();
        (st, r.json().await.unwrap_or(Value::Null))
    }

    /// Full student flow; returns (jobId, statusKey, fileId, token).
    async fn submit_job(
        &mut self,
        slug: &str,
        name: &str,
        data: &[u8],
    ) -> (String, String, String, String) {
        let body = json!({
            "studentName": name, "message": "staple please", "copies": 2, "color": false, "duplex": false,
            "files": [{ "name": "notes.pdf", "size": data.len(), "pages": 3, "pageRange": "1-2" }]
        });
        let (st, v) = self.create_job(slug, body).await;
        assert_eq!(st, 201, "create job: {v}");
        assert_eq!(v["priceP"], 2 * 2 * 300, "price = copies*selected*bwSingle");
        let job_id = v["jobId"].as_str().unwrap().to_string();
        let key = v["statusKey"].as_str().unwrap().to_string();
        let file_id = v["files"][0]["fileId"].as_str().unwrap().to_string();
        let upload_url = v["files"][0]["uploadUrl"].as_str().unwrap().to_string();
        let sid = self.upload(&upload_url, data).await;
        let (st, v) = self
            .post(
                &format!("/api/jobs/{job_id}/files/{file_id}/complete"),
                json!({"statusKey": key, "storageFileId": sid}),
            )
            .await;
        assert_eq!((st, &v["ok"]), (200, &json!(true)), "complete: {v}");
        let (st, v) = self
            .post(
                &format!("/api/jobs/{job_id}/submit"),
                json!({"statusKey": key}),
            )
            .await;
        assert_eq!(st, 200, "submit: {v}");
        let token = v["token"].as_str().unwrap().to_string();
        assert_eq!(v["statusUrl"], format!("/status/{key}"));
        (job_id, key, file_id, token)
    }
}

#[tokio::test]
#[ignore = "needs a running dev server; see file header"]
async fn merchant_and_student_flow() {
    std::env::set_var("PRINTBOX_NO_LOG", "1");
    let Ok(code) = std::env::var("PQ_TEST_ACTIVATION_CODE") else {
        eprintln!(
            "SKIPPED: set PQ_TEST_ACTIVATION_CODE to a fresh activation code \
             (dev shop dashboard -> Activation code) to run this test."
        );
        return;
    };
    let base = server();
    let anon = Api::new(&base, "");
    // A wrong code gets the friendly, oracle-free message.
    let bad_code = anon.activate("2222-2222", "live-test").await.unwrap_err();
    assert_eq!(bad_code.code(), Some("not_found"), "{bad_code:?}");
    let activated = anon
        .activate(&code, "live-test")
        .await
        .expect("activate with PQ_TEST_ACTIVATION_CODE");
    assert!(activated.api_key.starts_with("pq_"));
    let created = activated.shop;
    assert!(!created.dashboard_url.is_empty() && !created.poster_url.is_empty());
    // The code is single use.
    let reuse = anon.activate(&code, "live-test").await.unwrap_err();
    assert_eq!(reuse.code(), Some("not_found"));
    let api = Api::new(&base, &activated.api_key);

    // Shop settings (name, prices, status).
    let prices = Prices {
        bw_single_p: 300,
        bw_double_p: 250,
        color_single_p: 1200,
        color_double_p: 900,
    };
    let shop = api
        .patch_shop(&PatchShop {
            prices: Some(prices),
            status: Some("open".into()),
            ..Default::default()
        })
        .await
        .expect("patch shop");
    assert_eq!(shop.prices, prices);
    let shop = api.get_shop().await.unwrap();
    assert_eq!(shop.name, created.name);
    assert_eq!(shop.slug, created.slug);
    assert_eq!(shop.status, "open");
    assert_eq!(shop.shop_id, created.shop_id);
    // Wrong key is rejected with a parseable error.
    let bad = Api::new(&base, "pq_nope").get_shop().await.unwrap_err();
    assert_eq!(bad.code(), Some("unauthorized"));
    // Heartbeat so students see it open.
    let first = api.jobs().await.unwrap();
    assert_eq!(first.storage.status, "ok");
    assert_eq!(shop.storage.status, "ok");

    // Public shop view.
    let http = reqwest::Client::new();
    let pub_shop: Value = http
        .get(format!("{base}/api/shops/{}", created.slug))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(pub_shop["status"], "open");

    // Student job #1 (5-chunk-free: PDF ~300 KiB, 3 pages, range 1-2).
    let pdf_bytes = make_pdf(3, 300 * 1024);
    let mut student = Student::new();
    let (job_id, key, file_id, token) =
        student.submit_job(&created.slug, "Priya", &pdf_bytes).await;

    // Status page API.
    let st: Value = http
        .get(format!("{base}/api/status/{key}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(st["token"], token);
    assert_eq!(st["status"], "uploaded");

    // Merchant lists jobs.
    let list = api.jobs().await.unwrap();
    assert_eq!(list.shop_status, "open");
    let job = list
        .jobs
        .iter()
        .find(|j| j.job_id == job_id)
        .expect("job listed");
    assert_eq!(job.token.as_deref(), Some(token.as_str()));
    assert_eq!(job.student_name, "Priya");
    assert_eq!(job.message.as_deref(), Some("staple please"));
    assert_eq!(
        (job.copies, job.color, job.duplex, job.price_p),
        (2, false, false, 1200)
    );
    assert_eq!(job.status, "uploaded");
    assert!(!job.page_mismatch);
    assert!(job.submitted_at.is_some());
    let f = &job.files[0];
    assert_eq!(f.file_id, file_id);
    assert_eq!(f.name, "notes.pdf");
    assert_eq!(f.pages, 3);
    assert_eq!(f.page_range.as_deref(), Some("1-2"));
    assert_eq!(f.normalized_range, "1-2");
    assert_eq!(f.selected_pages, 2);
    assert_eq!(f.actual_pages, None);

    // Download via the files module, compare bytes, recount pages.
    files::cleanup_job(&job_id).await;
    let path = files::ensure_downloaded(&api, &job_id, f)
        .await
        .expect("download");
    assert_eq!(std::fs::read(&path).unwrap(), pdf_bytes);
    let p2 = path.clone();
    let n = tokio::task::spawn_blocking(move || pdf::page_count(&p2))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(n, 3);
    assert!(
        !api.page_check(&job_id, &[(file_id.clone(), n)])
            .await
            .unwrap(),
        "no mismatch"
    );
    let list = api.jobs().await.unwrap();
    assert_eq!(
        list.jobs.iter().find(|j| j.job_id == job_id).unwrap().files[0].actual_pages,
        Some(3)
    );

    // Status transitions.
    api.set_status(&job_id, "printing").await.unwrap();
    api.set_status(&job_id, "ready").await.unwrap();
    let st: Value = http
        .get(format!("{base}/api/status/{key}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(st["status"], "ready");
    // Invalid transition ready -> uploaded is a conflict.
    let e = api.set_status(&job_id, "uploaded").await.unwrap_err();
    assert!(e.code().is_some(), "{e:?}");

    // Done: file is deleted server-side.
    api.set_status(&job_id, "done").await.unwrap();
    files::cleanup_job(&job_id).await;
    let access = api.file_access(&job_id, &file_id).await;
    println!("access after done: {access:?}");
    assert!(access.is_err(), "access must fail after done");
    assert!(
        files::ensure_downloaded(&api, &job_id, f).await.is_err(),
        "download must fail after done"
    );
    assert!(
        !api.jobs()
            .await
            .unwrap()
            .jobs
            .iter()
            .any(|j| j.job_id == job_id),
        "done job leaves the queue"
    );

    // Block flow on a second job.
    let (job2, _k2, _f2, _t2) = student
        .submit_job(&created.slug, "Spammer", &pdf_bytes)
        .await;
    api.block(&job2).await.unwrap();
    assert!(!api
        .jobs()
        .await
        .unwrap()
        .jobs
        .iter()
        .any(|j| j.job_id == job2));
    let (st, v) = student
        .create_job(
            &created.slug,
            json!({"studentName":"Spammer","copies":1,"color":false,"duplex":false,
            "files":[{"name":"a.pdf","size":1000,"pages":1,"pageRange":""}]}),
        )
        .await;
    assert_eq!((st, v["error"].as_str()), (403, Some("blocked")), "{v}");

    // Closed shop rejects new jobs.
    api.patch_shop(&PatchShop {
        status: Some("closed".into()),
        ..Default::default()
    })
    .await
    .unwrap();
    let mut fresh = Student::new();
    let (st, v) = fresh
        .create_job(
            &created.slug,
            json!({"studentName":"Late","copies":1,"color":false,"duplex":false,
            "files":[{"name":"a.pdf","size":1000,"pages":1,"pageRange":""}]}),
        )
        .await;
    assert_eq!((st, v["error"].as_str()), (409, Some("shop_closed")), "{v}");
    files::cleanup_job(&job_id).await;

    // Log out revokes this computer's key; it no longer works afterwards.
    api.logout().await.expect("logout");
    let after = api.get_shop().await.unwrap_err();
    assert!(after.is_unauthorized(), "{after:?}");
}
