# Printbox — V1 Technical Spec (shared contract)

This file is the **contract** between `web/` (Next.js site + API) and
`merchant/` (Dioxus desktop app). Both sides MUST follow it exactly. Change it here first if a change is needed.

## Repo layout

```
docs/SPEC.md        this file
web/                Next.js (App Router, TypeScript, npm) — student site + all API routes
merchant/           Rust, Dioxus desktop — shop owner's queue app (Windows target, builds on Linux for dev)
```

## Core decisions

- Money is always **integer paise** (`₹1 = 100`). JSON field names end in `P` (e.g. `priceP`).
- All JSON is camelCase. Timestamps are ISO-8601 UTC strings.
- File bytes never pass through the server in `gdrive` mode. The server only creates upload sessions, verifies, and deletes.
- Storage is behind an interface with two drivers selected by `STORAGE_DRIVER`:
  - `gdrive` — Google Drive API, scope `https://www.googleapis.com/auth/drive.file` only.
  - `local` — dev/test driver that stores files in `web/.data/files/` and **emulates the Drive resumable upload
    protocol** at `/api/dev-storage/...`, so the browser upload client is identical for both drivers.
- Live updates in V1 = polling (merchant every 3 s, student status page every 5 s). Server push is later.
- A shop is **open** when `status = 'open'` and storage is ok (store-and-forward; see below). `lastSeenAt` within **150 s** only means the app is online.
  Effective status exposed to students: `open | paused | closed`.

## Data model (Postgres, Drizzle ORM)

```
shop
  id              uuid pk
  name            text
  slug            text unique          -- 8 chars [a-z0-9], random, used in /s/{slug}
  api_key_hash    text                 -- sha256 hex of the merchant API key
  price_bw_single_p    int default 200 -- per printed page side
  price_bw_double_p    int default 150
  price_color_single_p int default 1000
  price_color_double_p int default 800
  prepay_required bool default false
  upi_id          text null
  status          text default 'closed'  -- open | paused | closed (owner's switch)
  last_seen_at    timestamptz null
  google_refresh_token_enc text null   -- AES-256-GCM, key from TOKEN_ENC_KEY
  drive_folder_id text null
  token_day       date null            -- token counter resets daily (shop-local = Asia/Kolkata)
  token_counter   int default 0
  created_at      timestamptz

job
  id              uuid pk
  shop_id         uuid fk
  token           text null            -- e.g. "A-17"; assigned at submit
  status_key      text unique          -- 32 hex chars (128-bit random); private status link
  client_id       text                 -- anonymous browser id from cookie `pq_client`
  student_name    text                 -- 1..40 chars, trimmed
  message         text null            -- 0..200 chars
  copies          int                  -- 1..50
  color           bool
  duplex          bool
  price_p         int
  page_mismatch   bool default false   -- set by merchant recheck
  status          text                 -- pending_upload | uploaded | printing | ready | done | expired | blocked
  created_at      timestamptz
  submitted_at    timestamptz null
  done_at         timestamptz null    -- set when status becomes done
  updated_at      timestamptz

job_file
  id              uuid pk
  job_id          uuid fk
  name            text                 -- original filename, <=120 chars
  size_bytes      bigint
  pages           int                  -- total pages in the PDF as counted in the browser
  page_range      text null            -- null/"" = all pages; syntax below
  selected_pages  int                  -- pages that will print (per copy)
  storage_file_id text null            -- Drive file id (or local id) once uploaded
  upload_expires_at timestamptz        -- created_at + 30 min; completion after this is rejected
  uploaded        bool default false
  actual_pages    int null             -- set by merchant recheck
  deleted         bool default false

payment                                -- at most ONE row per job (unique job_id) => never charged twice
  id              uuid pk
  job_id          uuid unique fk
  mode            text                 -- counter | upi
  amount_p        int
  status          text                 -- pending | paid
  confirmed_at    timestamptz null

blocked_client
  shop_id, client_id  (pk)
  created_at
```

## Shared business rules (implement identically in TS and Rust; both have unit tests)

### Page range
- Input string, whitespace ignored. Empty/null = all pages `1..=total`.
- Comma-separated parts; each part is `N` or `N-M` with `1 <= N <= M <= total`.
- Invalid (non-numeric, N>M, 0, out of bounds, empty part) => error.
- `selectedPages` = count of **distinct** pages covered (overlaps counted once).
- Examples (total=10): `""`→10, `"1-3,5"`→4, `"1-3,2-4"`→4, `"10"`→1, `"0"`→err, `"3-2"`→err, `"11"`→err, `"1,,2"`→err, `"a"`→err.
- Normalized form (sent to printer): sorted, merged ranges joined by `,` e.g. `"1-4,7"`.

### Price
```
rate = color ? (duplex ? color_double : color_single) : (duplex ? bw_double : bw_single)
priceP = copies * sum(file.selectedPages) * rate
```
The server always recomputes price from shop prices; the client value is display-only.

### Token
`{letter}-{n}`: letter = `ABCDEFGHIJKLMNOPQRSTUVWXYZ`[dayOfYear(Asia/Kolkata) % 26], n = daily counter starting at 1.
Counter is per shop, reset when `token_day` != today (Asia/Kolkata). Increment atomically (single UPDATE ... RETURNING).

### Limits
- PDF only (`application/pdf`, `.pdf`); max **50 MB** per file; max **10 files** per job.
- Upload sessions expire after **30 min**. Jobs not `done` after **24 h** from submit become `expired` and files are deleted.
  `pending_upload` jobs older than 1 h are deleted (rows + any stored files).

## Public API (student site)

Errors everywhere: HTTP 4xx/5xx with `{ "error": "<code>", "message": "<human text>" }`.
Codes: `not_found`, `shop_closed`, `shop_paused`, `invalid_input`, `too_large`, `blocked`, `expired`, `unauthorized`, `conflict`.

`GET /api/shops/{slug}` →
```json
{ "name": "Ravi Xerox", "status": "open", "queueLength": 3,
  "prices": { "bwSingleP": 200, "bwDoubleP": 150, "colorSingleP": 1000, "colorDoubleP": 800 },
  "prepayRequired": false, "upiId": null }
```
`queueLength` = jobs with status `uploaded|printing`. `upiId` only returned if prepayRequired.

`POST /api/shops/{slug}/jobs` (sets/reads cookie `pq_client`, httpOnly, 1 year) body:
```json
{ "studentName": "Priya", "message": "staple please", "copies": 2, "color": false, "duplex": true,
  "files": [ { "name": "notes.pdf", "size": 1234567, "pages": 24, "pageRange": "" } ] }
```
→ 201
```json
{ "jobId": "uuid", "statusKey": "hex32", "priceP": 7200,
  "files": [ { "fileId": "uuid", "uploadUrl": "https://...", "expiresAt": "..." } ] }
```
Rejects: shop not open (`shop_closed`/`shop_paused`, 409), blocked client (403 `blocked`), invalid input (400).
`uploadUrl` is a Drive resumable session URI (gdrive) or `{PUBLIC_BASE_URL}/api/dev-storage/upload/{sessionId}` (local).

`POST /api/jobs/{jobId}/files/{fileId}/complete` body `{ "statusKey": "...", "storageFileId": "..." }`
→ 200 `{ "ok": true }`. Server verifies via storage that the file exists, size matches `size_bytes`, mime is PDF,
and (gdrive) it is inside the shop folder. Rejects after `upload_expires_at` (410 `expired`). Idempotent.

`POST /api/jobs/{jobId}/submit` body `{ "statusKey": "..." }` → 200 `{ "token": "A-17", "statusUrl": "/status/{statusKey}" }`.
Requires all files uploaded. Assigns token, status `uploaded`, `submitted_at`. Creates payment row
(`mode` = `upi` if prepayRequired else `counter`, `status` pending). Idempotent (returns same token).

`GET /api/status/{statusKey}` →
```json
{ "token": "A-17", "shopName": "Ravi Xerox", "status": "uploaded", "priceP": 7200,
  "payment": { "mode": "counter", "status": "pending" },
  "upi": { "id": "ravi@upi", "link": "upi://pay?pa=ravi%40upi&pn=Ravi%20Xerox&am=72.00&cu=INR&tn=A-17" },
  "positionInQueue": 2,
  "files": [ { "name": "notes.pdf", "selectedPages": 24 } ],
  "copies": 2, "color": false, "duplex": true, "createdAt": "..." }
```
`upi` only when payment mode is `upi` and pending. `positionInQueue` only while `uploaded`.

### Resumable upload protocol (what the browser does; same for both drivers)
- Chunk size 8 MiB (multiple of 256 KiB). `PUT uploadUrl` with `Content-Range: bytes {start}-{end}/{total}`.
- Response `308` = chunk accepted; `Range: bytes=0-{last}` header tells the next offset (absent => 0).
- Final chunk response `200`/`201` with JSON body containing `"id"` = storageFileId.
- On network error/5xx: wait (1,2,4,8,16 s, max 8 tries), then `PUT` with empty body and
  `Content-Range: bytes */{total}` to query the offset, and resume from there.
- Local driver must honour exactly this (including CORS-free same-origin use and the `Range` header).

## Store-and-forward (SUPERSEDES heartbeat-gated open status)

Students can send files even when the shop's desktop app is offline. Files already go to the shop's Google Drive, so
they wait there; the app lists all uploaded jobs on its next poll and prints them.

- `effectiveStatus(shop)` no longer depends on the heartbeat: `storage_status != ok` -> `closed`, otherwise the owner's
  chosen status (`open | paused | closed`). Paused and closed still reject `POST /api/shops/{slug}/jobs`.
- `shopOnline` = any non-revoked `device` of the shop has `last_seen_at` within 150 s (`exists` subquery folded into the
  shop / status reads). `shop.last_seen_at` is no longer written (hot row); the column is kept, unused. Informational only.
- `GET /api/shops/{slug}` adds `online: boolean`; `GET /api/status/{statusKey}` adds `shopOnline: boolean`.
- Student page: open + offline shows "Open" with a note that the shop's computer is offline and the order prints when
  they are back; the wait estimate is hidden; upload stays enabled. Status page shows a reassuring note while the job
  is waiting and the shop is offline.
- The 24 h expiry cron is unchanged: jobs never printed within 24 h are expired and their files deleted.
- The desktop app no longer sets the shop to closed when it exits (the "On window close: PATCH status=closed" rule is
  void). The dashboard says orders are accepted while the app is closed.

## Merchant onboarding v2 — website signup + activation code (SUPERSEDES older parts below)

Flow: shop owner opens the website → **Sign up with Google** (one consent: identity + `drive.file`) → server
creates the shop, its Drive folder "Printbox", stores the encrypted refresh token → owner names the shop →
**dashboard** shows: Download Printbox for Windows, a one-time **activation code**, the QR poster and shop link.
Owner installs the app and types the code → app receives its API key + shop info and is ready (then picks a printer).
The app never creates shops and never talks to Google for setup.

**Payments are out of scope for now**: no UPI, no prepay, no "Mark paid" in any UI. DB columns/tables for payment
and `prepay_required`/`upi_id` may stay but are unused; `POST /jobs/{id}/submit` still creates a `counter` payment
row (harmless). Students see "Pay at the counter when you collect". Remove prepay/UPI from PATCH validation UI paths.

### Data model additions
```
shop  + google_sub text unique null, + google_email text null, + setup_complete bool default false
device                                  -- one row per activated app install
  id uuid pk, shop_id fk, name text (e.g. Windows hostname, <=60), api_key_hash text unique,
  created_at, last_seen_at null, revoked_at null
activation_code
  id uuid pk, shop_id fk, code_hash text unique (sha256 of normalized code), expires_at, used_at null,
  used_by_device_id null, created_at
```
`shop.api_key_hash` is retired: migrate any existing value into a `device` row (name "Migrated"), then merchant
auth = lookup `device` by sha256(apiKey) where `revoked_at is null`; updates `device.last_seen_at` and
(throttled to ~15 s, skip-locked) on `GET /api/merchant/jobs`; the shop row is not touched.

### Activation code
Format `XXXX-XXXX` from alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no 0/O/1/I/L). Input normalization:
uppercase, strip spaces and dashes, then must be 8 chars. Single use, expires **24 h** after creation. Creating a
new code invalidates unused older codes for that shop. Stored only as sha256.

`POST /api/merchant/activate` (no auth) body `{ "code": "7K3Q-9M2D", "deviceName": "SHOP-PC" }` →
200 `{ "apiKey": "pq_...", "shop": <same shape as GET /api/merchant/shop> }`.
Errors: 400 `invalid_input` (bad format), 404 `not_found` with message "That code isn't right. Check it on your
Printbox dashboard." (unknown, used or expired — same message, no oracle). Marks code used, creates device.

`GET /api/merchant/shop` shape becomes:
```json
{ "shopId": "uuid", "name": "...", "slug": "...", "publicUrl": "...",
  "prices": { "bwSingleP": 200, "bwDoubleP": 150, "colorSingleP": 1000, "colorDoubleP": 800 },
  "status": "open", "storageDriver": "gdrive", "googleConnected": true,
  "dashboardUrl": "https://host/dashboard", "posterUrl": "https://host/dashboard/poster" }
```
`PATCH /api/merchant/shop`: subset of `{ name, prices, status }`.
`POST /api/merchant/logout` (auth) → revokes this device's key, best-effort sets shop status closed → `{ "ok": true }`.
**Removed**: `POST /api/merchant/shops`, `POST /api/merchant/google/connect`, `POST /api/merchant/jobs/{id}/paid`
(return 404/410). Jobs list may keep the `payment` field; the app ignores it.

### Website auth + dashboard (web only)
- `GET /api/auth/google/start?mode=signup|signin` → Google OAuth (`openid email profile drive.file`,
  `access_type=offline`; `prompt=consent` when the shop has no refresh token yet or mode=signup, else
  `select_account`). Signed 10-min `state` (+ PKCE). Callback `GET /api/auth/google/callback`: verify id_token
  (aud, iss, exp) → find shop by `google_sub` or create it → store refresh token if returned → create Drive
  folder if missing → set session → redirect `/dashboard/setup` if `!setup_complete` else `/dashboard`.
  **Google Cloud redirect URI changes to `/api/auth/google/callback`.**
- Session: cookie `pb_session` = HMAC-signed `{shopId, exp}` (30 days), httpOnly, SameSite=Lax, Secure on https.
  `POST /api/auth/logout` clears it.
- Dev login: when `GOOGLE_CLIENT_ID` is unset and `NODE_ENV !== "production"`, the sign-up/sign-in page shows
  "Continue as a test shop (dev)" → `POST /api/auth/dev-login` creates/reuses a dev shop with local storage.
- Pages: `/signup` and `/signin` (one Google button each + explanation of the Drive permission: "Printbox only
  sees files it creates"), `/dashboard/setup` (shop name + prices with defaults → setup_complete), `/dashboard`:
  1) shop status (Open/Paused/Closed from heartbeat; "Open the Printbox app to start taking orders"),
  2) **Download Printbox for Windows** button (`NEXT_PUBLIC_APP_DOWNLOAD_URL`, default GitHub latest release),
  3) **Activation code** card: big code, copy button, "expires in 23 h", "Get a new code",
  4) **QR poster** preview + "Print poster" (`/dashboard/poster`, A4 print-ready page) + copy shop link,
  5) Connected computers (name, last seen, "Disconnect" = revoke), 6) Prices (editable), Sign out.
  Dashboard routes require the session; mutations go through route handlers or server actions with CSRF-safe
  same-origin checks.

## Production hardening (Supabase + Vercel + merchant Google Drive)

Goal: nothing breaks unless a human deliberately breaks it, and when something does break it is detected
early, healed automatically where possible, and explained with ONE clear fix action everywhere.

### Database: Supabase Postgres
- `DATABASE_URL` = Supabase **transaction pooler** (port 6543) for the app: postgres-js with `prepare: false`,
  small pool (`max: 1`–`3`) suitable for serverless. `DIRECT_URL` = session/direct connection (port 5432) used
  only by `npm run db:migrate`. All migrations idempotent and run in CI/deploy, never on request in production.

### Storage health (per shop)
New shop columns: `storage_status text default 'ok'` (`ok | disconnected | drive_full | error`),
`storage_status_at timestamptz`, `storage_checked_at timestamptz`.
- `invalid_grant` on token refresh (revoked / expired / password policy) → `disconnected`.
- Drive 403 `storageQuotaExceeded` → `drive_full`. Other persistent Drive 5xx after retries → `error` (auto-clears
  on next success). Any successful Drive call sets `ok`.
- **Self-heal**: if the Printbox folder is missing or trashed (404/trashed on create-session or verify), create a
  new folder, store its id, retry once. Never requires the merchant.
- Effective student status: if `storage_status != ok` the shop shows as **closed** to students with message
  "This shop can't take files right now. Please ask at the counter." (no technical detail to students).
- Merchant API: `GET /api/merchant/shop` and `GET /api/merchant/jobs` include
  `"storage": { "status": "ok", "message": null, "fixUrl": null }`; when not ok, `message` is plain English
  (e.g. "Printbox lost access to your Google Drive. Reconnect to keep taking orders.") and `fixUrl` =
  `{PUBLIC_BASE_URL}/dashboard/reconnect`. The app shows a persistent amber banner with a **Fix now** button
  opening `fixUrl`. Dashboard shows the same as its top card with a **Reconnect Google Drive** button
  (`/api/auth/google/start?mode=reconnect` → `prompt=consent`, must be the same Google account (`sub`), else error).
- Google calls: timeouts (10 s), retries with exponential backoff + jitter on 429/5xx (max 3), access-token
  cache per shop.

### Maintenance (merchant-triggered) and the health cron
Maintenance (expiry, abandoned-upload purge, delete retries, storage health check) runs **server-side** (it needs
the Drive refresh tokens and the DB) but is primarily **triggered by the merchant app for its own shop**:
`POST /api/merchant/maintenance` every 10 min (first run ~30 s after the main screen starts; quiet, failures only
logged; a 401 stops the loop). The global cron below remains as the backstop for shops whose app is offline
(students can upload while the shop PC is off). All state changes are conditional updates, so concurrent runs
(app, other devices, global cron) handle each job exactly once. Work is bounded per call (50 rows per category).

`GET /api/cron/expire` (global backstop, daily) also: for shops whose `storage_checked_at` is older than 24 h,
refresh the token + `files.get` the folder (self-heal if missing) and update `storage_status`. This also keeps
refresh tokens in use so they never hit Google's 6-month idle expiry. Scheduling: `vercel.json` cron once
daily (Hobby-safe). It is the backstop, not the primary trigger (the GitHub 15-min schedule was removed: GitHub
ran it unreliably).

### Upload path resilience
Primary: browser → Drive resumable session directly (session created with `Origin`). Automatic fallback
**relay mode** if the browser cannot reach Drive directly (CORS/network error on the very first chunk while our
own API is reachable): chunks of 4 MiB go to `PUT /api/upload-relay/{fileId}?statusKey=...` which forwards
them to the Drive session URI (stored server-side on `job_file.upload_url`, never trusted from the client) and
passes back status/Range. Same resumable semantics. Env `UPLOAD_MODE=auto|direct|relay` (default auto).

### Abuse limits
Job creation: max 20 jobs / hour per `client_id` per shop and 60 / hour per IP per shop (DB-counted, 429
`rate_limited` with friendly text). Uploads also bounded by existing size/file limits.

### Google OAuth verification readiness
Public pages `/privacy` and `/terms` (plain, honest: what we store, Drive `drive.file` only, auto-delete,
contact email from env `SUPPORT_EMAIL`), linked in the footer and the consent screen. Scopes used:
`openid email profile https://www.googleapis.com/auth/drive.file` only.

## Merchant API (desktop app)

Auth: `Authorization: Bearer {apiKey}` (apiKey = `pq_` + 40 random hex chars, returned once). 401 `unauthorized` otherwise.

`POST /api/merchant/shops` body `{ "name": "Ravi Xerox" }` (no auth; if env `SIGNUP_CODE` set, body must include
matching `"signupCode"`) → 201
```json
{ "shopId": "uuid", "slug": "k3x9ab2q", "apiKey": "pq_...", "publicUrl": "https://host/s/k3x9ab2q" }
```

`GET /api/merchant/shop` →
```json
{ "shopId": "uuid", "name": "...", "slug": "...", "publicUrl": "...",
  "prices": { "bwSingleP": 200, "bwDoubleP": 150, "colorSingleP": 1000, "colorDoubleP": 800 },
  "prepayRequired": false, "upiId": null, "status": "open",
  "storageDriver": "gdrive", "googleConnected": true }
```
`PATCH /api/merchant/shop` body: any subset of `{ name, prices, prepayRequired, upiId, status }` → same shape as GET.
Validation: prices 0..100000; upiId matches `^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$` or null;
prepayRequired=true requires upiId.

`POST /api/merchant/google/connect` → `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?..." }`.
App opens it in the browser. Server callback `GET /api/google/callback` stores the encrypted refresh token,
creates a Drive folder "Printbox" (owned by the shop, app-created => visible under drive.file), shows a
"Connected — you can close this tab" page. The OAuth `state` is a signed, 10-minute token bound to shopId.
OAuth params: `access_type=offline`, `prompt=consent`, scope `drive.file`.

`GET /api/merchant/jobs` → also counts as heartbeat (updates the device's `last_seen_at`). Returns all jobs with status
`uploaded | printing | ready` in `jobs`, oldest first, plus an additive `recent`: the shop's last 10 `done` jobs
(done within the last 24 h, newest `doneAt` first), same per-job shape plus `doneAt` (old apps ignore it):
```json
{ "serverTime": "...", "shopStatus": "open",
  "jobs": [ {
    "jobId": "uuid", "token": "A-17", "studentName": "Priya", "message": "staple please",
    "copies": 2, "color": false, "duplex": true, "priceP": 7200, "status": "uploaded",
    "pageMismatch": false, "submittedAt": "...",
    "payment": { "mode": "counter", "status": "pending" },
    "files": [ { "fileId": "uuid", "name": "notes.pdf", "pages": 24, "pageRange": null,
                 "normalizedRange": "1-24", "selectedPages": 24, "actualPages": null } ]
  } ],
  "recent": [ /* up to 10 done jobs, same shape, with "doneAt" */ ] }
```

`GET /api/merchant/jobs/{jobId}/files/{fileId}/access` →
`{ "url": "https://www.googleapis.com/drive/v3/files/{id}?alt=media", "authorization": "Bearer ya29..." }`
(local driver: `{PUBLIC_BASE_URL}/api/dev-storage/files/{id}` with the merchant's own `Bearer {apiKey}`).
The app GETs `url` with header `Authorization: {authorization}` and streams to a temp file.

`POST /api/merchant/jobs/{jobId}/page-check` body `{ "files": [ { "fileId": "uuid", "actualPages": 24 } ] }`
→ `{ "pageMismatch": false }`. Sets `actual_pages`; mismatch if any file's `actualPages != pages`, or the
page range is invalid for actualPages. Price is NOT changed automatically.

`POST /api/merchant/jobs/{jobId}/status` body `{ "status": "printing" | "ready" | "done" }` → `{ "ok": true }`.
`done` deletes all stored files for the job (sets `deleted`) via `after()`, i.e. after the response, so Drive latency never
delays it; the cron retries leftovers. Allowed transitions:
uploaded→printing|ready|done, printing→ready|done|uploaded, ready→done|printing.
The transition is ONE conditional `UPDATE ... WHERE id AND shop_id AND status IN (allowed predecessors) RETURNING`
(atomic; `done_at` set on done). Won → `200 {ok:true}` and the doorbell rings. Lost: job missing → 404; job already in the
target status → `200 {ok:true, alreadyInState:true}` (idempotent), EXCEPT target `printing`, which is the print claim:
→ `409 conflict` "Another device is already printing this order" so only one device prints; anything else → 409.
Block (`/block`) also deletes files via `after()`.

`GET /api/health` (no auth) → `{ok:true, dbMs}` after `select 1`, or `503 {ok:false}` on DB failure / 5 s timeout;
`cache-control: no-store`. For uptime alerts point an external monitor at it. Hot routes log one JSON line per request: `{evt:"req",route,status,ms,dbOk}`.

Cron expiry is conditional: stale jobs expire via `UPDATE ... WHERE id AND status IN ('uploaded','printing','ready')`
and files/ring happen only if that row was won; abandoned `pending_upload` jobs are claimed with
`WHERE status='pending_upload'` before their files and row are deleted.

`POST /api/merchant/jobs/{jobId}/paid` → `{ "ok": true, "alreadyPaid": bool }`. Sets payment status `paid`,
`confirmed_at`. Repeated calls are no-ops (`alreadyPaid: true`).

`GET /api/merchant/summary` → `{ "todayDoneCount": 12, "todayEarningsP": 54000, "todayPaidP": 48000 }` for the current
`Asia/Kolkata` calendar day. `todayDoneCount` / `todayEarningsP` = count / sum of `price_p` of jobs whose `done_at`
falls today; `todayPaidP` = sum of payment amounts whose `confirmed_at` (marked paid) falls today. Does not count as
a heartbeat.

`POST /api/merchant/jobs/{jobId}/block` → `{ "ok": true }`. Status `blocked`, files deleted, the job's
`client_id` added to `blocked_client` for this shop.

`GET /api/cron/expire` header `Authorization: Bearer {CRON_SECRET}` → `{ "expired": n, "purged": m, "retried": r }`. Runs the
24 h / 1 h cleanup across all shops (backstop for offline shops; the app triggers its own shop every 10 min).
Scheduled daily via `vercel.json`.

`POST /api/merchant/maintenance` (merchant key) → `{ "retried": r, "expired": n, "purged": m, "storageChecked": c }`.
Same work as the cron, scoped to the caller's shop, idempotent, `maxDuration` 60 s. The app uses a 60 s request timeout.
It also retries failed storage deletes for `done`/`expired`/`blocked` jobs that still have undeleted files (`retried` = jobs attempted).

### Dev-only storage routes (local driver only; 404 when `STORAGE_DRIVER != local`)
- `PUT /api/dev-storage/upload/{sessionId}` — resumable protocol above.
- `GET /api/dev-storage/files/{id}` — merchant Bearer apiKey of the owning shop; streams the file.

## Environment (web)

| Var | Meaning |
|---|---|
| `DATABASE_URL` | Postgres URL (Neon). If unset, use PGlite at `web/.data/pglite` (dev). Tests use in-memory PGlite. |
| `STORAGE_DRIVER` | `local` (default) or `gdrive` |
| `PUBLIC_BASE_URL` | e.g. `http://localhost:3000` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth web client (gdrive only) |
| `TOKEN_ENC_KEY` | 32 bytes base64, AES-256-GCM for refresh tokens and OAuth state signing |
| `CRON_SECRET` | protects `/api/cron/expire` |
| `SIGNUP_CODE` | optional, gates shop creation |

## Merchant app behaviour

- Config at `dirs::config_dir()/Printbox/config.json`: `serverUrl`, `apiKey`, `printerName`, `sumatraPath`, `soundOn`, `autoPrint`.
  Default `serverUrl` from compile-time env `PQ_SERVER_URL`, else `http://localhost:3000`.
- **Setup wizard** (first run, < 5 min): (1) server URL + shop name → create shop; (2) connect Google (skipped
  when `storageDriver = local`; polls `GET /shop` until `googleConnected`); (3) four prices in ₹ (2×2 grid:
  B&W/Colour × single/double); (4) pick printer; (5) prepayment toggle + UPI ID; (6) QR poster — generates an
  HTML poster (shop name, QR of `publicUrl`, "Scan to print") into a temp file and opens it in the browser to print.
- **Main screen (one screen)**, light "clean and calm" palette (page `#F6F5F1`, white cards with a 1 px `#E2E0D8`
  border, radius 14, ink `#16181D`, accent `#3B3FD1`, green `#0F6B4F`); Space Grotesk for titles and tokens, Inter for
  text, both bundled in the app (`merchant/src/ui/fonts.css`, latin subset as data URIs; no network needed for type).
  - **Top bar**: shop logo square + shop name; connection pill (Connecting / Live / Connected, or the amber
    "Reconnecting - Retry now" button); **Today** button (hidden `••••` by default, click reveals e.g. "₹38 · 5 orders"
    from `GET /api/merchant/summary`); **Auto print** switch; **status menu** (dot + "Accepting orders" / "Paused" /
    "Closed"; dropdown Open · students can send / Paused · back soon / Closed, PATCH status; shows "Not taking
    orders" while Drive storage is unhealthy); **QR poster** (opens the poster page); **Settings** icon (printer, prices,
    shop name, order sound, website links, Log out).
  - Amber banner under the bar when the shop is Paused or Closed; the storage-problem banner (with "Fix now") stays.
  - **"N failed - needs you"** (only when non-empty; in-memory, this session only): orders whose print failed or that the
    owner flagged with "Problem", with the reason, **Try again** (runs Print again, subject to the reprint guard) and
    **Dismiss** (the order then shows in its normal column again). A failed order is not shown in the two columns.
  - **To print N** (server status `uploaded`, oldest first). Row: token, student name, age ("2 min"), file name(s) and
    pages (plus selected page range), spec line "2 copies · B&W · Both sides", amber "Note: <message> · print this one
    yourself" when the student left a note, page-mismatch callout with "Print anyway", **price and payment status on
    every row**, **Print** button and a "⋯" menu (Preview files, Block). Header **Print all N** (+ "except with special
    ones") prints, one at a time, every order with no note, no page mismatch, no failure and no journal entry; hidden
    while Auto print is on.
  - **Printing now N** (server status `printing`): token, name, file, spec, price/payment, an animated indeterminate bar
    (real progress is unknown, so no percentage), **Printed - ready** (status `ready`) and **Problem** (status back to
    `uploaded` + failed list), "⋯" menu (Preview, Print again, Block). Empty: "Printer is idle."
  - **Recent (last 10)**: `ready` orders (tinted, **Hand over** = status `done`, deletes the files; "⋯" menu with
    Preview, Print again, Block) first, then `done` orders from the server's `recent` list ("Collected").
  - **Auto print** (persisted in config as `autoPrint`, default off): when on, every new `uploaded` order without a
    note or page mismatch is printed automatically, one at a time, through the same Print path (download, page check,
    server claim `printing`, journal). Orders with a note wait for the owner. It never reprints: any order this device
    has a journal entry for is skipped, and it pauses while the failed section is non-empty. A failed print stops the run.
  - Keyboard: ↑/↓ select a row, **P** print, **R** printed - ready, **D** hand over, **Space** preview, **Esc** closes menus.
- **Preview**: download to temp dir, open with OS default viewer.
- **Print**: download if needed; recount pages locally (`lopdf`); POST page-check; if mismatch, show a warning
  banner on the row and require a second confirmation click. Then set status `printing` and print silently:
  - Windows: SumatraPDF `-print-to "{printer}" -print-settings "{range},{copies}x,{duplexlong|simplex},{color|monochrome}" -silent "{file}"`
  - Linux (dev): `lp -d {printer} -n {copies} -o sides={two-sided-long-edge|one-sided} -o page-ranges={range} {file}`
  After the last file has gone to the printer the job STAYS `printing` (shown in "Printing now"); only the owner's
  **Printed - ready** button sets `ready`. If a print fails, the job goes back to `uploaded` and onto the failed list.
  - **Print journal** (`journal.json`, entries kept 48 h): which files of which job were sent to the printer, so a retry or
    restart never prints a file twice. A fully printed job that is not yet `ready` is a normal state. `ready_requested`
    is set when the owner presses **Printed - ready**; only an entry with `ready_requested` and not yet `synced` is
    replayed to the server on start (printing alone never marks a job ready). Pressing Print / Try again on a fully
    printed job asks "This order was already printed. Print again?".
- **Hand over** (done): POST status done; delete local temp files for that job.
- Printers: Windows via PowerShell `Get-Printer | Select -Expand Name`; Linux via `lpstat -a`.
- On window close: best-effort `PATCH status=closed`.
- Network errors are shown in a small banner; polling continues.

## Event-driven updates via Supabase Realtime "doorbell" (SUPERSEDES 3 s polling)

Why: a desktop app polling every 3 s costs ~430k Vercel invocations per shop per month (Hobby ≈ 1M).
Rule: clients keep a WebSocket to **Supabase Realtime** (not Vercel). The server rings a **doorbell**
(an empty Broadcast message) when something changes; clients then fetch fresh data through the
existing HTTP API. Data never travels over Realtime, so a leaked topic only leaks "something changed".
Polling stays as a slow safety net, so nothing breaks if Realtime is down or not configured.

Config (server env, PB_ prefix supported like all others):
- `SUPABASE_URL` (https://<ref>.supabase.co), `SUPABASE_ANON_KEY` (publishable/anon key, given to
  clients), `SUPABASE_SERVICE_KEY` (secret/service_role key, server only, used to send broadcasts).
- If any is missing, realtime is disabled: APIs return `realtime: null` and clients poll as before.

Topics (public Broadcast channels, unguessable names, never stored):
- shop topic: `pb-shop-` + first 32 hex chars of HMAC-SHA256(TOKEN_ENC_KEY, "rt-shop:" + shopId)
- job topic:  `pb-job-`  + first 32 hex chars of HMAC-SHA256(TOKEN_ENC_KEY, "rt-job:" + statusKey)

Server rings (fire-and-forget, 2 s timeout, never fails or slows the request; errors only logged):
`POST {SUPABASE_URL}/realtime/v1/api/broadcast` with headers `apikey` and `Authorization: Bearer`
= SUPABASE_SERVICE_KEY, body `{"messages":[{"topic":"<topic>","event":"changed","payload":{},"private":false}]}`.
- shop topic: job submitted, job status changed/blocked/expired, shop settings/status changed,
  storage status changed.
- job topic: that job's status/payment changed (merchant status API, expiry cron).

API additions:
- `GET /api/merchant/jobs` and `GET /api/merchant/shop` include
  `realtime: { url, anonKey, topic } | null` (shop topic).
- `GET /api/status/{statusKey}` includes `realtime: { url, anonKey, topic } | null` (job topic).

Clients:
- Desktop app: Phoenix WebSocket to `wss://<ref>.supabase.co/realtime/v1/websocket?apikey=<anon>&vsn=1.0.0`;
  join `realtime:<topic>` with `{"config":{"broadcast":{"self":false},"presence":{"key":""},"private":false}}`;
  heartbeat `{"topic":"phoenix","event":"heartbeat","payload":{},"ref":..}` every 25 s; on any
  `broadcast` message → poll jobs now (debounced 300 ms). Reconnect with backoff 1→30 s.
  Poll interval: 60 s while the socket is joined, 10 s while it is not, 3 s if `realtime` is null.
- Student status page: same doorbell via `@supabase/realtime-js` (lazy-loaded); refetch on ring and
  on tab focus; fallback poll 30 s while subscribed, 5 s otherwise (as today if realtime is null).
- `HEARTBEAT_MS` (shop "online" window) becomes 150 s to match the 60 s safety poll.
