# Handover: spec #443 (layered arrival stow, tier-first load stowage)

Per-run tracking file for `/implement-spec` (`docs/agents/implementing.md`). Delete before the PR merges to `main`.

Integration branch: `claude/amazing-gates-4ngmww`.

| Ticket | Title | Blocked by | Status | Claimed by |
|---|---|---|---|---|
| #444 | `bay.discharged-before-load` invariant (`bayLoadGate` only if it fires) | none | merged in branch (dc972fe) | |
| #445 | Prefactor: per-stack floor tier and starting stack state | none | merged in branch (f4a378f) | |
| #446 | Layered arrival stow, `arrivalStow` option and CLI | #445 | slice 1 merged (74c3473): option, CLI, layered plan; slice 2 (default flip, goldens, invariants, ADR) in progress | orchestrator |
| #447 | Layered stow in the 3D hull, bay viewer and setup tab | #446 | open | |
| #448 | `tier-first` load stowage as the default | #444, #446 | open | |
| #449 | Browser smoke suite and regressions | #444 to #448 | open | |

## Next steps

- #444 and #445 run in parallel.

## Open points

- None yet.
