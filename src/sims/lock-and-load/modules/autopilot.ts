/**
 * Lock & Load expert autopilot (LL8): the reference controller and the "Watch an expert" demo. Pure: it reads the
 * engine state and returns the actions a player could send (axis input, travel height, Lock), so the demo and the
 * headless reference runs drive the engine through exactly the player's seam.
 *
 * Behaviour (prototype baseline, PR #400): lift to travel height before travelling; trolley to the target while
 * following the swing to damp it (chase the swing); line up while still high; once settled (swing under 0.12 m,
 * aligned within 0.08 m) lower straight down, slowing to a soft landing; lock and unlock as soon as legal; lift a
 * little and re-align if resting off the slot.
 */
import type { LevelData, LevelResult, Shift, ShiftAction, ShiftState } from '../types/engine'
import { createShift, guideTarget, STEP_S } from './engine'

/** Settled enough to lower: swing (m), swing speed (m/s) and alignment (m). */
export const SETTLE_SWING = 0.12
export const SETTLE_SWING_V = 0.3
export const SETTLE_ALIGN = 0.08
/** Within this height (m) of the surface the descent pauses while the load is more than `LAND_ALIGN` (m) off. */
export const LAND_CHECK_H = 2
export const LAND_ALIGN = 0.15

/** The controller's memory between steps (which move it is on, and whether it has started the descent). */
export interface Autopilot {
  /** The actions for this step (at most a few), given the live engine state. */
  step(state: ShiftState): ShiftAction[]
}

/** The axis input that carries the load to `x` while chasing the swing, and whether it is settled over `x`. */
export function chase(s: ShiftState, x: number): { trolley: number; settled: boolean } {
  const sw = s.loadX - s.trolleyX
  const sv = s.rope * s.swingV * Math.cos(s.swing)
  const ex = x - s.trolleyX
  const vmax = Math.min(7, Math.sqrt(2 * 5 * 0.8 * Math.abs(ex)) + 0.05)
  const v = Math.max(-vmax, Math.min(vmax, 0.85 * ex)) + 1.1 * sw + 0.55 * sv
  const settled = Math.abs(sw) < SETTLE_SWING && Math.abs(sv) < SETTLE_SWING_V && Math.abs(x - s.loadX) < SETTLE_ALIGN
  return { trolley: Math.max(-1, Math.min(1, v / 7)), settled }
}

/** Hoist input for the descent onto `surface`: full speed high up, slowing to a soft landing. */
export function descentHoist(s: ShiftState, surface: number): number {
  return -Math.max(0.13, Math.min(1, 0.13 + 0.4 * (s.bottomY - surface - 0.4)))
}

/** The expert for one level: it follows the engine's guide target (the cell, the truck box or the empty chassis). */
export function createAutopilot(level: LevelData): Autopilot {
  let key = ''
  let landing = false
  return {
    step(s) {
      if (s.done || s.paused) return []
      const out: ShiftAction[] = []
      const k = `${s.jobIndex}:${s.load ? 1 : 0}`
      const g = guideTarget(s, level)
      if (k !== key) {
        key = k
        landing = false
        // A new move: lift to travel height first, unless already settled over the target (this step sends
        // nothing else, so a seat just locked is not pressed again).
        if (!g || !chase(s, g.x).settled || s.rest) return [{ type: 'auto', target: 'travel' }, { type: 'input', trolley: 0, hoist: 0 }]
      }
      if (!g) {
        // Nothing to go to yet (waiting for a truck): hold still at travel height.
        out.push({ type: 'input', trolley: chase(s, s.trolleyX).trolley, hoist: 0 })
        return out
      }
      const c = chase(s, g.x)
      let trolley = c.trolley
      let hoist = 0
      if (!landing && c.settled) landing = true
      if (s.auto) hoist = 0
      else if (s.rest && !s.rest.seated && s.rest.kind !== 'ground') {
        hoist = 0.6
        landing = false
      } else if (landing && !s.rest) {
        // Lower straight down; near the surface, pause the descent while the load drifts off the slot.
        const off = Math.abs(g.x - s.loadX)
        hoist = s.bottomY - g.surface < LAND_CHECK_H && off > LAND_ALIGN ? 0 : descentHoist(s, g.surface)
      }
      else if (s.rest) {
        trolley = 0
        if (s.rest.seated && !s.twistlock) out.push({ type: 'lock' })
      }
      out.push({ type: 'input', trolley, hoist })
      return out
    },
  }
}

/** Runs a level headless with the autopilot (no rendering) until it finishes or `maxS` sim seconds pass. */
export function runAutopilot(level: LevelData, maxS = 240): { shift: Shift; result: LevelResult | null } {
  const shift = createShift(level)
  const pilot = createAutopilot(level)
  const steps = Math.round(maxS / STEP_S)
  for (let i = 0; i < steps && !shift.state.done; i++) {
    for (const a of pilot.step(shift.state)) shift.dispatch(a)
    shift.tick(STEP_S)
  }
  return { shift, result: shift.state.result }
}
