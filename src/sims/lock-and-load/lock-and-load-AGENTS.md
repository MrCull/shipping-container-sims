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
  `drag`, `perfect`, `moveComplete`, `levelComplete`, `truckArrived`, `truckLeft` (the last two are declared for the
  truck tickets).
- **Presentation** (`modules/presentation.ts`): `present(state, level)` gives the HUD strings (level badge, timer,
  medal target, objective, first-control hint, drop height) and the Lock/Unlock button, shown only when legal
  (`lockOption` in the engine). Every player-facing string is in `modules/strings.ts`.
- **Geometry** (`modules/geometry.ts`): world constants in metres shared by the engine and the renderer (x across
  the quay, + waterside; y up; z along the quay). Bay 14 rows by index: `ROW_LABELS` 06, 04, 02, 01, 03, 05; deck
  tiers 82 and up.
- **Controls** (`modules/controls.ts`, presentation layer, pure): `joystickAxes` (scheme A), `sliderAxis` (scheme
  B), `deadZone` (0.14 joystick, 0.12 sliders), `createFlick` (released within 280 ms, pushed past 0.7, joystick
  under 0.55 sideways; a cancelled press never flicks) and `createKeyboard` (arrows or WASD, double tap of up within
  300 ms or E for travel height, Q approach, Space, Enter or L lock, P or Escape pause; after a double tap the held up
  key stops hoisting until released). Components pass pointer positions and event time stamps in.
- **Renderer** (`modules/craneScene.ts`): `createCraneScene(canvas, loadKind, startBay)` builds the stylised crane,
  feeder, quay and yard (container canvas atlas, one draw call per box) and `frame(state, target, dt)` draws the side
  view along the quay (15 degree lens, near-side legs faded). It owns no rules.
- **Store** (`store/lockAndLoadStore.ts`): sums the keyboard and the touch scheme (`scheme`: `joystick` is A,
  `sliders` is B) into axis input, `autoMove`, `setPaused` (releases every control and resets the frame clock, so
  resume runs no burst), `onBlur` (window blur or hidden tab: release, and pause a running level), fixed steps from
  the frame clock (`MAX_FRAME_MS` clamps a long frame), `view` from `present`.
- **HUD** (`LockAndLoad.vue`, `components/ui/CraneJoystick.vue`, `components/ui/CraneSliders.vue`): the scheme
  toggle and pause button top right, the pause card (Resume, Restart level), the swing hint, the auto move label,
  and Next level on the result card. The scene is rebuilt when the level changes.
- **Dev hook** (`dev/devApi.ts`, dev and smoke builds only): `__ll.crane()` (live crane state, including
  `trolleyInput`, `hoistInput`, `paused` and `auto`), `__ll.lastResult()`,
  `__ll.loadLevel(n)`.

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

## Levels

`modules/levels.ts`. L1 First Touch: the reefer hangs 6.5 m over Row 03 Tier 82, hoist only; medals Master 3.5 s,
Gold 4.5 s, Silver 6.6 s (prototype values). L2 Across the Quay: a standard box hangs 3 m over the truck lane
(`TRUCK_X` -15, chassis top 1.35 m), three cells loaded, target the fourth in the stow order (Row 04 Tier 82); medals
Master 19 s, Gold 25 s, Silver 36 s (prototype values). An engine test flies it to Silver or better with a
chase-the-swing controller.

## Tests and budgets

- Unit (`modules/*.test.ts`, vitest project `lock-and-load`): the suite stays under 5 s, no test over 1 s. Test
  through the engine and presentation seams only. `pnpm test:sim lock-and-load`.
- Smoke: exactly one spec, `tests/browser/lock-and-load.smoke.ts`, group `@lock-and-load`, at most 3 tests each
  under 30 s. Test 1: home tile, level 1 lowered with the joystick and unlocked by real input. Test 2: blur and
  the pause button release the joystick and keyboard and hold the clock. Test 3 comes with a later ticket.
- Smoke map: `^src/sims/lock-and-load/ => lock-and-load`; Terminal Twin's `spreader`, `truck`, `vessel` and `camera`
  patterns are scoped to its folder, so this sim's files never select them.
