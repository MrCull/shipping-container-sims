# Lock & Load, agent guide

Phone-first STS crane operator game (spec #402). Built in Yardshift's shape: a pure engine, a pure presentation
layer, a thin Three.js renderer and Vue HUD, a Pinia store as glue and a `window.__ll` dev hook. The behavioural
baseline is the prototype in `docs/prototypes/lock-and-load/`; its code is not this sim's code.

## Seams

- **Engine** (`modules/engine.ts`, types in `types/engine.ts`): `createShift(level, { seed, profile })` returns a
  `Shift` with `dispatch(action)`, `tick(dt)` (the caller injects the fixed step, `STEP_S` = 1/120 s), a read-only
  `state`, the `events` log, `onEvent(listener)` and `record` (seed, profile version, upgrades, input stream by step).
  Actions: `{ type: 'input', trolley, hoist }` (axes -1..1, hoist +1 is up) and `{ type: 'lock' }` (locks or unlocks,
  whichever is legal; rejected with a code and message otherwise). No DOM, timers, Three.js or `Date.now` (a unit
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
- **Renderer** (`modules/craneScene.ts`): `createCraneScene(canvas, loadKind, startBay)` builds the stylised crane,
  feeder, quay and yard (container canvas atlas, one draw call per box) and `frame(state, target, dt)` draws the side
  view along the quay (15 degree lens, near-side legs faded). It owns no rules.
- **Store** (`store/lockAndLoadStore.ts`): keys and the joystick's vertical axis to axis input, fixed steps from
  the frame clock (`MAX_FRAME_MS` clamps a long frame), `view` from `present`.
- **Dev hook** (`dev/devApi.ts`, dev and smoke builds only): `__ll.crane()` (live crane state), `__ll.lastResult()`,
  `__ll.loadLevel(n)`.

## Handling profile

`ARCADE_V1` (version 1): game gravity 24, damping 0.32, coupling 0.6, trolley 7 m/s at 5 m/s2, hoist 3.4 m/s
loaded and 4.6 m/s empty at 6 m/s2. Seating within 0.25 m, Perfect within 0.05 m below 0.6 m/s, hard impact above
2.4 m/s loaded (3.6 empty), resting contact detected within 0.02 m and clamped only when penetrating, twistlocks
0.35 s. Medals: a hard impact caps at Bronze; Gold and Master need no contact.

## Levels

`modules/levels.ts`. L1 First Touch: the reefer hangs 6.5 m over Row 03 Tier 82, hoist only; medals Master 3.5 s,
Gold 4.5 s, Silver 6.6 s (prototype values).

## Tests and budgets

- Unit (`modules/*.test.ts`, vitest project `lock-and-load`): the suite stays under 5 s, no test over 1 s. Test
  through the engine and presentation seams only. `pnpm test:sim lock-and-load`.
- Smoke: exactly one spec, `tests/browser/lock-and-load.smoke.ts`, group `@lock-and-load`, at most 3 tests each
  under 30 s. Test 1: home tile, level 1 lowered with the joystick and unlocked by real input. Tests 2 and 3 come
  with later tickets.
- Smoke map: `^src/sims/lock-and-load/ => lock-and-load`; Terminal Twin's `spreader`, `truck`, `vessel` and `camera`
  patterns are scoped to its folder, so this sim's files never select them.
