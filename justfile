# Printbox maintainer tasks. See docs/releasing.md.

set shell := ["bash", "-euo", "pipefail", "-c"]

dev_repo := "megabyte44/printbox-dev"

# List recipes
default:
    @just --list

# Run exactly what CI runs (web + merchant); run `npm ci` in web/ once first
check:
    cd web && npm run lint
    cd web && npx tsc --noEmit
    cd web && npm test
    cd merchant && cargo fmt --check
    cd merchant && PQ_SERVER_URL=https://ci.invalid cargo clippy --locked --all-targets -- -D warnings
    cd merchant && PQ_SERVER_URL=https://ci.invalid cargo test --locked

# Render every app screen with fixture data and screenshot it headless (no app, no window) into temp/ui-shots/png/
ui-shots *ARGS:
    rm -rf temp/ui-shots
    cd merchant && PRINTBOX_NO_LOG=1 cargo run --locked --example ui_preview --features preview -- ../temp/ui-shots
    node merchant/tools/ui-shots.mjs temp/ui-shots {{ARGS}}

# Build the side-by-side "Printbox Dev" Windows installer on GitHub Actions and download it
build-all:
    #!/usr/bin/env bash
    set -euo pipefail
    branch="$(git rev-parse --abbrev-ref HEAD)"
    [ "$branch" != "HEAD" ] || { echo "Detached HEAD: check out a branch first." >&2; exit 1; }
    git fetch origin "$branch" 2>/dev/null \
      || { echo "Branch '$branch' is not on origin. Push it first: git push -u origin $branch" >&2; exit 1; }
    [ "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$branch")" ] \
      || { echo "Local '$branch' differs from origin/$branch. Push (or pull) first so the build matches what you have." >&2; exit 1; }
    started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    gh workflow run release.yml -R {{dev_repo}} --ref "$branch" -f variant=dev
    echo "Waiting for the run to appear..."
    run_id=""
    for _ in $(seq 1 30); do
      run_id="$(gh run list -R {{dev_repo}} --workflow release.yml --branch "$branch" --event workflow_dispatch \
        --created ">=$started" --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
      [ -n "$run_id" ] && break
      sleep 2
    done
    [ -n "$run_id" ] || { echo "Could not find the workflow run." >&2; exit 1; }
    echo "Run $run_id: https://github.com/{{dev_repo}}/actions/runs/$run_id"
    gh run watch "$run_id" -R {{dev_repo}} --exit-status
    out="temp/build-all/$branch"
    rm -rf "$out"; mkdir -p "$out"
    gh run download "$run_id" -R {{dev_repo}} -D "$out"
    echo
    find "$out" -type f -exec ls -l {} +
    echo
    find "$out" -name SHA256SUMS -exec cat {} +

# Publish dev main to the public repo as one squashed commit (try: just publish --dry-run)
publish *ARGS:
    tools/publish.sh {{ARGS}}
