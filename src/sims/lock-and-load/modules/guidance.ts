/**
 * Lock & Load destination guidance (LL6, #408): pure view logic over the engine state, no DOM, timers or Three.js.
 * The renderer places the 3D guides and the Vue HUD draws the bay plan, alignment bar, nudges, edge pointer and
 * height gauge from what these functions return. Guidance is white with dark outlines, never a container colour.
 */
import type { BayEnd, LevelData, ShiftState } from '../types/engine'
import { guideTarget, jobSize, landingTier, lockOption, moveCells, SEAT_TOLERANCE, travelBottom } from './engine'
import { BOX_HALF, CHASSIS_HALF, CHASSIS_TOP, DECK_Y, BOX_H, ROW_GAP, ROW_LABELS, ROW_X, tierLabel, TRUCK_X } from './geometry'
import { S } from './strings'

/** The player's Guidance setting. */
export type GuidanceSetting = 'full' | 'light' | 'off'
export const GUIDANCE_SETTINGS: readonly GuidanceSetting[] = ['full', 'light', 'off']
/** Levels per chapter: chapter 1 is levels 1 to 6. */
export const CHAPTER_LEVELS = 6
export const chapterOf = (level: number): number => Math.max(1, Math.ceil(level / CHAPTER_LEVELS))

/** Which guidance items show. The ghost box (or pick frame), corner posts, arrow, footprint, bay plan and height
 * gauge always show; the rest thin out after chapter 1 and with the setting. */
export interface GuidanceItems {
  aligner: boolean
  nudges: boolean
  travelLine: boolean
  settleMarker: boolean
  edgePointer: boolean
}

/** Full in chapter 1: everything. Full after chapter 1: the alignment bar, settle marker and edge pointer (nudges
 * and the travel line drop). Light: the settle marker and edge pointer only. Off: none of them. */
export function guidanceItems(setting: GuidanceSetting, level: number): GuidanceItems {
  if (setting === 'off') return { aligner: false, nudges: false, travelLine: false, settleMarker: false, edgePointer: false }
  if (setting === 'light') return { aligner: false, nudges: false, travelLine: false, settleMarker: true, edgePointer: true }
  const first = chapterOf(level) === 1
  return { aligner: true, nudges: first, travelLine: first, settleMarker: true, edgePointer: true }
}

/** The alignment bar shows within this distance of the target across the quay (m) and height above it (m). */
export const ALIGNER_NEAR_X = 2.6
export const ALIGNER_NEAR_Y = 7
/** The bar's half-range (m): its scale is stretched near the centre (square root). */
export const ALIGNER_RANGE = 1.5
/** "Hold, let the swing settle" while the box and the trolley differ by more than this (m). */
export const SWING_SETTLED = 0.12
/** Nudges show below this height above the target (m) when the trolley needs a correction. */
export const NUDGE_HEIGHT = 2.5

/** Where an offset `d` (m, box or trolley minus target) sits on the bar, 0..100 %, centre 50. */
export function alignerPos(d: number): number {
  return 50 + Math.sign(d) * Math.sqrt(Math.min(1, Math.abs(d) / ALIGNER_RANGE)) * 50
}
/** Widths (% of the bar) of the ±25 cm seating band and the ±5 cm Perfect band. */
export const ALIGNER_SEAT_BAND = 2 * (alignerPos(SEAT_TOLERANCE) - 50)
export const ALIGNER_PERFECT_BAND = 2 * (alignerPos(0.05) - 50)

export interface AlignerView {
  message: string
  tone: 'go' | 'warn' | 'plain'
  /** ▼ the box now, % along the bar. */
  load: number
  /** ◇ where the box settles under the trolley, % along the bar; null (hidden) while the box rests off the slot. */
  settle: number | null
}

/** Box (or empty spreader) resting on something other than the ground, not seated. */
function restingOff(state: ShiftState): boolean {
  return !!state.rest && state.rest.kind !== 'ground' && !state.rest.seated
}

function near(state: ShiftState, level: LevelData): { x: number; surface: number } | null {
  const g = guideTarget(state, level)
  if (!g || state.done || state.twistlock || state.truck.phase === 'leave') return null
  if (Math.abs(state.loadX - g.x) >= ALIGNER_NEAR_X || state.bottomY - g.surface >= ALIGNER_NEAR_Y) return null
  return g
}

/** The close-in alignment bar: one instruction at a time, or null when away from the target. */
export function alignerView(state: ShiftState, level: LevelData): AlignerView | null {
  const g = near(state, level)
  if (!g) return null
  const dL = state.loadX - g.x
  const dS = state.trolleyX - g.x
  const off = restingOff(state)
  const view = (message: string, tone: AlignerView['tone']): AlignerView => ({
    message,
    tone,
    load: alignerPos(dL),
    settle: off ? null : alignerPos(dS),
  })
  const option = lockOption(state, level)
  if (option) return view(S.alignSeated(option === 'lock' ? S.lock : S.unlock), 'go')
  if (off) return view(S.alignLiftThen(dL > 0 ? 'left' : 'right', Math.abs(dL).toFixed(2)), 'warn')
  if (Math.abs(dS) > SEAT_TOLERANCE) return view(S.alignTrolley(dS > 0 ? 'left' : 'right', Math.abs(dS).toFixed(2)), 'plain')
  if (Math.abs(dL - dS) > SWING_SETTLED) return view(S.alignHold, 'plain')
  return view(S.alignLower, 'go')
}

/** Nudge arrows beside the box when it needs a sideways correction close to the slot: the direction to move. */
export function nudgeDir(state: ShiftState, level: LevelData): 'left' | 'right' | null {
  const g = near(state, level)
  if (!g || lockOption(state, level)) return null
  const off = restingOff(state)
  const dS = state.trolleyX - g.x
  if (!off && !(state.bottomY - g.surface < NUDGE_HEIGHT && Math.abs(dS) > SEAT_TOLERANCE)) return null
  const d = off ? state.loadX - g.x : dS
  return d > 0 ? 'left' : 'right'
}

/** The "where it settles" marker: under the trolley near the target, on the highest surface below the box. */
export function settleMarker(state: ShiftState, level: LevelData): { x: number; y: number } | null {
  if (!near(state, level) || restingOff(state)) return null
  const x = state.trolleyX
  const job = level.jobs[state.jobIndex]
  const y = surfaceBelow(state, x, state.load?.size === 20 ? (job?.end ?? 'fore') : null)
  return { x, y }
}

/** Whether a tier holds 20 ft boxes and none at `end`, so a 20 ft load at `end` misses it. */
function blocksNot(state: ShiftState, row: number, tier: number, end: BayEnd): boolean {
  const halves = state.twenties.filter((w) => w.row === row && w.tier === tier)
  return halves.length > 0 && !halves.some((w) => w.end === end)
}

/** The highest landing surface (stack top, deck, truck box or chassis, else the ground) under a box centred at
 * `x` and not above its underside: where the settle marker and the footprint sit. */
export function surfaceBelow(state: ShiftState, x: number, end: BayEnd | null = null): number {
  let y = 0
  const overlaps = (cx: number, half: number) => x + BOX_HALF > cx - half && x - BOX_HALF < cx + half
  state.bay.forEach((h, row) => {
    // A 20 ft load at `end` passes beside a tier holding only a 20 ft box at the other end (LL12).
    let t = h
    while (end && t > 0 && blocksNot(state, row, t - 1, end)) t--
    const top = DECK_Y + t * BOX_H
    if (overlaps(ROW_X[row]!, BOX_HALF) && top <= state.bottomY + 0.05) y = Math.max(y, top)
  })
  if (state.truck.phase === 'parked' && overlaps(TRUCK_X, CHASSIS_HALF)) {
    const top = state.truck.box ? CHASSIS_TOP + BOX_H : CHASSIS_TOP
    if (top <= state.bottomY + 0.05) y = Math.max(y, top)
  }
  return y
}

/** The dashed travel line's height (box underside at travel height) while carrying, or null. */
export function travelLineY(state: ShiftState, level: LevelData): number | null {
  if (!state.load || state.done || level.hoistOnly) return null
  return travelBottom(state)
}

/** The height gauge in the cab view: the drop to the landing surface. */
export function heightGauge(state: ShiftState, level: LevelData): { value: string; fill: number } | null {
  const g = guideTarget(state, level)
  if (!g || state.done) return null
  const h = Math.max(0, state.bottomY - g.surface)
  return { value: h.toFixed(1), fill: Math.min(100, (h / 14) * 100) }
}

/** The edge pointer's label: the slot while carrying, the box while empty. */
export function edgeLabel(state: ShiftState): string {
  return state.load ? S.edgeSlot : S.edgeBox
}

/**
 * Where an off-screen point goes on the edge of a `w` by `h` view (CSS pixels): `x`, `y` its projected position,
 * `behind` when it is behind the camera. Null when it is on screen (inside `margin`). `angle` (rad) points at it.
 */
export function edgePointer(x: number, y: number, behind: boolean, w: number, h: number, margin = 34): { x: number; y: number; angle: number } | null {
  const off = behind || x < margin || x > w - margin || y < margin || y > h - margin
  if (!off) return null
  if (behind) {
    x = w - x
    y = h - y
  }
  const cx = w / 2
  const cy = h / 2
  const dx = x - cx
  const dy = y - cy
  const k = Math.min((w / 2 - margin * 1.6) / Math.abs(dx || 1e-6), (h / 2 - margin) / Math.abs(dy || 1e-6))
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) }
}

/** One row column of the bay plan. */
export interface BayPlanRow {
  label: string
  /** Boxes on deck in this row. */
  height: number
  /** The 20 ft boxes in this row (LL12): tier index and end, drawn as half cells (fore left, aft right). */
  twenties: { tier: number; end: BayEnd }[]
}
export interface BayPlanView {
  /** `Bay 14`, with ` · pick-up on truck` while the empty spreader goes to a truck box. */
  title: string
  /** The target cell's label (`Row 01 · Tier 84`), or null. */
  head: string | null
  rows: BayPlanRow[]
  /** The target cell on the plan: row index and tier index (0 is tier 82), or null (the truck). */
  target: { row: number; tier: number; end?: BayEnd } | null
  /** The marker over the row the load is above (column position, 0 is row index 0's centre), green when `hit`
   * (within ±25 cm of the target cell); `'left'` when the load is landside of the bay, null when waterside of it. */
  marker: { col: number; hit: boolean } | 'left' | null
}

/** The bay plan: bay 14 with real row labels, the target cell and tier, and the row the load is over. */
export function bayPlan(state: ShiftState, level: LevelData): BayPlanView {
  const job = level.jobs[state.jobIndex]
  const cells = moveCells(state, level)
  let target: BayPlanView['target'] = null
  if (job && cells) {
    if (job.from === 'deck' && !state.load) target = { row: job.target, tier: job.tier ?? state.bay[job.target]! - 1 }
    else if (job.from !== 'deck') {
      const end = job.size === 20 ? (job.end ?? 'fore') : null
      target = { row: job.target, tier: landingTier(state, job.target, jobSize(job), end), ...(end ? { end } : {}) }
    }
  }
  const col = (state.loadX - ROW_X[0]!) / ROW_GAP
  let marker: BayPlanView['marker'] = null
  if (col > -0.6 && col < 5.6) {
    marker = { col, hit: !!target && Math.abs(state.loadX - ROW_X[target.row]!) <= SEAT_TOLERANCE }
  } else if (col <= -0.6) marker = 'left'
  const pickup = !state.load && job?.from === 'truck'
  // A 20 ft move is named by the odd bay of its half (fore 13, aft 15), from the pick-up on.
  const twentyEnd = job && job.from !== 'deck' && job.size === 20 ? (job.end ?? 'fore') : null
  return {
    title: twentyEnd ? (pickup ? S.bayTitlePickup20(twentyEnd) : S.bay20(twentyEnd)) : pickup ? S.bayTitlePickup : S.bayTitle,
    head: target ? S.cellName(ROW_LABELS[target.row]!, tierLabel(target.tier)) + (target.end ? S.cellEnd(target.end) : '') : null,
    rows: state.bay.map((height, i) => ({
      label: ROW_LABELS[i]!,
      height,
      twenties: state.twenties.filter((t) => t.row === i).map(({ tier, end }) => ({ tier, end })),
    })),
    target,
    marker,
  }
}
