# Handover: spec #425 (load stowage grouped by profile)

Integration branch: `claude/sharp-gates-qqvnb5`. Spec and ticket bodies: scratchpad `spec-425.md`, `ticket-<n>.md`.

| Ticket | Title | Blocked by | Status | Claimed by |
|---|---|---|---|---|
| #428 | loadStowage KPIs, profile key, baseline | none | merged in branch (e7167ef) | |
| #429 | Prefactor: one booking function, draw order | none | merged in branch (f772147) | |
| #430 | Grouped booking and `grouped`/`round-robin` setting | #428, #429 | merged in branch (7c4bb9e) | |
| #431 | Package split on profile change, Bay Viewer | #430 | merged in branch (9cc3008) | |
| #432 | Late exports book into their band | #430 | merged in branch (d407755) | |
| #433 | Peak-day measurement and crane check | #431, #432 | in progress | implementer |
| #434 | Browser smoke suite and regressions | #428 to #433 | open | |

## Open points

- #430 peak day at moves scale 0.25, `--until vessels:5`: `grouped` turnaround V001 +16 %, V002 +12 %, V005 +9 %, V004 flat against `round-robin`; gross 127.3 against 131.0 moves/h; rail waits up (STS101 1,040 s to 9,277 s). Over the spec's 5 % stop limit: #433 must find the cause and fix it, or the PR does not go to main. Mean profiles per package 5.58 (packages still a whole section until #431).
- #431 peak day at 0.25 (0.66.0): 1.0 profiles per load package (83 packages); turnaround grouped vs round-robin V001 +9.3 %, V002 +12.3 %, V003 +6.7 %, V004 +0.5 %, V005 +9.3 %; gross 131.5 vs 131.0, net 191.6 vs 170.8; crane-plan start errors up (V001 4,256 s vs 1,483 s). Logs: scratchpad peak431-grouped.txt, peak431-rr.txt.
- #431 left no screenshot under docs/prototypes/431.
