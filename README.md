<p align="center">
  <img src=".github/assets/banner.svg" alt="Printbox: Print from your phone. No app, no pen drive." width="100%">
</p>

<p align="center">
  <a href="https://github.com/megabyte44/printbox/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/megabyte44/printbox?color=4F46E5"></a>
  <a href="https://github.com/megabyte44/printbox/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/megabyte44/printbox/total?color=4F46E5"></a>
  <a href="LICENSE"><img alt="License: PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-4F46E5"></a>
  <a href="https://github.com/megabyte44/printbox/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/megabyte44/printbox/actions/workflows/ci.yml/badge.svg"></a>
</p>

Printbox lets students send documents to a print shop from their phone. They scan the shop's QR poster, upload PDFs in the browser (nothing to install), choose pages, copies, colour and sides, and send. The shop's Windows app downloads the files and prints them silently. Payment is at the counter. Files go to the shop owner's own Google Drive and are deleted after printing.

## Try it

Website: **https://printbox.punith.tech**

Shop owners sign up there with Google, then install the Windows app.

| Platform | Download | Notes |
|---|---|---|
| Windows 10 / 11 | [Printbox-Setup.exe](https://github.com/megabyte44/printbox/releases/latest/download/Printbox-Setup.exe) | `SHA256SUMS` is attached to each [release](https://github.com/megabyte44/printbox/releases). The installer is not code-signed yet, so Windows SmartScreen may warn: click **More info**, then **Run anyway**. |

## How it works

**For students**

1. Scan the QR poster at the shop.
2. Pick your PDFs and choose pages, copies, colour and one or two sides. The price is shown before you send.
3. Send, get a token (like `A-17`), and collect your printout at the counter. A private status link shows progress.

**For shops**

1. Sign up on the website with Google. Printbox creates a "Printbox" folder in your Drive and shows a one-time activation code.
2. Install the Windows app, type the code, and pick your printer.
3. Print the QR poster from the dashboard and stick it on the counter. Orders print from the app when you press print, or automatically if you turn on auto print (off by default).

## Features

- No app or account for students; works in any phone browser.
- Page ranges, copies, black and white or colour, one or two sides, with the price calculated from the shop's own rates.
- Files go straight from the student's browser to the shop owner's Google Drive. If the browser cannot reach Drive, they pass through the server in small chunks without being stored.
- Orders are accepted even while the shop app is offline and appear when it opens (store-and-forward).
- Instant new-order alerts through a Supabase Realtime "doorbell", with a polling safety net.
- Silent printing on Windows with bundled SumatraPDF, with a print journal to avoid duplicate prints after a restart.
- Shop dashboard: open/closed status, activation code, connected computers, prices, A4 QR poster, storage health with a "Fix now" card.
- Unprinted jobs expire after 24 hours and their files are deleted.
- Abuse limits: 20 orders per hour per browser and 60 per hour per IP per shop.

## Architecture

<p align="center">
  <img src=".github/assets/architecture.svg" alt="Architecture diagram: student browser, Next.js on Vercel, Supabase Postgres and Realtime, shop owner's Google Drive, Windows shop app, printer" width="100%">
</p>

- The website and API are one Next.js 16 app (`web/`) on Vercel, backed by Supabase Postgres.
- Realtime messages are empty pings. All data is fetched over the normal HTTP API.
- File bytes do not go through the server when Drive is reachable. The server only creates upload sessions, verifies and deletes.
- The shop app (`merchant/`, Rust and Dioxus desktop) polls the API, downloads files from Drive and prints them with SumatraPDF.
- Cleanup is driven by the shop apps, with a daily Vercel cron as backstop.
- The full contract is in [docs/SPEC.md](docs/SPEC.md).

## Privacy

- Student files live in the shop's own Google Drive. Printbox asks for the `drive.file` scope only, so it can see only files and the folder it created itself.
- Files are deleted when the shop marks the order done, and in any case 24 hours after submission. Unfinished uploads are removed within an hour.
- The server stores order details (the name typed, an optional note, file names, page counts, options, price), a hashed form of the IP address (never the IP) for rate limiting, and an anonymous `pq_client` cookie. No ads or tracking cookies.
- For shop owners it stores the Google account ID, email and name, shop settings, and an encrypted Drive refresh token.
- See the live [privacy page](https://printbox.punith.tech/privacy).

## Screenshots

<table>
  <tr>
    <td align="center"><img src=".github/assets/screenshots/mobile-01-landing.png" width="240" alt="Landing page on a phone"><br><sub>Landing</sub></td>
    <td align="center"><img src=".github/assets/screenshots/mobile-03-shop-filled.png" width="240" alt="Shop page with a file added"><br><sub>Upload and options</sub></td>
    <td align="center"><img src=".github/assets/screenshots/mobile-07-status-ready.png" width="240" alt="Order ready status"><br><sub>Order ready</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center"><img src=".github/assets/screenshots/desktop-14-dashboard-live.png" width="480" alt="Shop dashboard"><br><sub>Shop dashboard</sub></td>
    <td align="center"><img src=".github/assets/screenshots/desktop-15-poster.png" width="480" alt="QR poster"><br><sub>QR poster</sub></td>
  </tr>
</table>

Windows app screenshot coming soon. Screenshots show test data.

## Build from source

Web (Node.js, uses an embedded PGlite database and local file storage by default):

```bash
cd web
npm ci
cp .env.example .env.local
npm run dev        # http://localhost:3000
npm test
```

Shop app (Rust; on Linux/WSL it needs `webkit2gtk-4.1` and `gtk3` dev packages):

```bash
cd merchant
cargo run                  # server defaults to http://localhost:3000
cargo test
```

`PQ_SERVER_URL` sets the compile-time default server URL. The Windows installer is built by the release workflow with `dx bundle --platform desktop --release --package-types nsis`; see [merchant/README.md](merchant/README.md). To deploy your own copy, see [docs/DEPLOY.md](docs/DEPLOY.md).

## Project layout

```
web/        Next.js site, shop dashboard and API (TypeScript)
merchant/   Windows shop app (Rust, Dioxus desktop)
docs/       SPEC.md (contract), DESIGN.md, DEPLOY.md
.github/    CI and release workflows, issue templates, README assets
```

## License

Printbox is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You are free to read it, study it, learn from it, modify it, and use it for personal, educational and other noncommercial purposes. Commercial use, for example running it for a paying shop or selling a hosted version, is not allowed without written permission.

This is **not** an OSI-approved "open source" license.

## Third-party software

- The Windows installer bundles [SumatraPDF](https://github.com/sumatrapdfreader/sumatrapdf) (GPLv3) and Microsoft's WebView2 bootstrapper, each under its own license.
- Fonts: the website uses Inter (SIL Open Font License 1.1). The Windows app bundles no fonts; it uses the Windows system fonts.

## Disclaimer

Provided as is, without warranty of any kind. Printbox is not affiliated with or endorsed by Google.

## Contributors

<a href="https://github.com/megabyte44"><img src="https://github.com/megabyte44.png?size=80" width="80" height="80" alt="megabyte44" align="left" hspace="12"></a>

**[megabyte44](https://github.com/megabyte44)** (Punith): product design, the Next.js site and API, Supabase realtime and store-and-forward, the Rust/Dioxus Windows app, and the release pipeline.

<br clear="left">

Many commits were written with AI assistance (Claude, shown as co-author trailers). The public history is a single squashed commit, so GitHub's contributor graph does not show this.
