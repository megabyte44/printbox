# Printbox go-live guide

This takes you from "works on my laptop" to a real website that students and shops can use. You need about 60 to 90 minutes and no coding. Do the parts in order; each part says what to copy and where to paste it.

You will use five free accounts: **GitHub** (you already have it), **Supabase** (database), **Google Cloud** (sign-in and Drive), **Vercel** (hosting) and your **Google account** for testing.

Keep a scratch note open. You will collect these values as you go:

| Name | Comes from | Used in |
|---|---|---|
| `DATABASE_URL` | Supabase, transaction pooler | Vercel |
| `DIRECT_URL` | Supabase, session/direct connection | Vercel (production only) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud | Vercel |
| `TOKEN_ENC_KEY` | you generate it | Vercel |
| `CRON_SECRET` | you generate it | Vercel |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY` | Supabase, Project Settings, API keys | Vercel |
| Your site address, e.g. `https://printbox.vercel.app` | Vercel | Vercel, Google Cloud, GitHub variable |

> Never paste secrets into chat, screenshots, or the code. They only go into the Vercel settings pages below.

---

## 1. Supabase (the database)

1. Go to <https://supabase.com>, sign in with GitHub, click **New project**.
2. Name it `printbox`, choose a **strong database password** (save it in a password manager), pick the region closest to your shops (for India: **Mumbai / ap-south-1**), click **Create**. Wait about 2 minutes.
3. Click the green **Connect** button at the top of the project page. Open the **Connection string** / **ORM** tab and choose the **URI** format. You need two strings:

   | Which one | Port | Where it goes |
   |---|---|---|
   | **Transaction pooler** | **6543** | `DATABASE_URL` (the running website) |
   | **Session pooler** (or **Direct connection** if your network supports IPv6) | **5432** | `DIRECT_URL` (only used to create tables during deploy) |

   Both look like `postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`. Replace `[YOUR-PASSWORD]` with your database password. If the password contains symbols such as `@ # / :`, replace them with their URL codes (`@` is `%40`, `#` is `%23`, `/` is `%2F`, `:` is `%3A`) or choose a password with only letters and numbers.
4. Do **not** run any SQL by hand. The tables are created automatically on every deploy (step 4).

Why two strings: the website runs on many short-lived servers, so it talks to Supabase through the pooler (port 6543, the app already turns off prepared statements for it). Creating tables needs a normal connection (port 5432).

## 2. Google Cloud (sign-in and Google Drive)

Printbox needs a Google "OAuth web client" so shop owners can sign in and let Printbox save student files into their own Drive.

### 2a. Project and Drive API
1. Go to <https://console.cloud.google.com> and sign in. Top bar, project picker, **New project**. Name it `Printbox`, **Create**, then make sure it is the selected project.
2. Menu, **APIs & Services**, **Library**. Search **Google Drive API**, open it, click **Enable**.

### 2b. OAuth consent screen
1. **APIs & Services**, **OAuth consent screen** (newer consoles call it **Google Auth Platform**, **Branding**). Click **Get started**.
2. App name `Printbox`. User support email: yours. **Audience / User type: External**. Contact email: yours. Accept the policy, **Create**.
3. **Branding** page: add your **Application home page** (your site address), **Privacy policy** link (`https://YOUR-SITE/privacy`) and **Terms of service** link (`https://YOUR-SITE/terms`). Under **Authorized domains** add your site's domain (for `printbox.vercel.app` add `vercel.app`; for your own domain `example.com` add `example.com`). Save.
4. **Data Access** (or **Scopes**), **Add or remove scopes**. Add exactly these four and nothing else:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
   - `.../auth/drive.file`  (listed as "See, edit, create and delete only the specific Google Drive files you use with this app")

   `drive.file` is a non-sensitive scope, which keeps verification light. Save.
5. **Audience** page: click **Publish app** so the status says **In production**. (If you leave it as "Testing", only people you list as test users can sign in, and their Drive tokens expire after 7 days. Do not run a real shop in Testing.)

### 2c. The web client
1. **APIs & Services**, **Credentials**, **Create credentials**, **OAuth client ID**. Application type: **Web application**, name `Printbox web`.
2. **Authorized redirect URIs**, **Add URI**: `https://YOUR-SITE/api/auth/google/callback` (exact; replace `YOUR-SITE` with your Vercel address from step 3; if you don't know it yet, come back after step 3). For testing on your own PC you can also add `http://localhost:3000/api/auth/google/callback`.
3. **Create**. Copy the **Client ID** and **Client secret** into your scratch note.

## 3. Vercel (the website)

1. Go to <https://vercel.com>, sign in with GitHub, **Add New**, **Project**, import the `printbox` repository.
2. **Root Directory**: click **Edit** and choose **`web`**. Framework preset stays **Next.js**.
3. Open **Build and Output Settings**, turn on **Override** for **Build Command** and enter:

   ```
   npm run db:migrate && npm run build
   ```

   This creates or updates the database tables (using `DIRECT_URL`) before every build. It is safe to run repeatedly. Preview deployments skip it automatically so they can never touch your real database.
4. Open **Environment Variables** and add these (set them for **Production**; `DIRECT_URL` should be **Production only**):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Supabase transaction pooler string (port 6543) |
   | `DIRECT_URL` | Supabase session/direct string (port 5432) |
   | `STORAGE_DRIVER` | `gdrive` |
   | `PUBLIC_BASE_URL` | your site address, no trailing slash, e.g. `https://printbox.vercel.app` |
   | `GOOGLE_CLIENT_ID` | from step 2c |
   | `GOOGLE_CLIENT_SECRET` | from step 2c |
   | `TOKEN_ENC_KEY` | 32 random bytes, see below. **Never change it later**, or every shop must reconnect. |
   | `CRON_SECRET` | a long random string, see below |
   | `SUPPORT_EMAIL` | the email shown on `/privacy` and `/terms` (recommended; Google asks for it) |
   | `SUPABASE_URL` | Supabase, **Project Settings > API**: the Project URL, e.g. `https://<ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | Supabase, **Project Settings > API keys**: the `anon` / publishable key (safe to expose; it is handed to the app and student pages) |
   | `SUPABASE_SERVICE_KEY` | Supabase, **Project Settings > API keys**: the `service_role` / secret key. **Server only**, never share it. |
   | `UPLOAD_MODE` | optional, leave out (default `auto`) |
   | `NEXT_PUBLIC_APP_DOWNLOAD_URL` | optional, only if the Windows installer is hosted somewhere other than your GitHub releases |
   | `SIGNUP_CODE` | leave out |

   The three `SUPABASE_*` values turn on live updates (Supabase Realtime "doorbell"): the shop app and student pages hear about changes instantly instead of polling every few seconds, which keeps Vercel usage low. They are optional; if any is missing everything still works by polling. If your project has **Realtime > Settings**, make sure public channels / "Allow public access" is enabled (broadcast channels are used without login; they carry no data, only "something changed").

   **Generate `TOKEN_ENC_KEY`** (needs a terminal; on Windows use Git Bash or WSL): run `openssl rand -base64 32` and paste the single line it prints. No terminal? Open <https://www.random.org/bytes/>, ask for 32 bytes in **base64** format, and paste that.
   **Generate `CRON_SECRET`**: run `openssl rand -hex 32` and paste the result.
   Don't set `PGLITE_DIR` or `LOCAL_STORAGE_DIR`.

   Every variable above may also be given with a `PB_` prefix (for example `PB_DATABASE_URL`); when both exist the `PB_` one wins, which helps if shared team variables with the plain names belong to other projects.
5. Click **Deploy**. When it finishes, open the address Vercel shows (this is your site address). If it differs from what you used for `PUBLIC_BASE_URL` or the Google redirect URI, fix them (Vercel, **Settings**, **Environment Variables**, then **Deployments**, **Redeploy**; and Google Cloud, Credentials).
6. Optional but recommended: add your own domain under **Settings**, **Domains**, then update `PUBLIC_BASE_URL`, the Google redirect URI and authorized domain to match, and redeploy. QR posters contain `PUBLIC_BASE_URL`, so choose your final address **before** printing posters.

If the build fails with "migration failed", check `DIRECT_URL` (password, port 5432, special characters) and redeploy.

## 4. GitHub (the Windows app)

Cleanup runs from each shop's app every 10 minutes, with Vercel's daily cron as the backstop for shops that are offline. GitHub is only used to build the app.

1. On GitHub open your repo, **Settings**, **Secrets and variables**, **Actions**.
2. For the Windows app, **Variables** tab, **New repository variable**: `PRINTBOX_SERVER_URL` = your site address. The installer build bakes this in so shops never type a server address.
3. Build the app: bump `version` in `merchant/Cargo.toml` and merge to `master`. If the tag `app-v<version>` does not exist yet, the **Merchant app release** workflow builds, verifies and publishes `Printbox-Setup-<version>.exe`, `Printbox-Setup.exe` and `SHA256SUMS` as the latest GitHub release (a manual **Run workflow** on `master` does the same). No manual tagging. The dashboard's **Download for Windows** button points at the latest release.

## 5. First smoke test (do this before telling anyone)

Use a second Google account (or a private window) as the "shop owner".

- [ ] Open your site. The home page loads. The footer shows **Privacy** and **Terms**, and both pages open.
- [ ] **Sign up**: click **Get started**, choose Google, tick the Drive permission. You land on **Set up your shop**.
- [ ] Save a name and prices. The dashboard opens with an activation code (like `7K3Q-9M2D`).
- [ ] In your Google Drive a folder named **Printbox** now exists.
- [ ] Install the app on a Windows PC from the **Download** button, enter the code. The dashboard shows the computer as **Online now** and the shop as **Open**.
- [ ] Print the **poster**; scan its QR with a phone (mobile data, not your Wi-Fi, to prove it works from outside).
- [ ] As a student: pick a PDF, set options, send. You get a token like `A-1`.
- [ ] The order appears in the app within a few seconds with a beep. **Preview**, **Print**, then **Done**. The PDF disappears from the Drive folder.
- [ ] Sign out and sign in again with the same Google account: you go straight to the same dashboard (never a second shop).
- [ ] **Failure drill (important):** at <https://myaccount.google.com/permissions> remove Printbox's access. Within 10 minutes (the app's next cleanup run), or immediately when a student tries to upload, the app shows an amber banner with **Fix now**, the dashboard shows a red **Fix needed** card, and students see "This shop can't take files right now". Click **Reconnect Google Drive**, choose the same account: everything returns to normal.

If the student upload fails only on some networks, that is expected to be handled automatically: the page falls back to sending through your server. `UPLOAD_MODE=relay` forces that path if you ever need it.

## 6. Day-two care

- **Backups**: Supabase free projects pause after 7 days of no activity and have no point-in-time backups. The cron keeps the project active. Upgrade to Pro before relying on it commercially.
- **Rotating secrets**: changing `CRON_SECRET` means updating it in Vercel (it lives nowhere else) and redeploying. Changing `TOKEN_ENC_KEY` signs everyone out and breaks stored Google tokens (every shop must reconnect), so don't.
- **Shop lost their PC**: dashboard, **New computer or lost your PC?**: install on the new PC, **Get a new code**, disconnect the old one. Shop link, poster, prices and waiting orders stay the same.
- **Errors**: Vercel, your project, **Logs**.

## 7. Google brand verification (when you need it)

While the app is **In production** with only the non-sensitive scopes above, anyone can sign in. Google shows an "unverified app" warning and caps you at **100 users** (people who have ever authorized the app) until the brand is verified. Plan to verify **before you pass about 80 shop owners**; students never sign in with Google, so they don't count.

What Google asks for:

1. **A domain you own.** A `*.vercel.app` address is not accepted for brand verification. Buy a domain (about 600 to 1000 INR a year), add it in Vercel (**Settings**, **Domains**), and update `PUBLIC_BASE_URL`, the Google redirect URI and the **Authorized domains** list.
2. **Verify the domain** in <https://search.google.com/search-console> with the same Google account that owns the Cloud project (add a DNS TXT record at your domain provider).
3. **A public home page** on that domain that describes the app and links to the privacy policy (the Printbox home page does).
4. **A privacy policy and terms** on that domain: `/privacy` and `/terms` already exist. They state the Google Limited Use language Google requires. Set `SUPPORT_EMAIL` so there is a real contact address, and read both pages once to be sure they match what you do.
5. **Consent screen branding**: app name `Printbox`, a logo (120x120 px PNG; use `web/public/apple-icon.png` scaled, or your own), support email, developer contact email, authorized domain.
6. **Scopes**: only the four listed in step 2b. Because `drive.file` is non-sensitive, you normally do **not** need the paid security assessment or a demo video. If Google's review mails you asking for a video anyway, record a 2 to 3 minute screen capture of: signing in, the consent screen, a student sending a file, and the file appearing in the Drive folder.
7. Click **Verify** / **Submit for verification** (Google Auth Platform, **Verification Center**) and answer Google's emails promptly (check the project owner's inbox). Typical turnaround is a few days to a few weeks.

You can keep taking shops while verification is pending, up to the 100-user cap.
