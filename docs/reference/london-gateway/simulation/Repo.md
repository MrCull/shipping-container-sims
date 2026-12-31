# Terminal Twin integration

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

Reviewed the default branch of [MrCull/shipping-container-sims](https://github.com/MrCull/shipping-container-sims/tree/4c8485dd4dfa0bf9668c21423ffe1362ed411837/src/sims/terminal-twin) at the time of research. Engine version observed in `engine/simulation.ts` was **0.92.0**. All paths below are relative to `src/sims/terminal-twin/` unless marked otherwise. The code and validator supersede older prose about planned features.

| Area | What is there | Candidate change |
|---|---|---|
| Profile | `terminals/index.ts` registers TTI. See `terminals/tti-algeciras/` and `terminal-twin-AGENTS.md` | Add a London Gateway profile, constants, scenery and presets. Reuse the registry. Retain TTI defaults and save identities |
| Scenario | `scenario/presets.ts`, `scenario/layout.ts` generate blocks and STS. The helper already accepts `yardPlacement` | Pass explicit placement, local flow mix, vessel rotation, road arrivals and power rows. Keep terminal-specific numbers outside the engine |
| Scale | `scenario/limits.ts` allows 3,000 m, 24 STS, 40 blocks, 80 bays, six tiers, 120 SHCs | Four-berth counts fit but exceed several stress warnings. Profile in CLI and browser. Revisit 40 before B5 |
| Direct HGV | `scenario/types.ts` and presets use block-end handling when `landside.handover` is absent. The only explicit handover kind reviewed is `gate-area` | Omit that field for normal London trucks. Reuse reversing, holding, appointments and dual visits. Do not invent a `kind: 'block-end'` union member |
| Geometry | Five WTP pads per row and five transfer stalls maximum. Existing span 25.4 m, stall pitch 4.5 m. Powered-row indices assume eight rows | First test five stalls with a visible simplification. For six, review gantry legs, wheel envelopes, marker positions, fences, routing, validation, picking and asset geometry together. Six centres at 4.5 m pitch span 22.5 m before trailer width or clearance |
| Gate | `GateConfig.oogLane` is visual only | Keep OOG disabled as an active workload until route, handler and waiting area exist |
| Rail coupling | `scenario/validate.ts#railProblems` requires `landside.handover` because TTI land SHCs feed rail. `scenario/railSetup.ts` and the presets use that model | Separate rail feeder selection from truck handover. Preserve existing SHC mode for TTI. Allow cassette feeding with block-end trucks. Removing validation alone would leave the wrong dispatcher |
| Track service | `RailConfig` supports one to four tracks, one to four stackers, and only the first track works. The others are scenery | Introduce distinct working areas, actual multi-track occupation, RMG and reach-stacker handlers, stand reservations and independent timetables. Setting tracks to eight cannot achieve this |
| Train loading | Existing `trainLoadPlan`, wagon checks, deadlines and `landCarrierDispatch` provide useful seams | Reuse legal slot checks. Keep `maxStack: 1`. Existing `flat-60` is a trial proxy, not evidence of UK wagon fleet composition |
| Playback | Engine, worker deltas, scene model, inspector, persistence and rewind consume shared state | Expose cassette parent, stand, coupling, rail area, wagon and move status. Add deterministic IDs and stable tie-breaks. Check restore mid-lift and mid-tow |

**Suggested build order.** Start with a small end-to-end fixture for direct road service. Then prove one detachable platform moving between an ASC and one RMG. Add west rail, multiple trains, inspections and equipment contention. Scale to 39 modules only once conservation holds. Track simplified features in the scenario description. If producing a road-only preview before the rail change, omit rail and clearly label the preview. The complete London model needs both routes.
