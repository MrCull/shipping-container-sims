# Lock & Load, agent guide

Phone-first STS crane operator game (spec #402). Built in Yardshift's shape: a pure engine, a pure presentation
layer, a thin Three.js renderer and Vue HUD, a Pinia store as glue and a `window.__ll` dev hook. The behavioural
baseline is the prototype in `docs/prototypes/lock-and-load/`; its code is not this sim's code.

## Seams

- **Engine** (`modules/engine.ts`, types in `types/engine.ts`): `createShift(level, { seed, profile })` returns a
  `Shift` with `dispatch(action)`, `tick(dt)` (the caller injects the fixed step, `STEP_S` = 1/120 s), a read-only
  `state`, the `events` log, `onEvent(listener)` and `record` (seed, profile version, upgrades, input stream by step).
  Actions: `{ type: 'input', trolley, hoist }` (axes -1..1, hoist +1 is up), `{ type: 'lock' }` (locks or unlocks,
  whichever is legal; rejected with a code and message otherwise), `{ type: 'auto', target: 'travel' | 'approach' }`
  (the flick moves; `state.auto` holds the rope length it ends at; hoist input beyond `AUTO_CANCEL` 0.3 cancels it)
  and `{ type: 'pause', paused }` (`tick` then advances nothing, input is released, and input, lock and auto are
  rejected with `paused`). `autoRope`, `travelBottom` and `routeTop` are exported for guidance. No DOM, timers, Three.js or `Date.now` (a unit
  test greps for them).
- **Event vocabulary** (owned by LL1): `lock`, `unlock`, `landed` (speed, offset, seated), `contact`, `hardImpact`,
  `drag`, `perfect`, `moveComplete` (with `hotOnTime` for a hot box), `levelComplete`, `truckArrived` (a truck
  parks under the crane) and `truckLeft` (it starts to drive off, its box lifted clear).
- **Presentation** (`modules/presentation.ts`): `present(state, level, progress?)` gives the HUD strings (level badge,
  timer, medal target or split, objective, first-control hint, drop height, coins, streak chip, reward float) and the
  Lock/Unlock button, shown only when legal (`lockOption` in the engine); `presentResults` the results screen (LL7,
  below). Every player-facing string is in `modules/strings.ts`.
- **Geometry** (`modules/geometry.ts`): world constants in metres shared by the engine and the renderer (x across
  the quay, + waterside; y up; z along the quay). Bay 14 rows by index: `ROW_LABELS` 06, 04, 02, 01, 03, 05; deck
  tiers 82 and up.
- **Controls** (`modules/controls.ts`, presentation layer, pure): `joystickAxes` (scheme A), `sliderAxis` (scheme
  B), `deadZone` (0.14 joystick, 0.12 sliders), `createFlick` (released within 280 ms, pushed past 0.7, joystick
  under 0.55 sideways; a cancelled press never flicks) and `createKeyboard` (arrows or WASD, double tap of up within
  300 ms or E for travel height, Q approach, Space, Enter or L lock, P or Escape pause; after a double tap the held up
  key stops hoisting until released). Components pass pointer positions and event time stamps in.
- **Renderer** (`modules/craneScene.ts`): `createCraneScene(canvas, loadKind, startBay)` builds the stylised crane,
  feeder, quay and yard (container canvas atlas, one draw call per box) and `frame(state, target, dt, mode)` draws
  the views (below) and returns the `ViewLayout`. It owns no rules. `dispose()` (every level change rebuilds the
  scene) frees everything through `disposeObjects(roots, extra)`: each geometry, material and material texture under
  the scene and the blit scene, plus the cached box materials, once (`craneScene.test.ts`, headless). A new material
  needs no bookkeeping as long as it is attached to the scene or passed in `extra`.
- **Views** (`modules/viewLayout.ts`, pure, tested in `viewLayout.test.ts`): view modes, layout, camera aims and
  quality tiers as plain numbers; the renderer only applies them. See **Views and layout contract**.
- **Store** (`store/lockAndLoadStore.ts`): sums the keyboard and the touch scheme (`scheme`: `joystick` is A,
  `sliders` is B) into axis input, `autoMove`, `setPaused` (releases every control and resets the frame clock, so
  resume runs no burst), `onBlur` (window blur or hidden tab: release, and pause a running level), fixed steps from
  the frame clock (`MAX_FRAME_MS` clamps a long frame), `view` from `present`, and `viewMode` (`setViewMode`,
  `cycleViewMode`; the V key and the View button cycle it). Input mapping never reads `viewMode` (a store test
  checks left, right, up and down in every mode). `settings` and `setSettings(change)` (LL11, below): `scheme`
  and `guidance` read the saved settings; `viewMode` opens on the saved default camera.
- **HUD** (`LockAndLoad.vue`, `components/ui/CraneJoystick.vue`, `components/ui/CraneSliders.vue`): the View and
  pause buttons top right, the pause card (Resume, Restart level, Levels, Settings), the swing hint, the auto move
  label, and Next level on the result card. The scene is rebuilt when the level changes.
- **Dev hook** (`dev/devApi.ts`, dev and smoke builds only): `__ll.crane()` (live crane state, including
  `trolleyInput`, `hoistInput`, `paused`, `auto`, `truck` phase and `hotLeft`), `__ll.lastResult()`,
  `__ll.loadLevel(n)`, `__ll.watchExpert(n)` (the expert drives, LL12), `__ll.touch(trolley, hoist)` (the touch axes), `__ll.score()`, `__ll.save()` (LL7) and
  `__ll.settings(change?)` (LL11: applies a partial change as the settings card does, returns the settings).

## Scoring, results and saves (LL7, #409)

- **Score** (`modules/scoring.ts`, engine layer, pure, `scoring.test.ts`): `scoreEvent(score, event, levelTime)` folds
  each event into `state.score` (`ScoreState`); the engine calls it in `emit`, so the score replays with the run.
  +10 a move (`moveComplete`); a clean move (`clean`) adds 1 to `cleanStreak` and pays 2 x it; `perfect` pays 15 x
  its `chain` (`perfectChain`); a reefer with a clean move whose last `landed` speed is under 0.55 m/s +50; a clean
  `hazard` +50 (any move: the kind comes from the event, so LL4's discharge pays it too); `hotOnTime` +80; `contact`
  and `drag` -5, `hardImpact` -20, each breaking the streak and chain at once. A move that is not Perfect breaks the
  chain. `splits` holds the level time at each move; `lastAwards` and `awardAt` the latest paying event's awards
  (a Perfect and its move fire in one step and stay together). `medalPayout(prev, medal)`: first medals are worth
  20, 50, 120 and 250; an improvement pays the difference, the same or a lower medal nothing.
- **Medals** (`medalFor` in the engine): the timer starts on the first input; Gold and Master need no contact (drags
  count); any hard impact caps at Bronze. No move retry: `store.restartLevel()` only.
- **HUD** (`present(state, level, { best, coins })`): `medalTarget` is `Target · Gold 0:04.5` before the first box
  (Gold on a first try, else the medal above the best, Silver at least) and `Box 2 · 0:31.4` after each box, with
  `splitDelta` (`−0.9` good, `+1.2` bad) against the best's split for that box; `cleanStreak` and `perfectChain`
  as numbers; `streakChip` `Perfect ×N` from a chain of 2, else `Clean ×N` from a streak of 2; `coins` (the wallet
  plus the run's net coins, never below 0) and `awardFloat` for `FLOAT_S` 1.2 s after each award.
  `components/ui/RewardFloats.vue` floats the lines from the box (`SceneLayout.boxAt`), a ring on a Perfect, and
  flies coins to the counter; pointer events pass through, so input is never blocked.
- **Results** (`presentResults(result, score, settlement, level, demo)`, `components/ui/ResultsPanel.vue`): medal
  (SVG, 1 to 4 stars), time, PB delta (`First run`, `New PB · −0.4 s`, `PB 0:04.0 · +0.2 s`), next medal line
  (`Next: Master 0:03.5, no contact`, or `Master. That is as good as it gets.`), Boxes, Perfect, Contacts, Best
  streak, the coin rows that earned something (Moves, Clean streak, Perfect landings, Box bonuses, Claims, First
  <medal>) and the total; Restart and Next level.
- **Saves** (`modules/saves.ts`, pure, storage injected, `saves.test.ts`): key `lock-and-load-save`, `SAVE_VERSION`
  1, `{ version, coins, levels: { [n]: { time, medal, splits, profileVersion, upgrades, assisted } }, settings }`
  (`settings` and `assisted` from LL11; a save without them reads the defaults and false). `migrateSave`: the
  current version is validated field by field; an older version keeps its coins and drops its bests; junk or a newer
  version resets. `settleLevel` keeps the best time (with its splits, profile version and upgrades) and the best
  medal separately and pays `medalPayout`. `exportSave` / `importSave` (JSON text; the settings card's Export save
  and Import save make it a file; an import also carries the settings). The store banks the run's coins at the finish, or when an unfinished started run is
  left (`leaveRun`: restart, another level, the level select, or the menu via `store.leave()` on unmount; once per
  run); `demo` (LL8 sets it) saves and pays nothing.
- **Analytics** (`trackEvent` from `src/utils/analytics.ts`, in the store): `lock_and_load_level_start` (level,
  demo) on every level load, `lock_and_load_level_complete` (level, medal, time, contacts, perfects, demo),
  `lock_and_load_level_restart` (level, `replay` true when the level was finished: a voluntary replay) and
  `lock_and_load_level_fail` (level, `reason: 'abandon'`, `to`: `levels`, `menu`, `restart` or `level`, time,
  contacts, hard_impacts). There is no fail screen (story 12), so the fail event is a started, unfinished run left
  behind, sent once per run by `leaveRun`; a demo or a run with no input yet sends none.
- Screenshot: `docs/prototypes/409/results.png`.

## Level select and onboarding (LL9, #411)

- **Routing** (`modules/levelSelect.ts`, presentation, pure): `startScreen(visitedBefore, save)` is `play` (straight
  into level 1, no menu) on the first visit and `select` on every later one (or when the save has a finished level).
  The visit mark is its own storage key, `VISIT_KEY` `lock-and-load-visited`, outside the save (export and import
  never carry it). `store.enter()` (called by `LockAndLoad.vue` on setup) reads and sets it; `store.screen` is
  `play` or `select`; `loadLevel` always switches to `play`, so `__ll.loadLevel(n)` and the smoke tests still land
  in a level. On `select` the keys do nothing (`keyDown` returns false).
- **Level select** (`presentLevelSelect(save)`, `components/LevelSelect.vue`): chapter 1 "First Shift" as the ship
  from above (bow at the top, an HTML/CSS hull, not the 3D scene), one bay per level, level 1 first, `COMING_SOON`
  levels 5 Far Side and 6 First Departure shown locked. A level unlocks on any medal (Bronze or better) of the one
  before (`isUnlocked`); a finished bay shows `finalBay(level)` (its start profile plus the loaded boxes, minus the
  discharged ones) as coloured boxes and the best medal as 1 to 4 stars; the others show empty hatches. `next` (the
  first unlocked unfinished level, else the last playable) is highlighted (`highlight`, a glowing outline and a
  green Play chip). Coins from the save. The Settings button opens the settings card (LL11). Reached from the pause card's
  Levels button and the results card's Levels button (`store.showLevelSelect()`, which banks an unfinished run's
  coins and pauses it). Screenshot: `docs/prototypes/411/level-select.png`.
- **Onboarding** (`modules/onboarding.ts`, presentation, pure; `components/ui/ThumbHint.vue`): `LEVEL_CONTROLS`
  (level 1 hoist, then Unlock; level 2 trolley, then the travel flick; level 3 Lock). `learn(learned, state)` adds
  what the live state shows done (hoist or trolley input, `auto.target` travel, a lock or unlock under way); the
  store folds it in every frame and after Lock, and resets it on each level load. `thumbHint(level, state, learned)`
  is the first control not yet done (Lock's or Unlock's only while that button shows), null while paused or done. The component animates a thumb
  (drag down, push sideways, flick up, tap) with one short line, pointer events passing through; while it shows, the
  older text `hint` pill is hidden.

## Views and layout contract (LL5, #407)

- **Modes:** `split` (default), then `side`, `close`, `cab` as single full-screen views (`VIEW_MODES`). Nothing
  switches by itself. Switching between single views blends the camera over `BLEND_S` (0.45 s, ease in-out); to
  or from split cuts. Left and right always move the trolley and up and down always hoist, in every mode.
- **Split:** landscape side left, cab right; portrait side on top, cab below. The side share eases (0.05 of the gap
  per 60 Hz frame) to `splitRatioTarget(loadX - targetX, landscape)`: 0.62 travelling, 0.50 within 3 m of the target
  across the quay (portrait 0.56 to 0.50), linear from 13 m to 3 m. The panes sit `SPLIT_GUTTER` (10 px) apart and
  nothing is drawn in the gap (#402: on a desktop the two views read as one picture). `LockAndLoad.vue` paints it:
  `.split-gutter` fills the strip in `--ll-gutter` navy, and `.side-frame` and the split `.cab-panel` frame each pane
  (rounded `--ll-pane-radius` corners, a navy spread of `--ll-gutter-half`). The cab pane is a monitor: a steel
  bezel (`--ll-monitor-edge`) and an inset vignette (`--ll-vignette`). In landscape split the centred HUD (timer
  column, hints, toast) centres on the side pane through `--ll-side-cx` (at least 300 px, or half the width, from
  the left), so nothing straddles the gutter. The rejection toast (`store.toast`) drops "Not seated" while the
  objective already says it. Before and after: `docs/prototypes/402/split-view-desktop.png`.
- **Cab camera:** rides at the trolley (`BOOM_Y - 2.1`), looks straight down, centred midway between the trolley
  and the box (`cabCentreX`, eased 0.12 per frame). Zoom `cabZoomTarget(dx, height above landing surface)`: 0 above
  8 m or more than 5 m off target, 1 on the surface; full zoom narrows the field of view by 38% (`cabFov`: 33
  degrees landscape, 60 portrait). The cab body meshes are hidden in the cab pass only. The split's cab pass has
  its own camera; the full-screen cab view uses the primary one so it can blend.
- **Side cameras:** long lens from the near side (`splitSide` 15 degrees span 40 m, `side` span 56 m, `close`
  oblique 24 degrees). Focus follows the box gently (`focusX`, `focusY`). Near-side steel (legs and portal beams at
  z > 0) is faded in side passes, opaque in the cab pass.
- **Layout contract (LL6 puts the alignment bar and height gauge here):** every `frame` returns `ViewLayout`
  `{ mode, landscape, passes, cabPanel }`, rectangles in CSS pixels from the top-left of the canvas. `cabPanel` is the
  cab pass in split, the full canvas in single views. `LockAndLoad.vue` mirrors it in the absolutely positioned
  `.cab-panel` element (`data-testid="ll-cab-panel"`, `pointer-events: none`, updated only when a rectangle
  changes): put cab HUD widgets inside that element, positioned relative to it.
- **Quality tiers** (`QUALITY_TIERS`, `createQualityGovernor`): the shadow map updates once per frame
  (`shadowMap.autoUpdate = false`) and both passes share it. After a 1 s warm-up, frame rate is counted in 1 s
  windows; two windows below `MIN_FPS` (45) in a row step one tier down: tier 1 drops shadows (`sun.castShadow`),
  tier 2 also renders the cab pass at half resolution into a render target drawn into its viewport. A frame over
  0.5 s (hidden tab) is ignored. It never steps back up. Headless smoke and screenshot runs (software WebGL) reach
  tier 2 within about 5 s.

## Destination guidance (LL6, #408)

White with dark outlines, never a container colour. Pure logic in `modules/guidance.ts` (`guidance.test.ts`); the
store's `guide` computed bundles it per frame, thinned by `guidanceItems(setting, level)`.

- **3D** (`craneScene.ts`, `frame(..., guides: SceneGuides)`): ghost box (translucent white, white bars over dark
  bars) where the box will sit while carrying (ship cell or truck chassis); a pick frame round the box to lift while
  empty; four corner posts fading upwards and a bobbing white arrow with a dark back-face shell (side passes only);
  the dark footprint under the load on `surfaceBelow(state, loadX)`; the settle marker (white diamond ring) at
  `settleMarker` under the trolley; the dashed travel line at `travelLineY` (`travelBottom`, side passes only, not on
  hoist-only levels). `frame` also returns `nudgeAt` (one point per pass, beside the box) and `edgeAt` (the primary
  pass's `edgePointer` when the target is off screen, 34 px margin).
- **HUD:** `components/ui/BayPlan.vue` draws `bayPlan` top left under the coin pill (`Bay 14`, ` · pick-up on
  truck` while empty for a truck job, real row labels, target cell dashed, `Row .. · Tier ..`, marker over the row
  the load is above, green within ±25 cm; while carrying a discharged box the target is the truck, so none). In the
  `.cab-panel`: the alignment bar (`alignerView`, within 2.6 m across and 7 m above the target, hidden while the
  twistlocks turn) and, in split and cab modes, the height gauge (`heightGauge`, 0 to 14 m). Bar scale
  `alignerPos(d) = 50 ± sqrt(min(1, |d| / 1.5)) * 50` %, seat band ±25 cm (`ALIGNER_SEAT_BAND`), Perfect band
  ±5 cm. Messages, first match: `Seated, Lock|Unlock`; resting off the slot `Lift ▲ a little, then trolley ◀|▶ X m`
  (◇ hidden); trolley more than 0.25 m off `◀ Trolley left X m` / `Trolley right ▶ X m`; box and trolley more than
  0.12 m apart `Hold, let the swing settle`; else `▼ Lower now`. Nudge arrows (`nudgeDir`) below 2.5 m when the
  trolley is off by more than 0.25 m, or resting off the slot. Edge pointer label `Slot` (carrying) or `Box`.
- **Amount:** chapter = `ceil(level / 6)`. Full in chapter 1: everything; Full later: aligner, settle marker, edge
  pointer (no nudges, no travel line); Light: settle marker and edge pointer; Off: none of these. The ghost, pick
  frame, posts, arrow, footprint, bay plan and gauge always show. The setting (`store.guidance`) is the settings
  card's Guidance row, saved with the other settings (`cycleGuidance` steps it, for tests).

## Audio, music and haptics (LL10, #412)

- **Cues** (`modules/audioCues.ts`, pure, `audioCues.test.ts`): `cuesFor(event, rand)` maps each engine event to
  cues of tone and sample layers (relative gains): lock and unlock the twistlock clunk (sample, clank, hydraulic
  hiss; unlock pitched up), `landed` the thud scaled by `strength(speed)` (speed over `HARD_LOADED`; none below
  0.05 m/s), `contact` a knock and `hardImpact` a crash (#402), both `crashLayers`: a low sine thump, the thud
  sample pitched down, a noise burst whose low-pass opens with strength and a four-partial steel ring, all under
  0.8 s; a contact scales by `strength(speed) * 0.8` (light: mostly thump), a hard impact by `impactStrength`
  (0.75 at `HARD_LOADED`, 1 at twice it) and adds a short rattle, `drag` a scrape,
  `perfect` the chime (root up two semitones per chain link, capped at 7), `moveComplete` coins (one more when
  clean), `levelComplete` the ship's horn and a fanfare of 3 to 6 notes by medal, `truckArrived` a brake hiss,
  `truckLeft` a rumble. Samples get random pitch (+-6%) and level (+-10%) from the injected `rand`. No cue sums over
  1.5. `hapticFor(event, enabled)`: taps on lock, unlock, contact, hard impact (longest) and Perfect; null when the
  setting is off (`LockAndLoad.vue` passes `haptics: () => store.settings.haptics`; `HAPTICS_DEFAULT` true is the
  fallback without it).
- **Motor:** `motorTargets(state)`: sawtooth motor pitch, filter and level and the triangle hoist whine follow
  trolley and hoist speed (over `ARCADE_V1`'s top speeds); a load lowers the pitch 6 Hz and raises the level 25%;
  both fall silent while `state.paused` (LL2's pause holds the speeds).
- **Music:** a synthesised 112 bpm four-bar loop (`musicStep`, `MUSIC_LOOP_STEPS` 64 sixteenths) in three layers:
  bass, kick and hats; arpeggio; lead. `musicLayerTargets(streak)` is `[1, streak >= 2, streak >= 4]`, faded with a
  `MUSIC_FADE_S` time constant both ways. The streak is LL7's clean streak: `LockAndLoad.vue` passes
  `cleanStreak: () => store.view.cleanStreak` to `useLockAndLoadAudio` (without it the player reads
  `FIXED_CLEAN_STREAK`, 0, so only the base plays).
- **Player** (`composables/useLockAndLoadAudio.ts`, mounted by `LockAndLoad.vue` with the store): an sfx bus and a
  music bus, each a `GainNode` kept at `followMasterGain(..., 1, 'sfx')` and `followMasterGain(..., MUSIC_GAIN,
  'music')` through a `{ volume }` adapter, so the sliders and mute act live. The context starts on the first
  `pointerdown`, `touchend` or `keydown` (with the iOS silent-buffer unlock); a hidden tab suspends it. Events come
  from `store.onShiftEvent` (every shift's events across level loads); the motor updates on each `version` bump.
  Entering the sim unmutes for the visit (`holdSoundMuted(false)`), as Yardshift does. A test greps the player for
  `new Audio(` and `.volume =` (none allowed) and both `followMasterGain` channels.
- **Files:** `assets/audio/README.md` lists each sample with its source and licence (three WAVs from this repo's
  own synthesiser via Terminal Twin; nothing from `available-media/`, which records no licence, so the crash is
  synthesised rather than a sample from there).

## Settings and phone layout (LL11, #413)

- **Settings** (`modules/settings.ts`, presentation, pure, `settings.test.ts`): `Settings` is `scheme` (joystick A,
  sliders B), `handed` (`right` default, `left`), `haptics`, `steadyHands`, `guidance` and `camera` (the default
  view mode). They live in the save (`SaveData.settings`), so storage, export and import carry them; `cleanSettings`
  keeps each valid field and defaults the rest; `updateSettings(save, change)` changes some. The store's
  `setSettings` saves at once; a new camera switches the view now.
- **Settings card** (`components/ui/SettingsCard.vue`, `data-testid="ll-settings"`): one segmented row per
  setting, the shared `AudioControls` (inline) and Export save / Import save. Opened from the pause card's Settings
  button and the level select's Settings button. The pause card's secondary row (`.extra-row`) has room for more
  buttons (LL8's expert demo).
- **Handedness:** `controlPlacement(handed)` gives the side of the joystick pad and of each slider; left-handed
  mirrors them all (`CraneJoystick` `side`, `CraneSliders` `trolley-side` / `hoist-side`). The bay plan stays top
  left in both: on the right it would cover the cab view's height gauge.
- **Steady hands** (accessibility assist): damps the load's swing, not the crane. `steadyProfile(on)` is `ARCADE_V1`,
  or with the assist the same profile with `damping` times `STEADY_HANDS_DAMPING` (3): same speeds and accelerations,
  the swing settles about three times faster. The store builds each run's shift with it at level load (a change
  mid-run applies from the next load or restart) and saves that run's best `assisted: true` (a faster unassisted run
  clears it); the medal reference times (L1 to L4, L5 autopilot) stay on the stock profile. `presentResults(...).assisted` shows an `Assisted` chip on the results card.
- **Phone layout** (`LockAndLoad.vue` styles): top-left, top-right, the Lock button and the controls keep clear of
  `env(safe-area-inset-*)` (non-zero only once the page's viewport meta has `viewport-fit=cover`, which is
  app-wide and not set yet); `.ll-root` has `touch-action: none` and `overscroll-behavior: none`, so the game area
  never scrolls or zooms (the settings card scrolls with `pan-y`). Width 520 px or less: the level name and the
  word View drop out, coins sit beside the level badge, the timer column moves under the top row and the bay plan
  to 200 px. Height 460 px or less: the bay plan scales to 0.78 at 84 px and the hoist slider to 45 % height, so
  they clear the controls. Landscape split: the cab chip sits 60 px down, under the top-right buttons. The drop
  label (`↓ m`) shows only in side and close views; split and cab have the height gauge.
- **Cover:** `assets/cover.png` (the `cardImage`) is an in-engine 1280 x 720 capture of the split view on level 1,
  scaled to 640 x 360 (`pnpm run screenshot --path /sim/lock-and-load --eval "__ll.loadLevel(1)"`). Phone captures:
  `docs/prototypes/413/`.

## Handling profile

`ARCADE_V1` (version 1): game gravity 24, damping 0.32, coupling 0.6, trolley 7 m/s at 5 m/s2, hoist 3.4 m/s
loaded and 4.6 m/s empty at 6 m/s2. Seating within 0.25 m, Perfect within 0.05 m below 0.6 m/s, hard impact above
2.4 m/s loaded (3.6 empty), resting contact detected within 0.02 m and clamped only when penetrating, twistlocks
0.35 s. Medals: a hard impact caps at Bronze; Gold and Master need no contact.

Contacts and rests (LL2): side contacts against stacks and the hull are near-inelastic (no rebound below 0.5 m/s, at
most 15 % above) and cost a claim (`contact`) or, above 2.4 m/s loaded or 3.6 m/s empty, a `hardImpact`. A box
resting on a stack or the deck is held where it landed (the swing is pinned to the rest x): within `EDGE_REST` 1 m
of its cell it stays on the cones, unseated beyond 0.25 m; beyond 1 m it slides off at `SLIDE_SPEED` 0.3 m/s. A
trolley more than `DRAG_DIST` 1.3 m from a resting box drags it at 0.8 m/s and emits `drag` once per landing (a new
landing only after the box is lifted `LIFT_CLEAR` 0.3 m clear). With a taut rope the box lifts off as the trolley
moves away, so a drag needs slack rope (the hoist still paying out). Travel height: the underside clears the highest
stack by 2.4 m with a rope of 10 m or shorter (flick up only ever lifts); approach height: 1.8 m above the target cell.
The one-time swing hint fires (`state.swingHintAt`) when a load on a rope over 12 m swings more than 1.3 m sideways;
`present` shows it for 2.8 s.

## Level data model (LL3, #405; LL4, LL7, LL8 and LL9 build on it)

- **`LevelData`** (`types/engine.ts`): `n`, `name`, `hoistOnly`, `bay` (the start profile: stack height per row
  index), `jobs` (ordered; `state.jobIndex` is the current one) and `medals` (Master, Gold, Silver seconds), plus `reference` (B, LL8).
- **`Job`**: `from` (`attached`: hangs from the spreader at `start`; `truck`: a truck brings it; `deck`: discharge,
  the box at `tier` of row `target`), `kind` (`std`, `reefer`, `hazard`, `hot`), `target` (row index of the target
  cell, its tier the stack height when the box lands; for `deck` the row the box is lifted from), `hot` (a hot box's
  timer in s, default 20), `tier` (`deck` only: tier index of the box, 0 is tier 82; default the top).
- **Numbering:** bay 14; rows by index 0..5 are `ROW_LABELS` 06 04 02 01 03 05 (landside to waterside); deck tiers 82
  and up (`tierLabel(h)` is the tier a box landing on a stack of `h` gets). `cellLabel(row, tier)` in the presentation
  gives both labels for any cell.
- **Stow sequence:** `STOW_ORDER` [3, 2, 4, 1, 5, 0] (rows 01, 02, 03, 04, 05, 06, alternating either side of the
  centreline), tier by tier: `stowCell(k)` is the k-th cell, `bayFrom(n)` the bay with the first n cells loaded. A
  unit test checks every level's start bay is `bayFrom(n)` and its loading jobs target the next cells in the
  sequence. Discharge runs the sequence in reverse: `dischargeJob(n, i, kind)` is the i-th box off a bay of n cells
  (a test checks each discharge job's box is the top of its row when its turn comes).
- **Trucks** (`state.truck`: `phase` none, arrive, parked, leave, gone; `z` along the quay, 0 under the crane; `box`):
  one lane at `TRUCK_X`. A level with truck jobs and a truck job first starts with that truck parked and the empty
  spreader 3.2 m above its box. Once the box locked off a parked truck is lifted `TRUCK_CLEAR` (1.5 m) above the
  chassis, the truck leaves (`truckLeft`, 15 m/s to z -95); when it is gone, the next truck job's truck arrives from
  z 95 at 20 m/s and parks (`truckArrived`), about 11 s after the lift-off. A parked truck is a landing surface: its
  box (lock seats within 0.25 m of `TRUCK_X`), or the empty chassis (`CHASSIS_TOP`), with `rest.kind` `truck`.
- **Discharge (LL4, #406):** a level whose first job is `deck` starts with an empty truck parked and the empty
  spreader 3.2 m above the first box. Lock on the deck box only once it is the top of its row (top tier first;
  otherwise lock is rejected `not-top`); carry it to the lane; unlock only seated on the empty chassis of the parked
  truck (`unlock` event `row` null). The truck leaves with the box once the empty spreader is lifted `TRUCK_CLEAR`
  above the box (or at once when the level is done); then the next job's truck arrives: a `truck` job's with its box,
  a `deck` job's empty. `guideTarget` while carrying a `deck` job's box is the empty chassis (surface
  `CHASSIS_TOP`), null while the lane is empty. A hazardous box is `kind: 'hazard'`; `moveComplete.clean` (no
  contact from lock to unlock) is what LL7 pays its bonus on.
- **Lock:** legal only on the current job's box with the empty spreader seated (truck job: the parked truck's box;
  deck job: the top of row `target`). The twistlocks take 0.35 s, during which the trolley and hoist are held still
  (speeds zeroed, auto cancelled). Unlock only in the target cell. `guideTarget(state, level)` (engine) is where the
  player is heading (the cell while carrying, the truck box while empty); the approach flick and the renderer use it.
- **Hot box:** `state.hotLeft` is set on lock and runs down only while it is carried (a pause stops it);
  `moveComplete.hotOnTime` reports it, LL7 pays the bonus. `present().hotTimer` (`Hot box · 12.3 s`, `low` under 6 s,
  `Hot bonus missed` at 0) is drawn above the box at `SceneLayout.boxAt` (`frame` returns it).
- **Bay-plan cells:** `moveCells(state, level)` (engine, shared by presentation and guidance; `cellLabel` is in `geometry.ts`) is the current move's `{ from, to }`, each a cell's
  real labels or `'truck'` (loading: truck to cell; discharge: deck cell to truck).
- **Objectives** (discharge): `Lower the spreader onto Row .. · Tier ..`, `Seated: lock on`, `Locking`, `Lower onto
  the waiting truck` (or `Truck on its way · hold the box clear of the lane`), `Seated. Unlock to release the box`,
  `Lift clear` (empty, still on the truck box).
- **Objectives** (pick-up levels): `Lower the spreader onto the box`, `Seated: lock on`, `Locking`, `Lift clear`
  (box under 1.5 m above the chassis near the lane), `Lower onto Row .. · Tier ..`, `Seated. Unlock to release the
  box`, and `Next truck on its way · move back over the lane` while the lane is empty.

## Levels

`modules/levels.ts`. L1 First Touch: the reefer hangs 6.5 m over Row 03 Tier 82, hoist only. L2 Across the Quay: a
standard box hangs 3 m over the truck lane (`TRUCK_X` -15, chassis top 1.35 m), three cells loaded, target the
fourth in the stow order (Row 04 Tier 82). L3 Pick It Up: four cells loaded, two truck boxes (a standard box to Row
05 Tier 82, then a hot box, 22 s, to Row 06 Tier 82); `engine.trucks.test.ts` plays it, relanding when not seated.
L4 Coming Ashore: `bayFrom(8)`, two boxes discharged in reverse stow order (Row 02 Tier 84, then a hazardous box
from Row 01 Tier 84) onto trucks; `engine.discharge.test.ts` plays it. The renderer draws a non-standard deck box of
a discharge job in its kind's look (`createCraneScene`'s `deckKinds`).
L5 Bay of Twenties (LL12, #414, redesigned after the owner's play): a bay of 20s. `bayFrom(4)` with
`twentiesFrom(4)` (every loaded cell holds a fore and an aft 20 ft box), four 20 ft truck boxes: Row 05 Tier 82 fore,
a reefer to its aft half, then Row 06 Tier 82 fore and aft. No 20 ft row sits beside a 40 ft row (the owner: rare on
a real ship), so the level has no 40 ft move. It replaced the coming-soon "Far Side" bay in `COMING_SOON` (level 6
stays coming soon).

### 20 ft boxes and the telescoping spreader (LL12, #414)

- **Data:** `Job.size` 20 (absent is 40) and `Job.end` `fore` or `aft` (loading jobs only; no 20 ft discharge yet).
  `Box` (`load`, `truck.box`) carries `size: 20`. `state.twenties` lists the 20 ft boxes on deck (`{ row, tier,
  end }`), each also counted in `state.bay` (a tier holding one 20 ft box counts as a tier); `LevelData.twenties`
  seeds it.
- **Rules** (engine, pure): `landingTier(state, row, size, end)` is the tier a box lands on (a 20 ft box beside a
  single 20 ft box at the other end shares its tier; the collision rects skip that box for it).
  `supportedAt(state, row, tier, size, end)`: a 20 ft box needs the deck or a 20 ft box at its end below (a 20 ft
  position); a 40 ft box can't land on a single 20 ft box (a pair is fine). An unsupported rest is not seated, and
  unlock is rejected `not-supported`.
- **Spreader:** `state.spreader` `{ length, telescope }` starts at 40 (an `attached` first job: that job's size). While
  empty it telescopes itself to the current job's box length (`TELESCOPE_TIME` 1.2 s, so it is done before the
  pick). Lock on a truck box needs `length` equal to the box size and no telescope running (`lockOption` null;
  `dispatch` rejects `spreader`). Levels with only 40 ft boxes never telescope, so L1 to L4 B are unchanged.
- **Guidance:** `guideTarget` returns `z` (the cell end along the quay, `END_Z` from the bay centre, aft +z) for a
  carried 20 ft box. `bayPlan` puts `end` on the target and `twenties` on each row; `BayPlan.vue` draws them as half
  cells (fore left, aft right), and the head reads `Row 05 · Tier 82 · 20 ft aft`. A 20 ft move names the odd bay
  of its half (40 ft bay 14 is 20 ft bays 13 fore and 15 aft, `S.bay20`): the bay plan title (`Bay 15`, `Bay 13 ·
  pick-up on truck`) and the objective (`Lower onto Bay 15 · Row 05 · Tier 82`). `surfaceBelow(state, x, end)`
  (settle marker, footprint) skips a tier holding only a 20 ft box at the other end; the footprint, pick frame
  (a 20 ft truck box) and corner posts use the 20 ft length at the cell's end.
- **Resting box against neighbours:** a box resting off-cell that slides (`EDGE_REST`) or is dragged by the trolley
  (`DRAG_DIST`) stops against any stack or truck box beside it (`clearOfStacks`, the same `rects()` the collision
  uses). Before, the rest code moved it without that check, so a box on the deck, the stick held a little down
  while trolleying towards a neighbour, slid into the neighbour's box (owner's L5 report, any size;
  `engine.twenty.test.ts`).
- **Renderer:** `spreaderHalfLength` eases the end beams in and out while it telescopes (side beams stretch); 20 ft
  boxes are drawn half length (`BOX_L_20` 6.06 m) at their end; while a 20 ft box is carried the whole crane
  gantries to that end (`crane.group.position.z`) and back once it is released. Screenshot:
  `docs/prototypes/414/level5-twenties.png`. `__ll.watchExpert(n)` starts a level with the expert driving.

Medal times (LL8, #410): each level records `reference`, B, the expert autopilot's clean time on a stock crane, and
`medals: medalsFrom(B)`: Master 0.85 B, Gold 1.1 B, Silver 1.6 B, each rounded to the nearest 0.5 s
(`MEDAL_FACTORS`, `MEDAL_STEP`). B and medals (Master, Gold, Silver, s): L1 4.1 (3.5, 4.5, 6.5), L2 21.2 (18, 23.5,
34), L3 65 (55, 71.5, 104), L4 57.6 (49, 63.5, 92), L5 148.5 (126, 163.5, 237.5). Prototype B: L1 4.1, L2 23, L3 53 (L3 is slower here: the
autopilot pauses its descent near the surface while the load is off the slot, and waits for the second truck).
`autopilot.test.ts` re-runs the autopilot headless and fails when B drifts more than 0.05 s from `reference` or a
medal time from its factor times B by more than half the rounding step: after a handling or level change, re-run it
and set `reference` from the reported B.

## Expert autopilot (LL8, #410)

`modules/autopilot.ts`, pure. `createAutopilot(level).step(state)` returns the actions a player could send this step
(`input`, `auto` travel, `lock`), aimed at the engine's `guideTarget`; `runAutopilot(level)` plays a level headless
(no rendering, about 0.1 s for all four). Behaviour: on each new move lift to travel height (skipped when already
settled over the target, as in L1); trolley to the target while chasing the swing (`chase`); once settled (swing
under `SETTLE_SWING` 0.12 m and `SETTLE_SWING_V`, aligned within `SETTLE_ALIGN` 0.08 m) lower straight down
(`descentHoist`, slowing to a soft landing); within `LAND_CHECK_H` 2 m of the surface the descent pauses while the
load is more than `LAND_ALIGN` 0.15 m off; lock or unlock as soon as seated; lift a little and re-align when resting
off the slot; hold still with no target (waiting for a truck). Travel height keeps it above neighbouring stacks.
The test helper `modules/testPilot.ts` (`flyTo`, only tests import it) uses the same `chase` and `descentHoist`, aimed
at a given point.

Feature: "Watch an expert" on the pause card (`ll-watch-expert`) and the results panel (`ll-results-expert`) calls
`store.watchExpert()`: the current level reloads as a demo (`loadLevel(n, true)`) and the store's `frame` applies the
pilot's actions before each fixed step. `store.demoRunning` shows the `ll-demo-chip` (in the cab chip's place; screenshot `docs/prototypes/410/demo-running.png`). Any key (`keyDown`), touch
input, auto move, Lock or any pointer down on the page (`takeOver`) hands control to the player; the run stays a
demo (`store.demo`), so it saves nothing and pays nothing (store test through `emptySave`). Any other level load
clears demo.

## Tests and budgets

- Unit (`modules/*.test.ts`, vitest project `lock-and-load`): the suite stays under 5 s, no test over 1 s. Test
  through the engine and presentation seams only. `pnpm test:sim lock-and-load`.
- Smoke: exactly one spec, `tests/browser/lock-and-load.smoke.ts`, group `@lock-and-load`, at most 3 tests each
  under 30 s. Test 1: home tile, level 1 lowered with the joystick and unlocked by real input. Test 2: blur and
  the pause button release the joystick and keyboard and hold the clock. Test 3 (#405): on level 3 touch lowers
  the spreader onto the truck box, Lock shows only when seated, and lifting clear sends the truck off. The spec is
  full: a new behaviour goes into an existing test or a unit test.
- Smoke map: `^src/sims/lock-and-load/ => lock-and-load`; Terminal Twin's `spreader`, `truck`, `vessel` and `camera`
  patterns are scoped to its folder, so this sim's files never select them.
