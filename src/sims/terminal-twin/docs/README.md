# Terminal Twin docs index

Checked against ENGINE_VERSION 0.101.0.

**What the app does, for the people who use it: [user-guide.md](user-guide.md)**, also the **Guide** button in the app and the web page `/sim/terminal-twin/guide`, all from that one file. Everything else here is how it works inside.

Written for AI agents that need to learn the Terminal Twin quickly and help decide what to change or optimise. Each file answers one question and can be read alone. Code references are `path#symbol` relative to `src/sims/terminal-twin/` (no line numbers: grep the symbol). Domain terms: [GLOSSARY.md](../../../../GLOSSARY.md). Commands that prove a change: "How to prove a change works" in [terminal-twin-AGENTS.md](../terminal-twin-AGENTS.md).

## Reading order

1. [overview.md](overview.md), then [architecture.md](architecture.md): what is modelled and how the code is layered.
2. [engine-core.md](engine-core.md) and [state-model.md](state-model.md): the event loop and the data it mutates.
3. The subsystem doc for the area you are touching, plus [decision-points.md](decision-points.md) and [invariants.md](invariants.md).
4. For optimisation work, the matching guide under `optimising/`.

## Files

| File | Answers |
|---|---|
| [user-guide.md](user-guide.md) | What can a user do: every scenario, window, figure, setting, strategy, shortcut and test bench? |
| [overview.md](overview.md) | What does the sim model, at what fidelity, and where does it deliberately deviate from the real terminal? |
| [architecture.md](architecture.md) | How is the code layered (engine, decisions, scenario, CLI, worker, host, 3D), what is in each folder, and what is the determinism contract? |
| [engine-core.md](engine-core.md) | How does the discrete-event loop work: queue, step, reactors, handlers, causality, RNG, motion, hashing, snapshots, replay, logging? |
| [state-model.md](state-model.md) | What does `SimState` hold, what does each entity look like, and which indexes exist? |
| [subsystems/quay.md](subsystems/quay.md) | How do vessels berth, how are STS cranes split and sequenced, how do hatch covers, work packages and stow order work? |
| [subsystems/horizontal.md](subsystems/horizontal.md) | How are SHCs dispatched and routed (lane graph, reservations, WTP pads, queue areas)? |
| [subsystems/yard.md](subsystems/yard.md) | How do ASC blocks store, allocate, rehandle and prepare boxes; what causes yard deadlock? |
| [subsystems/landside.md](subsystems/landside.md) | How do trucks arrive, pass the gate and get served at the ASC transfer points? |
| [subsystems/trains.md](subsystems/trains.md) | How does a container train arrive, unload over the row beside the track, load its booked boxes and leave? |
| [decision-points.md](decision-points.md) | Which TOS decisions exist, what each request and reply carries, which strategies are registered, and how latency is modelled? |
| [invariants.md](invariants.md) | Which invariants guard the run, how and when they are checked, and what they cost? |
| [kpis-and-reports.md](kpis-and-reports.md) | Which KPIs and end conditions exist, and what do the summary, golden, profiler and productivity reports contain? |
| [scenarios-and-persistence.md](scenarios-and-persistence.md) | How are presets, fixtures and layouts defined and validated; how do saves, snapshots and rewind work? |
| [proving-changes.md](proving-changes.md) | Which command proves which kind of change, and what does "works" look like? |
| [cli-and-tooling.md](cli-and-tooling.md) | What does every `tt:*` command and helper script do, with which flags and outputs? |
| [experiments.md](experiments.md) | How do I find out whether config B is better than A: experiment file, KPI catalogue, verdict rules, example files, reading and reproducing a report? |
| [studies.md](studies.md) | Would another crane split, a stopped yard crane or a later forecast have changed this run: the what-if studies, their rules and commands? |
| [external-dispatch.md](external-dispatch.md) | How do I let my own service pick the shuttle carriers' jobs over HTTP, and replay a failure without it? |
| [browser-host.md](browser-host.md) | How does the browser run the engine (worker), and how do playback, dashboard, debugger, inspector, bay viewer and the `window.__tt` dev API work? |
| [rendering-3d.md](rendering-3d.md) | How is the 3D scene built and posed each frame: instancing, equipment rigs, hulls, quality tiers, lighting, sound? |
| [assets-pipeline.md](assets-pipeline.md) | How are the GLB models and sounds generated, budgeted and checked? |
| [optimising/run-speed.md](optimising/run-speed.md) | Where does headless wall-clock time go and which levers reduce it without changing results? |
| [optimising/terminal-throughput.md](optimising/terminal-throughput.md) | What limits moves per hour and vessel turnaround, and which strategies and knobs change it? |
| [optimising/frame-rate.md](optimising/frame-rate.md) | Where does browser frame time go and how is it measured and reduced? |
| [pitfalls-and-gaps.md](pitfalls-and-gaps.md) | Which known behaviours, pitfalls and gaps should an agent know before changing anything? |
| [reports/realistic-volume-reports.md](reports/realistic-volume-reports.md) | Measured runs per `TTI_MOVES_SCALE` step (run lines, KPIs, profiles, failure analyses). |
| [reports/throughput-and-speed-report.md](reports/throughput-and-speed-report.md) | Measured CPU profile and sim-time breakdown of the peak day (engine 0.52.0, scale 0.5). |
| [reports/crane-plan-report.md](reports/crane-plan-report.md) | Crane plan (#288): peak-day cost against main, predicted against actual finish, conflict and rail wait. |
| [reports/shuttle-lanes-report.md](reports/shuttle-lanes-report.md) | Lanes behind the crane and shuttles that keep apart: overlaps, moves per hour and plan times before and after (engine 0.84.0 to 0.85.0). |
| [reports/yard-placement-report.md](reports/yard-placement-report.md) | The TTI yard with its blocks 31 m apart instead of 40: moves per hour, shuttle driving, truck turnaround and plan times (engine 0.89.0). |
| [reports/gate-handover-report.md](reports/gate-handover-report.md) | Trucks served beside the gate instead of at the blocks: truck visits, ship moves and how many shuttles to give the trucks (engine 0.91.0), and boxes fetched ahead with more bookings on the peak day (0.92.0). |
| [reports/trains-report.md](reports/trains-report.md) | Trains with and without: ready in time, truck visits, ship moves and boxes moved out of the way (engine 0.92.0 to 0.94.0). |
| [reports/reefer-racks-report.md](reports/reefer-racks-report.md) | Reefer racks at the truck end instead of powered rows: moves per hour, yard crane driving and truck visits (engine 0.93.0). |
| [reports/tti-2028-report.md](reports/tti-2028-report.md) | TTI Algeciras as planned for 2028 beside today's: ship moves, truck visits and plan times over 8 paired seeds (engine 0.94.0). |
| [reports/london-gateway-report.md](reports/london-gateway-report.md) | London Gateway: both full days, why four quay cranes a ship, predicted times, the cost of its 3D view beside TTI's, the acceptance tests of its reference pack, and which row of WTP pads fills first (engine 0.94.0). |
| [reports/pad-rows-report.md](reports/pad-rows-report.md) | A second row of WTP pads: moves per hour, overlaps and plan times with one row and two (engine 0.88.0). |
| [reports/yard-crane-hoist-report.md](reports/yard-crane-hoist-report.md) | Yard cranes at the published hoist speed: quay crane pace against TTI's 28, where a crane's time goes, plan times (#571). |
| [reports/bridge-forward-report.md](reports/bridge-forward-report.md) | The largest ships with the bridge forward: moves per hour, boom passes and drawing cost before and after (engine 0.89.0). |
| [reports/experiment-train-priority-report.md](reports/experiment-train-priority-report.md) | A train's box against a truck's on shared shuttles: gradual or sudden priority, with five shuttles and with two (#655, engine 0.100.0). |
| [reports/experiment-keep-off-digs-report.md](reports/experiment-keep-off-digs-report.md) | Keeping new boxes off a stack that is being dug out for a ship, on the shipped day and with a fuller yard (#657, engine 0.100.0). |
| [reports/studies-report.md](reports/studies-report.md) | Five quay cranes against four at London Gateway again, a yard crane that stops on the TTI peak day, and how far off the finish forecasts are (#663, #664, #665, engine 0.100.0). |
| [reports/external-dispatch-report.md](reports/external-dispatch-report.md) | The .NET dispatcher against our own nearest-job, and what recording and replay cost (#666, engine 0.101.0). |
| [reports/experiment-pad-selection-report.md](reports/experiment-pad-selection-report.md) | First measured experiment (#318): WTP pad selection `balanced` vs `nearest-box` on the TTI Algeciras baseline, paired over seeds. |

## Keeping these docs current

A feature a user can see or choose goes in [user-guide.md](user-guide.md) in the same PR: `tests/user-guide.test.ts` fails on a missing scenario, test bench, overlay, view, shortcut, strategy, colour mode, setting label or sound, and on a wrong key figure in the terminal comparison; it cannot see the rest. Use the names on screen and only the Markdown that `src/utils/guideText.ts` reads. A change to engine behaviour, a strategy default, a KPI, a CLI flag or a renderer updates the matching doc in the same PR. A PR that changes `ENGINE_VERSION` also bumps the `Checked against ENGINE_VERSION` line of each doc it changes (`verify` fails otherwise); any other PR leaves the line alone, unless you checked the whole doc against the current engine. Reports under `reports/` are records of past measurements: add new sections, do not rewrite old ones.
