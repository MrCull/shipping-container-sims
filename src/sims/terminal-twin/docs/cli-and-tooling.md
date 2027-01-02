# CLI and tooling

Checked against ENGINE_VERSION 0.101.0.

Read this when you run or change a `pnpm run tt:*` command or a file in `cli/`, need a flag, an output format or an
exit code, or want to run heavy jobs (peak-day runs, the smoke suite) without colliding with other agents.
Which command proves which kind of change is in
[proving-changes.md](proving-changes.md); this file is the reference behind it.

## Overview

All `tt:*` scripts run TypeScript with `tsx` (no build). `cli/` is Node-only and type-checked by
`tsconfig.tools.json`, not the app tsconfig. Each command is an entry file (sets `process.exitCode`) over a logic
module that takes `argv` and a `print` callback, so tests call the logic directly (`tests/cli.test.ts`,
`tests/cli-kpi.test.ts`, `tests/cli-profile.test.ts`, `tests/benchmark.test.ts`).

A throwaway probe: [proving-changes.md](proving-changes.md), **Any other question to the engine**.

| Script | Entry -> logic | What it does |
|---|---|---|
| `tt:run` | `cli/run.ts` -> `cli/runCli.ts#runCli` | Headless run of a fixture, preset, JSON config or snapshot |
| `tt:diff` | `cli/diff.ts` -> `cli/diffCli.ts#runDiffCli` | First diverging event between two logs or two runs |
| `tt:experiment` | `cli/experimentRun.ts` -> `cli/experimentCli.ts#runExperimentCli` (core: `cli/experiment.ts#runExperiment` over `experiment/`) | Run configs x seeds in parallel under the heavy lock and compare each config with the baseline, paired by seed (spec #309) |
| `tt:study` | `cli/study.ts` -> `cli/studyCli.ts#runStudyCli` (core: `study/`) | What-if studies of one run: `cranes`, `outage`, `forecast` ([studies.md](studies.md)) |
| `tt:external` | `cli/external.ts` -> `cli/externalCli.ts#runExternalCli` (core: `external/`; HTTP: `cli/externalHttp.ts`) | Shuttle jobs picked by a local service: `record`, `replay` offline, `compare` ([external-dispatch.md](external-dispatch.md)) |
| `tt:golden` | `cli/golden-cli.ts` -> `cli/golden.ts#runGoldenCli` | Check or rewrite fixture golden summaries |
| `tt:fixtures` | `cli/build-fixtures.ts` | Regenerate every fixture JSON from `definitions.ts` |
| `tt:sts` | `cli/sts.ts#runStsCli` | STS productivity buckets from a saved event log; `--rail-classes` classifies the rail wait (#417) |
| `tt:plan` | `cli/plan.ts` -> `cli/planCli.ts#runPlanCli` | A vessel's crane plan as a text table with predicted conflict windows; `--until` adds actual times and plan accuracy (#288) |
| `tt:profile` | `cli/profile.ts` -> `cli/profileCli.ts#runProfileCli` | Where a run's time goes (hourly moves, idle shares, box waits) |
| `tt:cpu` | `cli/cpuProfile.ts` -> `cli/cpuProfileCli.ts#runCpuProfileCli` | Which code takes the computer's time, and the speed (sim seconds per wall second) |
| `tt:baseline` | `cli/baselineCli.ts` -> `cli/baseline.ts#baselineMain` (+ `cli/headlessPose.ts`, `tests/browser/terminal-twin-baseline.smoke.ts`) | Frame-rate baseline (#246): posing ms per frame at the Overview camera in Node, plus achieved sim s per wall s per speed step x60 to x3600 for the engine in its worker in headless Chromium, no rendering. Local only, heavy (run it under `scripts/bg.sh run --heavy`). `--skip-rate` / `--skip-posing` / `--out <file>`. Numbers go in `docs/optimising/frame-rate.md` |
| `tt:bench` | `cli/bench.ts` -> `cli/benchCli.ts#benchMain` (+ `cli/benchmark.ts`) | Engine speed benchmark against `perf/baseline.json` (local only) |
| `tt:assets` | `cli/assets/build.ts` | Regenerate GLB assets with Blender `bpy` |
| `tt:assets:check` | `cli/assets/check.ts` -> `cli/assets/budgetCheck.ts#runBudgetCli` | Asset budget check (CI) |
| `tt:assets:shots` | `cli/assets/screenshots.ts` | Screenshot every asset per LOD in the dev asset viewer |
| `tt:looks` | `cli/looks.ts` | The same ten views of the TTI baseline (day, dusk, night), or your own cameras, for a before and an after, and the two side by side |
| `tt:window` | `cli/window.ts` (+ `cli/windowPlan.ts`, `cli/windowPages.ts`, `cli/windowHold.ts`) | One picture of a window (panel, dialog, tab) over the scene, in any scenario at any time |
| `tt:frame-report` | `cli/frameReport.ts` | Read one in-app benchmark file, or compare two |
| `tt:frame-bench` | `cli/frameBench.ts` (+ `cli/frameBenchPlan.ts`, `cli/fullSpeed.ts`) | Build one or more commits, run the in-app benchmark on this machine's GPU, compare and record |
| `tt:sounds`, `tt:sounds:check` | `cli/sounds/build.ts` (+ `cli/sounds/synth.ts`) | Write or check the synthesized WAV files (CI) |
| `tt:card` | `scripts/tt-menu-art.mjs --only home` | Regenerate the home page cover |
| `tt:menu-art` | `scripts/tt-menu-art.mjs` | Regenerate the start screen pictures and the home page cover |

Support files: `cli/browser.ts` (Vite on a free port and a browser, for `tt:looks`, `tt:window` and `tt:frame-bench`), `cli/refWorktree.ts` (another commit in a temporary worktree, for `tt:frame-bench` and `tt:window --before`), `cli/handlerSets.ts` (named `--handlers` sets), `cli/snapshotFile.ts` (streamed JSON for huge
snapshots), `cli/assets/glb.ts` (GLB JSON-chunk reader for the budget check).

pnpm passes arguments after the script name straight through: `pnpm run tt:run --fixture x`. A literal `--` is handed
to the script; `tt:golden` strips leading `--`, the other parsers (`node:util` `parseArgs`, `strict: true`) treat it
as an error or positional, so do not add one.

## tt:run

`pnpm run tt:run (--fixture <id|file.json> | --preset <name> | --from-snapshot <file>) [options]`

Scenario source (exactly one):
- `--fixture <id>`: a key of `scenario/fixtures/index.ts#fixtures`, or a path ending in `.json` (a `ScenarioConfig`).
- `--preset <name>`: a key of `terminals/presets.ts#presets` (quote names with spaces: `--preset "TTI Algeciras, peak day"`).
- `--from-snapshot <file>`: resume a snapshot written by `--snapshot` (read with `readJsonFile`, restored with
  `adopt: true`). It takes scenario, seed, decisions, end conditions, subsystems, ordering, load stowage and match-line from the
  snapshot: combining it with `--fixture/--preset/--seed/--moves-scale/--patch/--async-mode/--strategy/--param/--latency/--end/--warm-up/--match-line/
  --subsystem/--ordering/--load-stowage` is a usage error. `--events` and `--log` then hold only the window's events.

| Flag | Values | Effect |
|---|---|---|
| `--seed <n>` | integer | override the scenario seed |
| `--moves-scale <n>` | number above 0 | with `--preset` only: rebuild the preset's vessel calls at this moves scale (TTI presets default 1, `Small automated` 0.1), e.g. `0.5` for a half-size peak day; the hash differs from a default run. Use it instead of editing `TTI_MOVES_SCALE`; not with `--from-snapshot` |
| `--patch <json\|file>` | a JSON object inline (starts with `{`) or a JSON file | JSON Merge Patch (RFC 7396, `experiment/mergePatch.ts#mergePatch`, the same one experiment configs use) on the loaded scenario, applied before every other flag; not with `--from-snapshot`. Example: `--patch '{"quay":{"mooringS":90}}'` |
| `--until <cond>` | `end` (default), `time:<s>`, `moves:<n>`, `vessels:<n>`, `event:<Type>` | stop condition (`parseUntil`); `time:T` leaves `now = T` exactly |
| `--end <cond>` | `moves:<n>`, `vessels:<n>`, `time:<s>`; repeatable | replaces `config.endConditions`; the first met ends the run |
| `--warm-up <s>` | seconds, 0 or more | sets `config.measurementWarmUpS` (#311): KPIs and end conditions count only after it, from any yard start; overrides a `warmup` start's `warmUpS`; 0 = none. `--until time:` stays absolute sim time |
| `--handlers <name>` | `default`, `highest-free-lane`, `nearest-job`, `broken-first-lane` | handler set (`cli/handlerSets.ts`) |
| `--async-mode <m>` | `keep-running` (default), `pause` | decision async mode |
| `--strategy <dp>=<name>` | repeatable | built-in strategy per decision point (validated with `getStrategy`) |
| `--param <dp>.<name>=<value>` | repeatable | strategy parameter (#312) of the point's selected strategy (after `--strategy`, else the scenario's, else the default), merged into `points.<dp>.params`; an unknown name, a name of another strategy, a non-number or an out-of-range value is a usage error (exit 2). Names, defaults and ranges: [decision-points.md](decision-points.md#strategy-parameters). Example: `pnpm run tt:run --fixture asc-1sts-10-boxes-1block --strategy yardAllocation=nearest-wtp --param yardAllocation.TIER_COST_M=20` |
| `--latency <dp>=<spec>` | repeatable | `none`, `fixed:<ms>`, `uniform:<min>-<max>`, `exp:<mean>`, then `,timeout:<pct>`, `,error:<pct>`, `,timeoutMs:<ms>` |
| `--match-line` | flag | `emptyAllocation.matchLine = true` |
| `--subsystem <name>=<mode>` | repeatable; quay, berth, yard, shc, asc, landside = real, instant, off | merged over `config.subsystems`; impossible combinations exit 2 |
| `--ordering <name>` | `pod-weight` (engine default), `as-today` | `vesselPlanning.ordering` |
| `--load-stowage <name>` | `tier-first` (engine default, #448), `grouped`, `round-robin` | `vesselPlanning.loadStowage` (#430) |
| `--no-fail-fast` | flag | keep running after an invariant violation |
| `--sweep-only` | flag | check the invariants every 1,000 events and where the run stops (`Broken at the stop:`), not after every event (the browser worker's way): same event log, for a whole day. A violation names the last event before the sweep: run without it to find the culprit |
| `--progress` | flag | a line per simulated hour while it runs: moves, ships, trucks, violations, wall time |
| `--out <file>` | path | `RunSummary` JSON (the golden format) |
| `--events <file>` | path | event log as JSON lines (only events of this run when resuming) |
| `--events-json`, `--events-csv` | path | full event log as one JSON array / CSV (`exportRun`) |
| `--kpi-json`, `--kpi-csv` | path | KPI report (summary, series, headline, highlights) / long-form KPI series CSV |
| `--snapshot <file>` | path | snapshot where the run stopped (`writeJsonFile`, streamed) |
| `--log <file>` | path | structured JSON-lines log (`t eventId seq subsystem level type subjects`, plus `causedBy payload` at debug) |
| `--log-level <spec>` | e.g. `sts=debug,vessel=warn,*=info` (default `*=info`) | levels off, error, warn, info, debug |
| `--help` | | print usage, exit 0 |

Decision points for `--strategy`/`--latency` are `DECISION_POINT_IDS`; strategy names per point are in
[decision-points.md](decision-points.md). Handler sets: `highest-free-lane` (stsGroundPosition), `nearest-job`
(shcDispatch `nearest-job` + wtpPadSelection `nearest-box`), `broken-first-lane` (always lane 1, even when occupied:
proves the invariant checker and the failure exit code).

Output (stdout): `Terminal Twin, <name> (seed N)`, `Started`, `Stopped: <reason> (<endReason>)`, `Async mode`,
`Sim time` (`hh:mm:ss.sss`, `day N` prefix past 24 h) with events, `Event-log hash`, `Moves completed`,
`Vessels done`, one line per STS (moves, cycles, twin-20, gross moves/h, rail wait) and per vessel, `Berth time:` (`quay.berthTimeS`: departed minus berthed summed over departed vessels, and their count), `Quay:`, then
when present `Hatch covers:`, `Lashing teams:` (#661), `Load stowage:` (load packages, mean profiles per package, share of load boxes in freed cells; per vessel arrival fill), `Horizontal:` (per-SHC jobs, distances, reservation wait, handovers, parking returns,
queue arrivals, state time; ground-position waits per STS), `Headline KPIs:`, `Landside:` (holding, appointments),
`TOS handlers:` (per decision point: strategy, calls, ok, fallbacks, timeouts, errors, late, sim and wall latency,
backlog, idle caused), `Invariants: N checks, M violations` and `First error:`. Tracer reference: 10 moves, 104
events, hash `0d6ce70bd9bf84`, `82 checks, 0 violations`.

Exit codes: 0 ok; 1 invariant violation or `firstError`; 2 usage error (message plus usage). Piping into `head` gives
a harmless EPIPE stack trace. Logs derive from committed events only; `ScenarioEnded` and `InvariantViolated` are
committed directly (not queued, not invariant-checked).

Window reproduction: run to `--until time:T --snapshot s.json`, then `--from-snapshot s.json --until time:T2 --events
w.jsonl --log w.log.jsonl --log-level debug`. Events at `t <= T` are in the snapshot; the window holds `t > T` and
equals that slice of the uninterrupted run. Handlers are not in snapshots: pass the same `--handlers`.

## tt:experiment

Guide, example files and how to read the report: [experiments.md](experiments.md). This section is the flag and field reference.

```
pnpm run tt:experiment <experiment.json> [--before REF] [--jobs N] [--out DIR] [--arrival-stow NAME] [--yes] [--dry-run]
```

Runs every config of an experiment file on every seed, then compares each config with the baseline config seed by
seed. Flags (#317):

- `--before REF`: compares this checkout with another commit on the file's one config (guide: experiments.md, **Did my change help?**).
  The other commit runs from a temporary worktree (`cli/refWorktree.ts`), its replicates through `cli/experimentBefore.ts`.
- `--jobs N` (default the CPU count): replicates run at once, each in a forked worker process
  (`cli/experimentWorker.ts`, under the tsx loader). `--jobs 1` runs them in process, one after another. Results come
  back in plan order, so the report does not depend on scheduling (`tests/experiment-parallel.test.ts`).
- `--out DIR` (default `.tt-experiments/<timestamp>/`, gitignored, printed at the start): `report.json`, `report.md` and
  `replicates/<config>/<seed>.summary.json` (each replicate's `RunSummary`; a config name's characters outside
  `A-Za-z0-9._=,+-` become `_` in its folder name).
- `--arrival-stow layered|rob-bays` (#443): the arrival stow of every config's base, as on `tt:run`; each replicate's
  `tt:run` command carries it. A config can still set `patch.vesselPlanning.arrivalStow` (or a grid factor) for a matrix.
- `--yes`: skip the cost question.
- `--dry-run`: validate, print the expanded configs (baseline marked), the replicate count and the estimate, then exit 0
  without taking the lock or running anything.

Before running it prints validation warnings, the configs, the replicate count and the estimate. Estimate =
replicates x (warm-up + horizon) sim-hours x ms per sim-hour / jobs (jobs capped at the replicate count). Ms per
sim-hour comes from the `perf/baseline.json` entry for the base preset (`pnpm run tt:bench`), with its sweep share
(taken as half its invariant time) scaled down to the experiment's `sweepEvery` 10000, else 4000 ms
(`DEFAULT_MS_PER_SIM_HOUR`, about a peak day). With more than one job it is times `SHARED_MACHINE_FACTOR`, because
replicates that share the cores slow each other down. Every scenario of the catalogue needs an entry
(`tests/experiment-cli.test.ts`). Cost guard: above 10 minutes without `--yes`, it asks `Run it? [y/N]` on
a TTY and exits 2 on anything but yes; on a non-TTY it exits 2 with a hint to pass `--yes`.

Then it takes the machine-wide heavy lock (`cli/heavyLock.ts`: the same `bg-heavy.lock` flock and `bg-heavy.holder`
line as `scripts/bg.sh run --heavy` and `scripts/proof-runner.sh`, holder `tt:experiment <out>`), so it waits behind a
smoke suite or another heavy run (printing `tt:experiment: waiting for heavy lock held by ...`) and they wait behind it.
Under `BG_HEAVY_HELD=1` (inside `scripts/bg.sh run --heavy`) it does not take the lock again; without a `flock` binary it
runs unlocked. Progress: one line per finished replicate, `N/M replicates done, K invalid, about X min left`.

`report.json` is format `terminal-twin-experiment-report`, version 5 (version 2 added `guards`, version 3
`expanded.warmUpS` and `warnings`, version 4 each replicate's `eventLogHash`, version 5 `trains`:
each train of the measured period in both runs of a pair). Provenance: `ENGINE_VERSION`, commit,
Node, CPU, start and end time. Each replicate carries the `tt:run` command that reproduces it: running it prints the
same `Event-log hash:` as the replicate's `eventLogHash` (`tests/experiment-cli.test.ts`). `report.md`: warm-up and
horizon, verdict table, guards table, full KPI table, with rail a table of every train, invalid and dropped replicates, notes, provenance, one `tt:run`
line per replicate. Exit codes: 0 completed with every replicate valid, 1 completed with at least one invalid
replicate, 2 usage or validation error (unknown preset, fixture, KPI, decision point or strategy; a bad guard tolerance,
`warmUpS` or `--jobs`; a missing or unreadable file) or a refused cost confirmation. Validation warnings (a yardStart
warm-up the experiment's warm-up replaces) print as `Warning: ...` lines before the run and go into the report's
`warnings` and the `## Warnings` section of `report.md`.

In process: `runExperimentCli(args, print, options)` resolves to the exit code; `options.executeReplicate` runs
replicates in process with that executor, `interactive` and `confirm` stand in for the TTY, `heavyLock: false` skips the
lock. The core splits into `planExperiment` (validate, expand, one `ReplicatePlan` per config and seed),
`executeSafely` and `assembleReport(plan, results, provenance)`; `runExperiment` chains them sequentially.

Experiment file (format `terminal-twin-experiment`, version 1):

```json
{
  "format": "terminal-twin-experiment",
  "version": 1,
  "name": "Pad choice",
  "base": { "fixture": "tracer-1sts-10-boxes" },
  "warmUpS": 0,
  "horizonS": 3600,
  "seeds": { "count": 10, "from": 1 },
  "baseline": "A",
  "primary": { "kpi": "grossMovesPerHour" },
  "guards": [{ "kpi": "truckTurnaroundS", "tolerance": { "pct": 5 } }],
  "configs": [{ "name": "A" }, { "name": "B", "strategies": { "wtpPadSelection": "nearest-box" } }]
}
```

- `base`: `{ "preset": <name> }` or `{ "fixture": <name> }`. `warmUpS` (default 7200, 0 = none) is every replicate's
  measurement warm-up (`measurementWarmUpS`, `tt:run --warm-up`), excluded from KPIs and the horizon with any yard
  start mode (#316); on a `yardStart.mode: 'warmup'` scenario it replaces that warm-up, and validation warns.
  `configs` is optional when `grid` gives at least one config (a grid-only experiment);
  the baseline then defaults to the first grid config. `horizonS` (default 86400) replaces the end conditions (`simDurationS`, measured time counted after the warm-up), so
  a replicate ends at sim time `warmUpS + horizonS`. `seeds`: a list or `{ count, from }` (default 10 seeds from 1). `baseline`: default the first config.
- A config overrides the base four ways (#315), applied in this order to build its `ScenarioConfig`:
  - `patch`: a JSON Merge Patch (RFC 7396) on the base: objects merge key by key, `null` deletes a key, anything else
    (arrays included) replaces. `{ "patch": { "shcs": [{ "id": "SHC01" }] } }` runs with one SHC. The patched config
    must pass the engine's scenario check (`assertValidScenario`), and a patch may not set `endConditions` or
    `measurementWarmUpS` (every replicate runs the same warm-up and horizon).
  - `strategies`: `{ "<dp>": "<strategy>" }`, a built-in strategy per decision point.
  - `params`: `{ "<dp>": { "<NAME>": n } }`, strategy params (`--param`), checked against the point's strategy (this
    config's, else the patched base's, else the default) by `resolveStrategyParams`.
  - `latency`: `{ "<dp>": "<spec>" }`, the `tt:run --latency` syntax (`none`, `fixed:<ms>`, `uniform:<min>-<max>`,
    `exp:<mean>`, then `,timeout:<pct>`, `,error:<pct>`, `,timeoutMs:<ms>`; `experiment/latencySpec.ts`).
  The last three write into `decisions.points`, over whatever the patch set.
- `grid.factors` (optional) maps config paths to value lists and adds the cross product after the explicit configs:
  `strategies.<dp>`, `params.<dp>.<name>`, `latency.<dp>`, `patch.<path>` (dots into the patch). Each grid config is
  named from its values in factor order: the path without its first segment (`latency.<dp>` keeps it), `=`, the value
  (strings bare, others as JSON). Names must be unique across explicit and grid configs.

  ```json
  "configs": [{ "name": "A" }],
  "grid": { "factors": {
    "strategies.yardAllocation": ["nearest-wtp", "grouped"],
    "params.shcDispatch.PAIRING_RADIUS_M": [0, 500]
  } }
  ```

  gives `A`, `yardAllocation=nearest-wtp,shcDispatch.PAIRING_RADIUS_M=0`, ... (5 configs). `report.expanded.configs`
  lists them all.
- Every config, grid ones included, is resolved before any replicate runs. Errors name the config and field, e.g.
  `Config "X": params.shcDispatch.NOPE: shcDispatch strategy "paired-dual-cycle" has no param "NOPE" (...)`: unknown
  decision point, strategy or param, a param out of range, a bad latency spec, a patch that makes an invalid
  scenario, a patch with `endConditions`, a bad grid factor path, duplicate names. A replicate's `command` adds
  `--strategy`, `--param` and `--latency` flags and the config's patch as `--patch '<json>'` (shell-quoted), so it is
  exact for every config.
- The baseline's first seed runs first, alone (`runPlanned`, `baselineProbeIndex`, `checkBaselineProbe`): when it is
  `ok` but the primary KPI is null on it, the experiment stops with an `ExperimentError` (exit 2, no report), since no
  config could be compared on that KPI.
- Every replicate runs with `asyncMode: 'pause'`, invariants `failFast: false` and `sweepEvery` 10000
  (`executeReplicateHeadless`).
- KPI catalogue (`EXPERIMENT_KPIS`, read by `readExperimentKpis` from the headline KPIs, the `KpiReport`, the trucks
  driving off and the invariant count; what each one counts: [experiments.md](experiments.md)). Higher is better: `grossMovesPerHour`,
  `netMovesPerHour`, `movesDone`, `vesselsDone`, `trucksCompleted`, `trainMarginS`. Lower is
  better: `meanVesselTurnaroundS` (berth to departure), `meanAnchorageWaitS`, `truckTurnaroundS`, `trucksOutstanding`,
  `trainBoxesMissed`, `trainsUnfinished`, `shcEmptyTravelRatio`, `shcBusyPct`, `ascUtilisationPct` (less crane time for the same work), `stsBoxWaitS`, `ascGantryM`, `rehandlesPerProductiveMove`, `equipmentIdleS`
  (decision-caused, summed over the decision points), `invariantViolations`. Every KPI is reported for every config.
  A KPI that is null for a replicate (subsystem absent) is not compared for that pair.
- Guards (`guards`, optional): `{ "kpi", "tolerance": { "abs": n } | { "pct": n } }`; a percent tolerance is taken of
  the baseline mean. Degradation is the paired difference signed so positive is worse. **held** when the degradation
  CI's upper bound is at or below the tolerance, **breached** when its lower bound is above it, else **uncertain**;
  **insufficient data** with n < 2. `report.guards[i].statuses[config]` holds the status, the tolerance in KPI units
  and the degradation CI.
- Statistics: per seed `d = config - baseline` over seeds where both replicates are `ok` and the KPI is non-null; n,
  mean, SD, a 95% CI with Student's t (n - 1 df), the change against the baseline mean, and each side's own mean and
  CI. Verdict: **better** or **worse** when the CI excludes 0 on that side, else **no difference detected**;
  **insufficient data** with n < 2.
- A replicate is `ok`, `invalid: invariant`, `invalid: failed` (engine error) or `invalid: error` (executor threw);
  an executor that throws gives `invalid: error` and the experiment carries on. Invalid seeds are dropped from
  pairing and listed in `droppedSeeds`; fewer than 2 valid pairs gives insufficient data. With more than two configs
  `notes` says there is no multiple-comparison correction. `executeReplicateHeadless(plan, handlers)` takes optional
  handler overrides (the CLI test runs `broken-first-lane` to prove exit 1).
- In-process: `runExperiment(file, { executeReplicate })` takes an injectable executor (tests pass a fake one with
  synthetic KPIs); `runExperimentCli(args, print)` mirrors `runCli`. Only `provenance.startedAt`, `endedAt` and each
  replicate's `wallMs` differ between two runs of the same file. Tests: `tests/experiment.test.ts`,
  `tests/experiment-grid.test.ts` (overrides, grid, validation, a patch and a param changing real KPIs),
  `tests/experiment-cli.test.ts`.

## tt:diff

```
pnpm run tt:diff <a.jsonl|a.json> <b.jsonl|b.json> [--context n]
pnpm run tt:diff (--fixture <id|file.json> | --preset <name>) [--seed n] [--a-seed n] [--b-seed n]
                 [--handlers h] [--a-handlers h] [--b-handlers h] [--until cond] [--context n]
```

Two files: `.jsonl` event logs (from `tt:run --events`), a JSON array, or snapshot files (their embedded log). Two
runs: side B defaults to side A's settings; both run with `invariants.failFast: false`. `--context` (default 3) events
around the divergence. Uses `engine/runDiff.ts#diffEventLogs`. **Compare event logs** on the start screen shows the same first
difference for two exports, and the first different choice ([browser-host.md](browser-host.md), **Event-log comparison**).

Output: `A: <label> (N events)`, `B: ...`, then `No divergence: N events identical` (exit 0) or `First divergence at
seq N (after M identical events)`, `Differing fields: ...`, common context, `A > <event>` and `B > <event>` with the
following context (exit 1). Usage errors exit 2. To find the first effect of a code change: write `--events` before
and after, then diff the two files.

## tt:golden

`pnpm run tt:golden [--update] [--fixture <id>] [--dir <folder>]`. Runs each fixture to its end with default handlers
and compares `summarizeRun` with `<dir>/<id>.golden.json` (default `scenario/fixtures/`). Prints `<id>: match`, or
`<id>: DRIFT` with `path: golden X → actual Y` per field and hints (`tt:diff` recipe, how to accept), or `missing`.
`--update` writes `created`/`updated`. Exit 0 all match (or updated), 1 drift or missing, 2 usage or unknown fixture.
`tests/golden.test.ts` runs the same check in `pnpm test`; `UPDATE_GOLDEN=1 pnpm test` updates. Golden format and
rules: [scenarios-and-persistence.md](scenarios-and-persistence.md#golden-summaries).

## tt:fixtures

`pnpm run tt:fixtures`: no flags. Writes `scenario/fixtures/<id>.json` for every entry of `fixtureDefinitions`
(pretty JSON plus newline) and prints `wrote <file>` per file. It does not touch goldens or `index.ts`. After a
definition change: `tt:fixtures`, then `tt:golden --update`, then review both diffs.

## tt:sts

`pnpm run tt:sts <events.jsonl> [--until <seconds>] [--rail-classes]`. Reads a JSON-lines event log and prints
`engine/stsProductivity.ts#formatStsProductivity`: per crane and overall, moves, gross moves per hour and the share of
crane time in `cycle`, `hatch`, `lashing`, `ground`, `box`, `rail`, `reposition`, `done`, from each crane's first
work package to `--until` (default the last event time). No file: usage, exit 2; bad `--until`: exit 2; else 0.
Typical input: `tt:run --preset "TTI Algeciras, peak day" --until time:7200 --events /tmp/peak.jsonl` (minutes; run it
under the heavy lock). Interpretation of the buckets: [kpis-and-reports.md](kpis-and-reports.md).

`--rail-classes` (#417) adds `engine/stsRailClasses.ts#formatStsRailClasses`: every `rail` second classified by the
waiting crane's active package kind (a wait between packages goes to its next package, flagged `pre-start`), the blocker's
package kind at that moment (`idle` without one, `quay-end`) and `same`/`other` vessel; then the top five cranes, the
gate share (waiting load, blocker discharge, same vessel) and the lowest-bay share (within the gate, the waiting crane at
the lowest bay of its cranePlan range). Exit 1 when the classified seconds differ from the rail bucket; without the
option the output is unchanged.

## tt:profile

`pnpm run tt:profile <preset|fixture> --until <seconds> [--json <file>]`. One positional name (presets checked
first, then fixtures); `--until` is required and positive. Runs with default handlers to `--until` or the scenario
end. Prints: `Moves per clock hour` (one row per STS plus `ALL`), `ASC idle share` (100 minus `asc.utilisation-pct`
per hour and run), `SHC idle share` (`shc.idle-pct`), `STS time breakdown` (same as `tt:sts`), `Box waits` (mean
seconds per box for each path in `BOX_WAIT_PATHS` and stage in `BOX_WAIT_STAGES`: yard, horizontal, sts) and
`Top waits` (longest first, `open` if still waiting). `--json` writes `ProfileReport`
(`format: 'terminal-twin-profile'`). Exit 0 ok, 1 engine error (`First error:` printed), 2 usage.
This is the first tool for terminal throughput work ([optimising/terminal-throughput.md](optimising/terminal-throughput.md)).

## tt:cpu

`pnpm run tt:cpu <preset|fixture> [--host] [--from 3120] [--for 600] [--step 10] [--top 25] [--save <file>]`. Runs to
`--from`, then profiles the next `--for` sim seconds in requests of `--step` and prints the speed and the functions with
the most self time. `--host` goes through `worker/engineHost.ts`, as the browser does: a speed far below the bare
engine's means that each request costs too much (#602: a KPI report per request). Exit 0 ok, 1 the run failed, 2 usage.

## tt:bench

`pnpm run tt:bench [--preset <name>] [--hours <n>] [--sweep-every <n>] [--slow-ms <ms>] [--update-baseline] [--out <file>]`.
Defaults: preset `TTI Algeciras baseline`, 24 sim hours (run hour by hour, stops early on end, failure or idle).
`--sweep-every` sets `invariants.sweepEvery` (default `DEFAULT_SWEEP_EVERY` 1000; 0 = invariants off). `--slow-ms`
busy-waits per event (self-test: the regression flag must trip). Reports events, wall ms, events/s, wall ms per sim
hour, peak RSS MB, invariant time (total and per event), incremental checks and sweeps, status, first error and the
machine (node, CPU, load). Compares `eventsPerSec`, `wallMsPerSimHour`, `peakMemoryMb` with
`perf/baseline.json` key `<preset>|<hours>h`: worse by more than `REGRESSION_THRESHOLD` (0.2) flags REGRESSION.
`--update-baseline` rewrites that key. `--out` writes `{ report, comparison }`. Exit 0 ok, 1 regression, failure or
violation, 2 usage. Local only: CI timing is too noisy, and timings only compare on a like machine.
See [optimising/run-speed.md](optimising/run-speed.md).

## Asset and sound commands

Details of the generators, budgets and sidecars: [assets-pipeline.md](assets-pipeline.md).

- `tt:assets [--check] [--only <group>]... [--no-previews] [--samples <n>] [--python <exe>] [--help]`: runs
  `assets/generators/build.py` under Blender's Python into a temp staging folder (it writes `vessel-classes.json` from
  `VESSEL_CLASSES` and the bay-grid constants first, so hulls follow the engine's grid), compresses each GLB with
  gltf-transform (dedup, prune, meshopt), then replaces `assets/models/<group>/` and runs the budget check. Groups:
  containers, shc, asc, sts, trucks, vessels, infrastructure (default all). `--samples` = Cycles preview samples
  (48). Python: `--python`, else `$TT_BPY_PYTHON`, else python3.13, python3, python (`py -3.13` on Windows).
  `--check` regenerates and compares byte for byte without writing: `Regenerated assets are identical to the committed
  ones` (exit 0) or a list of differing files (exit 1). Errors exit 1. Needs `bpy`.
- `tt:assets:check [--dir <models dir>] [--budgets <budgets.json>] [--help]`: reads every GLB JSON chunk (no decoder,
  no Blender) and its `.meta.json`; prints `ok`/`FAIL` per asset with triangles and draw calls per LOD, the library
  size against `libraryMaxBytes`, problems, then `Budgets: pass` or `Budgets: FAIL (N problems)`. Exit 0, 1 over
  budget, 2 usage. Also a Vitest suite (`tests/asset-budgets.test.ts`) and a PR CI step.
- `tt:assets:shots [--base <url>] [--out <dir>] [--no-yard]`: starts Vite on a free port unless `--base`, opens
  `/sim/terminal-twin?viewer=yard`, and through `window.__ttAssets` screenshots each asset at LOD0, LOD1, LOD2 (when
  present) into `.screenshots/assets/` (git-ignored) plus `yard.png` (18,000 instanced boxes). Exit 1 on page errors.
- `tt:looks <label> [--only a,b] [--view ...] [--scenario <name>] [--base <dev server url>] [--software]`: loads the TTI baseline on High, hides the HUD and writes
  `.screenshots/looks/<label>/<view>.jpg` (git-ignored) from fixed cameras at fixed sim times (`looksPlan.ts#LOOKS`). Run it on main and on the
  branch. Uses the machine's GPU through Playwright's Chromium, else an installed Chrome or Edge; `--software` for cloud sessions.
  Dusk and night go through `__tt.lockDaylight(false)`. Looks only, never frame rate. Exit 1 on page errors, 2 usage.
  - Your own camera: `--view bow=150,8,-10,90,1.15,1.42@14:dark`, repeatable. The six numbers are target x, y, z, distance,
    azimuth and polar, as `__tt.cameraPose()` prints them once you have found the angle in the app: the two angles are in radians, and ones that
    can only be degrees are refused with their value in radians. `@14` or `@14h` is sim hours after 08:00 (default 3) and `:dark` lets night fall. Only your views are taken unless `--only` adds fixed ones. `--scenario`
    takes another preset or a test fixture with your views.
  - A machine in mid-move: an entity id in place of x, y, z aims at it wherever it is, and `s` makes the time seconds:
    `--view grab=STS01,25,0.3,1.1@1535.8s`. Ids are those of `__tt.cameraTo`; take the second from the event log. Several
    views of one machine at a few seconds apart show the movement.
  - Side by side: `tt:looks --compare before after` writes `.screenshots/looks/before-vs-after/<view>.jpg`, both pictures
    labelled, for every view the two runs share. Each side is a label or a folder (another worktree's
    `.screenshots/looks/before`). Parsing and pairing: `cli/looksPlan.ts`, `tests/looks-plan.test.ts`.
- `tt:window <label> [--select <id>] [--open <testid>[=<option>][,...]] [--hover <testid>] [--crop <testid>] [--scenario <name>] [--time <seconds>] [--size WxH[,WxH...]] [--theme light|dark|light,dark] [--scale n] [--hold] [--before <ref>] [--base <dev server url>]`:
  loads the scenario (default "TTI Algeciras, peak day"), runs to the time (default 10800), selects the entity, clicks the `data-testid`s in order,
  draws one frame and writes `.screenshots/windows/<label>.png` (git-ignored, default 1440x900, light, scale 1). About 35 s for
  the peak day in a cloud session, 60 s at `--time 28800`; with `--hold` the next one takes 4 s (`cli/windowHold.ts`: a detached process
  keeps the page; `--release` ends it). At phone width open the bottom bar first: `--size 390x844 --open tt-overlays-expand,tt-gatehouse-button`.
  Several themes or sizes: `<label>-<theme>-<w>x<h>.png` each, with one page per size side by side, so all sizes share one `--open`:
  give a phone that needs the bottom bar its own run. `--select V001 --open tt-open-bay-viewer` opens a window from an inspector.
  Exit 1 on a page error or a button it cannot click, 2 usage. Parsing: `tests/window-plan.test.ts`.
- `tt:sounds` writes the 6 WAVs of `cli/sounds/synth.ts#SYNTHS` (twistlock, landing-thud,
  reverse-beeper, truck-engine, air-brake, harbour-ambience; 16-bit mono PCM at `SAMPLE_RATE` 22050, no randomness)
  to `assets/sounds/`. `tt:sounds:check` (`--check`) regenerates in memory: `Sounds are up to date.` (exit 0) or the
  drifted files (exit 1). Also `tests/sound-synth.test.ts` and a CI step. Add a sound: one more `SYNTHS` entry.
- `tt:card`: the `home` view of `tt:menu-art` alone, written to `src/sims/terminal-twin/assets/home-card.jpg` (1200x630,
  committed). Re-run when visuals change.
- `tt:menu-art`: renders each preset in its own view and hour (`SHOTS` in the script) and writes
  `src/sims/terminal-twin/assets/menu/<id>.webp` (1920x1080) and `<id>-card.webp` (480x270), committed. `--only <id>`
  for one, `--draft` for a fast small try into `.screenshots/`. Software WebGL: several minutes for the TTI presets.

## Repo scripts relevant to the sim

| Script | Use |
|---|---|
| `scripts/bg.sh run [--heavy] <log> <cmd...>` | start detached, print the pid; the log ends with `EXIT <code>`. `--heavy` takes one machine-wide lock (flock on `<git common dir>/bg-heavy.lock`, holder in `bg-heavy.holder`; the kernel frees it if the job dies; a waiting job logs `bg: waiting for heavy lock held by ...`). Use it for peak-day runs, `tt:profile` on presets, `tt:bench` and the smoke suite. The child sees `BG_HEAVY_HELD=1` |
| `scripts/bg.sh wait <log> [seconds]` | block until the `EXIT` line (default 600 s); exits with that code, or 124 if still running (wait again). Prints minutes left of a `scripts/timebox.sh` budget |
| `scripts/bg.sh tail <log>` | last 5 lines |
| `scripts/proof-runner.sh [--jobs N] [--out DIR] "<tt:run args>"...` | several `tt:run` variants in parallel (default `nproc` jobs) under the same heavy lock (skipped when `BG_HEAVY_HELD=1`), one log per variant in DIR (default a temp dir), then one table: variant, exit, wall_s, moves (from `Moves completed:`), violations (from `Invariants:`). Exit 0 only if every variant exits 0. Variants split on spaces, so no quoted names with spaces inside a variant. `PROOF_RUN_CMD` replaces `pnpm run tt:run` (tests: `scripts/test-proof-runner.sh`) |
| `pnpm run screenshot --path /sim/terminal-twin [--wait ms] [--wait-for sel] [--eval js] [--out f] [--width --height] [--full-page] [--fail-on-error] [--base url]` | headless Chromium (software WebGL: no real frame rate), Vite dev server on a free port so `window.__tt` exists; default output `.screenshots/<route-slug>.png`; `--eval` is awaited before the extra wait (default 5000 ms); `--fail-on-error` exits 1 on console errors or page errors. Chromium falls back to `CHROMIUM_PATH` or `/opt/pw-browsers/chromium` |
| `scripts/check-engine-version.sh [base]` | fails if `ENGINE_VERSION` on HEAD is lower than on base (default `HEAD^1`); run after resolving a merge |
| `pnpm run test:related [--allow-empty] [base]` | only the Vitest suites that import changed files |
| `node scripts/smoke-select.mjs [--labels a,b] [--base B --head H] [--grep]` + `scripts/smoke-map.txt` | smoke groups a change needs, with the reason for each (path pattern => groups; labels `smoke`, `smoke:<group>`); `merge-ticket.sh --smoke` runs only those. Every spec carries one group tag (`scripts/check-smoke-groups.mjs`, in verify). Add a map line when a new area gets its own spec |
| `pnpm run test:smoke` | Playwright, `src/**/*.smoke.ts`; `dev` project (the smoke build by default, a bundled `vite build --mode smoke` that keeps `window.__tt`; `SMOKE_SERVER=dev` opts in to the Vite dev server) and `prod` project (`*.prod.smoke.ts`, production build); free ports unless `SMOKE_DEV_PORT`/`SMOKE_PROD_PORT`; `@load` specs need a real frame rate and never run in CI |

Browser-side recipes (`window.__tt` calls inside `--eval`) are in [browser-host.md](browser-host.md#the-window__tt-dev-api).

## Gotchas

- `tt:run` without `--until` runs to the end; on a preset that is minutes of wall time at `TTI_MOVES_SCALE` 1
  (about 222 s for the baseline, 554 s for the peak day). Use `--until time:<s>` for quick checks and the heavy lock for full runs.
- `--seed` on a fixture changes the event-log hash: compare against the golden only at the fixture's own seed.
- `--events` writes only events of this invocation (relevant after `--from-snapshot`); `--events-json`/`--events-csv`
  write the whole log including the snapshot's past.
- `tt:diff` on two runs ignores invariant failures (`failFast: false`), so a diverging run can still be broken; check
  it with `tt:run`.
- The CLI never edits a golden unless `--update` is passed. `tt:fixtures` never edits goldens.
- Snapshot files of big runs exceed one JS string; always go through `cli/snapshotFile.ts`, never `JSON.parse(readFileSync(...))`.
