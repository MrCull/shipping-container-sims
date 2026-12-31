# London Gateway (#602): plan and handover

Branch `claude/project-thread-ov0oel`. Ticket #602 says what must be true; this file says what was decided, what is done and what is next.
Update it with every push. Delete it when the ticket closes. Do not merge without MrCull's yes.

## Base

The branch contains `claude/project-thread-prs97e` (TTI 2028, #601), because both change the truck road, the gate drawing and the start
screen, and this one uses its list of assumed figures. #601 should be merged first; then merge `main` in here with `scripts/sync-main.sh`.

## Decisions

- **First version without trains**, said on the start screen. Trains, gantries and cassettes follow as a second step, with #600.
- **The gate at the other end:** `landside.gate.end: 'high-x'`. The road graph is built as before and then mirrored in X. That also makes
  trucks keep left, as in Britain. Absent = no change, so TTI's event logs stay as they are.
- **Ten rows:** rows per terminal (`yard.rows`, default 8), with the yard crane's span and the number of truck places following from it.
- **Blocks that differ:** a layout may list its blocks (`x`, `bays`) instead of giving a count and one bay number.
- **World X** = 1,677.5 less `u` of `MEASUREMENTS.md`: berth 1 (east) at X = 0, berth 4 (west) at X = 1,690.

## Steps

- [ ] 1. Engine: rows, six truck places, mirrored gate, stepped truck road, tests
- [ ] 2. Layout, two days, texts, assumed and simplified figures; both days run with no rule broken
- [ ] 3. Drawing: wider yard crane, gate at the other end, two block groups, plan sketch
- [ ] 4. No TTI name on the machines (#594, slice 4)
- [ ] 5. Scenery (oil jetty, marsh, warehouses, Kent shore) and menu pictures
- [ ] 6. Frame rate and a report; `simulation/Tests.md` gone through; docs; `pnpm run verify`; PR ready for review
- [ ] 7. Trains and cassettes: decision record first, separate PR

## Notes for whoever goes on
