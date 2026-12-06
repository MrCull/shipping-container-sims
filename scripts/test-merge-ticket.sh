#!/usr/bin/env bash
# Tests scripts/merge-ticket.sh on scratch repositories: after a green merge the ticket's row in handover.md reads
# "merged in branch (<merge sha>)" in a commit of its own, with no other line changed; a failed check or a missing row
# leaves handover.md alone. Cases 9 to 14 (#425 retro): changelog-comment and golden conflicts resolved, doc
# "Checked against" lines raised, the render-budget smoke on a drawn-boxes change, the screenshot warning. Case 15 (#438 review): no amend of
# the ticket's own merge commit on a fast-forward, a golden modify/delete conflict restores the engine file, the reset
# line after a failed post-merge step, indented changelog comments renumbered. `pnpm` is a fake that succeeds unless FAKE_PNPM_FAIL names the command that must fail.
# Usage: scripts/test-merge-ticket.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

fails=0
check() { # check <description> <condition-exit-status>
  if [ "$2" -eq 0 ]; then echo "ok   - $1"; else echo "FAIL - $1"; fails=$((fails + 1)); fi
}

bin="$scratch/bin"
mkdir -p "$bin"
cat > "$bin/pnpm" <<'EOF'
#!/usr/bin/env bash
# Fake pnpm: "pnpm run <name>" exits 1 when <name> is listed in FAKE_PNPM_FAIL, otherwise 0.
echo "fake pnpm $*"
[ "${FAKE_PNPM_FAIL:-}" = "${2:-}" ] && exit 1
# "UPDATE_GOLDEN=1 pnpm run test:sim <id>" re-blesses that sim's goldens: each one's content becomes "regenerated <id>"
if [ "${UPDATE_GOLDEN:-}" = 1 ] && [ "${2:-}" = test:sim ]; then
  find "src/sims/$3" -name '*.golden.json' -exec sh -c 'echo "regenerated $2" > "$1"' _ {} "$3" \;
fi
exit 0
EOF
chmod +x "$bin/pnpm"

ticket=tt/182-worktree-cleanup # the ticket branch make_repo creates and run_merge merges; cases 7 and 8 change it

make_repo() { # make_repo <name> [norow]: an origin and a clone on integration branch "integ" with handover.md,
  # the merge scripts and a ticket branch $ticket (default tt/182-worktree-cleanup) that integ does not yet contain
  local dir="$scratch/$1"
  git init -q --bare "$dir.git"
  git init -q -b integ "$dir"
  git -C "$dir" remote add origin "$dir.git"
  git -C "$dir" config push.negotiate false # a global push.negotiate=true warns on these local remotes
  mkdir -p "$dir/scripts" "$dir/src/sims/terminal-twin/engine"
  cp "$here/merge-ticket.sh" "$here/check-engine-version.sh" "$dir/scripts/"
  echo "export const ENGINE_VERSION = '1.0.0'" > "$dir/src/sims/terminal-twin/engine/simulation.ts"
  cat > "$dir/handover.md" <<'EOF'
# Handover: test run

| Ticket | Subject | Blocked by | Status | Claimed by |
|---|---|---|---|---|
| #181 | test:related | none | merged in branch (90d6ccc) | |
| #182 | dead worktree cleanup | #179 | in progress | implementer (wave 2) |
| #183 | yard deadlock | none | in progress | implementer (wave 1) |
EOF
  [ "${2:-}" = norow ] && sed -i '/^| #182 /d' "$dir/handover.md"
  echo base > "$dir/base.txt"
  git -C "$dir" add -A && git -C "$dir" commit -q -m "integ: base"
  git -C "$dir" push -q -u origin integ
  git -C "$dir" checkout -q -b "$ticket"
  echo ticket > "$dir/ticket.txt" && git -C "$dir" add -A && git -C "$dir" commit -q -m "ticket: work"
  git -C "$dir" checkout -q integ
  # the integration branch moves on, so the merge is a real merge commit and not a fast-forward
  echo other > "$dir/other.txt" && git -C "$dir" add -A && git -C "$dir" commit -q -m "integ: other ticket"
  git -C "$dir" push -q origin integ
  git -C "$dir" show HEAD:handover.md > "$scratch/$1-before.md"
  echo "$dir"
}

run_merge() { # run_merge <repo> [flags]: merge-ticket.sh on the ticket branch, output to the log only
  local r="$1"; shift
  (cd "$r" && PATH="$bin:$PATH" scripts/merge-ticket.sh "$@" "$ticket" >/dev/null 2>&1)
}

# Case 1: green merge, pushed. The row shows the merge commit, the handover change is one line in one commit.
repo="$(make_repo green)"
run_merge "$repo" --push; code=$?
check "green merge exits 0" "$code"
check "log ends with EXIT 0" "$([ "$(tail -1 "$repo/.merge-ticket.log")" = "EXIT 0" ]; echo $?)"
merge_sha="$(git -C "$repo" rev-parse --short HEAD^)"
ticket_tip="$(git -C "$repo" rev-parse --short tt/182-worktree-cleanup)"
check "HEAD^ is a merge commit whose second parent is the ticket tip, and differs from it" "$([ "$(git -C "$repo" rev-parse --short HEAD^^2 2>/dev/null)" = "$ticket_tip" ] && [ "$merge_sha" != "$ticket_tip" ]; echo $?)"
expected="| #182 | dead worktree cleanup | #179 | merged in branch ($merge_sha) | |"
check "the #182 row reads '$expected'" "$(git -C "$repo" show HEAD:handover.md | grep -qxF "$expected"; echo $?)"
check "exactly one line of handover.md changed ($(diff "$scratch/green-before.md" <(git -C "$repo" show HEAD:handover.md) | grep -c '^[<>]') diff lines)" "$([ "$(diff "$scratch/green-before.md" <(git -C "$repo" show HEAD:handover.md) | grep -c '^[<>]')" -eq 2 ]; echo $?)"
check "handover update is its own commit touching only handover.md" "$([ "$(git -C "$repo" log -1 --format=%s)" = "handover: #182 merged in branch ($merge_sha)" ] && [ "$(git -C "$repo" show --name-only --format= HEAD)" = "handover.md" ]; echo $?)"
check "--push pushed the handover commit" "$([ "$(git -C "$repo" rev-parse integ)" = "$(git -C "$repo" rev-parse HEAD)" ] && [ "$(git -C "$repo.git" rev-parse integ)" = "$(git -C "$repo" rev-parse HEAD)" ]; echo $?)"
check "verify ran against the pre-merge tip" "$(grep -qxF "fake pnpm run verify $(git -C "$repo" rev-parse HEAD^^1)" "$repo/.merge-ticket.log"; echo $?)"
check "tracked tree is clean after the run" "$([ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ]; echo $?)"

# Case 2: a failed check (verify) stops before the handover update: the row stays as it was.
repo="$(make_repo red)"
FAKE_PNPM_FAIL=verify run_merge "$repo"; code=$?
check "failed verify exits non-zero" "$([ "$code" -ne 0 ]; echo $?)"
check "failed verify leaves handover.md unchanged" "$(git -C "$repo" show HEAD:handover.md | cmp -s - "$scratch/red-before.md"; echo $?)"
check "failed verify logs EXIT non-zero" "$([ "$(tail -1 "$repo/.merge-ticket.log")" != "EXIT 0" ]; echo $?)"
check "failed verify prints the reset line to the pre-merge tip" "$(grep -qF "git reset --hard $(git -C "$repo" rev-parse HEAD^1)" "$repo/.merge-ticket.log"; echo $?)"

# Case 3: no row for the ticket: the merge is still green, handover.md is left alone and the log says so.
repo="$(make_repo norow norow)"
run_merge "$repo"; code=$?
check "merge without a #182 row still exits 0" "$code"
check "missing row leaves handover.md unchanged" "$(git -C "$repo" show HEAD:handover.md | cmp -s - "$scratch/norow-before.md"; echo $?)"
check "missing row is reported in the log" "$(grep -q 'no row for #182' "$repo/.merge-ticket.log"; echo $?)"

# Case 3b: no handover.md at all (a one-session run): the merge is green and the log carries no handover warning.
repo="$(make_repo nofile)"
git -C "$repo" rm -q handover.md && git -C "$repo" commit -q -m "integ: no handover" && git -C "$repo" push -q origin integ
run_merge "$repo"; code=$?
check "merge without handover.md exits 0" "$code"
check "no handover.md gives no handover warning" "$(! grep -q 'handover:' "$repo/.merge-ticket.log"; echo $?)"

# Cases 4 and 5: both sides bumped ENGINE_VERSION. Only that line conflicting is resolved by the script (higher, minor +1);
# another conflicting line stops the merge as before.
conflict_repo() { # conflict_repo <name> <extra: yes|no>
  local d f=src/sims/terminal-twin/engine/simulation.ts
  d="$(make_repo "$1")"
  git -C "$d" checkout -q tt/182-worktree-cleanup
  echo "export const ENGINE_VERSION = '1.3.0'" > "$d/$f"
  [ "$2" = yes ] && echo ticket-side > "$d/base.txt"
  git -C "$d" commit -qam "ticket: bump"
  git -C "$d" checkout -q integ
  echo "export const ENGINE_VERSION = '1.5.0'" > "$d/$f"
  [ "$2" = yes ] && echo integ-side > "$d/base.txt"
  git -C "$d" commit -qam "integ: bump" && git -C "$d" push -q origin integ
  echo "$d"
}
vf=src/sims/terminal-twin/engine/simulation.ts
repo="$(conflict_repo vconf no)"
run_merge "$repo"; code=$?
check "ENGINE_VERSION-only conflict merges and exits 0" "$code"
check "resolved version is above both (1.6.0)" "$(grep -q "'1.6.0'" "$repo/$vf"; echo $?)"
check "no conflict markers remain" "$(! grep -q '^<<<<<<<' "$repo/$vf"; echo $?)"
check "result is a merge commit with the ticket as second parent" "$([ "$(git -C "$repo" rev-parse --short HEAD^^2)" = "$(git -C "$repo" rev-parse --short tt/182-worktree-cleanup)" ]; echo $?)"

repo="$(conflict_repo vconf2 yes)"
run_merge "$repo"; code=$?
check "extra conflicting line stops the merge (non-zero)" "$([ "$code" -ne 0 ]; echo $?)"
check "extra conflict logs the usual CONFLICT message" "$(grep -q 'CONFLICT merging tt/182-worktree-cleanup into integ' "$repo/.merge-ticket.log"; echo $?)"
check "extra conflict leaves the merge uncommitted" "$([ -f "$repo/.git/MERGE_HEAD" ]; echo $?)"

# Case 6: CLAUDE_SESSION_URL set: the handover commit carries the session link as its only trailer; unset (case 1), none.
repo="$(make_repo trailer)"
CLAUDE_SESSION_URL=https://claude.ai/code/session_test run_merge "$repo"; code=$?
check "merge with CLAUDE_SESSION_URL exits 0" "$code"
check "handover commit's only trailer is Claude-Session: <url>" "$([ "$(git -C "$repo" log -1 --format='%(trailers:only,unfold)' | sed '/^$/d')" = "Claude-Session: https://claude.ai/code/session_test" ]; echo $?)"
check "handover commit subject unchanged" "$(git -C "$repo" log -1 --format=%s | grep -q '^handover: #182 merged in branch'; echo $?)"
repo="$(make_repo notrailer)"
(unset CLAUDE_SESSION_URL; run_merge "$repo")
check "without CLAUDE_SESSION_URL the handover commit has no trailer" "$([ -z "$(git -C "$repo" log -1 --format='%(trailers:only)' | sed '/^$/d')" ]; echo $?)"

# Case 7 (#397): any <prefix>/<N>-<slug> branch, not only tt/, updates the ticket's row.
ticket=yardshift/182-worktree-cleanup
repo="$(make_repo prefix)"
run_merge "$repo"; code=$?
check "a yardshift/<N>-<slug> branch merges and exits 0" "$code"
check "a yardshift/<N>-<slug> branch updates the #182 row" "$(git -C "$repo" log -1 --format=%s | grep -q '^handover: #182 merged in branch'; echo $?)"

# Case 8: a branch with no ticket number (a review branch) warns and still exits 0, handover.md unchanged.
ticket=yardshift/review-375
repo="$(make_repo nonumber)"
run_merge "$repo"; code=$?
check "a branch without a number still exits 0" "$code"
check "a branch without a number warns in the log" "$(grep -q 'is not <prefix>/<N>-<slug>' "$repo/.merge-ticket.log"; echo $?)"
check "a branch without a number leaves handover.md unchanged" "$(git -C "$repo" show HEAD:handover.md | cmp -s - "$scratch/nonumber-before.md"; echo $?)"
ticket=tt/182-worktree-cleanup

# on_side <repo> <branch> <message> <file=content>...: commits those files on that branch, pushes integ, back on integ
on_side() {
  local r="$1" b="$2" m="$3" kv; shift 3
  git -C "$r" checkout -q "$b"
  for kv in "$@"; do mkdir -p "$r/$(dirname "${kv%%=*}")"; printf '%b\n' "${kv#*=}" > "$r/${kv%%=*}"; done
  git -C "$r" add -A && git -C "$r" commit -q -m "$m"
  [ "$b" = integ ] && git -C "$r" push -q origin integ
  git -C "$r" checkout -q integ
}

# Case 9 (#425 retro): both sides add a changelog comment and bump ENGINE_VERSION to the same number. Both comments
# are kept, the ticket's after the integration branch's and renumbered to the new version; the merge exits 0.
repo="$(make_repo changelog)"
on_side "$repo" integ "integ: base comment" "$vf=// 1.0.0: base\nexport const ENGINE_VERSION = '1.0.0'"
git -C "$repo" checkout -q "$ticket" && git -C "$repo" merge -q integ && git -C "$repo" checkout -q integ
on_side "$repo" "$ticket" "ticket: bump" "$vf=// 1.0.0: base\n// 1.1.0 (#182): ticket change\n// second line of it\nexport const ENGINE_VERSION = '1.1.0'"
on_side "$repo" integ "integ: bump" "$vf=// 1.0.0: base\n// 1.1.0 (#181): integ change\nexport const ENGINE_VERSION = '1.1.0'"
run_merge "$repo"; code=$?
check "changelog conflict merges and exits 0" "$code"
check "the log names the resolution" "$(grep -q 'ENGINE_VERSION conflict resolved: 1.1.0 and 1.1.0 -> 1.2.0' "$repo/.merge-ticket.log"; echo $?)"
expected_file="$(printf '%s\n' "// 1.0.0: base" "// 1.1.0 (#181): integ change" "// 1.2.0 (#182): ticket change" "// second line of it" "export const ENGINE_VERSION = '1.2.0'")"
check "both changelog comments kept, the ticket's renumbered to 1.2.0" "$([ "$(git -C "$repo" show HEAD:$vf)" = "$expected_file" ]; echo $?)"

# Case 10: a comment conflict next to a non-comment line still stops the merge.
repo="$(make_repo changelog2)"
on_side "$repo" "$ticket" "ticket: bump" "$vf=// 1.1.0 (#182): ticket\nconst x = 1\nexport const ENGINE_VERSION = '1.1.0'"
on_side "$repo" integ "integ: bump" "$vf=// 1.1.0 (#181): integ\nconst x = 2\nexport const ENGINE_VERSION = '1.1.0'"
run_merge "$repo"; code=$?
check "a code line in the engine conflict stops the merge" "$([ "$code" -ne 0 ] && [ -f "$repo/.git/MERGE_HEAD" ]; echo $?)"

# Case 11: the integration branch bumped ENGINE_VERSION; the ticket changed a doc checked against its own version.
# That doc's line is raised to the merged version inside the merge commit; a report and an untouched doc are not.
dd=src/sims/terminal-twin/docs
repo="$(make_repo docver)"
on_side "$repo" integ "integ: docs" "$dd/a.md=Checked against ENGINE_VERSION 1.0.0" "$dd/b.md=Checked against ENGINE_VERSION 1.0.0"
git -C "$repo" checkout -q "$ticket" && git -C "$repo" merge -q integ && git -C "$repo" checkout -q integ
on_side "$repo" "$ticket" "ticket: doc" "$dd/a.md=Checked against ENGINE_VERSION 1.0.0\nnew text" "$dd/reports/r.md=Checked against ENGINE_VERSION 1.0.0"
on_side "$repo" integ "integ: bump" "$vf=export const ENGINE_VERSION = '1.4.0'"
run_merge "$repo"; code=$?
check "doc-version merge exits 0" "$code"
check "the ticket's doc reads Checked against ENGINE_VERSION 1.4.0 in the merge commit" "$(git -C "$repo" show HEAD^:$dd/a.md | grep -q 'ENGINE_VERSION 1.4.0'; echo $?)"
check "a report and a doc the ticket did not change keep 1.0.0" "$(git -C "$repo" show HEAD:$dd/reports/r.md | grep -q '1.0.0' && git -C "$repo" show HEAD:$dd/b.md | grep -q '1.0.0'; echo $?)"
check "HEAD^ is still the merge commit" "$(git -C "$repo" rev-parse -q --verify HEAD^^2 >/dev/null; echo $?)"

# Case 12: a conflicted golden is taken from the ticket and regenerated on the merged tree, folded into the merge.
gf=src/sims/terminal-twin/scenario/fixtures/x.golden.json
repo="$(make_repo golden)"
on_side "$repo" "$ticket" "ticket: golden" "$gf=ticket"
on_side "$repo" integ "integ: golden" "$gf=integ"
run_merge "$repo"; code=$?
check "golden conflict merges and exits 0" "$code"
check "golden regenerated with UPDATE_GOLDEN=1 for terminal-twin" "$(grep -qxF 'fake pnpm run test:sim terminal-twin' "$repo/.merge-ticket.log"; echo $?)"
check "regenerated golden is in the merge commit" "$([ "$(git -C "$repo" show HEAD^:$gf)" = "regenerated terminal-twin" ] && git -C "$repo" rev-parse -q --verify HEAD^^2 >/dev/null; echo $?)"
check "verify ran after the regeneration" "$(grep -A99 'test:sim' "$repo/.merge-ticket.log" | grep -q 'fake pnpm run verify'; echo $?)"
repo="$(make_repo golden2)"
on_side "$repo" "$ticket" "ticket: golden" "$gf=ticket" "base.txt=ticket-side"
on_side "$repo" integ "integ: golden" "$gf=integ" "base.txt=integ-side"
run_merge "$repo"; code=$?
check "a golden conflict next to another conflict stops the merge" "$([ "$code" -ne 0 ] && [ -f "$repo/.git/MERGE_HEAD" ]; echo $?)"

# Case 13: a merge that changes drawn-boxes.reference.json or ENGINE_VERSION runs the render-budget smoke; over budget
# fails the merge.
db=src/sims/terminal-twin/tests/drawn-boxes.reference.json
check "case 1 ran no render-budget smoke" "$(! grep -q 'rendering budget' "$scratch/green/.merge-ticket.log"; echo $?)"
repo="$(make_repo budget)"
on_side "$repo" "$ticket" "ticket: scene" "$db={}"
run_merge "$repo"; code=$?
check "drawn-boxes change runs the render-budget smoke" "$([ "$code" -eq 0 ] && grep -qxF 'fake pnpm run test:smoke --project dev --grep rendering budget' "$repo/.merge-ticket.log"; echo $?)"
repo="$(make_repo budget2)"
on_side "$repo" "$ticket" "ticket: scene" "$db={}"
FAKE_PNPM_FAIL=test:smoke run_merge "$repo"; code=$?
check "render budget over fails the merge" "$([ "$code" -ne 0 ]; echo $?)"
repo="$(make_repo budget3)"
on_side "$repo" "$ticket" "ticket: engine" "src/sims/terminal-twin/engine/simulation.ts=export const ENGINE_VERSION = '1.1.0'"
run_merge "$repo"; code=$?
check "ENGINE_VERSION bump runs the render-budget smoke" "$([ "$code" -eq 0 ] && grep -qxF 'fake pnpm run test:smoke --project dev --grep rendering budget' "$repo/.merge-ticket.log"; echo $?)"

# Case 14: a .vue change without a screenshot under docs/prototypes/182/ warns; with one it does not.
repo="$(make_repo vue)"
on_side "$repo" "$ticket" "ticket: ui" "src/sims/x/A.vue=<template/>"
run_merge "$repo"; code=$?
check ".vue without screenshot warns and still exits 0" "$([ "$code" -eq 0 ] && grep -q 'adds no screenshot under docs/prototypes/182/' "$repo/.merge-ticket.log"; echo $?)"
repo="$(make_repo vue2)"
on_side "$repo" "$ticket" "ticket: ui" "src/sims/x/A.vue=<template/>" "docs/prototypes/182/after.png=png"
run_merge "$repo"
check ".vue with a screenshot does not warn" "$(! grep -q 'adds no screenshot' "$repo/.merge-ticket.log"; echo $?)"

# Case 15a (#438 review): on a fast-forward HEAD is the implementer's own merge commit; fold_into_merge must not amend
# it (it is already on the ticket branch) but commit on top. The script is sourced for its functions only.
repo="$(make_repo ff)"
git -C "$repo" checkout -q "$ticket" && git -C "$repo" merge -q --no-edit integ && git -C "$repo" checkout -q integ
ticket_merge="$(git -C "$repo" rev-parse "$ticket")"
(cd "$repo" && before="$(git rev-parse HEAD)" && git merge -q --ff-only "$ticket" && echo staged > staged.txt && git add staged.txt &&
  MERGE_TICKET_LOGGING=1 . scripts/merge-ticket.sh "$ticket" && fold_into_merge "fold on ff") >/dev/null 2>&1
check "a fast-forward keeps the ticket's merge commit and folds on top of it" "$([ "$(git -C "$repo" rev-parse HEAD^)" = "$ticket_merge" ] && [ "$(git -C "$repo" log -1 --format=%s)" = "fold on ff" ]; echo $?)"
repo="$(make_repo fold)"
(cd "$repo" && before="$(git rev-parse HEAD)" && git merge -q --no-edit "$ticket" && echo staged > staged.txt && git add staged.txt &&
  MERGE_TICKET_LOGGING=1 . scripts/merge-ticket.sh "$ticket" && fold_into_merge "fold") >/dev/null 2>&1
check "a merge commit this run made is amended" "$(git -C "$repo" rev-parse -q --verify HEAD^2 >/dev/null && git -C "$repo" cat-file -e HEAD:staged.txt; echo $?)"

# Case 15b: an engine conflict next to a golden the ticket deleted (modify/delete) stops the merge with the engine
# file conflicted again, nothing staged by the script.
repo="$(make_repo moddel)"
on_side "$repo" integ "integ: golden" "$gf=base"
git -C "$repo" checkout -q "$ticket" && git -C "$repo" merge -q --no-edit integ
git -C "$repo" rm -q "$gf" && echo "export const ENGINE_VERSION = '1.3.0'" > "$repo/$vf" && git -C "$repo" commit -qam "ticket: delete golden"
git -C "$repo" checkout -q integ
on_side "$repo" integ "integ: golden and bump" "$gf=integ" "$vf=export const ENGINE_VERSION = '1.5.0'"
run_merge "$repo"; code=$?
check "a golden modify/delete conflict stops the merge" "$([ "$code" -ne 0 ] && [ -f "$repo/.git/MERGE_HEAD" ]; echo $?)"
check "the engine file is left conflicted, not resolved and staged" "$(git -C "$repo" diff --name-only --diff-filter=U | grep -qxF "$vf" && grep -q '^<<<<<<<' "$repo/$vf"; echo $?)"

# Case 15c: regenerating goldens fails after the merge commit exists: the log names the reset that undoes it.
repo="$(make_repo regenfail)"
on_side "$repo" "$ticket" "ticket: golden" "$gf=ticket"
on_side "$repo" integ "integ: golden" "$gf=integ"
FAKE_PNPM_FAIL=test:sim run_merge "$repo"; code=$?
check "a failed golden regeneration exits non-zero" "$([ "$code" -ne 0 ]; echo $?)"
check "and prints the reset line to the pre-merge tip" "$(grep -qF "git reset --hard $(git -C "$repo" rev-parse HEAD^1)" "$repo/.merge-ticket.log"; echo $?)"

# Case 15d: an indented changelog comment of the ticket is renumbered too.
repo="$(make_repo indent)"
on_side "$repo" "$ticket" "ticket: bump" "$vf=  // 1.1.0 (#182): ticket\nexport const ENGINE_VERSION = '1.1.0'"
on_side "$repo" integ "integ: bump" "$vf=// 1.1.0 (#181): integ\nexport const ENGINE_VERSION = '1.1.0'"
run_merge "$repo"; code=$?
check "an indented changelog comment is renumbered" "$([ "$code" -eq 0 ] && git -C "$repo" show HEAD:$vf | grep -qxF '  // 1.2.0 (#182): ticket'; echo $?)"

echo "$fails failing"
[ "$fails" -eq 0 ]
