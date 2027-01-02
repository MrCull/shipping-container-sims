# Terminal Twin, Agent Guide

## Overview

**Terminal Twin** is an event-driven digital twin of a large automated container terminal (reference: TTI Algeciras), built as a TOS test bench. Spec: GitHub issue #24. Vocabulary: [`GLOSSARY.md`](../../../GLOSSARY.md) at the repo root, use its terms in code, tests and docs. Background on the real terminal and the sim's deliberate deviations: [knowledge-base/dk_ops__tti_algeciras_operations.md](../../../knowledge-base/dk_ops__tti_algeciras_operations.md). Reference photos: `docs/reference/` at the repo root.

The headless engine covers vessels and berthing, STS cranes and hatch covers, SHC transport, paired ASC block storage, export load, transshipment and empties, rehandles, landside trucks, the yard start modes, KPIs and end conditions, and the TOS decision points. The browser host runs the engine in a Web Worker and adds a 3D scene (Blender-generated GLB assets), debugger, dashboard, saves and rewind, and locale and units.

**Sim ID:** `terminal-twin`. **Engine version:** `engine/simulation.ts#ENGINE_VERSION`.

**Entry routes.** `/sim/terminal-twin` boots one of two apps from `TerminalTwin.vue`; a URL-level change (a new switch, a boot-time default) covers both:

| Route | App | Dev API | Render loop | URL switches |
|---|---|---|---|---|
| `/sim/terminal-twin` | the twin | `window.__tt` (`dev/devApi.ts`) | `composables/useTwinScene.ts` | `?quality=`, `?render=off` via `modules/urlSwitches.ts`; `__tt.renderOnce()` |
| `/sim/terminal-twin?viewer=<asset>\|yard` (dev server and smoke build only) | asset viewer `dev/AssetViewer.vue` | `window.__ttAssets` (`dev/assetViewerApi.ts`) | `dev/assetViewerScene.ts` | the same parser through `dev/viewerRender.ts` (#345): `?render=off` keeps auto LOD and orbit updates and skips the draw (`__ttAssets.frames()` advances at 0 calls); a fixed `?quality=low\|medium` takes that level's shadows and resolution; `__ttAssets.renderOnce()` draws one frame and returns its calls and triangles |

## Docs

**What the app does, for users: [docs/user-guide.md](docs/user-guide.md)**, shown in the app by the Guide button and as the web page `/sim/terminal-twin/guide`. A feature a user can see or choose is added there in the same PR (`tests/user-guide.test.ts` checks what it can).

A full doc set for agents lives in [`docs/`](docs/): architecture, data structures, algorithms, every subsystem, decision point and invariant, the tooling, and three optimisation guides. Each file answers one question, cites code as `path#symbol`, and states the `ENGINE_VERSION` it was checked against. Start at the index: **[docs/README.md](docs/README.md)**.

Main entry points:

- [docs/architecture.md](docs/architecture.md): layers, folder map, data flow, determinism contract, public engine API, how to extend.
- [docs/engine-core.md](docs/engine-core.md): event queue, step loop, reactors and handlers, causality, RNG, motion, hashing, snapshots.
- [docs/state-model.md](docs/state-model.md): `SimState`, every entity, the derived indexes.
- [docs/decision-points.md](docs/decision-points.md): every TOS seam with its strategies and defaults (the main operational tuning lever), and the strategy parameters (`points.<dp>.params`, `tt:run --param`, #312) that tune a strategy's constants.
- [docs/invariants.md](docs/invariants.md): every invariant and its cost.
- Optimising: [run speed](docs/optimising/run-speed.md), [terminal throughput](docs/optimising/terminal-throughput.md), [frame rate](docs/optimising/frame-rate.md).
- [docs/pitfalls-and-gaps.md](docs/pitfalls-and-gaps.md): known behaviours, pitfalls and gaps. Read before changing engine behaviour.

Which doc to read for a change:

| Changing | Read |
|---|---|
| Berthing, crane split, STS rail and cycle, hatch covers, work packages, vessel ordering, stow sequence, ROB bays | [docs/subsystems/quay.md](docs/subsystems/quay.md) |
| SHC dispatch, lane graph, reservations, WTP pads, queue areas | [docs/subsystems/horizontal.md](docs/subsystems/horizontal.md) |
| ASC storage, rail and dispatch, yard allocation, rehandles, load prep, transshipment, empties, yard start modes, yard deadlock | [docs/subsystems/yard.md](docs/subsystems/yard.md) |
| Trucks, gate, appointments, transfer points, the reverse into a transfer stall (LSTP), trucks served beside the gate | [docs/subsystems/landside.md](docs/subsystems/landside.md) |
| KPIs, end conditions, summaries, goldens, exports, profiler | [docs/kpis-and-reports.md](docs/kpis-and-reports.md) |
| Presets, fixtures, layout derivation, validation, saves, snapshots, rewind | [docs/scenarios-and-persistence.md](docs/scenarios-and-persistence.md) |
| `tt:*` commands and helper scripts | [docs/cli-and-tooling.md](docs/cli-and-tooling.md) |
| What-if studies of one run (`study/`, `tt:study`): other crane splits, a yard crane that stops, how good the finish forecasts are | [docs/studies.md](docs/studies.md) |
| Shuttle jobs picked by an outside program over HTTP, with offline replay (`external/`, `tt:external`) | [docs/external-dispatch.md](docs/external-dispatch.md) |
| Experiments: is config B better than A? File format, KPI catalogue, statistics and verdicts, example files (`experiments/`), reading a report, reproducing a replicate | [docs/experiments.md](docs/experiments.md) |
| Worker, playback, `SceneModel`, dashboard, info window, debugger, inspector, bay viewer, colour by (coupled to the livery palette), locale, shortcuts, `window.__tt` | [docs/browser-host.md](docs/browser-host.md) |
| 3D scene, equipment rigs, hulls, quality tiers, lighting (sky environment, contact shadows), far tier, sound, scenery | [docs/rendering-3d.md](docs/rendering-3d.md) |
| How a machine should look and how to judge it (any new or redrawn equipment) | [realistic-equipment.md](../../../docs/agents/realistic-equipment.md) |
| Blender generators, budgets, sidecars, liveries, synthesized sounds | [docs/assets-pipeline.md](docs/assets-pipeline.md) | Sidecar `stretch` rules incl. `mode: 'aim'` (STS forestays and boom-hoist ropes stay on boom anchors, #299; applied by `modules/assetRig.ts`): same doc, Rig and sidecar conventions. Hero container faces (`hero` group, dev viewer `?viewer=hero-box-40`) and hero spreaders (`hero-equipment` group, #273, lazy loader `modules/heroEquipmentAssets.ts`): same doc. Hero equipment level (#273: `modules/heroEquipment.ts`, selection `modules/heroEquipmentSelection.ts`, kinds offer rigs through `offerHeroEquipmentAtLod0` in the rig-side `modules/heroEquipmentMount.ts`; failed loads retry with a back-off; #275 generalised it to pieces, `HERO_PIECES`, and added the hero SHC body, `hero-shc`, cap `heroShc`; #276 the hero truck, piece `truck`, cap `heroTrucks`, offered from `LandsideScene` through `TruckRig.heroMount`): `docs/rendering-3d.md` (Hero equipment). Hero level renderer (#258) and its smooth arrival (#259: prep allowance, fade-in, camera gate, constants in `modules/heroPrep.ts`) and its sharp markings (#260: `modules/heroMarkings.ts`, 4x atlas pages, `standard` fallback step): `docs/rendering-3d.md` (Hero level), `modules/heroRenderer.ts`.

Measured runs (keep adding, do not rewrite): [docs/reports/](docs/reports/).

**Keep the docs in sync.** A change to engine behaviour, a strategy or its default, a KPI, an invariant, a CLI flag or a renderer updates the matching doc in the same PR; when the PR changes `ENGINE_VERSION`, bump that doc's `Checked against ENGINE_VERSION` line too. New measurements go in a new section under `docs/reports/`.

## Test levels

Put each check at the lowest level that can see the behaviour; a smoke spec is the slowest and costs CI minutes on every PR that selects its group.

| Level | Where | What belongs there |
|---|---|---|
| Engine unit tests | `tests/*.test.ts` (Vitest, Node) | events, state, invariants, strategies, KPIs, goldens: anything `sim.query` can read |
| Headless scene | `headlessScene()` (`cli/headlessScene.ts`), `tests/headless-scene-*.test.ts` | what the 3D scene holds or poses (`sceneState()`, `stats()`) when no DOM, click or pixel is involved |
| Component tests | `tests/components/` (happy-dom) | what a panel, menu or dialog shows and the store change or request a choice causes; a panel that reads engine data mounts with the real store over the engine host in-process (`vi.mock` of `modules/engineClient`, as `bay-viewer.test.ts`), and the saves dialog over a fake save store |
| Smoke specs | `tests/browser/*.smoke.ts` (Playwright) | wiring in the real app: a control opens and a choice reaches the running twin; pixels, draw calls, frame rate; the production build; equipment rig state built from the GLBs (LOD switching, ropes, wheel roll and steering, articulation, hero choice, spreader length), because the headless scene loads no GLBs and their pose maths already has unit tests (`asc-rig`, `shc-pose`, `truck-pose`, `spreader-mode`, `hero-equipment-*`; decided in #337) |

A smoke spec boots the sim only through `openTwin(page, { scenario })` (`tests/browser/openTwin.ts`): smoke build, `?quality=low&render=off`, wait for `window.__tt`, load the scenario. It opts in to `render: true`, a `quality`, a `viewport`, `params` or `devApi: false` (production build) only when that is what it checks, with a one-line reason at the call; the option list and when each applies are in that file's header. Dev specs import `test` from `tests/browser/twinTest.ts`: one page per worker, reset before every test; `test.use({ fresh: true })` with a reason opts out (#329, details in the proof table below). Load the smallest fixture that proves the behaviour (`tracer-1sts-10-boxes` for HUD and DOM checks; a named fixture such as `two-vessels-compete-for-berth` for one behaviour). A TTI preset (baseline or peak day) costs 4 to 7.5 s of load and the heaviest scene, so keep it for scale only: draw and frame budgets, the overview at TTI size, scenery that exists only in TTI, the HUD fit of TTI's KPI strip, or an engine that cannot keep up (#334).

## How to prove a change works

**[docs/proving-changes.md](docs/proving-changes.md)** has the command and the expected result for each kind of change (crane plans, trucks, saves, camera, sounds, assets and so on), with the notes on STS booms, the headless scene and the browser smoke specs: `grep -i <subsystem>` it before you prove a change. The rows every task needs:

| Kind of change | Command | What "works" looks like |
|---|---|---|
| Anything | `pnpm run verify` | lint, build (incl. `vue-tsc` for engine, CLI and tests) and `pnpm test` all pass |
| Did my change to the engine, a preset or the layout help? | `pnpm run tt:experiment src/sims/terminal-twin/experiments/peak-day-change.json --before origin/main` | `report.md`: this checkout against `main`, paired by seed, with a verdict and 95% CI per KPI; `docs/experiments.md`, **Did my change help?** |
| One scenario, by hand | `pnpm run tt:run --fixture tracer-1sts-10-boxes` | `Stopped: ended`, `0 violations`, `First error: none`, exit code 0 |
| Check goldens | `pnpm run tt:golden` (also part of `pnpm test`) | `<fixture>: match` per fixture, exit 0; drift prints `path: golden X → actual Y` per field and exits 1 |
| Intentional behaviour change: goldens and other pinned figures | `pnpm run tt:golden --update` (or `UPDATE_GOLDEN=1 pnpm test`) + `UPDATE_GOLDEN=1 UPDATE_DRAWN_BOXES=1 UPDATE_PEAK_DAY=1 pnpm exec vitest run --project terminal-twin drawn-boxes yard-peak-day external-replay`, then review the `*.golden.json` and `*.reference.json` diffs | the diffs show only the change you intended. A measured figure goes in a reference file with an update switch like these, never typed into a test: every engine change moves it, and two PRs then clash |
| Look at the 3D view | `pnpm run screenshot --path /sim/terminal-twin --wait 1500 --fail-on-error --eval "window.__tt.load('tracer-1sts-10-boxes').then(() => window.__tt.runTo(330)).then(() => window.__tt.pause())"` | PNG in `.screenshots/` shows the STS mid-cycle, no page errors |
| Speed of a run, and the code that takes the time | `pnpm run tt:cpu "<scenario>" [--host]` | sim seconds per wall second, self time per function |

Never regenerate goldens to make a failing test pass unless the behaviour change is intended and explained in the commit.

## Extending (checklist)

Full detail: [docs/architecture.md#extending](docs/architecture.md#extending) and, for strategies, [docs/decision-points.md](docs/decision-points.md).

- Engine imports go through `engine/index.ts` outside `engine/` and `scenario/` (lint enforces it).
- New event type: `EventPayloads` in `engine/events.ts` plus a reactor in a subsystem `ReactorMap` listed in `REACTORS` (`engine/simulation.ts`).
- New invariant: append to `INVARIANTS` with a dotted id, `reads` and (if it reads a lot) `scoped: true`; add a test that triggers it.
- New strategy: register it for its decision point. Note that some strategies (chained, paired, predispatch SHC dispatch, ASC pre-retrieval, grouped decking, ISO empties) are switched on in the engine by the configured strategy name, so a named handler set is not the same as choosing a strategy.
- New fixture: `scenario/fixtures/definitions.ts`, `pnpm run tt:fixtures`, import in `fixtures/index.ts`, `UPDATE_GOLDEN=1 pnpm test`.
- New smoke spec: **Test levels** above, and the smoke spec review rules in `docs/agents/tooling.md`.
- New KPI: `KPI_DEFS` and an `observe` case in `engine/kpi/collector.ts`, `KPI_GROUPS` in `modules/dashboardModel.ts`, a `dashboard.kpi.<id>` catalogue key.
- New equipment kind: one `modules/equipmentKinds/<kind>.ts` added to `EQUIPMENT_KINDS`.
- Any change that moves an event log: decide on `ENGINE_VERSION` with the table in `docs/engine-core.md`, update goldens deliberately, and update the docs.
