# TTI Algeciras 2028 (#601): plan and handover

Branch `claude/project-thread-prs97e`. Ticket #601 says what must be true; this file says what was decided, what is done and what is next.
Update it with every push. Delete it when the ticket closes.

## Decisions

- **Way out:** a new optional `landside.gate.outAt: 'far-end'`. The one truck road runs on past the last block to the out lanes there: no
  outbound road and no turning loop. Absent = today's layout, so old event logs stay the same. London Gateway can use it too.
  With the truck area beside the gate the setting has no effect (the road ends at the area).
- **Where trucks vanish:** at the end of an exit road, `landside.exitRoad` (z 635, to x 1160, then landward). Straight on to the Isla Verde
  road would run through the tank farm's bund wall (z 668 to 672, x 690 to 1110); driving south along that road would cross trucks coming in.
- **Trains:** a first version without them, said on the start screen. They follow with #600.
- **Days:** today's ships, trucks and yard, without `trains` and `landShuttles`.
- **Racks:** 14 in the six new blocks (2, 2, 2, 2, 3, 3) = 896 places, for the published "some 900".

## Steps

- [x] 1. Engine: `outAt`, `exitRoad`, graph, tests
- [x] 2. Drawing: two gates, road, masts, wear, picking, plan, cameras, trees off the way out
- [x] 3. Layout, days, texts, "planned" and assumed figures on the start screen, own start date (2028-10-02)
- [ ] 4. Menu pictures: `pnpm run tt:menu-art --only tti-2028-normal` and `tti-2028-peak`. The committed ones may still be low-quality drafts.
      Still to see: a truck backing in at an old and at a new block, the start screen on desktop and phone
- [ ] 5. Crane plan pace ("Checking the pace" in `docs/reports/crane-plan-report.md`), comparison with today over 8 paired seeds,
      `docs/reports/tti-2028-report.md` (index it in `docs/README.md`)
- [ ] 6. `pnpm run verify` and the smoke groups it names, then a PR ready for review. Do not merge without MrCull's yes
- [ ] 7. Trains (#600): separate PR. First train about when the first ship starts work (08:30), on both days

## Notes for whoever goes on

- `ENGINE_VERSION` is not bumped: the new settings are optional, so no old event log moves.
- The comparison is an experiment file (see `docs/` on `tt:experiment`) with three variants: today, 2028, and 2028 with
  `ascDispatch: pre-retrieval`. Run it 12 h, 8 seeds, once per day type. It keeps four cores busy; browser tools time out next to it.
- Tests for this ticket: `tests/tti-2028.test.ts`. Pass vitest exact file paths: the filter `terminal` matches every file.
