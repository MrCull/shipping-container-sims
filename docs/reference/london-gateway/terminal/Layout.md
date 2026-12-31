# Physical layout and trial geometry

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

## Orientation and evidence

The river is on the broadly southern side. Face inland from the river and the expansion is west/upstream. For a plan with inland at the top and water below, put west on the left, east on the right. The gate approach is towards the western side on the legacy driver plan. Berths extend westward from the original terminal. Working left-to-right drawing order is B4, B3, B2, B1 with future B5 and B6 extending left. This is a schematic interpretation of the plans, not a berth coordinate file. [5,14,15,19,21,24]

| Band, from water inland | Draw and connect |
|---|---|
| Thames and quay wall | Ship hulls parallel to wall, bollards, fenders, narrow apron edge. Legacy deck +9.9 m chart datum, 15 m fender rhythm, main bollard spacing 20 m on B1 to B3 with infills and 15 m on B4 [15] |
| Crane rails and backreach | Continuous longitudinal rails, moving cranes, hatch-cover space, striped ground lanes behind the landside rail. Leave clearance for the trolley and SHC legs |
| Waterside transport | Longitudinal travel lanes linking all crane work areas to module ends. Draw turning aprons, reserved pads, crossings and charging pull-offs |
| Storage | One bank of long parallel automated modules perpendicular to quay. Show end stops, rails, two gantries, fences, reefer access galleries, maintenance gaps and tall lighting masts |
| Landside interchange | Short reverse-in trailer bays, driver pedestals, stop markings and cassette positions. Keep occupied cassette footprints visible even when uncoupled |
| Internal roads and service areas | HGV spine, holding, gate complex, separate empty parks, OOG pad, customs and Port Health buildings. Reserve turning space for tractors carrying long platforms |
| Rail and background | Long east RMG working area and western reach-stacker sidings inland, broadly parallel to quay. Show connecting throat and main line as distinct from working tracks. Logistics sheds beyond |

The older map [5] shows L30, L21, L11 and L01 in descending order from left to right, with bay letters F to A. Use that numbering as a visual cue. L31 to L39 are plausible simulation IDs for the extension. The operator says the roads changed and OOG/training areas moved [2]. Do not trace the old roundabouts or special areas as today's exact geometry.

## A reproducible starting layout (Sim)

Use **plan** metres with X increasing along the quay from the west end in the drawing and Z increasing inland. See [Scene integration](../simulation/Scenery.md) for the plan-to-world transform. The following dimensions are test geometry, deliberately separated from measured values.

| Object | Proposed placement |
|---|---|
| Operating quay | X = 0 to 1,690 at Z = 0. B4 occupies the western 430 m. Divide the remainder into three nominal 420 m planning bands. Use continuous vessel envelopes across boundaries |
| Crane starts | X = (i + 0.5) × 1,690 / 16 for zero-based i. Re-plan with real vessel bays and crane separation |
| Block centres | X = 47 + 42 × i for i = 0…38. Last centre 1,643. Assign display number 39 − i. Recheck spacing against final crane asset widths |
| Working apron | Reserve roughly Z = 0 to 110 for STS, hatches, backreach, SHC roads and approaches. Derive actual pad rows from crane clearance |
| Example block | Z = 110 to 150 waterside exchange, 150 to 450 storage, 450 to 495 landside exchange. At 48 twenty-foot cells, average cell pitch 6.25 m. Replace with engine geometry if different |
| Landside access | Reserve Z = 495 to 560 for reversing and through traffic, then distribute rail, inspections, holding and empties using actual vehicle swept paths. The gate can sit beyond the western edge |
| Rail | Prototype two separate 775 m envelopes with room for points beyond. For the east apron rotate parked platforms about 45° relative to rails [8]. West needs a clear driving and turning apron |

**Why these are estimates.** Trackwork reports 12 km of ASC track for the first 30 modules [16]. If measured as track centreline that suggests 400 m per module, or 200 m if counting individual rails. It cannot establish usable storage length. No reliable public row count, twenty-foot bay count, waterside pad count, crane gauge or current surveyed lane plan was identified. The published 1,250 m legacy quay plus 430 m also differs by 10 m from the present 1,690 m. Use the current total.

**Capacity sanity check.** An engine-compatible trial with 39 × 8 rows × 48 twenty-foot bays × 5 tiers gives 74,880 nominal TEU cells before segregation, gaps, plugs, dig space and long-box pairing. A 40 ft box consumes two adjoining cells. At 60% fill that is 44,928 TEU. This is a sensitivity case, not published yard capacity. Compare 40, 48 and 56 bays and measure ASC travel and rehandles. Do not confuse annual throughput with static storage.

## Drawing and assets

Open the [schematic](../scene/Orientation.svg) beside the [buildings guide](../scene/Buildings.md). The trial coordinates are layout inputs, not coordinates read off the diagram. The storage example is a capacity experiment. Check derived yard depth and slot pitch in the engine before laying down the rear road.
