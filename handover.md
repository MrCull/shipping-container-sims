# Handover: spec #443 (layered arrival stow, tier-first load stowage)

Per-run tracking file for `/implement-spec` (`docs/agents/implementing.md`). Delete before the PR merges to `main`.

Integration branch: `claude/amazing-gates-4ngmww`.

| Ticket | Title | Blocked by | Status | Claimed by |
|---|---|---|---|---|
| #444 | `bay.discharged-before-load` invariant (`bayLoadGate` only if it fires) | none | merged in branch (dc972fe) | |
| #445 | Prefactor: per-stack floor tier and starting stack state | none | merged in branch (f4a378f) | |
| #446 | Layered arrival stow, `arrivalStow` option and CLI | #445 | merged in branch (d24e4ce) | |
| #447 | Layered stow in the 3D hull, bay viewer and setup tab | #446 | merged in branch (5f1c01e) | |
| #448 | `tier-first` load stowage as the default | #444, #446 | merged in branch (6193578) | |
| #449 | Browser smoke suite and regressions | #444 to #448 | merged in branch (44c6459) | |

## Next steps

- #449 (smoke suite) in progress, then code review.

## Open points


- #446: the peak day preset keeps `robBayFraction` 0.3, so it runs `rob-bays` (the validator forbids it with `layered`). The owner may want the peak day on `layered`; #447's peak-day screenshot needs it.
- #446: scale 1 berth-time figures not run yet (heavy lock busy); fold into #448's figure run.
- `tt:experiment` has no `--arrival-stow` flag; experiments set it via `patch.vesselPlanning.arrivalStow`.
- #447: peak-day screenshot not taken (peak day runs `rob-bays` because of `robBayFraction` 0.3); the committed one is TTI baseline layered V001 bay 02.
- CI: the only smoke failure on the #447 merge (full manual run 47646041574) is `terminal-twin-keyboard-camera.smoke.ts` (follow is released), already red on `main` at 5be339e (issue #442, from #441); reproduced on main locally. Not from this branch; #449 may fix it if cheap.
- #448 FOR THE OWNER: at scale 1 (peak day, seed 99, vessels:5) tier-first beats round-robin on `layered` (116.5 h vs 119.4 h) but loses badly on `rob-bays` (207.2 h vs 154.6 h). The peak day preset runs `rob-bays` (robBayFraction 0.3), so the peak day as shipped gets slower with the new default. Default kept at tier-first per the ticket; decision goes to the owner.
