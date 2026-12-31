# Throughput and speed report (#221, spec #220)

A measuring step (measured before #222 raised the scale to 1; the figures below are the 0.5 state): no engine code changed, `ENGINE_VERSION` 0.52.0, `TTI_MOVES_SCALE` 0.5. Event-log hash of the 0.5 peak day (`--until vessels:5`): **0c67d35d6d90b8** (5 of 5 vessels, 4,583 moves, 296,635 events, sim day 3 04:58:35, 263,377 checks, 0 violations), the same run as the figures in [realistic-volume-reports.md](realistic-volume-reports.md).

How measured: `node --cpu-prof --import tsx src/sims/terminal-twin/cli/run.ts --preset "TTI Algeciras, peak day" --until vessels:5`, summarised by a throwaway script (self time per function and file, and inclusive time of stacks containing a subsystem file; kept outside the repo). Sim-time numbers: `pnpm run tt:profile "TTI Algeciras, peak day" --until 400000`. The profiled run took 685 s wall because it shared the 4 cores with three other runs (clean 0.5 run: 438 s); shares are of profile time, not of the clean wall time.

## Wall-time costs (CPU profile, 0.5 peak day)

| # | Cause | Share | Where |
|---|---|---|---|
| 1 | Invariant checks | 54 % inclusive (47.5 % self in `engine/invariants.ts`: `check` 33 %, `slotsToCheck` 3 %, `sharedCells` 1.4 %) | `checkInvariants` in `engine/simulation.ts`, one call per event (263,377 checks for 296,635 events) |
| 2 | Garbage collection | 20.4 % self | allocation, mostly under the invariant sweeps and the yard index helpers (`reservedStacksOf` 1.7 %, `retrievalRanks` 3.2 %) |
| 3 | Event loop and subsystem logic (what is left) | about 25 %: landside 5.7 %, rehandle 4.2 %, SHC 3.8 %, event-log hash 2.8 % (`hashedJson`, `hash.ts`), decision points 1.2 %, KPI collection 0.3 % | `simulation.step` is 79.5 % inclusive, invariants included |

State cloning and the snapshot are 0 % (a plain `tt:run` never snapshots; `--snapshot` copies once at the end, see #216). KPI collection and decision-point calls are not costs worth chasing (1.5 % together).

- **1, invariants:** smallest fix: skip the per-event `check` for event types that cannot change what it reads (or run it every N events and on the last), keeping the full sweep on `--until` end; it does not move the event log (it reads state), but it changes the check count in goldens and summaries.
- **2, GC:** smallest fix: stop building temporary arrays and maps in `check` and `slotsToCheck` (reuse buffers); it does not move the event log. Expect it to fall with cause 1.
- **3, rest:** smallest fix: cache `retrievalRanks` and `headsWithoutPad` per block until a stack changes; it does not move the event log if the cache is exact, and the hash proves it.

## Simulated throughput losses (`tt:profile`, 0.5 peak day)

| # | Cause | Share | Code path |
|---|---|---|---|
| 4 | STS rail wait and repositioning | `rail` 17 % and `reposition` 25 % of crane window over all 8 STS (rail: STS106 58 %, STS107 26 %, STS102 18 %; reposition: STS102 62 %, STS105 45 %, STS104 and STS108 35 %); `cycle` 26 %, `done` 27 %; 7.5 moves/h per crane | `engine/subsystems/rail.ts` (`askToYield`), crane moves in `quay.ts` and `workPackages.ts` |
| 5 | Idle SHCs | mean idle 91 % over 23 SHCs; 14 of 23 at 99 % or more; jobs: SHC01 33 % idle, SHC02 56 %, SHC03 70 %, SHC13 and SHC14 100 % (0 jobs); ASCs 87 % idle on average (B03 76 %, B16 92 %) | `shcDispatch` strategy `chained-nearest` (`decisions/`, `engine/subsystems/shc.ts`): jobs chain to the lowest-numbered free SHC |
| 6 | Anchorage waits | V003 187,826 s, V004 187,127 s, V005 232,604 s (mean of the 3 waiting 121,511 s; the run is 277,115 s long) | `berthAllocation` strategy `first-fit` (`subsystems/berth.ts`); a berth frees only when a vessel finishes, and the late load boxes wait for the horizontal move (mean 696 s per load box, longest 65,594 s) |

- **4:** smallest fix: stop assigning a package to a crane that must yield its rail to a neighbour (look ahead in `workPackages` release), or split the work by rail segment; it moves the event log (different crane order).
- **5:** smallest fix: change the `shcDispatch` tie-break from lowest id to least loaded SHC (the strategy file only); it moves the event log (different jobs per SHC), and it changes the horizontal wait, so run the 0.1 KPI comparison.
- **6:** smallest fix: let `first-fit` take a berth that will free in under the vessel's wait (berth look-ahead), or start the next vessel's cranes before the previous one leaves; it moves the event log. Its share is a consequence of 4 and 5 (moves per hour), so fix those first.

## Wall time and scale

| Run | Events | Checks | Wall, clean (earlier, in the guide) | Wall, measured here (4 jobs at once) |
|---|---|---|---|---|
| 0.25, `--until vessels:5` (hash 1cfab0ac37bef1, 2,293 moves, sim day 1 15:13) | 193,029 | 161,103 | 216 s | about 450 s |
| 0.5, `--until vessels:5` (hash 0c67d35d6d90b8, 4,583 moves) | 296,635 | 263,377 | 438 s | 685 s (profiled) |
| 1, `--until time:100000` (hash 1534c411c3cff2, 3,451 moves, 1 of 5 vessels, sim day 1 03:46:40) | 238,418 | 209,267 | 411 s | about 770 s |

Per event the cost grows: 1.1 ms (0.25), 1.5 ms (0.5), 1.7 ms (1, clean figures). The 0.25 CPU profile gives the same split (invariants 50.5 % inclusive, GC 20.7 %). A projection: scale 1 to the end of the peak day is at least twice the 0.5 events (the 0.5 day needs 2.0 sim days for half the moves) at 1.7 ms or more each, so well over 1,500 s wall, past the 10 minute criterion; invariants and GC are 75 % of it.

## Proposed tickets (each 15 minutes, one headless proof)

Status after spec #220: ticket 1 landed as #226 (only `DecisionRequested` is state-neutral, 13 % fewer checks) and its real gain came from #237 (the stowage invariants ask a per-vessel occupancy map first, 32.2 s to 5.7 s CPU); ticket 2 (buffers) folded into #237; ticket 3 landed as #228 (`retrievalRanks` cached; `headsWithoutPad` could not be); tickets 4 to 6 were tried and did not land (#229 split and #240 package look-ahead left the 0.5 run identical, #230 SHC tie-break spread the work but left the load-box wait flat, #231 withdrawn).

1. Invariants: run the per-event `check` only for event types that touch what it reads; proof: 0.1 peak day hash unchanged, check count and wall time before and after.
2. GC: reuse buffers in `check` and `slotsToCheck` (no allocation per call); proof: same hash at 0.1, profile shows GC share down.
3. Cache `retrievalRanks` and `headsWithoutPad` per block with a stack-change key; proof: same hash at 0.1, 0.25 wall time.
4. Rail and reposition: do not release a package to a crane that must yield; proof: 0.1 peak day, rail plus reposition share from `tt:profile` down, 0 violations (moves the log; new golden later).
5. SHC dispatch: least-loaded tie-break in `chained-nearest`; proof: `tt:profile` at 0.1 shows jobs spread over more SHCs and the horizontal wait down.
6. Berth look-ahead for `first-fit`; proof: peak day at 0.1 or 0.25, anchorage wait max down; blocked by 4 and 5.

## Per-invariant cost (0.1 peak day, #233)

Measured, not fixed: no engine change, no ENGINE_VERSION bump, and the 0.1 peak day event log hash is unchanged (`06ce35a7276076`). `TTI_MOVES_SCALE` was set to 0.1 by a temporary uncommitted edit (reverted). A throwaway wrapper (scratchpad, not committed) timed every `Invariant.check` call with `performance.now()` (`tt:run --preset "TTI Algeciras, peak day" --until vessels:5`, 86,946 incremental checks and 96 sweeps). The machine was shared with another run, so read the shares, not the wall seconds (the instrumented run took 173 s of wall).

The per-invariant times sum to 98.8 s. `InvariantTracker.check` and `sweep` took 105.2 s in all, so the invariant functions are 93.9% of it (within 10%); the other 6.4 s (6.1%) is the tracker's own scope building (custody and column bookkeeping, sets and maps per event). "Calls" counts incremental checks plus sweeps; "scoped" is how many of those got a scope (so did less than a full scan).

| Invariant | ms | Share | Calls (scoped) | What it scans |
|---|---|---|---|---|
| stowage.no-floating | 19,086 | 19.3% | 52,780 (52,684) | every vessel slot (`Object.values(state.vesselSlots)`), filtered to touched vessels; builds a string-keyed map of occupied cells |
| landside.waiting-off-road | 12,846 | 13.0% | 87,042 (0) | every truck, with a road-zone point test for each waiting one |
| stowage.cell-free | 10,280 | 10.4% | 52,780 (52,684) | every vessel slot, filtered to touched vessels; string-keyed cell map |
| landside.segregation | 8,294 | 8.4% | 83,804 (83,708) | trucks and lanes (scoped to equipment) |
| asc.wtp-handover | 6,003 | 6.1% | 87,042 (0) | every ASC, then pads, then SHC positions |
| landside.stranded-truck | 5,841 | 5.9% | 87,042 (0) | every truck at a stall, then the open jobs of its block |
| custody.single-owner | 5,588 | 5.7% | 52,496 (52,400) | touched custody owners |
| yard.no-double-occupied | 3,782 | 3.8% | 52,496 (52,400) | touched yard columns |
| asc.no-passing | 3,373 | 3.4% | 83,804 (83,708) | ASCs of the touched equipment |
| yard.no-mixed-length-overlap | 3,341 | 3.4% | 52,496 (52,400) | touched yard columns |
| landside.stall-exclusive | 2,530 | 2.6% | 83,804 (0) | all trucks and stalls |
| yard.no-floating | 2,490 | 2.5% | 52,496 (52,400) | touched yard columns |
| yard.no-mixed-length-stack | 2,260 | 2.3% | 52,496 (52,400) | touched yard columns |
| reservation.no-overlap | 2,211 | 2.2% | 87,042 (86,946) | reservations made since the last check |
| yard.no-progress | 1,325 | 1.3% | 87,042 (0) | yard blocks (idle deadlock) |
| yard.reefer-powered | 1,205 | 1.2% | 52,496 (52,400) | touched yard columns |
| yard.slot-bounds | 1,109 | 1.1% | 52,496 (52,400) | touched yard columns |
| stowage.order | 1,045 | 1.1% | 52,780 (52,684) | touched vessels |
| shc.waiting-positions | 1,009 | 1.0% | 83,804 (0) | all SHCs |
| yard.stack-height | 854 | 0.9% | 52,496 (52,400) | touched yard columns |
| hull.profile | 837 | 0.8% | 52,780 (52,684) | every vessel slot, filtered to touched vessels |
| sts.rail-order | 701 | 0.7% | 87,042 (0) | all STS gantries |
| landside.leaves-complete | 690 | 0.7% | 83,804 (0) | all trucks |
| claim.single-holder | 688 | 0.7% | 83,804 (0) | all claims |
| hatch.laydown-stack-limit | 545 | 0.6% | 83,804 (0) | all laydown bays |
| hatch.no-removal-with-boxes-on-top | 268 | 0.3% | 83,804 (83,708) | touched hatch panels |
| hatch.no-hold-access-through-closed-hatch | 202 | 0.2% | 83,804 (83,708) | touched hatch panels |
| hatch.no-deck-load-on-missing-hatch | 153 | 0.2% | 52,496 (52,400) | touched boxes |
| hatch.replace-own-hatch | 89 | 0.1% | 83,804 (83,708) | touched hatch panels |
| hatch.no-lift-before-lashing-release | 83 | 0.1% | 83,804 (83,708) | touched hatch panels |
| berth.no-overlap | 56 | 0.1% | 2,064 (0) | on-quay vessels |
| hatch.no-departure-open | 19 | 0.0% | 2,064 (1,968) | touched vessels |

Reading it: three vessel-stowage invariants (no-floating, cell-free, hull.profile) are 30.5% even though they skip untouched vessels, because they still walk every slot of every vessel to find the filled slots of the touched one. The landside and ASC invariants that read `time` run on every event with no scope (waiting-off-road, stranded-truck, wtp-handover, stall-exclusive: 27.8% together). The yard invariants, which are scoped by column, cost 15.2% together.

### Proposed tickets (each 15 minutes, one headless proof)

1. **Vessel-slot index for the stowage invariants** (stowage.no-floating, stowage.cell-free, hull.profile, 30.5% of the invariant cost): iterate only the slots of the touched vessels (a per-vessel slot id list, or a filled-slot set per vessel built once in `SimState`/the tracker) instead of `Object.values(state.vesselSlots)` filtered by vessel, and share one numeric cell key instead of building a string per slot. Reports the same messages in the same order, so the event log does not move. Proof: `tt:run` on the 0.1 peak day gives the same `eventLogHash` (`06ce35a7276076`) and invariant check count, with the three invariants' timing down.
2. **Early exits for the time-read landside invariants** (landside.waiting-off-road, landside.stranded-truck, landside.stall-exclusive, landside.leaves-complete, 22.2%): skip the truck scan when no truck is in the statuses the invariant cares about (keep a count or list of trucks per status), and look at whether `roadZonesOf(graph)` is built per call and cache it per config. Same messages, event log unchanged. Proof: same hash and `checks` on the 0.1 peak day, plus the existing invariant tests (a planted violation is still found by the sweep).
3. **Cheap guard for asc.wtp-handover and asc.no-passing** (9.5%): skip an ASC whose spreader is at travel height or whose planned motion cannot reach a pad (the `pose.hoistY >= travel` test already does this per ASC, so the saving is the per-event `ascPoseAt` and block-spec lookups: hoist `blockSpecsById` and `laneGraphOf` out of the per-event path and bail when no SHC is within a pad envelope). Event log unchanged. Proof: same hash on the 0.1 peak day and the asc invariant tests.

The tracker's own overhead (6.1%, sets and maps per event) is not a ticket: it is smaller than any of the three above.

## Crane and load-box waits at 0.5 (#229 measuring slice)

Run: `pnpm run tt:run --preset "TTI Algeciras, peak day" --until time:40000` (scale 0.5, seed 99): 903 moves, 118,121 events, 0 violations, event-log hash `1bf340c1f57635` (engine at integration tip f2b2bf1). Counted from the event log and `pnpm run tt:profile` of the same bounded run. Open waits are cut at 40,000 s (the KPI `railWaitS` counts closed waits only, so STS106 shows 0 s there).

### Crane waits (rail 36 %, reposition 7 % of crane windows; cycle 36 %)

Only 7 `StsWaitingForRail` and 3 `StsRepositionStarted` events occur. Total rail wait about 88,000 crane-seconds, two causes:

1. **Neighbour works a long package and cannot yield, 62 %.** STS103 (bay 8, x 139) waits 17,639 s (1,800 s to 19,439 s) for STS102 (bay 7, x 125, 14 m away, spacing 27 m); STS106 (bay 18, x 498) waits 16,286 s for STS105 (bay 16, 161-move package), then 21,011 s more (to the end of the run, 0 moves) for STS107 (bay 19, x 512, 212-move package). The blocker is mid-package and carries boxes, so `yieldable` refuses. Parked start positions matter little: STS106 started at x 584 and its one reposition took 135 s.
2. **Chained behind a waiting crane, 38 %.** STS107 (16,422 s) and STS108 (16,702 s) wait on STS106, which itself waits; they start only when STS106 steps aside at 18,853 s.
Reposition is a small cause here: 3 moves, 162 s of motion in total (STS102 54 % in the profile is the bucket after its work completes, not travel).

Smallest change: make the `balanced-moves` crane split give one crane every bay closer than `stsMinSpacingM` to a bay of another crane's range (bays 18 and 19 are 14 m apart, 7 and 8 are 14 m apart), so no two cranes are assigned bays they cannot work together. Strategy file only; it moves the event log (different cranes per bay). The #229 look-ahead in `prepareNextPackage` cannot help: the wait starts at the first package.

### Load-box waits (horizontal stage, `AscDroppedAtWtp` to `ShcPickedAtWtp`)

313 load boxes dropped at a pad; mean horizontal wait 456 s (profile: 472 s over 302 boxes entering the path; sts stage 333 s, yard 41 s). Split per box:

1. **Waiting for an SHC job claim (`ShcJobAssigned`), 90 % of the wait.** 93 boxes wait over 60 s for it; during those waits 1,902 discharge jobs and 1,252 load jobs are assigned, so SHC capacity goes to other boxes first. Only 8 distinct SHCs got a job in this window. Hours 2 to 4 show 0 s, hours 5 to 8 and 1 show 400 to 1,600 s. The 4 longest (21,287 s, 9,689 s, 9,557 s, 9,327 s) are still unassigned at 40,000 s.
2. **SHC travel to the pad, pickup and lock, 9.5 %.** Conflict-zone hold (`departAt` after assignment) is 0.2 %: pad and zone availability are not a cause.
Not split (no time): why the claim does not come, between all assigned SHCs busy and the dispatch order (`chained-nearest`, lowest id first). #230 ruled out idle SHCs at 0.25.

Smallest change: have `shcDispatch` claim the oldest waiting pad box before a new discharge job when an SHC frees (strategy file only); it moves the event log.

### Proposed tickets (proof: this bounded 0.5 run, `--until time:40000`; compare hash, moves, rail share, load-box horizontal mean)

1. Crane split keeps bays at least `stsMinSpacingM` apart per crane: rail share down from 36 %, STS106 gets moves.
2. Why are most SHCs unused (8 got jobs) and four load boxes unclaimed after 9,000 s: log, per ShcJobAssigned, the SHC states at each long wait (measure only, 15 min).
3. `shcDispatch` oldest-pad-box-first: load-box horizontal mean down from 456 s.

## Why a pad box waits for an SHC job claim at 0.5 (#239 measuring slice)

Run: the same bounded run (`--until time:40000`, scale 0.5, seed 99), twice on tip 02063df: 903 moves, event-log hash `1bf340c1f57635` both without and with a temporary read-only logging hook (reverted, not committed). The hook logged, for every open load job that waited over 1,800 s, each SHC's state (status, job, node, route cost to the pad, how many open jobs are nearer) and the job's eligibility (`padWait`), and logged every load-job claim with the job's `readyAt`.

**Result: the premise did not hold. The SHCs are not the cause.** The hook logged 0 open load jobs waiting more than 1,800 s. Of 313 boxes dropped at a pad (`AscDroppedAtWtp`), 304 were claimed, every one in the same sim second its `ShcJob` was created (open-job wait 0 s for all 304), and 9 had no job at 40,000 s. So the "wait for `ShcJobAssigned`" of the section above is the wait for the job to exist: a box staged ahead of its ground position (#186, `loadReleaseAhead`, stage `padded`) gets its job only when `pumpLoadPrep` has asked `stsGroundPosition` and the crane's discharge packages are complete (`dischargeDone` in `engine/subsystems/loadPrep.ts`; job created in `loadPrepReactors.DecisionResolved`).

| Pad boxes waiting over 1,800 s (drop to claim) | Count | Share | Wait | SHC states / reason class |
|---|---|---|---|---|
| Box on pad, job created later when its crane finishes discharge, claimed at once | 11 | 73 % | 1,843 s to 5,250 s (e.g. 5,250 s to STS108 at 29,504 s; 3,829 s to STS102 at 9,096 s) | never offered: no job existed; an SHC was free at each claim (0 s open wait) |
| Box on pad, no job at 40,000 s | 4 | 27 % | 9,327 s to 21,287 s (open at the end) | never offered: no job existed (crane discharge not done, see the rail waits above) |
| All SHCs busy / ranked last by the strategy / box not eligible | 0 / 0 / 0 | 0 % | none | the hook never saw an open load job older than 1,800 s |

The 15 boxes over 1,800 s carry 85,787 s, 67 % of the 128,850 s total drop-to-claim time over all 313 boxes; 100 % of it is before the job exists, 0 s is SHC wait. The earlier "8 distinct SHCs got a job" only reflects that load jobs appear one at a time and a free SHC takes each at once. Which crane held each of the 4 unclaimed boxes was not checked (time box).

Smallest fix: none in `shcDispatch` (`engine/subsystems/shc.ts`) or the strategies (`chained-nearest`, `predispatch`, `paired-dual-cycle`): there is no SHC wait to remove, so the "oldest pad box first" ticket above is withdrawn. The change is the measurement: start the load-box horizontal stage at job creation (`ShcJob.readyAt`, from `createLoadShcJob`) instead of `AscDroppedAtWtp`, so the load-box wait reads about 0 s; it changes the KPI only, not the event log. The long pre-job waits shrink only with earlier crane discharge (the #229 crane-split fix) or a smaller `loadReleaseAhead`, which moves the log.

## Step: scale-1 measurements (#268)

Measured, not fixed: no engine change. `TTI_MOVES_SCALE` 1, ENGINE_VERSION 0.54.0, `main` at commit `41d906b`, preset "TTI Algeciras, peak day", `--until vessels:5`. Machine: 4 cores, Intel Xeon @ 2.10 GHz (cloud container, 15 GB), Node 22. Every run went alone under `scripts/bg.sh run --heavy`. The 554 s recorded for 0.53.0 was on another machine, so the wall seconds here are a new reference, not a speed-up.

### 1. Plain run (the reference for later tickets)

`time pnpm run tt:run --preset "TTI Algeciras, peak day" --until vessels:5`

| Wall | Event-log hash | Events | Checks | Moves | Sim end | Violations |
|---|---|---|---|---|---|---|
| 358 s (5 min 58 s), 0.73 ms per event | `1bb3036832c3e6` | 491,753 | 401,145 | 9,163 (5 of 5 vessels) | day 3 20:35:13 (333,313 s) | 0 |

The hash differs from the 0.53.0 record (`10e8cbb0541010`, 489,566 events) because #267 (yard base heights, 0.54.0) moved the log. Against the 600 s criterion of spec #220 this machine has a 40 % margin.

### 2. CPU profile

`node --cpu-prof --import tsx src/sims/terminal-twin/cli/run.ts --preset "TTI Algeciras, peak day" --until vessels:5` (378 s of samples, same hash), summarised by a throwaway script (self time per function and file; inclusive time of stacks that contain a function or file).

| # | Cause | Share | Where |
|---|---|---|---|
| 1 | Invariant checks | 49.6 % inclusive (36.7 % self in `engine/invariants.ts`: the `check` functions 18.5 %, `slotsToCheck` 2.9 %, `custodyHolders` 1.4 %, `sharedCells` 1.4 %, `anyVesselFails` 1.1 %); the 411 full sweeps are 14.1 % inclusive | `checkInvariants` in `engine/simulation.ts` |
| 2 | Garbage collection | 13.0 % self | allocation under the invariants and the yard helpers |
| 3 | Reactors (`react`) | 30.7 % inclusive | see the subsystem rows below |
| 4 | Event-log hash and commit | `hashedJson` 3.0 %, `commit` 4.3 % inclusive | `engine/simulation.ts` |

Inclusive time per subsystem file (they overlap where one calls another): `asc.ts` 13.4 %, `loadPrep.ts` 10.5 % (`pumpLoadPrep` 10.1 %, 4.4 % self), `ascStorage.ts` 9.6 %, `ascDispatch.ts` 8.6 % (`maybeDispatchAsc` 7.9 %), `shc.ts` 7.7 %, `rehandle.ts` 5.7 % (`computeRetrievalRanks` 4.4 % self), `landside.ts` 5.0 %, `quay.ts` 3.2 %, `workPackages.ts` 3.2 %. Helpers: `landsideGraph.ts#hasLandside` 7.7 % inclusive (2.8 % self; it reaches `blockSpecs` and `blockSpec` in `yardLayout.ts`, 5.1 % each), `yardLayout.ts#reservedStacksOf` 3.5 % self, `reservations.ts` 2.9 %. Decision runtime 0.9 %, KPI collector 0.4 %.

Against the 0.5 profile (#221): invariants 54 % to 49.6 %, GC 20.4 % to 13.0 %. The stowage fixes (#234, #237) took `stowage.no-floating` and `stowage.cell-free` down; the unscoped invariants and the sweeps are what is left.

### 3. Per-invariant cost

A throwaway wrapper (scratchpad) timed every `INVARIANTS[i].check` call and the two `InvariantTracker` entry points with `performance.now()`, then ran the same peak day through `runCli`. The timers slow the run (397 s), so read shares. 400,751 incremental checks took 176.2 s (0.44 ms each) and 411 sweeps took 66.6 s (162 ms each, 27 % of tracker time): 242.8 s in the tracker. The invariant functions sum to 225.6 s, 92.9 % of that (within 10 %); the other 17.2 s (7.1 %) is the tracker's own scope building.

| Invariant | ms | Share | Calls (scoped) | Reads | What it scans |
|---|---|---|---|---|---|
| asc.wtp-handover | 25,611 | 11.4 % | 401,162 (0) | time | every ASC (`ascPoseAt`), then pads, then SHC positions |
| stowage.order | 24,488 | 10.9 % | 287,252 (286,841) | vessel, container | the slots of the touched vessels (tier below each filled load slot, 20 ft over 40 ft) |
| landside.waiting-off-road | 22,060 | 9.8 % | 401,162 (0) | equipment, time | every truck, with a road-zone point test for each waiting one |
| landside.segregation | 19,881 | 8.8 % | 393,315 (392,904) | equipment | touched trucks and SHCs against the block stacks and lane nodes, at every motion breakpoint |
| stowage.no-floating | 18,176 | 8.1 % | 287,252 (286,841) | vessel, container | the slots of the touched vessels |
| landside.stranded-truck | 15,775 | 7.0 % | 401,162 (0) | equipment, time | every truck at a stall, then the open jobs of its block |
| custody.single-owner | 15,556 | 6.9 % | 284,940 (284,529) | container | touched custody owners |
| asc.no-passing | 9,019 | 4.0 % | 393,315 (392,904) | equipment | ASCs of the touched blocks |
| hull.profile | 8,852 | 3.9 % | 287,252 (286,841) | vessel, container | the slots of the touched vessels |
| yard.no-double-occupied | 8,798 | 3.9 % | 284,940 (284,529) | yardSlot | touched yard columns |
| yard.no-mixed-length-overlap | 6,957 | 3.1 % | 284,940 (284,529) | yardSlot | touched yard columns |
| yard.no-floating | 5,825 | 2.6 % | 284,940 (284,529) | yardSlot | touched yard columns |
| yard.no-mixed-length-stack | 5,123 | 2.3 % | 284,940 (284,529) | yardSlot | touched yard columns |
| reservation.no-overlap | 5,092 | 2.3 % | 401,162 (400,751) | reservation | reservations made since the last check |
| landside.stall-exclusive | 3,971 | 1.8 % | 393,315 (0) | equipment | all trucks and stalls |
| hatch.laydown-stack-limit | 3,384 | 1.5 % | 393,315 (0) | equipment | all laydown bays |
| stowage.cell-free | 3,297 | 1.5 % | 287,252 (286,841) | vessel, container | the slots of the touched vessels |
| shc.waiting-positions | 3,173 | 1.4 % | 393,315 (0) | equipment | all SHCs |
| yard.no-progress | 2,908 | 1.3 % | 401,162 (0) | equipment, time | yard blocks (idle deadlock) |
| yard.reefer-powered | 2,871 | 1.3 % | 284,940 (284,529) | yardSlot | touched yard columns |
| yard.slot-bounds | 2,621 | 1.2 % | 284,940 (284,529) | yardSlot | touched yard columns |
| hatch.no-deck-load-on-missing-hatch | 2,255 | 1.0 % | 284,940 (284,529) | container | touched boxes |
| claim.single-holder | 2,225 | 1.0 % | 393,315 (0) | equipment | all claims |
| yard.stack-height | 2,158 | 1.0 % | 284,940 (284,529) | yardSlot | touched yard columns |
| sts.rail-order | 1,749 | 0.8 % | 401,162 (0) | time | all STS gantries |
| hatch.no-removal-with-boxes-on-top | 1,639 | 0.7 % | 393,315 (392,904) | equipment | touched hatch panels |
| landside.leaves-complete | 828 | 0.4 % | 393,315 (0) | equipment | all trucks |
| hatch.no-hold-access-through-closed-hatch | 642 | 0.3 % | 393,315 (392,904) | equipment | touched hatch panels |
| hatch.replace-own-hatch | 279 | 0.1 % | 393,315 (392,904) | equipment | touched hatch panels |
| hatch.no-lift-before-lashing-release | 227 | 0.1 % | 393,315 (392,904) | equipment | touched hatch panels |
| berth.no-overlap | 102 | 0.0 % | 20,153 (0) | vessel | on-quay vessels |
| hatch.no-departure-open | 30 | 0.0 % | 20,153 (19,742) | vessel | touched vessels |

What this says for #269 (its lever list was written from the 0.1 table):

- The ten unscoped invariants together are 36.4 % of invariant time. Three carry it: `asc.wtp-handover` 11.4 %, `landside.waiting-off-road` 9.8 %, `landside.stranded-truck` 7.0 %. `landside.stall-exclusive` (1.8 %) and `landside.leaves-complete` (0.4 %) are not worth a lever.
- Two costs are not in #269's list: `stowage.order` (10.9 %, now the dearest scoped invariant) and `landside.segregation` (8.8 %).
- The sweeps are 27 % of tracker time (411 sweeps of 162 ms): `DEFAULT_SWEEP_EVERY` is the cheapest single lever, but it changes when a violation in untouched state is reported.
- Outside the invariants: `hasLandside` (7.7 % of the profile) and `reservedStacksOf` (3.5 %) are lookups that could be cached per config.

### 4. Throughput breakdown

`pnpm run tt:profile "TTI Algeciras, peak day" --until 333314 --json <file>` (361 s wall; it runs the scenario itself and prints the same crane buckets `tt:sts` prints from a saved log).

Crane time, share of each crane's window from its first package to the end (`cycle` includes lifting and the gaps between packages; `reposition` and `done` include standing by between vessels):

| STS | Moves | Moves/h | cycle | hatch | lashing | ground | box | rail | reposition | done | Rail wait (s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| STS101 | 658 | 7.1 | 26 % | 2 % | 0 % | 0 % | 4 % | 3 % | 25 % | 41 % | 9,392 |
| STS102 | 803 | 8.7 | 31 % | 2 % | 0 % | 0 % | 3 % | 17 % | 0 % | 47 % | 56,086 |
| STS103 | 528 | 5.7 | 20 % | 1 % | 0 % | 0 % | 3 % | 6 % | 69 % | 0 % | 20,671 |
| STS104 | 1,348 | 14.7 | 54 % | 2 % | 0 % | 0 % | 2 % | 20 % | 21 % | 0 % | 67,691 |
| STS105 | 933 | 10.2 | 38 % | 2 % | 0 % | 0 % | 4 % | 24 % | 31 % | 0 % | 80,481 |
| STS106 | 1,515 | 16.5 | 58 % | 3 % | 0 % | 0 % | 5 % | 20 % | 7 % | 7 % | 65,089 |
| STS107 | 1,785 | 19.4 | 67 % | 3 % | 0 % | 0 % | 7 % | 4 % | 0 % | 18 % | 13,666 |
| STS108 | 1,593 | 17.3 | 59 % | 3 % | 1 % | 0 % | 6 % | 0 % | 0 % | 31 % | 1,077 |
| ALL | 9,163 | 12.5 | 44 % | 2 % | 0 % | 0 % | 4 % | 12 % | 19 % | 18 % | 314,153 |

- **Rail** is 11.9 % of crane windows at scale 1 (36 % in the 0.5 slice to 40,000 s, which covered only the busiest hours). The worst crane is STS105 with 80,481 s (the 0.53.0 record was 126,295 s).
- **Anchorage wait per vessel:** V001 0 s, V002 0 s, V003 (ULCV) 175,714 s, V004 (Panamax) 175,015 s, V005 (Feedermax) 268,337 s; mean 123,813 s.
- **Box waits (mean seconds per box):** discharge (4,915 boxes) yard 89.9, horizontal 47.5, STS 0.1; load (4,248 boxes) yard 44.6, horizontal 662.0, STS 387.6. The ten longest waits are all load boxes, up to 46,700 s.
- **SHC idle:** mean idle share over the run 85.0 % (`SHC busy` 15.0 %, empty travel ratio 0.667). 7 of 23 SHCs (SHC17 to SHC23) are never used, 15 of 23 are idle 90 % or more of the time, and only SHC01 to SHC03 are busy more than half of it. This is the "14 of 23 idle" point of #244 at scale 1: the same picture, work piles on the lowest-numbered SHCs.
- **ASC idle:** mean 80.6 % (utilisation 19.4 %); waterside ASC1 67.9 % idle, landside ASC2 93.3 %; per crane 61.3 % to 96.6 %.

### 5. Pre-fill share

From the pure planner, no run (`prefillOf(config, planCargo(config, config.seed), config.seed)` and `yardCapacityCells(config)`):

| Preset | Target | Cells placed | Share | Placements (20 / 40 / 40HC) |
|---|---|---|---|---|
| TTI Algeciras baseline | 60 % | 15,552 of 25,920 | 60.0 % | 9,172 (2,792 / 2,194 / 4,186) |
| TTI Algeciras, peak day | 75 % | 14,478 of 25,920 | 55.9 % | 8,631 (2,784 / 2,131 / 3,716) |

Unchanged from 0.53.0. Why the peak day stops short is measured on #270: the booked exports and empties stand on 80 % of the usable stacks at about 2.3 boxes high, and a filler may not stand on another group, so the yard is full by stacks with 11,000 cells free.

### Tooling found broken at this size

`tt:run --events <file>` died after the run with `RangeError: Invalid string length`: 491,753 events as one string is past V8's string limit, and `tt:sts` read the file the same way. Both now work in chunks (`cli/runCli.ts`, `cli/eventLines.ts`); the file content is unchanged.

## Step: where STS rail wait goes (#417, spec #355 stage 1)

Measured, not fixed: no engine change. ENGINE_VERSION 0.62.0, integration branch at `63d683a`, preset "TTI Algeciras, peak day", seed 99. Same machine class as #268 (4 cores, 15 GB, Node 22); each run alone under `scripts/bg.sh run --heavy`. Tool: `pnpm run tt:sts <events.jsonl> --rail-classes` (`engine/stsRailClasses.ts`); in both runs the classified seconds equal the `rail` bucket.

| Run | Command | Wall | Event-log hash | Events | Moves | Sim end | Violations | Rail wait (classified = bucket) |
|---|---|---|---|---|---|---|---|---|
| Full-size peak day, `TTI_MOVES_SCALE` 1 | `tt:run --preset "TTI Algeciras, peak day" --until vessels:5 --events f.jsonl` | 4 min 59 s | 104acba3ec2b2a | 476,590 | 9,163 | day 4 13:41:25 (394,885 s) | 0 (394,193 checks) | 216,130 s |
| 0.5 slice (local scale edit, reverted) | same, `--until time:40000` | 1 min 18 s | 10dbbee415782a | 108,394 | 940 | 40,000 s | 0 (73,769 checks) | 106,084 s |

The wall times include writing the event log (1.37 GB at scale 1).

### `tt:sts` bucket shares (all cranes, share of crane windows)

| Run | cycle | hatch | lashing | ground | box | rail | reposition | boom | done |
|---|---|---|---|---|---|---|---|---|---|
| Scale 1, to the fifth vessel | 36 % | 2 % | 0 % | 0 % | 2 % | 7 % | 35 % | 0 % | 18 % |
| 0.5 slice, to 40,000 s | 36 % | 2 % | 0 % | 0 % | 9 % | 35 % | 8 % | 0 % | 9 % |

At scale 1, `reposition` (35 %) is now five times `rail` (7 %); STS103 spends 76 % of its window repositioning and STS101, STS102, STS104, STS105 and STS107 between 33 % and 47 %.

### Rail-wait classes, scale 1 (216,130 s)

Waiting crane's package kind, blocker's package kind, vessel. `count` is the number of rail waits with seconds in the class. No wait fell between two packages (`pre-start`), and none was blocked by the quay end.

| Waiting | Blocker | Vessel | Seconds | Share | Count |
|---|---|---|---|---|---|
| hatch-replace | load | same | 93,080 | 43.1 % | 9 |
| hatch-replace | hatch-replace | same | 33,506 | 15.5 % | 5 |
| load | load | same | 30,881 | 14.3 % | 43 |
| load | discharge | same | 26,990 | 12.5 % | 6 |
| hatch-remove | discharge | same | 7,567 | 3.5 % | 1 |
| hatch-replace | discharge | same | 7,292 | 3.4 % | 4 |
| discharge | discharge | same | 6,754 | 3.1 % | 11 |
| hatch-replace | idle | n/a | 1,488 | 0.7 % | 5 |
| discharge | load | same | 1,427 | 0.7 % | 3 |
| hatch-replace | hatch-remove | same | 1,385 | 0.6 % | 2 |
| load | hatch-replace | same | 1,232 | 0.6 % | 6 |
| eight smaller classes | | | 4,528 | 2.1 % | 19 |

By waiting kind: hatch-replace 136,751 s (63.3 %), load 60,402 s (27.9 %), discharge 9,585 s (4.4 %), hatch-remove 9,392 s (4.3 %). Every wait is on the waiting crane's own vessel or behind an idle crane.

Top five cranes: STS106 122,660 s (top class hatch-replace / load / same, 55,384 s), STS105 33,465 s (hatch-replace / load / same, 27,999 s), STS102 27,693 s (hatch-replace / load / same, 9,590 s), STS107 17,630 s (load / load / same, 14,848 s), STS103 7,827 s (hatch-replace / discharge / same, 5,282 s).

- **Gate share** (waiting on load, pre-start included, blocker on discharge, same vessel): **12.5 %** (26,990 s), below the 40 % gate.
- **Lowest-bay share** (within the gate class, the waiting crane at the lowest bay of its craneSplit range): **100 %** (26,990 s). Load-only stretches with hatch covers on do exist, but they are a small part of the rail wait.

### Rail-wait classes, 0.5 slice to 40,000 s (106,084 s; baseline for stage 3's 25 % target)

| Waiting | Blocker | Vessel | Seconds | Share | Count |
|---|---|---|---|---|---|
| discharge | discharge | same | 95,982 | 90.5 % | 6 |
| discharge | load | same | 7,484 | 7.1 % | 1 |
| discharge | hatch-remove | same | 1,743 | 1.6 % | 2 |
| discharge | hatch-replace | same | 510 | 0.5 % | 1 |
| discharge | idle | n/a | 357 | 0.3 % | 1 |
| load | idle | n/a | 7 | 0.0 % | 1 |

Gate share 0 %, lowest-bay share 0 %. The slice covers the discharge-heavy first hours of V001 and V002; STS106 waits 37,147 s of its 37,283 s window (0 moves), STS105, STS107 and STS108 between 16,336 s and 21,061 s, all behind a discharging neighbour on the same ULCV.

### Load boxes into cells a discharge box left (#203 cell reuse, scale 1)

Per vessel: load boxes, how many went into a cell (bay, row, tier) a discharge box of the same vessel left, and how many could have, counted by shape (a 40 ft load needs a 40 ft discharge cell, a 20 ft load one half of a 20 ft discharge cell; no tier order, ROB or timing limit, so an upper bound). Throwaway script, not in the repo.

| Vessel | Loads (40 / 20) | Discharge cells (40 / 20) | Reused | Could have | Size mismatch | Not reused, in a bay with discharge | Not reused, load-only bay |
|---|---|---|---|---|---|---|---|
| V001 | 283 (206 / 77) | 169 / 45 | 133 (47.0 %) | 246 (86.9 %) | 37 | 150 | 0 |
| V002 | 1,800 (1,259 / 541) | 1,481 / 310 | 981 (54.5 %) | 1,800 (100 %) | 0 | 819 | 0 |
| V003 | 1,438 (980 / 458) | 1,074 / 257 | 801 (55.7 %) | 1,438 (100 %) | 0 | 637 | 0 |
| V004 | 443 (317 / 126) | 478 / 107 | 278 (62.8 %) | 443 (100 %) | 0 | 165 | 0 |
| V005 | 284 (200 / 84) | 198 / 40 | 157 (55.3 %) | 278 (97.9 %) | 6 | 127 | 0 |
| All | 4,248 | | 2,350 (55.3 %) | 4,205 (99.0 %) | 43 | 1,898 | 0 |

Reasons for the rest: 43 boxes are a size mismatch; none went to a ROB-only bay (every load that missed a freed cell sits in a bay that had discharge); the other 1,898 went to a cell no discharge box used, in the same bays, so the planner took a never-used cell where a freed one of the same shape existed. The script does not split that group further by stack or tier order. No load went into its cell before the discharge box left it.

### Outcome for #355

The gate is not met (12.5 % against 40 %), so `descending-load` is not built. The table points at hatch waits: 63.3 % of the rail wait is a crane waiting to replace hatch covers, 43.1 % of it behind a neighbour still loading on the same vessel. The strategy it supports is one aimed at hatch waits (replace covers in an order or at a time that does not need the bay a loading neighbour holds), targeting the 63.3 % hatch-replace share, with the 43.1 % hatch-replace / load class as its first target. Cell reuse (55.3 % against 99.0 % possible) is well below possible: a separate issue, kept out of #355.

## Step: `cranePlan` becomes the decision point (#418, spec #355 stage 2)

ENGINE_VERSION 0.62.0 to 0.63.0. The decision record changed (`cranePlan` request with packages, reply with package ids), the plan did not: `as-today` gives each crane its share of the package creation order. Before: integration tip `85f21dc`; after: this ticket. Same machine class as #417, each run alone under `scripts/bg.sh run --heavy`, preset "TTI Algeciras, peak day", seed 99, `--until vessels:5`, no event file.

| Run | Wall | Event-log hash | Events | Moves | Sim end | Violations | Per-STS rail wait (STS101 to STS108, s) |
|---|---|---|---|---|---|---|---|
| Before (0.62.0) | 4 min 49 s | 104acba3ec2b2a | 476,590 | 9,163 | day 4 13:41:24.977 | 0 (394,193 checks) | 4,122.397 / 27,723.342 / 7,826.549 / 338.089 / 33,464.529 / 122,671.926 / 17,635.931 / 2,395.151 |
| After (0.63.0) | 4 min 51 s | 155ec6e04ba50d | 476,590 | 9,163 | day 4 13:41:24.977 | 0 (394,193 checks) | identical |

The two run summaries differ only in the hash and the handler line (`craneSplit strategy:balanced-moves` before, `cranePlan strategy:as-today` after). In all 34 golden fixtures every summary field (moves, sim end, events, per-STS rail wait and the other KPIs) is unchanged; only `eventLogHash` and the handler entry moved.

## Step: `hatch-clear`, the first reordering `cranePlan` strategy (#419, spec #355 stage 3)

Opt-in: no engine change, no golden moved, ENGINE_VERSION stays 0.63.0, the TTI default stays `as-today`. Target (owner): at least 25 % less rail wait than `as-today` on the full-size peak day to the fifth vessel, 0 violations. #417 put 63.3 % of that rail wait on cranes waiting to put hatch covers back (`hatch-replace`), 43.1 % behind a neighbour still loading on the same vessel.

**Root cause found.** Removed panels go to the nearest laydown bay with room (25 m apart, one hatch each, three panels high), so a ULCV hatch of four panels takes two laydown bays, and with two or three bays per crane two neighbours' open hatches compete for the same laydown bays. The later hatch spills its panels 40 to 50 m away, in front of the neighbour (V002 H09 of STS105 at 372 m went to the laydown bay at 325 m, where STS104 then loaded bay 5 at 316 m for hours). Putting the panels back waits until the neighbour's whole hold-load package ends.

**Strategy.** `hatch-clear` (`engine/decisions/hatchClearPlan.ts`) keeps the `as-today` split and each bay's internal order, and picks per crane ascending or descending bays (bay by bay both ways; with hatch covers on, as on the TTI presets, ascending is today's order). It scores every direction set (2^n, n up to 10) on the estimator's times with a simulated laydown (the engine's claim rule): a hatch move whose laydown bay is within `stsMinSpacingM` of a neighbour standing on that side costs the rest of that neighbour's package, plus the seconds two neighbours are planned closer than the spacing. Each set is scored under three pace cases (estimator; even cranes 1.5 times slower; odd cranes 1.5 times slower; `PACE_SLOW_FACTOR`), and a set must beat today's order by at least 1,800 s and 10 % (`MIN_GAIN_S`, `MIN_GAIN_SHARE`, strategy params since the #355 review). The laydown pitch and stack limit come from the request's `laydown` (the scenario's station spacing and the class's `laydownStackLimit`), not constants.

Cycles (each one peak-day run under `scripts/bg.sh run --heavy`, seed 99, `--until vessels:5`, event file written):

| Run | Wall | Event-log hash | Events | Moves | Sim end | Violations | Rail wait (`tt:sts`) | hatch-replace (all blockers) | hatch-replace / load |
|---|---|---|---|---|---|---|---|---|---|
| `as-today` (0.63.0, #417 classes) | 5 min 6 s (no event file) | 155ec6e04ba50d | 476,590 | 9,163 | day 4 13:41:24.977 (394,885 s) | 0 (394,193 checks) | 216,130 s | 136,751 s | 93,080 s |
| Cycle 1: best direction set on the estimator alone | 5 min 47 s | 01899b326073df | 478,756 | 9,163 | day 4 10:36:05.363 (383,765 s) | 0 (396,041 checks) | 229,827 s (+6.3 %) | 47,127 s | 29,650 s |
| Cycle 2 (shipped): three pace cases, clear win needed | 5 min 34 s | 0f562b3755455c | 479,533 | 9,163 | day 4 03:17:14.141 (357,434 s) | 0 (396,569 checks) | **195,007 s (-9.8 %)** | 70,313 s (-48.6 %) | 56,790 s (-39.0 %) |

Cycle 1 flipped STS105 and STS106 on V002 and V003; V002 improved (rail wait 91,151 to 69,788 s, finish 48:29 to 38:40) but V003 got worse (85,355 to 119,155 s), with new `hatch-remove` and `load / hatch-remove` waits where a descending crane met its neighbour at the start. Cycle 2 keeps V003 (and V001, V004, V005) on today's order and flips only V002 (STS105 bays 9, 7; STS106 bays 12, 11).

Cycle 2 against `as-today`:

- `tt:sts` buckets, all cranes: cycle 40 % (36 %), rail 7 % (7 %), reposition 32 % (35 %), done 15 % (18 %); 11.6 gross moves per hour (10.5).
- Per-STS rail wait (STS101 to STS108, s): 4,146 / 26,960 / 9,550 / 22,008 / 49,920 / 62,476 / 17,675 / 2,320 (as-today 4,122 / 27,723 / 7,827 / 338 / 33,465 / 122,672 / 17,636 / 2,395).
- Plan accuracy, rail wait per vessel (s): V001 17,789 (16,449), V002 69,788 (91,151), V003 84,611 (85,355), V004 0 (0), V005 22,868 (23,223). Predicted conflict stays 0 s on V001 and V002, far from the measured rail wait: the estimator follow-up below.

Rail-wait classes, cycle 2 (195,007 s):

| Waiting | Blocker | Vessel | Seconds | Share | Count |
|---|---|---|---|---|---|
| hatch-replace | load | same | 56,790 | 29.1 % | 7 |
| load | load | same | 53,420 | 27.4 % | 58 |
| load | discharge | same | 49,161 | 25.2 % | 8 |
| hatch-replace | discharge | same | 7,962 | 4.1 % | 3 |
| hatch-remove | discharge | same | 7,414 | 3.8 % | 1 |
| discharge | discharge | same | 6,563 | 3.4 % | 11 |
| hatch-replace | hatch-replace | same | 3,073 | 1.6 % | 4 |
| twelve smaller classes | | | 10,624 | 5.4 % | 39 |

**0.5 slice** (`TTI_MOVES_SCALE` 0.5 by a local edit, reverted; `--until time:40000`): `hatch-clear` keeps today's order on V001 and V002 there, so the run equals `as-today` in every number (940 moves, 106,083 s rail wait, 90.5 % discharge / discharge, 0 violations; only the event-log hash differs, since the decision log names the strategy).

**Outcome.** Target missed: -9.8 % against -25 %. Hatch-replace waits fall by almost half, but load / load and load / discharge waits (the cranes' own order, not covers) take over as the next 52.6 %. What is left of hatch-replace / load sits on boundary bays whose cranes meet at the end of their ranges (STS106 on V003 H13, STS105 on V002 H07, STS102 on V001 H06 and V005 H04). Direction alone cannot move it, and the estimator (mean start error 1.4 to 14 thousand s) cannot time it. Next levers, not built: a laydown claim that avoids a neighbour's range (engine change), a split that leaves a bay gap at each boundary, and an estimator calibrated from measured crane pace.

## Step: the peak-day truck slowdown after the road moved back (ENGINE_VERSION 0.79.0 to 0.80.0)

**Question.** 0.77.0 moved the terminal road 4.5 m away from the stalls so that parked cabs stay off it. Peak-day truck turnaround looked worse (about 46 to 50 minutes in 5 rough runs). Is that real, and why?

**Method.** Preset "TTI Algeciras, peak day", moves scale 0.1, seeds 1 to 7 and 99, the same seeds in every variant, on the 0.79.0 engine: `ROAD_GAP_M` 10 (the road as before 0.77.0), 14.5 (0.79.0), and 14.5 with the 0.80.0 road release. Turnaround is `landside.totalTurnaroundS.mean`; differences are paired by seed against 0.79.0, with 95 % confidence intervals.

| Variant | Turnaround, first 4 h | Difference | Trucks out in 4 h | Turnaround, 12 h | Difference |
|---|---|---|---|---|---|
| Old road, 10 m | 56.5 min | -4.4 +/- 0.7 min | 475 | 46.5 min | -3.4 +/- 3.7 min |
| 0.79.0, 14.5 m | 60.9 min | | 455 | 49.9 min | |
| 0.80.0, 14.5 m, road released when the cab is off it | 57.7 min | -3.2 +/- 1.6 min | 469 | 46.1 min | -3.8 +/- 3.8 min |

At moves scale 1 (seed 1, first 4 h) 0.80.0 gives 57.4 min against 59.5 min.

**Cause.** The slowdown is real. The longer reverse takes only 2.25 s more (25.8 s to 28.1 s from the set-up point), but a reversing truck shuts the only inbound road, which every truck in and out uses, and that road is the bottleneck: trips start only when their whole way is clear, so a truck stands about 40 s at the kiosk and holds its gate lane. The gate passes about 115 trucks/h against 216/h booked in the first two hours, so the queue multiplies the 2 s into minutes. Of the 61 minutes, 53 are the gate queue; stalls and holding positions are not short.

**Fix.** The road was held until the truck had stopped. With the road moved back the cab is off it 1.5 m earlier, so the hold now ends there (about 1.4 s earlier). The road geometry and the reverse itself are unchanged.

**Not built.**

- Trucks passing a reversing truck: in a what-if where the reverse does not hold the road at all, turnaround in the first 4 h falls to 29.5 min (seeds 1, 2, 3 and 99). The road is drawn 7 m wide, two lanes, but the engine drives it as one. This is an upper bound: a real reverse still sweeps both lanes for part of the time.
- The teardrop loop as two zones: about 1.7 min less, but a truck coming out of the loop would swing across one going in.

## Step: straddles keep clear of the cranes' legs (ENGINE_VERSION 0.80.0 to 0.81.0)

**Question.** Shuttle carriers drove straight through the legs and bogies of standing cranes. What does keeping them clear (`engine/craneClearance.ts`) cost in driving time and throughput?

**Method.** The TTI presets on both engines with the same seeds, differences paired by seed with 95 % confidence intervals: "TTI Algeciras baseline", 12 h, seeds 1 to 8; "TTI Algeciras, peak day", 12 h, seeds 1 to 4. Contacts are counted once a second between the drawn SHC body and each crane bogie as plan rectangles, one per SHC, crane and rail while it lasts.

| Contacts between SHCs and bogies | 0.80.0 | 0.81.0 |
|---|---|---|
| Baseline, 6 h, seed 2026 | 747 | 0 |
| Baseline, 6 h, seed 1 | 863 | 0 |
| Baseline, 6 h, seed 2 | 897 | 0 |
| Peak day, 3 h, seed 1 | 615 | 0 |

| KPI | Baseline 0.80.0 | 0.81.0 | Difference | Peak day 0.80.0 | 0.81.0 | Difference |
|---|---|---|---|---|---|---|
| Driving time per SHC job | 131.8 s | 141.8 s | +10.0 +/- 1.8 s | 132.3 s | 137.6 s | +5.3 +/- 3.2 s |
| Loaded distance per job | 251 m | 302 m | +51 +/- 6 m | 241 m | 273 m | +31 +/- 7 m |
| Empty distance per job | 350 m | 400 m | +49 +/- 7 m | 363 m | 402 m | +39 +/- 20 m |
| SHC reservation wait per job | 6.3 s | 4.1 s | -2.2 +/- 0.4 s | 7.9 s | 4.2 s | -3.7 +/- 0.9 s |
| Moves in 12 h | 1,350 | 1,354 | +4 +/- 15 | 1,901 | 1,914 | +13 +/- 52 |
| Gross moves per hour per STS | 22.76 | 22.72 | -0.04 +/- 0.49 | 22.19 | 22.37 | +0.18 +/- 0.72 |
| Truck turnaround | 14.05 min | 13.88 min | -0.17 +/- 0.39 min | 36.63 min | 36.62 min | -0.01 +/- 0.89 min |
| STS wait for a ground position, all cranes | 7.51 h | 7.59 h | +0.08 +/- 0.75 h | 22.06 h | 22.53 h | +0.47 +/- 1.91 h |
| STS wait for straddles to cross, all cranes | | 0.39 h | +0.39 +/- 0.07 h | | 0.25 h | +0.25 +/- 0.09 h |

The baseline to its end (seed 2026, four vessels, 4,624 moves both times) takes 37.9 h against 37.7 h; one seed, so not a measured slowdown. No invariant violations in any run.

**Outcome.** Each job drives about 70 to 100 m further, and throughput, crane rate and truck times do not change measurably. The SHCs also wait less for each other's zones; why was not measured.

**Side effect.** `paired-dual-cycle` pairs jobs within `PAIRING_RADIUS_M` (150 m) of route, and routes out of a lane are now longer, so it finds fewer pairs: in `shc-paired-dual-cycle` over 2,400 s it still changes seeds 2 and 3 but no longer seed 1. The TTI presets use `chained-nearest` and are not affected. The default is unchanged.

**Not built.** Crossing between a crane's own landside legs. It might win back part of the extra distance; whether an SHC can turn into the lane there without touching a bogie was not tried.

## Step: trucks reverse off the road (ENGINE_VERSION 0.81.0 to 0.82.0)

**Question.** A truck reversing into its stall shut the one inbound road (see the 0.80.0 step above). What does it gain to move the road back and give each block a manoeuvring lane, with a wide turnaround at the end and corners taken rolling?

**Method.** "TTI Algeciras, peak day" on both engines with the same seeds, differences paired by seed with 95 % confidence intervals. First 4 h: moves scale 0.1, seeds 1 to 7 and 99. 12 h: moves scale 0.1, seeds 1 to 4.

| KPI | 4 h, 0.81.0 | 0.82.0 | Difference | 12 h, 0.81.0 | 0.82.0 | Difference |
|---|---|---|---|---|---|---|
| Truck turnaround | 57.9 min | 18.8 min | -39.1 +/- 0.9 min | 44.4 min | 17.2 min | -27.3 +/- 14.1 min |
| Trucks out | 470 | 558 | +88 +/- 6 | 1,276 | 1,278 | +1 +/- 2 |
| Longest gate queue | 175 | 49 | -127 +/- 5 | 174 | 56 | -119 +/- 25 |
| Gate queue wait | 49.2 min | 7.9 min | -41.2 +/- 1.1 min | | | |
| Internal drive | 75.3 s | 76.6 s | +1.3 +/- 0.9 s | | | |
| Service at the stall | 151 s | 243 s | +92 +/- 18 s | 247 s | 255 s | +8 +/- 33 s |
| Moves | | | | 889 | 913 | +25 +/- 72 |

At moves scale 1 (seed 1, first 4 h) turnaround falls from 58.0 to 18.1 min. No invariant violations in any run.

**Outcome.** The gate queue was the road. Over 12 h the same trucks are handled either way, so what falls is their wait. In the first 4 h trucks now arrive at the stalls faster than the ASCs clear them, so service there takes longer. Crane moves do not change measurably. The parts (lane, turnaround, rolling corners) were not measured apart.

## Step: booked trucks do the job they booked (#525, ENGINE_VERSION 0.82.0 to 0.83.0)

**Question.** On the peak day 71 % of the trucks brought an empty instead of the job they booked: no ship could take an export and no import was ready. What do truck times look like with the booked mix of jobs?

**Change.** Trucks bring exports for ships calling after the simulated day; 75 % of the starting imports are ready at t = 0; a job that cannot be done is swapped while booking; the starting imports are spread over all blocks.

**Method.** "TTI Algeciras, peak day", moves scale 1, first 4 h, seeds 1 to 7 and 99 on both engines, differences paired by seed with 95 % confidence intervals. The full day (to the fifth vessel) is one seed, 99.

| KPI, first 4 h | 0.82.0 | 0.83.0 | Difference |
|---|---|---|---|
| Trucks that brought an empty instead (of 576) | 407 | 0 | -407 +/- 6 |
| Truck turnaround | 17.3 min | 19.9 min | +2.6 +/- 0.6 min |
| Trucks out | 561 | 561 | 0 +/- 2 |
| Longest gate queue | 48 | 41 | -7 +/- 4 |
| Service at the stall | 178 s | 400 s | +221 +/- 35 s |
| Boxes dropped / collected | 460 / 107 | 342 / 372 | -118 +/- 6 / +265 +/- 12 |
| Yard rehandles | 408 | 554 | +146 +/- 29 |
| Crane moves | 695 | 660 | -35 +/- 23 |

| Full day, seed 99 | 0.82.0 | 0.83.0 |
|---|---|---|
| Drop export / dual / pick import / pick empty / drop empty | 0 / 0 / 260 / 182 / 1,186 | 476 / 343 / 368 / 221 / 220 |
| Brought an empty instead | 1,008 of 1,628 | 0 of 1,628 |
| Swapped while booking | not possible | 170 (10.4 %), the first at 18:40 |
| Truck turnaround, mean / longest | 13.7 / 93 min | 15.3 / 66 min |
| Fifth vessel done | 72.0 h | 71.0 h |
| Crane moves | 9,163 | 9,163 |

No invariant violations in any run.

**Share of imports ready.** Bookings swapped over the day on seed 99, from the booking plan alone: 33 % at a share of 0, 26 % at 25, 18 % at 50, 10 % at 75, 6 % at 90, 3 % at 100. At 75 the first swap is in the evening. The yard holds fewer imports than the day's trucks ask for, so some swaps remain at any share.

**Where the imports stand.** Grouped, the pre-fill had put all 844 of them in B13, B15 and B16. With the booked mix and that yard (seed 99, half the imports ready) turnaround in the first 4 h was 78 min and 334 trucks were still queueing; spread over the 16 blocks it is about 20 min.

**Older figures.** Every peak-day truck time in this file and in `realistic-volume-reports.md` measured before 0.83.0 comes from the skewed mix of mostly empty drop-offs, the 0.80.0, 0.81.0 and 0.82.0 steps above included. Both sides of those comparisons had the same mix, so their direction probably holds, but not their minutes. "TTI Algeciras baseline" had no exports or dual visits either (0 of 351 trucks in 12 h, now 195 of 402).

**Not explained.** The crane moves lost in the first 4 h: the yard cranes now also dig out and hand over 265 more boxes to trucks, which probably delays the quay. Over the full day the same moves are done.

## Step: setting up a pre-filled yard (#618, ENGINE_VERSION 0.94.0)

**Question.** Where do the 22 s go that London Gateway's peak day takes to set up, and what does a player wait?

**Method.** 4-core cloud machine, full-size day, one run each. Engine: `createSimulation` in Node, sweep-only checks. Player: `__tt.load` in headless Chromium on the smoke build, low quality, render off.

| London Gateway, peak day | Before | After |
|---|---|---|
| Engine set-up | 21.7 s | 9.7 s |
| Player's wait from load to ready | 18.1 s | 11.0 s |
| Longest freeze of the page in it | 3.1 s | 2.3 s |
| Event-log hash | `1565d7434c97fa` | `1565d7434c97fa` |

TTI's peak day: the player's wait went from 6.7 s to 5.4 s. The set-up hash and the scene's yard plan are the same as before for all seven presets.

**Where it went.** The set-up logs 65,000 events, 2.3 thousand million characters of JSON. Looking each filler box up from the start of the list took about 5.4 s, turning requests into text 6.6 s, hashing 3 s. Of the 9.7 s left, hashing is 2.8 s.
