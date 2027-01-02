#!/usr/bin/env bash
# Tests scripts/sync-main.sh on scratch repositories with a fake pnpm. Usage: scripts/test-sync-main.sh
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

tt=src/sims/terminal-twin
vf=$tt/engine/simulation.ts gf=$tt/scenario/fixtures/x.golden.json db=$tt/tests/drawn-boxes.reference.json pd=$tt/tests/yard-peak-day.reference.json doc=$tt/docs/a.md
mkdir -p "$scratch/bin"
cat > "$scratch/bin/pnpm" <<EOF
#!/usr/bin/env bash
[ "\${FAKE_PNPM_FAIL:-}" = 1 ] && exit 1
case "\$*" in
  "run tt:golden --update") echo regenerated > $gf ;;
  "exec vitest run --project terminal-twin drawn-boxes yard-peak-day external-replay")
    [ "\${UPDATE_GOLDEN:-}\${UPDATE_DRAWN_BOXES:-}\${UPDATE_PEAK_DAY:-}" = 111 ] && echo regenerated | tee $db > $pd ;;
esac
exit 0
EOF
chmod +x "$scratch/bin/pnpm"

write() { # write <file=content>...: files relative to the repo in $r, committed
  local kv
  for kv in "$@"; do mkdir -p "$r/$(dirname "${kv%%=*}")"; printf '%b\n' "${kv#*=}" > "$r/${kv%%=*}"; done
  git -C "$r" add -A && git -C "$r" commit -q -m "change ${1%%=*}"
}
make_repo() { # make_repo <name>: $r is a clone on main; branch_off then starts the PR branch
  r="$scratch/$1"
  git init -q --bare "$r.git"
  git init -q -b main "$r"
  git -C "$r" remote add origin "$r.git"
  git -C "$r" config push.negotiate false # a global push.negotiate=true warns on these local remotes
  mkdir -p "$r/scripts"
  cp "$here/sync-main.sh" "$here/merge-ticket.sh" "$here/check-engine-version.sh" "$here/merge-render-budget.mjs" "$r/scripts/"
  write "$vf=// 1.0.0: base\nexport const ENGINE_VERSION = '1.0.0'" "$gf=base" "$db=base" "$pd=base" "$doc=Checked against ENGINE_VERSION 1.0.0.\n\ntext" base.txt=base
  git -C "$r" push -q origin main
  git -C "$r" checkout -q -b pr
}
on_main() { git -C "$r" checkout -q main; write "$@"; git -C "$r" push -q origin main; git -C "$r" checkout -q pr; }
sync() { (cd "$r" && PATH="$scratch/bin:$PATH" scripts/sync-main.sh "$@") > "$scratch/log" 2>&1; }
show() { git -C "$r" show "pr:$1"; }
at() { git -C "$r" rev-parse "$1"; }

# Case 1: both PRs took 1.1.0 and moved the same goldens and doc line.
make_repo clash
write "$vf=// 1.0.0: base\n// 1.1.0: this PR\nexport const ENGINE_VERSION = '1.1.0'" "$gf=pr" "$db=pr" "$pd=pr" "$doc=Checked against ENGINE_VERSION 1.1.0.\n\ntext of this PR"
tip="$(at pr)"
on_main "$vf=// 1.0.0: base\n// 1.1.0: other PR\nexport const ENGINE_VERSION = '1.1.0'" "$gf=main" "$db=main" "$pd=main" "$doc=Checked against ENGINE_VERSION 1.1.0.\n\ntext"
sync; check "a version and golden clash is settled" $?
check "both changelog comments, this PR's last and renumbered" "$([ "$(show $vf)" = "$(printf '%s\n' '// 1.0.0: base' '// 1.1.0: other PR' '// 1.2.0: this PR' "export const ENGINE_VERSION = '1.2.0'")" ]; echo $?)"
check "goldens, drawn boxes and peak day figures are regenerated" "$([ "$(show $gf)$(show $db)$(show $pd)" = regeneratedregeneratedregenerated ]; echo $?)"
check "the PR's doc is checked against 1.2.0 and keeps its text" "$(show $doc | grep -qxF 'Checked against ENGINE_VERSION 1.2.0.' && show $doc | grep -q 'of this PR'; echo $?)"
check "one merge commit: main first, the old tip second" "$([ "$(at pr^1)" = "$(at origin/main)" ] && [ "$(at pr^2)" = "$tip" ]; echo $?)"
check "on the branch, tree clean" "$([ "$(git -C "$r" symbolic-ref --short HEAD)" = pr ] && [ -z "$(git -C "$r" status --porcelain)" ]; echo $?)"
check "merge-pr.mjs would leave the merge out of the squash" "$(git -C "$r" log -1 --format=%s | grep -Eq '^Merge (remote-tracking )?branch '; echo $?)"
sync; check "a second run has nothing to do" "$([ $? -eq 0 ] && grep -q 'already holds' "$scratch/log"; echo $?)"

# Case 2: another conflict stops it with the known ones settled; --continue finishes.
make_repo byhand
write "$vf=export const ENGINE_VERSION = '1.1.0'" base.txt=pr
tip="$(at pr)"
on_main "$vf=export const ENGINE_VERSION = '1.2.0'" base.txt=main
sync; check "another conflict stops with exit 1" "$([ $? -eq 1 ]; echo $?)"
check "only that file is left" "$([ "$(git -C "$r" diff --name-only --diff-filter=U)" = base.txt ] && grep -qx base.txt "$scratch/log"; echo $?)"
check "the branch has not moved" "$([ "$(at pr)" = "$tip" ]; echo $?)"
sync; check "a plain run refuses while a sync is in progress" "$([ $? -eq 2 ]; echo $?)"
sync --continue; check "--continue refuses an unresolved file" "$([ $? -eq 1 ]; echo $?)"
echo both > "$r/base.txt" && git -C "$r" add base.txt
sync --continue; check "--continue finishes once resolved" $?
check "the hand resolution, version and regeneration are in" "$([ "$(show base.txt)" = both ] && show $vf | grep -q "'1.3.0'" && [ "$(show $gf)" = regenerated ]; echo $?)"

# Case 3: --abort goes back to the untouched branch.
make_repo abort
write base.txt=pr; tip="$(at pr)"
on_main base.txt=main
sync; sync --abort; check "--abort exits 0" $?
check "back on the untouched branch" "$([ "$(git -C "$r" symbolic-ref --short HEAD)" = pr ] && [ "$(at HEAD)" = "$tip" ] && [ -z "$(git -C "$r" status --porcelain)" ]; echo $?)"

# Case 4: a failed regeneration leaves the branch alone, and --continue tries it again.
make_repo regen
write "$gf=pr"; tip="$(at pr)"
on_main "$gf=main"
FAKE_PNPM_FAIL=1 sync; check "a failed regeneration exits non-zero" "$([ $? -ne 0 ] && [ "$(at pr)" = "$tip" ]; echo $?)"
sync --continue; check "--continue regenerates and finishes" "$([ $? -eq 0 ] && [ "$(show $gf)" = regenerated ]; echo $?)"

# Case 5: no clash: no regeneration. Refusals: a dirty tree, main itself.
make_repo clean
write pr.txt=pr
on_main main.txt=main
sync; check "a clean merge does not touch the goldens" "$([ $? -eq 0 ] && [ "$(show $gf)" = base ] && [ "$(show main.txt)$(show pr.txt)" = mainpr ]; echo $?)"
echo dirty > "$r/base.txt"
sync; check "a dirty tree is refused" "$([ $? -eq 2 ]; echo $?)"
git -C "$r" checkout -q -- base.txt && git -C "$r" checkout -q main
sync; check "main is refused" "$([ $? -eq 2 ]; echo $?)"

# Case 6: a PR that leaves the engine alone keeps its doc's line: nobody checked the doc against main's new version.
make_repo window
write "$doc=Checked against ENGINE_VERSION 1.0.0.\n\ntext of this PR"
on_main "$vf=export const ENGINE_VERSION = '1.1.0'"
sync; check "a PR without an engine change keeps its doc's version line" "$([ $? -eq 0 ] && show $doc | grep -qxF 'Checked against ENGINE_VERSION 1.0.0.' && show $vf | grep -q "'1.1.0'"; echo $?)"

# Case 6b: a PR that moves the engine version has its figures measured again without a clash.
make_repo oneside
write "$vf=export const ENGINE_VERSION = '1.1.0'"
on_main "$pd=main"
sync; check "an engine change on one side regenerates the references" "$([ $? -eq 0 ] && [ "$(show $pd)" = regenerated ]; echo $?)"

# Case 7: a table row from each side is kept, main's first, beside a version line clash; a row both sides edited is not.
make_repo rows
head='Checked against ENGINE_VERSION' tail='\n\ntext\n\n| a | b |\n|---|---|\n| old | 1 |'
write "$doc=$head 1.0.0.$tail"
git -C "$r" push -q origin pr:main
write "$vf=export const ENGINE_VERSION = '1.1.0'" "$doc=$head 1.1.0.$tail\n| pr | 3 |"
on_main_from() { git -C "$r" checkout -q main && git -C "$r" pull -q origin main; write "$@"; git -C "$r" push -q origin main; git -C "$r" checkout -q pr; }
on_main_from "$vf=export const ENGINE_VERSION = '1.1.0' // main" "$doc=$head 1.1.1.$tail\n| main | 2 |"
sync; check "rows added on both sides are settled" $?
check "both rows are in, main's first, the version line once" "$([ "$(show $doc)" = "$(printf "$head 1.2.0.$tail\n| main | 2 |\n| pr | 3 |\n")" ]; echo $?)"
write "$doc=$head 1.2.0.\n\n| old | pr |"
on_main_from "$doc=$head 1.2.0.\n\n| old | main |"
sync; check "a row both sides changed is left for a person" "$([ $? -eq 1 ] && grep -qx "$doc" "$scratch/log"; echo $?)"
check "with git's own markers in it" "$(grep -q '^<<<<<<< ' "$r/$doc"; echo $?)"

# Case 8: render budget: main's counts plus this branch's change; a branch that changed the rest of the file is left.
make_repo budget
rb=$tt/tests/browser/renderBudget.budget.ts
budget() { echo "$rb=export const RENDER_BUDGETS: X = {\n  // $1\n  start: { calls: $2, triangles: $3 },\n}${4:-}"; }
write "$(budget old 700 1_000_000)"
git -C "$r" push -q origin pr:main
write "$(budget racks 705 1_010_000)"
on_main_from "$(budget trains 720 1_050_500)"
sync; check "a render budget clash is settled" $?
check "with both changes and both reasons" "$([ "$(show $rb)" = "$(printf "export const RENDER_BUDGETS: X = {\n  // racks\n  // trains\n  start: { calls: 725, triangles: 1_060_500 },\n}")" ]; echo $?)"
write "$(budget cranes 1 1 ' // other')"
on_main_from "$(budget lamps 2 2)"
sync; check "a branch that changed more of that file is left for a person" "$([ $? -eq 1 ] && grep -qx "$rb" "$scratch/log" && grep -q '^<<<<<<< ' "$r/$rb"; echo $?)"

echo "$fails failing"
[ "$fails" -eq 0 ]
