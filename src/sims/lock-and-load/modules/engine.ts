/**
 * Lock & Load engine: pure TS (no DOM, timers, Three.js or `Date.now`). A shift is created from level data; the
 * caller dispatches axis input and lock presses and advances it with `tick(STEP_S)`. The load hangs on a
 * variable-length damped pendulum in the trolley and hoist plane (arcade profile v1, ported from the prototype's
 * `step()`), lands on stacks, the deck or the quay, seats within `SEAT_TOLERANCE` of its cell and holds a resting
 * contact (detected within `REST_EPS` above a surface, clamped only when it penetrates).
 */
import type {
  DispatchResult,
  HandlingProfile,
  InputRecord,
  LevelData,
  LevelResult,
  Medal,
  Rejection,
  Rest,
  Shift,
  ShiftAction,
  ShiftEvent,
  ShiftState,
} from '../types/engine'
import {
  BOX_H,
  BOX_HALF,
  BOX_W,
  DECK_Y,
  HEADBLOCK_TO_BOTTOM,
  HULL_X0,
  HULL_X1,
  ROPE_MAX,
  ROPE_MIN,
  ROW_X,
  SHEAVE_Y,
  TROLLEY_MAX_X,
  TROLLEY_MIN_X,
  WATER_Y,
} from './geometry'
import { S } from './strings'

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

interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
  kind: 'stack' | 'deck' | 'ground' | 'water'
  row: number | null
  top: boolean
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
  let moveContacts = 0
  let chain = 0

  const first = level.jobs[0]
  const st: ShiftState = {
    level: level.n,
    time: 0,
    levelTime: 0,
    running: false,
    done: false,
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
    jobIndex: 0,
    moves: 0,
    contacts: 0,
    hardImpacts: 0,
    perfects: 0,
    landing: null,
    result: null,
    input: { trolley: 0, hoist: 0 },
  }
  if (first?.from === 'attached' && first.start) {
    st.load = { kind: first.kind }
    st.trolleyX = first.start.x
    st.rope = SHEAVE_Y - (first.start.bottom + HEADBLOCK_TO_BOTTOM + BOX_H)
  }
  derive()
  prevBottom = st.bottomY

  function below(): number {
    return HEADBLOCK_TO_BOTTOM + (st.load ? BOX_H : 0)
  }
  function derive(): void {
    st.loadX = st.trolleyX + st.rope * Math.sin(st.swing)
    st.headblockY = SHEAVE_Y - st.rope * Math.cos(st.swing)
    st.bottomY = st.headblockY - below()
  }
  function emit(e: ShiftEvent): void {
    events.push(e)
    for (const l of listeners) l(e)
  }
  function rects(): Rect[] {
    const out: Rect[] = []
    st.bay.forEach((h, row) => {
      for (let i = 0; i < h; i++) {
        const x = ROW_X[row]!
        out.push({ x0: x - BOX_HALF, x1: x + BOX_HALF, y0: DECK_Y + i * BOX_H, y1: DECK_Y + (i + 1) * BOX_H, kind: 'stack', row, top: i === h - 1 })
      }
    })
    out.push({ x0: HULL_X0, x1: HULL_X1, y0: -8, y1: DECK_Y, kind: 'deck', row: null, top: true })
    out.push({ x0: -200, x1: 0, y0: -6, y1: 0, kind: 'ground', row: null, top: true })
    out.push({ x0: 0, x1: HULL_X0, y0: -12, y1: WATER_Y, kind: 'water', row: null, top: true })
    out.push({ x0: HULL_X1, x1: 200, y0: -12, y1: WATER_Y, kind: 'water', row: null, top: true })
    return out
  }
  /** The cell a rest sits in: a stack's row, or on the deck the nearest empty row within a box width. */
  function cellFor(r: Rect, bx: number): { row: number | null; x: number } | null {
    if (r.kind === 'stack') return { row: r.row, x: ROW_X[r.row!]! }
    if (r.kind !== 'deck') return null
    let best: number | null = null
    let bd = Infinity
    st.bay.forEach((h, row) => {
      const d = Math.abs(ROW_X[row]! - bx)
      if (h === 0 && d < bd) {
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
    if (speed > HARD_LOADED) return hard(speed)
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
    if (st.twistlock) return { code: 'busy', message: S.rejectBusy }
    if (st.load && st.rest?.seated) return { code: 'not-target', message: S.rejectNotTarget }
    if (st.load) return { code: 'not-seated', message: S.rejectNotSeated }
    return { code: 'nothing-to-lock', message: S.rejectNothing }
  }

  function finishTwistlock(action: 'lock' | 'unlock'): void {
    const row = st.rest?.row ?? null
    if (action === 'lock' && row !== null && st.bay[row]! > 0) {
      st.bay[row]!--
      st.load = { kind: level.jobs[st.jobIndex]?.kind ?? 'std' }
      moveContacts = 0
      st.landing = null
      emit({ type: 'lock', t: st.time, row })
      return
    }
    if (action === 'unlock' && row !== null && st.load) {
      const kind = st.load.kind
      st.bay[row]!++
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
    emit({ type: 'moveComplete', t: st.time, move: st.moves, clean, perfect, kind })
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
      emit({ type: 'levelComplete', t: st.time, result })
    }
  }

  function step(dt: number): void {
    let ux = clamp(st.input.trolley, -1, 1)
    let uy = clamp(st.input.hoist, -1, 1)
    if (st.done) ux = uy = 0
    if (level.hoistOnly) ux = 0
    if ((ux || uy) && !st.running && !st.done) st.running = true
    if (st.running && !st.done) st.levelTime += dt
    if (st.twistlock) ux = uy = 0

    const dv = clamp(ux * P.trolleySpeed - st.trolleyV, -P.trolleyAccel * dt, P.trolleyAccel * dt)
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
    st.ropeV += clamp(-uy * vh - st.ropeV, -P.hoistAccel * dt, P.hoistAccel * dt)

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
      const seated = rest.kind === 'ground' || (cell?.row != null && Math.abs(offset) <= SEAT_TOLERANCE)
      const restInfo: Rest = { kind: rest.kind === 'water' ? 'ground' : rest.kind, row: cell?.row ?? null, seated, offset }
      if (!lastRest) landing(impact, seated, rest, offset)
      if (seated || Math.abs(offset) < EDGE_REST) st.swingV *= 0.86
      else st.swingV += Math.sign(offset) * 0.5 * dt
      st.rest = restInfo
      if (rest.kind !== 'ground' && rest.kind !== 'water' && Math.abs(st.trolleyX - bx) > DRAG_DIST) {
        const dir = Math.sign(st.trolleyX - bx)
        const nbx = bx + dir * Math.min(0.8 * dt, Math.abs(st.trolleyX - bx) - DRAG_DIST)
        st.swing = Math.asin(clamp((nbx - st.trolleyX) / st.rope, -0.95, 0.95))
        st.swingV = 0
        derive()
        if (!dragged) {
          dragged = true
          st.contacts++
          moveContacts++
          chain = 0
          emit({ type: 'drag', t: st.time })
        }
      }
    } else {
      st.rest = null
      dragged = false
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
      }
    }
    st.time += dt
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
      if (!(dt > 0)) return st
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

/** Lock/Unlock legality for the presentation: which button the player may press now, if any. */
export function lockOption(state: ShiftState, level: LevelData): 'lock' | 'unlock' | null {
  if (state.done || state.twistlock || !state.rest || !state.rest.seated || state.rest.row === null) return null
  if (state.load) return state.rest.row === level.jobs[state.jobIndex]?.target ? 'unlock' : null
  return state.rest.kind === 'stack' && state.bay[state.rest.row]! > 0 ? 'lock' : null
}
