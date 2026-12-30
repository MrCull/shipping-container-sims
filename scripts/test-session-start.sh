#!/usr/bin/env bash
# Tests .claude/hooks/session-start.sh in throwaway repos, with stand-ins for pnpm and corepack.
set -euo pipefail
hook="$(cd "$(dirname "$0")/.." && pwd)/.claude/hooks/session-start.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL="$tmp/gitconfig" GIT_CONFIG_SYSTEM=/dev/null
git config --global user.name t
git config --global user.email t@example.invalid
git config --global init.defaultBranch main
mkdir "$tmp/bin"
printf '#!/bin/sh\nexit 0\n' | tee "$tmp/bin/pnpm" > "$tmp/bin/corepack"
chmod +x "$tmp/bin/pnpm" "$tmp/bin/corepack"

fail() { echo "FAIL: $1"; echo "$out"; exit 1; }
start() { out="$(PATH="$tmp/bin:$PATH" CLAUDE_CODE_REMOTE=true CLAUDE_PROJECT_DIR="$tmp/clone" bash "$hook" 2>&1)" || fail "the hook failed: $1"; }
says() { [[ "$out" == *"$1"* ]] || fail "expected '$1'"; }
at() { [[ "$(git -C "$tmp/clone" rev-parse HEAD)" == "$(git -C "$tmp/origin" rev-parse "$1")" ]] || fail "expected HEAD at $1"; }
commit() { echo "$2" > "$1/$2"; git -C "$1" add -A; git -C "$1" commit -qm "$2"; }

git init -q "$tmp/origin"
commit "$tmp/origin" one
git clone -q "$tmp/origin" "$tmp/clone"
start current; says 'up to date with origin/main'

commit "$tmp/origin" two
git -C "$tmp/clone" checkout -q --detach
start detached; says 'moved 1 commits forward'; at main

git -C "$tmp/clone" checkout -q main
start main; says 'moved 1 commits forward'; at main

commit "$tmp/origin" three
echo changed > "$tmp/clone/one"
start dirty; says 'WARNING: 1 commits behind'; at main~1
[[ "$(cat "$tmp/clone/one")" == changed ]] || fail 'a local change was lost'
git -C "$tmp/clone" checkout -q -- one

git -C "$tmp/clone" checkout -qb work
start branch; says 'WARNING: 1 commits behind'; at main~1

git -C "$tmp/clone" checkout -q --detach
commit "$tmp/clone" own
start 'own commits'; says 'WARNING: 1 commits behind'
[[ -f "$tmp/clone/own" ]] || fail 'a local commit was lost'

git -C "$tmp/clone" remote set-url origin "$tmp/nowhere"
start offline; says 'could not fetch origin/main'
echo 'test-session-start: ok'
