# Trains at a terminal with trucks at the block ends (#600): design and handover

Branch `claude/tti-2028-trains`, on top of TTI 2028 (#601, PR 607, merged to main on 2026-12-31; main at that commit is merged in here). Built and checked; no pull request yet. Start at **Next steps**.
Ticket #600 says what must be true. Delete this file when #600 closes.

## Decisions

- **Who carries:** `rail.carriers`: absent or `{ kind: 'shuttles' }` = today's land-side shuttle carriers, which need `landside.handover`;
  `{ kind: 'tractors', count }` = terminal tractors with a trailer, which need trucks at the block ends. London Gateway (#602) can add a
  cassette (a platform that waits without its tractor) as a third kind.
- **A tractor is a `TruckState`** that never leaves (`tractor: { bayId, section }`), so the places at the block ends, the yard crane's job,
  custody, drawing, picking and the inspector are those of a truck. It is left out of the truck figures (visits, turnaround, queue).
- **No ground row.** Each tractor has its own bay beside the reach stackers' lane, and the stacker lifts straight between the trailer and the
  wagon, as Ineco describes. A bay belongs to one section, so a tractor only works for its own stacker.
- **Order of work:** a box off the train needs an empty trailer in a bay of its section. While boxes are still to come off, at least one
  tractor per section stays free of boxes for the train, or the two directions would lock each other out.
- **Sharing with trucks:** a tractor asks `transferStallSelection` like a truck and stands in its bay until it has a place.
- **Place at TTI:** a loop beside the truck road: off it past the last block, west along a lane 24 m landside (two 12 m turns), back onto it
  between the gate and the first block. Then the bays, the stackers' lane and the tracks.
- **Level crossing:** the trucks' way out in the south crosses the tracks. A train reserves the crossing's zones while it passes, in and out;
  it waits when a truck already has them. At its place it stands clear of the crossing.

## Steps

- [x] 1. `rail.carriers`, validation, landside graph (loop, bays), rail layout without the truck area
- [x] 2. Tractors: jobs, trips, stacker lifts from and to trailers, crossing, invariants, KPIs
- [x] 3. Test terminal with block-end trucks and a train; one place wanted by a truck and a tractor
- [x] 4. Drawing: lane, bays, tractors, tracks in their new place, crossing
- [x] 5. TTI 2028 days with trains, start screen texts, docs, report, checks

## Next steps

1. Merge `main` in with `scripts/sync-main.sh`. **Recommended order (the owner has not confirmed it): London Gateway (#602, PR 608) merges to main
   before this**, so that the points below are settled here, once.
2. `pnpm run verify` (about 8 minutes), then open the pull request, ready for review (`.claude/skills/pr/SKILL.md`), closing #600. None of the browser
   smoke groups has run on this branch; CI picks them from the changed files.
3. Merge only with the owner's yes, with `node scripts/merge-pr.mjs <number>`.

## Where it meets London Gateway (PR 608)

- `LandsideGraph.dir` is -1 with the gate at the high-X end, and `stretches` lets the truck road step. This branch assumes the gate at the low-X end and a straight
  road in: `engine/landsideGraph.ts` (what builds `track`), `engine/railLayout.ts#railCrossingOf` (its `a.x >` test), `engine/subsystems/trains.ts#trainRun`
  (which end of the train passes first) and `modules/levelCrossing.ts` (signals on the water side of the track). Ask `dir` there.
- 608 turns `planned: { assumed }` of a version into `planned` and `assumed`; `terminal.tti2028.assumed.trains` must stay in the list. There is no "Planned" badge.
- `engine/transit.ts#isTerminalCustody` takes the whole custody (`{ kind, id }`) here, not the kind alone.
- TTI's truck park and scrub start at z = 525 here (`terminals/tti-algeciras/townscape.ts`), clear of the tracks.
- One rail area per terminal. A second one would make `LandsideGraph.track` and `RailLayout` lists. A cassette would be a third kind of `rail.carriers`.
- `ENGINE_VERSION` stays 0.94.0 in both: the new settings are optional and no old event log moves.

## Known and open

- **On the peak day the first ship leaves about half an hour later with trains** (0.5 +/- 0.3 h over 7 paired seeds); all quay crane moves together and
  the truck visits do not change. The cause is not known. Figures and method: `docs/reports/tti-2028-report.md`, "With trains". To repeat it: an experiment on
  preset `TTI Algeciras 2028, peak day`, 12 h, seeds 1 to 8, with configs `{ "patch": { "rail": null } }` and none (`docs/experiments.md`).
- The start screen pictures of 2028 are from before the trains. `tt-menu-art.mjs` now catches other trucks at the normal day's second, so look for a new one before you
  make them again.
- Tests: `tests/rail-tractors.test.ts`, `tests/trains-screens.test.ts`, `tests/tti-2028.test.ts`; fixture `train-with-tractors`.
