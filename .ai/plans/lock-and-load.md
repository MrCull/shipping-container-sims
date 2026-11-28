# Lock & Load plan

Spec: #402 (supersedes the discovery brief #373). Prototype and behavioural baseline: `docs/prototypes/lock-and-load/`
(PR #400). Sim id `lock-and-load`.

## Slice tickets and order

```text
LL1  #403 tracer bullet, level 1 end to end          (none)
LL2  #404 full crane handling, contacts, level 2      LL1
LL3  #405 pick-up cycle, trucks, stow data, level 3   LL2
LL4  #406 discharge, level 4                          LL3
LL5  #407 split view, cab camera, quality tiers       LL1      (parallel with LL2 to LL4)
LL6  #408 destination guidance                        LL3, LL5
LL7  #409 scoring, coins, medals, results, saves      LL3
LL8  #410 expert autopilot, medal calibration         LL4, LL7
LL9  #411 ship level select, onboarding               LL7
LL10 #412 audio, music, haptics                       LL1      (parallel with LL2 to LL4)
LL11 #413 phone polish, settings, cover, sim guide    LL5, LL6, LL9
LL12 #414 (optional) 20 ft and 40 ft mix              LL4, LL8 (not a blocker of LL13)
LL13 #415 browser smoke suite and regressions         LL1 to LL11
```

Frontier at publish: LL1. After LL1: LL2, LL5 and LL10 in parallel.

## Shared interfaces and owners

- Engine API and event vocabulary: LL1.
- Level data model (jobs, stow sequence, bay, row and tier labels): LL3.
- View layout (the cab panel rectangle used by the alignment bar and gauge): LL5.
- Clean streak and Perfect chain numbers (read by the music): LL7.

## Spec-wide limits (in every ticket)

- Lock & Load unit suite under 5 s, no test over 1 s.
- Exactly one `@lock-and-load` smoke spec, at most 3 tests, each under 30 s.
- Engine and presentation layers pure: no DOM, timers, Three.js or `Date.now`.
- Sounds only through the shared gain helpers; no em dash; sim isolation; `pnpm run verify` passes.

## Risks

- 3D on the phone: Yardshift's 3D look was rejected on the phone. Review real-phone screenshots after LL1 and LL5; the
  fallback is a 2D canvas renderer behind the same engine and presentation seams.
- Medal times are provisional: set from the autopilot's B, re-tuned from playtests.

## After the slice

The workshop (handling upgrades, Fine control first, anti-sway capped, auto-lock and auto-unlock, paint, liveries), the
rank bar, collections, levels 5 and 6, then the hold and hatch covers, dual cycling, wind, twin lifts and manual
gantry.
