/**
 * Lock & Load engine: pure TS (no DOM, timers, Three.js or `Date.now`). A shift is created from level data; the
 * caller dispatches axis input and lock presses and advances it with `tick(STEP_S)`. The load hangs on a
 * variable-length damped pendulum in the trolley and hoist plane (arcade profile v1, ported from the prototype's
 * `step()`), lands on stacks, the deck or the quay, seats within `SEAT_TOLERANCE` of its cell and holds a resting
 * contact (detected within `REST_EPS` above a surface, clamped only when it penetrates).
 */
import type {
  AutoTarget,
  BayEnd,
  Box,
  BoxSize,
  DispatchResult,
  HandlingProfile,
  InputRecord,
  LevelData,
  LevelResult,
  Medal,
  Job,
  Rejection,
  Rest,
  Shift,
  ShiftAction,
  TruckState,
  ShiftEvent,
  ShiftState,
} from '../types/engine'
import {
  BOX_H,
  BOX_HALF,
  BOX_W,
  cellLabel,
  CHASSIS_HALF,
  CHASSIS_TOP,
  DECK_Y,
  END_Z,
  HEADBLOCK_TO_BOTTOM,
  HULL_X0,
  HULL_X1,
  ROPE_MAX,
  ROPE_MIN,
  ROW_X,
  SHEAVE_Y,
  TROLLEY_MAX_X,
  TROLLEY_MIN_X,
  TRUCK_X,
  WATER_Y,
} from './geometry'
import { S } from './strings'
import { createScore, scoreEvent } from './scoring'

/** Arcade profile v1 (spec #402). */
export const ARCADE_V1: Readonly<HandlingProfile> = {
  version: 1,
  trolleySpeed: 7,
  trolleyAccel: 5,
  hoistLoaded: 3.4,
  hoistEmpty: 4.6,
  hoistAccel: 6,
  gravity: 24,
  damping: 0.32,
  coupling: 0.6,
}

/** The fixed step the game ticks with (120 Hz). */
export const STEP_S = 1 / 120
/** A box within this of its cell centre seats (m). */
export const SEAT_TOLERANCE = 0.25
/** A Perfect: offset within this (m) and landing slower than `PERFECT_SPEED`, with no contact in the move. */
export const PERFECT_OFFSET = 0.05
export const PERFECT_SPEED = 0.6
/** Landing faster than this is a hard impact (m/s), loaded and empty. */
export const HARD_LOADED = 2.4
export const HARD_EMPTY = 3.6
/** Below this a contact costs nothing (m/s). */
export const CONTACT_MIN = 0.25
/** A resting contact is detected while the underside is within this above a surface (m). */
export const REST_EPS = 0.02
/** Twistlock turn time (s). */
export const LOCK_TIME = 0.35
/** A box resting this far (m) beside the trolley is dragged. */
export const DRAG_DIST = 1.3
/** Off-cell by less than this (m) and the box rests on the cones; more and it slides off. */
export const EDGE_REST = 1.0
/** A box lifted this far (m) above where it rested is clear of it: its next touch is a new landing for the drag. */
export const LIFT_CLEAR = 0.3
/** How fast (m/s) a box resting beyond `EDGE_REST` slides off its stack. */
export const SLIDE_SPEED = 0.3
/** Travel height (flick up): the underside clears every stack on the route by this (m)... */
export const TRAVEL_CLEARANCE = 2.4
/** ...and the rope is at most this long (m). */
export const TRAVEL_ROPE = 10
/** Approach height (flick down): the underside this far (m) above the target. */
export const APPROACH_HEIGHT = 1.8
/** Manual hoist input beyond this cancels an automatic move. */
export const AUTO_CANCEL = 0.3
/** The one-time swing hint: the load swings this far (m) sideways on a rope longer than `SWING_HINT_ROPE`. */
export const SWING_HINT_DIST = 1.3
export const SWING_HINT_ROPE = 12
/** A truck's box lifted this far (m) above the chassis is clear: the truck drives off. */
export const TRUCK_CLEAR = 1.5
/** Trucks appear and disappear this far (m) along the quay, arrive at `TRUCK_ARRIVE_SPEED` and leave at
 * `TRUCK_LEAVE_SPEED` (m/s): the next truck parks about 11 s after the last box was lifted clear. */
export const TRUCK_FAR_Z = 95
export const TRUCK_ARRIVE_SPEED = 20
export const TRUCK_LEAVE_SPEED = 15
/** A pick-up level starts with the empty spreader this far (m) above the box on the first truck. */
export const PICKUP_START_HEIGHT = 3.2
/** A hot box's timer when its job names none (s). */
export const HOT_DEFAULT_S = 20
/** The spreader telescopes between 20 ft and 40 ft in this long (s), by itself while empty (LL12). */
export const TELESCOPE_TIME = 1.2

/** The box length (ft) of a job (absent is 40 ft). */
export const jobSize = (job: Job | undefined): BoxSize => (job?.size === 20 ? 20 : 40)

/** The tier index (0 is tier 82) a box of `size` lands on in `row`: a 20 ft box beside a single 20 ft box at the
 * other end shares its tier. */
export function landingTier(state: Pick<ShiftState, 'bay' | 'twenties'>, row: number, size: BoxSize, end: BayEnd | null): number {
  const h = state.bay[row]!
  if (size !== 20 || h === 0) return h
  const top = state.twenties.filter((t) => t.row === row && t.tier === h - 1)
  return top.length === 1 && top[0]!.end !== end ? h - 1 : h
}

/** Whether a box of `size` is supported at `tier` of `row`: a 20 ft box needs the deck or a 20 ft box at its end
 * below it (it seats only in a 20 ft position); a 40 ft box can't land on a single 20 ft box. */
export function supportedAt(
  state: Pick<ShiftState, 'twenties'>,
  row: number,
  tier: number,
  size: BoxSize,
  end: BayEnd | null,
): boolean {
  if (tier === 0) return true
  const under = state.twenties.filter((t) => t.row === row && t.tier === tier - 1)
  return size === 20 ? under.some((t) => t.end === end) : under.length !== 1
}

interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
  kind: 'stack' | 'deck' | 'ground' | 'water' | 'truck'
  row: number | null
  top: boolean
  /** For a stack rect: its tier index. */
  tier?: number
}

/** The medal for a finished time: a hard impact caps at Bronze; Gold and Master need no contact at all. */
export function medalFor(time: number, contacts: number, hardImpacts: number, medals: LevelData['medals']): Medal {
  if (hardImpacts > 0) return 'bronze'
  const clean = contacts === 0
  if (clean && time <= medals.master) return 'master'
  if (clean && time <= medals.gold) return 'gold'
  if (time <= medals.silver) return 'silver'
  return 'bronze'
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

/** From the headblock top to the underside of what hangs from it (the spreader, plus the box when loaded). */
const belowHeadblock = (state: ShiftState) => HEADBLOCK_TO_BOTTOM + (state.load ? BOX_H : 0)

/** The highest stack top on the trolley route (m). */
export function routeTop(state: ShiftState): number {
  return DECK_Y + Math.max(0, ...state.bay) * BOX_H
}

/** Travel height: the underside height that clears every stack on the route by `TRAVEL_CLEARANCE` with a rope of
 * at most `TRAVEL_ROPE`. */
export function travelBottom(state: ShiftState): number {
  return Math.max(routeTop(state) + TRAVEL_CLEARANCE, SHEAVE_Y - belowHeadblock(state) - TRAVEL_ROPE)
}

/** One end of the current move on the bay plan: a cell's real labels, or the truck lane. */
export type MoveEnd = { row: string; tier: string } | 'truck'

/** The bay-plan cells of the current move: where the box comes from and where it goes (loading: truck or spreader
 * to a cell; discharge: the box's deck cell to the truck), or null when the level is done. Shared by presentation and
 * guidance, so it lives here, below both. */
export function moveCells(state: ShiftState, level: LevelData): { from: MoveEnd; to: MoveEnd } | null {
  const job = level.jobs[state.jobIndex]
  if (state.done || !job) return null
  if (job.from === 'deck') {
    const tier = state.load ? (job.tier ?? state.bay[job.target]!) : (job.tier ?? state.bay[job.target]! - 1)
    return { from: cellLabel(job.target, tier), to: 'truck' }
  }
  return { from: 'truck', to: cellLabel(job.target, landingTier(state, job.target, jobSize(job), job.end ?? null)) }
}

/** Where the player is heading now: the target cell while carrying (a `deck` job: the empty chassis of the parked
 * truck), the box on the parked truck (or a `deck` job's box) while empty. `surface` is the height the load lands on
 * (m); `row` is null for the truck. */
export function guideTarget(
  state: ShiftState,
  level: LevelData,
): { x: number; surface: number; row: number | null; z?: number } | null {
  const job = level.jobs[state.jobIndex]
  if (state.done || !job) return null
  const cell = (row: number, h: number) => ({ x: ROW_X[row]!, surface: DECK_Y + h * BOX_H, row })
  const parked = state.truck.phase === 'parked'
  if (state.load && job.from === 'deck') return parked && !state.truck.box ? { x: TRUCK_X, surface: CHASSIS_TOP, row: null } : null
  if (state.load && jobSize(job) === 20) {
    // A 20 ft cell: its end of the 40 ft bay along the quay (`z`), where the crane lines up for the landing.
    const z = job.end === 'aft' ? END_Z : -END_Z
    return { ...cell(job.target, landingTier(state, job.target, 20, job.end ?? 'fore')), z }
  }
  if (state.load) return cell(job.target, state.bay[job.target]!)
  if (job.from === 'truck')
    return state.truck.phase === 'parked' && state.truck.box ? { x: TRUCK_X, surface: CHASSIS_TOP + BOX_H, row: null } : null
  if (job.from === 'deck' && state.bay[job.target]! > 0) return cell(job.target, state.bay[job.target]!)
  return null
}

/** The rope length an automatic move ends at, or null when there is no target (approach with nothing to go to).
 * Flick up only ever lifts. */
export function autoRope(state: ShiftState, level: LevelData, target: AutoTarget): number | null {
  const ropeFor = (bottom: number) => Math.max(ROPE_MIN, SHEAVE_Y - (bottom + belowHeadblock(state)))
  if (target === 'travel') return Math.min(state.rope, ropeFor(travelBottom(state)))
  const g = guideTarget(state, level)
  return g ? ropeFor(g.surface + APPROACH_HEIGHT) : null
}

/** A small seeded generator (LCG), so later randomness (truck timing, box colours) replays from the seed. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export interface ShiftOptions {
  seed?: number
  profile?: HandlingProfile
}

export function createShift(level: LevelData, options: ShiftOptions = {}): Shift {
  const P = options.profile ?? ARCADE_V1
  const seed = options.seed ?? 1
  const events: ShiftEvent[] = []
  const listeners = new Set<(e: ShiftEvent) => void>()
  const record: InputRecord = { level: level.n, seed, profileVersion: P.version, upgrades: [], inputs: [] }
  let stepCount = 0
  // Internal physics state not exposed as such.
  let prevBottom = 0
  let lastRest = false
  let cool = 0
  let dragged = false
  /** Where a resting box sits (m): held there until it slides off or is dragged. */
  let restX = 0
  let restTop = -Infinity
  let moveContacts = 0
  let chain = 0
  /** The parked truck's box was locked onto: the truck drives off once it is lifted clear. */
  let pickedFromTruck = false
  /** A discharged box was unlocked onto the parked truck: it drives off once the spreader is lifted clear. */
  let deliveredToTruck = false
  /** The load rests on a cell that can't carry it (a 20 ft box on a 40 ft one, a 40 ft box on a single 20 ft). */
  let unsupported = false

  const first = level.jobs[0]
  const st: ShiftState = {
    level: level.n,
    time: 0,
    levelTime: 0,
    running: false,
    done: false,
    paused: false,
    trolleyX: 0,
    trolleyV: 0,
    rope: 10,
    ropeV: 0,
    swing: 0,
    swingV: 0,
    loadX: 0,
    headblockY: 0,
    bottomY: 0,
    load: null,
    rest: null,
    twistlock: null,
    bay: level.bay.slice(),
    twenties: (level.twenties ?? []).map((t) => ({ ...t })),
    spreader: { length: 40, telescope: null },
    jobIndex: 0,
    moves: 0,
    contacts: 0,
    hardImpacts: 0,
    perfects: 0,
    landing: null,
    result: null,
    input: { trolley: 0, hoist: 0 },
    auto: null,
    swingHintAt: null,
    truck: { phase: 'none', z: TRUCK_FAR_Z, box: null },
    hotLeft: null,
    score: createScore(),
  }
  if (first?.from === 'attached' && first.start) {
    st.load = boxOf(first)
    st.spreader.length = jobSize(first)
    st.trolleyX = first.start.x
    st.rope = SHEAVE_Y - (first.start.bottom + HEADBLOCK_TO_BOTTOM + BOX_H)
  }
  if (level.jobs.some((j) => j.from === 'truck' || j.from === 'deck')) st.truck.phase = 'gone'
  if (first?.from === 'truck') {
    st.truck = { phase: 'parked', z: 0, box: boxOf(first) }
    st.trolleyX = TRUCK_X
    st.rope = SHEAVE_Y - (CHASSIS_TOP + BOX_H + PICKUP_START_HEIGHT + HEADBLOCK_TO_BOTTOM)
  }
  if (first?.from === 'deck') {
    // Discharge: an empty truck waits in the lane, the empty spreader hangs over the first box.
    st.truck = { phase: 'parked', z: 0, box: null }
    st.trolleyX = ROW_X[first.target]!
    st.rope = SHEAVE_Y - (DECK_Y + st.bay[first.target]! * BOX_H + PICKUP_START_HEIGHT + HEADBLOCK_TO_BOTTOM)
  }
  derive()
  prevBottom = st.bottomY

  function below(): number {
    return belowHeadblock(st)
  }
  function derive(): void {
    st.loadX = st.trolleyX + st.rope * Math.sin(st.swing)
    st.headblockY = SHEAVE_Y - st.rope * Math.cos(st.swing)
    st.bottomY = st.headblockY - below()
  }
  function emit(e: ShiftEvent): void {
    scoreEvent(st.score, e, st.levelTime)
    events.push(e)
    for (const l of listeners) l(e)
  }
  /** The end of the bay the load lines up on (a 20 ft box: its job's end), or null. */
  function loadEnd(): BayEnd | null {
    return st.load?.size === 20 ? (level.jobs[st.jobIndex]?.end ?? 'fore') : null
  }
  function rects(): Rect[] {
    const out: Rect[] = []
    const end = loadEnd()
    st.bay.forEach((h, row) => {
      for (let i = 0; i < h; i++) {
        // A 20 ft load passes beside a single 20 ft box at the other end of the bay.
        if (end && i === h - 1 && landingTier(st, row, 20, end) === i) continue
        const x = ROW_X[row]!
        out.push({ x0: x - BOX_HALF, x1: x + BOX_HALF, y0: DECK_Y + i * BOX_H, y1: DECK_Y + (i + 1) * BOX_H, kind: 'stack', row, top: i === h - 1, tier: i })
      }
    })
    if (st.truck.phase === 'parked') {
      const half = st.truck.box ? BOX_HALF : CHASSIS_HALF
      const y0 = st.truck.box ? CHASSIS_TOP : 0
      const y1 = st.truck.box ? CHASSIS_TOP + BOX_H : CHASSIS_TOP
      out.push({ x0: TRUCK_X - half, x1: TRUCK_X + half, y0, y1, kind: 'truck', row: null, top: true })
    }
    out.push({ x0: HULL_X0, x1: HULL_X1, y0: -8, y1: DECK_Y, kind: 'deck', row: null, top: true })
    out.push({ x0: -200, x1: 0, y0: -6, y1: 0, kind: 'ground', row: null, top: true })
    out.push({ x0: 0, x1: HULL_X0, y0: -12, y1: WATER_Y, kind: 'water', row: null, top: true })
    out.push({ x0: HULL_X1, x1: 200, y0: -12, y1: WATER_Y, kind: 'water', row: null, top: true })
    return out
  }
  /** A resting box slides or is dragged to `x` (from `from`): it stops against any stack or truck box that rises
   * beside it (one `rects()` keeps, so a 20 ft load passes a lone 20 ft box at the other end), never into it. */
  function clearOfStacks(x: number, from: number, restY: number, height: number): number {
    for (const r of rects()) {
      if ((r.kind !== 'stack' && r.kind !== 'truck') || r.y1 <= restY + 0.05 || r.y0 >= restY + height) continue
      if (x + BOX_HALF <= r.x0 || x - BOX_HALF >= r.x1) continue
      x = from < (r.x0 + r.x1) / 2 ? Math.min(x, r.x0 - BOX_HALF) : Math.max(x, r.x1 + BOX_HALF)
    }
    return x
  }
  /** The cell a rest sits in: a stack's row, or on the deck the nearest empty row within a box width. */
  function cellFor(r: Rect, bx: number): { row: number | null; x: number } | null {
    if (r.kind === 'stack') return { row: r.row, x: ROW_X[r.row!]! }
    if (r.kind === 'truck') return { row: null, x: TRUCK_X }
    if (r.kind !== 'deck') return null
    let best: number | null = null
    let bd = Infinity
    st.bay.forEach((_h, row) => {
      const d = Math.abs(ROW_X[row]! - bx)
      if (landingTier(st, row, st.load?.size ?? 40, loadEnd()) === 0 && d < bd) {
        bd = d
        best = row
      }
    })
    if (best !== null && bd < BOX_W) return { row: best, x: ROW_X[best]! }
    const nearest = ROW_X.reduce((a, b) => (Math.abs(b - bx) < Math.abs(a - bx) ? b : a))
    return { row: null, x: nearest }
  }

  function hard(speed: number): void {
    st.hardImpacts++
    st.contacts++
    moveContacts++
    chain = 0
    emit({ type: 'hardImpact', t: st.time, speed })
  }
  function contact(speed: number): void {
    if (cool > 0) return
    cool = 0.6
    if (speed > (st.load ? HARD_LOADED : HARD_EMPTY)) return hard(speed)
    if (speed < CONTACT_MIN) return
    st.contacts++
    moveContacts++
    chain = 0
    emit({ type: 'contact', t: st.time, speed })
  }
  function landing(speed: number, seated: boolean, r: Rect, offset: number): void {
    emit({ type: 'landed', t: st.time, speed, offset, seated })
    if (st.load) st.landing = { speed, offset }
    if (r.kind === 'water') return hard(speed)
    if (speed > (st.load ? HARD_LOADED : HARD_EMPTY)) return hard(speed)
    if (!seated && r.kind !== 'ground') contact(speed * 1.2)
  }

  function rejection(): Rejection {
    if (st.done) return { code: 'done', message: S.rejectDone }
    if (st.paused) return { code: 'paused', message: S.rejectPaused }
    if (st.twistlock) return { code: 'busy', message: S.rejectBusy }
    if (st.load && unsupported) return { code: 'not-supported', message: S.rejectNotSupported }
    if (st.load && st.rest?.seated) return { code: 'not-target', message: S.rejectNotTarget }
    if (st.load) return { code: 'not-seated', message: S.rejectNotSeated }
    const job = level.jobs[st.jobIndex]
    if (job?.from === 'deck' && st.rest?.kind === 'stack' && st.rest.row === job.target && job.tier !== undefined && st.bay[job.target]! - 1 > job.tier)
      return { code: 'not-top', message: S.rejectNotTop }
    if (st.rest && !st.rest.seated && st.rest.kind !== 'ground') return { code: 'not-seated', message: S.rejectNotSeated }
    if (st.rest?.kind === 'truck' && st.truck.box && (st.spreader.telescope || st.spreader.length !== (st.truck.box.size ?? 40)))
      return { code: 'spreader', message: S.rejectSpreader }
    return { code: 'nothing-to-lock', message: S.rejectNothing }
  }

  function finishTwistlock(action: 'lock' | 'unlock'): void {
    const row = st.rest?.row ?? null
    const job = level.jobs[st.jobIndex]
    if (action === 'lock' && st.rest?.kind === 'truck' && st.truck.box) {
      st.load = st.truck.box
      st.truck.box = null
      pickedFromTruck = true
    } else if (action === 'lock' && row !== null && st.bay[row]! > 0) {
      st.bay[row]!--
      st.load = { kind: job?.kind ?? 'std' }
    }
    if (action === 'lock' && st.load) {
      if (st.load.kind === 'hot') st.hotLeft = job?.hot ?? HOT_DEFAULT_S
      moveContacts = 0
      st.landing = null
      emit({ type: 'lock', t: st.time, row })
      return
    }
    if (action === 'unlock' && st.load && st.rest?.kind === 'truck' && st.truck.phase === 'parked' && !st.truck.box) {
      // Discharge: the box stays on the chassis; the truck drives off once the spreader is lifted clear.
      const kind = st.load.kind
      st.truck.box = st.load
      st.load = null
      deliveredToTruck = true
      emit({ type: 'unlock', t: st.time, row: null })
      completeMove(kind)
      return
    }
    if (action === 'unlock' && row !== null && st.load) {
      const kind = st.load.kind
      if (st.load.size === 20) {
        const end = loadEnd() ?? 'fore'
        const tier = landingTier(st, row, 20, end)
        st.twenties.push({ row, tier, end })
        st.bay[row] = Math.max(st.bay[row]!, tier + 1)
      } else st.bay[row]!++
      st.load = null
      emit({ type: 'unlock', t: st.time, row })
      completeMove(kind)
    }
  }
  function completeMove(kind: NonNullable<ShiftState['load']>['kind']): void {
    st.moves++
    const clean = moveContacts === 0
    const l = st.landing
    const perfect = clean && !!l && Math.abs(l.offset) <= PERFECT_OFFSET && l.speed < PERFECT_SPEED
    if (perfect) {
      chain++
      st.perfects++
      emit({ type: 'perfect', t: st.time, chain })
    } else chain = 0
    const hot = kind === 'hot' ? { hotOnTime: (st.hotLeft ?? 0) > 0 } : {}
    st.hotLeft = null
    emit({ type: 'moveComplete', t: st.time, move: st.moves, clean, perfect, kind, ...hot })
    moveContacts = 0
    st.landing = null
    st.jobIndex++
    if (st.jobIndex >= level.jobs.length) {
      st.done = true
      st.running = false
      const result: LevelResult = {
        level: level.n,
        time: st.levelTime,
        medal: medalFor(st.levelTime, st.contacts, st.hardImpacts, level.medals),
        contacts: st.contacts,
        hardImpacts: st.hardImpacts,
        perfects: st.perfects,
      }
      st.result = result
      st.input = { trolley: 0, hoist: 0 }
      st.auto = null
      emit({ type: 'levelComplete', t: st.time, result })
    }
  }

  function step(dt: number): void {
    let ux = clamp(st.input.trolley, -1, 1)
    let uy = clamp(st.input.hoist, -1, 1)
    if (st.done) ux = uy = 0
    if (level.hoistOnly) ux = 0
    if (st.auto && Math.abs(uy) > AUTO_CANCEL) st.auto = null
    if (st.auto) {
      const e = st.rope - st.auto.rope
      uy = clamp(e * 1.4, -1, 1)
      if (Math.abs(e) < 0.08) {
        st.auto = null
        uy = 0
      }
    }
    if ((ux || uy) && !st.running && !st.done) st.running = true
    if (st.running && !st.done) st.levelTime += dt
    if (st.twistlock) {
      // No crane movement while the twistlocks turn.
      ux = uy = 0
      st.trolleyV = 0
      st.ropeV = 0
      st.auto = null
    }

    const dv = st.twistlock ? 0 : clamp(ux * P.trolleySpeed - st.trolleyV, -P.trolleyAccel * dt, P.trolleyAccel * dt)
    const a = dv / dt
    st.trolleyV += dv
    st.trolleyX += st.trolleyV * dt
    if (st.trolleyX < TROLLEY_MIN_X) {
      st.trolleyX = TROLLEY_MIN_X
      st.trolleyV = 0
    }
    if (st.trolleyX > TROLLEY_MAX_X) {
      st.trolleyX = TROLLEY_MAX_X
      st.trolleyV = 0
    }
    const vh = st.load ? P.hoistLoaded : P.hoistEmpty
    if (!st.twistlock) st.ropeV += clamp(-uy * vh - st.ropeV, -P.hoistAccel * dt, P.hoistAccel * dt)

    const alpha =
      (-P.gravity * Math.sin(st.swing) - P.coupling * a * Math.cos(st.swing) - 2 * st.ropeV * st.swingV) / st.rope -
      P.damping * st.swingV
    st.swingV += alpha * dt
    st.swing += st.swingV * dt
    st.rope += st.ropeV * dt
    if (st.rope < ROPE_MIN) {
      st.rope = ROPE_MIN
      st.ropeV = 0
    }
    if (st.rope > ROPE_MAX) {
      st.rope = ROPE_MAX
      st.ropeV = 0
    }
    derive()
    if (
      st.load &&
      st.swingHintAt === null &&
      !st.done &&
      st.rope > SWING_HINT_ROPE &&
      Math.abs(st.rope * Math.sin(st.swing)) > SWING_HINT_DIST
    )
      st.swingHintAt = st.time

    let rest: Rect | null = null
    let impact = 0
    const bl = below()
    for (const r of rects()) {
      const bx = st.loadX
      const bot = st.bottomY
      if (!(bx + BOX_HALF > r.x0 && bx - BOX_HALF < r.x1 && bot < r.y1 + REST_EPS && st.headblockY > r.y0)) continue
      const penY = r.y1 - bot
      const penX = Math.min(bx + BOX_HALF - r.x0, r.x1 - (bx - BOX_HALF))
      const fromAbove = prevBottom >= r.y1 - 0.12 || penY < Math.min(0.3, penX)
      if (penY <= 0 && !fromAbove) continue
      if (fromAbove) {
        impact = Math.max(impact, -(bot - prevBottom) / dt)
        if (penY > 0) {
          st.rope = (SHEAVE_Y - r.y1 - bl) / Math.cos(st.swing)
          if (st.ropeV > 0) st.ropeV = 0
          derive()
        }
        if (!rest || r.y1 > rest.y1) rest = r
      } else {
        // Side contact: push the box out beside the stack, near-inelastic (no rebound below 0.5 m/s, at most 15 %).
        const left = bx < (r.x0 + r.x1) / 2
        const nbx = left ? r.x0 - BOX_HALF - 0.002 : r.x1 + BOX_HALF + 0.002
        const vxb = st.trolleyV + st.rope * st.swingV * Math.cos(st.swing) + st.ropeV * Math.sin(st.swing)
        const into = left ? vxb > 0 : vxb < 0
        const sp = Math.abs(vxb)
        st.swing = Math.asin(clamp((nbx - st.trolleyX) / st.rope, -0.95, 0.95))
        if (into) {
          const e = sp < 0.5 ? 0 : Math.min(0.15, 0.04 + 0.05 * sp)
          const vpost = -Math.sign(vxb) * e * sp
          st.swingV = (vpost - st.trolleyV - st.ropeV * Math.sin(st.swing)) / (st.rope * Math.cos(st.swing))
          contact(sp)
        }
        derive()
      }
    }

    const bx = st.loadX
    if (rest) {
      const cell = cellFor(rest, bx)
      const offset = cell ? bx - cell.x : 0
      const tier = rest.kind === 'stack' ? rest.tier! + 1 : 0
      unsupported =
        !!st.load && cell?.row != null && rest.kind !== 'truck' && !supportedAt(st, cell.row, tier, st.load.size ?? 40, loadEnd())
      const seated =
        rest.kind === 'ground' ||
        ((cell?.row != null || rest.kind === 'truck') && Math.abs(offset) <= SEAT_TOLERANCE && !unsupported)
      const restInfo: Rest = { kind: rest.kind === 'water' ? 'ground' : rest.kind, row: cell?.row ?? null, seated, offset }
      if (!lastRest) {
        landing(impact, seated, rest, offset)
        restX = bx
      }
      restTop = rest.y1
      st.rest = restInfo
      if (rest.kind === 'ground' || rest.kind === 'water') st.swingV *= 0.86
      else {
        // Held where it landed (on the cones when off-cell); beyond `EDGE_REST` it slides off slowly; a trolley more
        // than `DRAG_DIST` away drags it, once per landing.
        if (!seated && Math.abs(offset) >= EDGE_REST) restX = clearOfStacks(restX + Math.sign(offset) * SLIDE_SPEED * dt, bx, restTop, bl)
        const gap = st.trolleyX - restX
        if (Math.abs(gap) > DRAG_DIST) {
          restX += Math.sign(gap) * Math.min(0.8 * dt, Math.abs(gap) - DRAG_DIST)
          restX = clearOfStacks(restX, bx, restTop, bl)
          if (!dragged) {
            dragged = true
            st.contacts++
            moveContacts++
            chain = 0
            emit({ type: 'drag', t: st.time })
          }
        }
        st.swing = Math.asin(clamp((restX - st.trolleyX) / st.rope, -0.95, 0.95))
        st.swingV = 0
        derive()
      }
    } else {
      st.rest = null
      unsupported = false
      // A new landing only once the box is lifted clear, so a box bumping along under a drag is one landing.
      if (st.bottomY > restTop + LIFT_CLEAR) dragged = false
    }
    lastRest = !!rest
    prevBottom = st.bottomY
    if (cool > 0) cool -= dt
    if (st.twistlock) {
      st.twistlock.left -= dt
      if (st.twistlock.left <= 1e-9) {
        const action = st.twistlock.action
        st.twistlock = null
        finishTwistlock(action)
        // The underside moved with the box: re-derive so this step's checks see it.
        derive()
        prevBottom = st.bottomY
      }
    }
    if (st.load?.kind === 'hot' && st.hotLeft !== null) st.hotLeft = Math.max(0, st.hotLeft - dt)
    telescopeStep(dt)
    truckStep(dt)
    st.time += dt
  }

  /** While empty, the spreader telescopes to the length of the next box (a short move, before the pick). */
  function telescopeStep(dt: number): void {
    const sp = st.spreader
    if (!sp.telescope && !st.load && !st.twistlock && !st.done) {
      const want = jobSize(level.jobs[st.jobIndex])
      if (want !== sp.length) sp.telescope = { to: want, left: TELESCOPE_TIME }
    }
    if (sp.telescope) {
      sp.telescope.left -= dt
      if (sp.telescope.left <= 1e-9) {
        sp.length = sp.telescope.to
        sp.telescope = null
      }
    }
  }

  /** The next job that needs a truck (a `truck` job brings its box, a `deck` job an empty chassis): after the
   * current job when a box is already carried. */
  function nextTruckJob() {
    for (let i = st.jobIndex + (st.load ? 1 : 0); i < level.jobs.length; i++) {
      const job = level.jobs[i]!
      if (job.from === 'truck' || job.from === 'deck') return job
    }
    return null
  }
  function truckStep(dt: number): void {
    const tr: TruckState = st.truck
    if (tr.phase === 'none') return
    if (tr.phase === 'parked' && pickedFromTruck && st.load && st.bottomY > CHASSIS_TOP + TRUCK_CLEAR) {
      pickedFromTruck = false
      tr.phase = 'leave'
      emit({ type: 'truckLeft', t: st.time })
    }
    if (tr.phase === 'parked' && deliveredToTruck && !st.load && (st.done || st.bottomY > CHASSIS_TOP + BOX_H + TRUCK_CLEAR)) {
      deliveredToTruck = false
      tr.phase = 'leave'
      emit({ type: 'truckLeft', t: st.time })
    }
    if (tr.phase === 'leave') {
      tr.z -= TRUCK_LEAVE_SPEED * dt
      if (tr.z < -TRUCK_FAR_Z) tr.phase = 'gone'
    }
    if (tr.phase === 'gone' && !st.done) {
      const job = nextTruckJob()
      if (job) {
        tr.z = TRUCK_FAR_Z
        tr.box = job.from === 'truck' ? boxOf(job) : null
        tr.phase = 'arrive'
      }
    }
    if (tr.phase === 'arrive') {
      tr.z = Math.max(0, tr.z - TRUCK_ARRIVE_SPEED * dt)
      if (tr.z <= 0) {
        tr.phase = 'parked'
        emit({ type: 'truckArrived', t: st.time })
      }
    }
  }

  const shift: Shift = {
    get state() {
      return st
    },
    get events() {
      return events
    },
    record,
    dispatch(action: ShiftAction): DispatchResult {
      if (st.done) return { ok: false, state: st, rejection: rejection() }
      if (action.type === 'pause') {
        if (action.paused === st.paused) return { ok: true, state: st }
        st.paused = action.paused
        if (st.paused && (st.input.trolley || st.input.hoist)) {
          st.input = { trolley: 0, hoist: 0 }
          record.inputs.push({ step: stepCount, action: { type: 'input', trolley: 0, hoist: 0 } })
        }
        return { ok: true, state: st }
      }
      if (st.paused) return { ok: false, state: st, rejection: rejection() }
      if (action.type === 'auto') {
        const rope = autoRope(st, level, action.target)
        if (rope === null) return { ok: false, state: st, rejection: { code: 'no-target', message: S.rejectNoTarget } }
        st.auto = { target: action.target, rope }
        record.inputs.push({ step: stepCount, action })
        return { ok: true, state: st }
      }
      if (action.type === 'input') {
        const trolley = clamp(action.trolley, -1, 1)
        const hoist = clamp(action.hoist, -1, 1)
        if (trolley !== st.input.trolley || hoist !== st.input.hoist) {
          st.input = { trolley, hoist }
          record.inputs.push({ step: stepCount, action: { type: 'input', trolley, hoist } })
        }
        return { ok: true, state: st }
      }
      const option = lockOption(st, level)
      if (!option) return { ok: false, state: st, rejection: rejection() }
      st.twistlock = { action: option, left: LOCK_TIME }
      record.inputs.push({ step: stepCount, action })
      return { ok: true, state: st }
    },
    tick(dt: number): ShiftState {
      if (!(dt > 0) || st.paused) return st
      step(dt)
      stepCount++
      return st
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return shift
}

/** The box a loading job brings (a 20 ft box carries its size). */
function boxOf(job: Job): Box {
  return job.size === 20 ? { kind: job.kind, size: 20 } : { kind: job.kind }
}

/** Lock/Unlock legality for the presentation: which button the player may press now, if any. */
export function lockOption(state: ShiftState, level: LevelData): 'lock' | 'unlock' | null {
  if (state.done || state.twistlock || !state.rest || !state.rest.seated) return null
  const job = level.jobs[state.jobIndex]
  if (!job) return null
  const row = state.rest.row
  const parked = state.truck.phase === 'parked'
  if (state.load && job.from === 'deck') return state.rest.kind === 'truck' && parked && !state.truck.box ? 'unlock' : null
  if (state.load) return row !== null && row === job.target && state.rest.kind !== 'truck' ? 'unlock' : null
  if (job.from === 'truck') {
    // The spreader length must match the box to lock (it telescopes itself before the pick).
    const box = state.truck.box
    const fits = !!box && !state.spreader.telescope && state.spreader.length === (box.size ?? 40)
    return state.rest.kind === 'truck' && parked && fits ? 'lock' : null
  }
  if (job.from === 'deck') {
    // Top tier first: the job's box locks only once every box above it is gone.
    const top = state.bay[job.target]! - 1
    return state.rest.kind === 'stack' && row === job.target && top >= 0 && top === (job.tier ?? top) ? 'lock' : null
  }
  return null
}
