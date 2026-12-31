# Trains at a terminal with trucks at the block ends (#600): design and handover

First built on branch `claude/tti-2028-trains`, on top of TTI 2028 (#601, PR 607).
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

Reviewed with `/code-review` (#609), `main` with London Gateway merged in, findings fixed. Merge only with the owner's yes, with
`node scripts/merge-pr.mjs <number>`.

## Where it meets London Gateway (PR 608)

- `LandsideGraph.dir` is -1 with the gate at the high-X end, and `stretches` lets the truck road step. Tractors need the gate at the low-X end and a straight
  road: `scenario/validate.ts` refuses the rest. To build it, ask `dir` in `engine/landsideGraph.ts` (what builds `track`, and `mirrored`), `engine/railLayout.ts`
  (`trainX0`, `railCrossingOf`, `railFitProblems`), `engine/subsystems/trains.ts#trainRun` (which end of the train passes first) and `modules/levelCrossing.ts`.
- 608 turns `planned: { assumed }` of a version into `planned` and `assumed`; `terminal.tti2028.assumed.trains` must stay in the list. There is no "Planned" badge.
- `engine/transit.ts#isTerminalCustody` takes the whole custody (`{ kind, id }`) here, not the kind alone.
- TTI's truck park and scrub start at z = 525 here (`terminals/tti-algeciras/townscape.ts`), clear of the tracks.
- One rail area per terminal. A second one would make `LandsideGraph.track` and `RailLayout` lists. A cassette would be a third kind of `rail.carriers`.
- `ENGINE_VERSION` is 0.96.0 with the trains (#600): TTI 2028's own event logs change, no golden does.

## Known and open

- The half hour by which the peak day's first ship seemed to leave later is chance: `docs/reports/tti-2028-report.md`, "Why the first ship seemed to leave later".
- The signal at the level crossing is not modelled on one named real type: `docs/agents/realistic-equipment.md` asks for that.
- The start screen pictures of 2028 are from before the trains. `tt-menu-art.mjs` now catches other trucks at the normal day's second, so look for a new one before you
  make them again.
- Tests: `tests/rail-tractors.test.ts`, `tests/trains-screens.test.ts`, `tests/tti-2028.test.ts`; fixture `train-with-tractors`.
