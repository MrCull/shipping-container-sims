# Browser host

Checked against ENGINE_VERSION 0.92.0.

Read this when you change the engine Web Worker or its protocol, playback and time controls, `SceneModel`, the Pinia
store, any component or composable, the dashboard, debugger, inspector, picking, overlays, bay viewer, Colour by,
vessel status UI, locale/units/message catalogue, shortcuts and keyboard camera, the `window.__tt` dev API, or the skin
and start screen. 3D drawing itself (renderer, instancing, rigs, quality, lighting, sound) is in [rendering-3d.md](rendering-3d.md).
Terms: [GLOSSARY.md](../../../../GLOSSARY.md). Proof commands: [proving-changes.md](proving-changes.md).

## Architecture

```
main thread                                                     worker
TerminalTwin.vue ── useTwinScene (rAF loop) ── TwinController ── EngineClient ──postMessage──> engine.worker.ts
     │                 tick → store.sync → view.update/render     │   (rid)                     └ createEngineHost()
     ├ store/twinStore.ts (Pinia facade, small reactive state)     └ SceneModel (timelines)          └ engine public API
     ├ components/ (TopBar, panels, dialogs, dashboard)  <── Delta + EngineInfo per reply ──────────┘
     └ dev/devApi.ts (window.__tt, DEV only)
```

- The worker drives the engine only through the public API (`createSimulation`, `runUntilAsync`, `step`, `query`,
  `inject`, `snapshot`, `restore`, `why`). The main thread never imports engine runtime code except types and pure
  helpers through `engine/index.ts`.
- Three.js objects never enter Vue reactivity (`markRaw` or module scope). Large collections live in
  `shallowRef(markRaw(...))` plus one `triggerRef`. The controller, view and scene model are raw objects reached through
  `store.controller()` / `store.view()`.
- The shared `src/composables/useThreeScene.ts` is too limited (far plane 1000, no OrbitControls, deprecated
  `THREE.Clock`), hence `composables/useTwinScene.ts`.

## Web Worker and protocol

Files: `worker/engine.worker.ts` (entry), `worker/engineHost.ts#createEngineHost` (serves requests),
`worker/protocol.ts` (types, internal, not a public seam), `modules/engineClient.ts#EngineClient` (promise wrapper).

- Build rules: `vite.config.ts` sets `worker.format = 'es'`; the worker must not import `three` (same ESLint bans as
  `engine/`); it is created as `new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' })`
  with the URL literal in that same expression (Vite needs it to bundle the worker).
- The entry serialises requests on one promise chain (a request may await async decision handlers). Each request
  carries `rid`; each reply is `{ rid, ok: true, result, delta, info }` or `{ rid, ok: false, error }`.

Requests (`WorkerRequest`):

| op | Effect | Delta |
|---|---|---|
| `load { config, seed }` | `createSimulation`, subscribe `observe`, clear checkpoints | initial |
| `reset` | restart the loaded config and seed | initial |
| `advance { to }` | `runUntilAsync({ time: to, predicate: stopAtBreakpoint })`: playback look-ahead | full |
| `run { condition }` | flat out to `WorkerRunCondition` (`RunCondition` minus predicate) | compacted |
| `runToEvent { type, after }` | the next event of a type after the displayed one (#643): looked up in the log first, as the engine runs ahead of the display; then the run, stopping at a user breakpoint too. Result the event, or null | compact |
| `step` | one event (`sim.step()`), breakpoint checked | full |
| `query { kind, id?, at? }` | read-only query (below); `at` = the sim time to answer for (`quayCranes`) | none |
| `inject { type, at, subjects, payload }` | `sim.inject`: a new root event | as processed |
| `snapshot` | `sim.snapshot()` | none |
| `restore { snapshot }` | replay `snapshot.log.length` events, then `sim.restore` ([scenarios-and-persistence.md](scenarios-and-persistence.md#replay-based-restore-and-rewind)); `ReplayResult { hashMatched }` | compacted |
| `rewind { events, hash }` | restart the loaded scenario, replay `events` events | compacted |
| `setCheckpointInterval { seconds }` | rewind point interval (default `DEFAULT_CHECKPOINT_S` 900); served before load | none |
| `why { eventId }` | cause chain, newest first, to the root | none |
| `export { kind }` | `exportRun`: KPI JSON/CSV or event log JSON/CSV as a string | none |
| `setBreakpoints { breakpoints }` | replace the list; kept across load/reset | none |

`QueryKind`: `container containers vessel vessels vesselSlots bayView craneWork quayCranes vesselStatus sts stsList groundPosition shc
shcList shcJobs wtpPad asc ascList truck trucks hatch hatchList transferStalls yardBlocks yardSlots reservations kpis
kpiSeries kpiHeadline overview equipment shuttles yardCranes yard dashboard longestWaits craneBoxWait summary invariants eventLog checkpoints`. `kpiHeadline` = `{ headline, highlights }`;
`dashboard` = `DashboardData { series, timeline (buildTimeline), yard: {id, fillPct}[], landside | null }` in one trip;
`bayView` = `collectBayViewData`; `vesselStatus` = `collectVesselStatusInput`; `eventLog` = summaries.

`Delta` (built by `observe` per committed event, reset per request):
- `newContainers`: boxes created mid-run (a truck brings them), announced once with size, line, full, isoType, heavy,
  props, plus their first custody.
- `motion`: a new `MotionPlan` per STS, SHC, ASC and truck when the entity's `motion` array identity changes
  (`motionRefs`). Trucks are scanned only on `Truck*` and `AscJobAssigned` events.
- `custody`: `CustodyChange` per container whose last custody record is this event; ground positions carry `x`
  (payload x, else the crane's gantry X), STS twin lifts carry `dx` (+/- `HALF_OFFSET_M`).
- `hatch`: `HatchPanelChange` from `hatchChangeOf` (lashing released, lifted, in laydown, replaced, secured).
- `nextLifts`: `NextLift` (box count and size) when an STS, ASC or SHC is sent to its next lift; its spreader takes that length on the way.
- `entities`: `EntityStateChange` on status change for sts, shc, asc, truck (with `loadSize`; `gone` on
  `TruckDeparted`) and vessel (with `berthX`, `firstMoveS`, a view field from `SimQuery.vesselFirstMoveS`).
- `reservations` (new ids only), `events` (`EventSummary`, capped at `EVENT_SUMMARY_CAP` 200), `eventCounts`,
  `breakpoint` (`BreakpointHit`).
- Compaction for `run`, `rewind`, `restore` (`compactDelta`): latest plan per entity plus the latest earlier segment of
  every axis that plan does not move, and the drive legs of the plan before a drive, which give a waiting truck its heading
  (`compactMotion`), latest custody per box, latest hatch per panel, latest status
  per entity, only reservations still open.
- `EngineInfo`: `now` (engine horizon), `status` (`ready | ended | failed`), `endT`, `endReason`, `eventsTotal`,
  `movesCompleted`, `vesselsCompleted`, `eventLogHash`, `firstError`. Before any load the host replies `NO_INFO`.
- Cost (#253): `observe` reads only the STS, SHC, ASC and vessels an event names in `subjects.equipment` / `subjects.vessels`
  (in configuration order, so deltas equal the full scan's). Events that change equipment they do not name are listed in
  `WAKES` (`worker/engineHost.ts`): all equipment of the listed kinds is read after them (`DecisionResolved`: everything).
  At the end of every request one full read (`sweepAll`) is the safety net; `createEngineHost().missedByEvents()` counts what
  it found that no event had named and must stay 0. `createEngineHost({ fullScan: true })` is the old per-event full scan;
  `tests/host-named-entities.test.ts` compares the two over every fixture and the TTI preset to 7,200 s. A new event type that
  changes equipment it does not name makes that test fail: add it to `WAKES`.

## Playback and time controls

`modules/twinController.ts#TwinController` (non-reactive; the store mirrors a few fields once per frame in `sync`).

- `SPEEDS` = 1, 2, 5, 10, 30, 60, 120, 300, 600, 1200, 1800, 3600 (x real time). `DEFAULT_SPEED` = 10: every run
  start (`load`, `reset`, `restore`) sets it (#157); a speed chosen mid-run survives pause, dialogs, the dashboard and
  a rewind. Smoke specs that need a speed after `__tt.load()`, Reset or a save load must set it afterwards
  (`tests/speed-reset.test.ts`).
- `tick(wallMs)` each frame: `displayTime += dt x speed`, clamped to `limit` = `info.endT ?? info.now` (never past the
  engine horizon or the end). While playing and no request in flight, if `info.now < displayTime + lookahead` it sends
  `advance { to: displayTime + lookahead }`, lookahead = `max(MIN_LOOKAHEAD_SIM_S 5, speed x LOOKAHEAD_WALL_S 1.5)`
  (90 sim minutes at x3600). While paused it does not run ahead, so the scene and dev-API queries describe the same
  instant. Then `model.prune(displayTime)`.
- **Even pacing (#251).** Look-ahead requests are sized by wall-clock cost: each `advance` asks for at most
  `engineRate x REQUEST_BUDGET_MS` (150 ms) of sim time (first one `INITIAL_CHUNK_SIM_S` 30, doubling while a request costs
  under half the budget), and the controller smooths the measured worker rate (`engineRate`, sim s per wall s, time
  constant about 1 s; only chunk-limited requests count, an unlimited one measures its own size). When `engineRate` is
  below the chosen speed the display rate is `min(speed, engineRate x gap / margin)` with `margin = max(1, min(0.5 x
  engineRate, 0.5 x speed x LOOKAHEAD_WALL_S))`: full speed while the display is far behind the horizon, then it
  approaches the horizon at the engine's pace without reaching it, so the clock moves every frame. No cap while paused,
  at a pending breakpoint (the display must reach it) or after the end. `achievedSpeed` is `engineRate` while the cap
  applies, else the chosen speed; the top bar shows `tt-achieved-speed` ("running at x1300") when it is more than 10 %
  below the chosen speed, and `__tt.clock().achievedSpeed` reads it. A reply bigger than `APPLY_ITEMS_PER_FRAME` (2,000)
  is cut by `sliceDelta` (field by field in the order of `ITEM_WEIGHTS`, which will not compile without a new `Delta` field) and applied one
  slice per `tick`, no new `advance` is sent meanwhile, and `info` (hence the display limit) moves to the reply's horizon
  with its last slice; any other request first flushes the queue (`tests/playback-pacing.test.ts`). Restart resets the rate.
- Flat-out (`flatOut`, `busy` = true, rendering skipped): `runTo(time)` (top bar "Run to…", resumes at the current
  speed), `runToNextDeparture()` (`eventType: 'VesselDeparted'`, `tt-run-to-departure`), `runToEvent(type)` (#643, `tt-run-to-rehandle`, `-train`, `-tosFailure`; `modules/runToEvents.ts` says which a scenario offers), `runUntil(cond)` and `step()`
  (both pause, display jumps to engine time). `runTo` rejects a time not after the display.
- Generation guard: `restart` (load, reset, restore, rewind) bumps `generation`, sets display 0 and paused, sends the
  request and builds a new `SceneModel` while the worker sets up (#618); replies of the old generation are dropped. When the
  scene cannot be built the reply is dropped too, and the next reset or rewind first loads the shown scenario into the worker again.
- After the end (`store.runEnded`: status not ready and display at `endT`): speed buttons, pause, Run to, Step and their
  shortcuts are no-ops; Reset and New Scenario work; scene, selection, inspector and feed stay usable.
- `runUntil({ time })` leaves `now = time`, so the horizon is exact; playing in slices gives the same hash as one run
  (`tests/live-driving.test.ts`). Large Run to… jumps at TTI scale still send one compacted delta per request.

## SceneModel

`modules/sceneModel.ts#SceneModel` (pure TS, no Three): the renderer's view, built from deltas. Axes: 1 unit = 1 m,
Y up, quay edge at Z = 0, sea at -Z, yard at +Z, X along the quay.

- Constructor rebuilds what the engine would know at t = 0 from the config and seed: bay plan (`planCargo`), prefill
  (`prefillOf`), lane and landside graphs, block specs, hatch panels, ROB boxes (`robBoxesOf`, the same pure
  `planCargo` the engine uses).
- `apply(delta)` appends per-axis motion segments, custody records, status records, reservations, hatch timeline and
  truck drives. `prune(t)` drops history older than the display time (display time never goes backwards except on a
  restart, which builds a new model); trucks gone before `t` are forgotten.
- Queries at any time up to the horizon: `stsPose shcPose ascPose truckPose hatchPanelPose containerPose custodyAt
  containerCentre entityCentre statusAt vesselPlacement vesselVisible vesselStatusTimes activeReservations
  colourSubjectAt nextTruckArrival truckPhase isGantrying isWorking isDriving isReversing shotsBetween`. A carried
  box follows its carrier's spreader.

## Store, components, composables

`store/twinStore.ts#useTwinStore` (about 1,250 lines, a known hub). State groups: run (`phase setup|running`, `choice`,
`config`, `info`, `displayTime`, `speed`, `paused`, `busy`, `error`), UI toggles (`overlays`, `overlaysVisible`,
`following`, `followNextPending`, `helpOpen`, `guideOpen`, `guideSection`, `feedOpen`, `inspectorOpen`, `colourByOpen`, `runToOpen`,
`toast`),
charts (`dashboardGroup/Bucketing/Rendered`; whether the Dashboard is open, and on what, is `store/infoStore.ts`), KPIs (`kpi`, `finalReport`, `reportOpen`), debugger
(`breakpoints`, `breakHit`, `inspectedEvent`, `entityView`, `selectedId`), bay viewer (`bayViewerVesselId`,
`bayViewerBay`, `bayViewData`, `bayPlan`), colour (`colourBy`, `robDisplay`), saves (`savesOpen`, `saves`, `storage`,
`versionPrompt`, `rewindPoints`, `rewindIntervalMin` 15), atmosphere (`lockDaylight`, `banner`, `sounds`,
`positional`). `cameraKeys` is deliberately not reactive.

- `startScenario(choice)` = `composeScenario(resolveScenario(name), choice)` then `runConfigFor` then `launch`, which
  validates (any error throws `ScenarioValidationError`), sets the checkpoint interval, loads, and resets run UI state
  (feed, KPIs, selection, bay viewer, `bayPlan = 'load'`, cues, `lockDaylight = true`).
- One `setInterval` at `KPI_POLL_MS` 1000: `kpiHeadline` when the event count changed, and rewind points. When the run has ended it also
  fetches `kpis` and `kpiSeries` once; `infoStore` then opens the Final report (once per run).
- Components: `TopBar.vue` (clock, speeds, Step, Run to…, Reset, New Scenario, Save/Load, Dashboard, `?`, and the
  Display menu with the settings: Daylight, theme, Quality, Stats, ROB display), `KpiStrip.vue`, `OverlayToggles.vue` (overlays menu, view
  buttons, Follow next truck, `ColourByMenu.vue`), `debug/EventFeedPanel.vue`, `debug/InspectorPanel.vue`,
  `BayViewer.vue`, `FinalReport.vue`, `info/InfoWindow.vue` (the Dashboard), `ChartsHost.vue` -> `ChartsTab.vue`, `DepartureBanner.vue`,
  `FpsChip.vue` (teleported into the shared header slot), `PerfPanel.vue` (Quality, Stats), `PerfReadout.vue` (figures and Benchmark), `LocaleDateTimeInput.vue`,
  `modals/SetupDialog.vue`, `modals/SavesDialog.vue`, `modals/ShortcutHelp.vue`, `modals/GuideDialog.vue`, `setup/*` (one section component per
  part plus `*Validation.ts`), `ui/TtIcon.vue`.
- Composables: `useTwinScene` (renderer, camera, OrbitControls min 3 m max 3500 m, the frame loop, pointer picking),
  `useTwinShortcuts` (window keydown/keyup to store actions), `useSetupDraft` (`provideSetupDraft`/`useSetupDraft`: the
  setup dialog's draft shared by its sections).
- Frame loop (`useTwinScene.loop`): `controller.tick` -> `store.sync` -> rebuild on a new model -> (skip if busy)
  overlays, `setColourBy`, `applyCameraKeys`, follow, lighting (per sim minute) -> `view.update(displayTime, ...)` ->
  positional sound -> render -> quality meter. `perf().stats.poseMs` and `cpuMs` are smoothed per-frame costs; `boxesPosed` and `instanceBytes` (#246) are the last frame's counts (boxes posed, container instance-buffer bytes handed to the GPU upload), also in the performance readout.
  **One-click benchmark (#254):** the Benchmark button in `PerfReadout.vue` (works in production, no `__tt`) warns that the loaded run is lost (`perf.benchmarkAsk`, which Esc closes first), then runs `composables/useFrameBenchmark.ts` over the plan in `modules/frameBenchmark.ts` through `store.startScenario`, `store.runTo`, `perf.setSetting`, `store.setSpeed` and the `TwinView` (`viewPreset`, `cameraTo`, `cameraPose`, `setCameraPose`), samples every animation frame and downloads one JSON; progress is `perf.benchmark`. How to run and read it: [optimising/frame-rate.md](optimising/frame-rate.md).

## Setup dialog and start screen

- Start screen: before the first run `SetupDialog.vue` shows `setup/StartHome.vue` (`tt-home`), edge to edge: title,
  three choices, all filled in: terminal (tiles, `tt-terminal-tile`), version (`tt-home-versions`, only where the terminal
  has more than one) and scenario (a radio card per day of that version, `tt-preset-card`), the size of the run as edited (`tt-home-facts`), Start
  (`tt-setup-start-button`), and buttons for the settings (`tt-home-settings`), the test benches (`tt-home-benches`,
  the settings on that list), the saves (`tt-home-saves`, the saves dialog with only its load half) and the guide (`tt-home-guide`). Behind it is a
  still of the chosen scenario (`terminals/pictures.ts`), so the menu costs no 3D work. The settings' Back
  (`tt-setup-back`) returns with the edits kept (`tt-home-edited` says so); a chosen bench shows as `tt-home-bench`; a
  problem shows as `tt-home-problem` and disables or redirects Start to its tab. Over a run ("New scenario") the
  settings open alone, with Cancel. The choices are data, `terminals/catalogue.ts` ([scenarios-and-persistence.md](scenarios-and-persistence.md),
  Terminal folders); one still to come says "Coming soon" and is disabled. A version of the future has a folded list
  of its assumed figures (`tt-home-assumed`), and its run starts on its own date. A switch of terminal or version keeps the day the
  user asked for where it exists, and a terminal opens on the version last used there. `modules/lastScenario.ts` remembers the
  last scenario started from the dialog on the device (never a bench); a fresh load opens on it.
- Changed settings stay with their scenario until the page closes (`store.keptEdits`, filled by `useSetupDraft` when another
  scenario is picked): the card says "Changed", `tt-home-undo` goes back to the scenario as shipped. A run started with changed
  settings has `choice.edited`, and its default save name and downloads say "(changed)" (`persistence/saves.ts#runName`; the
  Overview page shows the same name). A save that is loaded again does not carry the mark. The settings opened over a run from a file show the file's
  (`choice.base`, #670); what the fields cannot show stays in the draft's `base`, is listed as "Settings not shown here", and goes with Start. `skin.css` (`body:has(.tt-home)`) lays the page header on the picture.
- Layout (#161): about 90vw (`width: min(90vw, 1440px, 100%)`), height capped to the sim area; only the tab body
  (`tt-setup-body`) scrolls. Tabs (`role=tab`, `tt-setup-tab-<scenario|vessels|yard|advanced>`, Left/Right arrows;
  panels `v-show` so drafts persist): Scenario (picker and detail), Vessels (`SetupVesselsSection`), Yard and equipment
  (layout, STS, landside, SHC, yard, vessel planning, modes), Advanced (`tt-advanced`: seed and start in `SetupSeedStart.vue`, end
  conditions, display, decisions in `DecisionSettings.vue`, whose tuning fields are below). Footer `tt-setup-footer`: plain name
  (`tt-setup-footer-name`, `data-scenario`), Cancel (with a scenario loaded), Start (`tt-setup-start-button`,
  `type=submit`, Enter submits).
- Validation on tabs: `modules/setupTabs.ts` (`CHECK_KEY_TABS`, `tabOfCheckKey`, `setupIssues`, `tabsWithIssues`)
  puts every problem on the tab holding its field: live list `tt-setup-issues-<tab>`, tab marked (red, alert icon,
  `data-has-error`, aria-label "(needs fixing)"), footer `tt-setup-footer-fix`, engine start error `tt-setup-error`.
  The form is `novalidate`: Start opens the tab of the first input the browser rejects, else the first problem's tab.
- Strategy tuning (#652): `modules/strategyTuning.ts` offers the params listed in `OFFERED` (`PAIRING_RADIUS_M`, `BALANCED_FILL_M`,
  `BALANCED_QUEUED_M`) of the chosen strategy, with limits, default, unit and description from the engine registry; the fields
  (`setup/StrategyParamField.vue`, `dp-param-<dp>-<name>`) sit in a fold under the strategy (`tt-tuning-<dp>`). To offer another
  one, add it there with a label and a row in the user guide; `PREDISPATCH_MARGIN_S` is left out, as `queueAreas.predispatchMarginS` sets it
  too. A valid number goes into `decisions.points.<dp>.params` as typed, in the engine's unit. Other text takes the param out of the
  config, stays in the draft's `paramTexts` and blocks Start (`validateTuning`, and `setCustomValidity` so the rejected-input path opens the
  fold). A change of strategy keeps only the params the new one declares (`withStrategy`), since the engine refuses any other.
- Picker (#145): `setup/ScenarioPicker.vue` with tabs Scenarios (presets, `Small automated` first) and Test benches
  (fixtures under `FIXTURE_GROUPS`), counts from data (`tt-count-scenarios`, `tt-count-benches`; tabs `tt-tab-*`).
  Rows (`role=radio`, Enter/Space/click) are `tt-preset-card` / `tt-fixture-row` with `data-scenario` = technical id.
  The tab opens on the selected kind; switching restores each tab's last choice. `setup/ScenarioDetail.vue` (right of
  the list, below under 760 px): kind, plain name, summary, `LayoutSketch.vue`, chips `tt-chip-*`, What it shows, What
  to watch for, Size of the run (`runLengthOf`), set-up facts `tt-summary-*`, the derived-bays note
  `tt-bays-assumption`. Model: `modules/scenarioPicker.ts` (`pickerModel`, `scenarioStats`, `statChips`,
  `layoutSketch`, `runLengthOf`, `presetCopy`, `scenarioDisplayName`, `pickerSectionOf`).
- Plain names only (#156): no technical id is visible text anywhere. Copy lives with the definition (fixtures:
  `fixtureCopy`; presets: `preset.<x>.*` keys via `CatalogueScenario.copy`, texts in `terminals/<id>/texts.ts`). A fresh load selects
  the device's last scenario, else `DEFAULT_SCENARIO_NAME` (TTI baseline), with its own seed and opens on Scenarios. Smoke specs that press Start on a
  fresh load and need a fixture call `pickScenario` first; `openSettings(scope)`, `openSetupTab(scope, tab)` / `openAdvanced`
  (`tests/browser/scenarioPicker.ts`) before editing a field (fields in hidden tabs cannot be filled).
- Start = `store.startScenario({ name, seed, startDateTime, overrides, shc, yard, endConditions })`. Start date
  default Monday 08:00 of the current week, local (`modules/time.ts#defaultStartDate`). The End conditions fieldset
  (`modules/endConditions.ts`) replaces the scenario's own only once edited; vessels blank = all scheduled.

## Strategy comparison

**Compare strategies** (#653, `components/modals/CompareDialog.vue`, `store/compareStore.ts`) runs a small paired-seed
experiment. What it measures and its relation to `tt:experiment`: [experiments.md](experiments.md), **In the browser**.

- `modules/strategyComparison.ts` turns the question into the experiment file and plan of `experiment/`, and the results into
  the two comparisons, the guard and one conclusion. Figures keep full precision; only the dialog rounds.
- `modules/replicateRunner.ts` sends one `ReplicatePlan` at a time to `worker/experiment.worker.ts`, a worker of its own, so
  the 3D run, its worker and the setup draft are never touched. Cancel terminates that worker; an answer that was on its way
  is dropped. A worker that breaks down costs its own replicate (invalid) and the rest go on in a new one.
- The store keeps a comparison going while the dialog is closed. Leaving Terminal Twin ends it; nothing is saved.

## What-if studies

**Try other crane splits**, **What if this crane stops?** and **How good are these forecasts?** ([studies.md](studies.md);
`components/modals/StudyDialog.vue`, `components/study/`, `store/studyStore.ts`).

- `modules/studyWorker.ts` starts one `worker/study.worker.ts` per study with the scenario, the seed and the point of the run on screen, and
  ends it on **Stop**, on closing and on leaving Terminal Twin. An answer that was on its way is dropped.
  A forecast study that is stopped, or whose worker fails, still judges the days it sent (`days` messages), once one of them can be judged.
- Before a study starts the dialog says what it will run and roughly how long (`study/estimate.ts`); while it runs, `StudyProgress.vue`
  shows the step, the share, the time gone and the time left. The pace of a finished study is kept per scenario name in `localStorage`
  (`terminal-twin.study-pace`, `modules/studyPace.ts`, every access guarded).
- Opening the dialog pauses the run on screen and changes nothing else in it. Results are not kept; **Save the result (JSON)** downloads them.
- A shift file is read in that worker, on this computer only.

## Shuttle challenge

**Beat the baseline** (#659, `components/modals/ChallengeDialog.vue`, `store/challengeStore.ts`, `modules/shuttleChallenge.ts`) turns
the fixture `shc-paired-dual-cycle` into a challenge. It uses the runner and worker of the strategy comparison, with one
`ReplicatePlan` at a time and `complete: true`, so that the result also carries a `RunCompletion` (`experiment/completion.ts`).

- **Fixed**: a copy of the fixture with only `shcDispatch` changed, run to its own end (both vessels away). Never a horizon: the
  shift takes just over an hour. The reference names `chained-nearest` itself, as the fixture selects `paired-dual-cycle`.
- **Score** (`scoreAttempt`): strictly less `shcEmptyDistanceM` (the headline KPI, as rounded there) and a finish no later,
  compared without a tolerance. Before that, `runProblem` refuses a run with an error, a broken invariant, other ship work than
  the fixture's 16 discharges and 16 loads box by box, a vessel still there or no finite figure. A reference with a problem gives no target.
- **Reference**: run again for each seed in each page visit and kept in memory only, so it is always of this engine version.
- **Same run**: `RunCompletion.trace` is a digest of all events but the scenario's start and the decisions. Only an equal digest lets the dialog say that two
  runs did the same. `shcKindSwitches` is the one measured figure it adds; it names no cause.
- **Seeds**: 73 to learn on, 78 as the second round. On the fixture's own seed 48 no pairing distance wins. What each seed gives
  is checked in `tests/shuttle-challenge.test.ts`: after a change to the engine that moves those runs, pick seeds again that have
  a win, and where the winning distance of the first fails on the second.

## Event-log comparison

**Compare event logs** (#660, `components/modals/LogCompareDialog.vue`, `store/logCompareStore.ts`) compares two exports of
`engine/export.ts#eventLogJson`. A worker of its own (`worker/logCompare.worker.ts`, logic in `worker/logCompare.ts`) gets the two
`File`s and answers with a small report of clipped texts. Stop, another file and closing terminate it. Files and result go with the window.

- **Reading** (`modules/eventLogFile.ts`): at most 10 MiB a file, checked on `File.size` before it is read, and 64 levels of nesting.
  Every envelope, `seq` and time in order, and each request with its failure and answer by correlation ID. The first fault refuses the file, with the event and field. Event types and decision points it does not know are let through.
- **First raw difference**: `diffEventLogs` as it is, so it is that of `tt:diff`. It compares texts, so another order of keys is a
  difference without paths; the dialog says so. `wallLatencyMs` never counts.
- **First different choice** (`modules/logComparison.ts#compareDecisions`): both logs step by step. Values are equal by key and value; the order of an array counts, as the order of candidates can decide a tie, and a missing key is not a null. Requests match by place, time, point, version, subjects and data, never by correlation ID. An answer is `jobId` with the twin
  choice as the engine reads it, `wtpPadId` or `slotId`. Any other difference is a boundary (`Boundary`) and ends the comparison.
  Only a `DecisionFailed` in one log is stepped over, as the fallback's answer belongs to the same request; it is reported. Requests without an answer at the end are counted.
- A new decision point with its own answer type: a case in `choiceOf`, `subjectOf` and the two fault tables, and its texts.

## Skin and landing page

- Tokens: `skin.css` (imported unscoped by `TerminalTwin.vue`) defines every colour, font, radius and shadow as
  `--tt-*` on `.terminal-twin` and `.tt-skin` (the FPS chip carries it in the shared header). Dark "control room" look:
  dark, nearly opaque panels (`--tt-panel`), cool white text, hairline borders (`--tt-hairline`), one
  signal-blue accent `--tt-accent` (dark text on it: `--tt-on-accent`), `--tt-warn` and `--tt-danger` only for
  warnings and alerts, Inter (`--tt-font`, `--tt-font-mono`). Control surfaces: `--tt-control` (a button at rest),
  `--tt-surface-sunken` (inputs, segmented-control wells), `--tt-surface-raised` (cards). Global `--color-*` tokens are
  remapped inside the scope, so other sims keep their own look.
- Themes: light is the default; `store/themeStore.ts` (`theme`, `toggle()`, localStorage `terminal-twin.theme`) puts
  `data-tt-theme` on `<html>` while the sim is mounted (`TerminalTwin.vue`; removed on unmount), and the
  `/* @theme light */` block of `skin.css` overrides the colour tokens under `html[data-tt-theme='light']`. Toggles:
  `tt-theme-toggle` (top bar settings) and `tt-setup-theme-toggle` (start screen, setup dialog rail). A new colour token needs a
  value in both blocks; `tests/skin.test.ts` runs the WCAG checks on both. Anything drawn outside CSS must follow
  the theme itself: charts take it as a parameter (`chartPalette(theme)`), `vesselCountdownLabels.ts` re-reads its
  tokens when the attribute changes.
- Patterns, repeated per component in scoped styles (no shared component yet): a segmented control is a sunken well
  with borderless options and the chosen one on `--tt-accent-soft` with an `--tt-accent-line` border (speeds, ROB,
  Quality, dashboard tabs, picker lists); a button is `--tt-control` with a hairline border, 2 to 2.6 rem high; the one
  primary action of a surface is a filled `--tt-accent` button (Start, Save, Run). The setup dialog is a rail (title
  and tabs, a column) beside the open tab on a wide screen and stacks below 900 px; its sections are cards.
  Icons: `components/ui/TtIcon.vue` (outline, 24 grid). `AudioControls.vue` (teleported to body) reads `--audio-popover-*`, set by
  `skin.css` on `body:has(.terminal-twin)`.
- No `backdrop-filter`: blurring the moving 3D view behind a panel costs GPU time on every frame. The panels are opaque enough to
  read without it.
- The shared page header (`SimPage`, outside the skin's scope) takes the skin's colours through the `body:has(.terminal-twin) .sim-header`
  rules of `skin.css`, and from 721 px wide it merges into the top bar while a run is open (`body:has(.tt-topbar)`).
- Rules (`tests/skin.test.ts`): components never write hex or `rgb()`, a literal `font-family`, or a global
  `--color-*`/`--font-*` in styles; they use `--tt-*`. WCAG AA 4.5:1 for text, accent, warn, danger and success on the
  panel over black, white and sea-blue backdrops. `SURFACE` (dashboard palette) equals `--tt-chart-surface`;
  `DATA_PALETTE`/`RAMP_PALETTE` equal `--tt-data-N`/`--tt-ramp-N`. A new colour goes into `skin.css` first
  (decorative data colours as `--tt-data-*`/`--tt-plan-*`). No `--font-retro`; define sim-local tokens for mono,
  warning or spacing.
- Icons: `components/ui/TtIcon.vue` (outline SVG, `currentColor`); `::before` marks use `--tt-glyph-*` masks. No emoji
  or text glyphs in templates.

## HUD layout

`.scene` in `TerminalTwin.vue` is a grid (`auto | 1fr | auto` columns and rows, `flex: 1 1 0px`). Regions
(`modules/hudLayout.ts#HUD_REGIONS`, each root carries `data-hud-region`): `topBar`, `settings` (in TopBar's Display menu),
`kpiStrip` (centre top, one slim row), `leftPanel` (events), `rightPanel` (inspector), `overlayBar` (centre bottom).
`overlappingRegions(__tt.hudLayout())` must be empty: `terminal-twin-hud.smoke.ts` checks every preset at 1280x720 and
1920x1080, panels open or closed. Add new HUD elements as a grid cell or inside a region, never `position: absolute`
over one. Active toggles show a check mark (state by shape, not colour alone). The bay viewer is a popup (top left
under the KPI strip), not a region.

Each bar is one row, so the 3D view keeps most of a small laptop window (the smoke spec requires over 75 % at 1366x650). What is
needed less often sits in one of three menus (`store/hudStore.ts` `menu`, one open at a time; `composables/useHudMenu.ts`; Esc,
H or a click outside closes): `display` (`tt-display-menu`, the settings), `speeds` (`tt-speed-menu`, all speeds; the bar shows
`QUICK_SPEEDS`) and `overlays` (`tt-overlays-menu`, with a count of those on). `PerfReadout.vue` floats under the bar while the
figures (FPS chip, P or Stats) or a benchmark are on. Browser specs open a menu with `tests/browser/hudMenus.ts#openHudMenu`.

## KPI strip, final report, dashboard

- KPI strip (`KpiStrip.vue`, `modules/kpiStrip.ts`): items moves, vessels, gross, net, shcBusy, shcEmpty, asc, yard,
  dwell; count-up (ease-out 600 ms, skipped with reduced motion), pulse on `crossedThreshold` ([A] thresholds).
  Fixed width: counts no decimals, rates and percentages exactly one (`Formatter.fixed`), tabular figures and a
  per-item `minWidthCh`. The secondary items (`SECONDARY_KPIS`: net, shcEmpty) show after More (`tt-kpi-more`, remembered). It shows the engine's state (up to the look-ahead ahead while playing).
- Final report (`FinalReport.vue`): docked panel when the display reaches the end; reason (`modules/endReason.ts`),
  highlights (`modules/highlights.ts`), headline, cranes, vessels, TOS handler table, export buttons (worker `export`,
  file names from `exportFileName`). Closable and reopenable. KPI content: [kpis-and-reports.md](kpis-and-reports.md).
  Its cards live in `components/report/`: `ReportUnfinished` (`modules/unfinishedWork.ts`), `ReportWaits` (worker query
  `longestWaits`, asked only on a press), `ReportCompare` (`modules/runComparison.ts`), `ReportShuttles` (`modules/shuttleTravel.ts`), `ReportTrucks` (`modules/truckFigures.ts`), `ReportLashing` (#661, `kpis.lashing`) and `ReportCopy` (over the shared `ui/CopyText.vue`, as the inspector's Copy decision JSON). `ReportCompare` and `ReportCopy` read
  `finalReport.run`, a `RunFigures` (`modules/runFigures.ts`) taken when the report is made; the pinned one is
  `store.baseline`, which no reset or load clears. A run from a save has `choice.fromFile`, as nothing says how it was edited.
- The Dashboard (`B` or `tt-dashboard-button`) is the info window, below. Two of its tabs are here: Charts (`ChartsTab.vue`, query
  `dashboard`: group Quay, Horizontal transport, Yard, Landside, TOS handlers; hour or shift bucketing) and Final report
  (`info/ReportPage.vue`: `FinalReport` with `embedded`). Landside appears only when its series exist (truck turnaround metrics
  plus a whole-run table, `buildLandsideSummary`). Closing after the end docks the report.
- Lazy ECharts: `ChartsHost.vue` fetches the `ChartsTab` chunk via `modules/lazyComponent.ts#createLazyComponent`
  (`loading | ready | error`; error shows Retry and suggests a reload because Chromium caches a failed module fetch).
  `ChartsTab` dynamically imports `modules/chartLib.ts`, the only runtime importer of `echarts` (tree-shaken: line,
  heatmap, custom; grid, legend, tooltip, dataZoom, visualMap, aria; canvas). Never import either statically
  elsewhere: `tests/dashboard-lazy.test.ts` scans sources, `terminal-twin-dashboard.prod.smoke.ts` checks
  `chartLib-*.js` is its own chunk, fetched when the Charts tab first opens and not by the overview.
- Pure layers: `engine/kpi/timeline.ts#buildTimeline` (Gantt rows: anchorage, mooring, work, unmooring per vessel, one
  work package per crane-split assignment, open bars closed at now); `modules/dashboardModel.ts` (`KPI_GROUPS`,
  `groupsWithData`, `buildGroupCharts`, `downsampleEvery`, `POINT_BUDGET` 1500, `buildYardHeatmap`, `blockFillPct`);
  `modules/dashboardOptions.ts` (option builders, `import type` only from echarts, `ChartFormat` from `store.fmt`,
  `buildGanttModel`; time axes count in wall-clock ms, so their ticks fall on round clock times); `modules/dashboardPalette.ts`.
- Charts: one line per entity, at most `MAX_SERIES` 8 (rest counted "N more not shown"), `sampling: 'lttb'`, inside and
  slider zoom, an HTML "Table view" of run totals per chart. Heatmap: block x hour of `yard.fill-pct`, one-hue blue
  ramp 0 to 100 %, plus a live "now" fill per block. Gantt: custom series per phase with an HTML legend.
- Palette: one validated set per theme, `chartPalette(theme)` in `modules/dashboardPalette.ts`. Dark:
  `SERIES_COLOURS` (`validate_palette.js --mode dark` on `#1a1a19`; 3:1 on the card surface `#182231` is tested). Light: `LIGHT_SERIES_COLOURS` on `#fcfcfb`
  (`--mode light`). Each surface is that theme's `--tt-chart-surface`; do not reorder or recolour without re-running
  the validator. The option builders in `dashboardOptions.ts` take the theme as their last argument.
  Gantt phases use the first five slots. Never colour alone: `SERIES_SYMBOLS`, `SERIES_DASHES`, legends, Gantt
  textures (`PHASE_PATTERNS`), heatmap values printed. Charts are `role="img"` with `aria-label`.
- Catalogue: all `dashboard.*` keys; a KPI title is `dashboard.kpi.<id>` (`kpiLabelKey`). A new `KPI_DEFS` row fails
  `tests/dashboard-model.test.ts` until it is in a `KPI_GROUPS` group with a title.

## Debugger, feed, inspector, picking

- Panels: `L` toggles the left `EventFeedPanel` (Step, Continue, breakpoints, filter, feed), `I` the right
  `InspectorPanel`. Both start collapsed, overlay the canvas, and open on a click or a breakpoint hit.
  Below 1,100 px (`TWO_SIDE_PANELS_PX` in `store/twinStore.ts`) only one is open at a time: the one opened last. Below 720 px it is a
  sheet over the lower part of the view, as wide as the screen. Buttons grow for a finger under `@media (pointer: coarse)`.
- Breakpoints (`modules/breakpoints.ts`): kinds `eventType`, `container` (in `subjects.containers`), `equipment` (in
  `subjects.equipment`), `decision` (`DecisionRequested/Resolved/Failed` of that point). The list goes to the worker,
  where `firstBreakpointHit` is the stop predicate of every advance, run and step, so the engine stops right after the
  hit and `Delta.breakpoint` names it. The controller keeps it as `pendingBreak` until the display reaches its time,
  then pauses with `breakHit`; the store opens the inspector on it. `play()`, a speed button, Run to… and Step clear
  it; Run to an event keeps one that lies behind the event it stops at. A breakpoint catches only events not yet processed (the engine may be up to the look-ahead ahead).
- Step (`.` or `tt-topbar-step`): one engine event per press at any speed; pauses. After a pause the engine may be
  ahead, so the display jumps to the stepped event's time. Pause first (Space or 0) to step event by event.
- Feed (`modules/eventFeed.ts`): store buffer `FEED_BUFFER_CAP` 1000 summaries; rows rebuilt every `FEED_REFRESH_MS`
  250 (never per frame), only events up to the display time, newest first, at most `FEED_MAX_ROWS` 150. From
  `FEED_SUMMARY_MIN_SPEED` x60 while playing, runs of `FEED_BURST_MIN_RUN` 3 same-type events collapse into "N x Type".
  Filter: space-separated terms that must all occur in the type or a subject id.
- Event inspector (`modules/eventInspector.ts#describeEvent`): payload (motion segments summarised), clickable subjects,
  decision handler, outcome, request and reply, and `tt-event-locations` (slots in maritime notation) under the raw
  JSON. A resolved decision has Copy decision JSON (`decisionJson`, `tt-decision-copy`); a yard slot decision also says how
  many legal positions it was given and which it took (`modules/yardDecision.ts`, `tt-yard-decision`).
  A `wtpPadSelection` decision shows why its pad won and scores another rule on the same request (`components/debug/PadChoice.vue`,
  `modules/padChoice.ts`, `tt-pad-choice`, #656): main thread only, from the event, with the scoring the engine exports. Cause chain via `op: 'why'`, newest first, ending at `ScenarioStarted` or an injected root; clicking an entry
  keeps the chain. A `StsWaitingForBox` or `StsBoxWaitEnded` event also shows where the box was during that wait (#654, `BoxWaitTrace.vue`,
  worker query `craneBoxWait` = `modules/craneBoxWait.ts`): one wait from its opening event to its end or the display time, split at the custody
  events of the box in `seq` order. Before an event that does not fit the last one the time is `unknown`. It is read on opening and every 500 ms while the
  wait is open; **Last wait for a box** on a selected STS opens the latest one. Closing the inspector drops the event (the selection stays), so it opens later without an old one.
- Entity inspector (`modules/entityInspector.ts#describeEntity`): container, or an equipment kind of
  `modules/equipmentKinds/` (sts, shc, asc, truck, vessel, hatch; each `EquipmentKindDef` has `describe`, optional
  `loadExtras` for `shcJobs`/`vesselStatus`, `bounds`, `sceneState`, `createRenderer`). Refreshed every 500 ms while
  open. Shows the engine's state (ahead of the display while playing). Container custody history is the engine's full
  history ("Held by" in maritime notation via `store.locations`, `modules/locationNotation.ts`); equipment "history"
  is recent feed events naming the id. SHCs show "Operational state" first.
- Picking (`modules/picking.ts`): `entityBounds(model, id, t)` gives each entity an oriented box (also the selection
  outline, margin `SELECT_MARGIN_M` 0.6); `pickEntity` returns the nearest container hit, else the nearest equipment or
  vessel. Boxes are generous (cranes and hulls enclose what is under them); containers always win, so a carrier is
  picked by its frame. A click is under 5 px and 600 ms; dragging orbits; clicking nothing deselects. Clicking a vessel
  also opens the bay viewer.
- Touch and pen: a tap opens nothing by itself. `TapLabel.vue` names what was tapped (`store.tapped`, outlined in the
  view) at the point touched, moving with it, for 6 s; tapping the label opens what a click opens (`store.openTapped`).
  Every selection clears the label. Only the first finger of a gesture can tap.
- Follow (`F` or the inspector button): the loop re-aims the orbit target at the selection each frame, keeping the
  offset; it releases when the entity leaves (a truck still to arrive keeps the camera still). Follow next truck (`N`,
  `tt-follow-next-truck`, `store.followNextTruck`): earliest known arrival at or after the display time
  (`SceneModel.nextTruckArrival`); pending (`followNextPending`) until `sync` resolves it; where no truck can come
  (`hasRoadTrucks`: no landside, or switched off by the subsystem modes) the button is not there and `N` gives a toast.
- Overlays (`modules/overlays.ts`, `OverlayToggles.vue`; drawn by `modules/overlayLayers.ts` from the scene model at
  display time): `laneGraph`, `reservations`, `occupancy` (WTP pads and ground positions free/occupied), `labels`
  (status labels above STS, SHC, ASC and vessels, decluttered by `modules/labelDeclutter.ts`: world size 36 x 8 m,
  priority selected then registry order), `ascRail` (ASC rail segments reserved or held, per ASC). `O` is the master
  switch. `scene().layers` reports counts.
- The view bar offers `viewsOf(config)`, and Follow next truck where `hasRoadTrucks(config)` (#650). View presets (`modules/viewPresets.ts#viewPresetPose`): quay, yard, gate (null without landside), trains (null without `rail`), overview; region
  centre as target, distance fitted to the aspect (FOV 45). `K Y G V`, `tt-view-<preset>`, `__tt.viewPreset`; all
  release follow.

## Dashboard, or info window (#513, #514, #518)

`components/info/InfoWindow.vue`: one full-size panel over the 3D view (`z-index` 10) that shows one **page** at a time. It is the
Dashboard: `B` and the Dashboard button open it on the overview and close it wherever it is; "Open its page" in the inspector
(`tt-open-info`, shown when the selected machine has a page) opens it on that machine; the end of a run opens it on the Final report.
X, Esc, `B`, Reset and New scenario close it. Pages today: overview, all equipment, all quay cranes, all yard cranes, all shuttles, one
of each, the whole yard, one yard block, charts, final report.

- A page is a small value, `InfoPage` (`modules/infoPages.ts`): `{ page: 'equipment' }`, `{ page: 'type', kind: 'sts' }`, `{ page: 'machine', id }`,
  `{ page: 'block', id }`.
- `store/infoStore.ts` (not `twinStore.ts`) holds the history, the page's data and the ways out: `open`, `back`, `close`,
  `showIn3D`. It closes on `twinStore.runCount` (a load or a reset) and on a phase change. Opened again, it has no
  history.
- `components/info/pages.ts` is the registry, the only file that knows which pages exist. `infoPageDef(page, config)` gives the
  window everything: view (the component's name), title, path, tabs, machine picker, worker query, what Show in 3D flies to; or null for a page
  that does not exist. `pageComponents.ts` turns the view into its component, and only the window imports it: the pages import the
  registry for their links, and in an import circle Vite reloads the app, and loses the run, for every edit of a page.
- **To add a page:** for a machine type, an entry in `MACHINE_PAGES` (two views, its ids, its query); for anything else, a
  case in `infoPageDef`; then the components in `pageComponents.ts`. Do not edit the window. A page that is a tab of the Dashboard also goes in `mainTabs` (`tab` says which one a
  page belongs to; `subTabs` are the machine types under Equipment). Every path starts at the Dashboard (Dashboard › Equipment ›
  Quay cranes › STS107). `InfoLink` to a page without a definition is plain text and turns into a link once the page is there, so
  link to blocks already.
- **Links to the other windows (#519):** the bay viewer (with the crane plan) and the truck bookings are steps of the same history:
  `InfoPanel` in `modules/infoPages.ts`, `{ panel: 'ship', vesselId, mode, bay, plan }` or `{ panel: 'gate', view, filter }`.
  `InfoLink` leads to them like to a page. While one is the last step the Dashboard is hidden and the window has a Back button
  (`PanelBack.vue`). A link inside such a window says so with `from="ship"` or `from="gate"`: Back then returns to it as it was left (bay,
  view, plan, list filter). The page opens over it, so Esc closes the page first and then the window. Closing the window (X, Esc) ends
  the way back. Opened from 3D or the bottom bar it has no history and no Back. By a link, one of the two takes the place of the other.
  - From the Dashboard: quay crane page to This bay and Crane plan; a ship in the overview to Whole ship; the overview's truck
    stage to the bookings; a block to its trucks in the bookings' list, and to the quay cranes that wait for its boxes.
  - To the Dashboard: `bay/CranePages.vue` (the cranes of the bay, or of the ship); the block of a truck in the bookings' list; the
    bookings' title, up to the overview.
  - Tests: `tests/components/window-links.test.ts` (also: the same figure in two windows), `tests/browser/info-window.smoke.ts`.
- **Data:** the page's query (`null` for a page that needs none) is asked with `at` = the display time, on opening and then once a second while the window is
  mounted, not while the clock stands still. It must count only what has happened by `at` (the engine is ahead): an
  incremental reader in the worker plus a pure builder. The answer reaches the page as `data`.
- Shared parts: `ui/TtButton.vue`, `ui/TtTabs.vue` (tabs, or a choice); in `components/info/` `StateBar` (split and legend),
  `StateStrip` (what it did in time order), `HourBars`, `MachineChips`, `WaitBlocks`, `BoxPlace`, `JobText` (a sentence
  on a shuttle's job, with its links), `CraneBoxesList`, `SortHeader` (a
  column that sorts its table, both ways; rule in `modules/tableSort.ts`), `infoPage.css` (cards, facts,
  the table of a page of them all; import it scoped; lay out with `@container info`). `modules/infoPeriod.ts`: the 2 hours, the
  whole hours, boxes an hour.
- **Rules for every page**, learnt from using the first ones: a table sorts by each of its figures and by name or number,
  both ways, from its column heads (`SortHeader`; `list` when the rows are buttons); coloured bars carry a title and a key
  right where they stand, not in a note further down; what looks like a button or an arrow does something on that page; a
  thing drawn on a map opens its page.
- **Colours** of what a machine does: `--tt-state-*` and `.state-*` in `skin.css`. Waiting is ink, as in the crane plan
  (`.wait-box`). Orange is digging in the yard, and nothing else.

Quay cranes: query `quayCranes` = `modules/quayCranes.ts#collectQuayCranes` over the crane logs of `worker/craneWork.ts`, the
same logs the Crane plan view reads (`craneWorkOn`).

- Time split: the buckets of `engine/stsProductivity.ts` at `at` minus those 2 hours before. `cycle` is moving boxes; `lashing`,
  `ground`, `rail`, `reposition` and `boom` are other waits; `done` and the time before the first package are "no ship". They
  always add up to the period (the last 2 hours, or since the start).
- Boxes an hour: `workRate`, on every page: over the time with work only. The average is over the cranes that had work in the period.
- **No work** (`idle`: before the first ship, between ships, after the last) is not a wait. It shows as a striped gap (`.state-idle`), is
  named in every legend, and an hour without any work is null in `hourly` (a gap, not 0).
- A wait is put on the yard block the box last stood in. Next boxes: the crane's packages in work order, less what it had
  lifted by `at`, each with its holder from the custody history.
- `shuttles`: the shuttles on a job for each crane now (`modules/shuttles.ts#shuttlesByCrane`), the way from a crane to them.
- Tests: `tests/quay-cranes.test.ts` (real runs against `stsProductivity`; the engine ahead of the display),
  `tests/components/info-window.test.ts`, `tests/browser/info-window.smoke.ts`.

Yard cranes (#516): query `yardCranes` = `modules/yardCranes.ts#collectYardCranes` over the log of `worker/yardCraneWork.ts`
(spans per crane, digging lifts, when each job could be done) and the quay crane logs.

- Names on screen: "B13 WSTP crane" (`B13-ASC1`), "B13 LSTP crane" (`B13-ASC2`), "B13 yard crane" in a block with one crane:
  `modules/yardCraneText.ts`. `MACHINE_PAGES` takes a `label` for this.
- Time split (`yardSplit`): from `AscJobAssigned` to `AscReady`, by job: `rehandle` is digging, a `truckId` is trucks, anything
  else is ship boxes; `AscYieldAssigned` to `AscReady` is clearing out of the way; the rest is no work. It adds up to the period.
- **No work** is a crane without a job it can start. On the peak day in about a tenth of that time a job for its end did wait,
  nearly always because the block's other crane was digging for it or stood in the way.
- **Digging lifts** (`digLifts`): `AscStacked` with `rehandle`, so a box still in the air does not count yet. Use this one count on
  every page. A digging lift is also a job, as in the series `asc.jobs` and `asc.cycle-time-s`.
- **Averages** (`averageYardCrane`) are over the cranes at the same end that had work: WSTP cranes dig far more than LSTP cranes.
- Quay crane waits caused by a block: `modules/quayCranes.ts#blockWaits`.
- Jobs waiting in a block, at the display time: jobs the engine has open now plus those it started later, each from when it could
  be done (box at the WSTP, truck in its bay, place on the quay given). A box fetched ahead has no event of its own, so it counts
  from when its job number, or a higher one, was first seen. `sinceS` is that time. An idle crane beside waiting jobs says whether
  they are for its end (`worksJob`).
- The crane buttons stand in two rows, WSTP over LSTP, one column per block (`MachineChips` `pairs`); on a phone they slide sideways.
- Tests: `tests/yard-cranes.test.ts` (small runs), `tests/yard-peak-day.test.ts` (the figures measured on the peak day, kept in
  `yard-peak-day.reference.json`; a run of about a minute), `tests/components/info-window.test.ts`.

Shuttles (#515): query `shuttles` = `modules/shuttles.ts#collectShuttles` over the logs of `worker/shuttleWork.ts`.

- Time split in four, from the events: `carry` and `fetch` (driving empty or picking up) are the pairs of states of
  `engine/shcStates.ts`. Standing still is split by whether it has a job, not as the KPIs do: `wait` has one (the way, or a
  place at the yard, is not free), `idle` has none, parked or at a queue spot. `idle` is the shuttles' "no work": a striped gap,
  never a wait. `wait` + `idle` = the KPI states `parked`, `queuing-to-collect` and `queuing-to-deliver`.
- Boxes an hour count only time with a job, so they are much the same for every shuttle; the boxes in the period (`periodBoxes`)
  show who got the work.
- `mostBusy`: the most shuttles on a job at one moment of the period, so how many of them were needed. Shuttles without any job in
  the period share one line under the table.
- A job runs from `ShcJobAssigned` to `ShcCleared`; a twin carry is one job of two boxes. The engine's `jobs` counts boxes
  when a job is given, `totalBoxes` when it is finished.
- Average job: over all jobs finished in the period, so every job weighs the same. Driven empty: metres as the KPIs count them.
- Tests: `tests/shuttles.test.ts` (real runs against the engine's KPIs; the engine ahead of the display).

Yard blocks (#521): `{ page: 'block', id }`, query `yard` = `modules/yardBlocks.ts#collectYard`, over the same logs as the yard
cranes. `{ page: 'yard' }` is the whole yard: `BlockStrip` without its arrows, `BlockMap` (a click opens the block at that bay, `bay`
in the page value), `BlockTable` (every column sorts, both ways: `sortBlocks`).

- A box is where its custody history had it at the display time. **Wanted**: booked to a ship at the quay then. **In its way**: the
  boxes above it (`engine#blockersOf`) that leave later or not at all.
  When a box leaves: `modules/loadTimes.ts#loadTimes`, which walks each quay crane through its own work
  packages from the display time at the pace of its first plan, so cranes and ships load side by side. A box whose truck has come to the gate
  leaves 20 min after it came (`TRUCK_COLLECTS_S`); a booking names no box before that, so other boxes for trucks count as in the way.
  The engine's own order for choosing where a dug-out box goes (`retrievalRanks`) is separate and stays as it is.
- Time in the yard: `startAges` is read when the run starts, because digging a box out resets the engine's `yardSince`.
- A box lists what is in its way (`over`): pointing at it marks those boxes. "Next boxes to dig out" opens the box's bay.
- `calledToDig`: boxes of a load work package that is released, so a bay its quay crane loads now or next.
- In and out in the last hour leave digging out. Truck time is from standing in the bay to the box being off or on.
- `BlockStrip` (every block as a bar) takes the left and right arrow keys while it is on screen, before `useTwinShortcuts`, where
  they turn the camera. `BlockBoxes` opens on `worstBay`. `BlockCrane` compares with the cranes at the same end.
- Box colours: `modules/yardBoxColours.ts` and `--tt-box-*` / `.box-*` in `skin.css`. Orange is digging only, and no box colour is one
  that a crane's work has on the same page.
- How boxes are placed: the strategy of the running config (`yardAllocation`, `rehandleTarget`). The share on their own kind
  (`ownKind`, by `yardGroupKey`) shows only with `grouped`. What `yard.avoidDigs` did (`YardData.digs`) shows only with that setting.
- Tests: `tests/yard-blocks.test.ts`, `tests/yard-peak-day.test.ts`, `tests/components/info-window.test.ts`,
  `tests/browser/info-window.smoke.ts`.

All equipment (#517): query `equipment` = `EquipmentData`, the answers of `quayCranes`, `shuttles` and `yardCranes` at one time,
null for a type the scenario lacks. `modules/infoEquipment.ts` only joins them; it counts nothing itself.

- `modules/infoEquipmentText.ts#equipmentTypes`: each type's machines and states in one shape, for `MachineTypeCard` (tiles by what
  each does now; per state how many now, and its share of the period). Text on a filled tile: `--on-state`, beside `--state` in `skin.css`.
- `modules/landMachines.ts` (`LandMachinesCard.vue`, only with `landside.handover`): the shuttles for trucks and trains and the reach stackers, from
  the gate book's shuttle spans and `collectTrains`. The host adds it for the equipment page only, not for the overview.
- Shares are of the whole period, time without work included, so sentence, table and bar say the same number.
- Who waits for whom (`waitingCranes`, `yardCause`, drawn by `WaitingCranes`): the box, and the yard crane that digs for it, brings it
  or has another job first.
- Work done (`workDone`): the last hour of each type's `hourly`; "each" is over the machines that had work in that hour.
- Tests: `tests/info-equipment.test.ts`, `tests/yard-peak-day.test.ts`, `tests/components/info-window.test.ts`.

Overview (#518): `{ page: 'overview' }`, the Dashboard's front page. Query `overview` = `modules/infoOverview.ts#collectOverview` over the
answers of `equipment`, `yard` and `gateBook`, so a figure is the same here and on the page it leads to. It counts only a ship's
boxes done (`moveTimes` of its crane calls) and the trucks that left each hour (`trucksOut`) itself.

- Stages, in the way of a box (`OverviewStage`): ships, quay cranes, shuttles, yard cranes, yard blocks, trucks. A stage the scenario
  lacks is left out. A stage with `to` is a link as a whole. The ships have no page: their stage goes to the list of ships on the
  page, whose names open the bay viewer. The truck stage opens the truck bookings.
- A stage's bar is the time split of the period; its key leaves out states under 3 % (`StateBar` `named`).
- The figures "in the last hour" are the last bar of the hours below or of the machine page.
- Tests: `tests/info-overview.test.ts`, `tests/yard-peak-day.test.ts`, `tests/components/info-window.test.ts`.

## Trains (only with `rail`, #564)

- **Trains** (`TrainsPage.vue`) and **one train** (`TrainPage.vue`): `modules/trains.ts#collectTrains` (query `trainsPage`), text in
  `modules/trainText.ts`. A box is where its custody history had it at the display time, so the page never runs ahead of the 3D view.
  Expected ready time: the lifts left at the train's own pace (the planned pace before its 8th lift), plus the checks.
  The page is `wide` (`pages.ts`), and from 100rem the other trains stand beside the figures. `TrackDrawing.vue` draws the track to scale
  in as many rows as keep a box readable at the width there is (`modules/trackRows.ts`, #687), with the machines of the 3D view
  (`RailVehicle.vue`). On a phone nothing scrolls sideways: the train takes more rows and every other train is a card.
- **Overview:** a Trains stage and a line for the train at the track beside the ships. **Yard:** boxes wanted by the next and by later
  trains (`forTrain`, `trainToDig`, `forLaterTrains` of `modules/yardBlocks.ts`), the bar strip switches between ships and trains, and the
  maps have a **Leaves by** colour. **Yard cranes:** activity `train` next to ship and truck.
- **What brings or takes a box** is decided in one place, `modules/carrierKind.ts` (`cameBy`, `leavesBy`): the 3D colours, bay view,
  yard maps and counts all ask it. Trains book boxes at the start and move those that missed one; the scene hears of it
  through `Delta.bookings`.
- **Final report:** `KpiReport.rail`. **Setup dialog:** trains a day and one layer or double-stacked (`scenario/railSetup.ts`), only
  with trucks served beside the gate, and no second layer where the scenario's `rail.maxStack` is 1.
- Tests: `tests/trains-screens.test.ts`, `tests/track-rows.test.ts`, `tests/components/track-drawing.test.ts`.

## Truck bookings (gatehouse)

`components/GatehousePanel.vue` (popup, floats like the bay viewer). Opens on a click on the gatehouse in 3D or
`tt-gatehouse-button` in the bottom bar; both exist only with a landside. State: `store.gatehouseOpen`, `gateFilter`, `gateView`
(Overview, Trucks and trains with `rail`, Forecast, Visit types, By time, Breakdown, List; back to Overview on a new scenario), `gateBook`; re-read every second while open.

- Gatehouse hit: `modules/picking.ts#gatehouseBounds` (control office, canopy, kiosks; not the open lanes).
  `picksGatehouse` gives way to an entity that stands in front of it. Hovering it sets a pointer cursor and a title.
- Data: query `gateBook`. `modules/gateBookings.ts#createGateBookReader` keeps one `TruckVisit` per booking (or per truck
  without one) and reads only the events added since the last query; the host makes a new reader with every new log
  (load, reset, rewind, restore). `buildGateBook` cuts that at the display time, so the panel matches the 3D view and
  not the engine's lead. A truck still to come shows its slot, never the arrival time the engine has already drawn.
- Stages: still to come, at the gate (queue and kiosk), on the terminal, been and gone (gate-out). Late = passed the
  gate, or still waits at it, after its slot ended; the `appointmentsDelayed` KPI counts only those that passed.
- Drivers who stray from their booking (#658): `GateBookData.maxLateS` is set, every booked row has an `attendance` (`engine/appointments.ts#attendanceOf`,
  cut at the display time, so a rewind turns a no-show back into pending) and `GateBook.attendance` the counts. A no-show is the stage `absent`, which
  shows only there. Nothing in the book tells who will stay away: the forecast counts them as still to come, in the
  present slot once their own is over.
- Overview: `gatePulse` (clear, busy or backed up from the longest wait now; unless clear, pace let in against the bookings
  of the next hour), the stages, `meanVisit` (where the time went for the trucks that left in the last hour, with their P50 and P95 by nearest rank) and
  `gateInsights` (on time, jobs changed, worst slot, slowest block, next peak). Every stage and card opens the List
  with its trucks.
- Truck places (`GatePlaces.vue`, counting in `modules/truckPlaces.ts`, only with `landside.handover`, #577): who stands on each place and for how
  long, and what each shuttle that serves trucks is doing. A truck and a shuttle are selected by a click.
  A truck that waits says for what (`TruckWait`): its block digs, its box is set out, or a shuttle comes.
- Trucks and trains (`GateLand.vue`, counting in `modules/landWork.ts`, only with `rail`, #564): boxes the shared shuttles set down each hour
  for trucks and for trains, and those booked or expected in the next 6 hours, against the most they did in an hour so far. Below it the
  truck places, the imports by what takes them away (`modules/carrierKind.ts#leavesBy`) and the length of truck visits with and
  without a train at the track. `collectLandWork` reads the trains and the imports beside the engine (`GateBookData.land`).
- Forecast (`GateForecast.vue`, counting in `modules/gateForecast.ts`): the trucks still to come per slot for the next 4, 12
  or 24 hours, as figures, a chart and a table that sorts by any column. With bookings it counts them, with the places left
  per slot, and stops where the bookings stop. Without, it is an estimate: the mean of `hourlyProfile` at the usual `mix`
  (plus scripted trucks) with the 10th to 90th percentile of a Poisson count, never the arrival the engine has drawn; the
  jobs may differ, as the engine swaps one it cannot do. The Overview's "next 4 hours" card opens it.
- Visit types (`GateVisitTypes.vue`, counting in `modules/gateVisitTypes.ts`): trucks per hour, stacked by drop off, both and
  collect, or with empty and laden apart (`dual` is always laden: an export in, an import out). Hours gone by count the
  trucks that came, hours ahead take the forecast, the present hour has both. One hue per visit type, stripes for empty.
- Phases of a visit: queueing, checked in and to the block (`TruckGateStarted` to `TruckAtStall`), at the yard crane (to
  `TruckInterchangeDone`), driving out. On-time card: a late truck that arrived before its slot ended was held up by
  the queue.
- Job changed (`swapped`): the engine turns a booked job into an empty drop-off when no box or ship is ready for it. Rare
  since 0.83.0, because a job that cannot be done is already swapped while booking (#525); the panel shows the job booked
  then, not the one first asked for (`Appointment.askedFor`). An export for a ship after the run has no ship here.
- Without `landside.appointments` (the baseline) trucks are not booked: the panel says so, lists arrivals per hour
  and estimates the ones to come.
- Tests: `tests/gate-bookings.test.ts`, `tests/gate-forecast.test.ts`, `tests/gate-visit-types.test.ts`, `tests/components/gatehouse-panel.test.ts`, `tests/picking.test.ts`,
  `tests/browser/gatehouse.smoke.ts`.

## Bay viewer

`components/BayViewer.vue` (popup, not modal, not a HUD region). Opens on a vessel click in 3D or `tt-open-bay-viewer`
in the vessel inspector; X or Esc closes; a new scenario closes it. Text: `bayViewer.*` keys.

One component per view (#512): `BayViewer.vue` is the window (header, view switch, refresh, floating, tooltip) and builds the
view-model; `components/bay/ThisBay.vue` is This bay, made of `BayPlanCards.vue`, `ShipStrip.vue`,
`BayTimeStrip.vue`, `BayCrossSections.vue` and,
in the side column, `BayPackages.vue` or `BayWeightSummary.vue`; `components/bay/WholeShip.vue` is the whole ship; `CranePlanView.vue` is the crane plan. A new view is a new
component in `components/bay/` that the window picks by `store.bayViewMode`.

- Data: worker query `bayView` -> `BayViewData` (`modules/bayViewData.ts#collectBayViewData`: slots, the box in or
  booked to each, work packages, ROB boxes, ports, `now`). `store.refreshBayView` runs every 1000 ms while open (skips
  if one is in flight) and passes the reply through `modules/bayViewScene.ts#bayViewDataAt(data, model, displayTime)`
  (#159): each box takes its custody at the display time from the scene model, and ROB boxes come from the scene
  model, so bay view and 3D vessel always show the same boxes; box properties for time-based colours stay at engine
  time. `tests/bay-view-3d-match.test.ts` proves it on the TTI baseline at five display times.
- View model (`modules/bayView.ts#buildBayView(data, bay, { colourMode, locate, plan, robDisplay })`, pure): deck and
  hold of one bay, strip, counts, packages, legend, prev/next. A package row carries its own cells (`slotIds`; a load
  package its band, so a bay section's several load packages under `grouped` stow show apart, #431) and its maritime
  tier range (`tiers`, listed as "tiers 02 to 04"); hovering a row outlines its cells (`.in-package`). Exports `slotStatus`, `bayOrder`, `stepBay`, `stripOf`,
  `defaultBay`, `planStatuses`. Cell status: `planned-discharge`, `planned-load`, `in-progress` (box on an STS
  spreader), `done` (a discharged slot finds its box as the first owner in custody history), `rob`, `empty`. Cells
  outside the hull profile are `absent` (`tt-bay-absent`), so the hold reads as a V.
- Discharge plan | Load plan (#162, `tt-bay-plan`, `tt-bay-plan-discharge|load`): `discharge` shows discharge slots,
  `load` non-discharge slots; the other move's slots read `empty`; ROB shows in both. `store.bayPlan` is `discharge`
  on every run start and kept across vessels. Each is a card with the boxes the vessel still has to move in that plan, over
  all bays (`tt-bay-plan-count-discharge|load`; a box on a spreader still counts), and done of total with a bar
  (`vesselProgress`, #427; `data-done`, `data-total`; the whole call in the tooltip).
- Bay strip (`components/ShipStrip.vue`, `tt-bay-strip`): the ship from its side, bow left, with bridge and funnel between the bays where
  the class has them there (`StripEntry.gap`, #568). Each bay has a deck stack and
  a hold stack as tall as the boxes the shown plan moves there (`StripEntry.deck`, `hold`; one scale per ship), the part
  still to move in the plan's colour, the rest in the moved colour, and the crane with an active package (`StripEntry.cranes`) over it.
  Under each bay number (`tt-bay-slip-<number>`) how late the bay runs, red from `LATE_S`; empty without a crane plan.
- Paired panels (#127): the component draws `view.panels`: `fore` (even-1, left) and `aft` (even+1, right) odd bays
  around a 40 ft bay. A 40 is the fore cell plus a paler aft `continuation` (named in the key). Cells (CSS `--cell`)
  fit the width up to 26 px; once the user has resized the panel (`.sized`) they fill its width and height. Selectors
  `tt-bay-panel-fore|aft`, `data-continuation`, `data-rob`; exclude `[data-continuation]` when counting.
- Axes use maritime numbers (`vesselBayNumber`, `vesselRowNumber`, `vesselTierNumber`, port first); hover shows slot
  notation and POL, POD, ISO type, line, direction, weight, weight class. Strip lists bays bow first; it opens on the
  first bay with work (`defaultBay`). Packages show crane, state and done of planned (hatch steps have no count).
- The panel floats in both views (`composables/useFloatingPanel.ts`): drag the header (it may hang over the sides and the
  bottom, its header stays in reach), resize from the corner handle, double-click the header to put it back. A drag leaves
  the size to the content, a resize fixes it. Kept in `localStorage` under `tt.bayViewer.panel`, guarded. The final report
  over the scene drags the same way (`tt.report.panel`).
- Follow (`tt-bay-follow`, `composables/useFollowCrane.ts`): the bay on show stays the one the crane works, until another bay or vessel is picked.
- The Colour by list (`tt-bay-colour-mode`) is the window's own (`store.bayColourBy`): a pick there leaves the 3D view, the ship's
  boxes included, as it is, and the overlay bar's menu (`store.colourBy`) leaves the window. It lasts from ship to ship; a run starts at State.
- The window lies over the overlay bar where they meet, except while one of the bar's menus is open.
- Limits: a snapshot from before spec #106 shows boxes without properties.

### This bay against its first plan (#512)

`components/bay/BayTimeStrip.vue` (`tt-bay-times`), between the ship profile and the cross-sections in every colour mode; not
drawn for a bay without crane work or before the plan exists. Figures: `modules/bayTimes.ts#buildBayTimes(model, bay, works)`
(pure, tests `tests/bay-times.test.ts`) from the crane plan model, which `composables/useCranePlanModel.ts` builds once per view for This
bay and the crane plan alike. So `store.refreshBayView` reads `cranePlan` and `craneWork` with `bayView` in every view, and
opening another vessel clears all three.

- The delay (planned to real or expected finish) is split in two: *before the crane got here* (real minus planned start) and
  *in this bay* (the rest). Time won reads as "gained" or "early", never as a negative time. The job that ran over by most is named
  only when it explains at least half of the time lost in the bay.
- Waiting is a share of the crane's time in this bay so far, never of its whole shift and never summed hours. No swatches here: the
  `.wait-*` colours share the palette with the cranes named just above.
- Two lanes, first plan (dashed) over what really happens (solid up to now, pale after). Jobs of one kind that follow each other are one
  block, and hatch covers have no label. A band joins each block to its new place; stripes run from the first planned finish to
  the expected one (solid once it happened).
- Red means late by `LATE_S` (30 min, `modules/cranePlanView.ts`) or more, here, on the ship profile and all over the crane plan. Less than that stays grey: the first plan's own start times are 9 to 32 minutes out on the TTI peak day.

### Whole ship (#512)

`components/bay/WholeShip.vue` (`tt-bay-ship`): the ship's finish against its first plan (`tt-bay-ship-finish`: the crane plan's `finishS`
and `plannedFinishS`), the plan cards, then a card per bay, bow first (`tt-bay-ship-<number>`; 8 across for more
than 16 bays, else 5, fewer in a narrow window; on a ship with bridge and funnel between its bays (#568) in three groups with a
heading, before the bridge, between them, behind the funnel): how late the bay runs, its cells in the plan shown, a bar and the boxes to go over
**both** plans ("finished", or "no work" faded), and a green outline with the crane's name while one works there. A click or Enter opens
the bay in This bay (`showBayFromPlan`). In a window the user has sized, the cards share its height.

- Data: `modules/bayShip.ts#buildShipCards(data, plan)` (pure, tests `tests/bay-ship.test.ts`), one pass over the slots. It does not call
  `buildBayView` per bay (24 of them a second on the largest ship); a test holds its cells equal to that view's.
- Cost: one SVG path per state and bay, never an element per cell. Vue writes a path again only when its text changed, so a
  refresh redraws only the bays that moved.
- Two 20 ft halves are one square, and the one that says most wins: on a hook, to move, moved. Colour by does not
  apply here.
- One colour per state, in every part of This bay and Whole ship: to move in the plan's own colour, on a hook green, moved pale green
  (`--tt-data-moved`: cells, ship profile, progress bars), staying aboard grey (`--tt-data-aboard`; striped in This bay), empty an outline.

### Weight (#512)

Not a view: it comes with Weight in the window's Colour by list. Figures: `modules/bayWeight.ts#buildBayWeight(data, bay, plan)` (pure,
tests `tests/bay-weight.test.ts`), over the display-time data like the rest of the viewer.

- Three stows (`stowOf`): `sails` = ROB plus the box booked to each cell (an empty not chosen yet weighs the tare of its size),
  `now` = ROB plus the boxes in her cells, `arrived` = ROB plus every box she brought. The side column always speaks of
  `sails` (and `now` for the whole ship). The drawing follows the plan: Load plan draws `sails`, Discharge plan `arrived`.
- Cells: tonnes, shaded on one hue from 2 to 32 t; the number hides when the cell is under 16 px wide, and a line then says to
  enlarge the window (`tt-bay-too-small`). ROB boxes are shaded too,
  with a cut corner. Under each cross-section
  (`tt-bay-stacks-fore|aft`) a bar and the total of each whole stack: deck, hold and both halves, so the same under both.
- Red outline: a box standing directly on one more than 10 t lighter (`heavyOnLight`: same bay and row, the tier just below,
  overlapping half). The lowest tier on deck stands on the hatch cover, so it is never marked.
- Side column (`tt-bay-weight`): the bay's weight and its share on deck, three balance bars (`tt-bay-balance-bay|shipNow|shipSails`,
  quay side is internal row 0; the middle row of an odd beam counts for neither side) and the boxes on much lighter ones, all of
  them and those loaded here (the rest stay aboard, so their weights are made up), with a link to the bay that has the most.
- Limits: the weights of boxes staying aboard are drawn at random when the scenario starts (`scenario/robBays.ts`), so the
  balance is only as real as that draw. The sim has no stack weight limits, ballast or stability, so none are shown.

### Crane plan view (#288)

A This bay | Whole ship | Crane plan switch (`tt-bay-mode`; ids `bays`, `ship`, `crane-plan`) sits at the top of the bay viewer;
`store.bayViewMode` keeps it for the run (back to This bay at a run start). Crane plan shows the whole vessel: bays across in quay order, time down, a band per crane, a bar per
package (actual times once started), predicted conflicts, neighbouring vessels' cranes as obstacle lines and a now line.
Solid bars really ran, pale ones are predictions. Over the chart: the first planned and the expected finish, the slip
between them (`finishS`, `plannedFinishS`), the share of the cranes' time spent waiting, and the predicted conflicts when
there are any; the strategy is under the key.

Slip: a slim lane left of each bay's bars holds the bay's first plan (dashed) and, below it, red (grey under `LATE_S`) for how far past that it
ended (striped: should end), with the time in words under the bay (`baySlips`, `craneSlips` of the model). A card over
each crane's bays (`CranePlanCard.vue`) says how late it runs, its boxes an hour against what it needs from now to finish
at its first planned time (`neededPerHour`), its pace per 20 minutes, and its waiting. Waiting is always a share of time:
the cranes work side by side, so their summed lost hours come to more than the ship is late and only confuse. Its four
kinds (`WAIT_KINDS`: box to load, room on the quay, hatch cover, another crane) have the `.wait-*` colours of `skin.css`;
waits of a minute or more are drawn on the bars. Container queries drop detail from slim cards and columns. The expected
finish assumes no crane waits again, so it is a lower bound.

Data for that: worker query `craneWork` (`worker/craneWork.ts` keeps one log per crane and walks only the new events, in the buckets of
`engine/stsProductivity.ts`), read at the display time by `modules/craneWork.ts` (tests: `tests/crane-work.test.ts`). Each crane heads its bays and has a stable colour (`craneColour`: the number in its id modulo 8, as
the `.tt-crane-0..7` classes of `skin.css`, shared with the ship profile). Hovering a crane (head, bar or key entry)
highlights all its packages; a click pins that and selects the crane in the 3D view (`store.select`). Hovering a bar shows
its times and waiting, and a dashed box where the plan first put it. The key gives each crane's
boxes to go (its bays of the strip, both plans) and expected end. Where the bridge or the funnel stands between two bays (#568) the columns leave a slim gap with its name (`PlanColumn.gaps`, `gapsAt`).
The columns share the chart's width, slim enough for a
whole ULCV in the default panel; the chart scrolls under its header and
opens at the now line. The key sits right of the chart when the content is at least 600 px wide (a container query), else
under it. Time ticks fall on whole hours of the run when at most 14 fit (`timeTicks`) and read as the time of day; bars
show their move count when tall enough. The Discharge | Load cards belong to This bay and Whole ship and are
hidden in Crane plan. A package click calls `showBayFromPlan`. Data: worker query `cranePlan` (read at the viewer's 1 s
refresh, engine time, not display time); model: `modules/cranePlanView.ts` (tests: `tests/crane-plan.test.ts`, smoke
`tests/browser/crane-plan.smoke.ts`). The dashboard Gantt draws each crane's packages as bars coloured by kind (phases
`package`, `packageLoad`, `packageHatch`). The final report has a Plan accuracy table (`planAccuracy` query).

## Colour by and the ROB display

- `ColourByMenu.vue` (in the overlay bar): dropdown `tt-colour-by-select`, legend `tt-colour-by-legend`; closes on a pick
  and on a pointer-down outside. ROB display in the Display menu: `tt-rob-display`, `tt-rob-show`, `tt-rob-grey` (default),
  `tt-rob-hide`. Both remembered in localStorage (`modules/colourBySettings.ts`, key `terminal-twin.colourBy`,
  `{ mode, robDisplay }`; old `hideRob: true` reads as hide; every access guarded). `sceneState().colour` reports them.
- `modules/colourBy.ts` (pure): modes `default` (line livery), `leavesBy`, `cameBy` (ship, train or truck, #564), `line pod weight iso length special flow dwell
  departure transit call`. `colourOf(mode, subject, t, ctx)` -> `{ key, hex }`; `legendOf` lists every key, including
  `other`/`unknown`/`none`, and ends with `rob`; `subjectOfBox` builds the subject counting custody up to `t`.
  `isTimeBased` = dwell, departure, transit. Dwell ramp `DWELL_PALETTE` (< 1 day, 1 to 3, 3 to 7, > 7); length from ISO
  code (22 = 20 ft, 42 = 40, 45 = 40 HC); `special` by ISO group [A] (R reefer, T tank, U/P out of gauge, none made).
  Palettes mirror skin tokens (`tests/colour-by.test.ts`). Labels: `modules/colourLabels.ts`.
- ROB (#159, #223): every ROB subject gets key `rob` and `ROB_HEX` (`--tt-data-rob`) in every mode. Show colours ROB
  boxes by the mode in 3D only; the bay viewer maps show to grey (except by weight, where it shades them); Hide removes them in both (`vesselHulls[id].robBoxes`
  reads 0, `robHidden` true).
- 3D: `SceneRenderer.setColourBy(mode, robDisplay)` every frame (idempotent). Static modes are computed once per mode
  switch; time-based ones per box per `COLOUR_BUCKET_S` 30 sim seconds within `COLOUR_BUDGET_PER_FRAME` 4,000 boxes.
  A tinted box uses the generic livery tile with an instance colour; `sceneState().liveries[id].tint` (-1 = livery).
  Decoupled from the liveries (spec #356): `line` mode has its own bright palette (`LINE_PALETTE` in
  `modules/colourBy.ts`), not the muted `livery-atlas.json` bodies. Every tint is an instance colour divided by the
  generic tile body, which the generic tile's flat texture multiplies back, so the on-screen Colour by colour stays the
  palette colour when the liveries change; only the stored instance colours (and `tests/drawn-boxes.reference.json`'s
  colour-by cases) move with a new generic body.
  ROB boxes: `modules/robBoxes.ts` (one InstancedMesh per vessel). Rendering detail: [rendering-3d.md](rendering-3d.md).
- Limit: 3D colour properties are those at planning time (a later-allocated empty keeps its storage direction in 3D,
  while the bay viewer uses live engine state); a trucked-in box is coloured from its scene entry on.

## Vessel status and countdown

View only: no event, state or golden change. `modules/vesselStatus.ts#buildVesselStatus(input, now)` turns a
`VesselStatusInput` (status, ETA = `arrivalS`, `berthAllocatedS`, `berthedS`, `departedS`, `firstMoveS`,
`quay.mooringS`, moves total/done, per STS) into a phase (`approaching waiting mooring berthed working unmooring
departed`; `berthed` = alongside, no move yet, "starting soon", no countdown), operations start (actual berth time, or
allocation + mooring flagged `opsStartEstimated`, null while waiting), `countdownS` (>= 0, null once working), moves
and a `label` (phase and countdown before work; from the first move to departure, phase and `moves` done/total, #427;
null once departed). `formatCountdown` gives `mm:ss` or `h:mm:ss`.

- Adapters: `collectVesselStatusInput(q, config, id)` (worker query `vesselStatus`; moves from non-hatch work
  packages) feeds the inspector popup via the vessel kind's `loadExtras`; `vesselStatusInputFromModel(model, id, t)`
  (scene model) feeds the labels each frame: its moves are the counts the worker sends on every vessel status entry
  (`EntityStateChange.moves`, the same package figures as the popup, re-counted on `Sts*`, `WorkPackage*` and
  `Vessel*` events; `SceneModel.vesselMoves(id, t)`), else the planned call size before the crane split. The popup builds the view with `store.displayTime`, so the
  countdown ticks between 500 ms refreshes. Test ids `tt-vessel-status` (`data-phase`), `tt-vessel-phase`,
  `tt-vessel-eta`, `tt-vessel-ops-start`, `tt-vessel-countdown`, `tt-vessel-moves`, `tt-vessel-sts-moves`.
- Floating label: `modules/vesselCountdownLabels.ts` (ship's name over her status, one sprite per vessel, skin colours, redrawn on text change)
  shows "V001 · Mooring · 24:52" while waiting or mooring, then "V001 · Working · 412 / 1,800" over a thin
  `--tt-data-active` bar until departure (#427), independent of the Labels overlay; `scene().vesselLabels` (with
  `moves`). The numbers use the UI locale (`Formatter.number`, passed in as `SceneFrameInput.formatNumber`; en-US
  headless). The popup's moves bar uses the same token. The worker re-counts a vessel's moves only on the events in
  `engineHost.ts#RECOUNT_EVENTS` (a lift starts, the vessel berths, a package changes status) and the crane plan's
  `DecisionResolved`; before the crane split the count is the planned call size (`vesselStatus.ts#plannedMoves`).
- Bay Viewer vessel bar (#427): `bayView.ts#vesselProgress(data, plan)` sums the bay strip for the plan shown
  (`done`, `total`) and both plans (`overall`, the tooltip); test id `tt-bay-vessel-bar` (`data-done`, `data-total`).
  It counts cells done (box off the spreader) and says so: "Vessel: 6 of 12 boxes done", the tooltip "counted as each
  box lands (the vessel label counts from the lift)", the bay strip's "boxes done" wording; it can trail the popup and
  label, which count from the lift.

## Locale, units and the message catalogue

- Catalogue: every user-visible string in `.vue` files comes from `i18n/messages.ts` via `t(key, params)`, or `tCount(key, n, params)` for a count with a form of its own for one (`<key>.one`)
  (`{name}` placeholders; English only). `tests/message-catalogue.test.ts` parses every SFC and fails on hard-coded
  text. Add the key first. Ids, fixture names and engine values are data, not text.
- `DisplaySettings { locale, units }`: `store.display`, `store.fmt` (`i18n/format.ts#createFormatter`),
  `store.setDisplay`. Defaults from `navigator.languages` (US region imperial, else metric; bare `en` -> US), remembered
  under `terminal-twin.display`, written into `config.display` (`runConfigFor`, which also sets `kpi.startTimeOfDayS`
  from the local start so shifts match the clock). Changes apply live.
- Units are display only; engine, configs and snapshots stay SI. Use `fmt.length .speed` (km/h or mi/h, never "mph",
  which means crane moves per hour) `.mass .number .fixed .movesPerHour .teu .percent .seconds .duration .clock
  .dateTime .firstDayOfWeek .weekdayName`. Never `toFixed`/`toLocale*` in components. Node lacks
  `Intl.Locale#getWeekInfo`, so `format.ts` falls back to a region table; ICU differs (`de` "Mo" vs "Mo.").
- Date entry (`LocaleDateTimeInput.vue`, `i18n/dateInput.ts`): shows and parses the chosen locale's order, separators
  and 12/24 h; model stays a local ISO string; bad text emits `''` with `aria-invalid`. Never `datetime-local`.

## User guide

Settings link to its parts through `setup/GuideLink.vue` and `modules/guideSections.ts`: rename a heading there too.

`docs/user-guide.md` is the one text on screen outside the message catalogue: `components/modals/GuideDialog.vue` imports it (`?raw`) and draws
what `src/utils/guideText.ts#parseGuide` reads, without HTML strings. Opens from the start screen (`tt-home-guide`), the top bar
(`tt-guide-button`) and the shortcut help; state `store.guideOpen`. While it is open over a run only Esc reaches the shortcuts, so
the arrow keys and Space scroll it. The same file is a web page of its own, `/sim/terminal-twin/guide`
(`docs/agents/app-shell.md`, **SEO**); the dialog links to it under its contents (`tt-guide-page`). Tests: `tests/user-guide.test.ts` (complete against the code, down to every setting label and sound), `tests/components/guide-dialog.test.ts`.

## Keyboard shortcuts and keyboard camera

`modules/shortcuts.ts` (`shortcutFor`, `SHORTCUT_HELP`, rendered by `ShortcutHelp.vue`, which on a touch device puts `TOUCH_HELP` first and folds the keys away; add new keys there) ->
`composables/useTwinShortcuts.ts`. Space pause/resume (`preventDefault`), `0` pause, `.` step (repeat allowed), `F`
follow, `N` follow next truck, Esc, `B` dashboard, `O` overlays master, `L` feed, `I` inspector, `P` perf overlay, `K Y
G V` views, `?` help. No key changes speed (digits 1 to 9 unbound since #138). Ignored with Ctrl/Meta/Alt, in typing
targets, on repeat (except `.`), and while the setup dialog is open (except Esc).

- Esc (#169): `modules/escape.ts#escapeTarget` closes one thing per press in this order: the guide, the comparison of event logs, the strategy comparison, the shuttle challenge, setup dialog (with a scenario
  loaded, not loading), saves, the benchmark's question, Run to, the top bar's menus, help, the Dashboard, Colour by, truck bookings, bay viewer, inspector,
  selection (`select(null)`,
  stops follow). Never pauses, steps or changes speed; ignored on repeat and in text fields except inside a popup.
  `AudioControls.vue` swallows the Esc it uses. `tests/escape-order.test.ts`.
- Camera keys (TT-R03): W/Up S/Down pan forward/back on the ground, A/Left D/Right pan sideways, `FAST_PAN` 2.5 times
  faster with Shift; Q/E turn the view left/right, PageUp/PageDown tilt up/down, `=`/`+` and `-` zoom. Held-key state in `store.cameraKeys` (keyup by camera key, cleared on blur).
  `useTwinScene.applyCameraKeys` steps the pose with `modules/cameraKeys.ts#stepCameraPose` (dt capped 0.1 s;
  `PAN_PER_SECOND` 0.8 x distance, at least as at 10 m, diagonals no faster, `ORBIT_RATE` 1.2, `TILT_RATE` 0.9 rad/s, `ZOOM_RATE` 1.1). The first press releases
  follow. Do not mount the shared `useGodModeHotkey`: its `o`/`d` keys would toggle overlays and more.

## The window.__tt dev API

`dev/devApi.ts#installDevApi`, dynamically imported inside `if (import.meta.env.DEV)` by `TerminalTwin.vue` (absent
from production, checked by `terminal-twin.prod.smoke.ts`). All calls are safe from `page.evaluate`.

| Method | Returns / effect |
|---|---|
| `load(name?, { seed?, startDateTime?, autoplay?, overrides?, shc?, yard?, endConditions? })` | start a fixture or preset (default its own seed, paused); `EngineInfo` |
| `step()`, `runUntil(cond?)`, `runTo(t)` | engine step / flat-out run (pause) / Run to… |
| `query(kind, id?)`, `inject(type, at, subjects, payload)`, `snapshot()`, `why(eventId)` | worker passthroughs |
| `select(id \| null)`, `cameraTo(id, distanceM?)`, `viewPreset(name)`, `followNextTruck()` | selection and camera (`cameraTo` false for unknown ids and absent trucks; 60 m -> LOD0, 600 m -> LOD1) |
| `setSpeed(s)`, `pause()`, `play()`, `reset()`, `newScenario()`, `clock()` | playback; `clock` = `{ displayTime, speed, paused, busy, engine }` |
| `overlays(partial?)` | toggle overlays, returns state |
| `perf()`, `setQuality(setting)`, `perfOverlay(on)`, `setFrameLoad(ms)`, `drawBreakdown()`, `setAutoThresholds({down,up} \| null)`, `setAutoRung(n)` (`perf()` also has `rung`, `rungName`) | quality and frame stats ([optimising/frame-rate.md](optimising/frame-rate.md)) |
| `scene()` | rendered counts, LOD splits, asset states, `layers`, `vesselLabels`, frames, render info |
| `sceneState()` | at display time: `containers` custody, `reservations`, `liveries`, `colour`, and per equipment kind its `sceneKey`/`rigKey` (`sts`/`stsRendered`, `shcs`/`shcRigs`, `ascs`/`ascRigs`, `trucks`/`truckRigs`, `vessels`/`vesselHulls`, `hatchPanels`/`hatchRigs`) |
| `display()`, `setDisplay(partial)`, `setTheme(theme)`, `config()` | locale/units; light or dark skin; loaded SI config with display |
| `ui()` | `{ selectedId, following, followNextPending, overlaysVisible, dashboardOpen, helpOpen, reportOpen, feedOpen, inspectorOpen, colourByOpen, runToOpen }` |
| `atmosphere()` | daylight lock, effects gain (`sfxGain`), sounds played, positional voices, banner, scene lighting and backdrop |
| `dashboard()`, `openDashboard({ tab?, group?, bucketing? })` | `{ open, tab, group, bucketing, rendered }`, `tab` = the page on show (`overview`, `charts`, …); `openDashboard` opens `charts` or `report`; `rendered` = `{ chartLibLoaded, charts[], heatmap, gantt, landside }` |
| `exportRun(kind)`, `report()` | export text; `{ ended, open, headline, highlights, reportReady }` |
| `addBreakpoint(kind, value)`, `removeBreakpoint(id)`, `clearBreakpoints()`, `breakpoints()` | breakpoint list |
| `inspectEvent(id)`, `debug()` | inspector; `{ breakHit, paused, inspectedEvent { id, type, chain }, entity { kind, id, status } }` |
| `pickAt(clientX, clientY)`, `screenPoint(id)`, `cameraPose()`, `hudLayout()` | picking, orbit pose `{ target, distance, azimuth, polar }`, HUD boxes |
| `saves.fileText(type, name?)`, `saveToBrowser`, `list`, `load(id)`, `remove(id)`, `importText(text)`, `state()`, `rewindPoints()`, `rewindTo(i)`, `setRewindInterval(min)`, `restartFromEmbeddedConfig()` | saves and rewind |

The dev asset viewer (`?viewer=<asset>` or `?viewer=yard`) installs `window.__ttAssets` instead (`dev/assetViewerApi.ts`;
[assets-pipeline.md](assets-pipeline.md)).

## Gotchas

- The engine runs ahead of the display while playing: `query`, the inspector, the KPI strip and the feed buffer
  describe engine time. The bay viewer and 3D do not (scene model). Pause to make them agree.
- Injected events are extra roots: `why` ends at them, and a rewind drops them.
- Feed and inspector never show events after the display time, except the breakpoint hit (the display moves to it).
- Smoke: Playwright starts a Vite dev server and a production build on free ports; frame checks use
  `tests/browser/frameSampling.ts` ratios; specs import JSON `with { type: 'json' }`. Busy machines can fail frame
  checks: rerun on a quiet one.
- Hub debt: `twinStore.ts` is large; `devApi.ts` builds `sceneState` with a cast; `sceneModel.ts` still has a kind chain
  beside the equipment registry.

## Sweep-only invariant checks and "strict checks" (#252)

The worker creates the engine with `invariants.perEvent: false`: no per-event check, full sweeps at the usual interval and at
the end of the run (`engineHost.ts`, `start`). The setup dialog's "strict checks" checkbox (`components/setup/SetupStrictChecks.vue`,
`store.strictChecks`, remembered in localStorage under `terminal-twin.strictChecks`) is passed as `strict` in the `load` and
`restore` requests and restores the per-event check for that run; reset and rewind keep the run's choice. A violation found
by a sweep is reported as `foundBy: 'sweep'`. `pnpm run tt:baseline --strict` measures the rate with strict checks on.
