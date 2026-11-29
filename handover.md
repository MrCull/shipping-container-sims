# Handover: Lock & Load (spec #402)

Per-run tracking file for `/implement-spec`; delete before the PR merges to `main`.

- Integration branch: `claude/clever-albattani-8egop5` (PR #400). From LL8 on, a later session works on `claude/nifty-mendel-kaahfy` (branched from that tip) and merges back through a PR into it. Ticket branches: `ll/<N>-<slug>` (local only).
- Spec and ticket bodies: `node scripts/fetch-issues.mjs <dir> 402`.
- Prototype (behavioural baseline): `docs/prototypes/lock-and-load/`. Plan: `.ai/plans/lock-and-load.md`.

| Ticket | Title | Blocked by | Status | Claimed by |
| --- | --- | --- | --- | --- |
| #403 | LL1 tracer bullet, level 1 | none | merged in branch (9b06532) | |
| #404 | LL2 crane handling, contacts, level 2 | #403 | merged in branch (1cff8a9) | |
| #405 | LL3 pick-up cycle, trucks, stow data, level 3 | #404 | merged in branch (cf15454) | |
| #406 | LL4 discharge, level 4 | #405 | merged in branch (0e1afea) | |
| #407 | LL5 split view, cab camera, quality tiers | #403 | merged in branch (35e0962) | |
| #408 | LL6 destination guidance | #405, #407 | merged in branch (0273aab) | |
| #409 | LL7 scoring, coins, medals, results, saves | #405 | merged in branch (978e01d) | |
| #410 | LL8 expert autopilot, medal calibration | #406, #409 | merged in branch (978d10b) | |
| #411 | LL9 ship level select, onboarding | #409 | merged in branch (a511ff2) | |
| #412 | LL10 audio, music, haptics | #403 | merged in branch (8993f6c) | |
| #413 | LL11 phone polish, settings, cover, guide | #407, #408, #411 | merged in branch (d773f0e) | |
| #414 | LL12 (optional) 20 ft and 40 ft mix | #406, #410 | merged in branch (3105dbc) | |
| #415 | LL13 browser smoke suite and regressions | #403 to #413 | done: CI run 46266737507 on 4e5d700, SMOKE: 164 passed, 0 failed, 0 flaky | |

## Next steps

- LL1 (#403) first; then LL2, LL5 and LL10 (at most two implementers plus one merge at once).

## Open points

- 3D look on a real phone: review LL1 and LL5 screenshots (spec #402 risk; fallback is a 2D canvas renderer).

- LL2 follow-ups for LL11: top-right buttons partly cover the cab-view label in split view; left- or right-handed layout not built.
- LL10 follow-ups: LL7 passes `cleanStreak` into `useLockAndLoadAudio` (fixed 0 until then); LL11 passes the `haptics` setting (default on); music is a synthesised three-layer loop, a CC0 track in stems is still to source; entering the sim unmutes for the visit (`holdSoundMuted(false)`, as Yardshift) pending owner view.
- LL3 notes: lock legal only on the current job box; `moveComplete.hotOnTime` for LL7; unlocking onto a chassis is LL4; the smoke spec is full at 3 tests.
- LL7 notes: a first medal pays its own value (not the sum of lower tiers); coins of an unfinished run are lost if the tab closes; save export and import sit on the pause card (LL11 may move them to settings); results panel unchecked on a real phone.
- LL6 notes for LL11: bay plan touches the joystick on short landscape phones (move right of the level pill?); cab chip overlaps the View button; "↓ m" label sits in the cab view; Guidance setting not yet saved (LL11 settings). Owner to confirm what "thins out" means: after chapter 1 Full drops nudges and travel line; Light keeps only settle marker and edge pointer; Off hides all five.
