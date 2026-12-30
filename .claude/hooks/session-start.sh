#!/bin/bash
# SessionStart hook: brings an untouched checkout up to date with main and installs pnpm dependencies so lint, build and test work
# immediately in Claude Code cloud sessions. Local sessions are left alone.
# Blender/bpy (phase-2 asset pipeline) is intentionally NOT installed here.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}"

# A cached container can start many commits behind main: bring an untouched checkout (clean, on main or detached, no
# commits of its own) up to date, and say where any other one stands. Never stops the session.
if timeout 60 git fetch -q origin main; then
  behind="$(git rev-list --count HEAD..origin/main)"
  branch="$(git symbolic-ref --short -q HEAD || true)"
  if [ "$behind" = 0 ]; then
    echo "session-start: up to date with origin/main"
  elif [[ -z "$branch" || "$branch" == main ]] && [ -z "$(git status --porcelain)" ] && git merge -q --ff-only origin/main; then
    echo "session-start: moved $behind commits forward to origin/main ($(git rev-parse --short HEAD)). Read AGENTS.md and any doc again if you read it before this."
  else
    echo "session-start: WARNING: $behind commits behind origin/main, left as it is (a branch, local changes or commits of its own)"
  fi
else
  echo "session-start: WARNING: could not fetch origin/main, so this checkout may be old"
fi

# pnpm install (not --frozen-lockfile) so the cached container keeps node_modules between sessions.
corepack enable
pnpm install

# Reject Co-Authored-By trailers at commit time (.githooks/commit-msg); worktrees share this setting.
git config core.hooksPath .githooks
