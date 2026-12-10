# Releasing

This page is for maintainers. Contributors only need [CONTRIBUTING.md](../CONTRIBUTING.md).

## Maintainer workflow

### Repos and remotes

| Remote     | Repo                          | Visibility | Branch   | Role                                  |
| ---------- | ----------------------------- | ---------- | -------- | ------------------------------------- |
| `origin`   | `megabyte44/printbox-dev`     | private    | `main`   | Real history, PRs, CI, dev installers |
| `upstream` | `megabyte44/printbox`         | public     | `master` | One squashed commit per publish       |

Public `master` is what Vercel deploys and what the app releases are built from. Nothing is ever committed to it by hand.

### Branches

- Dev has one long-lived branch, `main`. Work happens on short-lived branches.
- Pull requests are squash-merged into `main`, and the branch is deleted automatically after the merge (repo setting "Automatically delete head branches").

### Daily flow

1. `git switch -c my-change`, commit, push.
2. Open a PR to dev `main`. CI (`ci.yml`) runs web lint, type check and tests on Linux, and merchant fmt, clippy and tests on Windows.
3. Squash-merge once CI is green.

Run the same checks locally with `just check` (run `npm ci` in `web/` once first). If a stale `web/.next` makes `tsc` complain about missing `.next/types` files, delete `web/.next`; CI never has it.

### Test installer: `just build-all`

`just build-all` needs the current branch pushed to `origin`. It starts `release.yml` on that branch with `variant=dev`, waits for it, and downloads the result into `temp/build-all/<branch>/` (installer, versioned copy, `SHA256SUMS`).

The dev installer is "Printbox Dev": its own install folder, Start-menu folder, shortcuts and Add/Remove Programs entry, and its own data folder (`%APPDATA%\Printbox Dev`, with config, journal and log), so it runs side by side with the real app. It is never published as a release. Both identities are compile-time values (`PQ_APP_DIR`, `PQ_APP_NAME` in `merchant/src/config.rs`); the workflow sets them for the dev variant only.

How the dev installer gets its name: dioxus-cli 0.7.10 derives the installer product name (install folder, shortcut and Add/Remove Programs name) from the binary name and has no `Dioxus.toml` key for it. Only `bundle.identifier` (keys the uninstall entry) and `bundle.windows.nsis.start_menu_folder` are configurable. So the workflow also swaps in `merchant/installer/nsis-template.nsi`, a copy of dx's built-in NSIS template, with the product name replaced. When you change `DIOXUS_CLI_VERSION` in `release.yml`, refresh that file from the matching dioxus-cli tag.

### Publishing: `just publish`

`just publish --dry-run` shows everything without pushing; `just publish` asks before it pushes; `--yes` skips the question. It does this, in order, and stops with an explanation on the first failure:

1. You are on `main`, the working tree is clean (untracked files count), and `HEAD` equals `origin/main`.
2. Dev CI (`ci.yml`) has a successful completed run for `HEAD`. (`PUBLISH_SKIP_CI=1` skips this with a loud warning; for local testing only.)
3. No private files are in the tree: `CLAUDE.md`, `AGENTS.md`, `.claude/`, `temp/`, `tmp/`, `.env` and `.env.*` (except `.env.example`), `*.pem`, `*.pfx`, `*.p12`, `*.key`, `client_secret*.json`, `*.bundle`.
4. Public `master` is still exactly the commit recorded by the last publish (see tags below). If it moved, see "Hotfixes" below.
5. The tree differs from public `master` (otherwise "nothing to publish").
6. If `merchant/` changed, the version in `merchant/Cargo.toml` has no `app-v<version>` tag on the public repo yet; if it does, bump the version.
7. It builds one commit with the tree of `HEAD` and the current public `master` as its parent, and pushes it as a plain fast-forward (never forced).
8. It creates and pushes the dev tag `published/<UTC YYYYMMDD-HHMMSS>`.

The commit message is:

```
Printbox 1.0.1                       (or: Printbox web update 2026-12-10, when merchant/ is unchanged)

- subject of each dev commit since the last publish, oldest first

Co-authored-by: Name <email>         (each author and Co-authored-by trailer, once, minus you)
```

Each `published/*` tag is annotated with `version:`, `public:` (the public commit) and `dev:` (the dev commit). The newest one is the script's memory of the last publish, so do not delete them. The very first publish (before any tag exists) is done by hand: push the squashed commit to `upstream master`, then create and push the first tag with those three lines.

### Releasing the Windows app

1. Bump `version` in `merchant/Cargo.toml` (and the lock file: `cargo update -p printbox --offline`) in a normal PR.
2. `just publish`. Because `merchant/` changed and `app-v<version>` does not exist yet, the push to public `master` triggers `release.yml`.
3. `release.yml` builds the installer and publishes the GitHub release `app-v<version>` with `Printbox-Setup-<version>.exe`, `Printbox-Setup.exe` and `SHA256SUMS`. It first verifies the installer (size, bundled SumatraPDF and notices, `FileVersion` equals the version).

The dashboard download link `https://github.com/megabyte44/printbox/releases/latest/download/Printbox-Setup.exe` never changes, because every release has a file with that fixed name.

### Website deploys

Vercel builds public `master` on every publish, so every publish (web, docs or app) redeploys the site.

### Hotfixes

Fix it in dev and publish like anything else. Never commit directly to public `master`.

If someone did (or you used the GitHub web editor), `just publish` refuses and lists the extra commits. Then:

```bash
git cherry-pick <last-public>..<upstream/master>   # the command is printed for you
git push origin main                               # wait for CI
tools/publish.sh --adopt-upstream
```

`--adopt-upstream` checks that the extra public commits only sit on top of the last publish and that their combined patch is already contained in `HEAD`. It then publishes on top of public `master`, so nothing is overwritten.

### Repository variables

Both repos need the Actions variable `PRINTBOX_SERVER_URL` (Settings, Secrets and variables, Actions, Variables) set to the site address. The installer bakes it in. The dev repo needs it for `just build-all`; the public repo needs it for the real release.
