#!/usr/bin/env bash
# Publish dev `main` to the public repo as ONE squashed commit (fast-forward, never forced).
#
# Remotes: origin = private dev repo (history lives here), upstream = public repo (`master`).
# Usage:   tools/publish.sh [--dry-run] [--yes] [--adopt-upstream]
#
# Design
#  - Public master holds one commit per publish. Its tree is exactly the tree of dev main at
#    publish time, so a publish is: commit-tree(HEAD^{tree}, parent = upstream/master).
#  - Each publish is recorded in dev as an annotated tag `published/<UTC timestamp>` whose message
#    has the lines `version:`, `public: <sha on upstream master>` and `dev: <dev main sha>`.
#    The newest such tag says "public master was <public> when dev was <dev>".
#  - Safety rule: upstream/master must still equal that `public:` sha. If someone committed to the
#    public repo directly, publishing would silently drop their change, so we refuse and list the
#    extra commits. Fix: cherry-pick them into dev main (git cherry-pick <range>), push, then run
#    `tools/publish.sh --adopt-upstream`. That mode requires the recorded public sha to be an
#    ancestor of upstream/master (only extra commits on top, nothing rewritten) and that the
#    combined patch of those extra commits reverse-applies cleanly to HEAD, i.e. dev main already
#    contains their changes. Then publishing continues, with upstream/master as the parent (so the
#    squash overwrites nothing). If the trees already match, only the tag is recorded.
#  - The very first publish (no published/* tag yet) is done by hand; see docs/releasing.md.
#
# Environment: PUBLISH_SKIP_CI=1 skips the dev CI check (local testing only);
#              DEV_REPO / PUBLIC_REPO override megabyte44/printbox-dev / megabyte44/printbox.
set -euo pipefail

DEV_REPO="${DEV_REPO:-megabyte44/printbox-dev}"
PUBLIC_REPO="${PUBLIC_REPO:-megabyte44/printbox}"

dry_run=0 yes=0 adopt=0
for a in "$@"; do
  case "$a" in
    --dry-run) dry_run=1 ;;
    --yes | -y) yes=1 ;;
    --adopt-upstream) adopt=1 ;;
    -h | --help) sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown argument: $a (use --dry-run, --yes, --adopt-upstream)" >&2; exit 2 ;;
  esac
done

die() { echo "REFUSING: $*" >&2; exit 1; }
say() { echo "==> $*"; }

cd "$(git rev-parse --show-toplevel)"

# --- a. branch, clean tree, pushed -------------------------------------------------------------
branch="$(git rev-parse --abbrev-ref HEAD)"
[ "$branch" = "main" ] || die "you are on '$branch'. Publish from dev 'main' only (git switch main)."
[ -z "$(git status --porcelain)" ] \
  || die "the working tree is not clean (modified or untracked files). Commit, stash or remove them:
$(git status --short)"
say "Fetching origin and upstream"
git fetch origin --tags --quiet || die "could not fetch origin."
git fetch upstream --no-tags --quiet || die "could not fetch upstream."
head="$(git rev-parse HEAD)"
git rev-parse --verify -q refs/remotes/origin/main >/dev/null || die "origin/main does not exist."
[ "$head" = "$(git rev-parse origin/main)" ] \
  || die "HEAD is not the same as origin/main. Push (or pull) so dev main is what you publish."
git rev-parse --verify -q refs/remotes/upstream/master >/dev/null || die "upstream/master does not exist."
pub_head="$(git rev-parse upstream/master)"

# --- b. dev CI green on HEAD -------------------------------------------------------------------
if [ "${PUBLISH_SKIP_CI:-}" = "1" ]; then
  echo "!!!!------------------------------------------------------------!!!!" >&2
  echo "!!!!  WARNING: PUBLISH_SKIP_CI=1, dev CI is NOT being checked.   !!!!" >&2
  echo "!!!!  Only use this for local testing.                          !!!!" >&2
  echo "!!!!------------------------------------------------------------!!!!" >&2
else
  say "Checking dev CI for ${head:0:12}"
  ok="$(gh run list -R "$DEV_REPO" --workflow ci.yml --commit "$head" --json status,conclusion \
    --jq '[.[] | select(.status=="completed" and .conclusion=="success")] | length')" \
    || die "could not query CI with gh (is it installed and logged in?)."
  [ "${ok:-0}" -ge 1 ] \
    || die "no successful completed CI run (ci.yml) for ${head:0:12} in $DEV_REPO. Wait for it to pass."
fi

# --- c. private files must not be in HEAD ------------------------------------------------------
say "Checking for private files in the tree"
bad=()
while IFS= read -r -d '' f; do
  base="${f##*/}"
  case "$f" in
    CLAUDE.md | */CLAUDE.md | AGENTS.md | */AGENTS.md) bad+=("$f") ;;
    .claude/* | */.claude/* | temp/* | */temp/* | tmp/* | */tmp/*) bad+=("$f") ;;
    *.pem | *.pfx | *.p12 | *.key | *.bundle) bad+=("$f") ;;
  esac
  case "$base" in
    .env.example) ;;
    .env | .env.*) bad+=("$f") ;;
    client_secret*.json) bad+=("$f") ;;
  esac
done < <(git ls-tree -r --name-only -z HEAD)
if [ "${#bad[@]}" -gt 0 ]; then
  printf '  %s\n' "${bad[@]}" >&2
  die "the files above are private and must never reach the public repo. Remove them from dev main (git rm) and add them to .gitignore."
fi

# --- d. last publish must match public master --------------------------------------------------
tag="$(git for-each-ref --sort=-refname --sort=-creatordate --count=1 \
  --format='%(refname:short)' 'refs/tags/published/*')"
[ -n "$tag" ] || die "no 'published/*' tag exists on origin, so there is no record of the last publish.
The first publish is done by hand: push the squashed commit to upstream master, then record it:
  git tag -a published/<UTC YYYYMMDD-HHMMSS> -m \"\$(printf 'version: <ver>\\npublic: <public sha>\\ndev: <dev sha>')\" <dev sha>
  git push origin published/<...>"
[ "$(git cat-file -t "refs/tags/$tag")" = "tag" ] || die "$tag is not an annotated tag."
msg="$(git tag -l --format='%(contents)' "$tag")"
last_public="$(sed -n 's/^public: *//p' <<<"$msg" | head -n1)"
last_dev="$(sed -n 's/^dev: *//p' <<<"$msg" | head -n1)"
[ -n "$last_public" ] && [ -n "$last_dev" ] || die "tag $tag has no 'public:' / 'dev:' lines in its annotation."
git cat-file -e "$last_public^{commit}" 2>/dev/null || die "recorded public commit $last_public is unknown locally (fetch upstream?)."
git cat-file -e "$last_dev^{commit}" 2>/dev/null || die "recorded dev commit $last_dev is unknown locally."
git merge-base --is-ancestor "$last_dev" HEAD || die "the dev commit recorded in $tag (${last_dev:0:12}) is not an ancestor of HEAD; dev history was rewritten?"
say "Last publish: $tag (public ${last_public:0:12}, dev ${last_dev:0:12})"

extra_authors=""
if [ "$pub_head" != "$last_public" ]; then
  git merge-base --is-ancestor "$last_public" "$pub_head" \
    || die "upstream/master (${pub_head:0:12}) does not descend from the last published commit ${last_public:0:12}: public history was rewritten. Investigate by hand."
  echo "upstream/master has commits that dev does not know about:" >&2
  git log --oneline "$last_public..$pub_head" >&2
  if [ "$adopt" -ne 1 ]; then
    die "public master moved since the last publish. Bring those changes into dev first:
  git cherry-pick $last_public..$pub_head      # on dev main; resolve conflicts if any
  git push origin main                           # wait for CI
  tools/publish.sh --adopt-upstream"
  fi
  say "--adopt-upstream: checking that HEAD already contains those changes"
  if ! git diff "$last_public" "$pub_head" | git apply --check --reverse; then
    die "HEAD does not contain all changes of the extra upstream commits (their patch does not reverse-apply). Cherry-pick them into dev main first."
  fi
  extra_authors="$(git log --format='%aN <%aE>' "$last_public..$pub_head")"
elif [ "$adopt" -eq 1 ]; then
  say "--adopt-upstream: upstream/master equals the last published commit; nothing to adopt."
fi

# --- e. nothing to publish ---------------------------------------------------------------------
now_tag="published/$(date -u +%Y%m%d-%H%M%S)"
record_tag() { # $1 = version label, $2 = public sha
  git tag -a "$now_tag" -m "Published $1
version: $1
public: $2
dev: $head" "$head"
  git push origin "refs/tags/$now_tag" \
    || { echo "Tag push failed. The public repo is already updated; run: git push origin $now_tag" >&2; exit 1; }
  say "Recorded $now_tag"
}
version="$(git show HEAD:merchant/Cargo.toml | sed -n 's/^version *= *"\([^"]*\)".*/\1/p' | head -n1)"
[ -n "$version" ] || die "could not read the version from merchant/Cargo.toml."
if [ "$(git rev-parse 'HEAD^{tree}')" = "$(git rev-parse 'upstream/master^{tree}')" ]; then
  if [ "$adopt" -eq 1 ] && [ "$pub_head" != "$last_public" ]; then
    say "Trees are identical; recording the adoption only (no new public commit)."
    if [ "$dry_run" -eq 1 ]; then
      say "dry run: would create tag $now_tag with public: ${pub_head:0:12}"
      exit 0
    fi
    record_tag "$version" "$pub_head"
    exit 0
  fi
  echo "Nothing to publish: dev main has the same tree as upstream/master."
  exit 0
fi

# --- f. merchant version ------------------------------------------------------------------------
# release.yml publishes whenever master's merchant version has no app-v<ver> tag on upstream.
if [ -n "$(git ls-remote --tags upstream "refs/tags/app-v${version}")" ]; then
  released=1
else
  released=0
fi
if git diff --quiet upstream/master HEAD -- merchant; then
  merchant_changed=0
else
  merchant_changed=1
  [ "$released" -eq 0 ] \
    || die "merchant/ changed but version $version is already released (tag app-v$version exists on upstream); bump merchant/Cargo.toml version."
fi
release_pending=0 trigger_hint=0
if [ "$released" -eq 0 ]; then
  release_pending=1
  title="Printbox $version"
  if [ "$merchant_changed" -eq 1 ]; then
    say "merchant/ changed: release.yml will publish app-v$version after the push."
  else
    say "app-v$version is not released yet: release.yml will publish it"
    if git diff --quiet upstream/master HEAD -- .github/workflows/release.yml; then
      trigger_hint=1
      say "the push will not trigger release.yml (paths filter); after publishing run: gh workflow run release.yml -R $PUBLIC_REPO --ref master"
    fi
  fi
else
  say "merchant/ unchanged: web/docs-only publish; no app release."
  title="Printbox web update $(date -u +%F)"
fi

# --- g. commit message ---------------------------------------------------------------------------
me="$(git config user.email || true)"
[ -n "$me" ] || die "git config user.email is not set."
msgfile="$(mktemp)"
trap 'rm -f "$msgfile"' EXIT
{
  echo "$title"
  echo
  git log --reverse --format='- %s' "$last_dev..HEAD"
  echo
  {
    git log --format='%aN <%aE>' "$last_dev..HEAD"
    git log --format='%(trailers:key=Co-authored-by,valueonly,separator=%x0a)' "$last_dev..HEAD"
    printf '%s\n' "$extra_authors"
  } | awk -v me="$(tr 'A-Z' 'a-z' <<<"$me")" '
      NF == 0 { next }
      {
        e = $0; sub(/^.*</, "", e); sub(/>.*$/, "", e); e = tolower(e)
        if (e == "" || e == me || seen[e]++) next
        print "Co-authored-by: " $0
      }'
} >"$msgfile"
# Collapse a possible trailing blank line (no co-authors).
sed -i -e :a -e '/^\n*$/{$d;N;ba' -e '}' "$msgfile"

# --- h. build the commit ---------------------------------------------------------------------------
new="$(git commit-tree 'HEAD^{tree}' -p upstream/master -F "$msgfile")"
echo
echo "---------------- commit message ----------------"
cat "$msgfile"
echo "------------------------------------------------"
git diff --stat upstream/master "$new"
echo "New public commit (local only so far): $new"
if [ "$dry_run" -eq 1 ]; then
  say "dry run: stopping before the push. Nothing was pushed or tagged."
  exit 0
fi
if [ "$yes" -ne 1 ]; then
  [ -t 0 ] || die "not a terminal and --yes not given; cannot ask for confirmation."
  read -r -p "Push this to $PUBLIC_REPO master? [y/N] " ans
  case "$ans" in y | Y | yes) ;; *) echo "Aborted."; exit 1 ;; esac
fi

# --- i. push (never forced) ------------------------------------------------------------------------
if ! git push upstream "$new:refs/heads/master"; then
  die "push to upstream master was rejected (public master moved meanwhile?). Nothing was tagged. Re-run the script."
fi

# --- j. record --------------------------------------------------------------------------------------
record_tag "$version" "$new"
echo
echo "Public commit: https://github.com/$PUBLIC_REPO/commit/$new"
if [ "$release_pending" -eq 1 ] && [ "$trigger_hint" -eq 1 ]; then
  echo "app-v$version is not released yet and this push does not trigger release.yml. Run: gh workflow run release.yml -R $PUBLIC_REPO --ref master"
elif [ "$release_pending" -eq 1 ]; then
  echo "release.yml will build and publish app-v$version (watch https://github.com/$PUBLIC_REPO/actions)."
else
  echo "No app release (merchant/ unchanged, app-v$version already released). Vercel will deploy the website."
fi
