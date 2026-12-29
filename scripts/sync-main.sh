#!/usr/bin/env bash
# Merge the latest origin/main into the current PR branch, settling the clashes two Terminal Twin PRs always have.
# Usage: scripts/sync-main.sh | --continue (after resolving by hand) | --abort
#
# Settled by the script (the resolvers of scripts/merge-ticket.sh): ENGINE_VERSION (the higher side, minor +1) with both
# changelog comments, this branch's renumbered; when this branch changes the version, the "Checked against ENGINE_VERSION"
# line of each doc it changed;
# *.golden.json and tests/drawn-boxes.reference.json, regenerated on the merged tree. Any other conflict stops with
# exit 1 and its file names: resolve and `git add` them, then --continue.
#
# The merge is made on top of origin/main (main is its first parent, so `verify` checks this PR's changes), and the
# branch moves onto it only when all of that worked: until then the branch is untouched and --abort goes back to it.
# Nothing is pushed. Test: scripts/test-sync-main.sh
set -euo pipefail

drawn=src/sims/terminal-twin/tests/drawn-boxes.reference.json

# Reads "<branch> <regenerate 0|1>", written when the merge starts.
load_state() {
  [ -f "$state" ] || { echo "sync-main: no sync in progress." >&2; exit 2; }
  read -r branch regenerate < "$state"
}

# A doc whose conflict hunks hold nothing but "Checked against" lines keeps this branch's; bump_doc_versions corrects it.
resolve_checked_line() {
  awk '/^<<<<<<< /{f=1; next} /^>>>>>>> /{f=0; next}
       f && !/^=======$/ && !/^Checked against ENGINE_VERSION [0-9.]+\.?$/ {bad=1} END {exit bad}' "$1" || return 1
  awk '/^<<<<<<< /{side=1; next} side && /^=======$/{side=2; next} side && /^>>>>>>> /{side=0; next} side != 1' "$1" > "$1.tmp"
  mv "$1.tmp" "$1"
  git add -- "$1"
}

resolve_known_conflicts() {
  local f
  while IFS= read -r f; do
    if [ "$f" = "$engine" ]; then
      if resolve_engine_version; then regenerate=1; fi
    elif [[ "$f" == src/sims/terminal-twin/*.golden.json || "$f" == "$drawn" ]]; then
      # a file one side deleted has no version to take: left for a person
      if git checkout -q --theirs -- "$f" 2>/dev/null; then git add -- "$f"; regenerate=1; fi
    elif [[ "$f" == src/sims/terminal-twin/docs/*.md ]]; then
      resolve_checked_line "$f" || true
    fi
  done < <(git diff --name-only --diff-filter=U)
  echo "$branch $regenerate" > "$state"
}

version_at() { git show "$1:$engine" 2>/dev/null | version_of; }

finish() {
  local left
  left="$(git diff --name-only --diff-filter=U)"
  if [ -n "$left" ]; then
    printf 'sync-main: resolve these, git add them, then run scripts/sync-main.sh --continue (or --abort):\n%s\n' "$left" >&2
    exit 1
  fi
  if git rev-parse -q --verify MERGE_HEAD >/dev/null; then git commit -q --no-edit; fi
  before="$(git rev-parse HEAD^1)" # fold_into_merge and bump_doc_versions read it
  # Only for a PR that changes the engine itself: otherwise main's version on the line would claim a check nobody made.
  if [ "$(version_at "$(git merge-base "$before" "$branch")")" != "$(version_at "$branch")" ]; then bump_doc_versions "$branch"; fi
  if [ "$regenerate" = 1 ]; then
    git diff --quiet "$branch" HEAD -- pnpm-lock.yaml || pnpm install --frozen-lockfile
    pnpm run tt:golden --update
    UPDATE_DRAWN_BOXES=1 pnpm exec vitest run --project terminal-twin drawn-boxes
    git add -u -- ':(glob)src/sims/terminal-twin/**/*.golden.json' "$drawn"
    git diff --cached --quiet || fold_into_merge "Regenerate goldens on the merged tree"
  fi
  scripts/check-engine-version.sh "$before"
  local merged
  merged="$(git rev-parse HEAD)"
  git checkout -q "$branch"
  git merge -q --ff-only "$merged"
  rm -f "$state"
  echo "OK: origin/main merged into $branch. Next: pnpm run verify, then git push."
  if [ "$regenerate" = 1 ]; then
    echo "Goldens regenerated: check that the change is the one this PR intends: git diff origin/main HEAD -- '*.golden.json'"
    echo "Hashes pinned inside a test (measurement-warmup.test.ts) are not regenerated: verify names any that moved."
  fi
}

main() {
  cd "$(git rev-parse --show-toplevel)"
  state="$(git rev-parse --git-path sync-main)"
  # shellcheck source=scripts/merge-ticket.sh
  MERGE_TICKET_LOGGING=1 . scripts/merge-ticket.sh sourced # functions only: resolve_engine_version, bump_doc_versions, fold_into_merge
  case "${1:-}" in
    --continue) load_state; finish; return ;;
    --abort)
      load_state
      git merge --abort 2>/dev/null || git reset -q --hard
      git checkout -q "$branch"
      rm -f "$state"
      echo "sync-main: back on $branch, unchanged."
      return ;;
    '') ;;
    *) echo "Usage: scripts/sync-main.sh [--continue | --abort]" >&2; exit 2 ;;
  esac
  [ ! -f "$state" ] || { echo "sync-main: a sync is in progress: --continue or --abort." >&2; exit 2; }
  branch="$(git symbolic-ref -q --short HEAD)" || { echo "sync-main: not on a branch." >&2; exit 2; }
  [ "$branch" != main ] || { echo "sync-main: run it on a PR branch, not main." >&2; exit 2; }
  [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "sync-main: commit or stash your changes first." >&2; exit 2; }
  git fetch -q origin main
  if git merge-base --is-ancestor origin/main HEAD; then echo "OK: $branch already holds origin/main."; return; fi
  regenerate=0
  echo "$branch $regenerate" > "$state"
  git checkout -q --detach origin/main
  # --no-ff: a branch that only trails main still gets a merge commit, never a rewrite. The message is the one
  # scripts/merge-pr.mjs leaves out of the squash.
  git merge --no-ff -m "Merge remote-tracking branch 'origin/main' into $branch" "$branch" || resolve_known_conflicts
  finish
}

main "$@"
exit
