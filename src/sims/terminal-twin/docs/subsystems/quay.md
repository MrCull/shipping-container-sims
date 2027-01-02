# Quay subsystem: vessels, berths, STS cranes, hatch covers

Checked against ENGINE_VERSION 0.90.0.

Read this when you change or tune anything between a vessel's arrival and its departure: berth allocation, the
crane split, the shared STS rail, the STS discharge and load cycles, work packages, the vessel work order (POD and
weight, tier order), hatch covers, ROB bays, or the vessel-side stowage invariants. Horizontal transport from the
ground positions onwards is [horizontal.md](horizontal.md). Terms: [GLOSSARY.md](../../../../../GLOSSARY.md).

## Files

| File | Role |
|---|---|
| `engine/subsystems/berth.ts` | Vessel call lifecycle, `berthAllocation` and `cranePlan` requests, `validateSplit`, vessel departure |
| `engine/subsystems/quay.ts` | STS discharge and load cycles, ground-position requests, twin-20, `predictedGroundings`, quay mode `instant` |
| `engine/subsystems/rail.ts` | Rail reservations, `wakeRail`, step-aside and bounded yield (`askToYield`) |
| `engine/subsystems/craneWait.ts` | A ship waits for cranes about to come free (`quay.waitForCranes`) |
| `engine/subsystems/neighbourBays.ts` | Working around a neighbour (`quay.workAroundNeighbours`): covers laid clear of its bays, another bay first |
| `engine/subsystems/workPackages.ts` | `createVesselPackages`, `assignPackages`, `workPackageRelease` requests, `prepareNextPackage`, load orders |
| `engine/subsystems/hatch.ts` | Hatch reactors: lashing, removal, laydown, replacement, securing, waits |
| `engine/hatch.ts` | Pure hatch part: settings, laydown sites and geometry, `hatchLaydownProblems`, `createHatchPanels` |
| `engine/vesselOrdering.ts` | Pure work order inside a bay section: `orderDischarge`, `orderLoad`, `stowByPodWeight`, ordering KPIs |
| `engine/kinematics.ts` | Trapezoidal / triangular axis profiles, `planSegment`, `positionAt`, `travelTime`, `cornerSpeedCap` |
| `engine/cycleTime.ts` | Nominal cycle readouts (`stsNominalCycle`, `shcNominalCycle`, `ascNominalCycle`) |
| `engine/stsProductivity.ts` | Crane time buckets from an event log (`tt:sts`) |
| `engine/predictions.ts` | `predictedReady`: union of quay and ASC predictions, read by SHC pre-dispatch |
| `engine/decisions/quayStrategies.ts`, `workPackageStrategies.ts` | Built-in berth, crane-split and release strategies |
| `scenario/vesselClasses.ts` | Size classes, hull profile, slot and panel geometry and ids |
| `scenario/bayPlan.ts`, `scenario/robBays.ts` | Arrival stow and load bookings (`planCargo`), ROB bays |

## Vessel call lifecycle (`engine/subsystems/berth.ts`)

`config.vessels` holds vessel calls: `arrivalS`, `sizeClass`, `discharge`, `load`, `transshipment`, `maxSts`, optional
`sizeMix`, `dischargeTransshipment`, `deckOnly`, `empties`. Berth position and cranes are not config: decision points
choose them. `DEFAULT_MAX_STS` (`scenario/builder.ts`): feeder 2, feedermax 3, panamax 4, neo-panamax 5, ULCV 6.

```
ScenarioStarted -> VesselArrived (status at-anchorage, pushed on berth.queue)
  -> berthAllocation (head of queue only, one pending: berth.allocating)
     reply null    -> VesselAtAnchorage (once per vessel); asked again at every VesselDeparted
                      (quay.berthOvertaking: the next queued vessel not yet asked is asked at once)
     reply berthX  -> validateBerth -> BerthAllocated (status mooring, panels positioned)
  -> +quay.mooringS -> VesselBerthed
     nothing to do (or quay off) -> VesselWorkComplete at once
     else pushed on berth.craneQueue -> cranePlan (head only, one pending: berth.splitting)
  -> STS work (packages) -> StsWorkComplete per crane
  -> last crane released and remainingDischarge 0 and (remainingLoad 0 or load inactive) -> VesselWorkComplete
  -> +quay.unmooringS -> VesselDeparted (kpis.vesselsCompleted++, tryAllocateBerth)
```

- Defaults (`DEFAULT_QUAY`, `scenario/builder.ts`, all [A]): `lengthM` 400, `berthGapM` 15, `mooringS` 1800,
  `unmooringS` 1200, `stsMinSpacingM` 27, `twinLift` true. TTI presets set mooring 1800 / unmooring 1200 explicitly.
- Berth allocation is first come, first served by default: only `berth.queue[0]` is asked. A vessel that never fits
  (LOA > quay) blocks the queue for good (the setup dialog warns).
- **Berth overtaking** (`quay.berthOvertaking: true`, off by default, #272): after a null reply the first queued
  vessel not in `berth.asked` is asked, so a smaller vessel can take a stretch the head does not fit in. `berth.asked`
  (vessel ids asked since the quay last changed) is cleared by `assignBerth` and at `VesselDeparted`, so every waiting
  vessel is asked once per quay state, always in queue order (the head first). The queue order never changes and the
  request and reply contracts are the same, so `first-fit` and `best-fit` work as they are. There is no fairness
  guard: a large vessel can be overtaken again and again while smaller ones keep arriving. Berth mode `off`
  (`placeFirstFit`) stays first come, first served. Fixture `berth-overtaking`, `tests/berth-overtaking.test.ts`.
- **Crane reach window** (#365, `reachWindow` in `berth.ts`): from each crane's **rail reach** (`railReach` in
  `rail.ts`, the one rule: cranes never pass, so the crane at rail index i stands at least `i x stsMinSpacingM` from the
  quay start and `(n-1-i) x` that from the far end). The request carries `minBerthX` / `maxBerthX` (only when tighter
  than the quay) so that the lowest and highest crane able to work the vessel (#303 `stsCanWork`) reach its first and
  last bay; `first-fit`, `best-fit` and berth mode `off` (`placeFirstFit`, which uses `first-fit` on the same request)
  keep to them. Without it the TTI peak day berthed a ULCV at 0 m: STS101 to STS103 (out of reach of a ULCV) filled
  the quay start, STS104 could never reach bay 1 at 65 m, and every V003 crane waited for the rail behind it (idle at
  2 of 5 vessels). A vessel whose window holds no stern position on the quay fails the run (`reachWindow` throws when
  the vessel queues) instead of waiting at the anchorage for ever. Test: `tests/berth-reach.test.ts`.
- `validateBerth` throws (the run fails) for a berth off the quay or within `berthGapM` of a vessel on the quay
  (mooring, berthed or unmooring). Anchorage wait = allocation minus arrival (`VesselState.anchorageWaitS`).
- The quay stretch is held from `BerthAllocated` until `VesselDeparted`.
- An empty `cranePlan` reply (no eligible free crane) keeps the vessel at the head of `craneQueue`; it is asked again
  on the next `StsWorkComplete` or `VesselBerthed`. Re-asking at once would loop at one instant.
- With no end condition configured the run ends when every vessel has departed.

### Berth allocation strategies (`berthAllocation`, default `first-fit`)

`berthCandidates` lists every stern position that fits: X 0, or just past a vessel on the quay plus `berthGapM`.
`first-fit`: the lowest candidate. `best-fit`: the candidate whose free gap is shortest. Berth mode `off` skips the
decision and runs `firstFitBerth` in `berth.ts` (leftmost stretch, anchorage if none).

### Crane plan decision (`cranePlan`, #355, was `craneSplit`; default `as-today`)

On the first ask for a vessel the work-package subsystem makes all of its packages (`createVesselPackages`, the creation
rules unchanged, no crane yet); a vessel that waits for cranes keeps them (`unassignedPackages`). Request: the vessel's
work bays (`workBays`: bays with a discharge box on board, or a load slot when the load flow is active, with gantry X,
move count and the bay's packages in plan-package shape), `order` (every package id in creation order), every crane in
rail order with its vessel and, only when not empty, `unreachableBays` (#369: work bays with a 20 ft slot outside the
crane's `railReach`), and the estimator inputs (`estimator`: STS cycle, hatch cycle, gantry kinematics, and `pace` where the scenario has `quay.planPace`, #423). Reply: per
crane its ascending bay list and its ordered package ids. The built-ins split the bays (below), then give each crane its
share of `order` (`asTodayOrder`), which is exactly the per-crane order of the old per-crane package creation, so every
fixture's KPIs were unchanged by the switch (only the decision record and the event-log hash moved, 0.63.0).

1. `eligibleCranes`: free cranes for which every busy crane of another vessel stays on its correct side (a crane of a
   vessel berthed further along the quay must be at a higher rail index, and vice versa).
2. `craneRuns`: every run of `n = min(maxSts, bays)` consecutive eligible cranes, the run whose mean gantry X is
   nearest the mean X of the work bays first.
3. `partition`: linear partition by dynamic programming, minimising the heaviest group then the sum of squares.
   Weight per bay: moves (`balanced-moves`) or 1 (`equal-bays`). A group may not hold a bay in its crane's
   `unreachableBays` (#369); the first run with such a partition wins, then runs of `n - 1` cranes. When no run can
   (a vessel berthed outside the #365 reach window by a custom TOS), the nearest run as before, so
   `sts.rail-reachable` fails the run instead of the vessel waiting for ever. Without it the TTI peak day berthed
   V005 (Feedermax) at 0 m and gave bay 0 (20 ft slots at 23.93 m) to STS102, which never goes below 27 m while
   STS101 stood idle. Test: `tests/split-reach.test.ts`.

`validateSplit` (engine) rejects: more than `maxSts` cranes, unknown / duplicate / busy cranes, empty or non-ascending
bay lists, bay ranges out of rail order, bays not exactly covering the work bays, a busy crane between the assigned
ones, or a busy crane that would have to pass them; then the package lists go through `validatePlan` (below) and a
failure is an error `cranePlan for <vessel>: <reason>`. On acceptance each crane gets `assignPackages` (its packages'
crane and `seq` = place in its list; with hatch covers its opening panels are marked, as before per crane), `askRelease` and
`continueWork` (a crane that was stepping aside drops that; a repositioning crane starts at `StsRepositionCompleted`).

### Crane plan (`engine/cranePlan/`, #288)

The crane split and the package order of one vessel are one **plan**, `SimState.cranePlans[vesselId]`: strategy, revision,
per crane its bays and ordered package ids, the predicted conflict seconds and the rail wait counters used by the accuracy
report. Each package carries `predictedStartS` / `predictedEndS` (set once, never changed). The plan adds no events; since
#355 the `cranePlan` decision record carries it (request with packages, reply with package ids).

- `plan.ts`: `registerCrane` (called per assigned crane right after `assignPackages`) and `finishPlan` (after the last
  crane: validates, predicts times, predicts conflicts) in the `cranePlan` reactor of `berth.ts`; `cranePackageIds` (the
  engine reads a crane's next package from the plan, `packagesOf`); `readCranePlan` (the plan read: times of the
  remaining packages recalculated lazily from each crane's position and active package, planned times kept beside them);
  `planAccuracy`; the re-plan hook `maybeReplan` called at `WorkPackageCompleted` (v1 policy `keepPolicy`: keep).
- `estimate.ts`: `estimateTimes`: moves x nominal STS cycle, hatch cycle for a hatch package, gantry travel between bays, and
  raising and lowering the boom past a bridge or funnel (#568). An optimistic lower bound (no horizontal transport delay), used where the scenario has no `quay.planPace`. With one
  (`PlanPaceConfig`, the TTI presets: `layout.today.ts#TTI_PLAN_PACE`, #423) `workTime` adds up every lift: the nominal cycle to
  its own cell at the crane's own safe hoist, a twin-20 pair as one lift, plus the measured waits (extra per lift, first
  boxes of a load package, box per load lift, hatch cover, lashing release) and the securing time before a deck load.
- `railWalk.ts` (#423; for a plan and the plan read only with a pace, for `estimateCranes` always): `walkRail` walks the open packages of **every** crane on the quay with the rail
  rules below, so a crane that queues for its neighbour starts later. Its waits are the plan's conflict windows
  (`ConflictWindow.waiting`) and `predictedConflictS` is their sum for the vessel's own cranes. Cranes loading together
  share `loadBoxesPerHour`, of which each discharged box uses `dischargeLoadShare`; vessels mooring or berthed without a plan count
  through `expectedCranes`. The plan and the plan read use the same walk. It costs the events nothing: predictions only.
  `estimateCranes` (what-if studies, #663) also takes 20 ft boxes from where they lie, off the middle of the bay (`liftX`).
- `laydown.ts`: `claimSite`, where a removed cover goes; shared by the walk and `hatch-clear`.
- `validate.ts`: `validatePlan` (bays covered once in rail order,
  each crane's packages are exactly its bays', hatch off before hold work and on after hold load, a shared cell's
  discharge before its load, stacks load bottom up, a package no longer `planned` keeps its place). `conflicts.ts`:
  `predictConflicts` (windows where neighbouring cranes' planned gantry paths are closer than `stsMinSpacingM`).
- The decision point is `cranePlan` (#355; `craneSplit` no longer appears in the event log); `craneSplit` is still read
  as an alias in `decisions.points` and `--strategy craneSplit=...`. Strategies (`engine/decisions/quayStrategies.ts`):
  `as-today` (default), `balanced-moves` (old name, the same plan), `equal-bays`, `hatch-clear` (#419,
  `hatchClearPlan.ts`: the as-today split, each crane ascending or descending by bay against a simulated hatch laydown, the request's `laydown`; params `MIN_GAIN_S`, `MIN_GAIN_SHARE`, `PACE_SLOW_FACTOR`). A strategy may reorder a crane's
  packages in any way `validatePlan` accepts; the re-plan hook stays at `keepPolicy`.
- Trying other splits on a copy of the run: [studies.md](../studies.md) (#663).
- Reads: `Simulation.cranePlan(vesselId)`, `planAccuracy()`; worker query kinds `cranePlan`, `planAccuracy`; the bay viewer's
  Crane plan view (`modules/cranePlanView.ts`, `components/CranePlanView.vue`); CLI `pnpm run tt:plan`.

### Moving one bay during the work (`engine/cranePlan/transfer.ts`, #663)

Only a study asks for this; no strategy does. `CraneBayTransferRequested` (injected) gives one whole bay to the neighbouring crane,
once per ship. `CraneBayTransferred` follows, or `CraneBayTransferRejected` with the reason and the state untouched.

- The bay must be the outermost one of its crane beside the boundary, with every package still `planned`: nothing released, no
  transport job, no box on its way, no hatch or lashing task queued or at work, no release being asked on either crane.
- The result is checked against the bays and packages from **before** the change, so a dropped or doubled one is refused.
- Plan, `sts.bays`, `sts.packageIds`, each package's `stsId` and `seq`, and the revision change together. The predicted times of
  the first plan stay, so its accuracy is still that of the first plan.

## Vessel geometry, slots and the hull profile

`scenario/vesselClasses.ts` (`VESSEL_CLASSES`, all [A]): LOA, beam, 40 ft bays, rows, `holdRows`, hold and deck
tiers, `deckHeightM`, `hatch`. Frame: `berthX` is the stern; bay 0 aft; row 0 quay side; tier 0 the hold floor,
tiers >= `holdTiers` on deck. `BAY_PITCH_M` 14, `ROW_PITCH_M` 2.55, `TIER_PITCH_M` 2.896, `HALF_OFFSET_M` 3.067.
A cell holds one 40 ft or two 20 ft halves (`aft` / `fore`). Slot id `V001:BB-RR-TT[a|f]` (`vesselSlotId`). Engine,
scene model and renderer share `slotX`, `slotZ`, `tierBaseY`.

**Hull profile (V-shaped holds).** `holdRows` lists the usable rows per hold tier, bottom first, centred on the beam
(feeder 4/6/6/8 of 8 rows; ULCV 11 up to 23 of 23); deck tiers keep every row. `rowRange`, `isCellUsable`,
`stackBaseTier`, `isStackBase`, `cellsPerBay`, `cellCapacity` are the one source: never enumerate `0..spec.rows` for a
hold tier. A hold stack starts at its row's `stackBaseTier`, which is above tier 0 in outer rows, so "bottom of the
stack" is `isStackBase`, not tier 0. Used by the bay planner (discharge fill, load cells, reserved slots,
`extraLoadCell`), ROB fill and `workableCells`, and the capacity check (`setup.check.capacity`,
`scenario/overrides.ts`). Invariant `hull.profile`: a box on board never sits outside its tier's rows.

**Bay plan (`planCargo(config, seed)`, own RNG stream).** Discharge boxes are spread somewhat unevenly over bays (a bay
weight of 0.6 to 1.4, #439), hold and deck in proportion (deck only with `deckOnly`), stacked bottom up and level over
the full width: each next box goes on the lowest stack of every usable row of the section (ties nearest the
centreline), so stacks differ by at most one tier. 20 ft boxes pair aft/fore; never a 20 on a 40 or a 40 on a single 20 half; a
lone 20 ft half goes on top of the lowest stack (after trading places with twin-20 cells) or on the floor of the
stack that leaves the section most level. Load bookings (exports, transshipment, then empties, one bay per empties
requirement) fill every non-ROB cell bottom up (hold before deck, lowest tier first; `grouped` by profile or
`round-robin` over the bays, see below), so
discharge and load **share cells** (#203): a load booking of the same shape as a discharge slot reuses it
(`PlannedSlot.loadPurpose`; `loadPurposeOf`), the other shape is a separate slot of the same cell. The fit check
counts discharge and load separately (`N discharge cells ... do not fit`, `N load cells do not fit`). The scene model
regenerates the plan from config and seed, so it never crosses the worker protocol. Query: `sim.query.vesselSlots(id?)`.
**One load-booking function (#429).** Every load cell, planned or late, comes from `bookLoadCell(free, unit)` in
`scenario/loadBooking.ts`: `free` is a vessel's free cells (`planningFreeCells(spec, robBays)` for the planner,
`loadFreeCellsOf(sizeClass, slots, robBays)` for a vessel that already has bookings), `unit` one 40, one 20 or a twin
pair, each box with its purpose, empties requirement and stored properties (drawn before the booking since 0.64.0). It
returns the cell and each box's half and records the booking. The rule is `free.rule`, set by
`vesselPlanning.loadStowage` (`loadStowageOf`, `tt:run --load-stowage`).
**Stack floors (#445).** Where each stack (bay, row, hold or deck) starts comes from one place,
`scenario/stackFloors.ts`: a `StackFloors` lookup `(bay, row, deck) => { tier, state }` gives its floor tier (the
lowest tier a discharge or load box may use) and its starting TT-R07 state (`open`, `full`, `lone`). The arrival
discharge fill (its section room and level fill) and every load booking (`planningFreeCells(spec, robBays, rule,
floors)`, `loadFreeCellsOf(..., floors)`, `extraLoadCell(..., { floors })`) read it. The default `hullStackFloors` is
the hull floor or hatch cover, open (the plan before #445); `planCargo(config, seed, { stackFloors })` takes another
`StackFloorsFor` per vessel (a raised ROB floor, tested in `stack-floors.test.ts`). The discharge fill reads the floor
tier only; its TT-R07 order inside a stack (`stowDischarge`) does not read the starting state yet.
- `round-robin` (the rollback, the 0.64.0 bookings): bays in turn from a cursor, lowest legal cell, a lone 20
  completes a lone aft half of the same booking class, no non-empty box on an empties stack.
- `tier-first` (#448, default since 0.73.0): `bookLoadCells` sorts the laden units as `grouped` does (twin 20s,
  lone 20s, then 40s; later POD first; heavy first) and deals them over the bays, each to the bay furthest under its
  `grouped` share (the #437 levelling; ties: bay order), so every bay's list keeps the sort order. In its bay a unit
  takes the lowest stack that takes it (hold before deck, lowest tier, row nearest the centreline, then lowest row); a
  lone 20 first completes a lone aft half of its own POD there. So each bay fills its hold tier by tier across every
  row, then its deck, twin 20s below 40s, later PODs and heavier boxes lower. A unit no bay under its share takes goes
  to the bay with the fewest moves that takes it, then bottom-up. Twin 20s pair by POD (`pairTwentiesByPod`) and the
  empties go on top as under `grouped`. A late export (`bookLoadCell`) goes on the lowest stack topped by its profile
  (#432), else `bookLowestFree`: the bay with the fewest load bookings (`LoadFreeCells.bookings`) first, hold before
  deck, lowest tier, row nearest the centreline. Load packages are cut per bay section as under `round-robin` (no
  profile cut). Note: `grouped` and `round-robin` also book a section's lowest free cell first, so the tier-order test
  holds under all three; what differs is that `tier-first` gives each bay a slice of every profile.
- `grouped` (#430, default from 0.65.0 to 0.72.0): the planner books a whole vessel at once with `bookLoadCells(free, units,
  ports)`. Laden 20s of one kind first pair up by POD and weight (`pairTwentiesByPod`); only two boxes of one POD
  (and laden or empty) make a pair, the odd box of a POD stays a lone 20 (0.69.0). A lone 20 completes a lone aft half
  of its own POD in a bay under its share; another POD's half only as a last resort, when no stack takes a new lone 20
  (so a twin cell holds one POD except then; before 0.69.0 a lone 20 completed any POD's half).
  The laden units are sorted 20s then 40s, each later POD first, twin pairs before lone 20s, heavy first (one run per
  profile), and laid along the
  bay sections (bay order, hold before deck), each bay taking its share of the laden boxes, counted as moves the
  way the crane plan counts them (a twin pair is two; hold first; #433, 0.68.0). The shares are set against each
  bay's discharge moves (`bookLoadCells(..., discharge)`, #437, 0.70.0): each box goes to the bay with the fewest
  moves so far (discharge plus share), so a bay with more discharge gets fewer loads and every bay's discharge plus
  laden load comes out as level as the cargo allows (before 0.70.0 each bay got an even share, so the crane on the
  busiest discharge bays also got a full load share). A twin pair over its bay's share takes the box from the later
  bay with the most moves; a unit no share takes goes to the bay with the fewest moves that has room, then bottom-up. A section takes
  a run of the sorted list from its lowest stack up, a band too large spills into the next section. So a section
  holds one size except the one where the 20s end (its 20s below its 40s, TT-R07), POD bands lie with later ports
  lower, and the hold of a bay holds later ports than its deck.
  (Before 0.68.0 the share counted units, so the twin pairs, sorted first,
  put extra boxes in the first bays: on the peak day at moves scale 0.25 V002's bay 11 got 194 load boxes against
  128 in its other two bays, and its crane finished 1.5 h later than under `round-robin`.) Empties go last, each requirement from the bay with the most free cells, on top of the laden bands.
  A single booking (a late export, #432) goes on top of a band of its own profile (`LoadBookingUnit.profile`; the
  lowest stack whose top load booking has that profile, hold before deck; a lone 20 first completes such a stack's
  lone aft half); with no such stack left, or under `round-robin`, it takes the bottom-up cell, so it is never
  refused only because its band is full. `extraLoadCellOf` (landside) hands each booked slot's `profile` over.
Detail of the planner's inputs (props, presets): [../scenarios-and-persistence.md](../scenarios-and-persistence.md).

### Layered arrival stow (default, #446)

`vesselPlanning.arrivalStow` (`layered` default, `rob-bays` the 0.71.0 stow; CLI `--arrival-stow`). Under `layered`
`planCargo` calls `fillLayeredRob` instead of picking ROB bays: `layeredRobCellsPerBay` gives every bay the same ROB
count (`arrivalFill` of the hull minus the call's discharge cells, over the bays), capped so each bay keeps room for
its share of the discharge and load cells plus 10 %; short of the target the vessel arrives emptier. The cells lie level
over the hold stacks (`stackHeights`), on deck only once the hold is full (no hold work in that bay, so its hatch stays
closed). Composition as the ROB bays, plus the farthest port lowest and a share (the 20 ft share) of the stacks twin-20
only, so 20s of the call find open stacks. `robStackFloors` (`scenario/stackFloors.ts`) turns the ROB into each stack's
floor tier and TT-R07 starting state for the discharge fill, every planned booking and late exports
(`extraLoadCellOf`). A stack over a 40 ft ROB cell takes 40 ft discharge only (`stowDischarge`); with too few 40s the
top cells of such stacks move onto the lowest open stacks, so a section's tops may differ by two tiers. Every bay with
ROB keeps its hatch panels. Invariants `rob.floor` and `rob.no-deck-over-opened-hatch`; `stowage.order` counts a ROB box
below. `robBayFraction > 0` needs `rob-bays` (validator; builder `.robBays()` selects it). Restows are out of scope
([ADR 0001](../../../../../docs/adr/0001-rob-as-display-only-floor.md)).

### ROB bays (engine side, `arrivalStow: 'rob-bays'`)

`ScenarioConfig.robBayFraction` (default 0; builder `.robBays(fraction, fill?)`) sets aside `round(fraction x bays)`
of each vessel's bays (never all) as remain-on-board bays; `robFill` (default `DEFAULT_ROB_FILL` 0.7). All in
`scenario/robBays.ts`. `arrivalFill` (presets: `NORMAL_ARRIVAL_FILL` 0.7) adds extra ROB bays so a small call still
looks stowed (`arrivalRobBayCount`).

- Not worked: `pickRobBays` (property stream keyed by seed and vessel id, so no engine or bay-plan stream moves)
  chooses them; `planVessel` leaves them out of the discharge spread, the load cells and the reserved-slot search;
  the capacity check counts working bays only (`workableCells`); `extraLoadCell` skips `VesselState.robBays`. ROB bays
  have no `vesselSlots`, no work packages, no moves. Their hatch panels are created and stay `secured` all run.
- Contents are display data: `VesselState.robBoxes` are `RobBox` entries (slot id, bay/row/tier, half, size, ISO
  type, POD, line, weight class, gross kg, full), not containers: not in `state.containers`, KPIs, yard or cranes.
  Engine readers: the vessel occupancy index (`engine/vesselOccupancy.ts`) and the `stowage.no-floating` /
  `stowage.cell-free` invariants. Renderers and bay viewer: [../rendering-3d.md](../rendering-3d.md), [../browser-host.md](../browser-host.md).
- Fill [A] (`fillRobBays`, `stackHeights`): per bay hold and deck each get `round(fill x cells)` cells, stacks built
  bottom up and level, twin-20 cells first then 40 ft (`stackAccepts`), heaviest first within a kind. PODs come from
  the ports after the terminal in the rotation (`laterPorts`). Lines and empty share follow `config.cargo`.
- A vessel whose working bays cannot hold its discharge and load throws at planning ("do not fit"): lower the fraction.
  `validateRob` runs in `validateScenario`. No preset sets ROB bays since spec #443 (the peak day's 30 % went with
  the layered default); fixture `rob-bays` and `.robBays()` in the builder still do.

## STS ground positions

Each STS owns `groundPositions` lanes (`StsConfig.groundPositions`); ids `<stsId>-GP<n>` (`groundPositionId`). Lane j
is at Z = `layout.stsGroundLaneZ0M` (8) + j x `stsGroundLaneSpacingM` (3) (`DEFAULT_LAYOUT`). A ground position has
no fixed X: a box lies on its lane at the crane's gantry X at set-down (`StsGrounded.payload.x`, `ShcJob.x`). State:
`GroundPositionState {stsId, lane, containerId, claimedBy}` (`claimedBy` = export box reserved for it). Fixtures
without SHCs give each STS enough positions for all its boxes (nothing clears them); SHC fixtures and presets use 3.
With SHCs `validateLaneLayout` caps the lanes (see [horizontal.md](horizontal.md)).

`stsGroundPosition` (default `lowest-free-lane`; also `highest-free-lane`) is asked once per carried box with every
position's `occupiedBy` (box, claim, or a drop already chosen by this crane). A `null` reply: `StsWaitingForGroundPosition`
(status `waiting-for-ground-position`); it ends with `StsGroundPositionWaitEnded {waitedS}` when an SHC picks a box off
that crane's lanes (`resumeStsWaitingForGroundPosition`), or after the back-off `layout.stsGroundRetryS`
(`DEFAULT_STS_GROUND_RETRY_S` 30 s, 0 = off; `StsGroundPositionWaitBackoff`). The wait sums into
`kpis.horizontal.stsGroundPositionWaitS`. An unknown id in the reply throws; a double-occupied position surfaces as
`custody.single-owner`.

## Waiting for more cranes (`engine/subsystems/craneWait.ts`)

A ship gets its cranes once, at its crane plan. With `quay.waitForCranes` (both TTI presets, #563; absent = off) `trySplit`
first asks `worthWaiting`: does the ship finish at least 5 % sooner by waiting until some busy crane is free? It counts the
cranes side by side that can come without passing one still at work, and takes the busy cranes' remaining package times
from their plans. No timer: `StsWorkComplete` asks again. Without it the fourth ship of the peak day took the one crane
that was free and worked 38 hours with it, while four others stood idle. Tests: `tests/crane-wait.test.ts`.

## STS rail (`engine/subsystems/rail.ts`)

Cranes never pass. Each crane holds `[railLo, railHi]` covering every gantry X of its current motion; neighbours stay
`stsMinSpacingM` (27 m) apart. Rail order = `railIndex` (config order). With the span reserved, the gantry part of a move starts at
`gantryStart`: once the SHCs already planned across that stretch are over it (since 0.81.0,
[horizontal.md](horizontal.md), Keeping clear of the cranes).

1. `reserveRail(state, config, sts, targetX, alsoX?)`: span = current X to target (and `alsoX` for a hatch move that
   visits the laydown). Returns null and sets the span, or the blocking neighbour id, or `'quay-end'`.
2. Blocked: status `waiting-for-rail`, `railTargetX` set, `StsWaitingForRail {targetX, blockedBy}`, rail wait timer
   (`kpis.perSts.*.railWaitS`). Its reactor runs `wakeRail`.
3. `wakeRail` (after every rail change: `StsPicked`, `StsLoadPicked`, hatch set-down/replace, repositions, `StsWorkComplete`) retries every waiting crane in
   rail order, up to `2 x cranes + 2` passes until nothing changes. A crane with vessel work starts its move; a free or
   yielding crane gets `StsRepositionStarted -> StsRepositionCompleted`.
4. Still blocked: `askToYield(blocker)`. A blocker is yieldable when stationary (`railLo === railHi`) and either free
   (idle or waiting for the rail) or busy but waiting for the rail empty-handed (#174 bounded yield: two busy cranes
   whose targets lie on each other's side waited forever; the `adjacent` case in `tests/crane-split.test.ts` ended at
   24 of 40 moves). It is sent to the edge the waiter needs (`waiter extent +/- spacing`); a busy blocker sets
   `railYield`, repositions, then resumes through `continueWork`.
5. Three-crane fairness (#212, `railYieldFrom`): a blocker asked from both sides (or whose own want, laydown included,
   lies against the ask) serves the lowest rail index first; a higher-index ask is refused until it has moved. Without
   it the 0.5 peak day stalled at 89,151 s with the middle crane pulled both ways.
6. `releaseRail` shrinks the span to the crane's X at `StsPicked`, `StsLoadPicked`, hatch set-down/replace and
   `StsRepositionCompleted`.

A busy crane is never pushed while it carries or works, so a waiting crane may idle until its neighbour finishes.
With `quay.workAroundNeighbours` (both TTI presets, #563; absent = off) two rules in `neighbourBays.ts` make such waits rarer:

- `claimLaydown` prefers the laydown bays that keep a neighbour out of the fewest bays it still has to work
  (`neighbourBaysNear`, over the whole stretch from hatch to laydown). Without it the covers of bay 4 lay at 75 m, only
  20 m from bay 2, and putting them back waited until the neighbour was through with that bay: up to 2.4 hours.
- `takeOtherBay` (from `prepareNextPackage`): when a neighbour with 8 or more boxes left in its package stands too near for
  the next package, the crane first takes the opening discharge or hatch removal of its next free bay. `movePackageUp`
  changes the plan (`revision` goes up). Not while a load box is on its way to the crane: a discharged box would be set
  down on the same ground position (`custody.single-owner`).

The plan's own walk (`railWalk.ts`, `claimSite`) does not know these rules. Tests: `tests/neighbour-bays.test.ts`.

Invariant `sts.rail-order` (after every event, reads `time`): order, spacing, position inside reservation, on the
quay. `berth.no-overlap` checks vessels.

## STS discharge cycle (`engine/subsystems/quay.ts`)

Each event's `segments` is the motion that led up to it. Axes move **one after another** (`planSequence`), never
together, unless `kinematics.sts.overlap` is on (the presets, since 0.86.0; `engine/stsOverlap.ts`): then the crane lowers while the trolley
still travels landside, from 2 m past the quay edge, and trolleys out to the ship while it hoists, at the safe height by the time it is over the
ship. Over the quay the spreader keeps above 16 m until 3 m from its lane. Over the ship, and around a gantry or boom move, nothing
overlaps. Each `planSequence` call draws one variation factor.

```
continueWork -> prepareNextPackage -> StsMoveStarted {containerIds (1, or 2 for twin-20)}
  reserveRail(liftX) blocked -> StsWaitingForRail (status waiting-for-rail)
  else status moving-to-pick: hoist up empty to stsSafeHoistM, gantry, trolley to slotZ(row),
       hoist down to tierBaseY(tier) + tallest box -> +lockS
-> StsPicked (custody slot -> STS; releaseRail; slot cleared; deckBoxChanged; shared slot flips to its load purpose)
   status waiting-for-decision -> stsGroundPosition once per lift (one lane for both boxes of a twin-20)
-> status carrying -> planDrop: hoist up loaded (to safe height), trolley to lane Z,
   hoist down to box height (with SHCs: start delayed until the lane zones under the box are free) -> +unlockS
-> StsGrounded {groundPositionId, x} (custody STS -> ground position; moves++; SHC job released)
   twin-20: two StsGrounded at the same time, the fore box first, on the two halves of the lane
-> status returning: hoist up empty to safe height -> continueWork at the end of that hoist
```

`liftX` is the bay centre, or the half centre for a single 20 ft box. `planDrop` sets `StsDrop.groundAt` (used by the
predictions). With SHCs the STS reserves the lane sections and lane nodes within half a box length of the set-down
(`laneZonesAt`) from carry start to set-down plus unlock, and `earliestStart` delays the carry while an SHC is still
there. `StsWorkComplete` fires when every package is complete and no replaced panel is still unsecured.

**Load cycle** (export boxes): `StsLoadStarted {containerId, slotId}`. Box not on one of this crane's ground positions:
`StsWaitingForBox` (status `waiting-for-box`) until `ShcDroppedAtGround` raises `StsBoxWaitEnded {waitedS}` (added to
`stsGroundPositionWaitS`). Otherwise rail to `slotGantryX`, status `loading`, hoist up empty, gantry, trolley to the
lane, hoist down (with SHCs the pick waits until the delivering SHC has left the lane zones, and holds them until the
box is lifted clear) -> `StsLoadPicked` (custody GP -> STS, releaseRail, `pumpLoadPrep`) -> hoist up loaded, trolley
over the slot, hoist down -> `StsLoaded` (custody STS -> slot; `remainingLoad--`) -> hoist up empty -> next. Load moves
are single boxes (no twin-20 on load).

## Cycle-time model

- Profiles (`engine/kinematics.ts`): one `MotionSegment` per axis move, trapezoidal or triangular, rest to rest unless
  `v0`/`v1` are set (SHC cornering). End time known at plan time, so events are scheduled exactly; renderers use
  `positionAt`.
- STS defaults `DEFAULT_STS_KINEMATICS` (`scenario/builder.ts`, Malaccamax [A]): gantry 0.75 m/s (a 0.25 m/s^2,
  100 m takes about 136 s, one bay pitch about 22 s), trolley 4 m/s (0.8), hoist loaded 1.5 m/s (0.6), hoist empty
  3 m/s (0.8), `lockS` 3, `unlockS` 3. `layout.stsSafeHoistM` 50 m: every carry rises to it, the dominant hoist cost.
- Variation: `variation(ctx, stsId)` = 1 +/- `moveVariationPct` % (uniform, from that STS's own RNG stream `sts:<id>`) per `planSequence` call; profiles are
  scaled with `scaled` (time x f). Fixtures 0, presets 10.
- Nominal readout `stsNominalCycle` (setup dialog; no gantry, no waits; geometry `stsCycleGeometry`: middle row,
  mid tier of the first vessel's class): about 122 s (panamax) to 125 s (feeder), about 29 moves/h per crane.
  `tests/cycle-readout.test.ts` checks it against the engine's measured average.
- Where crane time actually goes: `stsProductivity` buckets (`cycle`, `hatch`, `lashing`, `ground`, `box`, `rail`,
  `reposition`, `done`) from the event log, `pnpm run tt:sts <events.jsonl> --until T`.

## Twin-20 lifts

`quay.twinLift` (default true): `nextLift` takes the next two boxes of the work queue when they are the aft and the
fore half of one cell (aft first). One `StsPicked` with `payload.twin`, one `stsGroundPosition` decision
(`twinContainerId`), and one set-down: both boxes land at the same time, end to end in **one** lane (two `StsGrounded`,
`payload.x` = the box's own centre, spreader offset `HALF_OFFSET_M` each way, 76 mm between the boxes, 12.192 m over
both). KPIs: `moves` (boxes), `cycles`, `twinLifts`. Discharge ordering keeps pairs adjacent (`twinLeads`, below).
Fixture `twin-20-lift`: 4 moves in 2 cycles.

- **Two positions per lane** (`engine/twinPositions.ts`): `<gp>a` (aft, low X) and `<gp>f` (fore) are records of their
  own beside `<gp>`, which a box that takes the whole lane uses. Each has its own box, custody and SHC job, so one box
  can stay when the other is collected. The lane is offered to a new lift only when all three are free
  (`isPlaceFree`), so a waiting crane resumes when the last of the two leaves. `position.no-overlap` checks it.
- **Twin lift is not twin carry.** How the boxes travel on is the SHC's matter
  ([horizontal.md](horizontal.md#twin-discharge-and-twin-carry)): together or apart.
- **Twin lift is not tandem lift** (boxes side by side, two spreaders), which is not modelled.
- **Separate lanes** only when both the terminal (`quay.twinSeparateLanes`) and the crane (`sts[].twinSeparateLanes`)
  support it: then one decision per box and two set-downs one after the other, the second from 1 m above the box. No
  preset or fixture sets it.

## Work packages (`engine/subsystems/workPackages.ts`)

A package = one crane's moves for one bay section (deck or hold) of one vessel, or for one profile band of it (load, `grouped`): kind `discharge`, `load`,
`hatch-remove`, `hatch-replace`. Status `planned -> released -> active -> complete`. Ids `WP<n>`.

`createVesselPackages(ctx, vesselId, bays)` when the crane plan is first asked (all work bays of the vessel; each crane then gets its share in `assignPackages`):
1. Discharge slots (box on board) sorted bay asc, deck first, tier desc, row asc, aft before fore; load slots
   (`isLoadSlot`, only while `loadActive`: quay, SHC and ASC all not `off`) by `loadSequenceKey` (bay, hold first,
   empties after boxes, tier asc, row, aft first).
2. With `pod-weight` (default) both lists are re-sorted by `orderDischarge` / `orderLoad` and `kpis.ordering` counted.
3. Consecutive slots of one bay section (and one empties requirement) form a package (`emptyReq` for empties).
   Under load stowage `grouped` (#431, 0.67.0) a load package is also cut where the profile (`profileKey`) changes,
   and first `bandSequence` (0.69.0) makes each band (one bay section, one profile or empties requirement) one run of
   the load sequence: in a section the next band is the earliest whose every slot sits on a loaded slot, a slot of its
   own band or no load slot, so each band is exactly one package and a bay section can hold several, worked lowest
   band first. (Before 0.69.0 a band that shared a tier with another, say 40s beside the last 20s, was cut into
   several packages: 39 load packages for 33 bands on the Small preset.) Should two bands each lie under the other, the
   band of the lowest slot left goes in part. `round-robin` cuts as before.
4. Hatch off: all discharge packages, then all load packages. Hatch on, per bay ascending: deck discharge,
   `hatch-remove` per opening panel (index ascending), hold discharge, hold load, `hatch-replace` (reverse index, so the
   top of the laydown stack goes back first), deck load. A bay without hold work gets no hatch packages.

Release: `askRelease` asks `workPackageRelease` (one pending per crane, `sts.releasing`) at assignment and on every
`WorkPackageStarted` / `WorkPackageCompleted`. Strategies: `keep-k-ahead` (default; k = `config.workPackages.releaseAhead`,
default 2: keeps k+1 open) and `just-in-time` (one when none is open). The engine throws if a reply names a foreign or
non-planned package, or releases nothing while the crane has nothing to work. On release: `WorkPackageReleased`, load
orders for load packages (`createLoadOrders`), `raiseEmptiesRequired` for empties, `pumpLoadPrep`.

`prepareNextPackage` completes the active package (`WorkPackageCompleted {durationS}`), then starts the next: not
released -> `waiting` (ask release); empties not allocated -> `waiting`; deck load with an unsecured panel in the bay
-> wait for securing; else `WorkPackageStarted {leadTimeS}` (release to start). KPIs `kpis.workPackages`
(released, started, completed, lead time sum/max, boxesLoaded). Load preparation itself (pads, ASC retrieval,
`loadReleaseAhead`) is yard-side: [yard.md](yard.md).

## Vessel ordering and the stow sequence (`engine/vesselOrdering.ts`)

`config.vesselPlanning.ordering` (builder `.vesselPlanning({ ordering })`, CLI `--ordering as-today|pod-weight`) is a
planning option, not a decision point. Default `DEFAULT_VESSEL_ORDERING` = `pod-weight` (read via `vesselOrderingOf`).
`as-today` restores the plain sorts of `createVesselPackages` and drops `kpis.ordering`. Stacking is the only hard rule;
POD and weight are soft preferences: nothing refuses or waits for them, broken preferences are counted.

- **Discharge, stow sequence `tier`** (`config.vesselPlanning.stowSequence`, only `tier`, `DEFAULT_STOW_SEQUENCE`,
  validated): per bay section (`bySection`), highest tier first across all stacks, so no stack is emptied to its floor
  while another stands high. Inside a tier: twin-20 pairs first (`twinLeads`: the fore half sorts with its aft half's
  key, #187; discharge only, because the same on load deadlocked `Small automated` with `yard.no-progress`), then
  `yardGroupOrderKey` (imports by line, transshipments by onward vessel and POD, storage empties by line, size and ISO
  type), then planned departure, row, aft before fore.
- **Load**: lowest tier first across the section; inside a tier the later POD first (`podRank` = position in the port
  rotation), then heavier (`grossKgOf`), then row and half. Empties requirements keep their place after the boxes.
- **Plan-time stowage** (`stowByPodWeight`, called by `planCargo`): booked export boxes of the same bay section, size
  and reefer-ness trade cells so later PODs and heavier boxes sit low. No random draw; transshipment and empties slots
  untouched; only the box-to-cell booking changes, so the yard pre-fill stays consistent.
- **KPIs** `kpiReport().ordering` (only with `pod-weight`, counted at package build): `discharge {boxes, groupSplits}`
  (`countDischargeSplits`), `load {boxes, podOnEarlier, heavyOnLight}` (`countLoadBreaks`, same row, box directly below).
- The package order and bay order do not depend on the ordering. Fixture `vessel-ordering-pod-weight`; hatch restarts
  after a lashing wait are timing dependent, so compare hatch steps as distinct (panel, op) pairs.

## Stowage rules on board

| Invariant | Rule | Scope |
|---|---|---|
| `stowage.order` | A filled load slot above its section base has a box directly below; no 20 on a 40; a 40 rests on a 40 or two filled halves | vessel moves, scoped |
| `stowage.no-floating` | Every box on board (discharge, load, transshipment, ROB) above its `isStackBase` has a box below (a half needs a half or a whole cell) | on arrival and every vessel move, `reads: vessel, container` |
| `stowage.cell-free` | No cell (either half for a 40, same half for a 20) holds two boxes, ROB boxes included (#202) | state-only, vessel-scoped; no hash change |
| `bay.discharged-before-load` | No load or transshipment box lands in a bay (deck or hold) while that bay still has a discharge box aboard, any STS (spec #443); held everywhere with hatches on and off, so no gate option | touched boxes in load slots; sweep checks every loaded box; no hash change |
| `rob.floor` | No slot booked and no box stowed at or below a ROB box of its stack (#446) | touched boxes in vessel slots; sweep checks every slot |
| `rob.no-deck-over-opened-hatch` | No deck ROB box on a hatch panel the call opens (#446; restows out of scope) | touched vessels |
| `hull.profile` | No box outside its tier's rows | |

Shared cells in the engine (#203): `isLoadSlot` is true for a slot with a `loadPurpose`; `StsPicked` flips such a slot
to its load purpose once its discharge box is lifted; a discharge package never reads a shared slot's `emptyReq`;
`pumpLoadPrep` asks for a load box's ground position only when `cellIsEmpty` (no discharge box left in the cell).
Late truck exports use `extraLoadCell` (a thin wrapper over `bookLoadCell`: a band of the box's profile under `grouped`, else bottom-up
with the cursor at the bay with the fewest load bookings) and `bookExtraExport` (`engine/subsystems/landside.ts`), so they cannot drift from the planner.
The arrival bay plan floats nothing for any fixture or preset over the nine seeds tested; `fill` in
`scenario/bayPlan.ts` would crash (not plan short) if a section ran out of cells.

## Hatch covers (`engine/hatch.ts`, `engine/subsystems/hatch.ts`)

STS cranes lift the hatch panels off a bay when its hold has work and put them back afterwards. On by default
(`hatchEnabled`: `config.hatch.enabled !== false`) and active only while the quay is not `off` (`hatchActive`).
Presets run with hatch covers on; most fixtures set `hatch.enabled: false`.

- **Settings** (`VESSEL_CLASSES[...].hatch`, `HATCH_DEFAULTS`, all [A]): `panels` across the beam (feeder 2,
  feedermax 2, panamax 2, neo-panamax 3, ULCV 4), `panelLengthM` 13.5, `panelWeightT` 12 to 32, `lashingReleaseS` 300,
  `lashingSecureS` 180, `cycleS` 240, `laydownStackLimit` 3. Panel width = its rows x `ROW_PITCH_M` minus `HATCH_GAP_M`
  0.3 (`hatchPanelWidthM`, about 15 m at most with these counts, which is what fits a laydown bay); thickness
  `HATCH_THICKNESS_M` 0.45. `ScenarioConfig.hatch` (builder `.hatch({...})`) overrides timings and stack limit for
  every class (`hatchSettings`).
- **State**: `state.hatchPanels[id]` (`HatchPanelState`, id `V001:H04-1` = bay 4, panel 1 from the quay side; rows,
  size, weight, `home`/`pos` as top-face centre, `status` secured/unsecured/lifted/in-laydown/replaced, `opens`,
  `deckBoxes`, `siteId`/`level`, `placedOn`), `state.hatchLaydown[siteId]` (stack, bottom first),
  `VesselState.hatchPanelIds`, `StsState.hatchJob/carryingPanel/hatchWaitPanel/hatchWaitSince`. Panels exist for every
  bay with a slot plus ROB bays, created secured (`createHatchPanels`) and placed at berth (`positionHatchPanels`).
  They are not containers: no custody, no yard slot, no move count.
- **Sequence**: at crane split `openingPanels` marks panels with hold work under them (hold discharge or a hold load
  slot) and `prepareHatches` counts their deck boxes. `deckBoxChanged` (from `StsPicked` / `StsLoaded`) keeps the count;
  at 0 `maybeReleaseLashing` schedules `HatchLashingReleased` (status `unsecured`) `lashingReleaseS` later, or after a team is free (Lashing teams, below).
  `StsHatchStarted` (re-raised after a rail or lashing wait): panel still secured -> `StsWaitingForHatch {reason:
  lashing}`; else `claimLaydown`, rail reserved for the whole move (`reserveRail(..., alsoX)`), leg 1 to the panel ->
  `HatchLifted {from: hatch|laydown}` -> leg 2 -> `HatchSetInLaydown {siteId, level}` (remove) or `HatchReplaced`
  (replace) -> `HatchSecured` after `lashingSecureS` (and a free team). Each is caused by the one before; panels and the crane are the
  `equipment` subjects.
- **Cycle**: the motion is planned like a box move; `padOf` adds handling time split over lock and unlock so start to
  set-down = `cycleS` (the hoist back to the safe height comes after, so a measured move is a little longer).
- **Waits**: lashing release before a removal, securing before a deck load onto a replaced hatch (`hatchBlocker`), and
  the last securing before `StsWorkComplete` (`hatchOpenPanel`: no departure with an unsecured panel). KPI
  `hatch.waitS`.
- **Lashing teams** (`hatch.lashingTeams`, #661, `engine/lashing.ts`; absent = no limit and no state): a pool per vessel for its
  releases and securings. `startLashing` asks when the panel is ready (`maybeReleaseLashing`, `HatchReplaced`): a free team and
  an empty queue start it, else it queues. `HatchLashingReleased` and `HatchSecured` free the team, which starts the oldest task
  at the same time; only then are the cranes woken. Nothing else is logged: `delayS` stays the work itself, and the wait is the
  gap before it. Work of 0 s (and the instant quay) needs no team. A crane waits for a team while its panel
  (`hatchJob.panelId` for a release, `hatchWaitPanel` for a securing) is in the queue. The crane plan's estimates (`cranePlan`,
  `hatch-clear`) do not know the limit.
- **Laydown**: `laydownSites`: one site per lane-graph station, X = -15 + pitch x k + 5 + (pitch - 5)/2 (25 k with the
  default 25 m station spacing: between an up spine and the next down spine), id `LD@<x>`. `claimLaydown` takes the
  nearest site with room whose stack holds only panels of the same hatch (throws when none), sites inside the crane's
  `railReach` first (#365: a ULCV at 33 m put bay 0's panels at 75 m, below the 81 m STS104 can reach), then those clear of the neighbours (`workAroundNeighbours`, STS rail above). Z: landside of the last
  ground lane + `SHC_HALF_WIDTH_M` 2.45 + `LAYDOWN_CLEAR_M` 0.4, below the landside STS rail `STS_LAND_RAIL_Z` 33.48,
  else landside of the rail (only no-SHC scenarios with many lanes). `hatchLaydownProblems(config)` checks every site
  at the widest panel against ground lanes, rails and (with SHCs) lane-graph nodes, edges and zones;
  `createInitialState` throws on a problem, which with SHCs means more than 3 ground positions per STS: turn hatch
  covers off for those. With the ground lanes behind the landside rail (the presets, since 0.85.0) the panel lies midway between the rails (`laydownEdgeZ`).
- **KPIs** `kpiReport().hatch` (once a hatch move started): `moves`, `removes`, `replaces`, `stsTimeS`, `waitS`, per STS
  `{moves, timeS, waitS}`. Hatch moves are not in `sts.*.moves` or moves per hour; `lastMoveEndS` includes them.
- **Invariants** (tampered-snapshot tests in `tests/hatch.test.ts`): `hatch.no-removal-with-boxes-on-top`,
  `hatch.no-lift-before-lashing-release`, `hatch.no-hold-access-through-closed-hatch` (spreader below the hatch plane
  over a closed panel, from the planned end positions), `hatch.no-deck-load-on-missing-hatch`, `hatch.replace-own-hatch`,
  `hatch.laydown-stack-limit`, `hatch.no-departure-open`; `hatch.lashing-teams` in `tests/lashing-teams.test.ts`. Scoped checks read the panel in `subjects.equipment`.
- Fixtures `hatch-cover-cycle` (bay 0 has deck discharge, hold discharge, hold load, deck load) and
  `hatch-deck-only-no-open` (no hatch moves), `hatch-lashing-team` (#661). 3D panels, hull openings and the dev API: [../rendering-3d.md](../rendering-3d.md).

## Predictions published by the quay

`predictedGroundings` (read through `predictedReady`, `engine/predictions.ts`): per working crane, every planned drop
at its `groundAt` (`exact: true`), then the next `PREDICTED_UPCOMING` (2) discharge boxes of its packages at crane-free
time + `stsNominalCycle` per box + the class `hatch.cycleS` per hatch package in front (`exact: false`). Discharge only;
stops at the first load package. Pure read; ignores rail waits, SHC shortage and variation. Consumer:
[horizontal.md](horizontal.md) (pre-dispatch).

## Vessel status and countdown (engine data)

No dedicated engine state: the view (`modules/vesselStatus.ts`) is built from `VesselState` times (`arrivedAt`,
`berthAllocatedAt`, `berthedAt`, `workCompletedAt`, `departedAt`, status `scheduled | at-anchorage | mooring | berthed
| unmooring | departed`), the call's `arrivalS` (ETA), `quay.mooringS`, and `SimQuery.vesselFirstMoveS(vesselId)`
(`engine/query.ts`): earliest `kpis.perSts[sts].firstMoveStartS` over the vessel's packages, or the package start when
the crane's first move was for an earlier vessel. `collectVesselStatusInput` counts moves from the non-hatch work
packages (complete = all boxes; the active package = boxes minus its `workQueue`; before the split, the call's
planned boxes). `firstMoveS` ships to the scene model as a view field on the vessel `EntityStateChange`
(`worker/engineHost.ts`): no event, state field or golden depends on it. Phases, labels and popup:
[../browser-host.md](../browser-host.md).

## Subsystem modes (quay, berth, boom)

`config.subsystems.quay|berth` (overridden by `SimulationOptions.subsystems`, resolved by `resolveSubsystemModes` into
`SimState.subsystems`; validated by `validateSubsystemModes`; CLI `--subsystem quay=instant`):
- quay `instant`: every STS segment, lock, unlock, reposition, hatch handling and lashing delay is zero; same events.
  An instant crane can outrun its feeders, so extra `Sts*Waiting*` events appear. Rejected without STS cranes.
- quay `off`: no STS work; vessels berth and `VesselWorkComplete` fires at once; the load flow is inactive.
- berth `instant`: mooring and unmooring zero. berth `off`: no `berthAllocation` decision (first fit, anchorage if none)
  and instant mooring.
- boom `real` / `off` (no `instant`): see STS booms above.

## STS booms (`engine/subsystems/boom.ts`, subsystem mode `boom`, #298)

`config.subsystems.boom` is `'real' | 'off'` (default `off`, every existing fixture; CLI `--subsystem boom=real`).
`off` keeps every boom at the working angle: no boom segments, no gating, every log unchanged. `real` is used by the
TTI presets and the `boom-berthing` fixture.

- **Axis:** `boom`, an angle in degrees above horizontal, planned by `planSequence` like gantry, trolley and hoist and
  carried in the motion Delta (planned in `engine/subsystems/stsMotion.ts`, shared by quay, hatch and boom so neither
  `quay.ts` nor `boom.ts` imports the other's planner). `StsState.boomDeg` is the angle at the end of the planned boom
  motion (absent in mode off, where no boom move is ever planned; `planSequence` throws on one) and `boomUntil` when
  that motion ends. Code compares angles with the configured `stsBoom(config).workingDeg`, never with 0. The angle at a
  time comes from one helper, `engine/kinematics.ts#boomAngleAt` (invariant, inspector and scene model). A transition is a symmetric triangular profile that turns
  working to stowed in exactly `boomTransitionS` (`boomProfile`).
- **Config** (`StsKinematics`, defaults `DEFAULT_STS_BOOM`, read through `stsBoom(config)`): `boomTransitionS` 150 s
  each way [R] (BCT Poland 2024 example, not a TTI measurement), `boomWorkingDeg` 0 and `boomStowedDeg` 80 [A],
  `boomClearanceMarginM` 10 m [A].
- **Over a vessel** (`craneOverVessel`): the crane body (`stsMinSpacingM` long, centred on the gantry, over its rail
  reservation) overlaps the vessel's quay stretch widened by `boomClearanceMarginM` each side.
- **States:** boom **down** (working angle), **raising**, **up** (stowed), **lowering**; the crane's status is `boom`
  while it parks its spreader and turns its boom, so it is not asked to step aside and never gantries meanwhile.
- **When:** at t0 every crane is up; a crane assigned at t0 (a pre-filled working vessel) starts down. On
  `BerthAllocated` every crane over the vessel raises if down, and `VesselBerthed` fires at the later of mooring
  complete and all those booms up (`whenBoomsUp`). A free crane raises at once. A **busy** crane (working another
  vessel) is held (`StsState.boomHolds`): it finishes its current cycle, raises at its next `continueWork`, waits boom
  up, and lowers again once `VesselBerthed` (or `VesselDeparted`) releases it (`releaseBoomHolds`), then carries on
  with its own vessel. While a busy crane is held the vessel event waits in `VesselState.boomWait` and
  `checkBoomWaits` (run at every `StsBoomCompleted`) schedules it once every held boom is up. `continueWork` lowers a crane's boom just before its first move on a vessel
  (`StsBoomStarted` op `lower`, then work at `StsBoomCompleted`). On `StsWorkComplete` the crane, now idle, raises
  (idle cranes stay up until assigned). On `VesselWorkComplete` every crane over the vessel raises if down (busy
  ones held as above) and `VesselDeparted` fires `unmooringS` after the last of them is up (the vessel is `unmooring` from
  `VesselWorkComplete`).
- **Raise:** the spreader hoists to the crane's lift height and the trolley parks on its backreach
  (`stsParkPose`: landside rail Z + the class's `backreachM`, 18 m [A], so Z 51.48), then the boom turns. Passing a
  bridge or funnel parks the same way. Hoist and trolley never move while the boom is off the working angle (invariant
  `sts.boom-working`). Rail order, reservations and `stsMinSpacingM` ignore the boom angle.
- **Bridge and funnel (#302, #568):** each vessel class lists its `superstructures` (`VesselClassSpec`: kind, X range `fromM` to
  `toM` from the stern, `topM` above the quay; mirrored from the hull sidecars, cross-checked in
  `tests/vessel-hulls.test.ts`). The ULCV and the Neo-Panamax have their bridge forward and their funnel aft, each in a
  gap between two bays (`bayGaps`); `bayAftM` is the one source of bay positions. The smaller classes have one row of bays with
  the bridge behind it. `boomObstacles(ctx, stsId)` lists those on the quay that the crane's lowered boom does not clear:
  underside (`boomUndersideM`, 55.6 m [A] on a Malaccamax; per crane class since #303, 46.6 m on a Super Post-Panamax) below the
  top plus `boomSuperstructureClearanceM` (2 m [A]). So a Malaccamax raises for the ULCV's bridge (59.1 m) and
  funnel (56.0 m) and clears the Neo-Panamax (51.3 m, 48.2 m); a Super Post-Panamax raises for all four. The boom is
  taken as a line at the gantry position [A].
- **Passing one:** a gantry move of a work cycle or a hatch move with an obstacle on its path becomes (`passSuperstructure`,
  boom.ts): hoist to travel height, park the trolley, raise, gantry boom up, lower, then the rest, in one planned sequence.
  Otherwise the crane gantries boom down; it works between bridge and funnel without raising. A crane that comes with its
  boom up (first bay, or after a berthing neighbour) keeps it up when it stands over an obstacle or has one on its way to
  its next bay (`lowersLater`), and lowers there. A crane that steps aside past one raises first and stays boom up until its next
  work (`rail.ts#startReposition`). A hatch cover goes to a laydown bay on its own side of the obstacles when one has room, and
  never beside one (`claimLaydown`). Invariant `sts.boom-clear` checks it all.
- With `canGantryWithBoomRaised` false the move is not started: `StsGantryBlocked` (`{stsId, vesselId, targetX}`) reports it and the
  crane idles where it stands (the crane split is unchanged); such a crane does not step aside past an obstacle either.
- **In the crane plan (#568):** `EstimatorParams.boom` (per crane its obstacles and `passS`: raise, lower, trolley out and back)
  adds the time to the package behind the obstacle, in `estimateTimes` and the rail walk. The crane split does not avoid
  crossings. Fixture `boom-bridge` (ULCV: STS01 crosses the funnel, STS02 the bridge) and `tests/boom-bridge.test.ts`.
- **Seen from outside (#301):** the entity inspector shows the boom fact (state and angle at the view time, from the
  crane's boom segments; boom mode real only), STS productivity and the KPI report JSON have a `boom` bucket
  ([kpis-and-reports.md](../kpis-and-reports.md)), and bounds, picking and the sun shadow follow a raised boom
  ([rendering-3d.md](../rendering-3d.md)).
- **Limits:** the funnel of the three smaller classes is no obstacle of its own: it stands right behind the bridge, lower and past the
  last bay.

## Decision points used here

| Point | Asked when | Default | Built-ins |
|---|---|---|---|
| `berthAllocation` | head of the arrival queue, after arrival or a departure | `first-fit` | `best-fit` |
| `cranePlan` | head of the crane queue, after berthing or a crane release | `as-today` | `balanced-moves` (same plan), `equal-bays`, `hatch-clear` (#419) |
| `workPackageRelease` | assignment, package start and completion | `keep-k-ahead` | `just-in-time` |
| `stsGroundPosition` | per carried box (discharge), per load box (`direction: 'load'`, yard side) | `lowest-free-lane` | `highest-free-lane` |

Request and reply shapes, latency model: [../decision-points.md](../decision-points.md).

## Gotchas

- Changing any cycle rule, order or rail rule changes event order, so event-log hashes and goldens move. Prove with
  `pnpm run tt:golden` (drift per field), `pnpm run tt:diff` on before/after event logs for the first divergence, then
  `pnpm run tt:golden --update` only for an intended change (see
  [proving-changes.md](../proving-changes.md)). The tier sequence changes every run with a
  multi-stack bay section.
- The engine trusts a ground-position reply; it validates berth and split replies by throwing (the run fails).
- A stall (cranes waiting on each other) passes every invariant: the move count is the check
  (`tests/crane-split.test.ts`, 40 of 40 and 24 of 24). `tests/yielding-crane-packages.test.ts` guards that no crane
  starts a package and then waits for the rail on the 4-STS fixture.
- `wakeRail` runs on many events and loops over all cranes; cheap at TTI crane counts but O(cranes^2) per wake.
- `workBays`, `cellIsEmpty` and `createLoadOrders` scan `state.vesselSlots` linearly; fine per call, but avoid calling
  them per event.

## Optimisation levers

- **Throughput (moves/h)**: STS kinematics and `stsSafeHoistM` (every cycle hoists to 50 m twice); `twinLift`;
  `maxSts` and the crane split (bay ranges that keep cranes `stsMinSpacingM` apart avoid rail waits; `tt:sts` shows the
  `rail` and `reposition` shares, 17 % and 25 % at scale 0.5 with 8 cranes per #221); ground positions per STS
  (`ground` bucket = SHC shortage); `releaseAhead` (yard look-ahead); hatch `cycleS` and lashing times (`hatch` and
  `lashing` buckets); `mooringS` / `unmooringS` for turnaround.
- **Run speed**: quay mode `instant` (same events, zero durations) when the quay is not the subject; hatch off removes
  the hatch events and waits.
- **Measure**: `pnpm run tt:run --preset "TTI Algeciras, peak day" --until time:7200 --events /tmp/peak.jsonl`, then
  `pnpm run tt:sts /tmp/peak.jsonl --until 7200`; `pnpm run tt:profile <fixture> --until T`. Compare strategies with
  `--strategy cranePlan=equal-bays`, `--ordering as-today`.

## Crane classes (#303)

- Each `StsConfig` may carry `craneClass` (`'malaccamax'` default, or `'super-post-panamax'`) and optional
  `liftHeightM` / `outreachM` overrides. `STS_CRANE_CLASSES` (`scenario/types.ts`) holds the [V] numbers from
  `knowledge-base/dk_equipment__tti_algeciras_sts_cranes.md` section 1: Malaccamax 52 m lift above rail, 68 m outreach,
  25 rows; Super Post-Panamax 43 m, 65 m, 24 rows. `stsLimits(config, id)` (`engine/state.ts`) resolves a crane's
  class, lift height, outreach and boom underside (55.6 m / 46.6 m [A], the GLB hinge heights, both moved by a
  scenario-wide `boomUndersideM` override).
- **Hoist and trolley within the class:** the spreader travel height is `stsSafeHoist(config, id)` =
  `min(layout.stsSafeHoistM, liftHeightM)` (50 m layout default, so a 43 m crane travels at 43 m: shorter hoists,
  faster cycles). Invariant `sts.class-limits`: no hoist segment ends above the lift height, no trolley segment ends
  more than the outreach seaward of the waterside rail (`STS_WATER_RAIL_Z` = 3 m).
- **Crane split:** `stsCanWork(config, id, sizeClass)` (`subsystems/berth.ts`) is false when the top of a high-cube box
  in the vessel's top deck tier is above the lift height or the outer row is beyond the outreach. Such a crane gets
  `outOfReach: true` in the `cranePlan` request (the field is absent otherwise, so event logs of fleets that reach
  every vessel are unchanged); the built-in strategies skip it and never choose cranes on both sides of it, and
  `validateSplit` rejects a reply that assigns it. With the default vessel classes only the ULCV (top box 48.0 m) is
  out of reach of a 43 m crane; the Neo-Panamax top box is at 40.3 m.
- **TTI:** `TTI_STS_CLASSES` (`terminals/tti-algeciras/constants.ts`) makes STS101 to STS103 Super Post-Panamax in both
  TTI presets; every other terminal and fixture is Malaccamax. Tests: `tests/sts-classes.test.ts`.

