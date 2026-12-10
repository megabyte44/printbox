# Printbox: web

See the [root README](../README.md) for an overview of the project.

Next.js (App Router, TypeScript, Tailwind) student site (landing, shop page, status page), the shop owner website (sign-up, dashboard, poster) plus all API routes. The contract is `../docs/SPEC.md`.

## Local development

```bash
npm install
cp .env.example .env.local    # defaults work as-is: PGlite database + local file storage
npm run dev                   # http://localhost:3000
```

- With no `DATABASE_URL`, data lives in `.data/pglite` (override with `PGLITE_DIR`) and files in `.data/files` (override with `LOCAL_STORAGE_DIR`). Migrations run automatically on first DB access (dev/test).
- **Sign up locally**: open `/signup`. With `GOOGLE_CLIENT_ID` unset (and not in production) the page shows **Continue as a test shop (dev)**. It signs you in as a test shop that uses local storage, then walks through `/dashboard/setup` and the dashboard.
- The dashboard shows an **activation code** (`XXXX-XXXX`, single use, valid 24 h). The desktop app exchanges it for its API key:
  ```bash
  curl -X POST localhost:3000/api/merchant/activate -H 'content-type: application/json' -d '{"code":"7K3Q-9M2D","deviceName":"My PC"}'
  # -> { "apiKey": "pq_...", "shop": { ... } }
  ```
- A shop shows as open only while the merchant app heartbeats (`GET /api/merchant/jobs`) and its status is `open`. Without the app, simulate it:
  ```bash
  curl -X PATCH localhost:3000/api/merchant/shop -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"status":"open"}'
  curl localhost:3000/api/merchant/jobs -H "authorization: Bearer $KEY"   # repeat at least every 45 s
  ```
- Open `/s/{slug}` on your phone (use your LAN IP and set `PUBLIC_BASE_URL` to it so upload URLs resolve).

Scripts: `npm test` (unit + integration, in-memory PGlite), `npm run lint`, `npm run build`, `npm run db:generate` (after schema changes), `npm run db:migrate` (production, uses `DIRECT_URL`), `npm run e2e`.

`npm run e2e` starts its **own** server (port 3100, build dir `.next-e2e`, throw-away database and files under `$TMPDIR/printbox-e2e`, wiped each run), so it never touches a dev server on port 3000. Override with `E2E_PORT` / `E2E_DATA_DIR` (the dir name must end in `printbox-e2e` or start with `pb-`).

## Pages and APIs added by merchant onboarding v2

| Route | What |
|---|---|
| `/signup`, `/signin` | One Google button each (plus the dev login locally) |
| `/dashboard/setup` | Shop name + prices, then the first activation code |
| `/dashboard` | Status, download link, activation code, QR poster, connected computers, prices, sign out |
| `/dashboard/poster` | A4 print-ready poster (QR generated on the server) |
| `GET /api/auth/google/start`, `GET /api/auth/google/callback` | OAuth (PKCE, signed `state`, id_token verified against Google's JWKS) |
| `POST /api/merchant/activate`, `POST /api/merchant/logout` | Desktop app: code -> API key; sign out and revoke |
| `POST /api/dashboard/{setup,code}`, `PATCH /api/dashboard/shop`, `POST /api/dashboard/devices/{id}/revoke` | Dashboard mutations (session cookie + same-origin check) |

The session is the `pb_session` cookie (HMAC-signed, 30 days, httpOnly, SameSite=Lax, Secure on https). Existing shops are migrated automatically: their old app key becomes a device named "Migrated" and keeps working. The old `api_key_hash` column on `shop` is no longer read.

## Google Cloud setup (sign-in + Drive, `STORAGE_DRIVER=gdrive`)

Shop owners sign in with Google and grant Drive access in **one** consent. Files go from the student's browser straight to the owner's Drive; the server only creates sessions, verifies and deletes.

1. In Google Cloud Console create a project, then **APIs & Services > Library > Google Drive API > Enable**.
2. **OAuth consent screen**: External. Add the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` and `.../auth/drive.file` (the only Drive scope Printbox uses; it can only see files it created). Add yourself as a test user, or publish the app.
3. **Credentials > Create credentials > OAuth client ID > Web application**.
   Authorised redirect URI: `{PUBLIC_BASE_URL}/api/auth/google/callback` (e.g. `https://printbox.example.com/api/auth/google/callback`, and `http://localhost:3000/api/auth/google/callback` for dev). The old `/api/google/callback` is gone, so update existing clients.
4. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, set `TOKEN_ENC_KEY` (`openssl rand -base64 32`; encrypts refresh tokens and signs sessions) and `STORAGE_DRIVER=gdrive`.
5. Optional: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY` enable the Realtime "doorbell" (instant updates instead of fast polling; see docs/DEPLOY.md). Unset = polling only.
6. Optional: `NEXT_PUBLIC_APP_DOWNLOAD_URL` is the link behind **Download Printbox for Windows** on the dashboard (default: the repo's GitHub latest release).

On first sign-in Printbox creates the shop and a "Printbox" folder in the owner's Drive and stores the encrypted refresh token. While `GOOGLE_CLIENT_ID` is set, the dev login is disabled.

## Deploy: Vercel + Supabase

Step-by-step, copy-pasteable guide for non-experts: **[../docs/DEPLOY.md](../docs/DEPLOY.md)** (Supabase, Google Cloud, Vercel, GitHub variable, smoke test, Google brand verification).

In short:

- `DATABASE_URL` = Supabase **transaction pooler** (port 6543; the app uses `prepare: false` and a pool of 3). `DIRECT_URL` = session/direct connection (port 5432), used only by `npm run db:migrate`. Vercel build command: `npm run db:migrate && npm run build`. Production never migrates on a request; preview builds skip migrations.
- `vercel.json` runs `/api/cron/expire` once a day (Hobby-safe); each shop's app also calls `/api/merchant/maintenance` every 10 minutes, so cleanup does not depend on GitHub. The cron deletes expired files and health-checks each shop's Google Drive (token refresh, folder, quota).
- Storage health per shop (`ok | disconnected | drive_full | error`) closes the shop to students with a neutral message and shows a **Fix now** card on the dashboard (`/dashboard/reconnect`, same Google account required). A missing or trashed Printbox folder is recreated automatically.
- Uploads go browser -> Google Drive directly; if the browser can't reach Drive, it falls back to `PUT /api/upload-relay/{fileId}` (4 MiB chunks). `UPLOAD_MODE=auto|direct|relay`.
- Job creation is limited to 20/hour per client and 60/hour per IP per shop (HTTP 429 `rate_limited`).
- `/privacy` and `/terms` are public; set `SUPPORT_EMAIL`.

## Notes

- Money is integer paise; the server recomputes price from shop prices on job creation.
- Page counts and first-page thumbnails come from the browser (pdfjs-dist); the merchant app re-checks them before printing.
- API keys are stored only as SHA-256 hashes and compared in constant time; secrets are never logged.
- Design tokens (light + dark) live in `src/app/globals.css` and follow `../docs/DESIGN.md`. Logo: `src/components/Logo.tsx`, `src/app/icon.svg`, PNG icons in `public/`.
- `GET /api/merchant/summary` returns today's (Asia/Kolkata) done count, earnings and paid totals for the merchant app.
- `npm run e2e` also writes review screenshots (mobile/desktop, light/dark) to `e2e/screenshots/` (gitignored).
