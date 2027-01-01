# Optimising headless run speed

Checked against ENGINE_VERSION 0.99.0. The measured sections name the older version they were measured on.

Read this when a headless run (`tt:run`, `tt:profile`, `tt:bench`, the test suite) is too slow or uses too much memory, or
before changing anything on the per-event path (`engine/simulation.ts`, `engine/invariants.ts`, the indexes). It says
where wall time goes, which levers exist, what has been tried, what must not move and how to measure. Simulated
throughput (moves per hour) is [terminal-throughput.md](terminal-throughput.md); browser frame rate is [frame-rate.md](frame-rate.md).

## Where wall time goes

Measured in [../reports/throughput-and-speed-report.md](../reports/throughput-and-speed-report.md) (#221) on ENGINE_VERSION
0.52.0, `TTI_MOVES_SCALE` 0.5, peak day `--until vessels:5` (296,635 events, 263,377 checks, hash `0c67d35d6d90b8`),
CPU profile, before the speed-ups of spec #220:

| Cost | Share of profile | Where |
|---|---|---|
| Invariant checks | 54 % inclusive (47.5 % self in `engine/invariants.ts`: `check` 33 %, `slotsToCheck` 3 %, `sharedCells` 1.4 %) | `engine/simulation.ts#createSimulation` (`checkInvariants`), one call per event |
| Garbage collection | 20.4 % self | temporary arrays, sets and maps in the invariant sweeps and the yard helpers (`retrievalRanks` 3.2 %, `reservedStacksOf` 1.7 %) |
| Everything else | about 25 %: landside 5.7 %, rehandle 4.2 %, SHC 3.8 %, event-log hash 2.8 %, decision points 1.2 %, KPI collection 0.3 % | `step` is 79.5 % inclusive, invariants included |

State cloning and snapshots are 0 % in a plain `tt:run` (a snapshot is taken once at the end, only with `--snapshot`).
KPI collection and decision-point calls together are 1.5 %: not worth chasing.

Per-invariant cost (#233, same report, scale 0.1 peak day, 86,946 incremental checks and 96 sweeps): the invariant
functions are 93.9 % of tracker time, tracker bookkeeping (scope sets and maps per event) 6.1 %. Top costs then:
`stowage.no-floating` 19.3 %, `landside.waiting-off-road` 13.0 %, `stowage.cell-free` 10.4 %, `landside.segregation`
8.4 %, `asc.wtp-handover` 6.1 %, `landside.stranded-truck` 5.9 %, `custody.single-owner` 5.7 %. The three stowage
invariants were fixed afterwards (#234, #237, below); the unscoped `time` invariants were not.

### After the speed-ups (ENGINE_VERSION 0.53.0)

From [../reports/realistic-volume-reports.md](../reports/realistic-volume-reports.md) ("Step: TTI_MOVES_SCALE 1"), idle machine, one run at a time:

| Run | Events | Checks | Wall | Hash |
|---|---|---|---|---|
| baseline 0.5 (0.52.0) | 151,282 | 115,601 | 112 s (was 130 s) | `084b735c5113f9` |
| peak day 0.5 (0.52.0) | 296,635 | 228,281 | 318 s (was 438 s) | `0c67d35d6d90b8` |
| baseline 1 | 267,585 | 216,734 | 222 s (was 279 s) | `168e78e8241a57` |
| peak day 1, `--until vessels:5` | 489,566 | 399,379 | 554 s (9 min 14 s) | `10e8cbb0541010` |

- Wall per event is about 1.1 ms (1.07 ms at 0.5, 1.13 ms at 1): close to linear in events.
- The spec #220 criterion is a full-size peak day under 10 minutes. The margin is 46 s (8 %): one new unscoped invariant
  or a slower per-event path can break it.
- The 554 s is from another machine. Scale-1 reference on the 4-core cloud container (ENGINE_VERSION 0.54.0, #268):
  **358 s**, hash `1bb3036832c3e6`, 491,753 events, 401,145 checks (0.73 ms per event).

### After the invariant speed-ups of #269 (ENGINE_VERSION 0.54.0)

Peak day `--until vessels:5`, same machine, one run at a time, before and after on the same tree:

| | Wall | Hash | Events | Checks | Moves |
|---|---|---|---|---|---|
| Before | 345 s | `1bb3036832c3e6` | 491,753 | 401,145 | 9,163 |
| After | 270 s (21.8 % lower, 0.55 ms per event) | `1bb3036832c3e6` | 491,753 | 401,145 | 9,163 |

Invariant functions 225.6 s to about 136 s of an instrumented run. No golden, fixture or `ENGINE_VERSION` change. The
profile and per-invariant shares in the next section are from before these speed-ups.

### Scale-1 profile (ENGINE_VERSION 0.54.0, #268)

Full tables: "Step: scale-1 measurements (#268)" in [../reports/throughput-and-speed-report.md](../reports/throughput-and-speed-report.md).

| Cost | Share of profile | Where |
|---|---|---|
| Invariant checks | 49.6 % inclusive (36.7 % self in `engine/invariants.ts`); the 411 full sweeps alone are 14.1 % | `checkInvariants`, `InvariantTracker.sweep` |
| Garbage collection | 13.0 % self | allocation under the invariants and the yard helpers |
| Reactors | 30.7 % inclusive: `pumpLoadPrep` 10.1 %, `maybeDispatchAsc` 7.9 %, `hasLandside` 7.7 %, rehandle 5.7 %, landside 5.0 % | `engine/subsystems/`, `engine/landsideGraph.ts` |
| Event-log hash, commit | 3.0 %, 4.3 % | `engine/simulation.ts` |

Per invariant (share of invariant time): `asc.wtp-handover` 11.4 %, `stowage.order` 10.9 %, `landside.waiting-off-road`
9.8 %, `landside.segregation` 8.8 %, `stowage.no-floating` 8.1 %, `landside.stranded-truck` 7.0 %,
`custody.single-owner` 6.9 %, `asc.no-passing` 4.0 %. The ten unscoped invariants are 36.4 % together. Sweeps are 27 %
of tracker time (162 ms each), tracker bookkeeping 7.1 %.

## How a step costs

`engine/simulation.ts#createSimulation` builds the closure; `step` does, per event:

```
decisions.drain()                       resolve async replies that arrived
invariantDeadline(...)                  time-based invariant due before the next event? move clock, full sweep
heapPop(state.queue)                    binary heap (engine/eventQueue.ts)
react(ev)                               makeContext (one object per event) + every reactor map for ev.type
commit(ev)                              log.push, byId.set, KPI collector, hashUpdate(the event's JSON), listeners
endConditionMet()
checkInvariants(ev, forceSweep)         skipped for STATE_NEUTRAL_EVENTS unless a sweep is forced
```

- **Event-log hash** (`engine/hash.ts#hashUpdate`): cyrb53-style over the event's full `JSON.stringify` (`engine/eventJson.ts`
  gives the text in pieces, turns a pre-run request into text once, and drops `wallLatencyMs` from `DecisionResolved`). Cost is one stringify plus a char loop per event (2.8 % at 0.5).
  The hash state is two uint32 in `state.logHash`, so it survives snapshot and restore.
- **Memory**: the whole event log stays in memory (`log` array plus the `byId` map) for the run, and snapshots embed
  it. Memory therefore grows linearly with events. A 0.25 peak-day snapshot at sim 7,200 s is 1.4 GB; the earlier
  scale-1 attempt ran with `NODE_OPTIONS=--max-old-space-size=6000`. `sim.snapshot()` uses `structuredClone` (not
  `JSON.stringify`, which hits the ~512 MB string limit) and `cli/snapshotFile.ts#writeJsonFile` / `readJsonFile`
  stream the file in pieces; `--from-snapshot` adopts the parsed object (`restoreSimulation(..., {adopt: true})`).
- **Invariants** (`engine/invariants.ts#InvariantTracker`; full catalogue in [../invariants.md](../invariants.md)):
  - `check` builds the set of touched kinds from `ev.subjects`: `container` (and `yardSlot`) when containers are named,
    `vessel`, `equipment` (equipment or jobs). `reservation` and `time` are touched by **every** checked event, so every
    invariant whose `reads` includes `time` or `reservation` runs after every event.
  - Invariants with `scoped: true` get an `InvariantScope` (touched containers, yard columns before and after, custody
    owners with their recorded boxes, equipment, vessels, reservations since the last check) and look only at those.
    Unscoped ones scan their whole collection (all trucks, all ASCs, all SHCs, all STS).
  - A full `sweep` (every invariant over the whole state, plus rebuilding the tracker's custody and column memory) runs
    on the first check, every `DEFAULT_SWEEP_EVERY` (1000) events, at an end condition, at the end of the pre-run phase,
    and at a time deadline (`invariantDeadline`, `yardNoProgressDeadline`).
  - `STATE_NEUTRAL_EVENTS` (today only `DecisionRequested`) skips the per-event check. It cut checks 13 %
    (0.1 peak day 100,464 to 87,028).
  - The pre-run phase of a `prefilled` start is not checked per event; it is swept once at its end.
- **Yard index** (`engine/yardIndex.ts#yardIndexOf`): slots per block and per column (`columnKey` = `${blockId}|${bay}-${row}`),
  cached in a `WeakMap` keyed on the `state.yardSlots` object. Kept current by `indexYardSlotAdded` /
  `indexYardSlotRemoved` (called from `placeInStack` / `removeFromStack` in `engine/subsystems/ascStorage.ts` and the
  pre-fill). It also holds the `retrievalRanks` cache, keyed on a per-block `stackVersion` and a global `planVersion`
  (`notePlanChanged`). `engine/subsystems/rehandle.ts#retrievalRanks` is the cached form, `computeRetrievalRanks` the uncached one.
- **Vessel indexes**: `engine/vesselSlotIndex.ts#vesselSlotsOf` (slots per vessel, same `WeakMap` pattern) and
  `engine/vesselOccupancy.ts#vesselOccupancyOf` (occupied cells per vessel, numeric `cellKey(bay, row, tier)` =
  `(bay * 128 + row) * 128 + tier`, built by one scan on first use). The stowage invariants ask the occupancy map first
  and run the original scan only for a vessel that violates, so messages and order are unchanged.
- **Other caches**: lane graph per config (`engine/laneGraph.ts`, `WeakMap` on the config) and shortest paths per graph;
  landside road zones per graph (`engine/invariants.ts#roadZonesOf`, it once was half of the peak-day run time, TT-176).
  All are keyed on object identity: never mutate a config after `createSimulation`.

## What has been done (do not redo)

| Change | Effect | Commit |
|---|---|---|
| `STATE_NEUTRAL_EVENTS` skips `DecisionRequested` (#226) | 13 % fewer checks; check counts in goldens regenerated in #222 | e1e8832 |
| `retrievalRanks` cached per block (#228) | removed a 3.2 % hot spot; `headsWithoutPad` (`engine/subsystems/loadPrep.ts`) could not be cached (it depends on load-order stages) but finds every crane's head in one pass | 41869ee |
| Vessel slot index for stowage invariants (#234) | iterate only touched vessels' slots | fc050cc |
| Vessel occupancy map (#237) | stowage invariants 32.2 s to 5.7 s CPU; the real gain of spec #220 | f15bf48 |
| Earlier: skip vessel-slot scan when no vessel touched; allocation-free pickup feasibility pass; reservation scans only of the needed zones | pre-report | 5192ab4, e8f4463, 823a96e |
| Road zones cached (`roadZonesOf`, TT-176) | landside invariant made cheap | pre-report |
| `hasLandside` kept per config; landside start Z kept per landside graph (#269) | `hasLandside` was 7.7 % of the profile (it rebuilt every block spec on each call); `landside.segregation` 19.9 s to 2.3 s | this change |
| `asc.wtp-handover`: hoist axis first, then a box around all pad envelopes before the pad loop (#269) | the other two axes and the pad loop run only for a lowered spreader near the pads | this change |
| `stowage.order` answered from the occupied-cell map (`cellsInOrder`), the scan only on a failure; the cell scans no longer build an object per cell (#269) | `stowage.order` 24.5 s to 13.5 s, `stowage.no-floating` 18.2 s to 11.2 s, `hull.profile` 8.9 s to 4.1 s (before the per-cell change) | this change |
| `asc.no-passing` returns at once when the event names no ASC; `landside.waiting-off-road` and `landside.stranded-truck` no longer build a set or an array per call (#269) | `waiting-off-road` 22.1 s to 5.9 s, `stranded-truck` 15.8 s to 1.0 s, `asc.no-passing` 9.0 s to 4.6 s | this change |
| Scoped yard slot list kept per event (`slotsToCheck`, #269) | the eight yard invariants share one list instead of building eight | this change |
| Setting up a pre-filled yard (#618): a filler box is looked up from the end of the list, a pre-run request is turned into text once, the hash loop runs on whole numbers over bytes, slot costs shared by a row or bay are worked out once | London Gateway's peak day sets up in 9.7 s, was 22 s; the other presets in 50 to 80 % of the time | this change |
| The browser's run on a large terminal (host, sweeps only): trucks' stall rules worked out once per block instead of per stall; the host reads only new reservations; the path search from a node is kept and goes on for the next goal; a crane's load orders sorted out in one pass; `blockSpecsById` once per config; a sweep settles the stack rules with one number per stack; a planner goes through the reservations once | `tt:cpu --host`: London Gateway's peak day x100 to x186 (2 h to 2.5 h), TTI's x408 to x615 | this change |

Event-log hashes did not move for any of these: all but #618 read state only, and #618 gives the same characters and the same
slots by a shorter way. Its measurements: [../reports/throughput-and-speed-report.md](../reports/throughput-and-speed-report.md),
**Step: setting up a pre-filled yard**. What is left of a set-up is mostly the hash itself; less of it means smaller pre-run
requests, which moves every event-log hash.

## Levers not yet pulled

Ordered by a per-invariant run after #269 (share of the 136 s of invariant time left). Only
`landside.waiting-off-road` and `landside.stranded-truck` read `time` (they run after every checked event);
`landside.stall-exclusive`, `landside.leaves-complete` and `asc.no-passing` read `equipment`.

1. **`asc.wtp-handover`** (15 % before the pad-box gate, not re-measured after it): still one hoist lookup per ASC
   per event. A cheaper test needs to know which ASCs have a lowered spreader without asking each one.
2. **`custody.single-owner`** (10.5 %), **`stowage.order`** (9.9 %) and **`stowage.no-floating`** (8.2 %): the two
   stowage checks still walk every occupied cell of a touched vessel; checking only the cells the event touched needs
   the touched slots in the scope. The yard column invariants are 3 to 6 % each.
3. **Allocation (GC was 20 %)**: the tracker builds a `Set`, a `Map` and an `InvariantScope` per event; `columnKey`
   builds strings. Reuse buffers, numeric keys. Expect GC to fall with every invariant fix.
4. **Sweep frequency**: `DEFAULT_SWEEP_EVERY` 1000; at scale 1 the 411 sweeps are 27 % of tracker time (#268). A larger value saves sweeps but delays detection of violations in
   state an event did not name (they are attributed to the sweep's event). `tt:bench --sweep-every N` measures it;
   `tt:run` has no flag for N, only `--sweep-only`, which drops the checks between sweeps (programmatic `createSimulation(config, h, {invariants: {sweepEvery}})`).
5. **More state-neutral event types**: add a type to `STATE_NEUTRAL_EVENTS` only if its reactors and handlers change
   nothing any invariant reads. Changes the check count (goldens), not the event log.
6. **Hashing**: stringify per event is unavoidable while the hash is over JSON; a cheaper hash input would change every
   golden hash, so it is a format change, not a speed fix.
7. **Config lookups in reactors** (#268): `landsideGraph.ts#hasLandside` is 7.7 % of the profile (it reaches
   `blockSpecs` / `blockSpec`), `yardLayout.ts#reservedStacksOf` 3.5 %. Cache per config object; the hash proves it.
8. **Memory**: the in-memory log is the main growth term. Dropping `byId` or the log would break `tt:diff`, the
   debugger and snapshots; not a free lever.

## Constraints that must hold

- **Determinism and identical event log**: a speed change must leave `Event-log hash` identical on the reference runs
  (state is plain JSON, iteration order is `Object.values` order; a cache must return exactly what the scan returned,
  in the same order). Caches are derived, never stored in `SimState`.
- **Goldens**: `pnpm run tt:golden` must print `match`. Only the `invariants.checks` count may legitimately change (and
  only when the check schedule changes); regenerate then with `pnpm run tt:golden --update` and explain it.
- **Invariants still detect**: a planted violation must still be found. `tests/invariants-incremental.test.ts` (seven
  fixtures) and the per-invariant tests with tampered snapshots guard this; an event that changes a container's custody
  or yard slot must list it in `subjects.containers`.
- **Index upkeep**: code that adds, replaces or deletes `state.vesselSlots` entries after start must call
  `indexVesselSlotAdded` / `indexVesselSlotRemoved`; code that sets or clears a slot's `containerId` must call
  `occupancySlotFilled` / `occupancySlotCleared`; a yard slot add or remove must go through `indexYardSlotAdded` /
  `indexYardSlotRemoved`; setting a `plannedContainerId` after start must call `notePlanChanged`. Tests:
  `tests/vessel-slot-index.test.ts`, `tests/vessel-occupancy.test.ts`, `tests/retrieval-ranks-cache.test.ts`.
- `kpiReport()` and `query.yardSlots(blockId)` read the yard index too, so a missed upkeep call shows as wrong yard KPIs.
- Nothing that runs after every worker request may call `kpiReport()`: its cost does not shrink with the request (#602). Use `query.completed()`
  for the move and vessel counts. Test: `tests/kpi-host.test.ts`.
- Callers must treat `retrievalRanks` maps and index lists as read-only.

## How to measure

Never run two heavy jobs at once: the report figures were 50 to 75 % slower when four runs shared four cores. Start any
peak-day run with `scripts/bg.sh run --heavy <log> <command>` and wait with `scripts/bg.sh wait <log>` (it queues
behind the machine-wide lock).

| Goal | Command |
|---|---|
| Wall time of one run | `scripts/bg.sh run --heavy /tmp/pd.log bash -c 'time pnpm run tt:run --preset "TTI Algeciras, peak day" --until vessels:5'` (`tt:run` prints no wall time; `/usr/bin/time` is not installed in cloud containers). Check `Event-log hash` and `Invariants: N checks, 0 violations`. Peak memory: `tt:bench` (RSS) |
| Quick regression check | `pnpm run tt:run --preset "TTI Algeciras baseline" --until time:20000` before and after, same hash |
| CPU profile | `pnpm run tt:cpu "TTI Algeciras, peak day" [--host] [--from s] [--for s]`: self time per function, for the bare engine or through the worker's host as in the browser ([cli-and-tooling.md](../cli-and-tooling.md), "tt:cpu"). `--save` keeps the `.cpuprofile` |
| Benchmark against baseline | `pnpm run tt:bench [--preset "TTI Algeciras, peak day"] [--hours 24] [--sweep-every N]`: events/sec, wall-ms per sim-hour, invariant ms and us/event, peak RSS; regression flag above 20 % (`REGRESSION_THRESHOLD`). `perf/baseline.json` was recorded on older engines and other machines: re-record with `--update-baseline` on your machine before comparing |
| Invariant time inside a run | `sim.invariantStats()` (incremental checks, sweeps, wall ms) |
| Several variants in parallel | `scripts/proof-runner.sh "--fixture <a>" "--fixture <a> --seed 7"`: one table of exit, wall s, moves, violations, under the heavy lock. Variants are split on spaces, so preset names (which contain spaces) cannot be passed: use `scripts/bg.sh` for presets |

Proof for a speed change: same `Event-log hash` and move count on the 0.5 or 1 peak day (or a bounded `--until time:`
run for a quick loop), same `checks` unless the schedule changed on purpose, wall before and after on an idle machine,
`pnpm run verify` green. The engine version and goldens stay untouched when the log does not move.

## Gotchas

- Shares from a shared machine are usable, absolute seconds are not.
- `tt:profile` runs the scenario once more; profiling a 9 minute run costs another 9 minutes.
- Invariant wall time counts in `checkInvariants`, not the tracker alone: deadline sweeps and the closing sweep are full sweeps.
- A per-event cost that is O(entities) grows with `TTI_MOVES_SCALE` twice: more events and bigger collections (per-event
  cost rose 1.1 to 1.7 ms from 0.25 to 1 before the fixes).
