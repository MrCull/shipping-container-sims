# Landside: trucks, gate, roads and transfer stalls

Checked against ENGINE_VERSION 0.100.0

Read this when you change how external trucks arrive, pass the gate, choose and reach a transfer stall, hand boxes
to the landside ASC and leave, when you tune appointments, holding positions or stall strategies, or when you chase a
`landside.stranded-truck` or a gate that stops moving. The ASC side of the interchange, rehandles and the yard rules
are in [yard.md](yard.md). Terms (truck transaction, gate, transfer stall, holding position, overflow, turnaround,
stranded truck): [GLOSSARY.md](../../../../../GLOSSARY.md).

## Where the code is

| Concern | File#symbol |
|---|---|
| Arrivals, transactions, gate, admission, stalls, exit, KPI counters | `engine/subsystems/landside.ts#landsideReactors` |
| Road graph, gate lanes, stalls, holding spurs, access road, loop | `engine/landsideGraph.ts#buildLandsideGraph`, `#landsideGraphOf` |
| Appointment booking (pure) | `engine/appointments.ts#planAppointments`, `#appointmentCap` |
| Gate lane, stall and truck shuttle strategies | `engine/decisions/landsideStrategies.ts` |
| Trucks served beside the gate (`handover`): the shuttles' road, pads and truck places | `engine/landCarrierGraph.ts#landCarrierGraphOf`, `#handoverPlaces`, `#blockPadPlace` |
| Trucks served beside the gate: the shuttles' work and trips | `engine/subsystems/landCarriers.ts#landCarrierReactors` |
| Truck trip building, reservations | `engine/subsystems/shc.ts#TripBuilder`, `engine/reservations.ts` |
| Trips planned clear of each other, as trucks are drawn | `engine/truckClearance.ts#clearTruckStart`, `landside.ts#tripStart` |
| ASC interchange phases | `engine/subsystems/asc.ts` (`AscPickedFromTruck`, `AscDroppedAtStall`) |
| Rehandle room for picks | `engine/subsystems/rehandle.ts#rehandleRoomFor`, `#admittedPicksKeepRoom` |
| Stranded truck and deadline | `engine/invariants.ts` (`landside.stranded-truck`, `#invariantDeadline`) |
| Defaults | `scenario/builder.ts#DEFAULT_LANDSIDE`, `#DEFAULT_GATE`, `#DEFAULT_HOURLY_PROFILE` |

## Config and defaults

`config.landside` (`LandsideConfig`, builder `.landside({...})`, clock `.clockStart(s)`); subsystem mode `landside`
`real` | `instant` | `off`. A landside needs blocks with transfer stalls and an ASC (`engine/landsideGraph.ts#hasLandside`).

| Field | Default [A] | Meaning |
|---|---|---|
| `hourlyProfile` | `DEFAULT_HOURLY_PROFILE` (24 values, 3 at night, peaks 48 at 08:00 and 46 at 15:00) | trucks per clock hour |
| `mix` | dropExport 0.25, pickImport 0.3, dropEmpty 0.1, pickEmpty 0.1, dual 0.25 | transaction weights |
| `importDwell` | lognormal, median 3 days, sigma 0.6 | time before a stacked box may be collected |
| `exportWindow` | 1 to 5 days before ETA | when an export may be delivered |
| `exportsForLaterCalls` | absent (off); on in every preset | exports are for ships calling after the simulated day (#525), below |
| `gate` | 4 in, 4 out, 40 s in, 20 s out, variation 0 %, OOG lane | `DEFAULT_GATE` |
| `drive` | vMax 8 m/s, accel 1, decel 1.5 | truck motion |
| `scripted` | none | `[{atS, transaction}]` fixed arrivals |
| `gate.outAt` | `entrance` | `far-end`: trucks leave past the last block (below) |
| `truckRoad`, `gate.end`, `gate.distanceM` | `'straight'`, `'low-x'`, by the first block | #602, below |
| `appointments`, `holding`, `accessRoad`, `exitRoad` | absent | opt-in features below |
| `handover` | absent (trucks at the block ends); on in both presets of TTI today, off in 2028 | `{ kind: 'gate-area', places, carriers }`, [Trucks beside the gate](#trucks-beside-the-gate-landsidehandover-577) below; in the setup dialog |
| `stallReverse` | `{ setupM: 15, reverseSpeedMps: 2, alignPauseS: 10 }` (`DEFAULT_STALL_REVERSE`) | the reverse into a transfer stall, below; validated (`setup.check.stallReverse`: setupM above 0 and at most 100, speed above 0 and at most 10, pause 0 to 600), saved with the config save, not in the setup dialog |

The clock hour comes from `kpi.startTimeOfDayS` (`engine/kpi/clock.ts#kpiClockOf`), so the start time of day changes
truck counts and nothing else. TTI presets (`terminals/tti-algeciras/days.ts`): profile scaled by `truckScale`, gate
3 in / 3 out, `transferStallSelection: 'spread-drops'`; the peak day adds appointments and 6 holding positions, both
marked `unverified`.

## Landside road graph

`engine/landsideGraph.ts`, pure, cached per config object (`landsideGraphOf`; never mutate a config after creating a
simulation from it). Separate from the waterside lane graph: node and zone ids start `ls:` (stalls are
`<block>-TS<n>`). Every edge is axis-aligned.

```
  gate cluster (west)                         blocks (stalls at their landside end)
  in lanes | OOG | out lanes   kiosks at roadOutZ + 14, queue behind the in lanes
  RO westbound  <---------------------------------------------- loop   z = roadInZ + 8
  RI eastbound  ---H--H---+----------------+---+-------------->  at    z = laneZ + 8
                          +->+-------+--S--+   +->  next         the   z = laneZ = last stall z + 16.5 (manoeuvring lane, one per block)
                             | spur  |  one spur per stall       end
                            stall   stall     S = a stall's set-up point, setupM east of its junction

  the way in (#455):  --->+--------S   drive along the lane past the junction to S, pause alignPauseS,
                          |<-------+   back west to the junction, back down the spur (both legs marked reverse);
                          v            the way out: forwards, cab first, then east along the lane and back on to the road
```

- **Inbound road** `ls:RI@<x>`: one node per in lane, lane link, holding spur and the east end. **Outbound road** `ls:RO@<x>`.
  On both, sections longer than `OUT_ROAD_SECTION_M` 40 are cut into pieces, each its own conflict zone (`ls:SI@<x>`,
  `ls:SO@<x>.<k>`, #184): one 700 m zone capped exits near 37 trucks/h on the peak day.
- **Manoeuvring lanes** (`LandsideGraph.lanes`, since 0.82.0): one per block, one way east, 8 m off the inbound road
  (`LANE_TO_ROAD_M`). Nodes `ls:M@<x>` (kind `lane`: every stall junction and set-up point), section zones `ls:SM@<x>`, a link
  from the road 6 m west of the first stall (`ls:LI@<x>`) and one back 19 m east of the last (`ls:LO@<x>`). Neighbouring
  lanes overlap by 3 m at TTI, so their nodes join up; lane edges count double in routing (`LandsideEdge.costM`), so through
  traffic keeps to the road. Everything a truck does at a stall happens here, so trucks on the road drive past it.
- **Turnaround** `ls:LP1..4` (kind `loop`, every landside since 0.82.0; `teardropLoop` is gone): a half circle at
  `TRUCK_TURN_RADIUS_M` 12 past the outbound road, then back down on to it. One zone per leg (`ls:loop1..4`), so trucks follow
  each other round.
- **Corners:** trucks take every corner rolling at `cornerSpeedCap` (about 4.2 m/s, `TRUCK_CORNER`: 12 m, 1.5 m/s^2). They cut
  them, so the links and the turnaround have a larger zone clearance (`layout.clearanceM`, 13 m).
- **Gate:** lanes west to east: in lanes, the OOG lane (8 m, drawn, never routed), out lanes; lane width
  `GATE_LANE_W_M` 3.5, islands `GATE_ISLAND_W_M` 1.2. The cluster ends `GATE_WEST_GAP_M` 40 m west of the first block,
  more with holding. Queue slots (`queueSlotAt`) stand `QUEUE_PITCH_M` 21 m apart, the head `QUEUE_HEAD_DZ`
  11 m before the lanes, and none near the turn off an access road (`QUEUE_CORNER_M`).
- **Access road** (`accessRoad {z, fromX}`, TTI only, #146): trucks appear at `ls:AS`, drive north along it and turn
  into the terminal road at `ls:AJ` without stopping; a long queue backs up along the access road. `z` is the middle of the lane they
  drive in: at TTI the right-hand half of the road (`TTI_ACCESS_ROAD_Z`).
  Exits still despawn at the out lanes.
- **A way out at the far end** (`gate.outAt: 'far-end'`, TTI 2028, #601; `LandsideGraph.farExit`): the out lanes stand
  `FAR_EXIT_GAP_M` 12 m past the last manoeuvring lane and leave the inbound road towards +z. There is no outbound road (`gate.roadOutZ`
  is then `roadInZ`), no turnaround and no `ls:RO@` node, so every truck drives one way, past the blocks east of its own. The kiosks
  stay as far from the inbound road as with two roads. Without effect with `handover`, whose road ends at the truck places: the
  out lanes are then beside the in lanes again.
- **The gate at the other end** (`gate.end: 'high-x'`, London Gateway, #602): the graph is built as always, then mirrored in X
  (`mirrored`), so node ids keep the X they were built at. Trucks keep right, where they keep left on the road not mirrored; in Britain they keep left,
  which the start screen says. `LandsideGraph.dir` is -1; `gate.westX` stays the gate's
  end and `eastX` the far end, whichever is larger. `gate.distanceM` moves the gate away from the first block. Ask `dir`, never compare X.
- **Stepped truck road** (`truckRoad: 'stepped'`, #602): `LandsideGraph.stretches` holds one stretch per group of blocks, gate first,
  each with its own road and lane z; between two groups with enough room the road turns inland or back (`ls:SI<n>`, `ls:SO<n>`).
  `roadLine(graph, 'in' | 'out', fromX)` gives the corners for drawing. One stretch when absent, and nothing changes.
- **Exit road** (`exitRoad {z, toX}`, only with a far exit): behind those out lanes the trucks go on, south along `z` to `toX`
  (`ls:EX@<x>` where a lane joins, corner `ls:EC`), then landward and end at `ls:ED`, `EXIT_ROAD_GAP_M` 22 m before the middle of the access
  road, clear of the trucks that come in on it. Its zones `ls:SE@...` are at most `OUT_ROAD_SECTION_M` long. A visit still ends at `TruckGateOut`,
  so the length of this road is in no KPI. Absent, trucks vanish behind the gate.
  A yard made bigger in the settings moves the out lanes, not the road: `toX` moves on past the last out lane, and there is no
  exit road once the gate stands less than a turn (`TRUCK_TURN_RADIUS_M`) before it: trucks vanish behind the gate, short of the access road. Blocks so
  long that such a gate at the far end reaches the access road are an error (`setup.check.wayOut`, `landsideGraph.ts#wayOutFits`).
- **Tractors' lane and bays** (`LandsideGraph.track`, only with `rail.carriers` tractors, #600): `ls:T@<x>`, bays `ls:RL<n>`; [trains.md](trains.md#tractors-railcarriers-600).
- **Cassettes' lanes and stands** (`LandsideGraph.track` with `rail.gantries`, #602): `ls:YA@<x>`, `ls:YB@<x>`, stands `ls:RL<n>`, built by `cassetteYard.ts`; [trains.md](trains.md#gantries-and-cassettes-602).
- **Holding positions** (`holding.positions`): dead-end spurs `ls:H<n>` (zone `H<n>`) off the inbound road, all west
  of every stall spur (`HOLDING_PITCH_M` 5.5, the first `HOLDING_BLOCK_GAP_M` 18.5 west of the westmost block's centre line,
  clear of its ASC fence), so every stall stays reachable on the one-way road. A truck leaves
  one in reverse, out of the spur and 12 m back west along the road (`HoldingLayout.backOut`), then drives off east.
- **Transfer stalls** stand `STALL_PITCH_M` 4.5 m apart, centred across the block, so five of them fit between the legs of
  the ASC that serves them: the outer trucks, mirrors included, clear the legs by about 1.5 m (5.5 m before 0.76.0, where
  the legs went through them). The manoeuvring lane's centre
  line is `LANE_GAP_M` 16.5 m from the stall centres: a parked cab, 9.5 m ahead of the centre, stops 3.5 m short of the lane,
  and a truck can swing round at 12 m clear of the trucks beside. The inbound road is 8 m further out (24.5 m from the stalls;
  14.5 m before 0.82.0, 10 m before 0.77.0). The painted bay (`modules/equipmentDims.ts#TRUCK_BAY`) holds the whole truck.
  `tests/stall-reverse-in.test.ts` and `tests/truck-path.test.ts` pin the clearances.
- **Set-up points and the reverse-in** (#455, `stallReverse`): one lane node per stall `setupM` east of its junction, added
  also where it falls between or on other stalls' junctions. `stallReverse[<stall>]` holds `setupNode`, the edge pair the
  truck backs along (westbound along the lane to the junction, then the spur entry) and the nodes it backs through; the
  westbound edge is not in `out`, so no route uses it and the lane stays one way.
- Zone clearance `TRUCK_ZONE_CLEARANCE_M` 10. Routes: `landsideRoute` (throws "No landside route" when none exists).
- **Invariant `landside.segregation`:** trucks only on landside nodes and never in the waterside area (now and at every
  motion breakpoint); SHCs only on lane-graph nodes.

## Trucks beside the gate (`landside.handover`, #577)

With `handover` a truck never drives to a block. It reverses into a **truck place** beside the gate, shuttle carriers of their
own (`SHC101`, `SHC102`, ...) carry its boxes to and from **ground pads at the landside end** of the blocks, and the ASC works
those pads as it works the waterside ones. Absent, everything above and below about stalls holds unchanged.

```
  stacks      B01         B02         B03
  LP pads    ▯▯▯▯▯       ▯▯▯▯▯       ▯▯▯▯▯      `<block>-LP<n>`: under the landside ASC, where the stalls are otherwise
  <----------+++++-------+++++-------+++++--    northern lane, westbound     nodes `lc:W@<x>`, sections `lc:WS@<x>`
  >---+++++++++-----++++++-------------------   southern lane, eastbound     nodes `lc:E@<x>`, sections `lc:ES@<x>`
      truck places  parking of the shuttles     `TH1`.. : trailer towards the shuttles, cab towards the gate
  === the trucks' roads and the gate
```

- **Three road graphs that never touch:** the waterside lanes, the trucks' roads and the shuttles' road. A truck stands at the
  edge of the shuttles' road and never drives on it; a shuttle drives over the trailer and never past the places
  (`landside.carriers-on-own-road`).
- **The trucks' roads** (`landsideGraph.ts`) are short: every place has its own way in and out of the road past the gate, so a
  truck that reverses in does not stop the others. There is no turnaround loop and one manoeuvring lane, along the
  places. Holding positions still work (west of the places), as on the peak day.
- **`TransferStallState` of a place** has `blockId: 'TH'` (`HANDOVER_ID`); `transferStallSelection` still picks it, so the
  strategies see places of one group. `landside.stallReverse` applies to the reverse into a place.
- **Drop:** `TruckAtStall` makes a `LandJob` per drop leg; `landCarrierDispatch` picks shuttle, box and pad together;
  `LandCarrierPicked` ends the leg (custody `shc`); `LandCarrierDropped` puts the box on the pad and creates the stacking
  `AscJob` (`landPad: true`), which may start at `LandCarrierCleared`.
- **Pick:** the retrieval `AscJob` exists from `TruckArrived`, digging may start once the truck is through the gate
  (`rehandle.ts#digReady`), and the box comes out to a pad once the truck holds a place; then a `LandJob` of kind `pick`
  carries it to the truck. A dual gives its drop first: the pick waits until the trailer is empty and no shuttle is over it.
- **`fetchAhead`** (TTI presets, and every scenario the setup dialog moves to the gate): digging may start from `TruckArrived`, and the
  box comes out before the truck has a place while the block keeps `PADS_KEPT` 2 other pads free (`ascDispatch.ts#landPickReady`).
- **A truck leaves** when all its legs are done and the shuttle has driven clear of the place (`truckPlaceCleared`,
  `landside.trailer-stands-still`).
- **Room:** a drop is offered only pads of blocks with room for the box, counting boxes on their way there
  (`landsideRoomFor`, `incomingLandBoxes`). The rehandle room of a pick counts as promised once its truck holds a place or
  its digging has begun, not from the gate: promising it to every truck inside locked a nearly full yard.
- **Trips** are planned whole and reserve their road like an SHC's (`TripBuilder`). A free shuttle drives back to its parking
  spot (`LandCarrierReturning`, `LandCarrierParked`) and takes a new job as soon as it is free.
- **Numbers** in the TTI presets: 8 places and 5 of the 23 shuttles for trucks, both as published in 2022; [A] 8 shuttles on the peak
  day, which also takes at most 104 bookings an hour (`maxPerWindow` 52). Why: [reports/gate-handover-report.md](../reports/gate-handover-report.md).
- Tests: `tests/gate-handover.test.ts`; fixture `trucks-beside-the-gate`. A test about stalls at the blocks on a TTI preset
  takes `tests/blockEnds.ts#atBlockEnds`.

## Arrivals and transactions

- **Poisson** (default): `nextPoissonArrival` draws a piecewise-constant Poisson process over the hourly profile from
  the landside's own RNG stream (`LandsideState.rngState`, `landsideRandom`), so other subsystems' draws never
  change. Each `TruckArrivalDue` schedules the next. Scripted trucks are scheduled at `ScenarioStarted`.
- **The trucks of another run** (what-if studies only, #663): `sim.recordTrucks` writes down each arrival (`TruckDraw`), and
  `sim.followTrucks` sends the same trucks in another run from the same moment: time, errand and box. A box that is not there is
  replaced by one that no later truck of the list comes for; a `dual` without its import still brings its export.
- **Feasibility** (`feasibleKinds`): `pickImport` / `pickEmpty` need a box in its own slot with `pickupReadyAt <= now`,
  no `truckClaim`, not `allocatedTo` a package (`eligiblePickups`); `dropExport` needs an export vessel
  (`exportVessels`) or `exportsForLaterCalls`; `dual` = both; `dropEmpty` is always possible. The mix is restricted to feasible kinds; nothing
  feasible (or an infeasible scripted or booked kind) falls back to `dropEmpty` (`TruckArrived.fallback`, KPI
  `fallbacks`).
- **`pickupReadyAt`:** set at `AscStacked` (not a rehandle) to `now + sampleDwell(importDwell)` for a discharged box
  with no onward vessel and for a truck-delivered empty; pre-filled imports and pool boxes get it at start. The same
  dwell distribution serves imports and empties.
- **Legs** (`makeLegs`): a pick claims a random eligible box (`truckClaim`). A drop export picks a vessel weighted by
  its remaining exports, then either takes a booked undelivered box (empty or warm-up start, last in load sequence
  first) or creates a new box (ISO id from serial 500000, custody `truck`, props drawn) and books it to a new `load`
  slot of the vessel (`bookExtraExport`, cell from `scenario/bayPlan.ts#extraLoadCell`, the one load-booking function `bookLoadCell`, #429: under `grouped` on top of a band of the box's own profile, else its bottom-up cell, #432; leg `slotId`; the vessel must
  be `scheduled` with room). A drop empty creates a box with `vesselId 'POOL'`. Reefers are drawn by id hash.
- **Export windows:** legacy and pre-filled starts accept vessels `scheduled` inside `[minBeforeEtaS, maxBeforeEtaS]`
  before ETA with `load > 0` and a free cell. Empty and warm-up starts accept any not-departed vessel with undelivered
  bookings whose window has opened, also after arrival (its load waits for them).
- **Exports for later calls** (`exportsForLaterCalls`, #525): the ships of a preset all arrive within hours, long after
  their exports were due, so trucks bring exports for ships of the days after. The box is stored like a pre-filled export
  (`vesselId 'POOL'`, direction `EXPORT`, outbound vessel unknown, never collectable); its leg has no `vesselId` or
  `slotId`, and the loads of the run's ships stay as planned. With an empty or warm-up start the bookings of the run's
  ships still come first.
- `announcePicks` creates each pick's retrieval `AscJob` at `TruckArrived`, so the block it belongs to is fixed then
  and rehandles may start (once the truck holds a stall, see [yard.md](yard.md#rehandles)).

### Appointments (`landside.appointments`, TT-R15)

Replaces the Poisson process with booked windows; absent keeps every older golden. At `ScenarioStarted`
`planAppointments` books every window of the horizon (`horizonS`, default `simDurationS` plus warm-up, else 24 h):
demand = profile rate at the window's clock hour x window x product of overlapping `bunching` factors, rounded with
one draw; booked = min(demand, cap); each booking gets a uniform arrival in its window and a transaction from `mix`.
`appointmentCap` = min(gate `inLanes x windowS / inProcessingS`, stalls `x windowS / stallServiceS`, `maxPerWindow`);
`windowS` default `DEFAULT_APPOINTMENT_WINDOW_S` 1800, `stallServiceS` default `DEFAULT_STALL_SERVICE_S` 300 [A].
**A full window** (`moveWithinS`, the peak day 4 h [A]): the truck gets the nearest window with room within that reach, the later of two
as near, and keeps the first in `askedWindow` (KPI `appointments.moved`); those who asked for a window have it first. Absent = rejected.
**Swap while booking** (`swapImpossibleJobs`, #525): in arrival order, a booking whose job cannot be done at its time gets
another job of the mix that can, and keeps the first in `askedFor` (KPI `appointments.swapped`). `jobSupply` says what will
be there: boxes in the yard from `pickupReadyAt`, boxes still aboard from an expected time (berth on arrival, 25 moves per
crane hour, median dwell), export windows, less the boxes earlier bookings take and the empties vessels load. If no job of
the mix is possible the booking keeps its job.
Rejected demand is counted, never booked. Booked kinds are forced like scripted ones (infeasible on arrival falls back, the last resort: no truck in the first 4 h of the peak day).
`TruckArrivalDue`/`TruckArrived` carry `appointmentId`. Not modelled: ANPR.

**Drivers who stray** (`maxEarlyS`, `maxLateS`, `noShowProbability`, #658, all 0 by default, [A] made-up numbers): once the plan is fixed,
`attendancePlan` draws from a stream of its own (`streamSeedState(seed, 'attendance')`) for every booking, in booking order, first whether the
driver stays away and then a whole number of seconds from `-maxEarlyS` to `maxLateS`. Both are always drawn, so another no-show chance moves nobody
else's time. The truck comes at the planned time plus that offset, never before 0. For a driver who stays away no event is scheduled and nothing is
kept back. The plan (ids, windows, jobs, `arriveAtS`) is the same whatever the three are; with all three at 0 so is the whole event log.

- The state holds only what the gate has seen: `Appointment.arrivedAtS` and `gateStartedAtS`, and `AppointmentBook.maxLateS` as the mark that
  drivers stray. Who will stay away is nowhere but in the missing event.
- `attendanceOf` goes by the arrival against the booked window `[start, end)`: `early`, `onTime`, `late`. Not there yet is `pending`, and `noShow`
  from `end + maxLateS`. The five add up to the bookings at any time (KPI `appointments.attendance`, whole run, warm-up included).
- The queue is counted apart: `queueMissed` = came before the window ended, gate start at or after it; `queueOverrun` = the same, still waiting.
- `TruckArrived.windowIndex` and `TruckState.appointment` carry the booked window, which the `delayed` counter then goes by (also in
  `engine/kpi/collector.ts`). Without straying drivers the window is the one the truck came in, and neither is sent.
- Refused with an `empty` or `warmup` yard start (`setup.check.attendanceStart`): there the trucks bring the boxes the ships wait for.
- A late truck may find its job no longer possible and brings an empty, like any other (`fallbacks`).

## Truck turn

```
TruckArrivalDue -> TruckArrived (queue, FIFO) -> [admission with holding] -> gateLaneAssignment
  -> TruckGateStarted -> TruckGateIn (kiosk processing) -> transferStallSelection (or reserved at admission)
  -> TruckStallAssigned (trip planned, zones reserved) -> TruckRoutingToStall (frees the lane / holding spot)
  -> TruckReversingIntoStall (at the set-up point: pause, then back in) -> TruckAtStall
  -> ASC interchange (AscPickedFromTruck / AscDroppedAtStall) -> TruckInterchangeDone
  -> TruckRoutingToExit (drive out forwards, frees the stall) -> TruckGateOut -> TruckDeparted
with holding: TruckGateIn -> TruckRoutingToHolding -> TruckAtHolding -> (stall decision) -> TruckStallAssigned ...
```

With `handover` the middle reads: `TruckAtStall` -> `LandCarrierAssigned` -> `LandCarrierLocking` -> `LandCarrierPicked` ->
`LandCarrierLowering` -> `LandCarrierDropped` -> `LandCarrierCleared` -> `TruckInterchangeDone`, once per box.

Statuses: `queued in-lane waiting-for-stall routing-to-holding holding routing-to-stall at-stall being-served
routing-to-exit`; tractors of the rail terminal also `routing-to-track at-track`, cassettes `waiting-for-tractor` before each way. Trips use `TripBuilder` and `reservations.ts` like SHCs.

- **Gate** (`pumpGate`): when an in lane is free and no lane decision is pending, the head of the queue is offered to
  `gateLaneAssignment` (v1; strategies `lowest-free-lane` default, `least-used-lane`). A stale reply (head changed)
  re-pumps. Processing time `inProcessingS`, varied by `processingVariationPct` (landside RNG). Queued trucks move up
  slot by slot (`planQueueMoves`).
- **Distance in the queue** (`engine/gateQueue.ts`, #614): no zones, for the queue is one file. A drive (`arrivalDrive`, `moveUpDrive`) starts as
  soon as the truck stays `QUEUE_GAP_M` 20 m behind the drives planned for the truck in front, and for those on their way to a lane, all the
  way, measured along the curves trucks are drawn on. A truck that turns up right behind another appears that far behind it. A lane may be
  given while the truck still drives up: `TruckState.motion` then holds both drives. Test: `tests/gate-queue.test.ts`, on the trucks as drawn.
- **Distance past the gate** (`engine/truckClearance.ts`, #622): zones go by a truck's centre, so they miss the cab that sticks out past a set-up point and the
  trailer that swings round a corner. Every trip from a kiosk, holding position, stall or tractor bay, and of a tractor on its way to a cassette (`tripStart`), is therefore compared, trailer and tractor as
  drawn (`engine/truckPath.ts`), with all trips already planned, and starts later until it stays `TRUCK_GAP_M` 0.3 m clear of each and its zones are free too. It
  waits where it stands. A truck that stands with no trip planned is not compared, since waiting would not move it, so every trip gets a start. Skipped in instant
  mode. Test: `tests/truck-clearance.test.ts`.
- **Without holding:** after `TruckGateIn` the truck waits at its kiosk (`waiting-for-stall`) and **holds its gate
  lane** until it drives to a stall; `TruckWaitingForStall` marks a wait with no free stall at all. `pumpStalls` serves
  `stallWaiting` in order but skips a truck with no free legal stall, so a truck whose block is full does not hold up
  the others.
- **Reverse in** (`reverseIntoStall`, #455, always on): from the kiosk or a holding position (reversing out of its
  spur) the truck turns off the road into its block's manoeuvring lane, drives past its junction to the set-up point and
  raises `TruckReversingIntoStall` there (the start of the manoeuvre; no status change). It pauses `alignPauseS`, then backs in
  at `reverseSpeedMps` (accel and decel of `drive`): west along the lane to the junction, then down the spur, both legs marked
  `reverse`. From reaching its junction it holds the lane's sections and nodes out to the set-up point until its cab is off the
  lane (`ROAD_HALF_WIDTH_M` 3.5 + `TRUCK_FRONT_M` 9.5 into the spur), and its own stall zone until it is in
  (`TripBuilder.hold`), never a neighbouring stall. It holds no zone of the inbound road while it reverses, so only trucks for
  the same block wait for it, and with blocks 31 m apart (TTI) those of the next block, whose first stalls lie beside the set-up points (before 0.82.0 a reverse shut the road, which capped the whole landside on the peak day). Instant mode: the pause and the legs take no
  time, the events keep their order. No new KPI: turn time, internal drive time and road use take the extra time
  (about 22 s of internal drive per truck at the defaults). Invariant `landside.stall-reverse-in`: every drive leg
  ending at a stall node is marked reverse and none starting at one is.
- **Blocks close together (#563):** at 31 m the manoeuvring lanes of neighbours overlap, and a neighbour's link to or from the road can lie beside
  a stall. So the way in goes to the stall's own junction first, then on to the set-up point, and the way out follows the lane for `LANE_OUT_M`
  19 m before it may turn off (`landsideGraph.ts#firstMetres`). The shortest way cut through the stall next door (`tests/truck-path.test.ts`).
- **Exit** (`planExit`): every out lane is planned (forwards out of the stall, roads, out kiosk `outProcessingS`, lane end) and the
  one with the earliest start wins. The stall is freed at `TruckRoutingToExit`. Picked boxes leave with custody
  `external` at `TruckDeparted`; `lastDepartureByLane` is stamped for the exit-wait check.

### Stall admission and holding (`landside.holding`, TT-R16)

`HoldingConfig {positions, overflow: 'wait-outside', unverified}`. With it, `admit` runs for the queue head before a
lane is asked: (1) a free legal stall exists: `transferStallSelection` picks it and it is **reserved before the truck
is sent** (`TruckStallReserved`; trip planned at `TruckGateIn`); (2) else a free holding position is reserved
(`TruckHoldingAssigned`); (3) else **overflow**: the truck stays outside (`TruckHeldOutside`, once per truck). The head
blocks those behind it while it waits, except for the bypass below. While a stall decision is open the gate admits
nobody. Holding trucks join `stallWaiting` and are served first (`pumpStalls` runs before `pumpGate`); distances are
measured from the truck's own node. A stall or holding position is freed when the truck starts driving out of it.
Invariants: `landside.stall-exclusive`, `landside.waiting-off-road`, `landside.leaves-complete`.

**Head-of-line bypass** (`bypassBlockedHead`, holding on only, #184, #208): when the head holds nothing, cannot use any
free stall, and is drop-only, or no holding position is free, or no stall of any occupancy could take it, queued trucks
with a pick leg and a free legal stall are promoted to the front in queue order, at most one per free stall of their
block and one lane in all. A promoted truck is admitted at once but asks for a lane only when it physically stands at
the head (`gateQueue.ts#restAt`; `TruckReachedGateHead` wakes it; `TruckState.promoted`, `headWakeAt`). Otherwise first come,
first served.
A promoted truck drives past the others in a file of its own on their left (`PASSING_FILE_M`), one at a time, and the others keep their slots; before
0.97.0 it changed places with them on the same road.

### Stall legality

`stallLegal(ctx, truck, blockId, room)` filters every stall offer (gate admission, `pumpStalls`, the decision request,
the bypass). The request lists only legal stalls; a reply outside the truck's pick block throws.

- **Truck with a pick:** only the block its retrieval job was made for (`legalBlocks`, #183: the custody at stall time
  could be an ASC and leave every stall legal). A pick-only truck with open legs also needs `rehandleRoomFor` (its
  blockers fit under the stacking rules, together with the blockers of every pick whose truck holds a stall in the
  block) and `admittedPicksKeepRoom` (each admitted pick still fits with this truck counted). Queued or holding trucks
  promise nothing. Dual transactions skip the room clause (their own drop is the issue; their pick frees room).
- **Drop-only truck:** every drop must fit: `legalCells > 0` = `engine/subsystems/shc.ts#blockRoom > 0` (free cells minus pending stacking
  jobs minus `BLOCK_FREE_RESERVE` 10 %) and at least one `candidateSlots` slot on the `withoutPendingPickups` view with
  the yard reserve (a 40 ft box needs two bays free in one row). Memoised per decision by `roomReader`. Then
  `min(blockRoom, legalCells) - committedDropCells >= dropCells`: drops of other trucks holding a stall of the block but
  not yet in it come off the room first (#184). `legalCells` counts only cells this box may use: free cells in reserved
  stacks are no room, and counting them stranded trucks at a nearly full block (`tests/shc-block-full-reask.test.ts`).
- **Drop reroute** (#184): a drop-only truck at its stall whose every drop got `full` with no ASC started is listed in
  `LandsideState.fullDrops` (`dropMetFull`). `pumpStalls` offers it free legal stalls of another block **further east**
  only (`reachableStall`: the inbound road is one way). On the reply its drop jobs are deleted, the old stall freed, the
  new one reserved and the trip planned from the old stall. A truck in the last blocks has nowhere to go and waits for a
  lift (`reopenFullJobs`).
- **Room appeared** (`stallRoomAppeared`, called from `AscRetrieved`): re-runs `pumpStalls` and, with holding, the gate.

### `transferStallSelection` strategies (`landsideStrategies.ts`)

Request: truck, transaction, legs (`blockId` of a pick box), legal `stalls` (`occupiedBy`, `distanceM` road distance
from the truck's node), `blockLoad` (stall holders plus waiters per block), `blockFill` (cells used / cells).

| Strategy | Rule |
|---|---|
| `nearest-to-box` (default) | free stall of the pick block, else any free stall; nearest the gate, then id |
| `spread-drops` (TTI) | picks as `nearest-to-box`; drop-only: lowest `distanceM + SPREAD_FILL_M 6000 x fill + SPREAD_TRUCK_M 60 x load` |
| `least-loaded-block` | free stall in the block with the lowest `blockLoad`, then nearest |

`spread-drops` exists because nearest-the-gate drops filled B01 to B04 to 90 % while far blocks stood near 77 % (#188).

## Interchange with the ASC

- **Drop:** at `TruckAtStall`, `startInterchange` creates a stacking `AscJob` with `stallId/truckId` per drop leg
  (`allocation: 'waiting'`); its `yardAllocation` request has `stallId` and the stall as origin. ASC events
  `AscRoutingToTruck -> AscPositioningAtTruck -> AscLocking -> AscPickedFromTruck -> AscRoutingToSlot ... AscStacked`.
- **Pick:** the retrieval job exists from arrival; it can start when the truck stands with a free chassis and every
  drop leg done (`truckReadyForPick`) and the box is on top. Events end `AscRoutingToStall -> AscPositioningAtStall ->
  AscUnlocking -> AscDroppedAtStall` (throws if the truck is not at its stall).
- `ascDispatch` jobs at a stall are `kind: 'transfer'`; `waterside-first` gives them to the landside ASC. Stacks
  holding a box a truck is coming for read full to `yardAllocation`; stall-holding trucks' stacks are never rehandle
  targets.
- `legDone` marks each leg; the stall wait ends at the first `AscJobAssigned.departAt`; `TruckInterchangeDone` when
  all legs are done, then `planExit`.

### ASC pre-retrieval

Strategy `pre-retrieval` of `ascDispatch` (opt-in, `preRetrievalOn`; TT-R17). A pick may start before the truck
arrives when `earlyPickReady`: stall reserved and trip planned, truck within `PRE_RETRIEVAL_MAX_LEAD_S` 150 s [A] of
`TruckAtStall`, empty chassis, no drop leg (dual never qualifies), box on top, no rehandle open. Early picks are the
lowest priority and only for an idle ASC; even a one-ASC block asks the decision for them. The ASC hovers over the
stall (`AscTrip.wait`, also in instant mode) until the truck's planned arrival. `AscJobAssigned.early`; service then
starts at `TruckAtStall` with zero stall wait. Fixture `asc-pre-retrieval`: mean stall service about 50 s against 80 s.
The fetch starts only when the trip is planned at gate-in, so it saves roughly the kiosk-to-stall drive.

## Stuck trucks at the transfer points

A truck at its stall with its box on the chassis must never wait on nothing (#175).

- **Retry:** a stacking job answered `full` returns to `waiting` and a `rehandle: 'full'` retrieval to `required` on
  every `AscRetrieved` in the block (`engine/subsystems/ascStorage.ts#reopenFullJobs`), then `maybeDispatchAsc`. No event is added: the
  retry shows as the next `DecisionRequested` for the box. `allocationFailures` counts each refused retry.
- **Stall choice:** drop-only trucks only get stalls of blocks that take every box (above); picks keep their block.
- **Invariant `landside.stranded-truck`** (reads `time`): a truck `at-stall` or `being-served` for more than
  `STALL_STRAND_LIMIT_S` 1800 s [A] while no ASC of its block works and no open job of the block can start
  (`jobCanStart`: not allocation `full`, not `rehandle: 'full'`, not a pick held by its own drop). A truck whose legs
  are all done is checked for its **exit-slot wait** instead, measured from the later of `interchangeDoneAt` and the
  last departure through its own out lane (`lastDepartureByLane`): a moving lane is a queue, a blocked slot is
  reported although other lanes move. Checked at its deadline too (`invariantDeadline`), and the closing sweep of a
  duration-ended run moves the clock to the end first.
- **A dual's drop may use the yard reserve** (#615): the truck can go to no other block and gets its box only once its trailer is empty, so with
  no other legal slot its `yardAllocation` request leaves the reserved stacks out (`ascStorage.ts#requestAllocation`). It was a 20 ft reefer that
  got stuck: a block may have places for it only beside its racks, and those that were free were reserved.
- **Not covered:** a dual transaction's drop has no room filter (filtering would deadlock the gate); a drop refused for
  geometry while cells are loose, the reserve included, waits for a retrieval in its block and is reported if none comes.

Proof: `tests/stranded-trucks.test.ts`, `tests/pick-admission.test.ts`, `tests/exit-road-pipeline.test.ts`,
`tests/yard-no-progress.test.ts`; full-block yard rule in `tests/asc-yard-rules.test.ts`.

## KPIs

`kpiReport().landside` (`engine/kpis.ts#LandsideKpiReport`), counters in `state.kpis.landside`
(`LandsideKpiCounters`, updated in the handlers; `driveStep` and `touchHolding` keep the time integrals, closed at
report time so a mid-run report is exact):

| Field | Definition |
|---|---|
| `trucksIn`, `trucksOut`, `trucksInside`, `gateQueue`, `gateQueueMax` | counts |
| `gateWaitS` | arrival to lane assigned |
| `gateProcessingS` | in-kiosk processing |
| `stallAllocWaitS` | gate-in to stall assigned |
| `internalDriveS` | inbound driving only (kiosk to holding, holding to stall, or kiosk to stall), incl. waits for a zone while moving |
| `stallWaitS` | at the stall until the first ASC job departs |
| `serviceS` | at the stall to interchange done, mean |
| `turnTimeS` | gate-in to gate-out |
| `totalTurnaroundS` | `TruckArrived` to `TruckGateOut` (includes waits outside and in holding) |
| `road {meanTrucks, maxTrucks}` | trucks driving on internal roads, time-weighted (no capacity, not a %) |
| `transactions`, `boxesDropped`, `boxesPicked`, `fallbacks` | counts |
| `appointments {windowS, capPerWindow, windows, booked, rejected, moved?, maxBookedPerWindow, delayed, attendance?}` | with appointments; delayed = gate start after its window ended; attendance only where drivers stray (#658) |
| `holding {positions, admittedToStall, admittedToHolding, heldOutside, inUse, maxInUse, waitS, utilisationPct}` | with holding |

Series (dashboard group Landside): `landside.trucks-in`, `trucks-out`, `gate-queue`, `gate-wait-s`,
`gate-processing-s`, `internal-drive-s`, `stall-wait-s`, `truck-turn-s`, `total-turnaround-s`, `road-trucks`,
`holding-utilisation-pct`, `appointments-delayed`. CLI summary prints a `Landside:` block and a `Truck turnaround`
headline (`HeadlineKpis.truckTurnaroundS`). Details: [kpis-and-reports.md](../kpis-and-reports.md). A warm-up start
zeroes `state.kpis.landside` with the other KPIs at `WarmUpEnded` (see [yard.md](yard.md#empty-and-warm-up)).

## Fixtures

`dual-truck-transaction`, `truck-gate-queue`, `landside-morning-peak`, `truck-attendance`, `truck-appointment-windows` (2 stalls, cap 12,
36 booked, 12 rejected), `truck-holding-overflow` (2 stalls, 2 holding positions, 10 trucks 5 s apart),
`asc-pre-retrieval`. Tests: `tests/landside.test.ts`, `truck-appointments`, `truck-holding`, `truck-turnaround`,
`truck-exports-booked`, `spread-drops-stall`, `tti-road`. Browser rendering and `__tt` camera targets for trucks,
gate and stalls: [browser-host.md](../browser-host.md), [rendering-3d.md](../rendering-3d.md).

## Known gaps

- "Small automated" has no stock of empties at the start, so `pickEmpty` is not possible until a delivered or discharged
  empty has stood its dwell; it has no bookings, so its trucks draw another job.
- On a full peak day more trucks ask for an import than the yard holds, so evening bookings are swapped, mostly for exports.

- No setup-dialog fields for the landside (use fixtures or `config.landside`).
- A truck always drives to its holding position even if a stall frees on the way; a truck declined by the stall
  decision (`stallId: null`) at admission waits for the next gate event; no priority between holding trucks and new
  arrivals beyond holding first.
- Room checks are not reservations: other trucks' rehandles can take the room between admission and arrival.
- A heavy truck load (about 20 trucks/h) on a small yard stalls retrievals: rehandles behind truck-claimed boxes.
- The default yard strategy piles imports near the waterside end, where the landside ASC cannot reach while the
  waterside ASC works pads, so pickups wait (`landside-morning-peak`).

## Optimisation levers and gotchas

- **Throughput:** gate lanes and `inProcessingS` cap admission; stalls per block (at most 5) cap interchange;
  `spread-drops` balances block fill; holding positions plus the bypass keep a blocked head from idling other blocks;
  `pre-retrieval` cuts stall service; outbound road sectioning (`OUT_ROAD_SECTION_M`) sets the exit rate (one long
  zone held 96 s per truck took turnaround from 1,350 s to 780 s once cut). See
  [terminal-throughput.md](../optimising/terminal-throughput.md).
- **Keep manoeuvres off the inbound road.** Every truck, in or out, uses that one road, and a trip starts only when its whole
  way is clear, so each second the road is shut moves mean peak-day turnaround by minutes. Reversing from the manoeuvring
  lanes (0.82.0) took the first 4 h from 58 to 19 minutes; the ASCs that serve the stalls are now the longer wait:
  [throughput-and-speed-report.md](../reports/throughput-and-speed-report.md).
- **Run speed:** `eligiblePickups` / `hasEligiblePickups` scan every yard slot on each arrival; `roadDistance` is
  cached per graph; `roomReader` memoises `legalCells` per decision; `stallLegal` for picks runs `rehandleRoomFor`
  over every admitted pick of the block.
- **Determinism:** landside draws use only `LandsideState.rngState`; the draw in `drawTransaction` is always taken so a
  mix with no feasible kind does not shift the stream. Changing the graph (zones, sections) or admission rules moves
  the landside goldens' event-log hashes; KPI-only changes move only their `kpis` fields. Prove with
  [terminal-twin-AGENTS.md](../../terminal-twin-AGENTS.md#how-to-prove-a-change-works).
- A truck at a stall whose transfers are done waits for its exit reservation, which on a busy road can be long; that
  is reported only when its own out lane stops moving for 1800 s.
- Gate deadlock shapes seen at realistic volume (drop-only head with no room, holding positions full of picks for one
  hot block, finished trucks unable to exit): [realistic-volume-reports.md](../reports/realistic-volume-reports.md).
