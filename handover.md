# Handover: spec #425 (load stowage grouped by profile)

Integration branch: `claude/sharp-gates-qqvnb5`. Spec and ticket bodies: scratchpad `spec-425.md`, `ticket-<n>.md`.

| Ticket | Title | Blocked by | Status | Claimed by |
|---|---|---|---|---|
| #428 | loadStowage KPIs, profile key, baseline | none | merged in branch (e7167ef) | |
| #429 | Prefactor: one booking function, draw order | none | merged in branch (f772147) | |
| #430 | Grouped booking and `grouped`/`round-robin` setting | #428, #429 | merged in branch (7c4bb9e) | |
| #431 | Package split on profile change, Bay Viewer | #430 | in progress | implementer |
| #432 | Late exports book into their band | #430 | merged in branch (d407755) | |
| #433 | Peak-day measurement and crane check | #431, #432 | open | |
| #434 | Browser smoke suite and regressions | #428 to #433 | open | |

## Open points

- #430 peak day at moves scale 0.25, `--until vessels:5`: `grouped` turnaround V001 +16 %, V002 +12 %, V005 +9 %, V004 flat against `round-robin`; gross 127.3 against 131.0 moves/h; rail waits up (STS101 1,040 s to 9,277 s). Over the spec's 5 % stop limit: #433 must find the cause and fix it, or the PR does not go to main. Mean profiles per package 5.58 (packages still a whole section until #431).
