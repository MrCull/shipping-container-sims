# Trains

Checked against ENGINE_VERSION 0.99.0. Scope: container trains beside the terminal (#564, `config.rail`). Code:
`engine/subsystems/trains.ts` (the train's day, the reach stackers), `engine/railLayout.ts` (track, row, wagons),
`engine/trainPlan.ts` (which box fits where), `engine/landCarrierGraph.ts` (the road to the row),
`engine/subsystems/landCarriers.ts` (the shuttles). Real operations and sources: `knowledge-base/dk_ops__rail_container_trains.md`.

Who runs the boxes between the yard and the track is `rail.carriers`:

| `carriers` | Needs | How |
|---|---|---|
| absent or `{ kind: 'shuttles' }` | `landside.handover` ([landside.md](landside.md)) | the shuttles that serve the trucks also run the train's boxes, over a row of ground places. Most of this page |
| `{ kind: 'tractors', count }` (#600) | trucks at the block ends and `gate.outAt: 'far-end'` | terminal tractors with a trailer: [Tractors](#tractors-railcarriers-600) |
| `{ kind: 'cassettes', count, tractors }` (#602) | trucks at the block ends and `rail.gantries` | tractors that set the boxes down on cassettes, under rail gantries over several tracks: [Gantries and cassettes](#gantries-and-cassettes-602) |

Without `rail` nothing changes: no state, no events, no draws.

## The way of a box

```
block <-> landside pad <-> shuttle <-> row beside the track <-> reach stacker <-> wagon
        ASC                                                RL1 to RL<n>
```

The **row** is a line of ground places between the shuttles' road and the track. Nobody waits for anybody else's machine there:
shuttles bring booked boxes hours before the train comes, and a stacker sets a box down whether a shuttle is near or not.

## A train's day

| Event | When | What happens |
|---|---|---|
| `ScenarioStarted` | t = 0 | the boxes each train brings are created on their wagon places (from its list); imports are booked on the trains (`props.outbound = { kind: 'rail', id }`), so no truck collects them |
| `TrainListClosed` | `listClosesS` before arrival | `trainLoadPlan` gives the booked boxes wagon places; a box left out moves on (`TrainBoxMoved`); boxes are called to the row |
| `TrainApproaching` | so that it stands at its arrival time | the train rolls in; the next train waits for the track |
| `TrainArrived` | | `placingS`: placed and checked. A train that waited for the track keeps its working time |
| `TrainWorkStarted` | | the stackers lift |
| `TrainLoadingClosed` | 30 min before the checks must start | booked boxes not called yet take the next train, else a truck |
| `TrainWorkDone` | last lift | `checksS`: wagons, locks and brakes |
| `TrainReady` | | `lateS` against `deadlineS` = departure less `readyS` |
| `TrainLeaving`, `TrainDeparted` | departure, or when ready | boxes go to custody `external`; the track is free |

Each lift: `StackerAssigned`, `StackerPicked`, `StackerSetDown`, `StackerReady`.

## Which boxes are booked

`bookOutgoing` books `boxesOut` imports on every train at the start, never more than fit on it (`placeOnTrain`):

- up to half of them [A] on ships that arrive at least 20 h [A] before the list closes, so that they are ashore in time;
  40 h for a ship that finds no berth beside the ships before it (`importsAshoreS`);
- the rest from the yard. With the `grouped` yard strategy whole tops of import stacks, so a train's boxes stand together as they
  would have been put there; with another strategy any import.

`grouped` also decks an import from a ship with the other boxes of its train (`yardGroupKey`). Measured: `docs/reports/trains-report.md`.

## Rules

- **Calling boxes** (`callBoxes`): per section in loading order, and only with a place in the row kept for the box
  (`rowPlaceId`, `claimedBy` the train). While boxes are still to come off a train, booked boxes take at most 65 % of a
  section's places, so the two directions cannot lock each other out.
- **Digging out:** the call makes a retrieval `AscJob` with `landPad` and `trainId` and no `truckId`. It is dug out like an
  export, comes out after the trucks' boxes and never takes the last free landside pad of a block.
- **Shuttles:** a train's box is a `LandJob` with `truckId: null` and `trainId`. `nearest-job` puts it 400 m behind a truck's
  (`TRAIN_M`), and 400 m before it once the train has less than 30 min to spare (`trainSpareS`). `smooth-train-priority` (#655) goes from one
  to the other in a straight line between 40 and 20 min.
- **No shuttle rests in the row,** which is a way through: after setting a box down it drives on to its parking spot.
- **Reach stackers** have a section each: equal parts of the row and the wagons beside it. Near a border only one works at a
  time (zone `rs:B<n>`). A lift reserves the row place's zone while the arm is out, so no shuttle drives under it.
- **Lift time:** 3600 / `liftsPerHour`, of which 45 s is driving. A top box adds `connectorS`.
- **Order of lifts:** the nearest box; a box for the train first when the row is filling up. A top box comes off before what is
  under it and goes on after it. On a well wagon all boxes come off before one goes on.

## Tractors (`rail.carriers`, #600)

```
block <-> trailer in a truck stall <-> tractor <-> its bay beside the track <-> reach stacker <-> wagon
     ASC                                             RL1 to RL<n>
```

- **A tractor is a `TruckState`** (`TT1` up, `landsideGraph.ts#isRailTractorId`) with `tractor: { bayId, section, box, trips }`. It never leaves, so the
  stalls, the ASC's jobs, custody, drawing and picking are those of a truck. It is in no truck figure, and a box on it is still in the terminal
  (`transit.ts#isTerminalCustody`).
- **Trip** (`landside.ts#sendTractor`, `#planTrackTrip`): at-track -> waiting-for-stall (in its bay, `transferStallSelection`) -> routing-to-stall ->
  at-stall -> being-served -> `TruckRoutingToTrack` (frees the stall) -> `TruckAtTrack`. It asks for a stall like a truck, in the same line.
- **No box stands on the ground.** `count` is at least 2 for each stacker; every tractor has its own bay in one stacker's section, and works for that stacker only.
- **A box off the train** needs an empty trailer in its section. **A box for the train** is called when the train is there and its wagon place is
  clear (`wagonReady`): a trailer that waited hours with it would do nothing else. While boxes are still to come off, booked boxes take at
  most 65 % of a section's tractors, as with the row.
- **Roads** (`LandsideGraph.track`): past the last block a tractor leaves the truck road, drives back along a lane of its own 24 m landside of it, and joins
  the road again before the first block. The bays lie beside that lane, `TRACTOR_BAY_PITCH_M` 40 apart, then the stackers' lane and the tracks.
- **Level crossing** (`railLayout.ts#railCrossingOf`): the trucks' way out crosses the track. A train reserves the zones there while it passes, in and out
  (`trains.ts#startRun`): trucks wait before it, and a late train starts later when a truck has them. At its place it stands clear of the crossing
  with its locomotive, and further towards the gate than its bays where the yard is short.
- **Room** (`railLayout.ts#railFitProblems`, an error of the scenario): the bays must fit along the lane and the train between the gate and the way out. TTI 2028
  needs 13 of its 22 blocks for its 20 wagons and ten tractors, and blocks of at most 60 bays: behind longer ones the tracks would lie on the trucks' exit road. Every stacker needs a wagon beside it. A train appears beyond the way
  out, however wide the yard is (`trains.ts#wayInM`). A gate at the high-X end or a stepped truck road (London Gateway) needs [gantries and cassettes](#gantries-and-cassettes-602).
- **TTI 2028:** 10 tractors for 2 stackers. On the peak day a trip takes 7 to 8 minutes, and a train of 56 lifts is done 2.2 hours after work starts.

## Gantries and cassettes (#602)

```
block <-> cassette in a truck stall <-> (tractor tows it) <-> its stand beside the tracks <-> rail gantry <-> wagon on any track
     ASC                                                       RL1 to RL<n>
```

Why it is built this way: [ADR 2](../../../../../docs/adr/0002-cassettes-are-trucks-that-cannot-drive.md).

- **A cassette** (`CS1` up) makes the round of a #600 tractor, but asks for a tractor (`TL1` up, `state.rail.tractors`) before each way:
  `CassetteTractorAssigned` -> `CassetteLifted` -> its trip -> `CassetteLeft` (`engine/subsystems/cassettes.ts`). The nearest free tractor
  goes, the longest waiting cassette first. To a block it asks only once a stall is kept for it: see the ADR for the standstill this avoids.
- **The yard** (`engine/cassetteYard.ts`): two one-way lanes, A and B, between the truck road and the stands, with links between them; every stand has a
  way of its own off lane B, taken backwards. Stands are 12 m apart and drawn at 45 degrees. `yardPoint` maps the flat plan to the tracks' angle.
- **Gantries** (`RG1` up, `rail.stackers` of them) have equal parts of the train and the stands beside it, borders between wagons, and work every
  track. Near a border only one works at a time. A lift is a gantry drive, a trolley run and a turn of the box, then the hoist.
- **Legs and tractors (#626):** the gantries' waterside legs run between lane B and lane A, across the links and the way back. A lift has each of
  those zones to itself while the gantry is within `LEG_CLEAR_M` of it (`trains.ts#legWindows`), and ends where no tractor drives
  (`railLayout.ts#gantryRest`), so a gantry without work blocks nobody. Invariant `rail.gantry-clear-of-tractors`.
- **Tracks:** a train takes the first free one; more trains than tracks wait outside. All tracks run together towards the gate, and a train has
  that throat (zone `rail:throat`) from start to stop, so one moves at a time.
- **Room** (`railLayout.ts#yardFitProblems`): the yard must lie clear of the truck road and the blocks at its angle, and every gantry needs three stands and a place to wait clear of the tractors.
- **London Gateway** (`terminals/london-gateway/railTerminal.ts`): 6 tracks, 5 gantries, 50 cassettes, 14 tractors, 11 trains a day of 36 boxes in
  and 36 out. On the normal day a train is worked in about 1.5 hours, its last lift hours before it has to be ready.

## Wagons

| `wagonType` | Decks and 20 ft lengths | Limit | Use |
|---|---|---|---|
| `flat-60` | 1 deck of 3: a 40 ft and a 20 ft box, or three 20 ft | 61 t | Spain and most of western Europe |
| `well-40` | 2 decks of 2: a 40 ft box or two 20 ft at the bottom, one 40 ft on top | 54.4 t | double-stacked trains; needs `maxStack: 2` |

`placeOnTrain` puts boxes on in the order given and leaves out what does not fit; `trainPlanProblems` checks a plan (a reply that
breaks a rule throws) and backs the invariant `rail.wagon-load`. A double-stacked train is no special case anywhere else.

## Ids and state

`state.rail`: `trains` (`TrainState`: times, `boxes` with way, stage and places, `wagonBoxes`, `missed`, `lifts`), `stackers`
(`StackerState`), own RNG stream `rail`; tractors stand in `state.trucks`. Train `TRAIN01`, wagon place `TRAIN01-W05-2` (first 20 ft length, `T1` on the upper deck),
row place `RL<n>` (a `wtpPads` entry of block `RAIL`; with tractors the bay of `TT<n>`, with cassettes the stand of `CS<n>`), stacker `RS1`, gantry `RG1`. New custody kinds: `wagon` and `stacker`. Boxes that come by
train use serials from 700000.

## Not modelled

Shunting and the locomotive's moves, trains on more than one track without gantries (`tracks` lays and draws more, as at the rail terminal
beside TTI, but every train there uses the first), a second rail area, moving boxes between wagons by hand, dangerous goods, and boxes booked
on a train after the start.

Tests: `tests/trains.test.ts`, `tests/trains-screens.test.ts`; fixtures `train-in-and-out` and `train-double-stacked`;
with tractors `tests/rail-tractors.test.ts`, fixture `train-with-tractors`;
with gantries `tests/rail-cassettes.test.ts`, fixture `train-with-cassettes`.
