# Rendering (3D view)

Checked against ENGINE_VERSION 0.98.0.

Read this when you change anything drawn in the Three.js view: containers, equipment rigs, vessel hulls, hatch panels,
infrastructure, quality tiers, lighting, the backdrop and scenery, positional sound, or the home card. Pipeline, budgets
and sidecars of the GLBs: [assets-pipeline.md](assets-pipeline.md). Frame-rate work: [optimising/frame-rate.md](optimising/frame-rate.md).
Worker protocol, `SceneModel` ingest and the `__tt` dev API: [browser-host.md](browser-host.md). Terms: [GLOSSARY.md](../../../../GLOSSARY.md).

The view is presentation only. Nothing here touches the engine, so nothing here moves a golden summary or an
event-log hash. Proof is Vitest (pure modules), `tt:assets:check`, screenshots and the browser smoke suite.

## Scene setup

`composables/useTwinScene.ts#useTwinScene` owns the renderer, camera, OrbitControls and the `requestAnimationFrame` loop.
Nothing Three.js-related is ever put in Vue reactivity (no `ref` around meshes, materials or the scene).

| Setting | Value |
|---|---|
| Renderer | `WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })`, PCF shadow map, film tone mapping (`modules/filmTone.ts`: the AgX curve with contrast and saturation put back), sRGB output |
| Pixel ratio | `min(devicePixelRatio * profile.resolutionScale, 2)` |
| Camera | Perspective, fov 45, near 1 m, far 14 000 m (the backdrop needs it) |
| Controls | damping 0.08, `minDistance` 8 m, `maxDistance` 3 500 m, `maxPolarAngle` PI / 2.05 |
| Opening camera | `SceneRenderer.overviewTarget()` plus the scenery's `defaultCameraOffset` (TTI (40, 45, 210): low from the apron facing the water, the Rock on the horizon), else the generic (95, 70, 115) |
| No WebGL | `webglFailed` is set; `TerminalTwin.vue` hides the canvas, perf panel and FPS chip |

The Quay and Overview view presets (`modules/viewPresets.ts#viewPresetPose`) stay steep and top-down by design: tilt the camera to see the Rock from them.

## Units and axes

- 1 unit = 1 m, +Y up. Quay edge at Z = 0, sea towards -Z, yard and landside towards +Z, X along the quay
  (`modules/sceneModel.ts` header). At TTI +X is south and the quay faces east.
- Apron top is y = 0. The water plane sits at y = -`QUAY_ABOVE_WATER_M` (2.5 m, `scenario/vesselClasses.ts`), the same
  height every hull's waterline is built for.
- STS waterside rail at Z = `STS.waterRailZ` (3 m, `modules/equipmentDims.ts#STS`); landside rail at that plus the gauge.
- GLB frames: glTF +Y up, metres, origin at the ground-contact point, length along +X. The renderer converts each asset's
  frame to scene coordinates in its rig class (below). Containers have their origin at the bottom centre:
  `ContainerInstancer.push` takes the box **centre** (as `SceneModel` returns it) and subtracts half the height.
- Container sizes: `modules/sceneModel.ts#CONTAINER_DIMS` (20: 6.058 x 2.591 x 2.438 m, 40: 12.192 long, 40HC 2.896 high).

## The per-frame pipeline

One path builds and updates the scene for the browser and for Node (#331): `SceneDriver` (`modules/sceneDriver.ts`) builds the `SceneRenderer` when the model changes and applies each frame's overlays, colour by, lighting and pose; `useTwinScene` attaches the WebGL renderer and draws, the headless scene (`cli/headlessScene.ts`, a test level for scene checks in Node) attaches none. `sceneStateOf` builds `__tt.sceneState()` for both.

```
rAF loop (useTwinScene)
  controller.tick(now) ; store.sync()           playback clock, deltas, cue release
  rebuild SceneRenderer if controller.model changed
  skip posing and rendering while controller.busy (flat-out run)
  overlays, colour by, camera keys, follow camera
  lighting: re-applied when the local clock crosses a minute or the daylight lock flips
  frustum from camera
  SceneRenderer.update(displayTime, selection, camera, frustum)     <- poseMs measures this
    containers: for every container id
        SceneModel.containerPose(id, t)  -> centre, yaw, carriedBy, yard
        tintOf (colour by)               -> ContainerInstancer.push
        custodyAt (only if a kind wants owners) -> KindFrame.loads
    ContainerInstancer.end(camera, frustum)   cull, LOD choice, close-up faces, write instance buffers
    AtmosphereRig.update(t)                   night glow follows equipment
    KindFrame -> each EQUIPMENT_KINDS renderer.update(frame)  rigs, LODs, beacons, sound sources
    ShotTracker (one-shot sounds), harbour ambience source
    reservation zones, ASC rail segments, overlay layers, selection box
  PositionalSound.update(camera, sources)
  renderer.render(scene, camera)                                     <- cpuMs = pose + submit
  FpsMeter, AutoQuality, apply a changed quality level next frame
  perf store report every 250 ms
```

Containers are posed first because what each spreader carries decides its configuration (20 / 40 / twin-20) and the
carried box height drives the SHC and ASC hoists (`KindFrame.carried`).

`SceneModel` (`modules/sceneModel.ts#SceneModel`) is the renderer's pure-TS view of the run: per-entity timelines built
from worker deltas, so any display time at or before the engine horizon can be drawn exactly at any speed.
`containerPose` resolves custody at time t: SHC, ASC and STS custody follow the carrier pose; `yardSlot` poses are
parsed once per slot and size and cached in `yardPoses` (the returned object is shared: treat it as read-only);
`vesselSlot` follows the vessel placement; `external` is not drawn. `SceneModel.prune` drops axis segments and hatch
history behind the display time (display time never goes back). Ingest details: [browser-host.md](browser-host.md).

## Containers: `ContainerInstancer`

`modules/containerInstancer.ts#ContainerInstancer`, one per scene, group name `containers`.

- **Placeholders first.** One `InstancedMesh` per size in the livery body colour, so the scene is usable at once.
  `modules/containerAssets.ts#loadContainerAssets` (cached per page, shared with the asset viewer) then swaps in 6
  InstancedMeshes: 3 sizes x LOD0/LOD1. LOD0 is the body and closed doors merged into one geometry; LOD1 is a 12-triangle
  box. Both are flat: the shader draws their corrugation, so switching LOD does not pop.
- **Steel (`modules/boxPaint.ts`).** `paintBox(material, level)` patches the materials of every level (`body` LOD0, `block`
  LOD1, `stowed` ROB boxes, `face` close-up decals, `hero` hero faces) with the same fragment code, from the box-local
  position: corrugation at the hero generator's 0.25 m pitch on walls, front, roof and door bands (normal and valley shade,
  box-filtered over the pixel, so far ribs melt instead of making a moire; each rib also shades the valley beside it from the sun,
  `RIB_SHADOWS`), then weathering. How hard a life a box had (`wear`) and how long it stood in the sun (`fade`) are two separate
  hashes of its code: about half the boxes are in good order, a third are worn, one in eight is in a bad way. Roofs are their own
  surface (paler, with grime and streaks); rust starts at the castings, rails and posts and reaches the panels only on bad boxes;
  chips, runs, scratches and grime come from the wear map (`wearMapTexture`, [assets-pipeline.md](assets-pipeline.md)), read at
  8 m and at 2 m. Also a repainted patch, dented sheets that catch the light unevenly, and the black and yellow height warning at
  the top corners of a high cube. The weathering is seeded by the box's `liveryIndex` value
  (`CloseupSource.code` hands it to the close-up and hero faces), so a box looks the same at every distance; a colour-by
  tint has code 0 and gets corrugation only, so it matches the legend. No draw call, no triangle, no per-instance byte on the
  instanced boxes; beyond about 0.3 m of box per pixel the wear map is not read (one noise read instead of three reads). Do not
  dirty every box: the owner asked for less dirt on 2026-11-12, and for wear that differs from box to box on 2026-12-26. Tests: `tests/box-paint.test.ts`.
- **Shade between the stacks (`modules/stackShade.ts`, `tests/stack-shade.test.ts`).** `StackMap` is a small map of the yard
  from above (0.6 m cells: height of the stack, share of the sky its top sees), worked out on the CPU. A yard box that
  comes or goes changes the heights at once; the sky round it waits its turn, one place a frame, so fast playback costs no more per
  frame than slow (the shade lags instead). The whole map is made again after a load or a jump, and nothing is worked out while the
  shade is off. Until that whole map is on the GPU no update ranges are added: three.js would then upload only those. `patchStackShade` takes the hidden share from the
  sky light and reflections of boxes and paved ground: one texture read for a roof or the ground, three for a wall, no render
  pass. `QualityProfile.stackShade`: off on Low. A box in the air is above its cell and stays lit.
- **Draw order.** Near boxes, far boxes, the rest, the apron, the sea (`renderOrder` in `ContainerInstancer.instanced` and
  `SceneRenderer.addGround`): what a box hides is not shaded first. Keep the costly large surfaces last.
- **Capacity.** Per size, the scenario's container count. With landside trucks, every size gets
  `min(2500, ceil(daily truck profile * 0.5) + scripted trucks + 60)` extra for boxes trucks create during the run
  (`SceneRenderer` constructor). Instances beyond capacity are not drawn.
- **Retained slots (#250):** the instancer keeps every box (`set(key, ...)`, `remove(key)`; `begin`/`push`/`end` remain as an immediate mode for the asset viewer and tests). A box keeps its slot in a size x LOD layer until it changes layer (LOD, culled in or out of the frustum); a freed slot is taken by the layer's last box. Only boxes whose data changed (a `set` with different values) or whose slot changed are written, and each buffer is uploaded by the range written (`addUpdateRange`; a range no draw has uploaded yet is widened, never dropped). With no change and a still camera the cull and LOD pass is skipped and `stats.instanceBytes` is 0. `SceneRenderer.update` poses a box only when it must: `SceneModel.custodyChanges(t0, t1, seq)` lists the boxes whose custody entry fell in `(t0, t1]` or arrived late (log position `seq`), carried boxes (`containerPose` leaves `poseRest` 0) are posed every frame, and a vessel's boxes when its placement changes. A restart builds a new model and renderer (a full pose); a colour-by change, a time-based colour mode, a backwards jump and the first frame pose every box (unchanged ones cost nothing to the instancer). `stats.posed` / `perf().stats.boxesPosed` counts the boxes handed to the instancer.
- **Cull before posing (#257):** a moving box (`poseRest` 0) is skipped when `ContainerInstancer.nearFrustum(key, frustum, 20 m + 20 m/s x sim seconds since it was posed)` is false, unless its custody changed or it is the selected box; its cached position stays and it is posed again once it could have entered the view, so it is drawn correctly on its first visible frame. The close-up offer (`offerCloseups`) runs only when the camera moved, an option changed or a box within reach of the camera changed, and walks `reachKeys` (the boxes within `closeupDistanceM x hysteresis + 8` of the camera, kept by `set`/`remove`), not every box.
- **Per instance:** a matrix, a `liveryIndex` float attribute (atlas tile) and an instance colour. A colour-by tint
  switches the box to the generic tile and sets an instance colour of tint / generic body colour, so the grey tile comes
  out as the tint. The instance colour exists from the first frame so the shader never recompiles when a tint first appears.
- **Default-mode livery (#360):** `liveryIndexForBox(id, line)` in `modules/boxLivery.ts` draws about `LEASING_SHARE`
  (0.5) of the boxes with a known line in one of 6 leasing and old-stock tiles (weighted by their atlas `weight`; the off-white one is for reefers), the
  rest in their line's tile; unknown lines keep the generic grey. The choice hashes the box id only (`boxUnit(id, salt)`
  in `modules/boxHash.ts`, reusable for other stable per-box choices), so a box looks the same every frame and reload.
  Render-only: the engine line and every Colour by mode are unchanged, and the close-up markings of a leasing box carry
  its lessor's name, if the tile has one, never the line's. The tiles themselves: [assets-pipeline.md](assets-pipeline.md), **Containers and liveries**. Tests:
  `tests/box-livery.test.ts`.
- **Per-box tone (#361):** in the default colour mode each box gets a small, stable brightness (within 12 %) and
  saturation (within 15 %) shift, `boxTone(id)` in `modules/boxLivery.ts` (hashes the id, 15 steps each). It rides in the
  fractional part of `liveryIndex` (`toneFraction`: `(b * TONE_RADIX + s) / TONE_SCALE`, 16 and 256, 0 = no tone; the
  shader string is built from the same exported constants, and `TONE_LEVELS` must stay at most 15), so it adds no
  attribute, no byte and no draw call; the livery shader floors the index for the tile and decodes the tone after
  `color_fragment`. A tinted box writes no tone; a mesh without the attribute (vessel hulls) reads 0. The drawn-box
  record floors the index. The placeholder boxes drawn before the GLBs load take the same tone (`tonedColour`), so a box
  does not change tone when they load.
  The close-up and hero faces drawn over a near box get the same tone (#362): the markings source hands them
  `tonedColour(body, tone)`, the same maths in linear space on the CPU, so a box keeps its colour as it changes level of
  detail, with no extra draw call. Tests: `tests/box-tone.test.ts`.
- **Livery shader:** GLB TEXCOORD_0 is authored for tile 0 (HMM); `liveryMaterial()` in `modules/containerAssets.ts`
  patches the material so `vMapUv += tileOffset(liveryIndex + liveryBase)`. `liveryIndexForLine(line)` reads
  `assets/models/containers/livery-atlas.json` (18 tiles: 10 lines, the generic grey and 7 leasing variants).
- **Culling.** `end(camera, frustum)` tests a 7.5 m sphere per box against the frustum and never writes culled boxes to
  the GPU. Every container InstancedMesh has `frustumCulled = false` (one mesh spans the whole yard).
  `containerLods.culled` counts them.
- **LOD choice** (`chooseLods`): boxes within `lod0DistanceM` of the camera are LOD0 candidates; a box already at LOD0
  keeps it out to x`hysteresis` (1.15). At most `lod0Cap` of the nearest candidates get LOD0 (sorted only when over the
  cap). Culled boxes are never LOD0. Defaults `DEFAULT_LOD_OPTIONS` (140 m, cap 300), overridden by the quality profile.
- **Colour by** is cached per box: static modes per mode, time-based modes per 30 sim s bucket (`COLOUR_BUCKET_S`),
  at most 4 000 recomputes per frame (`COLOUR_BUDGET_PER_FRAME`); the rest catch up over the next frames.

### Hero level (#258)

Above the close-up level, within `HERO_DISTANCE_M` (15 m, hysteresis 1.15) of the camera. `ContainerCloseups` forwards every
`offer` to `HeroLevel` (`heroRenderer.ts`), so the instancer's offer loop is unchanged. Pure selection is
`heroFaceSelection.ts`: exposed faces (a buried box has none), turned towards the camera, nearest first, at most
`heroBoxes x 3` faces (`selectFaces` with hysteresis); the frustum test is the instancer's cull, and there is no line-of-sight
test against other stacks or equipment. Each chosen face is one instance of its `hero-<size>-<kind>` model (the -Z side is the
side model turned 180 degrees), instanced per (size, kind, part): draw calls are bounded by the kinds in use. The white paint
takes livery or tint from the instance colour; wear is the shared weathering of `boxPaint.ts`, by the box's code (`wearFor`'s seed only offsets the detail maps), so a box looks the same at every zoom and after a rewind. The plain box and the close-up decals stay under
and over it (polygon offset -1 against the decals' -2; hero markings replace the close-up decal on a full hero face, #260). Models are fetched the first time a face of
that size and kind is chosen (`heroAssets.ts`, the only non-dev file that names `models/hero`); until they arrive the close-up
level shows, and `onReady` marks the close-up pass dirty so a still camera redraws. Low draws none and requests none.
`stats.heroFaces` (also `__tt.perf().stats`) counts faces drawn.

- **Depth bias.** A hero face and its marking decal are drawn as if moved `HERO_DEPTH_BIAS_M` (0.09 m) out along the face's
  normal, in depth only (`heroDepthBias(normal)` after `project_vertex`; nothing moves on screen). The LOD0 box under a hero face
  has flat panels at about the same depth, and without the bias they show through the hero valleys and the recessed door panels.
  Along the normal, not towards the camera: seen at a slant, a bias towards the camera is too small to clear the valley, and the
  plain box's lettering showed as a second edge beside the hero letters.
- **Decal strips.** The bias is exact at a vertex and drifts across a large quad seen at a slant, by more than the 2 mm between a
  decal and the rib crests, so a decal is cut into `MARK_SEGMENTS` strips; as one quad it lost whole letters into the ribs.
- **Door end.** A door leaf is corrugated in 4 horizontal bands (`DOOR_BANDS`), with its two locking bars at 0.17 and 0.55
  of the leaf width from the centre seam (`DOOR_BAR_FRACS` in `containers.py`, used by the LOD0 doors and the hero door, so a
  bar does not move when the hero face fades in). `drawDoorMarks` lays the markings out around the bars
  (`DOOR_BAR_INNER_M` / `DOOR_BAR_OUTER_M` in `containerTextures.ts`): owner prefix and plate labels between the bars of the
  right leaf, serial, check digit, type code and plate values beside the outer bar, CSC plate, roundel and SUPER HEAVY on the
  left leaf outside its outer bar; a line is shrunk to its column (`fitText`). The hardware material is mostly diffuse
  (metallic 0.35), so bars stay galvanised grey on levels without an environment map.

#### Hero equipment (#273, #275, #276)

The spreaders nearest the camera get the hero spreader model (`hero-spreader-<sts|asc|shc>`, [assets-pipeline.md](assets-pipeline.md),
Hero spreaders), the nearest SHC gets the hero SHC body (`hero-shc`, #275), and the nearest trucks get the hero chassis and cab (`hero-truck-*`, #276). `HeroEquipmentLevel` (`modules/heroEquipment.ts`)
is owned by the scene renderer, which sets the caps from the quality profile (`setCaps(profile)`).

- **Pieces.** A piece type is an entry of `HERO_PIECES` (`heroEquipment.ts`): its file kinds, its distance (`distanceM`,
  from the camera to the mount's `centre`) and its cap field; `HeroPiece` is its key type. Each piece is selected on its
  own lane (own cap, offers, chosen set and entries), so the SHC body never competes with the spreaders for the spreader
  cap. Today: `spreader` (kinds `sts`, `asc`, `shc`; 25 m; `heroEquipment`: High 3, Medium 1, Low 0), `shc-body` (kind
  `shc-body`; 30 m from the SHC centre; `heroShc`: High 1, Medium 0, Low 0) and `truck` (kinds `truck-day`, `truck-mid`,
  `truck-high`, one per cab shape; 25 m from the truck centre; `heroTrucks`: High 2, Medium 1, Low 0); every cap is 0 from
  the `equipment-hero-off` rung down. How a piece mounts is in its `HeroMount` (`heroEquipmentMount.ts`): the rig node its
  `LOD0` goes under, a lazy rest pose, an optional `skip` subtree, an optional `centre` for the distance and optional
  `materials` adopted by name. Two factories: `heroSpreaderMount(lod0)` (a rig's `spreader` node) and
  `heroBodyMount(lod0, template, centre, { skip, materials })` (a rig's whole LOD0; the SHC body and the truck).
  `__tt.scene().heroPieces` holds `describe(piece)` for every entry, filled by one loop (`describeAll()`);
  `heroSpreaders`, `heroShcBodies` and `heroTrucks` are aliases of three of its lists (`heroPieceAliases`), kept for the
  smoke specs that read them.
- **Adding a piece.** The edits a new piece needs (checked against #276, the hero truck):
  1. `heroEquipment.ts`: an entry in `HERO_PIECES` (kinds, `distanceM`, cap field).
  2. `heroEquipmentAssets.ts`: each new kind in `HeroEquipmentKind` and its URL in `URLS` (or a list of files, merged
     into one `LOD0`).
  3. `quality.ts`: the cap field in `QualityProfile`, its value in each of `QUALITY_PROFILES`, and its name in
     `HERO_CAP_FIELDS` (Auto zeroes it from `equipment-hero-off` down).
  4. `assets/budgets.json`: the files in `heroEquipmentCaps.assets`, the cap field as a key of each
     `heroEquipmentCaps.levels.*` (the same name, with `maxTriangles` and `maxDrawCalls` raised to fit), and a budget
     kind for the files; `tests/hero-equipment-asset.test.ts` then wants the piece's cost in its `cost` table (a type
     error until it is there).
  5. The kind hook: the rig builds a `HeroMount` with one of the two factories, before its first pose, and the kind
     calls `offerHeroEquipmentAtLod0(frame, id, kind, lod, mount)` after posing each rig (`frame` is a
     `HeroOfferSink`; a kind that poses through a helper, as the truck kind through `LandsideScene.update`, passes the
     frame on as that type).
  Nothing else: no distance constant, no `SceneStats` field (a piece is in `heroPieces` by its key), no `perfStore`
  change.
- **SHC body (#275).** `ShcRig.heroBodyMount` (`heroBodyMount(lod0, template, centre, { skip: 'spreader', materials })`): the LOD0 node itself with
  `skip: 'spreader'`, measured to (0, height / 2, 0) of LOD0, with LOD0's `shc_plate` material (the fleet number) adopted
  by the hero plate mesh. The hero body is a sibling of the rig's LOD0 body content (child of LOD0, identity transform); the
  rig's LOD0 meshes outside the `spreader` subtree dither out and are hidden after the fade, while the `spreader` subtree
  stays, so the hero spreader keeps working under it at the same time. The two pieces on one SHC attach, fade and release
  independently: each piece owns a disjoint set of rig meshes, and every hero root is marked (`userData.heroEquipmentRoot`)
  so another piece's walk over the rig never takes its meshes for rig meshes. Motion is the same copy as the spreaders'
  (below): `ShcRig` keeps its LOD0 node references and is unchanged (one mechanism for every hero piece).
- **Truck (#276).** One piece per truck, so the cap counts trucks: the kind `truck-<shape>` is two files,
  `hero-truck-chassis.glb` (shared by the three shapes, fetched once) and `hero-truck-cab-<shape>.glb`, which the loader
  merges into one `LOD0` (the chassis nodes and the cab's `fifth_wheel` subtree side by side, as in the rig's LOD0), so
  chassis and cab attach, fade and release together. `TruckRig.heroMount` (`heroBodyMount(lod0, template, centre, { materials })`): the
  rig's whole LOD0 (no `skip`), measured to the truck centre ((`TRUCK.rearX` + `TRUCK.frontX`) / 2, `TRUCK.height` / 2 in
  LOD0's frame), built in the constructor. Livery: `materials` maps the rig's material name
  (`truck_atlas`) to the rig's livery material (`materialFor(shape, livery)`, shared per shape and livery tile), so every
  hero mesh with that material name wears the same material by reference and shows the same tile; nothing shared is
  mutated (the fade dithers per-piece copies, as for every piece). Motion is the copy below: the wheel roll, front
  steering and the tractor's swing about `fifth_wheel` that `TruckRig.pose()` drives. `LandsideScene.update(t, camera,
  frame)` offers each GLB truck at LOD0 after `chooseLod`; the procedural fallback trucks are never offered. A truck always
  has both chassis and tractor in the rig (no bobtail state), so there is no chassis-only or tractor-only case.

- **Offers.** In `update()` the STS, ASC, SHC and truck kinds call `frame.offerHeroEquipment({ id, kind, mount })` for each rig that is
  at LOD0, after posing it, through one helper, `offerHeroEquipmentAtLod0(frame, id, kind, lod, mount)` (the SHC kind offers
  twice: `shc` with `heroMount` and `shc-body` with `heroBodyMount`). `mount` is the
  rig's `heroMount` (`heroSpreaderMount(lod0)`: the LOD0 `spreader` node and its rest pose, taken before the first pose).
  The rest pose is a map from glTF node name to local matrix, not a copy of the subtree: the spreader mount reads it from
  its own small subtree at once; a body mount (`heroBodyMount`) reads it on the first attach from `template`, the unposed
  source LOD0 every rig of that model clones, and shares it between all rigs of the model (`sharedRestPose`), so a rig
  never offered builds none (`restPoseStats` counts builds for the tests). Mount, offer type and helper are in `modules/heroEquipmentMount.ts`, the rig-side module: the rig models and the
  kinds import it, not the level. The distance is from the camera to that node's world position (or the mount's `centre`),
  not to the crane centre the LOD choice uses; an offer beyond the piece's distance x 1.15 is dropped at once.
- **Selection.** `selectHeroEquipment(candidates, cap, previous, distanceM)` (`heroEquipmentSelection.ts`), per piece: within
  the piece's distance (`HERO_PIECES[piece].distanceM`: 25 m for spreaders and trucks, 30 m for the SHC body), nearest first, at most the cap. Hysteresis, literally the spec's: a spreader chosen last frame keeps its place out to 25 x 1.15 m
  (28.75 m), also against a nearer newcomer when the cap is full (previous picks nearest first among themselves, up to
  the cap); only the free places go to newcomers within 25 m, nearest first. The result is nearest first.
- **Preparation.** A chosen spreader's file is fetched on first need and attached through `runPrep` within
  `HERO_PREP_ALLOWANCE_MS`, only while a `CameraGate` is calm (the hero faces' constants in `heroPrep.ts`): a fast camera move
  fetches and attaches nothing.
- **Failed load.** The rig spreader stays and one warning is logged per failure. The file is asked for again after a
  back-off for as long as the spreader stays chosen: `HERO_EQUIPMENT_RETRY_MS` (3 s), doubled after each further failure
  up to `HERO_EQUIPMENT_RETRY_MAX_MS` (30 s); a spreader that is released and chosen again starts over. Chosen for
  `heroSettled()`: while a failed load waits on its back-off the level is **settled** (nothing more is coming for now), so
  a file that keeps failing never hangs a `heroSettled()` wait; it is unsettled only for the moment a retry is due or in
  flight.
- **Per-frame cost.** A frame with no offer in reach and nothing attached, loading or waiting returns right after the
  camera gate, with no allocation. Otherwise the candidate slots (one object per equipment id), the chosen set and the
  prep list are reused across frames, and a chosen id finds its offer and distance through a map.
- **Attach.** The file's `LOD0` becomes a child of the rig's `spreader` node with an identity transform, so it follows the
  crane (and the ASC's vertical stretch). No depth bias: `HERO_DEPTH_BIAS_M` is for faces over a box.
- **Fade: a cross dither.** The hero spreader fades in over `HERO_FADE_MS` with the hero faces' screen-door dither (a
  discard, no blending). The two models are different meshes with many surfaces at the same place, so drawn together they
  would z-fight for the 200 ms. Chosen fix (of "dither the rig one out" and "hide the rig meshes at the start"): the rig's
  own spreader meshes dither **out** with the complementary pattern (same dither value from `gl_FragCoord`, opposite
  test), so every pixel is drawn by exactly one of the two models and no hole shows the background. Neither file's
  material has a fade input, so during the fade the hero meshes and the rig spreader meshes each wear their own copy of
  their material with a shared `heroEquipmentFade` uniform (`ditherMaterial`, direction `in` or `out`; a patch the rig
  material already has, such as a plate offset, is kept, and the program cache key is the material's own plus the
  direction). When the fade-in ends the shared materials are put back on both, the copies are disposed, and the rig
  meshes are hidden (`visible = false`; the rig code never sets
  visibility on them). The STS headblock is the rig's `hoist` node and stays.
- **Motion.** The rig code holds its own nodes and keeps moving them (twistlock turn, spreader telescopes, the STS
  twin unit). Every frame each hero node with a rig node of the same name
  gets `matrix = rigNow x rigRest^-1 x heroRest` (`matrixAutoUpdate` off), so it shows the rig's motion from rest whatever
  the rig does, also where the two files' mesh nodes carry different dequantisation transforms.
- **Release: the same fade backwards (review of #275).** Not chosen any more (farther away, rig left LOD0, cap 0): the
  piece fades out over `HERO_FADE_MS` with the same two dither patterns run backwards (the rig meshes are shown again at
  once, wearing their `out` copies, and the fade value falls from where it is to 0), so the drop back has no pop; then
  the hero subtree is removed and the shared materials are put back. The fade is one value per piece moving towards a
  target (1 attaching, 0 releasing): a release during the fade-in, or a piece chosen again during its fade-out, turns
  around from the value it has reached, with no new load. A releasing piece is no longer counted (`count`, `countOf`,
  so `stats.heroEquipment` drops at once) or described (`heroSpreaders`, `heroShcBodies`, `heroTrucks`), but `heroSettled()` stays
  false until its fade-out ends. `dispose()` removes every piece at once. Geometry and materials belong to the loader's
  cache and are not disposed. Teardown order: `SceneRenderer.dispose()` disposes the hero level before the kind
  renderers, because the hero SHC body wears its rig's plate material, which `ShcRig.dispose()` frees.
- **Readouts.** `__tt.scene().heroEquipment` and `__tt.perf().stats.heroEquipment` (the Stats panel's "Hero equipment",
  `tt-perf-hero-equipment`) count attached hero pieces (fading in or shown, not fading out), spreaders, SHC bodies and trucks together (`countOf(piece)` splits them). `__tt.heroSettled()` is false while a chosen spreader waits for
  the camera gate, its file or a prep slot, or a piece fades in or out (not while a failed load waits on its back-off, see Failed load).

  `__tt.scene().heroSpreaders` lists each attached one (`id`, `kind`, `fading`, `rigHidden`) with the world bounds of the
  hero model and of the rig spreader meshes it replaces (each rig mesh by its own geometry), so a test can check place,
  length (also at 20 ft) and twistlock plane without a screenshot. `__tt.scene().heroShcBodies` (#275) lists the
  attached hero SHC bodies the same way (kind `shc-body`; `rig` is the bounds of the LOD0 body meshes it replaces), and
  `__tt.scene().heroTrucks` (#276) the hero trucks (kind `truck-<shape>`; `rig` is the bounds of the truck's LOD0 meshes).

Tests: `tests/hero-equipment-level.test.ts` (fake rigs and loader), `tests/hero-equipment-selection.test.ts`. Smoke:
`tests/browser/hero-equipment.smoke.ts` (ASC close-up within the cap, no file requested before, none on Low or at the
`equipment-hero-off` rung; STS in place; SHC and ASC at 20 ft; the hero SHC body (#275) attached 18 m from an
SHC on High and gone on Low, `hero-shc.glb` not requested before; the hero truck (#276) attached 12 m from a truck with
a box at its stall on High, chassis and cab spanning the LOD0 bounds, the box drawn within 1 cm of where it was on Low,
no `hero-truck-*` file requested before, gone on Low; fails on any console or page error, which covers a
dither shader compile error). Screenshot pair, LOD0 against the hero body at one pose: `docs/prototypes/275/`. Hero
truck pairs (`equipment-hero-off` rung against `hero-full`): `docs/prototypes/276/` (cab three-quarter front, chassis
side with a 40 ft box, rear twistlocks and wheels, front wheels steering).
Close-up for a screenshot: `__tt.setCameraPose({ target: <the ASC's x, hoistY + 1.5, z from __tt.sceneState().ascs>, distance: 13, azimuth: 0.6, polar: 1.25 })`,
then wait for `__tt.heroSettled() && __tt.perf().stats.heroEquipment > 0`.

#### Still-camera floor

On Auto every rung carries `heroStillBoxes` = `HERO_STILL_BOXES` (6 boxes, 18 faces; `quality.ts`), passed as
`HeroLevel.setLimits({ stillBoxes })`. The cap in force is `max(heroBoxes, heroStillBoxes)`. While the floor is the cap (the
rung has shed the hero level: `hero-off` and below), a face is prepared only once the camera has stopped: position speed at
or below `HERO_STILL_SPEED_MPS` (0.05 m/s) for `HERO_STILL_SETTLE_MS` (400 ms), a second `CameraGate` in `HeroLevel`. So a
slow device shows the close-up level while the camera moves and the nearest boxes in hero detail, with sharp markings, about
half a second after it stops. Faces already prepared stay drawn through a move while they are still chosen. The floor never
lowers a higher cap or tightens its gate, and the manual levels have none (`heroStillBoxes` 0: Low still draws no hero face).
Tests: `tests/hero-prep.test.ts` (floor through the instancer), `tests/quality.test.ts`.

#### Paused-detail boost

On Auto, while the sim is paused and the camera pose has not changed for `PAUSED_DETAIL_SETTLE_MS` (500 ms), `useTwinScene` puts
`pausedDetailProfile(profile)` in force: hero cap `HERO_PAUSED_BOXES` (12), High's close-up reach and face budget, full render
resolution, sharp markings. Nothing moves then, so frame time is free. Shadows, LOD distances and the rest stay the rung's
(switching them recompiles shaders and would stall the first frame after play or a camera move). Auto does not judge frames under
the boost and restarts its window when it ends. `__tt.perf().pausedDetail` says it is in force; `__tt.setPausedDetail(false)`
forbids it (a test that measures what a rung draws while paused). Smoke: `hero-faces.smoke.ts` (ladder test).

#### Camera controls

`OrbitControls` does the left-drag orbit (and the middle-button dolly, one finger on a phone). Everything else is ours and works
from **the surface under the cursor**: the nearest container face (`picking.ts#containerSurface`, no picking margin) or the ground
at y = 0 (`useTwinScene#surfaceUnder`). Cranes, trucks and ships are not surfaces: their boxes are mostly air. The pure moves are
`modules/surfaceCamera.ts`.

- **Why:** the wheel used to scale about the plane of the orbit target and stop 8 m from the target. The opening target hangs 8 m up
  (a crane followed earlier left it higher still), so a zoom stopped that far above the ground, 50 m from a box with the target
  30 m up; with a low target it went on into the box. Every gesture now first moves the target along the view ray to the surface at
  screen centre (`pivotOnSurface`; nothing on screen moves).
- **Zoom** (`zoomAboutSurface`): camera and target scale about the surface point, so it stays under the cursor and heading and tilt
  never change. It stops `SURFACE_MIN_DISTANCE_M` (3 m) from the surface and 3,500 m out. No surface (sky, or ground beyond both
  100 m and `WHEEL_ANCHOR_RANGE` (5) orbit radii): it heads for the target. The `=`/`-` keys zoom to the screen centre.
- **Wheel:** a non-passive canvas `wheel` listener, registered before OrbitControls connects, stops the event
  (`stopImmediatePropagation` and `preventDefault`; nothing happens while `controls.enabled` is false) and feeds
  `modules/wheelZoom.ts#WheelZoom`: a pending zoom in log scale (one 100 px notch is `WHEEL_NOTCH_ZOOM` 0.85; trackpad deltas
  proportional; a trackpad pinch, a Ctrl wheel of small deltas, times `TRACKPAD_PINCH_GAIN`; `DOM_DELTA_LINE` three lines a notch,
  `DOM_DELTA_PAGE` 800 px, at most three notches an event), drained by elapsed time (a quarter per 1/60 s). The surface is looked
  up once per zoom and cursor position (`continuesAt`), not every frame.
- **Double click** glides the same way to `DOUBLE_CLICK_DISTANCE_M` (12 m) from the point clicked.
- **Right drag** (`SurfaceDrag`): the grabbed point stays under the cursor (OrbitControls' own let it slip: 19 px of a 100 px drag
  in a low view). In a view flatter than about 6 degrees it pans at the scale of the grabbed point's distance. It releases follow.
- **Orbit:** speed falls close to the target (`orbitSpeedFor`: 1 from 40 m out, floor 0.35); damping is by wall time
  (`orbitDamping`). `maxPolarFor` stops the tilt 1 m above the ground, but never moves a pose already set.
- **While following**, the target is the entity's centre: the wheel and pinch go through `applyPinchStep`, no closer than
  `ORBIT_MIN_DISTANCE_M` (8 m, also `cameraTo`'s minimum), and double click does nothing.

Set poses (`setCameraPose`, view presets, `cameraTo`, a scene rebuild) go through `placeCamera`, which drops a pending wheel zoom;
the camera keys and the follow camera keep it, so the wheel works while a key is held. Tests: `tests/surface-camera.test.ts`,
smoke `terminal-twin-close-up.smoke.ts`.

Root cause of the old turning (spec #293, three.js OrbitControls source): `zoomToCursor` moved the camera down the cursor ray,
but with `screenSpacePanning = false` it re-seated the target only when the view direction was more than 20 degrees below the
horizon (`_TILT_LIMIT`); in shallower views the target stayed and `camera.lookAt(target)` turned the view towards the cursor's
side. Tests: `tests/wheel-zoom.test.ts`, smoke `terminal-twin-wheel-zoom.smoke.ts` (it fails on the old controls: the view
turned 0.066 rad on the first notch pair). The view's camera settings (field of view, clip planes) are `modules/sceneCamera.ts`,
shared with the tests that reproject points.

Two fingers are not OrbitControls' (`touches.TWO` is set to an unknown value, which leaves it idle): `useTwinScene` tracks touch
pointers. Each move zooms about the surface first under the finger midpoint (`zoomAboutSurface`), then pans so that point stays
under the midpoint (`SurfaceDrag`). Client coordinates throughout. OrbitControls' own pinch scaled its pan to the orbit target's
distance, so the grabbed point drifted 31 m in the phone smoke's test gesture. One finger (orbit) stays
OrbitControls'. Tests: `tests/pinch-gesture.test.ts`, smoke `terminal-twin-phone.smoke.ts` (it fails on the old controls).

Phone layout: below 720 px the top bar wraps and the speed buttons scroll sideways. An over-wide top bar once stretched the whole
view to 1,027 px on a 390 px screen, which put the canvas centre off the right edge: the main cause of pinch-zoom sliding right.
HUD groups (top bar controls row, KPI strip, overlay bar) collapse to small buttons (`store/hudStore.ts`, H toggles all,
remembered per viewer); with nothing stored, a narrow screen starts with all three collapsed.

#### Cost breakdown and where to scale back (2026-11-12)

Measured or counted per hero box (one long side and one door end in view). Paint times are headless Chromium with a
software canvas (`containerTextures.ts`, 40 boxes); a phone's GPU-backed canvas is faster, but the shares hold.

| Part | Size | Processing | Option to scale back | Visual loss |
|---|---|---|---|---|
| Shape: corrugation, rails, castings (paint mesh) | 304 tris a side, 72 a door, 306 a roof | negligible | none needed | |
| Door hardware: bars, guides, keepers, handles, hinges | 344 of the door's 434 tris | negligible | none needed | |
| Model download and map memory | 12 GLBs, 328 KB; each embeds the same 256 px normal and ORM maps (14 KB) | once | done for GPU memory: `heroAssets.ts#shareHeroMaps` keeps the first file's map textures and drops the other files' copies (one set on the GPU instead of up to twelve). Not done: stripping the maps from the files (about half the download) needs a `tt:assets` change and regeneration | none |
| Marking tiles (lettering), memory | sharp step: a side tile 2048x384 (3 MB), an end tile 768x768 (2.3 MB), plus a third for mipmaps; a side page is 2048 x 1920 (15.7 MB, 21 MB with mips) holding 5 sides, an end page 1536 x 1536 (9.4 MB, 12.6 MB with mips) holding 4 ends | GPU upload of each painted tile | `HERO_MARK_SCALE.sharp` 4 to 3: memory and paint time down about 44 %. Not taken: the owner's close-up phone shots read the plate text at this size | small but visible right up close: about 126 px per metre instead of 168; a 10 cm letter is 13 px instead of 17 |
| Marking tiles, page packing | end pages used 1536 x 1536 of 2048 x 2048 (44 % unused), side pages 1920 of 2048 rows | | done: pages are exactly their tiles (`HERO_MARK_PAGE_TILES`, WebGL 2 takes any size): end pages 40 % smaller, side pages 6 % | none |
| Lettering paint | | 1.7 to 3 ms a box | | |
| Chipped paint | | was 8.2 ms a box (70 % of a face's paint: thousands of rectangles and a full-tile erase); now one pattern fill over the lettering's boxes only, about 0.7 ms | done | lighter look (owner asked for it toned down) |
| Wear: speckle, rust streaks, dents (canvas) | | was 0.7 to 1 ms a box | done: gone, `boxPaint.ts` weathers every level | |
| Wear: rust and grime (`boxPaint.ts`) | 3 noise reads a fragment | small | light on purpose | owner asked for it |
| Depth bias, corrugation-lit lettering | a few shader instructions | negligible | none needed | |

A full hero face paint went from 11.6 ms to 4.7 ms with the chip change. The biggest remaining lever is memory: the sharp
marking pages. If a phone runs short of memory or stalls on the first hero frame, drop the sharp step to 3 first.

#### Smooth arrival (#259)

`heroPrep.ts` (pure) plus `HeroLevel`: a chosen face is drawn only once it is **prepared** (its model's meshes built, its paint and
wear made); until then the close-up level shows, and a prepared face fades in, so a zoom shows today's look first and then sharpens.
Named constants (all in `heroPrep.ts`):

| Constant | Value | Meaning |
|---|---|---|
| `HERO_PREP_ALLOWANCE_MS` | 3 | per-frame time for preparing faces; nearest first; an item is not started when the last one's cost would pass it, but one always runs so a backlog drains |
| `HERO_FADE_MS` | 200 | a ready face fades in linearly over this; drawn as an ordered screen-door dither (`heroFade` instance attribute, `discard`), so no blending, no sorting, no pop |
| `HERO_CAMERA_SPEED_MPS` | 5 | above this camera position speed no new face is prepared |
| `HERO_SETTLE_MS` | 150 | the camera must stay at or below the speed for this long before preparation starts |

Faces already prepared and still chosen (selection runs every frame, with its hysteresis) stay drawn through a camera move; a face
that leaves the selection loses its prepared state and fades in again if it returns. Model files are fetched as before; building a
model's meshes is part of preparing its first face (inside the allowance). While faces wait (gate closed, allowance spent) or fade,
`HeroLevel.busy` keeps the instancer's close-up pass dirty so a still camera keeps redrawing. `__tt.scene().containerLods.heroPrepared`
counts faces prepared since the start (it does not grow during a fast fly-through). Tests: `tests/hero-prep.test.ts` (fake clock and
fake work items; the renderer through the instancer with a fake clock), smoke `hero-faces.smoke.ts` (arrival test).

#### Sharp markings (#260)

`modules/heroMarkings.ts` (`HeroMarkings`, owned by `HeroLevel`): a hero face's markings are painted at 4x the close-up tile
(`HERO_MARK_SCALE.sharp` = 4: a long side 2048 x 384 px, about 168 px per metre against 42; an end 768 x 768) into their own atlas pages
(`sharp`: a side page of 5 tiles is 2048 x 1920, an end page of 4 tiles 1536 x 1536), as a transparent decal lying on the crests of the hero panel
(`heroMarkInsetM`: 3.5 cm inside the frame on a door, so the locking bars pass in front of the lettering, 1 cm on the walls; polygon offset -4,
alpha-fade with the face), so the hero paint, ribs and wear show through. Roofs print nothing.
**Painted-on look:** the decal is a flat quad but is lit as the corrugated panel under it (`heroMarkProfile` gives the rib span, count and
flank slope per instance; the fragment shader tilts the normal on a flank), receives shadows, and its tile has no flat seam, header, sill or
rail (`frame = false`: those are hero geometry). Lettering is condensed (`condensed` / `fitText`, glyph widths squeezed to 0.8, further to fit
a column) and chipped (`chipPaint` knocks small chips and scratches out of the stencil coat, more on a worn box).
The content is the close-up level's: one pure `describeMarkings` result, painted by the same `drawSideMarks` / `drawDoorMarks` /
`drawFrontMarks` / `drawWear` in `containerTextures.ts` (`paintFaceMarks`, wear speckle seeded from the close-up region so the pixels
agree too), so number, line name, ISO type, weight plate, CSC plate, SUPER HEAVY, bolt seal and wear match the close-up face.

- **Painting is preparation.** The tile is painted in the face's `runPrep` item, so it sits inside `HERO_PREP_ALLOWANCE_MS` and behind the
  camera gate. A face whose tile is missing (new step, evicted) is prepared again for its tile only; its geometry stays drawn.
- **Bounded, least recently shown reuse.** Pages per kind are capped at `maxPages(kind, step, heroBoxes)` (a box shows at most one side and
  one end to a camera): High (32 boxes) at most 7 side + 8 end pages, 240 MB of texels in the worst case, Medium (12) 3 + 3. A full kind gives
  up the tile shown longest ago, never one shown this frame; with none to give the face is not drawn at hero level: the close-up face keeps showing (its decal would be hidden behind the depth-biased hero paint).
  Tiles are kept while their face is cached (a face that leaves and returns repaints nothing).
- **Close-up decal hidden under a full hero face.** `HeroLevel.covers(id)`: once a hero face is fully faded in (and has its tile, or prints
  nothing), `ContainerCloseups` skips that face's decal, so the older decal no longer shows between the hero ribs. During the fade it is
  still drawn underneath.
- **Second shedding step.** `HeroLevel.setMarkStep('standard')` (`SceneRenderer.setHeroMarkStep`, `__tt.setHeroMarkings('sharp'|'standard')`)
  repaints hero faces at today's resolution (512 px pages, 1 MB each) without losing the hero geometry; `'sharp'` switches back. Auto's ladder
  switches it at rung 3 (#261). `__tt.scene().containerLods` adds `heroMarkStep`, `heroMarkPages`, `heroMarkTiles`, `heroMarkDrawCalls`, `heroMarkBytes`.
- Tests: `tests/hero-markings.test.ts` (atlas, LRU, allowance, step switch, covered decal, same content); look: `docs/prototypes/260/`.

### Close-up markings (#119, #143)

Markings are drawn per visible face, not per box, on every quality level (#158).

- Boxes within `closeupDistanceM` are offered to `modules/containerCloseups.ts#ContainerCloseups` with their exposed faces.
  `modules/exposedFaces.ts#exposedFaces`: `'yard'` (via `neighboursOf(box, others)`) hides a stacked box's underside and every face a neighbour touches
  (a box on top, the next bay at either end, boxes along at least 85 % of a side in the next row, within 0.9 m); `'free'` (vessel, truck,
  spreader boxes) shows all six. Face names in the box frame: `top`, `bottom`, `door` (+X), `front` (-X), `sideP` (+Z), `sideN` (-Z).
  The `yard` flag comes from `ContainerPose.yard` (yardSlot custody only); neighbours come from a 14 m grid (`GRID_CELL_M`) of yard boxes in reach.
- Faces turned away from the camera are dropped; the rest compete for `closeupFaceBudget`, nearest first, with
  hysteresis x1.15 (`modules/closeupFaceBudget.ts#selectFaces`).
- A chosen face is one instance of a shared unit quad sampling a tile of a canvas atlas, drawn 6 mm off the plain
  instanced box, which keeps its LOD and is the fallback for every hidden or unchosen face.
- The tile is opaque, so it covers the LOD0 door's bar geometry: a door tile paints the furniture itself
  (`drawDoorHardware`: corner posts, gaskets, band joins, four locking bars with guides, cam keepers and handles, hinges), and
  a door instance (its face code in `boxFace.w`) gets `DOOR_BANDS` horizontal bands from `boxPaint.ts` instead of the walls'
  vertical ribs. So the middle distance matches the hero door nearer and the LOD0 door further out. `DOOR_SILL_M`, `DOOR_HEADER_M` and
  `DOOR_BANDS` are checked against the generators (`tests/generator-constants.test.ts`).
- Atlas (`modules/containerTextures.ts`): pages per face kind (long side 512x96 tiles, roof 512x64, end 192x192),
  created on demand. `paintContainer` paints a box whole into a scratch canvas (`TEXTURE_LAYOUT`, 1024x512) and the face
  regions are copied into tiles (`canvasAtlasBackend`). A tile stays while its face is cached, is repainted when the
  tint changes, and the least recently shown tile is reused when a page kind is full. One draw call per atlas page in
  use (20 to 32 tiles per 1024 px page), none when the camera is far. Painting sits behind `AtlasBackend` so Vitest stubs it.
- Content (`modules/containerMarkings.ts#describeMarkings`, pure): door end (owner prefix, serial, check digit from the
  id's 11th character, computed with `iso6346CheckDigit` only for an id without one; ISO type; weight plate from
  `plateFor(isoType)`; CSC plate; SUPER HEAVY when heavy; bolt seal when laden), side text (box number, type code, line or lessor name in the
  livery's text colour, no logo), how chipped the lettering is (`wearFor(id)`). The name is set
  as in the atlas (`modules/wordmark.ts`), so it does not change on the way in. Roofs carry no text (#170).
  Plate tare is `tareKgOf`, equal to the stored tare. The 45G1 row is the reference photo; other max gross and capacity
  values, and the 22U1, 42U1, 22P1, 42P1, 22T1 rows, are [A]. An ISO type with no row gets no plate: a plate never
  shows another type's numbers. `SceneModel.containerDetail` carries `laden`, `isoType`, `heavy` (weight class HEAVY).

### One livery atlas at every distance

Every level sets a name at the same size and place (`wordmarkFit` in `livery-atlas.json`, [assets-pipeline.md](assets-pipeline.md)), so
the camera can move without a name growing, doubling or tinting its box. From #256 to 0.78.0 a second atlas with a larger wordmark
took over beyond 65 to 100 m; it is gone, with its texture sample.

- **Sampling.** A box far off reads small mips, whose texels reach into the neighbouring livery's tile. `liveryMaterial(..., box)`
  holds the sample point one pixel footprint inside the box's own tile (`vLiveryOrigin`, flat, so an edge pixel cannot land in the next tile).
- **Stand-in numbers.** The atlas prints one stand-in number per livery (`standIns`). Within the close-up reach (`closeupReachUniform`) the shader
  paints it out, so a face with no close-up tile (half hidden by a lower neighbour, past the budget) shows no number rather than a wrong one.
- **Tone.** `boxTone` falls on lettering and paint alike, on the instanced box and on the close-up canvases (`SceneRenderer`'s markings source).
- **Checking it.** Photograph one box from the same direction at 9 to 260 m and compare the mean colour of a side: the paint should hold
  within a few levels of 255. Tests: `tests/livery-lettering.test.ts`.

Rib pitch: 0.25 m, the real one, at every level (geometry on hero faces, `boxPaint.ts` elsewhere, faded by pixel size). From the Yard
view preset (about 493 m) a box is a few pixels long and a name reads as a pale band.

## Equipment kinds registry

`modules/equipmentKinds/index.ts#EQUIPMENT_KINDS` lists one `EquipmentKindDef` per kind
(`modules/equipmentKinds/types.ts`). The scene renderer, dev API, picking, labels and inspector iterate it. Order =
build and update order and the Labels overlay's priority.

| Kind | Module | `sceneKey` | `rigKey` | Labelled | Wants container owners |
|---|---|---|---|---|---|
| `sts` | `equipmentKinds/sts.ts` | `sts` | `stsRendered` | yes | yes |
| `shc` | `equipmentKinds/shc.ts` | `shcs` | `shcRigs` | yes | yes |
| `asc` | `equipmentKinds/asc.ts` | `ascs` | `ascRigs` | yes | yes |
| `truck` | `equipmentKinds/truck.ts` | `trucks` | `truckRigs` | no | no |
| `vessel` | `equipmentKinds/vessel.ts` | `vessels` | `vesselHulls` | yes | no |
| `hatch` | `equipmentKinds/hatch.ts` | `hatchPanels` | `hatchRigs` | no | no |

- `KindFrame` (built once per frame): `t`, `cameraPosition`, `lodScale` (quality), `carried` (box height per carrier),
  `loads` (boxes per `<ownerKind>:<ownerId>`, filled only when a renderer sets `wantsContainerOwners`; the owner comes from the box's pose, `SceneModel.poseOwner`, with no second lookup, #257), `live` (clock running), `flashOn` (beacon phase), `colour`, and the output `sounds`.
- `KindRenderer`: `update(frame)`, optional `onInfrastructureLoaded()`, `rigState()` (dev API, empty until the GLB
  loads), `stats()` (its `SceneStats` fields), `dispose()`.
- **Adding a kind:** a module exporting an `EquipmentKindDef`, one entry in `EQUIPMENT_KINDS`, and an
  `inspector.kind.<kind>` catalogue entry. `registrationProblems(def)` lists anything missing. `sceneModel.ts` still has
  its own kind chain beside the registry (a known gap).

## Equipment models and rigs

Every kind starts with a procedural placeholder (the `equipmentDims.ts` sizes) and swaps in its GLB rig when it loads.
Rig node names come from the sidecar; the rules are in [assets-pipeline.md](assets-pipeline.md#rig-and-sidecar-conventions).

| Model | Loader / rig | LOD switch (m, camera distance) | Hysteresis | `lodScale` applies |
|---|---|---|---|---|
| Container | `ContainerInstancer` | LOD0 within profile `lod0DistanceM`, capped | x1.15 | no (own profile fields) |
| STS | `modules/stsAssets.ts#loadStsTemplate`, `StsModel` | 250 / 900 (sidecar `lods.*.maxDistanceM`) to crane centre | x1.15 (`STS_LOD_HYSTERESIS`) | yes |
| SHC | `modules/shcAssets.ts#loadShcModel`, `ShcRig` | 70 / 380 (`SHC_LOD_DISTANCES`) | x1.15 | yes |
| ASC | `modules/ascAssets.ts#loadAscModel`, `AscRig` | 90 / 300 (`ASC_LOD_DISTANCES`, from the sidecar) | x1.15 | yes |
| Truck | `modules/truckAssets.ts#loadTruckModels`, `TruckRig` | 60 / 200 (`TRUCK_LOD_DISTANCES`) | x1.15 | no |
| Vessel hull | `modules/vesselAssets.ts#loadHullModel`, `VesselHulls` | 300 / 1100 to the hull's bounding box (`modules/vesselRenderer.ts#DEFAULT_VESSEL_LOD`) | x1.1 | no |

`lodScale` divides the camera distance before the STS, SHC and ASC LOD choice, so Low (0.4) drops them to cheaper LODs 2.5x sooner.

### STS (Malaccamax and Super Post-Panamax)

- #303: one GLB per crane class, same rig node names, LODs and livery: `sts-malaccamax.glb` and
  `sts-super-post-panamax.glb` (43 m lift, 65 m outreach, apex 73 m, hinge 46.6 m). `STS_CLASS_ASSETS`
  (`modules/stsAssets.ts`) maps a class to its GLB and sidecar; the STS kind renderer loads one template per class in
  use (the second GLB only when a crane has that class) and builds each `StsModel` with its class's sidecar. Bounds and
  picking (`stsBoundsYZ(boomDeg, craneClass, workingDeg)`) use the class geometry (`stsClassBoom`: hinge at the class's
  boom underside, -9 m for a Super Post-Panamax, the same offset as its apex; boom length and tip Z from its outreach,
  65 m), and leave the boom out of the box at the configured working angle. The procedural placeholder stays Malaccamax-sized.
- `sts-malaccamax.glb`. Rail gauge 30.48 m, 52 m lift above rail, 68 m outreach [V]; apex 82 m, 18 m backreach, 18 m leg
  spacing, 27 m over buffers (= `quay.stsMinSpacingM`) [A]. Root mounted at (0, 0, `waterRailZ` = 3)
  (sidecar `sceneMounting`); `modules/equipmentDims.ts#STS.apexY` is kept in sync for picking. Bounds and picking follow the boom (#301):
  `stsBoundsYZ(boomDeg, craneClass, workingDeg)` is the portal up to just above the apex while the boom is down (so the vessel and boxes under
  it stay pickable), grown to the boom tip (hinge `STS.boomHingeY/Z` from the sidecar's `boom` pivot) once it is off the
  working angle: about 128 m tall and 15 m seaward of the rail at 80 degrees (`tests/boom-scene.test.ts`).
- `StsModel.setPose`: `gantry` = gantryX, `trolley` = trolleyZ - 3, `hoist` = hoistY; spreader telescope and twin-lock
  values from the sidecar's `spreaderModes`; twist-locks 90 deg while carrying; ropes by the sidecar `stretch` rule.
  The forestays and boom-hoist ropes (#299) are gantry-child stretch nodes with `mode: 'aim'` rules: `applyStretch` turns
  each towards its anchor on the `boom` node and scales it to the distance, so a raised boom keeps them attached with no
  STS-specific code and no extra draw calls (every LOD is at its cap: 20 / 10 / 6). The aim walks local transforms from
  the anchor up to the stretch node's parent, so it needs no world-matrix update.
  Rig nodes repeat per LOD with suffixes (`trolley_lod1`, per sidecar `lodNaming`); `modules/assetRig.ts#AssetRig`
  accepts both suffixed names and identical names that GLTFLoader renames (found via `userData.name`).
- Crane number (101, 102, ...) via an own plate material per crane (tiles of `sts-atlas.json`).
- The engine gantry is unbounded along the rail; the sidecar's +-40 m gantry range is for the viewer only.

### Spreader mode rule (#142)

`modules/spreaderMode.ts#spreaderModeFor` (pure) is shared by STS, ASC and SHC: a single 20 is `20`, other single boxes
`40`, two boxes `twin-20` only with `canTwin` (STS, SHC).

**When it slides.** `SpreaderMotion.at(id, t, load, nextLift)`: a spreader holding a box has that box's length; an empty
one slides to the length of its next lift at `TELESCOPE_MPS` (0.45 m/s of sim time, both ends together: about 14 s from
20 ft to 40 ft), counted from the moment the lift was given, so jumps and fast playback draw the same thing. The next
lift is `SceneModel.nextLift(id, t)`, from the host's `nextLifts` (`AscJobAssigned`, `ShcJobAssigned`, `StsMoveStarted`,
`StsLoadStarted`; `StsHatchStarted` counts as a 40). Over the fixtures a crane has at least 16 s from there to the pick, so the slide
ends before the spreader is on the box (`tests/spreader-mode.test.ts` checks one mixed run). The mode in the rig state is the one it slides to; `spreaderLengthM` is the
length as drawn.

**What moves.** STS: the telescopes and twin unit of the sidecar's `spreaderModes`, in between by the length. ASC and SHC
(`modules/spreaderTelescope.ts`): at LOD0 `spreader_tele_fore|aft` slide in from 40 ft, the rest pose, with their
twist-locks, and the tubes disappear into the fixed housing (`spreader_geo`). LOD1 and LOD2 have the spreader in one mesh, which is squeezed
along its length (scale and position, since meshopt put the dequantisation transform there): two draw calls fewer per machine.
Twist-locks cast no shadow (`castsSpreaderShadow`), which pays for the two sliding ends in the draw-call budget.

### SHC

- Red Kalmar-style shuttle carrier. Rig: `steer_fl|fr|rl|rr` (about +Y, +-35 deg) > `wheel_*` (about +Z, forward roll is
  negative); `hoist` (+Y, 0 to -3.1 m) > `spreader` (0 to 0.35 m float) > `twistlock_*`. LOD0 all, LOD1 wheels, steering,
  hoist, spreader; LOD2 a static silhouette.
- Attach point `container_attach` = top of the carried box, 6.0 m above ground at hoist 0: `hoist = (lift + box height) - 6.0`.
  Lowest travel puts the plane at 2.9 m, the top of a 40HC on the ground.
- Pose (`SceneModel.shcPose`, pure, `tests/shc-pose.test.ts`): wheel roll = -odometerM / tyre radius (reversing rolls
  backwards); at a corner the yaw swings over 2 s (shorter on short legs, and done 4.5 m into a pad spur, clear of the neighbour; smoothstep) and `steerRad` follows
  sin(PI * progress) up to +-35 deg, rear pair opposite. A leg the engine marks `reverse` (#454: a truck backing into a
  transfer stall (#455) or out of a holding position, an SHC clearing a WTP pad) is driven in reverse whatever its angle, tail first
  (heading kept on a straight leg); an unmarked leg falls back to the old rule, a reversal over 135 deg is driven in
  reverse (an SHC backing out of its parking spot, or on from a pad clearing into its next trip). Spawn yaw faces
  the first leg (`modules/shcSpawn.ts#shcSpawnYaw`; east, yaw 0, before any leg is known).
- Hoist (`equipmentKinds/shc.ts`): carrying, it follows the engine's `lift` exactly. Empty, it is raised while driving or
  parked and lowered otherwise, eased at `EMPTY_HOIST_MPS` 1.5 m/s of display time, so it never snaps. Corners are
  visual only: the engine plans rest-to-rest legs, so the 2 s swing happens at the start of the next leg.
- Width: `ShcRig` draws the GLB (and the hero body under it) at `SHC_WIDTH_SCALE` 0.8 of its width, 5.4 m over the walkways instead of 6.7 m, so SHCs on pads 5.5 m
  apart do not run into each other; the `spreader` node is scaled back, since it must fit the box.
- Fleet number plates ("SHC 01" to "SHC 120"): `shcPlateMaterial()` gives each `ShcRig` its own material copy with UVs
  offset to the id's tile (`SHC07` is 7; grid from `meta.branding.fleetNumbers`); `ShcRig.dispose()` frees it.

### Truck

- Three cab GLBs (`truck-cab-high|mid|day`, tractor plus skeletal chassis) and `truck-chassis`. `truckVariant` picks cab
  shape and livery from the id; livery = texture clone with a tile offset, shared per shape and livery.
- Frame: origin under the centre of a 40 ft box, cab at +X; deck `TRUCK_DECK_M` 1.3 m.
- Pose (`SceneModel.truckPose`, `tests/{truck-pose,truck-path}.test.ts`): wheel roll = -odometerM / 0.5; `loadOffsetM` =
  -3.0675 (`TRUCK_BOX20_OFFSET_M`) for a 20 ft box so it sits on the front pins. A truck's box is drawn doors to the rear (yaw + PI).
- **Turning** (`modules/truckPath.ts`, pure): the engine drives straight legs that meet at corners; the scene model joins the
  legs of one run (up to a stop or a change between forwards and reverse) and `roundedPath` rounds them: a 90 degree turn is a
  quarter circle of `TRUCK_TURN_RADIUS_M` 12 m, a sidestep of up to 17 m between two legs of one direction (a lane link, the
  gate's lanes) an S. Where a turn and a sidestep share a short leg the turn keeps its radius. On straights a truck is
  exactly where the engine has it; round a turn it is up to 5 m inside the engine's corner.
- `truckOnPath` puts the trailer axles, the fifth wheel and the front axle on that curve, so the cab leads into a bend and the
  trailer follows (`articulationRad` up to `MAX_ARTICULATION_RAD` 40 deg); the front wheels point along the curve ahead. It
  is geometry, not a hitch model.
- Reverse into a transfer stall (LSTP, #455/#456): the engine marks both legs `reverse` (west along the manoeuvring lane, then
  down the spur); they are one run, so the truck backs round one curve, trailer first. `isReversing` is true for both legs (the
  reversing beeper plays throughout) and the truck ends straight in the stall with the cab towards the road (+Z, yaw -PI/2).
  Smoke: `tests/browser/truck-reverse-in.smoke.ts`.
- The road surface (`landsideRenderer.ts`) and tyre tracks (`groundWear.ts`) of the turnaround and the access-road corner are
  strips along the same `roundedPath`. The bays, the manoeuvring lanes and the road share one apron. The access road has no
  centre line: trucks use only its right half, with a white line on their left (#614).

### ASC

- Blue ZPMC-style RMG. 25.4 m between rail centres, 8 rows, 40 t [V]; 29.2 m over the decks, 10.1 m along the rails
  (two fit the engine's 12 m minimum separation), 24.7 m high, bridge underside 20.0 m. glTF X = across rows (trolley),
  Z = along the rails (gantry). Placed at (block.x, 0, 0).
- Blocks of more rows get a wider copy of the model (`ascAssets.ts#widenAscModel`): everything outside the middle of the gantry moves
  outwards (`ascRig.ts#widenedX`), trolley and hoist stay. The numbered bridge panels still count to 8.
- Rig: `gantry` (+Z) > `trolley` (+X, +-11 m) > `ropes` (stretch rule) and `hoist` (+Y, 0 to -15.4 m) > `spreader` >
  `twistlock_*` (LOD0 only). LOD2 keeps gantry, trolley, hoist, spreader, so far cranes still move.
- `modules/ascRig.ts#ascRigValues` (pure) maps `SceneModel.ascPose` and the carried box height to rig values. Attach plane
  = top of carried box, 18.0 m at hoist 0: `hoist = (box bottom + box height) - 18.0`. 18.0 m clears a 5-high stack
  with the engine's 0.6 m travel clearance. Unit-tested over a whole fixture run: no clamping.
- Empty, the plane is where the top of the next box will be (#277): `SceneModel.emptyLiftHeight(id, t)` goes from the last
  box's height to the next one's in 4 s from the moment the lift is given, and keeps it after the set-down. The lowest
  plane is the top of a standard-height box on the ground (2.591 m), also on a stretched rig.
- `ascScaleY(tiers)` stretches the whole rig vertically for blocks of 6 to 8 tiers. Picking uses `ASC_MODEL`
  (29.2 x 24.7 x 10.1 m, stretched the same); `modules/equipmentDims.ts#ASC` only sizes the placeholder.

### Gantry beacons

Amber lamps at the sidecar `beaconMounts`: 8 per STS (`stsBeaconOffsets()`, z shifted by `STS.waterRailZ`), 4 per ASC
(`ascBeaconOffsets(scaleY)`). `modules/gantryBeacons.ts#GantryBeacons` shows them only while gantrying and on the
wall-clock flash phase (`BEACON_PERIOD_MS` 800). A paused sim is never gantrying.

### Vessel hulls

- Five class GLBs (`vessel-feeder|feedermax|panamax|neo-panamax|ulcv`). Frame (`modules/vesselHull.ts`, pure, shared with
  Node tests): stern at x = 0, bow +X, y = 0 at the waterline, z = 0 centreline, +Z the quay side (row 0). The sidecar
  `bayGrid` (origin, `holdTopY`, bays, rows, tiers, pitches, and `bayAftX`, the aft edge of every bay with the bridge and funnel gaps of the two largest classes, #568) maps slots: `hullSlotCentre` and `hullPlacement` match the
  engine's `slotCentre` (`tests/vessel-hulls.test.ts` cross-checks every class).
- `VesselHulls` draws a procedural placeholder at once, then loads only the classes the scenario uses. Livery: hull UVs
  authored for tile 0, shifted per line (`vesselLiveryIndex`); line from `VesselConfig.line` or the name's style
  (`scenario/vesselNames.ts#vesselLine`, `lineFromVesselName`); `vesselName(line, random)` builds fictional names. Name
  boards are runtime canvas textures; the bow boards are laid on the flared plating (sidecar `surface`). LOD distance is to the hull's bounding box, at berth and anchorage alike.

- **Painted steel** (`modules/hullPaint.ts#paintHull`, patched onto the livery material): plate seams, tone and dishing per plate,
  scupper runs, fender scuffs and a stained waterline, from one shared 256 px noise texture. Pixels are chosen by the atlas
  region the vertex is authored on, so a new hull region must be added there. No extra draw call. Corner shading is baked
  in the generator as vertex colour (`COLOR_0`, kept by `bakeLod`).
  The white houses get welded seams, dirt and rust under every deck edge. After dark one cabin in three is lit, the door
  lamps glow and the cranes' work lights fall on the ship (`patchFloodlight`).
- **Gangway** (`modules/gangway.ts`): the accommodation ladder after ISO 5488 (0.6 m wide, a step every 0.35 m, stanchions at most 1.5 m
  apart) from the main deck to a roller on the quay edge, with its safety net, bail, wires and davit, beside a forward bridge or
  ahead of the stern spring line. It lies behind the lines in the mooring-line mesh (no draw call of its own) and shows once every
  line is fast; from LOD1 on only its plain front part is drawn (`plainVertices`).
- **Mooring lines** (`modules/mooringLines.ts`): seven or so lines from the hull's bollard attach points to the quay bollards while
  the vessel lies alongside, one mesh per vessel, hidden at LOD2. They go out and come in one by one (`VesselPlacement.lines`, a draw range).
- **Sailing in and out** (`modules/vesselPassage.ts`, pure, drawing only): during `mooring` a vessel comes ahead from offshore (or
  from its anchorage position) to abreast of its berth, is pushed alongside in the first 60 % of `mooringS` (at most 600 s), then
  gets its lines out. During `unmooring` the lines come in over the first quarter (at most 300 s), it comes off the quay and steams away
  ahead. A vessel there from the start opens the run sailing in. Boxes, hatch panels, ROB, label and picking follow
  `SceneModel.vesselPlacement`; a vessel under way poses its boxes every frame. The anchorage lies before the quay's start, so
  every passage runs ahead (+X). Under way the bow points along the track (`VesselPlacement.yaw`, a turn about the middle of the hull,
  `vesselMiddle`), and it is back to 0 before the push alongside. Engine times and results are untouched; with mooring time 0 the vessel appears alongside.

**V-shaped holds, rendering side (#131).** Below deck the holds narrow towards the keel per `VesselClassSpec.holdRows`
(engine side and the "never enumerate `0..spec.rows` for a hold tier" rule: [state-model.md](state-model.md)). In 3D the
hold liner under each open hatch (`modules/hullHatchOpening.ts#holdLinerOutline`, extruded by `VesselHulls.holdLiners`)
is the same stepped V. Holds of the three largest classes reach below the
waterline, where the plane of the sea runs through the hull: `VesselHulls.seaLid` puts an invisible sheet that only writes depth just
above it in each open pit, drawn after the pit's contents and before the sea (one draw call per ship). The bay viewer marks out-of-profile cells `BayCell.absent`. The outer hull skin (`vessels.py`,
`section_fore`) is faired round the same profile at the bow.

**Hatch cover cutting (TT-R10, #173).** The GLB's `hatch_covers` are static, so for every LOD `VesselHulls` cuts its copy
of the hull with `hullWithOpenHatches(meta, lod, mesh, bays)`: cover triangles inside an open bay's footprint go, flat
main-deck triangles are clipped to outside the coaming (`modules/meshClip.ts#clipPolygon`), and a hold liner is added.
`openHatchBays(hatchCovers, bayCount, panelBays)`: hatch covers off, every bay is open (no cover over any hold at any
LOD); on, the bays that have panels are open and the `hatch` kind draws those panels. LOD2 is one box over all bays: its
top is clipped over every open bay (needed so a crane never works under a solid far cover), its walls stay as coamings.
`HULL_HATCH_GAP_M` (1.4) and `HULL_COAMING_M` (1.7) mirror `HATCH_GAP` and `COAMING_M` in
`assets/generators/tt_assets/vessels.py`: change them together. Engine side of hatch covers: [subsystems/quay.md](subsystems/quay.md).

### Hatch panels

`equipmentKinds/hatch.ts`: one instanced box mesh (`hatch_panels`, `frustumCulled = false`) posed from
`SceneModel.hatchPanelPose`: on the hatch, on the spreader, or stacked in the quay laydown. Hidden panels get a zero-scale matrix.

### Infrastructure

- 23 GLBs in `assets/models/infrastructure/` on one shared atlas: gate (`gate-lane` 3.5 m, `gate-lane-oog` 8 m,
  `gate-island` 1.2 m, `gate-office`), quay (edge, rail, bollard, fender), yard (ASC rail, fence, markings, mast),
  buildings (control, substation, workshop), backdrop (rock, coast) and four TTI `scenery-*`.
- Lane widths match the engine's `GATE_LANE_W_M`, `GATE_OOG_LANE_W_M`, `GATE_ISLAND_W_M` (`engine/landsideGraph.ts`), so
  models and truck paths agree. The barrier boom is baked raised (closed on the unused OOG lane); trucks do not trigger it.
- `modules/infrastructureLayout.ts` (pure: `gatePlacements`, `quayPlacements`, `yardPlacements`, `buildingPlacements`,
  `mastSpots`), `modules/infrastructureAssets.ts#loadInfrastructureAssets` (lazy, one material and atlas),
  `modules/infrastructureRenderer.ts#InfrastructureScene` (one InstancedMesh per geometry key: about 20 draw calls however long
  the quay). `yard-markings.glb` holds two markings side by side; the loader re-centres the parts.
- Masts (`mastSpots`, shared with the night glow; at most `MAX_MASTS` 400) stand only mid-gap between neighbouring blocks
  and beside the outermost blocks, never inside a block footprint (`footprintHalfXM`): a block's centre line is
  where its ASCs travel. Beyond the yard `landsideMastSpots` lines the truck road, the access road, the gate and its queue,
  from the landside graph alone, and leaves out a spot within `MAST_ROAD_CLEARANCE_M` of a line trucks drive.
  `tests/infrastructure.test.ts` asserts all this for every preset and fixture.
- Neighbouring blocks whose fences would stand under 2 m apart share one halfway (TTI, 31 m, #563), with the masts in line with it: 0.9 m clear of an ASC,
  which is 29.2 m wide over its decks (`tests/yard-placement.test.ts`).
- **Far tier (#249):** `modules/farTier.ts`. Yard fences, ASC rails and masts (`FAR_TIER`: 220, 220 and 350 m) draw as
  12-triangle box stand-ins (`standInGeometry`: the source's bounding box, UV of its largest upward-facing triangle, footprint of its lower 60 %, so the same atlas
  swatch and the same material) beyond that 3D distance from the camera. The choice is per instance (`FarTierSelector`,
  hysteresis 30 to 40 m, recomputed only after the camera moves 2 m), done in `InfrastructureScene.update(cameraPosition)`
  each frame: each tiered key has a near mesh and a far mesh, and an instance sits in exactly one. A mesh with no instances
  is hidden, so draw calls do not rise (TTI overview 282 before and after); `InfrastructureStats.drawCalls` and `triangles`
  count visible meshes only. No cross-fade: the box has the source's footprint and colour, so the swap at 220 m or more is
  a few pixels (screenshots in `docs/prototypes/249`). TTI overview triangles (main plus shadow pass): 1 561 283 to 382 435.
- Placeholders (procedural quay lines, ASC rails, pad and stall outlines, gate furniture, mast poles) stay until the GLBs
  load, then hide (`SceneRenderer` `infraPlaceholders`, `LandsideScene.useGateModels`, `AtmosphereRig.useMastModels`).
  Roads, queue approach and stall spurs stay procedural.
- Static flat scenery (yard slabs, rails, bay ticks, stall, pad and bay markings, road surfaces, gate buildings) goes
  through `modules/staticBatch.ts#StaticBatch`, merged per material. New static scenery must use it, not one mesh per piece.

## Quality tiers and Auto

`modules/quality.ts` (pure, `tests/quality.test.ts`). `QUALITY_PROFILES`:

| Field | Low | Medium | High | Applied by |
|---|---|---|---|---|
| `shadows` / `shadowMapSize` | off / 512 | on / 1024 | on / 2048 | `useTwinScene.applyQuality`, `AtmosphereRig.setQuality` |
| `lod0DistanceM` / `lod0Cap` | 40 / 60 | 90 / 180 | 140 / 300 | `ContainerInstancer.setLodOptions` |
| `closeupDistanceM` / `closeupFaceBudget` | 18 / 48 | 25 / 120 | 35 / 400 | same |
| `heroBoxes` | 0 | 12 | 32 | `HeroLevel.setLimits` via `SceneRenderer.setQuality`: boxes' worth of hero faces (x3 faces; #258) |
| `lodScale` | 0.4 | 0.7 | 1 | `KindFrame.lodScale` (STS, SHC, ASC) |
| `resolutionScale` | 0.65 | 0.85 | 1 | pixel ratio |
| `nightLights` | 24 | 120 | 400 | mast glow points drawn at night |
| `environmentReflections` | on | on | on | `AtmosphereRig.setQuality`: `scene.environment` is the sky environment or null (#248) |
| `stackShade` | off | on | on | `SceneRenderer.setQuality`: shade between the stacks (`stackShade.ts`) |
| `contactShadows` | off | on | on | `SceneRenderer.setQuality` sets the shared contact-shadow uniform to 0 or 0.5 (#248) |

Antialiasing is chosen at renderer creation and is not part of a live profile.

- Setting: Auto (default), Low, Medium, High, remembered in localStorage (`store/perfStore.ts`, guarded). Auto starts at High.
- `AutoQuality` (#261) works from frame time. Each one-second window gets a median frame time and a slow-frame share
  (a frame over 1.5 times the down median). It steps down one rung when 4 consecutive windows have a median over
  `AUTO_DOWN_MEDIAN_MS` (22.2 ms, about 45 fps) or more than `AUTO_SLOW_SHARE_DOWN` (10 %) slow frames, so stutter counts
  although the average is fine; it steps up when 8 windows have a median at or under `AUTO_UP_MEDIAN_MS` (17.5 ms, about
  57 fps) and at most `AUTO_SLOW_SHARE_UP` (2 %) slow frames. A step up undone within 30 s doubles the windows needed
  for the next one (max 240). A frame gap over 1 s (hidden tab) is skipped. History restarts after every change.
  **All thresholds are provisional until the laptop benchmark ticket (#262) retunes them.**
- **The shedding ladder** (`AUTO_RUNGS`, `profileForRung`, `markStepForRung`: pure functions of the rung). Auto sheds top
  down and recovers bottom up: 0 `hero-full` (High, hero cap 32 boxes, 3 hero spreaders), 1 `equipment-hero-off` (#273: `heroEquipment` 0
  from here down, box hero detail untouched), 2 `hero-half` (16), 3 `hero-quarter` (8),
  4 `hero-marks-standard` (cap 8, `HeroLevel.setMarkStep('standard')`), 5 `hero-off` (cap 0 while the camera moves; from here
  down only the still-camera floor draws hero faces, with sharp markings again, see "Still-camera floor"), 6 `shadows-resolution`
  (Medium's 1024 shadow map and 0.85 resolution), 7 `medium` (Medium profile, hero off), 8 `low`. The ticket lists marking
  resolution after hero off; it sits before it here because marking resolution sheds nothing once no hero face is
  drawn. The manual levels fix the ladder (`MANUAL_RUNG`: High 0, Medium 7 with Medium's own hero caps (12 boxes, 1 spreader) and sharp
  markings, Low 8). `useTwinScene` puts the rung's profile and mark step in force; the overlay row `tt-perf-rung` names
  the rung ("Full detail", "Hero spreaders off", "Hero cap half", ... "Low profile"). Dev API: `perf().rung` / `rungName`, `setAutoRung(n)`.
- UI: `components/PerfPanel.vue` (quality picker and Stats button, in the Display menu) and `components/PerfReadout.vue` (key P: fps, draw calls,
  triangles, frame CPU ms, level, Benchmark).
  `components/FpsChip.vue` (`tt-fps-chip`, teleported into `SimPage`'s `#sim-header-slot`, hidden when `webglFailed`)
  shows the `FpsMeter` 1 s average; `modules/fpsChip.ts#fpsSeverity` amber below 30, red below 20; a click toggles the overlay.

## Lighting, daylight and night

- `modules/atmosphere.ts` (pure): `hourOfDay(startIso, t)` is the local hour (same zone as the clock display).
  `lightingFor(hour, lockDaylight)`: sun between `SUNRISE_H` 6.5 and `SUNSET_H` 19.5, modes `day` / `dusk` / `night`.
  The daylight lock squeezes 24 h into the daylight window: the sun still travels, night never falls.
  `ambientIntensity(daylight)` = 0.15 + 1.75 (1 - daylight): low by day, so the sun (8.4, warm) models the shapes and gaps go dark; 1.9 at night, with brighter night colours, so
  boxes, trucks and cranes stay distinguishable.
- `modules/atmosphereRig.ts#AtmosphereRig` (owned by `SceneRenderer`): hemisphere light, sun, sky and fog colours.
  The sun casts only when both the time of day and the quality allow it.
- **Shadow map (`modules/sunShadow.ts`, `tests/sun-shadow.test.ts`):** it covers the ground in view (`shadowBoxFor`: half side from
  80 to 1 100 m, within the terminal and its aprons), deep enough for a raised STS boom at a low sun (#301). The box moves in steps of
  1/16 of the map, whole texels, so edges do not crawl. Bias is set in metres for the size of the box (`aimSunShadow`): container
  corrugation shows acne without it. `useSteadyShadowEdges` replaces three.js's five noisy taps by four fixed ones, so an edge is
  smooth instead of grainy (`tests/film-look.test.ts` checks that the replaced shader text still exists). `renderer.shadowMap.autoUpdate` is off; `ShadowSchedule` draws the map at once when the box, the
  sun or the quality changes, every `SHADOW_EVERY_FRAMES` (2) frames while the sim plays or the camera moves, and not at all when
  everything is still. `renderOnce()` always draws it, so its counts include the shadow pass and stay repeatable; the
  performance readout shows the last drawn frame, with or without.
  `startUploadFrame` must run before each `renderer.render`: without it three.js skips the buffer uploads of the frame after a
  shadow draw, and boxes go missing while the camera moves (`tests/instance-upload.test.ts`).
- **Sky and water:** `modules/skyDome.ts` (gradient, sun glow, drifting clouds; one draw call after the opaque things) and
  `modules/water.ts` (waves, a reflection of the same sky, sun glint, received shadows; one material for the sea and a terminal's
  channel, `SceneryContext.water`) share the uniforms of `AtmosphereRig.sky`, so both follow daylight. They write display (sRGB) values
  without tone mapping: the horizon equals the fog colour, which three.js blends in display space, so there is no seam. Waves
  and clouds move by real time and stand still while paused (`SceneRenderer.advanceSurface`). No reflection pass, no download: the noise and
  wave textures are made in code (`modules/surfaceTextures.ts`).
- **Wakes (`modules/vesselWake.ts`):** a ship under way draws a bow wave, a propeller wash, foam along the hull and, while she is pushed
  alongside or pulled off, the wash of her thrusters. One mesh and one draw call (642 triangles) per ship, in the scene only while she has moved
  within `WAKE_AGE_S`. The shape comes from asking `SceneModel.vesselPlacement` about those last seconds, so there is no history to keep and a
  seek or rewind shows the right wake. `createWakeMaterial` (`modules/water.ts`) lays foam, pale water and the light the waves add or take over the
  sea, premultiplied; the sea below is not shaded again and its own program is unchanged. `stats().wakes` names the ships that have one.
  Software WebGL, 1280x720, High, the same frame with and without: +4 % sailing in, +6 % berthing, +27 % with the camera 170 m from the wake.
  Its textures are read with `textureLod`: `textureGrad` with anisotropy made it several times dearer.
- **Ground (`modules/groundDetail.ts`):** `withGroundDetail(material, 'concrete' | 'grass' | 'asphalt')` patches a lit material's shader with stains
  (concrete: a dark, tyre-stained yard), 7.5 m slab joints or grass patches from the world position. No draw calls.
- **Ground wear (`modules/groundWear.ts`):** tyre tracks along every edge of both lane graphs, turning arcs at the truck stalls, oil where
  vehicles stand, repaired asphalt and slot drains, all from `wearPieces` (pure, seeded). One mesh, one draw call: near-black quads at
  y = 0.09 with the alpha worked out in the shader, so they darken lit ground by the same share by day and by night. No wear on the
  access road (`ls:AS`), which belongs to the terminal's scenery.
- **A gate at the far end of the truck road** (`LandsideGraph.farExit`, TTI 2028, #601): `gateClusters` gives the way in and the way out as
  two gates, each with its own lanes, islands, canopy and masts, the office at the first only; the road, wear and plan sketch follow the graph.
  The exit road is drawn up to the public road. `wayOutOf` tells the scenery where it crosses (`SceneryContext.wayOut`): TTI leaves out the
  avenue's trees there. Its tank farm, sheds and plots stay clear of the road (`tests/tti-2028.test.ts`).
- **A mirrored gate and a stepped road** (`LandsideGraph.dir`, `stretches`, London Gateway, #602): road, centre lines, aprons, wear, masts,
  lot, office and plan sketch follow `stretches` and `dir`; nothing may assume the gate has the lowest X (`tests/london-gateway.test.ts`).
- **Truck places (`modules/handoverGround.ts`, #577, only with `landside.handover`):** paving, painted places, parking bays, the ground pads at
  the blocks and a warning line between the trucks and the shuttles. The shuttles are the SHC kind with plates 101 up (`landCarrierView`), the
  trucks' apron covers both roads and there is no turnaround (`landsideRenderer.ts`).
- **Trains (`modules/equipmentKinds/train.ts`, `modules/trainModels.ts`, `modules/railTrack.ts`, #564, only with `rail`):** the locomotive,
  wagons and sleepers are models ([assets-pipeline.md](assets-pipeline.md#trains)), loaded once the scenario has trains; flat wagons bring the
  European set, wells the American one. Every mesh is instanced: the full model within 65 m of the camera (times `lodScale`), a plain one
  beyond, sleepers with clips within 26 m. A train is one entity with an offset along the track (`SceneModel.trainOffset`, null while it is
  out of sight); its boxes follow it through their wagon places. A mesh is not drawn when all its places are out of the camera's
  view (`Fleet`). White lamps lead and red ones close the train, day and night.
- **Track:** rails with a real section (`railGeometry`), Iberian gauge under flat wagons, a bed of stone whose picture repeats with colours
  that do not (`stoneBed`). `RailConfig.tracks` lays more beside it: the trains here use the first, empty wagons wait on the last.
  `handoverGround` paints the pale concrete, `mastSpots` puts masts behind the last track
  and a wagon's number stands beside every place of the train, the same number as on the Trains page.
- **Tractors and the level crossing (#600, only with `rail.carriers` tractors):** the tractors are trucks in one plain white livery (`RAIL_TRACTOR_VARIANT`),
  with numbered bays beside their lane (`landsideRenderer.ts`). Where the way out crosses the track, `modules/levelCrossing.ts` draws the raised road,
  the rubber panels and the two signals, whose lamps flash while the train has the crossing; `modules/crossingRise.ts` (pure) lifts the trucks over it.
- **Gantries and cassettes (#602, only with `rail.gantries`):** `equipmentKinds/railGantry.ts` draws the gantries in place of reach stackers from
  `railGantryModel.ts`, `cassetteFleet.ts` the cassettes, low trailers and tractors from `cassetteModels.ts`: `RailKit` shapes in code, each with a
  near and a far level, no GLB. `cassetteYardGround.ts` (pure) gives the paving, stands and crane rails. Everything on the tracks is
  worked out along X and turned at the end: `SceneModel.onTrack`, `trackPoint`; the train renderer turns its whole group and takes the camera into it.
  The scenery draws the line on from where the tracks end (`trackEnds`, `SceneryContext.railEndX`).
- **Where the tracks meet (`modules/railThroat.ts`):** beyond the standing locomotive the other tracks run into the trains' track over 1 in 9
  turnouts. `railThroat` gives each track's centre line, and rails, stones, sleepers and kerbs all follow those lines; a branch lies 4 mm
  lower, so that two rails or beds never share a plane. `railTrack.ts` draws any line, not only straight ones.
- **Beside the track (`modules/railSignals.ts`):** a signal at the end of every track and one for trains that come in, switch machines and a
  gate with cameras that reads wagon and box numbers. All are red but the one for the train that moves (`railSignals`' `frees`). They show
  what the scene does and are no part of the engine: nothing waits for them. `tests/rail-throat.test.ts` keeps them clear of the wagons.
- **Reach stackers (`modules/reachStacker.ts`, `modules/railKit.ts`, `modules/stackerModels.ts`, `modules/equipmentKinds/stacker.ts`):** two models:
  the machine after a Kalmar DRG450-65S5 (body, glass, one wheel drawn six times, boom, sliding part; plainer meshes beyond 70 m) and the
  spreader with its turning head from outside, which plain shapes of code replace from afar. The rams' tubes keep their length and the rods
  slide. A stacker's pose has a lane position, a heading, a reach and a lift (`stackerPose`).
- **Truck places beside the gate (`modules/truckPlaceSigns.ts`, #577):** a number painted in front of every place and a driver's shelter beside
  its cab. `tests/truck-path.test.ts` checks that no truck touches a shelter; move one only with that test.
- **Landside lot (`modules/landsideLot.ts`):** [A] one double row of empty trailers beside the truck roads (`lotLayout`, null where there is no
  room). Scenery only: never put a container in it, a viewer would take it for a box the simulation tracks (the one place for scenery boxes is the
  ground store below). Keep it a strip: the ground
  beyond it belongs to the terminal's scenery. At most five draw calls, shadows included.
- **Parked vehicles (`modules/parkedVehicles.ts`, `tests/parked-trucks.test.ts`):** `ParkedVehicles` draws a whole park with two `InstancedMesh`es:
  the detailed shape within 120 m of the camera (a distance per use), a plain one beyond, nothing for vehicles well out of view, sorted per vehicle when the
  camera moves. It is a `THREE.LOD` so that the renderer calls `update(camera)` before the shadow pass. Shadows come from the plain shape only: the
  far mesh raises its `count` in `onBeforeShadow`. Used by the empty trailers, the parked cars (`modules/parkedCars.ts`, a
  SEAT León), the reefer racks and the parked lorries (`modules/parkedTrucks.ts`: a curtain-side trailer after a Schmitz Cargobull built in code; near
  the camera the tractors are the models of the simulation's own trucks, once loaded). `modules/paintedParts.ts` paints all of them: `PartPainter` puts
  faces with a colour and a shine each into one geometry, `createPaintedMaterial` takes some of the colours per vehicle.
- **Reefer racks (`modules/reeferRacks.ts`, `modules/reeferUnits.ts`, #565):** a steel rack with grating decks, rails, a stair and a socket cabinet per
  box at every `rackZs`. Every reefer is white and no other box is (`boxLivery.ts#WHITE_TILE` [A]), brightened in the crates' shader through `boxTone`, and a
  reefer turns so that its front faces its rack (`facesQuay`). `ReeferUnits` lays a cooling unit after a Carrier PrimeLINE over the front of every
  reefer the camera can see, wherever it goes: detailed within 55 m, plain to 420 m, two draw calls. The hero box closes its corrugated front
  behind it (`containerInstancer.ts` `coverFront`).
- **Ground store (`modules/groundStore.ts`, `TerminalScenery.groundStore`, #562, `tests/tti-north-side.test.ts`):** boxes and trailers on a
  terminal's spare ground, unknown to the simulation. Only TTI has one: `terminals/tti-algeciras/northSide.ts` fills the ground between the yard and
  the North Quay in three strips after the aerial photo. It places them from `groundSiteOf(model)` (first block, truck road, how far inland
  shuttles drive or park), so they follow a change of layout; where the driving lanes between the strips would be under 11 m it returns null.
  No draw call of its own: the boxes take the first keys of the scene's `ContainerInstancer` (the model's box `i` has key `storedBoxes + i`), with every
  level of detail, and the trailers join the landside lot's mesh. `stats().containers`, picking, `sceneState()` and `drawnBoxes()` leave them out,
  `containerLods` counts them. While a colour-by mode is on they are one flat grey, so the legend speaks of the simulation's boxes only.
- **Idle drawing (`modules/drawSchedule.ts`, `tests/draw-schedule.test.ts`):** a second after the last change (sim paused, camera still,
  same overlays, colours and selection, hero detail settled) the view is drawn four times a second instead of every frame,
  shadows included, so an asset that finishes loading still appears. The frame update runs on; Auto ignores idle frames.
- **Sky reflections and contact shadows (#248):** `modules/skyEnvironment.ts` (pure, `tests/skyEnvironment.test.ts`)
  holds the sky colours per lighting mode, `environmentIntensity(daylight)` (0.12 at night to 0.45 by day) and
  `EnvironmentCache`. `AtmosphereRig.attachRenderer` (called by `useTwinScene` after `setQuality`; headless hosts never call it, so
  they get no reflections) bakes a procedural sky dome (gradient plus a sun patch) into a PMREM texture, once per
  lighting mode on first use and cached (`environmentBuilds` in `atmosphere()` is at most 3, never per frame). Only
  `scene.environmentIntensity` follows daylight each lighting change. No new draw calls or triangles (TTI overview on
  High: 315 calls, 395,075 triangles before and after). `modules/contactShadow.ts` patches the container materials
  (placeholder box and the `liveryMaterial(..., true)` GLB materials) so the lowest 0.7 m of every box face fades down to
  50 % brightness (box-local height, boxes have their origin at the bottom), which darkens both box-to-ground and
  box-to-box joins in the fragment shader: no extra pass. One shared uniform turns it off on Low without a recompile.
  Not covered: close-up marking decals and the vessel hull. Before and after screenshots: `docs/prototypes/248/`.
- Night is the cheaper mode: no shadow pass, no extra real lights. High-mast poles (instanced) get additive glow points
  (up to `nightLights`) and every STS, ASC and SHC gets one glow point that follows it: 2 draw calls in all.
- **Floodlights (`modules/floodlight.ts`, `tests/floodlight.test.ts`):** after dark the ground and the boxes lie in pools of light under the masts.
  `floodMapOf(mastSpots)` works out once per scenario how bright every 4 m cell is; the concrete, asphalt and box materials
  read that map once (`patchFloodlight`, no draw call), scaled by `floodGlow`. Cranes, shuttles and ships are lit by the
  sun light, which at night stands for all lamps together (`NIGHT_LAMPS`, warm, from high above). Land outside the terminal goes
  dark: `unlitAtNight` on the trees. Land that runs out from under the masts into the dark (grass,
  country, the backdrop's plain and GLB materials with the port road, the truck park of the facade material) is lit where
  a lamp reaches it (`patchLandAtNight`, `landAtNight`).
- **Daylight on entry (#171, #192):** every run launch sets `store.lockDaylight = true` (`launch` in
  `store/twinStore.ts`), for fixtures and presets alike; Reset turns it back on. The top-bar Daylight toggle changes it
  for that run only. Presets start at 08:00 local (`clockStart(8 * 3600)`; the setup dialog's default is Monday 08:00);
  fixtures keep 06:00, so goldens are unchanged.
- **Lights that move (`modules/workLights.ts`, `tests/work-lights.test.ts`):** `QuayStrip` is a strip of texels along the quay: light under
  each STS portal, under each lowered boom, and where a ship lies. `lampHere` adds it to the floodlight map (`LAMP_GLSL`), so
  the quay and the ship's boxes light up where a crane works. `Headlights` lays a pool of light before each truck and at both
  ends of each SHC, in one additive draw call. The sea mirrors masts and working cranes from the same maps
  (`water.ts#lampsMirrored`); a ship alongside hides the masts behind her. All of it only after dark.
- Not done: the sun is not seasonal.

## Colours and names of the machines (#594, #602)

`modules/machineLivery.ts`. The STS, ASC and SHC models are painted for TTI. Their colours are flat cells of one texture and their signs
rectangles of it, so `inLivery(model, machine, machineLiveryOf(config))` paints a copy of the texture once per terminal and page.
TTI gets the model as it is, London Gateway its own colours and name, every other terminal the models' colours with "CONTAINER TERMINAL".
A new terminal's livery is an entry there. After a change to the cells or signs in `tt_assets/{sts_atlas,asc,shc}.py`, change `CELLS` and
the sign rectangles with it. The hero shuttle carrier goes through the same function. Shuttle carriers may have orange sills
(`orangeSillGeometry`: the low faces read another cell).

## Backdrop and terminal scenery

- `terminals/looks.ts#loadScenery(config)` fetches the scenery of the config's terminal (`catalogue.ts#terminalOf`, read from `config.site`) when it is
  first needed, and the caller hands it to `SceneRenderer`; `sceneryNow` is null until it is here. The start screen fetches it ahead of Start. A
  scenario no terminal owns, or whose terminal has no scenery, gets `GENERIC_SCENERY` (coastline, headland, `fogFarM` 9 000 m). Generic modules never compare
  preset names (`tests/terminals.test.ts` fails if one names a preset-name constant).
- `buildBackdrop` adds a hinterland plane (unless the scenery has `ownLand`), then calls the scenery's `build(ctx)`. Parts are flat-shaded Lambert meshes
  that neither cast nor receive shadows (the channel's water receives them). `Backdrop.useModels` swaps the parts named in `modelParts` for GLB geometry
  once infrastructure has loaded (`atmosphere().scene.backdrop.models`).
- TTI (`terminals/tti-algeciras/scenery.ts#TTI_SCENERY`, `fogFarM` 24 000 so the Rock reads as haze): the Rock at true
  scale (`ROCK`: 5.2 km x 1.2 km x 426 m, centre 9.2 km east and 600 m south of the quay middle; the GLB
  `build_backdrop_rock` repeats the profile: change both together), the far coast, the 550 m North Quay (bare slab), and the
  four GLB surroundings `SURROUNDINGS` (#123): `shore`, `anchorage` (nine ships 1.5 km out and more), `tanks`, `landside`
  (Isla Verde road, rail, freight train). Each is one mesh, a stand-in until its GLB loads. The tanks show from landward views only.
- The rest of TTI's surroundings is built in code, once per page (`surroundings()` in `scenery.ts`), after the bay map and aerial:
  - `landscape.ts`: `hills`, one smooth height field (`landHeight`) with the beach and the coast that curves round the bay
    (`COAST`), town ground, hills and mountains. The bay is water: a ship at anchor may stand anywhere the height is below
    the sea (`tests/tti-landscape.test.ts` checks all nine). Keep the slope through the waterline even over more than one
    grid square and not flatter than about 0.04, or the shoreline turns into teeth from afar (depth precision).
  - `townscape.ts`: `town` (street blocks in 1.7 km chunks, so only those in view are drawn), `port` (sheds, truck park and its cars; the lorries
    on it are `parkedTrucks`),
    `fields` (scrub plots) and `trees` (`modules/trees.ts`: stone pines and broadleaf trees; twigs with a cut-out leaf picture within 260 m, a plain
    crown beyond, chosen per tree when the camera moves). Plots and sheds keep off the engine's roads (tested).
  - Buildings are painted boxes (`modules/meshPainter.ts`); `modules/facadeMaterial.ts` draws windows and cladding ribs in
    the shader and lights some windows after dark.
- Built ground (`TTI_GROUND`, #147): the shared apron stops at the North Quay (`apronNorthM`), then the 200 m sea channel at
  the sea's level with walls round it (`basinWalls`), then `northGround`; grey tarmac runs south.
- London Gateway (`terminals/london-gateway/scenery.ts`, `fogFarM` 16 000, #602), all built in code: `landscape.ts` (both banks of the
  Thames as one height field, mud, marsh), `estate.ts` (railway, the terminal's own buildings, trees; `patches` = bare plots, grass, the river
  bank, creeks), `logisticsPark.ts` (the 18 real sheds with DHL and UPS as themselves, roads, blue lampposts, car and truck parks),
  `eastSide.ts` (tanks, Coryton power station, pipe rack, both jetties) and `paint.ts` (ribbons and plots along a line).
  `coast.ts` (Coryton's point, Canvey Island behind its sea wall, and the towns on the downs as far as Southend: one mesh each for
  `canvey` and `downs`, a terrace of houses per gabled block because all of it is 1.5 to 14 km off; its places are in `coastData.ts`).
  Where everything else stands is `mapData.ts`: positions from OpenStreetMap, which must stay credited there, in the start screen's
  "assumed" list and in the README (Open Database License). To move a building, road or tank change its entry there (the oil jetty is measured in `eastSide.ts`); `tests/london-gateway.test.ts`
  fails when a building stands on a road, a bare plot or its neighbour, or a tree or parked car on one. No company names or logos are drawn.
  It brings a brown river (`waterTint`), the midday sun over the water (`sunOverWater`: the quay faces south) and stacked boxes in the
  gap between the two groups of blocks (`groundStore`). The railway is scenery: rails lie low because trucks cross them at height 0.
- Shared by both: `gridLines`, `rolling`, `landMesh` (`modules/backdropGeometry.ts`) and `parkedTruckAt` (`modules/parkedTrucks.ts`).
- Water, land and the far plane were enlarged for the scenery: water plane 40 000 x 12 000 m, camera far 14 000 m.

### Scenery road at the north land edge (#172, #192)

- The Isla Verde road (`landside` part, stand-in and `scenery-landside` GLB) stops at the north land edge,
  `TTI_ROAD_NORTH_END_X` (scene x = -70 m, the North Quay's water face) and runs inland to the south end. The engine's
  access road (`ls:AS` to `ls:AJ`, junction x = 43 m) and truck spawn are separate and unchanged.
- The stand-in boxes start at that line. The GLB's baked road runs further north, so `TerminalScenery.modelClipX`
  (TTI: `{ landside }`) cuts the loaded geometry in `useModels` (`clipGeometryToX` in `backdrop.ts`, using
  `modules/meshClip.ts#clipMeshToHalfSpace`, the same pure clip as the hatch opening). The loader cache's geometry is not touched.
- No asset is rebuilt: `build_scenery_landside` still bakes the full road, so no budget moves and the clip stays a no-op on a cut asset.
- `SURROUNDINGS.landside.y` is 0.16 m: the compressed GLB stores heights in steps of 0.37 m, which puts the road surface at
  -0.015 m in its own frame. After regenerating it, check that the road still lies above the apron.
- Proof: `tests/scenery-road.test.ts`, `tests/tti-road.test.ts`; screenshot command in [proving-changes.md](proving-changes.md).

## Sound

Every sound goes through the shared effects gain (`useAudioStore().sfxGain`: master volume times the effects level,
or 0 while muted; default unmuted at 40% master, 100% effects). Volume > Advanced sounds stores enabled samples per browser.
The Terminal mix enables all except the global landing cue, to avoid doubling the positional impact. Trucks only
selects idle and driving. Play previews one sample at the shared effects level while silencing the scene.

- **Cues** (`modules/cues.ts#CuePlanner`): `StsGrounded` / `StsLoaded` landed, `VesselArrived` / `VesselWorkComplete` (casting off) horn and wash
  (both again just before berthing, from `CuePlanner.arrivals`: `HORN_LEAD_S` 5 s of wall clock before the drawn hull is alongside, at any speed; `SceneModel.berthings`),
  (`VesselDeparted`, once it is out in the bay, shows `components/DepartureBanner.vue`, 3.5 s, click-through, shown regardless of mute),
  `ScenarioEnded` chime. Released when the display clock reaches them; long-past cues (a Run to jump) are dropped.
  Cues come from `delta.events`, capped at `EVENT_SUMMARY_CAP` 200 per batch (`worker/protocol.ts`), so flat-out runs
  drop most by design. `SoundPlayer` plays cues at base level x gain; at gain 0 no `Audio` object is created; a gain
  change retunes sounds still playing. `minGapMs`: landed 150 ms up to x10, 600 ms to x60, 2.5 s above; horns 3 s, 12 s above x60.
- **Positional** (#125, #129): kind renderers push `SoundSource`s into `KindFrame.sounds`; `ShotTracker`
  (`soundShots.ts`) adds one-shots from `SceneModel.shotsBetween(t0, t1)` (custody handoffs, truck leg ends), each kept
  `SHOT_MS` 300 ms of wall clock so it is heard at any speed; seeks, rewinds and a paused clock make none.
  `modules/soundMixer.ts#mixSources` (pure) returns at most `MAX_VOICES` 12 voices (loudest, ties by id); `diffVoices`
  gives start / stop / retune. `PositionalSound` (Web Audio, lazy, nothing created at gain 0) loops one buffer per voice
  through one master `GainNode`. The strongest audible rail warning repeats every three beacon flashes during travel.
  `GullCalls` (`soundShots.ts`) adds an occasional quiet gull every 5 to 10 minutes of wall clock at any speed.
  App switches: iOS can leave the audio context stuck or silent, so `PositionalSound.listen` makes a new one on the first
  tap or key after the page comes back. Desktop browsers do not reproduce the fault: check changes on an iPad or iPhone.
  To check it, approach a moving crane from beyond its range and listen through two repeats, then pause.
  A saved sample list can exclude newer sounds. Select Terminal mix for a full listening test.
  Hoists play one directional run up to six seconds and fade on stop. Release follows a simultaneous impact by 160 ms.

| `SOUND_PROFILES` entry | When | Ref / max distance (m) | Level | Loop |
|---|---|---|---|---|
| `ascWarning` | ASC rail travel | 36 / 180 | 0.32 | yes |
| `stsWarning` | STS rail travel | 48 / 250 | 0.4 | yes |
| `hoistUp` | Spreader · lift | 24 / 135 | 0.24 | no |
| `hoistDown` | Spreader · lower | 24 / 135 | 0.22 | no |
| `twistlock` | STS, ASC, SHC lock | 18 / 160 | 0.56 | no |
| `release` | STS, ASC, SHC unlock | 18 / 160 | 0.35 | no |
| `shipLanding` | STS set down | 28 / 250 | 0.72 | no |
| `landingThud` | ASC or SHC set down | 22 / 200 | 0.65 | no |
| `carrier` | SHC moving | 24 / 175 | 0.32 | yes |
| `vessel` | vessel alongside | 55 / 300 | 0.22 | yes |
| `reefer` | nearest yard reefer | 9 / 55 | 0.2 | yes |
| `reverseBeeper` | SHC, truck reversing | 12 / 130 | 0.26 | yes |
| `truckIdle` | visible trucks waiting | 30 / 220 | 0.42 | yes |
| `truckEngine` | visible trucks driving | 30 / 220 | 0.65 | yes |
| `airBrake` | truck drive leg ends | 16 / 100 | 0.38 | no |
| `harbourAmbience` | always (`HARBOUR_SOURCE`), not positional, counts toward 12 but never crowded out | all | 0.085 | yes |
| `gullCall` | an occasional gull (`GullCalls`), not positional | all | 0.18 | no |

Gain uses 3D camera distance d, with t = d / max. Below max it is level x (1 - 3t² + 2t³) / sqrt(1 + (d / ref)²), then zero.
Recordings and edits: [truck credits](../../../../public/credits/terminal-twin-trucks.txt) and
[soundscape credits](../../../../public/credits/terminal-twin-soundscape.txt). One-shots play from the start.
Loop offsets are staggered per source. The cue MP3s come from `available-media/sound-samples`.

**Sound on at entry (replaces the #171 entry mute).** `store.enterSim()` (from `TerminalTwin.vue` `onMounted`) turns the
shared sound on for the visit with `audio.holdSoundMuted(false)`, as Yardshift and Lock and Load do: it plays even after
the home page's default mute or a stored mute, and writes nothing to site storage. A mute the owner chooses inside ends
the hold and is stored. `store.leaveSim()` (`onBeforeUnmount`) releases the hold, so the stored choice decides again.
Proof: `tests/daylight-and-mute.test.ts`.

## Home card

`pnpm run tt:card` (`scripts/tt-menu-art.mjs --only home`) renders the home page cover, which is also the page's share
image: `TTI Algeciras, peak day` at 17:00 (seed 7), at High, without UI or vessel labels, to `assets/home-card.jpg`
(1200x630, `definition.ts` `cardImage`). The tile's text covers the bottom half, so the view keeps the ship and cranes
high with water below. Re-run and commit whenever visuals change. Do not edit sim source while it runs (Vite hot reload
kills the capture).

## Start screen pictures

`pnpm run tt:menu-art` (`scripts/tt-menu-art.mjs`) renders one view per preset at High, twice the size and scaled down,
without UI or vessel labels, into `assets/menu/` (`terminals/pictures.ts` maps presets to them). The menu text covers the
left third, so a view keeps its ship and cranes right of centre. Re-run and commit whenever visuals change.

## Benchmarks and dev API

- **Engine benchmark** (`pnpm run tt:bench`, `cli/benchmark.ts#runBenchmark`, local only): measures the engine, not the
  view. Exit 1 when any metric is over 20% worse than `perf/baseline.json` (`REGRESSION_THRESHOLD`); `--slow-ms n` is the
  self-test that trips it. Compare only on a like machine and load (check `load1`). Its findings: any code adding or
  deleting `state.yardSlots` entries must call `indexYardSlotAdded` / `indexYardSlotRemoved` (`engine/yardIndex.ts`);
  `engine/subsystems/landside.ts#eligiblePickups` still scans every yard slot per truck arrival. Options and numbers: [optimising/run-speed.md](optimising/run-speed.md).
- **Renderer**: the yard stress test (`?viewer=yard`) and the `__tt.perf()` procedure are in [optimising/frame-rate.md](optimising/frame-rate.md).
- `__tt.scene()`: counts, `containerLods {lod0, lod1, closeup, closeupFaces, culled}`, `heroEquipment` (#273), `stsLods`, `shcLods`, `ascLods`,
  `vesselLods`, `*Assets` (`placeholder` / `loaded`), `landside`, `infrastructure`, `gantryBeacons`, `render {calls, triangles}`, `frames`.
  `__tt.sceneState()`: the `sceneKey` and `rigKey` maps above, `liveries[id]` (atlas index, size, LOD, tint, centre).
  `__tt.atmosphere()`: `{ lockDaylight, soundGain, sound, positional: { voices }, banner, scene: { mode, daylight, shadows, masts, equipmentLights, backdrop } }`.

## Proof

| Area | Vitest | Smoke (`tests/browser/`) |
|---|---|---|
| Containers, close-ups | `container-closeup`, `exposed-faces`, `closeup-face-budget`, `container-markings` | `container-assets`, `container-closeup` |
| Quality, perf | `quality`, `fps-chip`, `perf-structures` | `terminal-twin-perf`, `terminal-twin-volume-fps`, `terminal-twin-fps-chip.prod` |
| STS, SHC, ASC, truck | `sts-asset`, `shc-asset`, `shc-pose`, `shc-fleet-number`, `asc-asset`, `asc-rig`, `truck-asset`, `truck-pose`, `spreader-mode` | `sts-asset`, `shc-model`, `asc-model`, `truck-model`, `spreader-spawn` |
| Hulls, hatches | `vessel-hulls`, `vessel-liveries`, `hatch-scene`, `hull-profile` | `vessel-hulls`, `terminal-twin-hatch` |
| Infrastructure, scenery | `infrastructure`, `backdrop`, `surroundings`, `scenery-road`, `tti-road`, `tti-landscape`, `terminals` | `infrastructure` |
| Atmosphere, sound | `atmosphere`, `cues`, `sound-player`, `sound-mixer`, `positional-sound`, `sound-synth`, `gantry-beacons`, `gantry-motion`, `sound-sources`, `sound-shot-tracker`, `daylight-and-mute` | `terminal-twin-atmosphere`, `advanced-sounds` |

Screenshots: `pnpm run screenshot --path /sim/terminal-twin ...` (commands in terminal-twin-AGENTS.md). Headless runs use
SwiftShader: only draw calls and triangles mean anything there, never fps.

## Gotchas

- GLTFLoader renames duplicate node names (`wheel_fl`, `wheel_fl_1`) and keeps the file name in `userData.name`: look nodes
  up by `userData.name` and animate every node of a name. Do not rename `@LODn`-stripped names in glTF tooling.
- Rig nodes are empties; the mesh is the `<name>_geo` child. Animating a mesh node directly gives a wrong pivot after meshopt.
- `loadContainerAssets()` (and every other loader) is one cached promise per page shared with the viewer: never dispose
  its materials, textures or geometries from a renderer. Per-entity material copies (SHC plates, STS numbers, truck
  liveries) are the rig's own and are freed by its `dispose()`.
- An instanced mesh spanning the scene must set `frustumCulled = false` and cull per instance itself, or it vanishes when its bounding sphere leaves the view.
- Async loads must check `isDisposed()` / `this.disposed` before touching the scene: a scenario reload disposes the old scene.
- `SceneModel.containerPose` returns shared objects for yard boxes: never mutate them.
- Changing `HULL_HATCH_GAP_M` / `HULL_COAMING_M` without the generator (or vice versa) leaves covers floating or holes misaligned.
- Changing `ROCK` without `build_backdrop_rock`, or `SURROUNDINGS` without `budgets.json` `groups`, fails `tests/surroundings.test.ts` or mismatches the GLB.
- Gate booms are static; the coast GLB is used for TTI only (generic presets keep the procedural coastline).
