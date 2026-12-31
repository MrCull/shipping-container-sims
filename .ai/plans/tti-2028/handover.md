# TTI Algeciras 2028 (#601): plan and handover

Merged to `main` with PR 607 on 2026-12-31, reviewed afterwards (#609). Ticket #601 says what must be true; this file says what was decided, what is done and what is next.
Update it with every push. Delete it when the ticket closes.

## Decisions

- **Way out:** a new optional `landside.gate.outAt: 'far-end'`. The one truck road runs on past the last block to the out lanes there: no
  outbound road and no turning loop. Absent = today's layout, so old event logs stay the same. London Gateway can use it too.
  With the truck area beside the gate the setting has no effect (the road ends at the area).
- **Where trucks vanish:** at the end of an exit road, `landside.exitRoad` (z 635, to x 1160, then landward). Straight on to the Isla Verde
  road would run through the tank farm's bund wall (z 668 to 672, x 690 to 1110); driving south along that road would cross trucks coming in.
- **Trains:** PR 607 went without them; they come with #600.
- **Days:** today's ships, trains, trucks and yard, without `landShuttles`.
- **Racks:** 14 in the six new blocks (2, 2, 2, 2, 3, 3) = 896 places, for the published "some 900".
- **Start screen:** no "Planned" badge and no "not built yet" (the owner's wish, 2026-12-31); the folded list of assumed figures stays.

## Steps

- [x] 1. Engine: `outAt`, `exitRoad`, graph, tests
- [x] 2. Drawing: two gates, road, masts, wear, picking, plan, cameras, trees off the way out
- [x] 3. Layout, days, texts, "planned" and assumed figures on the start screen, own start date (2028-10-02)
- [x] 4. Menu pictures (final), seen by day: trucks backing in at an old and a new block. That showed a trailer over the truck beside it:
      fixed in `modules/truckPath.ts` (a truck with a single 20 ft box stands 3 m further back, and its path did not allow for that)
- [x] 5. Comparison with today over 8 paired seeds, crane plan times: `docs/reports/tti-2028-report.md`
- [x] 6. `pnpm run verify`: green after the last four tests were fixed (they were rerun alone). Both days run to their end, 0 violations.
- [x] 7. Trains (#600): `.ai/plans/trains-at-block-ends/plan.md`

## Notes for whoever goes on

- `ENGINE_VERSION` is not bumped: the new settings are optional, so no old event log moves.
- **Shared with London Gateway (#602, branch `claude/project-thread-ov0oel`, built on this branch; this one merges to main first).** Agreed:
  this branch leads on `gate.outAt`, `exitRoad`, the planned/assumed list on the start screen and trains without the truck area (#600).
  #602 does rows per terminal, a wider yard crane, up to 6 truck places, `gate.end`, a stepped truck road, blocks listed one by one, the
  assumed list for a version that is not planned, and the terminal's name on the machines (#594, slice 4). `buildLandsideGraph` is not restructured here.
- #600 (trains) says it waits for the owner's go. Who carries boxes between yard and train becomes its own setting, open to two rail areas
  and to a cassette that waits without its tractor. Done, with one rail area.
- **Found by the review, not fixed, older than this version:** trucks in the queue before the gate (and turning into it off the access road) are
  not kept apart: `arrivalMotion` and `planQueueMoves` in `engine/subsystems/landside.ts` reserve nothing, so two can overlap, today's terminal
  included. And trucks on TTI's access road drive left of its middle (`TTI_ACCESS_ROAD_Z`). Mending either moves every event log with trucks.
- The comparison is an experiment file (see `docs/` on `tt:experiment`) with three variants: today, 2028, and 2028 with
  `ascDispatch: pre-retrieval`. Run it 12 h, 8 seeds, once per day type. It keeps four cores busy; browser tools time out next to it.
- Tests for this ticket: `tests/tti-2028.test.ts`. Pass vitest exact file paths: the filter `terminal` matches every file.
