# Printbox - shop app

See the [root README](../README.md) for an overview of the project.

Windows desktop app (Dioxus 0.7) for the shop owner. Contract: `../docs/SPEC.md`.

## Develop (Linux/WSL)

Needs `webkit2gtk-4.1` and `gtk3` dev packages, and `lp`/`lpstat` (CUPS) for printing tests.

    cargo run                      # server defaults to http://localhost:3000
    PQ_SERVER_URL=https://print.example.com cargo run   # compile-time default server URL
    cargo test && cargo clippy --all-targets -- -D warnings

No `dx` CLI needed. The beep (rodio) is compiled on Windows/macOS only, so Linux needs no ALSA headers.

## Setup flow (for shop owners)

The shop is created on the website (Sign up with Google). The dashboard shows a one-time
activation code (`XXXX-XXXX`, valid 24 h). In the app: enter the code, pick the printer,
press "Start taking orders". The app never talks to Google. Log out in Settings revokes this
computer's key on the server.

## Build on Windows (manual)

    set PQ_SERVER_URL=https://your-server
    cargo build --release

Output: `target\release\print-queue.exe`. WebView2 runtime is required (preinstalled on
Windows 10/11; the installer downloads it if missing). Printing needs `SumatraPDF.exe` next
to the exe, or its path in Settings.

## Cut a release (Windows installer)

Releases are built by `.github/workflows/release.yml` on `windows-latest`. No manual tagging.

One-time setup: add the repository **variable** `PRINTBOX_SERVER_URL` (Settings -> Secrets and
variables -> Actions -> Variables), e.g. `https://printbox.example.com`. It becomes the
compile-time `PQ_SERVER_URL` default.

To release: bump `version` in `merchant/Cargo.toml` and merge to `master`. If the tag
`app-v<version>` does not exist yet, CI builds the installer, verifies it and publishes
`Printbox-Setup-<version>.exe`, `Printbox-Setup.exe` and `SHA256SUMS` as the latest release
(and creates the tag). A manual "Run workflow" on `master` does the same; on any other branch it
only builds a workflow artifact. The build uses `dx bundle --platform desktop --release
--package-types nsis` (config in `Dioxus.toml`) with the pinned SumatraPDF, whose sha256 it
checks. When bumping the dioxus crate, update `DIOXUS_CLI_VERSION` in the workflow too.

The website dashboard's "Download Printbox for Windows" button defaults to
`https://github.com/<owner>/<repo>/releases/latest` (override with `NEXT_PUBLIC_APP_DOWNLOAD_URL`;
`.../releases/latest/download/Printbox-Setup.exe` is the direct link). The installer is unsigned,
so Windows SmartScreen may warn on first run.

## Config

`%APPDATA%\Printbox\config.json` on Windows (`~/.config/Printbox/config.json` on Linux):
`serverUrl`, `apiKey`, `printerName`, `sumatraPath`, `setupDone`, `soundOn`. Log out (or delete the file) to run setup again.
Downloaded PDFs live in `<temp>/print-queue/<jobId>/` and are removed on Done/Block.
