# Optimising browser frame rate

Checked against ENGINE_VERSION 0.82.0.

Read this when the 3D view is slow, before you change posing, instancing, LODs, quality profiles or shadows, and when
you write a smoke test that looks at frames. The pipeline itself is described in [../rendering-3d.md](../rendering-3d.md);
engine speed (headless and the worker) is [run-speed.md](run-speed.md). Terms: [GLOSSARY.md](../../../../../GLOSSARY.md).

Nothing here changes engine behaviour, goldens or event-log hashes. Frame-rate work is proved with `__tt.perf()`
numbers on a real GPU, Vitest for the pure modules, and the smoke suite.

## Where the time goes

The engine runs in a Web Worker; the main thread only plays the scene back. One frame on the main thread
(`composables/useTwinScene.ts#useTwinScene`, `loop`):

```
controller.tick + store.sync              not in cpuMs (playback, deltas, cue release)
|-- view.update(...)  ------------------+
|   containers: pose, tint, push        |  poseMs  (EMA, 0.9 old + 0.1 new)
|   ContainerInstancer.end              |
|   kind renderers, sounds, overlays    |
|-- positional.update ------------------+
|-- renderer.render(scene, camera)          Three.js CPU side: matrices, sort, main + shadow pass submit
+-----------------------------------------  cpuMs (EMA of pose + render submit), not GPU time
```

- `perf().stats.cpuMs` is main-thread ms per frame for posing plus the render submit. `poseMs` is the posing part.
  Both are exponential moving averages, so read them after the view has settled.
- With vsync at 60 Hz the frame budget is 16.7 ms. When `cpuMs` is above it, frames miss every other vblank and fps
  **quantises to 30**, whatever the GPU does. An fps of exactly 30 with `cpuMs` of 17 to 20 means the main thread is the limit.
- GPU cost shows as fps below what `cpuMs` allows. Draw calls and triangles (`stats.calls`, `stats.triangles`, from
  `renderer.info`, main plus shadow pass) are the GPU proxies.
- While `controller.busy` (a flat-out "Run to" jump) nothing is posed or rendered.

### What posing costs per frame

`modules/sceneRenderer.ts#SceneRenderer.update` walks **every container id** every frame:

| Step | Per box | Notes |
|---|---|---|
| `SceneModel.containerPose(id, t)` | binary search of the custody list, then a pose by owner kind | yard boxes hit the `yardPoses` cache (no parse), but still pay the search and the call |
| `tintOf` | cheap when colour by is `default` | time-based modes recompute per 30 sim s bucket, at most 4 000 boxes per frame (`COLOUR_BUDGET_PER_FRAME`) |
| `custodyAt(id, t)` | gone (#257): `poseOwner` | was a second binary search, run because STS, SHC and ASC renderers set `wantsContainerOwners` (to know spreader loads) |
| `ContainerInstancer.push` | writes structure-of-arrays | |
| `end`: `cull` | one frustum-sphere test (7.5 m) | |
| `end`: `chooseLods` | one distance; sort only when candidates exceed `lod0Cap` | |
| `end`: `offerCloseups` | one distance; grid and `exposedFaces` only within reach (`closeupDistanceM x 1.15 + 8`) | |
| `end`: write | `setMatrixAt`, livery index, instance colour for every visible box | `needsUpdate` re-uploads the instance buffers every frame |

At TTI scale (about 10 000 stacked boxes, more with the realistic yard mix) this loop is the main-thread cost. Equipment
rigs are a few dozen objects and cost little by comparison. Static scenery (backdrop, scenery GLBs, batched ground) adds
no per-frame posing.

## Measuring: the `__tt.perf()` procedure

Use a real GPU, never the headless screenshot or smoke browsers (SwiftShader software WebGL: about 0.3 to 19 fps, so
only draw calls and triangles mean anything there; CPU and pose ms are noise).

1. Start the `dev` entry of `.claude/launch.json` (`pnpm exec vite --port 5174 --strictPort`) and open
   `/sim/terminal-twin` in a browser on the real GPU. `window.__tt` exists in dev builds only.
2. In the console:
   ```
   await __tt.load('TTI Algeciras baseline'); await __tt.runTo(4*3600); __tt.pause()
   __tt.cameraTo('STS104', 1100)        // overview: the whole terminal in view
   __tt.setQuality('high')              // repeat for 'medium', 'low', 'auto'
   ```
3. Take several one-second samples per setting of `__tt.perf().stats` (`fps`, `calls`, `triangles`, `cpuMs`, `poseMs`,
   `closeup`, `closeupFaces`) and average them. Also note `__tt.scene().containers` and `containerLods`.
4. Compare `cpuMs` and `poseMs` with 16.7 ms. Use `__tt.drawBreakdown()` (visible drawables per top-level scene group and
   geometry type, main pass only, so it is below `renderer.info` when shadows are on) to see where draw calls and triangles go.
5. Record the numbers in the Recorded numbers section below with the date, `ENGINE_VERSION`, machine, browser, dev or
   production build, window size, and scenario time. A dev server is unminified: main-thread numbers are pessimistic;
   re-check on `pnpm run build && pnpm run preview` before concluding.

Other dev API levers: `perfOverlay(on)` (also key P, the Stats button, or a click on the FPS chip), `setFrameLoad(ms)`
(busy-wait per frame, dev only), `setAutoThresholds({ down, up })` (retune Auto's median frame-time thresholds, given in fps, for slow renderers; null restores 45 / 57),
`setAutoRung(n)` (force Auto's ladder rung, 0 best look, to prove what a rung draws without a slow frame rate; `perf().rung` and `rungName` read it).
The ladder has 9 rungs (0 to 8): rung 1, `equipment-hero-off` (#273), sheds the hero spreaders (`QualityProfile.heroEquipment`: High 3, Medium 1, Low 0;
0 from that rung down) before any box hero detail, so `hero-half` is rung 2, `hero-off` rung 5, `medium` 7 and `low` 8. Name a rung by `rungName`, not by its index, where you can.
The ladder and its provisional thresholds (retuned in #262) are in [rendering-3d.md](../rendering-3d.md#quality-tiers-and-auto);
the Auto unit tests feed timestamps to `AutoQuality.frame(nowMs)`, so no real frame rate is needed.

### STS booms: the owner's real-GPU check (spec #297, ticket #304)

Raising a boom must cost nothing. CI and the smoke suite prove the proxies (`sts-boom-frames.smoke.ts`: forestays attached,
draw calls with booms up no more than booms down, frame ratio not lower; `sts-asset.test.ts`: per-LOD caps). One run on a
real GPU by the project owner closes the spec. `perf/baseline.json` holds `tt:bench` engine numbers only (no `cpuMs`, no draw
calls), so the comparison is the same machine before and after, and a frame entry is added to that file only after this run.

1. Quiet machine (`scripts/bench-preflight.sh`), real GPU, Chrome, 1080p window, dev server as in step 1 above.
2. After (current branch): in the console, for each mode, `real` (booms up: idle cranes park at 80 degrees at t0) then `off`
   (every boom down, the same boxes):
   ```
   await __tt.load('TTI Algeciras baseline')                                            // booms real
   await __tt.load('TTI Algeciras baseline', { overrides: { subsystems: { boom: 'off' } } }) // booms down
   __tt.setQuality('high'); __tt.pause(); __tt.cameraTo('STS104', 1100)   // overview; repeat at 60 m for LOD0
   Object.values(__tt.sceneState().stsRendered).map((s) => [s.boomAngleDeg, s.stayGapM])  // angles; gaps near 0
   ```
   Take eight one-second samples of `__tt.perf().stats` (`fps`, `calls`, `triangles`, `cpuMs`, `poseMs`) per mode and camera and average them.
3. Before: check out `0207d27` (pre-spec main) in a separate worktree and repeat the `__tt.load('TTI Algeciras baseline')`
   overview and 60 m samples (no boom mode there).
4. Acceptance bar: draw calls with booms up no more than booms down (both cameras); LOD0 triangles per crane at most 5 per cent
   above the pre-spec model (31 690 pre-spec; the committed GLBs are 32 218 Malaccamax and 32 186 Super Post-Panamax, about
   1.7 per cent; at 60 m the scene triangle total moves by the crane delta only); `cpuMs` after within noise (10 per cent) of before
   and of booms down.
5. Record the numbers in Recorded numbers below (date, machine, browser, build), then add the frame entry to `perf/baseline.json`.

## One-click benchmark (production build, no console)

The `__tt` procedure above needs a dev server. The **Benchmark** button in the performance readout (click the FPS chip or
press P; `components/PerfReadout.vue`) does the measuring on any build, including `pnpm run build && pnpm run preview` and
the deployed site, and downloads one JSON file. Code: `modules/frameBenchmark.ts` (plan, summary, report; pure, unit-tested)
and `composables/useFrameBenchmark.ts` (runner). It reads quality, camera and playback through the store and the 3D view, never `window.__tt`.

**In one command:** `pnpm run tt:frame-bench <ref>...` does all of the steps below on this machine's GPU: `tt:frame-bench origin/main pr/485` builds both
in temporary worktrees, runs them one at a time under the heavy lock in a windowless Chrome at 1600x900, prints the comparison and
writes each JSON to `docs/benchmarks/`. `--passes 2` runs A B B A, which shows the noise; one pass is enough to see whether a build holds
60 fps. It fails when the browser has no real GPU. On Windows it asks for full speed for its browser, which
otherwise can land on the efficiency cores. Run nothing else meanwhile. It also times
a fixed piece of work every two seconds: when over 10 % of those take more than twice the fastest, it calls the run VOID and records nothing. Compare its numbers only with other windowless runs: the canvas differs from a pane or a window.

How to run it by hand:

0. **Quiet machine.** Run `scripts/bench-preflight.sh` (exit 1: a heavy job holds the machine, wait). It cannot see a plain `pnpm run verify` or a dev server, so also confirm no agent session is working here (`list_sessions` with `linked: true`, or ask the owner). A run beside another job gives pessimistic numbers; say so next to any number you record.
1. Open the production site (or `pnpm run build && pnpm run preview`, then `/sim/terminal-twin`) in the browser and on the GPU you want to measure.
   Close other heavy tabs, keep this tab in front (a hidden tab throttles animation frames). "1080p window" means a maximised
   browser on a 1920x1080 screen; do not resize it during the run. The JSON records the canvas size, so a short viewport is visible.
   Compare production builds only: a dev server once read 30 fps on a laptop where both production builds held 60. If fps looks
   capped, time bare animation frames on a blank page of the same size before you blame the window or the power plan.
2. Press **Start** on any scenario, open the performance readout (the FPS button in the top bar, or press P) and click
   **Benchmark**, then **Start benchmark** (it asks, as your run is lost); the button only exists in a running sim. It restarts the sim on the TTI baseline preset (its own seed), runs it flat out to 7,200 s, then plays
   the tour unattended. About 6 minutes. The button shows `Benchmark n of 20: <stage>`; **Cancel benchmark** stops it without a file.
3. The browser downloads `terminal-twin-benchmark-<time>-<gpu>.json`. The quality setting, speed and pause state come back as they were.

The tour: 20 stages of 8 s each after 3 s of settling (`FULL_BENCHMARK`). Stages 1 to 15 are the five views (Overview,
Yard, one crane from 60 m, a yard block from 10 m, a fly-through from the Yard preset to 60 m above the quay) at each of
Low, Medium and High, playing at x60. Stages 16 to 20 are the speed steps x60, x300, x600, x1200 and x3600 at Overview on
High. Auto is not benchmarked (it chooses between the three). A stage lasts at least 30 frames and ends at 30 s at the latest.

The file (`format` 1) has `machine` (user agent, cores, memory, pixel ratio, screen, canvas size, GPU as the browser names it),
`build` (engine version, build time, commit, `production`), `scenario`, `settings`, and per stage: `fps`, `frameMs`
(`p50`, `p95`, `p99`, `longest`, gaps between animation frames), `poseMs` and `cpuMs` (means of the panel's moving averages),
`gpuMs` (`mean`, `p50`, `p95` of the GPU time per drawn frame, `modules/gpuTimer.ts`; null without a GPU timer, missing before
2026-12-26), `drawCalls`, `triangles` and `boxesPosed` (`mean`, `max`), `heroFaces`, `achievedSpeed` (sim seconds per wall second the display
clock really advanced), the sim time span, and `simEnded`. Read `achievedSpeed` against `speed` in the x1200 and x3600 stages.

`?benchmark=quick` in the page URL runs a shortened tour (tracer fixture, Low only, 7 stages of under a second); the prod smoke
`terminal-twin-benchmark.prod.smoke.ts` uses it and checks the JSON is complete, never its numbers. A software-GL run
(headless, CI) is only good for that: its fps and ms mean nothing.

**Reading the file:** `pnpm run tt:frame-report <file.json>` prints the machine, build, one row per stage and the headline numbers below.
**Comparing two builds:** `pnpm run tt:frame-report <before.json> <after.json>` prints `before > after` per stage and names the stages that
dropped below 60 fps (repeat those before you judge) and anything that makes the comparison unfair. At the 60 Hz cap fps hides
graphics cost: judge by the mean `gpuMs`. `--record` also copies the file or files into `docs/benchmarks/`.

**Where to record the result:** every full run is committed, also one made only to decide on a merge. `docs/benchmarks/` holds the file (`tt:frame-bench` writes it, `--record` copies it); add one line, date, machine,
browser and the headline numbers (Overview High fps and p99, close-up High fps, the x3600 `achievedSpeed`), in the
Recorded numbers section below. The laptop run is #262.

## Targets

- **60 fps** for the full TTI preset at overview zoom on the reference machine: a mid-range laptop, 4-core CPU of about
  2020 (Core i5-1135G7 or Apple M1 class), integrated GPU (Intel Iris Xe or similar), 16 GB, Chrome, 1080p window, engine in its worker.
- Budget that follows: at most about 300 draw calls and 400k triangles (main plus shadow pass), and under about 8 ms of
  main-thread posing per frame.
  The TTI overview is over it on High since the surroundings were built (about 465k to 482k triangles, 85k of them the coast,
  town and trees, all outside the shadow pass); not yet measured on a real GPU.
- Auto holds a median frame time of about 22 ms (45 fps) with few slow frames by shedding in a fixed ladder (hero cap, hero
  marking resolution, hero off, shadows and resolution, then Medium and Low), but only when quality is what costs the time (see below).

## Levers

| Lever | Where | Effect | Notes |
|---|---|---|---|
| Per-instance culling | `ContainerInstancer.end(camera, frustum)` | culled boxes are not written | zoomed on one crane, over 80% of boxes are culled; posing skips the moving ones out of view (#257), the others are already only visited on a custody change |
| Container LOD | `QUALITY_PROFILES.*.lod0DistanceM`, `lod0Cap`, `DEFAULT_LOD_OPTIONS` | LOD0 about 190 triangles vs LOD1 12 | at overview every box is LOD1 already |
| Close-up faces | `closeupDistanceM`, `closeupFaceBudget` | one draw call per atlas page, none when far | budget caps canvas painting too |
| Equipment LOD | `lodScale` (STS, SHC, ASC), `*_LOD_DISTANCES`, `DEFAULT_VESSEL_LOD` | e.g. STS LOD0 31 690 vs LOD2 490 triangles | trucks and hulls ignore `lodScale` |
| Far tier | `modules/farTier.ts`, `InfrastructureScene.update` | fences, ASC rails and masts beyond 220 to 350 m draw as 12-triangle boxes: TTI overview 1.56M to 382k triangles, 282 draw calls both | per instance, hysteresis; headless counts only (#249) |
| Draw calls | `StaticBatch` per material, `InfrastructureScene` one InstancedMesh per geometry key, instanced masts, hatch panels and containers | TTI overview went from 1 563 to 265 draw calls with `StaticBatch` | new static scenery must be batched or instanced |
| Shadows | `shadows`, `shadowMapSize`; night drops the shadow pass | the shadow pass roughly doubles triangles (Low has half the triangles of Medium) | since 25 Dec 2026 the map is drawn every second frame while things move and never when still (`modules/sunShadow.ts`); each skipped pass saves about half the draw calls |
| Idle drawing | `modules/drawSchedule.ts` | paused and still: 4 draws a second | battery and fan noise, not fps |
| Render resolution | `resolutionScale` (0.65 / 0.85 / 1, cap 2 x DPR) | fill-rate only | no help when main-thread bound |
| Sky, water, ground | `modules/skyDome.ts`, `water.ts`, `groundDetail.ts` | per-pixel cost only, one extra draw call (the sky) | the same on every level; `resolutionScale` scales it; no GPU cost found on the Arc 130V laptop (see Recorded numbers, #471), Iris Xe not measured |
| Ground wear, landside lot, parked lorries | `modules/groundWear.ts`, `landsideLot.ts`, `parkedTrucks.ts`, `parkedVehicles.ts` | 3 draw calls, and up to 3 each for the trailers and the lorries, shadows included; against plain boxes the TTI overview costs 2 calls and 0.7 % triangles more, a view over the lorry park 1 to 4 % (26 Dec 2026) | the same on every level; `NEAR_M` in `parkedVehicles.ts`, `FILL` and `MAX_LENGTH_M` in `landsideLot.ts` are the levers |
| Night glow | `nightLights` | glow points drawn | 2 draw calls in all |
| Pose cost | `SceneModel.containerPose`, `yardPoses`, `wantsContainerOwners`, colour budget | the real limit today | see "What has been tried" |

### What has been tried and what is next

- **Done:** yard pose cache (`yardPoses`), per-instance culling, static batching (1 563 to 265 calls), instanced
  infrastructure, LOD hysteresis, colour-by caching with a per-frame budget, close-up faces per atlas page instead of a
  mesh and canvas per box (#143), close-ups on every level (#158).
- **Quality steps do not touch posing.** On real hardware Low halved triangles and changed neither fps nor pose time;
  Auto churned High to Medium to Low without gaining fps and never stepped back up (#158: that is why Low draws close-ups too).
- **Done in #250:** boxes at rest are posed only when their custody changes (retained instance slots, upload by dirty range; see `rendering-3d.md`, Containers).
- **Done in #257:** a moving box (carried or on a truck) whose cached position, widened by 20 m plus 20 m/s times the sim time since it was posed, is outside the frustum is not posed (the selected box always is; a custody change always is); `containerPose` also records the custody owner (`SceneModel.poseOwner`), so the second `custodyAt` search is gone; the close-up offer runs only when the camera moved or a box within reach changed, and then visits only the boxes within reach (`reachKeys`), not every box.
- **Next wins (not done):** a far-LOD for containers (the infrastructure one is done, #249:
  the TTI overview fell from 1.56M to 382k triangles).
- Anything that adds per-box work per frame (a new colour mode, a new per-box lookup) must be budgeted like colour by.

## Recorded numbers

**Baseline for the smooth-playback spec (#243, ticket #246), 2026-11-12, ENGINE_VERSION 0.53.0.** `pnpm run tt:baseline` on the
full-scale `TTI Algeciras baseline` preset. Machine: 4-core Intel Xeon 2.1 GHz cloud container, Node 22, headless Chromium
(dev server, unminified), **load average 7.7 from other agents, so both parts are pessimistic**; no real GPU. Later tickets
compare against these on a like machine, or re-run the command first. Re-record with the same command.

- *Posing per frame, Overview camera (Node, `cli/headlessPose.ts`: no render submit, no GPU), display time 14 400 s, 30 frames after 5 warm-up:*
  mean 14.3 ms, min 12.5, max 17.6. Boxes posed per frame 9 895 (of 11 616 boxes in the scene; the rest have no pose),
  instance bytes uploaded per frame 2 006 400 (1.9 MiB: every container instance buffer is re-uploaded in full, capacity
  not count, today). Compare with the 8 ms posing budget above and with real-hardware 13 to 16 ms (V11-19).
- **Achieved rate after #251 (even pacing), 2026-11-12, same command and machine class (4-core Xeon, idle apart from the run).** Display sim s per wall s, no rendering, TTI baseline from 7,200 s: x60 60, x120 120, x300 300, x600 586, x1200 984, x1800 796, x3600 1,079 (engine advanced 60, 119, 299, 645, 982, 834, 1,062). The display now moves every frame at the engine's own pace instead of standing still and jumping; the top bar shows the achieved speed from about x1200 up. The engine rate is measured by the worker's own serve time (`workMs` in the reply), so main-thread frame latency does not lower it.
- **Engine rate after #252 (sweep-only invariant checks in the worker), 2026-11-12, same machine class, no rendering, TTI baseline from 7,200 s.** `pnpm run tt:baseline --skip-posing --strict` (per-event checks, as before) then the same without `--strict` (the new default), engine advance sim s per wall s: x60 60 then 60, x120 122 then 118, x300 298 then 337, x600 655 then 653, x1200 1,125 then 1,164, x1800 1,270 then 1,306, x3600 759 then 1,096. Display rate: x600 600 then 568, x1200 1,108 then 1,155, x1800 1,282 then 1,346, x3600 765 then 1,106. Below about x1200 the engine is paced by the look-ahead and has headroom either way, so the two columns agree; the gain shows where the engine is the limit (x3600: about 44 % more). One run each on a shared machine, so treat 10 % as noise.
- **Engine rate after #253 (worker reads only the entities an event names), 2026-11-12, same machine class, no rendering, TTI baseline from 7,200 s.** `pnpm run tt:baseline --skip-posing` with the old per-event full scan, then with the new observation (engine advance sim s per wall s): x60 61 then 61, x120 120 then 120, x300 298 then 297, x600 599 then 595, x1200 1,331 then 1,142, x1800 1,372 then 1,237, x3600 1,243 then 944. The browser runs are not comparable: the machine load was 5.5 during the first and 6.9 during the second (other agents), and the engine-limited steps moved the wrong way with it. The in-process measure on the same host (`advance` steps of 900 s to 7,200 s, worker `workMs` only, alternating the two modes, no browser): full scan 1,537 and 1,698, named 1,911 and 1,923 sim s per work s, so about 12 to 24 % less worker time at this early phase of the day. Delta contents are identical (`tests/host-named-entities.test.ts`) and the event-log hash, goldens and `drawn-boxes.test.ts` are unchanged. Re-measure `tt:baseline` on an idle machine in #262.
- **Engine rate without a KPI report per request (#602), 2026-12-31, 4-core cloud container, no rendering, London Gateway peak day from 3,120 s, x3600 asked.**
  One run each: 16 sim s per wall s before, 173 after. The worker built the whole KPI report after every request to read two counts (about 0.4 s there), so the
  controller asked for ever shorter steps. In Node a 10 s request fell from about 400 ms to 15 ms. The replies (deltas, KPI, dashboard) were identical.
- *After #250 (posing by custody), same command with `--skip-rate`, same machine class (4-core Xeon 2.1 GHz, load average 6.6), same camera and time:* posing mean 2.40 ms per frame (min 1.21, max 5.52), **about 6 times less than 14.3**; boxes posed per frame 9 (the carried ones; was 9 895); instance bytes uploaded per frame 0 (was 2 006 400). What remains per frame is the O(boxes) close-up offer loop and the carried boxes; #257 (cull before posing) targets it. The drawn-box reference is unchanged.
- *After #257 (cull before posing), same machine class, 4-core Xeon, 120 frames after 5 warm-up, display time 14400 s on the full-scale TTI baseline preset, a throwaway script with `makeHeadlessRenderer` (the baseline script only measures a paused clock):* posing ms per frame and boxes posed per frame, before then after. Overview paused 1.77 to 1.71 ms, 9.0 to 9.0 posed. Overview playing (10 sim s per frame, about x600): 2.65 to 2.17 ms, 13.6 to 13.6 posed (all in view). View 80 m from one moving box, paused: 1.31 to 1.56 ms (noise, load varies), 9.0 to 2.0 posed. Same view playing: 1.87 to 1.80 ms, 13.6 to 11.5 posed. The gain at this scale is small because #250 had already cut posing to the moving boxes and the engine keeps few boxes in flight at once; the saving grows with the number of moving boxes out of view. `tests/pose-cull.test.ts` proves skipped boxes are drawn where a fresh full pose puts them.
- *Hero level at a 10 m yard view (#259, left open by #258), `yard-no-mixed-length` at 60 s, `__tt.cameraTo('B01', 10)`, headless Chromium with software WebGL, so no real frame time; counts only (`scene().containerLods.heroFaces / heroDrawCalls / heroTriangles / heroPrepared`):* High 26 faces (about 9 boxes) drawn, 14 draw calls, 4 996 triangles (scene total 142 calls, 239 260 triangles); Medium the same 26 faces, 14 calls, 4 996 triangles (scene 140 calls, 215 662 triangles). The view is far under both caps (High 96 faces, Medium 36), so the caps do not bind here and should stay as they are until a denser view (a vessel deck, a stack seen along a row) shows otherwise; per-face triangles are 82 to 458, so even the cap (High 96 faces) is about 20k to 45k triangles. Preparation time per box could not be measured in ms: under software WebGL a frame takes one to three seconds, so the 3 ms allowance spreads the 26 faces over a few frames and the wall time is the render time, not the preparation. Re-measure on a GPU machine with `__tt.perf()` while zooming from the overview; the unit tests prove the allowance with a fake clock.
- *Engine in its worker, no rendering (a playback clock driven at the speed step, no scene built), from 7 200 s, 8 s window after a 2 s settle:*

| Speed | Achieved sim s per wall s | Engine advance sim s per wall s |
|---|---|---|
| x60 | 60 | 60 |
| x120 | 120 | 120 |
| x300 | 300 | 298 |
| x600 | 600 | 597 |
| x1200 | 1 185 | 1 013 |
| x1800 | 1 323 | 1 146 |
| x3600 | 1 442 | 1 492 |

The engine keeps every step to x600 exactly and saturates near 1 300 to 1 500 sim s per wall s from x1200 up: the earlier
"about 600" estimate was low (headless Node runs the same preset at about 1 000 sim s per wall s with invariants on).
Those are the first 2 to 4 sim hours; a busier phase of the day will be lower. The x3600 `@load` floor of 600 is therefore
met by the engine alone; the page adds the delta application and the render on top.

**Counters (#246).** `perf().stats.boxesPosed` and `stats.instanceBytes` (also in the performance readout) are the last
frame's box count posed and container instance-buffer bytes handed to the GPU upload (matrix, livery index, colour; each
buffer flagged for upload counts in full, or only its update ranges once a buffer uses them; close-up faces excluded).
Posing tickets are judged by these plus `poseMs`, and by `tests/drawn-boxes.test.ts` (below).

**Drawn-box reference (#246).** `tests/drawn-boxes.test.ts` runs the posing loop headless (`cli/headlessPose.ts`) and hashes
which boxes are drawn with which matrices, liveries and colours at display times, for custody changes, a vessel arriving
and departing, a restart, a rewind, colour by and quality; the hashes are in `tests/drawn-boxes.reference.json`. A posing
change must leave it unchanged; regenerate (`UPDATE_DRAWN_BOXES=1`) only on purpose. Two facts it taught: the harness must
feed the model with `advance` steps like playback (a flat-out `run` compacts motion plans, so mid-run poses differ), and a
box in flight at display time T is posed from motion the engine plans later, so a model only replayed to T+900 s differs
from a longer run at T (the controller's look-ahead exists for this).

All on the TTI baseline preset unless stated. Headless numbers are SwiftShader: only draw calls and triangles count.

**Real hardware, V11-19 (#79), 2026-10-29, ENGINE_VERSION 0.12.0.** Windows 11 laptop, Intel Iris Xe (ANGLE D3D11),
8 logical cores, display scale 1.25, in-app browser pane 1024x768, Vite dev server (unminified), engine in its worker.
Run to 04:00 (10 110 containers, none culled, all LOD1), paused, `cameraTo('STS104', 1100)`, 8 one-second samples per setting:

| Setting | fps | Draw calls | Triangles | cpuMs | poseMs |
|---|---|---|---|---|---|
| Low | 30 | 246 | 834k | 16.7 | 13.3 |
| Medium | 30 | 281 | 1.57M | 17.8 | 13.8 |
| High | 29.9 (min 29.5) | 286 | 1.58M | 20.3 | 16.1 |
| Auto | 30 (stepped High > Medium > Low, 4 changes) | 269 | 1.30M | 17.3 | 13.5 |

The 60 fps target is not met: every setting sits at 30 fps. The main thread is the cause: `cpuMs` 17 to 20 ms (over
16.7, so frames quantise to 30) and posing alone 13 to 16 ms against the 8 ms budget. Draw calls are within 300;
triangles are not (1.6M against 400k at Medium and High). Since then colour by (#130), per-face close-ups (#143),
spreader loads (#142) and a larger realistic yard (#188, #222) changed the posing loop: re-measure before relying on these.

**Headless, TT-19, 2026-10-28, ENGINE_VERSION 0.7.0.** Overview at 1 100 m from STS104, High: 10 151 containers,
265 draw calls, 307k triangles, posing about 10 ms (inflated: four cores shared with the rasteriser and other agents).
Zoomed on one crane, over 80% of boxes culled.

**Asset viewer yard, 2026-10-28, ENGINE_VERSION 0.7.0.** `?viewer=yard`, 18 000 boxes: about 264k container triangles,
6 container draw calls, 14 draw calls per frame including the shadow pass.

**Surroundings cost (#123), 2026-10-31, ENGINE_VERSION 0.25.0.** TTI baseline at 08:00, High, headless.
Overview (`cameraTo('STS104', 1100)`): before 277 calls, 1 578 380 triangles; after 282 calls (+5), 1 584 449 triangles
(+6 069, +0.4%). Default camera: 717 to 721 calls, 1 870 172 to 1 875 623 triangles. The five scenery meshes are static,
cast and receive no shadows, are frustum-culled and share the infrastructure atlas material: no per-frame posing.

**STS booms, real-GPU check (spec #297, ticket #304), 2026-11-21, ENGINE_VERSION 0.58.0.** Windows 11 laptop, Intel Iris Xe
(ANGLE D3D11), Claude desktop in-app pane 967x845 (not 1080p), dpr 1, Vite dev server (unminified), TTI baseline, High, paused,
`cameraTo('STS104', 1100 | 60)`, 8 one-second samples each. Before = `0207d27`, after = branch at `1fe31a5`, measured back to back in
one tab with the machine at 20 to 35 % CPU (an earlier pair at 93 % CPU was discarded: everything ran at 30 fps). Full rows in
`perf/baseline.json` under `frames`.

| Build, camera | fps | Draw calls | Triangles | cpuMs | poseMs |
|---|---|---|---|---|---|
| before, overview | 59.4 | 279 | 381 787 | 6.11 | 1.11 |
| after (booms up), overview | 60.0 / 58.9 | 293 | 381 879 | 5.99 / 6.08 | 1.32 / 1.20 |
| booms down, overview | 59.7 | 294 | 381 895 | 5.39 | 1.02 |
| before, 60 m | 59.9 | 150 | 680 405 | 5.51 | 1.19 |
| after (booms up), 60 m | 59.5 / 60.0 | 161 | 678 769 | 6.09 / 5.22 | 1.48 / 1.14 |
| booms down, 60 m | 60.0 | 170 | 682 633 | 5.40 | 1.28 |

Two "after" runs are shown (first / repeat); the spread, about 0.5 ms, is the noise. The booms down row is from an earlier
quiet run. Acceptance: draw calls with booms up are not above booms down at either camera (293 vs 294, 161 vs 170); `cpuMs`
after is within noise of before and of booms down; scene triangles within 0.3 % of before. Not measured: per-crane LOD0
triangles (covered by `sts-asset.test.ts` caps), a 1080p window, a production build. Booms up report 80 degrees and a stay gap near 0.

- **Laptop benchmark (#262), 2026-11-21 10:40 UTC, ENGINE_VERSION 0.54.0, commit 9fffaa2.** Production build, Chrome, Intel Iris Xe (ANGLE D3D11), 8 cores, 16 GB, 1920x1080 screen, canvas 1920x689, TTI Algeciras baseline, 20 stages. File: `docs/benchmarks/terminal-twin-benchmark-20261121T104016Z-angle-intel-intel-r-iris-r-xe-gr.json`. Overview High 32.1 fps, p99 50 ms, pose 4.5 ms; Overview Low 38.3 fps; close-up High 26.9 fps, p99 50.3 ms, longest frame 83.1 ms; x3600 requested, x9.3 achieved. **60 fps at overview is not met at any quality**; frame times quantise at 33.8 and 50 ms. Pessimistic: another agent session was building on the machine and the canvas was short. A quiet rerun (`scripts/bench-preflight.sh` first), the 10 m close-up eye check, Auto and the `@load` specs are still to do.

- **Quiet rerun (#262), 2026-11-22 16:45 UTC, ENGINE_VERSION 0.58.0, commit 91b0732.** Production build, the Claude desktop app's browser pane (Chrome 156 engine), Intel Iris Xe (ANGLE D3D11), 8 cores, 16 GB, 1920x1080 screen, **canvas 967x607** (smaller than 1080p, so kinder to fps), idle machine (`bench-preflight.sh` clean, pane visible). File: `docs/benchmarks/terminal-twin-benchmark-20261122T164523Z-pane-iris-xe.json`. Overview High 52.6 fps, p99 33.7 ms, pose 2.8 ms; Overview Low 57.7 fps; close-up High 49.6 fps, p99 33.9 ms, longest frame 49.9 ms; x3600 requested, x684.8 achieved. 60 fps at overview is still not met on High or Medium, only Low is near it. Frame times quantise at 17, 33 and 50 ms (vsync steps). Compare the earlier loaded run (2026-11-21): Overview High 32.1 fps, pose 4.5 ms, x3600 achieved x9.3, so that one was mostly machine load. Not a 1080p window: rerun maximised in Chrome for the reference number.

- **New laptop, Intel Arc 130V, 2026-12-25 22:00 UTC, ENGINE_VERSION 0.75.0, commit c996d0e.** Deployed production build (container-games.net), the Claude desktop app's browser pane (Chrome 156 engine), Intel Arc 130V 8 GB (ANGLE D3D11), 8 cores, browser reports 16 GB, 1280x800 screen at dpr 1.5, canvas 1280x622 CSS px (about 1920x933 device px on High), on mains power. File: `docs/benchmarks/terminal-twin-benchmark-20261225T220050Z-pane-arc-130v.json`.
  - Overview High 60.0 fps, p99 16.9 ms, pose 1.4 ms; Overview Low 59.9 fps; close-up High 60.0 fps, p99 16.8 ms, longest frame 16.9 ms; x3600 requested, x2,642.9 achieved (x1200 and below are reached in full).
  - **60 fps is met in all 20 stages on this laptop** (59.6 to 60.0 fps, `cpuMs` 2.7 to 4.6). Every stage sits at the 60 Hz vsync cap, so fps cannot show the GPU headroom; compare `cpuMs` and `poseMs` instead. The longest frame of the run is 66.6 ms, in the x3600 stage.
  - The scene is over the draw budget above on High (Overview 329 draw calls, 454k triangles; close-up 408 and 854k) and still holds 60 fps here. The reference machine for the target stays the Iris Xe laptop, which has not been re-run on this engine version.
  - Against the Iris Xe quiet rerun above (Overview High 52.6 fps, `cpuMs` 8.7, x3600 achieved x684.8): the engine version, canvas and dpr differ too, so the gap is not hardware alone.
  - Conditions: the pane was visible at the start and end of the run, with its page size emulated at 1280x800 and scaled down to fit the pane. `scripts/bench-preflight.sh` was not run, so an idle machine is not confirmed. One run.

- **Realistic vessel hulls (#467) on the same laptop, 2026-12-25 22:35 UTC, ENGINE_VERSION 0.75.0, PR merge build 41b32a3.** PR preview (production build), same pane, canvas, mains power and muted sound as the Arc 130V run above, which is the "before" (c996d0e, the PR's base). File: `docs/benchmarks/terminal-twin-benchmark-20261225T223529Z-pane-arc-130v-pr467.json`.
  - 60 fps holds in all 20 stages (59.4 to 60.0). Overview High 59.9 fps, p99 16.8 ms, `cpuMs` 4.37 before, 4.32 after; crane High 3.66 then 4.01; fly-through High 4.32 then 4.69; x3600 achieved x2,825.7, longest frame 100 ms (66.6 before).
  - `cpuMs` is 0.3 ms (8 %) higher on average and higher in 18 of 20 stages: inside the 10 % noise band, but consistent. Draw calls rise by at most 4 and triangles by at most 0.6 %.
  - One run each, both at the 60 Hz vsync cap, so any extra GPU cost is hidden. Check on the Iris Xe laptop.

- **Ground wear and the landside lot on the same laptop, 2026-12-26 UTC, ENGINE_VERSION 0.75.0.** Production builds of main (f5fc516) and the change, in headless Chrome on the real GPU at 1600x900, dpr 1. Files: `docs/benchmarks/terminal-twin-benchmark-20261226-headless-arc-130v-main.json` and `-ground.json` (both name commit f5fc516: the change was not committed yet).
  60 fps in every stage of both (lowest 59.6). Mean GPU time over the 20 stages 4.89 to 5.37 ms, CPU 3.57 to 3.89 ms. The dearest is `yard-high`, 6.5 to 8.1 ms GPU. Measured with a first, larger lot (300 trailers and a car park); the change ships with 120 trailers, so it costs less.
  A first run of main read 6.6 ms GPU and 6.3 ms CPU because the laptop was busy with something else: when CPU times differ between two builds with the same engine code, repeat the run before comparing GPU times.
- **Sky, moving water, ground detail and thriftier shadows (#471) on the same laptop, 2026-12-25 23:24 and 23:29 UTC, ENGINE_VERSION 0.75.0.** Local production builds of main (15aea33) and the PR head (175adb0), run back to back in the same pane at 1280x622 CSS px and dpr 1.5, on mains power, sound muted, `bench-preflight.sh` clean. Files: `docs/benchmarks/terminal-twin-benchmark-20261225T232405Z-pane-arc-130v-main.json` and `docs/benchmarks/terminal-twin-benchmark-20261225T232959Z-pane-arc-130v-pr471.json`.
  - Main holds 60 fps in all 20 stages, the PR in 19. Yard High dipped to 48.5 fps on the PR (p99 33.7 ms, longest 66.6 ms) with normal CPU and GPU times; three 6 s repeats per build all held 60 fps, so it is recorded as a one-off.
  - GPU time per frame (mean of the stage medians) 7.4 ms on main, 7.1 ms on the PR; `cpuMs` 3.9 ms on both. Close-up High GPU 12.1 then 11.6 ms, Overview High 7.3 then 6.9 ms; x3600 achieved x2,828 then x2,813.
  - Close-up High draws 410 then 116 calls and 857k then 479k triangles; crane High 395 then 196 calls. On Low (no shadow pass to save) `cpuMs` is 0.2 to 0.3 ms higher in every view. Overview Low GPU 3.4 then 5.2 ms did not repeat (4.7 and 3.3 on main, 4.3 and 3.1 on the PR).
  - A 1600x900 window (canvas 2400x1138 device px) also held 60 fps on High on both builds in the Overview, Yard, Quay and Gate presets.
  - GPU times are not in the JSON files: they come from an `EXT_disjoint_timer_query_webgl2` query wrapped around each animation frame during the same runs, and at the vsync cap the GPU may lower its clock, so compare them only with each other. One full run per build. Night, Auto and the Iris Xe laptop were not measured.

- **Main at engine 0.94.0, in the desktop app's pane: 2026-12-31 11:54 UTC, commit 4ee4c0c.** Deployed production build (container-games.net), the Claude desktop app's browser pane (Chrome 156 engine) on the same Intel Arc 130V laptop, mains power, sound muted, page size set to 1600x900 so the canvas is 1600x854 at dpr 1 like the windowless runs, one pass. File: `docs/benchmarks/terminal-twin-benchmark-20261231T115425Z-pane-arc-130v-4ee4c0c.json`.
  - 59.3 to 60 fps in all 20 stages. Overview High 60 fps, p99 16.8 ms, GPU 10.2 ms; Close-up High 60 fps, p99 16.8 ms, GPU 12.1 ms; the dearest stage is Yard Medium, GPU 12.8 ms. x3600 achieved x2,403. Three stages had a frame over 17.5 ms: Flythrough Low 83.5 ms, x3600 50.1 ms, Flythrough Medium 33.2 ms.
  - Against 8b14495 (engine 0.86.0, the entry below): mean GPU 8.68 then 9.49 ms, `cpuMs` 4.13 then 5.85 ms and higher in every stage, x3600 x2,720 then x2,403. Overview High draws 318 then 375 calls and 470k then 647k triangles. Close-up High draws fewer triangles, 566k then 443k.
  - Overview Low reads `cpuMs` 19.2 ms with `poseMs` 1.8 ms at a steady 60 fps. It is the first stage after the warm-up, so it is probably a start-up spike left in the moving average. Without that stage `cpuMs` is 4.16 then 5.15 ms.
  - The draw counts are a real change in the scene. The times are not a like-for-like comparison: that run was windowless, this one was in a pane that also scales the page, and single passes differ by about 2 ms of GPU time on this laptop. No fixed-work speed check and no `bench-preflight.sh`. Repeat with `tt:frame-bench 8b14495 origin/main` before calling it a slowdown.
- **Current main, the reference for the next windowless run: 2026-12-30 11:05 UTC, ENGINE_VERSION 0.86.0, commit 8b14495.** `tt:frame-bench origin/main`: headless Chrome on the same Intel Arc 130V laptop, canvas 1600x854 at dpr 1, one pass. File: `docs/benchmarks/terminal-twin-benchmark-20261230T110503Z-headless-intel-arc-130v-gpu-8gb-8b14495.json`.
  - 59.3 to 60 fps in all 20 stages; 18 of them at 60 with no frame over 17 ms. One 67 ms frame each in Flythrough Low and x3600. Mean GPU 8.68 ms, `cpuMs` 4.13 ms. Overview High GPU 8.9 ms, Close-up High 11.8 ms, the dearest stage, both p99 16.9 ms.
  - The four stages above x60: 59.6 to 60 fps, `cpuMs` 5.35 ms (2aa8495: 7.32), x3600 achieved x2,720 (2aa8495: x2,357). The fixed work took 1.4 ms (median) and was never slow, against 2.0 ms and slow in 10 % for 2aa8495, so part of the gain may be the machine, not the code.
- **Main with #482 and #485, the earlier reference: 2026-12-26 02:56 UTC, ENGINE_VERSION 0.79.0, commit 53db38d (#482 and #485 together).** `tt:frame-bench origin/main`: headless Chrome on the same Intel Arc 130V laptop, canvas 1600x854 at dpr 1, one pass. File: `docs/benchmarks/terminal-twin-benchmark-20261226T025621Z-headless-intel-arc-130v-gpu-8gb-53db38d.json`.
  - 60 fps in all 20 stages (longest frame 17.4 ms). Mean GPU 7.23 ms, `cpuMs` 3.63 ms. Overview High GPU 7.1 ms, p99 16.9 ms; Close-up High 11.6 ms, the dearest stage, p99 16.9 ms. x3600 achieved x2,813.
- **Main with #496, the repeat of the faster stages: 2026-12-26 13:59 UTC, ENGINE_VERSION 0.80.0, commit 2aa8495 (no app change since b310fef).** Same machine, browser and canvas, one pass, the first with the speed check. File: `docs/benchmarks/terminal-twin-benchmark-20261226T135911Z-headless-intel-arc-130v-gpu-8gb-2aa8495.json`.
  - 58.8 to 60 fps in all 20 stages. Mean GPU 9.36 ms, `cpuMs` 6.12 ms. The four stages above x60: 59.4 to 59.9 fps, `cpuMs` 7.32 ms, x3600 achieved x2,357.
  - The fixed work took 2.0 ms (median), and about 7.5 ms in short spells in the first 40 s: slow in 10 %, just inside the limit. GPU time also ran above the 12:42 run of the same app code (7.71 ms), so differences of about 2 ms between single passes are noise on this laptop.
  - Open question: `cpuMs` at x600, x1200 and x3600 is 4.3, 4.6 and 4.7 ms on the #490 branch, 5.4, 6.0 and 6.2 on the #491 branch, and 7.5 to 8.4 in both usable runs of main since. #491 keeps a map of the stack heights up to date as boxes move (`stackShade.ts`), which costs most when the sim runs fast. Measured on its own on 2026-12-29 (cloud container, headless, `?render=off`, x3600 asked, about x1,100 to x1,900 achieved): 2.1 ms a frame on Medium and 1.9 ms on Low, where the map was not even read. Since then at most one place a frame: 0.8 ms on Medium, 0 on Low. The backlog stayed below about 130 places in 40 s of that playback, at most 1 % of the map's cells were visibly out of date (0.5 % before), and it cleared within 1.5 s of a pause (0.8 s before). Switching from Low to Medium makes the whole map again: one 0.1 s frame. That explains part of the rise; repeat the fast stages on the laptop for the rest.
- **Main with #486 to #493 at full speed: 2026-12-26 12:42 UTC, ENGINE_VERSION 0.80.0, commit b310fef.** Same machine, browser and canvas, one pass, with `cli/fullSpeed.ts`. File: `docs/benchmarks/terminal-twin-benchmark-20261226T124209Z-headless-intel-arc-130v-gpu-8gb-b310fef.json`.
  - The 16 stages at x60: 59.8 to 60 fps, `cpuMs` 2.8 to 4.6 ms (53db38d: 2.5 to 4.6). Mean over all 20 stages: GPU 7.71 ms, `cpuMs` 4.55 ms. Overview High GPU 5.8 ms, Close-up High 10.0 ms with one 50 ms frame.
  - The four faster stages ran at 58.8 to 59.8 fps with `cpuMs` 6.4 to 8.4 ms (53db38d: 4.1 to 4.7), and x3600 achieved x2,091 against x2,813. Other commands ran on the laptop at about that time, so repeat those stages before calling it a slowdown.
- **Main with #486 to #493 (b310fef), and 53db38d again as a control, 2026-12-26 12:23 to 12:38 UTC. Not a reference: the laptop switched between a fast and a slow CPU state.** Same machine, browser and canvas. Files: `docs/benchmarks/`, names starting `terminal-twin-benchmark-20261226T122351Z`, `...T122850Z` (both b310fef) and `...T123342Z` (53db38d).
  - b310fef: mean GPU 8.04 then 8.31 ms, `cpuMs` 7.48 then 9.12 ms, lowest stage 52.5 then 51.5 fps, x3600 achieved x669 then x639. Control 53db38d: GPU 7.42 ms, `cpuMs` 6.20 ms, lowest stage 56.0 fps, x3600 x2,954, against 7.23 ms, 3.63 ms, 60 fps and x2,813 for the same commit at 02:56.
  - `cpuMs` is either near the 02:56 value or about double it, and flips between stages, on the old commit too. A log during the second b310fef run showed no other busy program and a steady overall clock. Cause: Windows ran the windowless browser on the efficiency cores. A fixed piece of work in a headless Chrome took 80 ms per frame there, and 22 ms on the performance cores once Windows was asked for full speed. `tt:frame-bench` now asks for that (`cli/fullSpeed.ts`).
  - In its four fast stages b310fef matches 53db38d (`cpuMs` 2.6 to 3.5 against 2.5 to 3.3 ms). The entry above has its clean score. Treat a run whose `cpuMs` doubles between stages as void.
- **Three open pull requests, each with main 4103376 merged in, 2026-12-26 12:01 to 12:14 UTC, engine 0.80.0.** `tt:frame-bench pr/487 pr/490 pr/491`, same machine, browser and canvas, one pass each. Files: `docs/benchmarks/`, names starting `terminal-twin-benchmark-20261226T12`.
  - Camera (#487, bb21b94): mean GPU 7.33 ms, `cpuMs` 4.41 ms, lowest stage 56.3 fps (x600). Shuttle carriers (#490, a88bb95): 6.77 ms, 5.10 ms, lowest 58.9 fps (Crane High). Containers, light and ground (#491, bbf30ee): 6.86 ms, 5.48 ms, lowest 58.8 fps (Overview Low).
  - The laptop changed CPU speed during these runs (see the entry above): `cpuMs` is about double in most of the stages that dip (the last four of #487, the first six and Crane High of #490, the first six of #491) and normal in the rest. So they show no GPU cost above the 7.23 ms of 53db38d, but they do not settle whether each pull request holds 60 fps in every stage. Repeat before quoting them.
- **Two pull requests before their merge, same machine, browser and canvas, one pass each, 2026-12-26 UTC.** Files: `docs/benchmarks/`, names starting `terminal-twin-benchmark-20261226T010853Z` and `terminal-twin-benchmark-20261226T024354Z`.
  - Coast, town and port (#474), 01:08, engine 0.76.0: 60 fps in all 20 stages, mean GPU 6.35 ms, `cpuMs` 3.59 ms, Close-up High GPU 11.6 ms, longest frame 33.4 ms, x3600 x2,854. The file names a local merge commit, d272532, with the same tree as the squash 963035a. Not comparable with the f5fc516 run above: the canvas is 19 % taller since the slimmer controls (#470).
  - Realistic containers (#485), 02:43, commit 22a16fc, engine 0.78.0: 60 fps in all 20 stages, mean GPU 7.20 ms, `cpuMs` 3.61 ms, Close-up High GPU 10.7 ms, Overview High 7.1 ms, x3600 x2,869. The 0.85 ms over #474 covers every merge between the two, not #485 alone.

- **`@load` specs and `tt:baseline` on the Iris Xe laptop (#262), 2026-11-22, engine 0.58.0, dev server, Playwright `--headed` (real Iris Xe; Playwright's own headless shell is SwiftShader, an installed Chrome run headless is not).** Both `@load` specs had failed for one cause that was not load: they waited for more than 10 000 containers, but a fresh load of the TTI baseline holds 9 172, so the wait timed out on any GPU. Threshold lowered to 8 000. Container-closeup (10-box view vs Overview) then passes. Colour-by **fails on `dwell`**: pose ms per frame on the full TTI yard, livery base 3.4 to 3.5, line 2.6 to 3.9, pod 4.1 to 4.4, weight 2.2 to 3.9, iso 1.8 to 2.6, special 2.4 to 3.2, flow 2.4 to 2.9, **dwell 13.6 then 22.2** (limit base x 1.5 + 3 ms). Reproduced twice. Cause: `SceneRenderer.update` forced a full pose of every box each frame in a time-based mode (`dwell`, `departure`, `transit`), undoing posing by custody (#250). Fixed: a time-based mode now poses fully only when its 30 s colour bucket turns over or a pass ran out of colour budget; the colour-by smoke (with the `@load` spec) passes headed. `tt:baseline --skip-posing` ran in headless Chromium, so its rates (x60 40, x600 57, x1200 111, x3600 101 sim s per wall s) are software-GL and do not answer the #253 re-measure; that needs an engine-only run (`--skip-posing` in a headed browser or the in-process measure).

**Not measured yet:** real-GPU fps at night (night has no shadow pass); the close-up `@load` spec on a real GPU (Overview
camera vs about 10 boxes wide, `cameraTo('B01', 40)`, annotation `frame-ms`); the frame cost of Low's 48 close-up faces
on the reference laptop. Fill them in here.

## Smoke-test rules for frames

- Frame-based checks use `tests/browser/frameSampling.ts`: `sampleFrames(page, { minWallMs, minFrames, maxWallMs })`
  samples on every animation frame for a minimum wall-clock window (extended to a minimum frame count, capped at 30 s),
  and assertions are ratios: `simPerWallSecond`, `advancedFraction`. Never assert an absolute frame count or fps, and
  never sample a fixed number of frames: CI runs software WebGL on a loaded 2-core runner.
- Budget assertions use deterministic quantities (draw calls, triangles, culled counts), e.g. `terminal-twin-perf.smoke.ts`:
  TTI overview under 450 draw calls, over 80% culled near one crane. Triangles have one limit, in `renderBudget.budget.ts`.
- Specs that need a real frame rate are tagged `@load` in the title. CI runs `pnpm run test:smoke --grep-invert @load`;
  run `@load` specs locally on real hardware. Current `@load` specs: Auto steps down and recovers
  (`terminal-twin-perf.smoke.ts`, uses `setFrameLoad` and `setAutoThresholds`), x3600 sustains 600 sim s per wall s
  (`terminal-twin.smoke.ts`, #191; the engine alone measures 1 300 to 1 450 sim s per wall s at x1800 and x3600 on the 4-core container, see the baseline below; the 190 to 396 once quoted here came from a fixture too small to measure anything), colour-by modes pose within 1.5x the livery frame
  plus 3 ms (`colour-by.smoke.ts`), and the close-up view costs no more than the Overview camera, within 1.1x plus 3 ms
  (`container-closeup.smoke.ts`). They report numbers as test annotations (`pose-ms`, `frame-ms`, `tti-overview`).
- `@load` comparisons are ratios with a small absolute slack, never fixed ms.
- Smoke suite timing: `SMOKE_JSONL_REPORT=<file>` appends one line per finished test (kept by a cancelled run;
  `SMOKE_JSON_REPORT=<file>` writes a JSON report at the end); `node scripts/smoke-timing.mjs <file>` turns either into a
  duration table that flags tests over the 30 s budget.

## Gotchas

- Do not judge frame rate from screenshots, `tt:assets:shots` or the smoke browsers: software WebGL.
- A lower quality level that does not change `poseMs` will not raise fps while `cpuMs` is above 16.7 ms.
- `drawBreakdown()` excludes the shadow pass; `stats.calls` and `stats.triangles` include it.
- Any InstancedMesh spanning the scene needs `frustumCulled = false` and its own culling, or it pops out of view.
- Rewriting instance buffers is per frame today: adding attributes per instance multiplies upload cost at TTI scale.
- Never put Three.js objects in Vue reactivity: proxies on meshes and matrices slow every frame.
