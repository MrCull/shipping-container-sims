# London Gateway (#602): plan and handover

Branch `claude/project-thread-ov0oel`. Ticket #602 says what must be true; this file says what was decided, what is done and what is next.
Update it with every push. Delete it when the ticket closes. Do not merge without MrCull's yes.

## Base

The branch contains `claude/project-thread-prs97e` (TTI 2028, #601), because both change the truck road, the gate drawing and the start
screen, and this one uses its list of assumed figures. #601 should be merged first; then merge `main` in here with `scripts/sync-main.sh`.

## Decisions

- **First version without trains**, said on the start screen. Trains, gantries and cassettes follow as a second step, with #600.
- **The gate at the other end:** `landside.gate.end: 'high-x'`. The road graph is built as before and then mirrored in X. Trucks
  keep right on it, not left as in Britain (TTI's road has them keep left): said on the start screen, not solved. Absent = no change, so TTI's event logs stay as they are.
- **Ten rows:** rows per terminal (`yard.rows`, default 8), with the yard crane's span and the number of truck places following from it.
- **Blocks that differ:** a layout may list its blocks (`x`, `bays`) instead of giving a count and one bay number.
- **World X** = 1,677.5 less `u` of `MEASUREMENTS.md`: berth 1 (east) at X = 0, berth 4 (west) at X = 1,690.

## Agreed with TTI 2028 (#601)

- #601 keeps the lead on `gate.outAt`, `exitRoad` and trains without a truck area (#600, waits for the owner's go). When it starts, "who
  carries boxes between yard and train" becomes a setting of its own, open to London Gateway's two rail areas and to boxes that wait on a cassette.
- This branch (#602) does `yard.rows` and the wider yard crane, six truck places, `gate.end` and `gate.distanceM`, the stepped truck
  road, blocks that differ, assumed figures shown for any terminal (not only a planned one), and machines in their own terminal's colours
  and name (`modules/machineLivery.ts`). TTI and TTI 2028 keep TTI's.
- Both changed `landsideGraph.ts`, `landsideRenderer.ts`, `infrastructureLayout.ts`, `groundWear.ts` and `StartHome.vue`. This branch holds
  their merge: on a conflict with #601, take this branch's version and add what is new in the other.

## Steps

- [x] 1. Engine: rows, six truck places, mirrored gate, stepped truck road
- [x] 2. Layout, two days, texts, assumed and simplified figures; full normal day: 4 ships, 4,500 moves, 2,476 trucks, no rule broken
- [x] 3. Drawing: wider yard crane, gate at the other end, two block groups, plan sketch
- [x] 4. No TTI name on the machines (#594, slice 4)
- [x] 5a. Scenery: `terminals/london-gateway/{landscape,estate,scenery}.ts`
- [x] 5b. Menu pictures (`scripts/tt-menu-art.mjs`, `terminals/pictures.ts`)
- [x] 6. Both full days, setup dialog, tests, report (`docs/reports/london-gateway-report.md`), guides, code review, pull request
- [x] 7. Trains and cassettes in the east rail terminal: `docs/adr/0002-cassettes-are-trucks-that-cannot-drive.md`
- [ ] 8. The west rail terminal: a second rail area (`LandsideGraph.track` and `RailLayout` become lists)

## Notes for whoever goes on

- Pictures: `pnpm run tt:looks <label> --software --scenario "London Gateway, normal day" --view name=x,y,z,distance,azimuth,polar@0.2`,
  output in `.screenshots/looks/`. Keep the time low (0.2 h): simulated hours are slow in software WebGL.
- A full day takes about 25 minutes with `pnpm run tt:run`; two hours (`--end time:7200`) about one.
- A ship gets four quay cranes at most: with five, one waited 14.6 hours for its neighbours. The split `as-today` ignores the distance
  between cranes; a better split is work of its own (report, "Four quay cranes a ship").
- `tt-menu-art.mjs` fails with a time-out when a picture that `pictures.ts` names is missing, or when a source file is saved while it runs.

## Trains (step 7), agreed with #600

`rail.carriers` is `{ kind: 'shuttles' }` (default, needs `landside.handover`) or `{ kind: 'tractors', count }` (needs `gate.outAt: 'far-end'`);
a cassette can become a third kind. A tractor is a `TruckState` with `tractor` set. `LandsideGraph.track` holds its lane and bays,
`RailLayout.onTrailers` says the row's places are trailers, `railCrossingOf` gives the zones where the way out crosses the track.
There is one rail area per terminal: London Gateway's second one needs `LandsideGraph.track` and `RailLayout` to become lists, and is this
ticket's work. Leave the rail parts of `landsideRenderer.ts`, `handoverGround.ts` and `sceneRenderer.ts` alone until #600's pull request is open.

#600 is finished on top of #607 but has no pull request yet. Where it meets #608, for whoever merges second:

- `LandsideGraph.track`, `railCrossingOf` and `levelCrossing.ts` assume the gate at the low-X end: ask `dir` there.
- `isTerminalCustody` takes the whole custody (`{ kind, id }`) instead of the kind.
- TTI's truck park and scrub plots start at z = 525 instead of 514 and 511.
- `ENGINE_VERSION` stays 0.94.0 in both.

## Speed in the browser (not fixed)

×31 on the owner's PC with ×3600 chosen. Cause and what to try: ticket #602, the comment on speed of 31 December 2026. In short:
`info()` in `worker/engineHost.ts` builds the whole KPI report after every request (0.4 s here) to read two counts.
