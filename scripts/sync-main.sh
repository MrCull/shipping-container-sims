#!/usr/bin/env bash
# Merge the latest origin/main into the current PR branch, settling the clashes two Terminal Twin PRs always have.
# Usage: scripts/sync-main.sh | --continue (after resolving by hand) | --abort
#
# Settled by the script (the resolvers of scripts/merge-ticket.sh): ENGINE_VERSION (the higher side, minor +1) with both
# changelog comments, this branch's renumbered; when this branch changes the version, the "Checked against ENGINE_VERSION"
# line of each doc it changed; table rows both sides added at one place of a Terminal Twin doc, main's first; the render
# budget, each count main's plus what this branch added (scripts/merge-render-budget.mjs; CI's browser tests, or a local `verify`, then measure it);
# *.golden.json, tests/drawn-boxes.reference.json and tests/yard-peak-day.reference.json, regenerated on the merged tree
# (always when this branch changes ENGINE_VERSION, else after a clash). Any other conflict stops with
# exit 1 and its file names: resolve and `git add` them, then --continue.
#
# The merge is made on top of origin/main (main is its first parent, so `verify` checks this PR's changes), and the
# branch moves onto it only when all of that worked: until then the branch is untouched and --abort goes back to it.
# Nothing is pushed. Test: scripts/test-sync-main.sh
set -euo pipefail

budget=src/sims/terminal-twin/tests/browser/renderBudget.budget.ts
references=(src/sims/terminal-twin/tests/drawn-boxes.reference.json src/sims/terminal-twin/tests/yard-peak-day.reference.json)

# Reads "<branch> <regenerate 0|1>", written when the merge starts.
load_state() {
  [ -f "$state" ] || { echo "sync-main: no sync in progress." >&2; exit 2; }
  read -r branch regenerate < "$state"
}

# A doc is settled when each of its conflict hunks is one of two kinds:
# - nothing but "Checked against" lines: this branch's is kept, and bump_doc_versions corrects it;
# - table rows that both sides added and neither had before (every report adds one to docs/README.md): both are kept.
resolve_doc() {
  local tmp status=0
  tmp="$(mktemp -d)"
  if ! { git show ":2:$1" > "$tmp/main" && git show ":1:$1" > "$tmp/base" && git show ":3:$1" > "$tmp/branch"; } 2>/dev/null; then
    rm -rf "$tmp"
    return 1 # added or deleted on one side
  fi
  git merge-file -p --diff3 "$tmp/main" "$tmp/base" "$tmp/branch" > "$tmp/merged" 2>/dev/null || true
  awk '/^<<<<<<< /{side=1; main=base=branch=""; checked=rows=1; next}
       side && /^\|\|\|\|\|\|\| /{side=2; next}
       side && /^=======$/{side=3; next}
       side && /^>>>>>>> /{
         if (checked) printf "%s", branch
         else if (rows && base == "") printf "%s%s", main, branch
         else bad=1
         side=0; next }
       side {
         if (!/^Checked against ENGINE_VERSION [0-9.]+\.?$/) checked=0
         if (!/^\|/) rows=0
         if (side == 1) main=main $0 "\n"; else if (side == 2) base=base $0 "\n"; else branch=branch $0 "\n"
         next }
       {print} END {exit bad}' "$tmp/merged" > "$tmp/settled" || status=1
  if [ "$status" = 0 ]; then
    cat "$tmp/settled" > "$1"
    git add -- "$1"
  fi
  rm -rf "$tmp"
  return "$status"
}

# Adds this branch's change of each count to main's. The file is left as git's merge left it when that cannot be done.
resolve_budget() {
  local tmp status=0
  tmp="$(mktemp -d)"
  { git show ":1:$1" > "$tmp/base" && git show ":2:$1" > "$tmp/main" && git show ":3:$1" > "$tmp/branch" &&
    node scripts/merge-render-budget.mjs "$tmp/base" "$tmp/main" "$tmp/branch" > "$tmp/settled"; } || status=1
  if [ "$status" = 0 ]; then
    cat "$tmp/settled" > "$1"
    git add -- "$1"
    echo "Render budget: both sides' changes added together. Read the reasons above the counts and make them one."
  fi
  rm -rf "$tmp"
  return "$status"
}

resolve_known_conflicts() {
  local f
  while IFS= read -r f; do
    if [ "$f" = "$engine" ]; then
      if resolve_engine_version; then regenerate=1; fi
    elif [[ "$f" == src/sims/terminal-twin/*.golden.json || " ${references[*]} " == *" $f "* ]]; then
      # a file one side deleted has no version to take: left for a person
      if git checkout -q --theirs -- "$f" 2>/dev/null; then git add -- "$f"; regenerate=1; fi
    elif [ "$f" = "$budget" ]; then
      resolve_budget "$f" || true
    elif [[ "$f" == src/sims/terminal-twin/docs/*.md || "$f" == src/sims/terminal-twin/terminal-twin-AGENTS.md ]]; then
      resolve_doc "$f" || true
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
  # Such a PR's figures are measured again even without a clash: main can hold ones measured without its engine (#579).
  if [ "$(version_at "$(git merge-base "$before" "$branch")")" != "$(version_at "$branch")" ]; then
    bump_doc_versions "$branch"
    regenerate=1
  fi
  if [ "$regenerate" = 1 ]; then
    git diff --quiet "$branch" HEAD -- pnpm-lock.yaml || pnpm install --frozen-lockfile
    pnpm run tt:golden --update
    UPDATE_GOLDEN=1 UPDATE_DRAWN_BOXES=1 UPDATE_PEAK_DAY=1 pnpm exec vitest run --project terminal-twin drawn-boxes yard-peak-day external-replay
    git add -u -- ':(glob)src/sims/terminal-twin/**/*.golden.json' "${references[@]}"
    git diff --cached --quiet || fold_into_merge "Regenerate goldens on the merged tree"
  fi
  scripts/check-engine-version.sh "$before"
  local merged
  merged="$(git rev-parse HEAD)"
  git checkout -q "$branch"
  git merge -q --ff-only "$merged"
  rm -f "$state"
  echo "OK: origin/main merged into $branch. Next: git push. CI runs every check on it, so no local verify first unless you resolved code by hand."
  if [ "$regenerate" = 1 ]; then
    echo "Goldens regenerated: check that the change is the one this PR intends: git diff origin/main HEAD -- '*.golden.json' '*.reference.json'"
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
