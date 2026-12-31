# Connecting the scenery to Terminal Twin

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

Read `src/sims/terminal-twin/terminals/types.ts`, `terminals/tti-algeciras/scenery.ts`, `terminals/index.ts` and `docs/rendering-3d.md` on the current branch. The following suggestions reflect the 0.92.0 review.

## Prevent a mirrored terminal

The [drawing](../scene/Orientation.svg) uses west on the left when viewed from the river. The [layout](../terminal/Layout.md) measures plan X eastwards from the B4 end. In a conventional right-handed Three.js world with Y up, +Z inland and the viewer at negative Z looking inland, screen-right points towards **negative world X**.

For that convention, use world X = quay length − plan X, world Z = plan Z. World X = 0 then corresponds to the eastern B1 end. For the 1,690 m trial, B1 spans world X 0 to 420 and B4 spans 1,260 to 1,690. The first plan block at 47 becomes world X 1,643. Sort generated cranes back into ascending world X before dispatch. This is a proposed mapping. Check the branch’s existing road approach, camera and display labels before applying it. Never reverse both the coordinates and the camera to compensate. Avoid negative mesh scaling on text or vehicle models.

## Scenery contract

- Register a London-specific `TerminalProfile` and `TerminalScenery`. The TTI names `apronNorthM` and `modelClipX` have scene-axis meanings. Check the actual side before extending land. Keep world coordinates, planning coordinates and compass labels explicit.
- Suggested procedural parts are `kentBank`, `westMarsh`, `shellHavenJetty`, `tankFarm`, `estate`, `hive`, `inlandRidge` and `serviceBuildings`. Populate the profile’s parts list consistently with the actual builder. Use `ownLand` only when the mesh covers the entire required ground. Inspect the seam with the existing apron.
- Use the provided `SceneryContext` helpers for materials, shared water, daylight, mesh ownership and disposal. Keep model replacements in `modelParts` limited to registered assets. No TTI rock, Spanish skyline, dry hills or old anchorage should appear when switching terminals.
- Use large low-poly shore ribbons at distance, instanced tank shells and repeated warehouse components at medium range, detailed dock doors and staircases only nearby. Keep crane motion, cassette occupation, trucks and train handling in live simulation geometry. Never bake working equipment into a backdrop.
- The rendering guide describes a 14 km far plane. Set and test `fogFarM` and `defaultCameraOffset` for a low, broad horizon. Frame the operational quay first. Avoid an opening shot that only shows water.
- Verify `__tt.atmosphere().scene.backdrop.kind`, the asset viewer, low-quality fallback, scene disposal and save/reload. Changing scenery detail must leave seeded event logs unchanged.
