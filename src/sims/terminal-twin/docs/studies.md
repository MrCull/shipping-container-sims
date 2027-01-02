# What-if studies: crane splits, a stopped yard crane, forecasts

Checked against ENGINE_VERSION 0.100.0.

Read this when you use or change `pnpm run tt:study`, the study window in the app, or anything in `study/`. Each study answers
one question about one run. To find out which setting is better in general, over many seeds, use [experiments.md](experiments.md).

| Study | Question | Core | In the app |
|---|---|---|---|
| `cranes` (#663) | Would another split of the bays, one crane fewer, or one bay that changes cranes during the work finish this ship earlier, and what does it cost the others? | `study/cranes.ts#runCraneStudy`, `craneAlternatives.ts`, `craneSeeds.ts` | Crane plan of a ship: **Try other crane splits** |
| `outage` (#664) | What does it cost when one crane of a twin block stands still, and does it help to send new import boxes elsewhere? | `study/outage.ts#runOutageStudy`, `queue.ts` | Page of a yard crane with a partner: **What if this crane stops?** |
| `forecast` (#665) | How far off are the forecasts of a ship's finish, and how wide a range covers 80% of them? | `study/forecast/` | Crane plan, final report: **How good are these forecasts?** |

## Same start, other choice

- `study/common.ts` holds what they share. `startRun` starts a run, `replayTo` takes it to a recorded point and stops with a
  `StudyError` when its event count, time or hash is another one. `forkOf(sim)` takes one snapshot there, and every arm is
  restored from it: the run up to that point is made once, and ships, bookings, random streams and policies are the same for all.
- The arms run one after another, and each run is let go before the next starts: a full London Gateway day needs about 5 GB. A
  result therefore holds figures, never a simulation.
- The run on screen is never touched. The app sends its scenario, seed and point to `worker/study.worker.ts`; closing the
  window ends that worker, and so does **Stop**. Where the shown run is used as the control, its hash must match (`checkKnown`).
- **Progress** (`progress.ts`, #685): every run tells what it is for and how far it is, at most four times a second: by its box
  moves or its clock, whichever is further, from where the run started. Each run weighs as much as its work, and the
  share never goes back. It only reads the run.
- **How long it will take** (`estimate.ts`): a run costs about its box moves to the power 1.5. That held against runs of 80 to
  4,500 moves, but another computer can be twice as fast or slow, so the window shows a range. The pace of a finished study
  is kept in this browser (`modules/studyPace.ts`) and makes the next range closer.
- Policies are never changed for the process (`setReplanPolicy` is not used), so two studies cannot affect each other.

## Crane splits

- **Point**: the first accepted `cranePlan` reply with work in it. Empty replies (wait for cranes) are replayed as they were.
- **Candidates** (`craneAlternatives.ts`): for the same cranes, one outermost bay across each boundary, both ways; and one
  crane fewer, split over the neighbouring cranes nearest the ship that reach every bay (none: listed as refused). Each goes through `validateSplit` and `validatePlan`; duplicates and refusals are counted
  with their reason.
- **Order** before running: estimated finish, predicted conflict seconds, packages with another crane, a stable key. At most
  three run, and the control always does. A candidate without an estimate is listed apart.
- **Estimate** (`sim.estimateCranes`): always the rail walk, so cranes that wait for each other count, and 20 ft boxes are
  taken from where they lie, about 3 m off the middle of the bay: two cranes two bays apart then have too little room. The
  cycles are the measured ones where the scenario has `quay.planPace` (TTI), else nominal without waits for boxes. Nominal
  estimates are far too early and can put close candidates in the wrong order, so only the runs decide. The crane plan
  window itself keeps its own times (`readCranePlan`), which on a nominal terminal leave these waits out.
- **Verdict** (`compareArm`): `improvement` only when the ship's last package ends earlier, no ship of the same set leaves later,
  the same boxes were moved and the run is clean. Else `trade-off`, `tie`, `no-gain`, `incomplete` or `invalid` (also when
  trucks were due at other times).
- **The same trucks**: the control writes down every truck from the plan on (`sim.recordTrucks`), and each other run gets them at
  the same times, for the same thing and the same box (`sim.followTrucks`). Where that box is not in the yard yet, the truck
  takes another that no later truck comes for, or brings an empty when there is none; `arm.trucks` counts both. After the control's last truck
  the draws are the run's own. One seed is still one day: a difference of a few minutes can be chance.
- **For the charts**: `arm.cranes[].spans` holds when each crane worked which bay and when it stood still for a neighbour.
- **A bay that changes cranes during the work** (`--transfer`, `runTransferTrial`): looked for inside the control run, and only
  given a run of its own when there is one. The control is followed to each
  `WorkPackageCompleted`. Once the release it set off is answered, the study looks for an untouched bay beside the
  boundary that saves `MIN_TRANSFER_GAIN_S` (60 s) by the estimate, with only what is known then. One transfer at
  most; the engine's rules for it are in [subsystems/quay.md](subsystems/quay.md), **Moving one bay during the work**.

## A yard crane that stops

- Three arms from one point: A as it is, B with the stop, C with the stop and `divert`. The engine side is in
  [subsystems/yard.md](subsystems/yard.md), **A crane that is out of service**.
- **Measures**: completed and outstanding moves, yard jobs open, extra job-seconds in the queue (`excessJobSeconds`), truck visits
  with the trucks still there, boxes that missed their train, what the other crane could reach and how long it was blocked, and
  boxes diverted, without another block, and sent back.
- **Recovery** (`queueRecoveryS`): from the repair until the queue has stayed within two jobs of arm A's for ten minutes
  (those ten minutes included; both are trial values). `not-observed` is a result, not a zero.
- **Trucks must be booked.** Without appointments each truck's arrival is drawn after the one before it, so the three arms would
  not get the same trucks. Such a scenario is refused (`random-trucks`): this study does not use `followTrucks` yet.
- `--json` saves the request with the result, and `--replay` makes it again: same hashes, or an error.

## How good the forecasts are

- **Two forecasts a ship**: when it gets its cranes, and exactly an hour later if it is not done by then.
  `capture.ts` writes them down at that moment, and the outcome apart, so nothing known later can get in.
- **Beside it**: the usual rate, moves to do at the pace earlier ships with as many cranes had.
- **Days** go to one of three groups: fit (the rate), calibration (the errors) and test (judged). A whole demand day is in one
  group. Another seed of the same demand is the same day, and in a shift file so are two shifts that start on one date.
  Made-up days are all different: too little work to vary is refused before anything runs (`too-few-days`).
- **Order of the days**: the groups run in step, rates first, so a study that is stopped in the app can judge the days it has
  (`partial`). A day whose run breaks a rule is left out and listed (`data.failed`); with no judged day left it is an error.
- **Days to start with** in the app: 5, 20 and 10, or 2, 0 and 4 where that would take over half an hour. Fewer than 20 days
  to learn the errors means no range.
- **Range**: the 10% and 90% points of the calibration errors per terminal, workload, moment and forecast, and only from 20 days
  (`MIN_CALIBRATION_DAYS`) or more. Score: width plus ten times what lies outside, lower is better.
- **Made-up days** (`simulate.ts#demandDay`): calls 70% to 100% of their size and up to an hour earlier or later. They show how
  the forecast does against the simulator, not against a real quay, and every report says so (`basis`).
- **Shift file** (`shiftFile.ts`, `--write-example` writes one): plans, forecasts and outcomes of real or made-up shifts. It is
  read strictly, in the browser or the CLI, and sent nowhere. Use made-up ids for boxes, ships and trucks. A file can be
  judged, but **a run cannot start from its inventory**: the engine has no start from a list of boxes in the yard.
- Unfinished ships are counted, never given a made-up finish.

## Commands

```
pnpm run tt:study cranes --fixture crane-split-4sts --vessel V001 --seeds 1,2,3 --transfer --json /tmp/c.json
pnpm run tt:study outage --preset "TTI Algeciras, peak day" --asc B05-ASC1 --at 3600 --horizon 9000 --json /tmp/o.json
pnpm run tt:study outage --replay /tmp/o.json
pnpm run tt:study forecast --preset "TTI Algeciras baseline" --moves-scale 0.3 --days 5,20,10 --json /tmp/f.json
pnpm run tt:study forecast --shifts my-shifts.json
```

All flags: `pnpm run tt:study --help`. What is running is shown on stderr. Exit code 0, 1 when the study cannot be made, 2 for wrong use. One full London Gateway
run takes about four minutes, so do not put such a study in a test. Measured results: [reports/studies-report.md](reports/studies-report.md).

## Tests

`tests/bay-transfer.test.ts`, `tests/asc-outage.test.ts`, `tests/study-*.test.ts`, `tests/components/study-dialog.test.ts` and, in a
browser, `pnpm run test:smoke --project=dev --grep "studies"`.
