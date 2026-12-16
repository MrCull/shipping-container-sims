#!/usr/bin/env bash
# Merge a finished ticket branch into the current integration branch and verify it.
# Usage: scripts/merge-ticket.sh [--push] [--smoke | --smoke-all] <prefix>/<N>-<slug> (tt/, yardshift/, any sim)
# Output goes to the terminal and to .merge-ticket.log; the last line is "EXIT <code>", so a background run
# is finished when `tail -1 .merge-ticket.log` shows it. --push pushes the integration branch after a verified merge.
# Smoke specs do not run here: CI runs them after each pushed merge (docs/agents/implementing.md, step 3).
# --smoke runs only the smoke groups this merge needs (scripts/smoke-select.mjs, map in scripts/smoke-map.txt);
# --smoke-all runs every dev spec except @load (hours on one local worker).
# Routine conflicts are resolved by the script: in the engine simulation module, ENGINE_VERSION (the higher version,
# minor +1) and both sides' changelog comments (the ticket's renumbered); *.golden.json (the ticket's taken, then
# UPDATE_GOLDEN=1 for that sim on the merged tree). When the merged ENGINE_VERSION differs from the ticket's, the
# "Checked against ENGINE_VERSION" line of each Terminal Twin doc the ticket changed is raised to it.
# A merge that changes tests/drawn-boxes.reference.json or ENGINE_VERSION runs the render-budget smoke and fails when it
# is over (#364; an engine change moves the boxes in view at the guard's run point, #446 and #448).
# A merge that changes a .vue file and adds nothing under docs/prototypes/<N>/ warns.
# Stops without committing on any other conflict (the index left as git's merge left it). A check that fails once the
# merge commit exists (golden regeneration, verify, the render budget) stops with that commit on the integration branch
# and prints the `git reset --hard <pre-merge tip>` line that undoes it. A verified merge then sets the
# ticket's row in handover.md to "merged in branch (<merge sha>)" and commits that alone (tested by
# scripts/test-merge-ticket.sh), with a `Claude-Session: $CLAUDE_SESSION_URL` trailer when that variable is set
# (export it to the session link before running). The GitHub merged-in-branch label stays a manual step (docs/agents/implementing.md).
set -euo pipefail
if [ -z "${MERGE_TICKET_LOGGING:-}" ] && [ "${BASH_SOURCE[0]}" = "$0" ]; then
  export MERGE_TICKET_LOGGING=1
  set +e
  "$0" "$@" 2>&1 | tee .merge-ticket.log
  code=${PIPESTATUS[0]}
  echo "EXIT $code" | tee -a .merge-ticket.log
  exit "$code"
fi
push="" smoke=""
while [ "${1:-}" = "--push" ] || [ "${1:-}" = "--smoke" ] || [ "${1:-}" = "--smoke-all" ]; do
  case "$1" in --push) push=1 ;; --smoke) smoke=${smoke:-sel} ;; --smoke-all) smoke=all ;; esac
  shift
done
branch="${1:?usage: scripts/merge-ticket.sh <ticket-branch>}"

# The ticket's row in handover.md (its "| #<N> |" line) gets "merged in branch (<sha>)" as its Status and an empty
# Claimed by cell; every other byte of the file is kept. The change is committed on its own. A missing row is a
# warning, not a failure: the merge itself is green. No handover.md at all is silent.
mark_handover() { # mark_handover <ticket-branch> <merge-sha>
  local n file=handover.md
  if [[ "$1" =~ ^[^/]+/([0-9]+)- ]]; then n="${BASH_REMATCH[1]}"; else
    echo "handover: $1 is not <prefix>/<N>-<slug>; handover.md not updated" >&2; return 0
  fi
  [ -f "$file" ] || return 0 # a run that fits in one session has no handover.md: nothing to mark, nothing to warn
  if ! awk -F'|' -v n="#$n" '$2 ~ "^ *" n " *$" {found = 1} END {exit !found}' "$file"; then
    echo "handover: no row for #$n in $file; handover.md not updated, set the row by hand" >&2
    return 0
  fi
  awk -F'|' -v OFS='|' -v n="#$n" -v sha="$2" '
    !done && $2 ~ "^ *" n " *$" {$5 = " merged in branch (" sha ") "; $6 = " "; done = 1}
    {print}' "$file" > "$file.tmp" && mv "$file.tmp" "$file"
  if ! git diff --quiet -- "$file"; then
    # AGENTS.md: a commit's only trailer is the session link; CLAUDE_SESSION_URL supplies it (none when unset).
    local trailer=()
    [ -n "${CLAUDE_SESSION_URL:-}" ] && trailer=(-m "Claude-Session: $CLAUDE_SESSION_URL")
    git commit -q -m "handover: #$n merged in branch ($2)" "${trailer[@]}" -- "$file"
  fi
  echo "handover: #$n row reads merged in branch ($2)."
}

engine=src/sims/terminal-twin/engine/simulation.ts
version_of() { sed -n "s/^export const ENGINE_VERSION = '\([0-9.]*\)'.*/\1/p" | head -1; }

# resolve_engine_version: the engine simulation module's conflict hunks hold only `//` changelog comment lines and
# ENGINE_VERSION lines. Writes ours' comments, then theirs' with the ticket's own version number renumbered, and one
# ENGINE_VERSION: the higher of the two sides with its minor +1 (patch 0). Returns 1, touching nothing, on any other
# line in a hunk (a diff3 base section included). Sets resolved_version.
resolved_version=""
resolve_engine_version() {
  local file=$engine a b top
  a="$(git show ":2:$file" | version_of)"
  b="$(git show ":3:$file" | version_of)"
  [ -n "$a" ] && [ -n "$b" ] || return 1
  awk '/^<<<<<<< /{f=1; next} /^>>>>>>> /{f=0; next} f && !/^=======$/ && !/^[ \t]*\/\// &&
       !/^export const ENGINE_VERSION = / {bad=1} END {exit bad}' "$file" || return 1
  top="$(printf '%s\n%s\n' "$a" "$b" | sort -V | tail -1)"
  local major="${top%%.*}" rest="${top#*.}"
  resolved_version="$major.$(( ${rest%%.*} + 1 )).0"
  awk -v b="$b" -v next_v="$resolved_version" '
    function vline() { print "export const ENGINE_VERSION = '\''" next_v "'\''" }
    /^<<<<<<< /{side = 1; hasv = 0; next}
    side && /^=======$/ {side = 2; next}
    side && /^>>>>>>> /{side = 0; if (hasv) vline(); next}
    side && /^export const ENGINE_VERSION = / {hasv = 1; next}
    side == 2 { match($0, /^[ \t]*/); lead = substr($0, 1, RLENGTH); rest = substr($0, RLENGTH + 1)
                if (index(rest, "// " b) == 1) $0 = lead "// " next_v substr(rest, length("// " b) + 1) }
    side {print; next}
    /^export const ENGINE_VERSION = / {vline(); next}
    {print}' "$file" > "$file.tmp" && mv "$file.tmp" "$file"
  git add "$file"
  echo "ENGINE_VERSION conflict resolved: $a and $b -> $resolved_version (both changelog comments kept, the ticket's renumbered)."
}

# resolve_conflicts: resolves a merge whose only conflicts are the engine simulation module (resolve_engine_version)
# and *.golden.json files present on both sides (theirs taken here; regenerate_goldens re-blesses them on the merged
# tree), then commits it. Returns 1 when any other file conflicts (a golden one side deleted included) or a step fails,
# with every file it touched put back in its conflicted state. Sets golden_sims to the sims whose goldens conflicted.
# It runs as the right-hand side of `!git merge && !resolve_conflicts`, where set -e is off: every step is checked.
golden_sims=""
resolve_conflicts() {
  local unmerged f goldens=() has_engine="" touched=() sims=""
  unmerged="$(git diff --name-only --diff-filter=U)"
  [ -n "$unmerged" ] || return 1
  while IFS= read -r f; do
    if [ "$f" = "$engine" ]; then has_engine=1
    elif [[ "$f" == *.golden.json ]] && git rev-parse -q --verify ":2:$f" >/dev/null &&
         git rev-parse -q --verify ":3:$f" >/dev/null; then goldens+=("$f")
    else return 1; fi
  done <<< "$unmerged"
  if [ -n "$has_engine" ]; then
    touched+=("$engine")
    resolve_engine_version || { restore_conflicts "${touched[@]}"; return 1; }
  fi
  for f in "${goldens[@]}"; do
    touched+=("$f")
    { git checkout -q --theirs -- "$f" && git add -- "$f"; } || { restore_conflicts "${touched[@]}"; return 1; }
    [[ "$f" =~ ^src/sims/([^/]+)/ ]] && sims="$(printf '%s\n%s\n' "$sims" "${BASH_REMATCH[1]}" | sed '/^$/d' | sort -u)"
  done
  git commit -q --no-edit || { restore_conflicts "${touched[@]}"; return 1; }
  golden_sims="$sims"
  [ ${#goldens[@]} -eq 0 ] || echo "Golden conflicts taken from the ticket, regenerated on the merged tree next: ${goldens[*]}"
}

# restore_conflicts <file>...: puts each file back to its conflicted merge state (markers in the tree, unmerged index).
restore_conflicts() {
  local f
  for f in "$@"; do rm -f "$f.tmp"; git checkout -q -m -- "$f" 2>/dev/null || true; done
}

# fold_into_merge <message>: commits the staged change into the merge commit this run made (first parent the pre-merge
# tip), or as a commit of its own otherwise. On a fast-forward HEAD is the implementer's own merge commit, already on
# the ticket branch: its first parent is not the pre-merge tip, so it is never rewritten.
fold_into_merge() {
  if [ "$(git rev-parse -q --verify HEAD^1)" = "$before" ] && git rev-parse -q --verify HEAD^2 >/dev/null; then
    git commit -q --amend --no-edit
  else
    git commit -q -m "$1"
  fi
}

# regenerate_goldens: UPDATE_GOLDEN=1 runs each sim in golden_sims on the merged tree and folds the re-blessed
# goldens into the merge commit. Reading the KPI change in the diff stays the orchestrator's job.
regenerate_goldens() {
  local sim
  [ -n "$golden_sims" ] || return 0
  for sim in $golden_sims; do UPDATE_GOLDEN=1 pnpm run test:sim "$sim"; done
  git add -u -- ':(glob)**/*.golden.json'
  git diff --cached --quiet || fold_into_merge "Regenerate goldens on the merged tree"
  echo "Goldens regenerated on the merged tree ($golden_sims); read the KPI change: git diff $before HEAD -- '*.golden.json'"
}

# bump_doc_versions <ticket-branch>: when the merged ENGINE_VERSION differs from the ticket's, every Terminal Twin doc
# the ticket changed (not docs/reports/) gets the merged version on its "Checked against ENGINE_VERSION" line, so
# scripts/check-doc-engine-version.mjs passes. Folded into the merge commit.
bump_doc_versions() {
  local now theirs base f changed=()
  now="$(version_of < "$engine")"
  theirs="$(git show "$1:$engine" 2>/dev/null | version_of)"
  [ -n "$now" ] && [ "$now" != "$theirs" ] || return 0
  base="$(git merge-base "$before" "$1")"
  while IFS= read -r f; do
    [ -f "$f" ] && [[ "$f" == *.md ]] && [[ "$f" != src/sims/terminal-twin/docs/reports/* ]] || continue
    sed -i -E "s/(Checked against ENGINE_VERSION )[0-9]+\.[0-9]+\.[0-9]+/\1$now/g" "$f"
    git diff --quiet -- "$f" && continue
    git add -- "$f"
    changed+=("$f")
  done < <(git diff --name-only --diff-filter=AMR "$base" "$1" -- src/sims/terminal-twin/docs/)
  [ ${#changed[@]} -gt 0 ] || return 0
  fold_into_merge "docs: Checked against ENGINE_VERSION $now"
  echo "Checked against ENGINE_VERSION $now in: ${changed[*]}"
}

# warn_screenshot <ticket-branch>: a merge that changes a .vue file and adds nothing under docs/prototypes/<N>/
# (docs/agents/implementer-brief.md, Screenshot) gets a warning; the merge stays green.
warn_screenshot() {
  local vue dir=docs/prototypes/
  vue="$(git diff --name-only "$before" HEAD -- ':(glob)**/*.vue')"
  [ -n "$vue" ] || return 0
  [[ "$1" =~ ^[^/]+/([0-9]+)- ]] && dir="docs/prototypes/${BASH_REMATCH[1]}/"
  [ -z "$(git diff --name-only --diff-filter=A "$before" HEAD -- "$dir")" ] || return 0
  echo "WARNING: $1 changes .vue files but adds no screenshot under $dir (docs/agents/implementer-brief.md, Screenshot):" $vue >&2
}

# Sourced (scripts/test-merge-ticket.sh): define the functions only.
[ "${BASH_SOURCE[0]}" = "$0" ] || return 0

current="$(git rev-parse --abbrev-ref HEAD)"
git fetch -q origin "$current"
git merge --ff-only "origin/$current" >/dev/null 2>&1 || true
# The pre-merge tip is verify's base: when the ticket branch already holds it, the merge fast-forwards onto the
# implementer's own merge commit, whose first parent (verify's default base) would hide the ticket's changes.
before="$(git rev-parse HEAD)"
if ! git merge --no-edit "$branch" && ! resolve_conflicts; then
  echo "CONFLICT merging $branch into $current. Unmerged files:" >&2
  git diff --name-only --diff-filter=U >&2
  echo "Resolve them (keep both sides of additive changes, the higher ENGINE_VERSION), 'git add', 'git commit', then run 'scripts/check-engine-version.sh' and 'pnpm run verify'." >&2
  if git diff --name-only --diff-filter=U | grep -q '\.golden\.json$'; then
    echo "Goldens never merge by hand: 'git checkout --theirs' the *.golden.json files, resolve the rest, then 'UPDATE_GOLDEN=1 pnpm test' on the merged tree and check the KPI change in 'git diff' is what both tickets intended before committing." >&2
  fi
  exit 1
fi
# From here the merge is committed on the integration branch: a failed step says how to undo it.
trap 'code=$?; [ "$code" -eq 0 ] || echo "FAILED after the merge commit: it is still on $current. Undo it with: git reset --hard $before" >&2' EXIT
bump_doc_versions "$branch"
regenerate_goldens
merged="$(git rev-parse --short HEAD)"
scripts/check-engine-version.sh
pnpm run verify "$before"
# A new drawn-boxes reference or engine version changes the TTI baseline scene and so the render budget (#364): over
# budget fails here. RENDER_BUDGET_UPDATE=1 on that smoke writes the measured counts for the ticket to commit.
engine_line() { git show "$1:src/sims/terminal-twin/engine/simulation.ts" 2>/dev/null | grep -m1 '^export const ENGINE_VERSION'; }
if ! git diff --quiet "$before" HEAD -- src/sims/terminal-twin/tests/drawn-boxes.reference.json ||
  [ "$(engine_line "$before")" != "$(engine_line HEAD)" ]; then
  echo "drawn-boxes.reference.json or ENGINE_VERSION changed: running the render-budget smoke."
  pnpm run test:smoke --project dev --grep "rendering budget"
fi
if [ "$smoke" = "all" ]; then
  pnpm run test:smoke --project dev --grep-invert @load
elif [ -n "$smoke" ]; then
  node scripts/smoke-select.mjs --base HEAD^1 --head HEAD
  grep="$(node scripts/smoke-select.mjs --base HEAD^1 --head HEAD --grep)"
  if [ -n "$grep" ]; then pnpm run test:smoke --project dev --grep "$grep" --grep-invert @load; fi
fi
warn_screenshot "$branch"
echo "OK: $branch merged into $current and verified."
mark_handover "$branch" "$merged"
if [ -n "$push" ]; then
  git push -q -u origin "$current"
  echo "Pushed $current."
else
  echo "Not pushed. Run git push when ready."
fi
