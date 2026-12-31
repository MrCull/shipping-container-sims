# Trains at a terminal with trucks at the block ends (#600): design

Builds on the TTI 2028 branch (#601, PR 607). Separate pull request. Delete this file when #600 closes.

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

## Notes for whoever goes on

- What is left: the pull request's browser checks in CI, and the owner's yes to merge it, after the TTI 2028 one (#601, PR 607).
- London Gateway (#602, PR 608) adds `LandsideGraph.dir` (-1 with the gate at the high-X end) and `stretches` (a road that steps). `landsideGraph.ts#track`,
  `railCrossingOf` (its `a.x >` test) and `levelCrossing.ts` (signals before the track on the water side) assume the gate at the low-X end: whoever merges second
  asks `dir` there. One rail area per terminal; a second one would make `LandsideGraph.track` and `RailLayout` lists.
- The start screen pictures of 2028 are those from before the trains. The run of `tt-menu-art.mjs` for the normal day now shows other trucks at that second.
