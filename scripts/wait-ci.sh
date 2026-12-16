#!/usr/bin/env bash
# Waits for the checks on one commit, then prints each failed check and its failing tests.
#   scripts/wait-ci.sh <sha> [minutes]   wait up to minutes (default 30) for every check run on the commit to complete
# A short sha is expanded through the local clone. Exit 0 when every check passed (or was skipped), 1 when one failed,
# 124 on timeout, 2 on a usage error or when the checks cannot be read.
# For a failed GitHub Actions job it reads the job log and prints its failing tests (Playwright `✘`, vitest `FAIL` and
# `×`) and its `SMOKE:` line. Before investigating a red smoke run, check the open "Smoke red on main" issues
# (docs/agents/implementing.md). The repository comes from GH_REPO (owner/name), else the origin remote.
# A check cancelled by a later run is ignored; the newest run of each check counts (a label change re-runs CI).
# WAIT_CI_INTERVAL sets the seconds between polls (default 30). Test: scripts/test-wait-ci.sh.
set -u
sha=${1:-}; minutes=${2:-30}
case "$sha" in ''|*[!0-9a-fA-F]*) echo "usage: scripts/wait-ci.sh <sha> [minutes]" >&2; exit 2 ;; esac
case "$minutes" in ''|*[!0-9]*|0) echo "wait-ci: minutes must be a positive integer" >&2; exit 2 ;; esac
full=$(git rev-parse --verify --quiet "$sha^{commit}" 2>/dev/null) && sha=$full
repo=${GH_REPO:-$(git remote get-url origin 2>/dev/null | sed -E 's#\.git$##; s#.*[/:]([^/]+/[^/]+)$#\1#')}
[ -n "$repo" ] || { echo "wait-ci: no repository (set GH_REPO=owner/name)" >&2; exit 2; }
interval=${WAIT_CI_INTERVAL:-30}
deadline=$(( $(date +%s) + minutes * 60 ))

# One line per check run: <status> <conclusion> <id> <app slug> <name>
runs() {
  set -o pipefail
  gh api "repos/$repo/commits/$sha/check-runs?per_page=100" | node -e '
    let s = ""; process.stdin.on("data", d => (s += d)).on("end", () => {
      const all = JSON.parse(s).check_runs ?? []
      // A cancelled run with a newer live run after it was superseded (a push or label change re-ran CI): drop it.
      // One with nothing live after it is still waiting for that re-run. Of the rest, the newest run per name counts.
      const live = Math.max(0, ...all.filter((r) => r.conclusion !== "cancelled").map((r) => r.id))
      const latest = new Map()
      for (const r of all) {
        if (r.conclusion === "cancelled" && r.id < live) continue
        if (!latest.has(r.name) || latest.get(r.name).id < r.id) latest.set(r.name, r)
      }
      for (const r of latest.values()) {
        const status = r.conclusion === "cancelled" ? "waiting" : r.status
        console.log([status, r.conclusion ?? "-", r.id, r.app?.slug ?? "-", r.name].join(" "))
      }
    })'
}

while :; do
  list=$(runs) || { echo "wait-ci: could not read the checks of $sha" >&2; exit 2; }
  total=$(printf '%s\n' "$list" | grep -c . || true)
  pending=$(printf '%s\n' "$list" | grep -vc '^completed ' || true)
  [ -z "$list" ] && pending=1
  [ "$pending" -eq 0 ] && break
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "wait-ci: timed out after $minutes min, $pending of $total checks still running on $sha"; exit 124
  fi
  sleep "$interval"
done

failed=$(printf '%s\n' "$list" | awk '$2 != "success" && $2 != "skipped" && $2 != "neutral"')
if [ -z "$failed" ]; then echo "wait-ci: $total checks passed on $sha"; exit 0; fi
echo "wait-ci: $(printf '%s\n' "$failed" | grep -c .) of $total checks failed on $sha"
printf '%s\n' "$failed" | while read -r _ conclusion id app name; do
  echo "FAILED ($conclusion): $name"
  [ "$app" = github-actions ] || continue
  gh api "repos/$repo/actions/jobs/$id/logs" 2>/dev/null \
    | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z //; s/\x1b\[[0-9;]*m//g' \
    | grep -E '✘|^ *FAIL |^ *× |SMOKE:' | sort -u | head -40 | sed 's/^/  /'
done
exit 1
