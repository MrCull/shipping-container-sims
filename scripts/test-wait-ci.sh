#!/usr/bin/env bash
# Tests scripts/wait-ci.sh against a fake gh: usage, waiting until every check completes, green, red with the failing
# tests from the job log, and the timeout.
set -u
here=$(cd "$(dirname "$0")" && pwd); d=$(mktemp -d); fail=0
check() { [ "$2" = "$3" ] || { echo "FAIL $1: got '$2', want '$3'"; fail=1; }; }
mkdir -p "$d/bin"
# The fake gh serves $d/runs.<n>.json on the n-th check-runs call (the last one once they run out) and $d/log.<id>.
cat > "$d/bin/gh" <<'EOF'
#!/usr/bin/env bash
case "$2" in
  */check-runs*)
    n=$(( $(cat "$FAKE/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$FAKE/calls"
    f="$FAKE/runs.$n.json"; [ -f "$f" ] || f=$(ls "$FAKE"/runs.*.json | sort -t. -k2 -n | tail -1); cat "$f" ;;
  */actions/jobs/*/logs) id=${2%/logs}; cat "$FAKE/log.${id##*/}" ;;
  *) exit 1 ;;
esac
EOF
chmod +x "$d/bin/gh"
export PATH="$d/bin:$PATH" FAKE="$d" GH_REPO=o/r WAIT_CI_INTERVAL=0
r() { printf '{"id":%s,"status":"%s","conclusion":%s,"name":"%s","app":{"slug":"github-actions"}}' "$@"; }

"$here/wait-ci.sh" 2>/dev/null; check "no sha rc" "$?" 2
"$here/wait-ci.sh" nothex 2>/dev/null; check "bad sha rc" "$?" 2

rm -f "$d/calls" "$d"/runs.*.json
echo "{\"check_runs\":[$(r 1 in_progress null Build)]}" > "$d/runs.1.json"
echo "{\"check_runs\":[$(r 1 completed '"success"' Build),$(r 2 completed '"skipped"' Deploy)]}" > "$d/runs.2.json"
out=$("$here/wait-ci.sh" abc123); rc=$?
check "green rc" "$rc" 0; check "green text" "$out" "wait-ci: 2 checks passed on abc123"; check "polled twice" "$(cat "$d/calls")" 2

rm -f "$d/calls" "$d"/runs.*.json
echo "{\"check_runs\":[$(r 1 completed '"success"' Build),$(r 7 completed '"failure"' 'Smoke (1)')]}" > "$d/runs.1.json"
printf '%s\n' '2026-12-06T10:00:00.1234567Z   ✘  3 [chromium] › a.smoke.ts:10:5 › opens the view' \
  '2026-12-06T10:00:01.0000000Z noise' '2026-12-06T10:00:02.0000000Z SMOKE: 9 passed, 1 failed, 0 flaky, 0 skipped' > "$d/log.7"
out=$("$here/wait-ci.sh" abc123); rc=$?
check "red rc" "$rc" 1
echo "$out" | grep -qx 'wait-ci: 1 of 2 checks failed on abc123'; check "red count" "$?" 0
echo "$out" | grep -qx 'FAILED (failure): Smoke (1)'; check "red names the check" "$?" 0
echo "$out" | grep -qF '✘  3 [chromium] › a.smoke.ts:10:5 › opens the view'; check "red prints the test" "$?" 0
echo "$out" | grep -qF 'SMOKE: 9 passed, 1 failed'; check "red prints SMOKE" "$?" 0
echo "$out" | grep -q noise; check "red drops other lines" "$?" 1

# A label change cancels the first run: its checks are ignored once the re-run's checks exist, and a cancelled check
# with nothing after it is still waiting.
rm -f "$d/calls" "$d"/runs.*.json
echo "{\"check_runs\":[$(r 1 completed '"cancelled"' Build)]}" > "$d/runs.1.json"
echo "{\"check_runs\":[$(r 1 completed '"cancelled"' Build),$(r 2 completed '"cancelled"' 'Smoke (shard x)'),$(r 3 completed '"success"' Build)]}" > "$d/runs.2.json"
out=$("$here/wait-ci.sh" abc123); rc=$?
check "superseded rc" "$rc" 0; check "superseded text" "$out" "wait-ci: 1 checks passed on abc123"; check "waited for the re-run" "$(cat "$d/calls")" 2

# Timeout: a fake clock that moves an hour per reading, so the second reading is past a one-minute deadline.
rm -f "$d/calls" "$d"/runs.*.json
echo "{\"check_runs\":[$(r 1 queued null Build),$(r 2 completed '"success"' Lint)]}" > "$d/runs.1.json"
cat > "$d/bin/date" <<'EOF2'
#!/usr/bin/env bash
n=$(( $(cat "$FAKE/clock" 2>/dev/null || echo 0) + 3600 )); echo "$n" > "$FAKE/clock"; echo "$n"
EOF2
chmod +x "$d/bin/date"
out=$("$here/wait-ci.sh" abc123 1); rc=$?
check "timeout rc" "$rc" 124
check "timeout text" "$out" "wait-ci: timed out after 1 min, 1 of 2 checks still running on abc123"
rm -rf "$d"
[ $fail = 0 ] && echo "test-wait-ci: ok"; exit $fail
