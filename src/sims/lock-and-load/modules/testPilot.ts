/**
 * Test helper for Lock & Load unit tests (not shipped: only test files import it). A chase-the-swing controller
 * that plays the engine through its public seam, as a careful player would.
 */
import type { Shift } from '../types/engine'
import { STEP_S } from './engine'

/** A chase-the-swing controller: lift to travel height, carry over `x`, lower softly, press Lock/Unlock when seated
 * (or, with `press` false, stop there). */
export function flyTo(shift: Shift, x: number, surface: number, maxS = 40, press = true): void {
  shift.dispatch({ type: 'auto', target: 'travel' })
  let landing = false
  const job = shift.state.jobIndex
  const hadLoad = !!shift.state.load
  for (let i = 0; i < 120 * maxS; i++) {
    const s = shift.state
    if (s.done || s.jobIndex !== job || !!s.load !== hadLoad) break
    const sw = s.loadX - s.trolleyX
    const sv = s.rope * s.swingV * Math.cos(s.swing)
    const ex = x - s.trolleyX
    const vmax = Math.min(7, Math.sqrt(2 * 5 * 0.8 * Math.abs(ex)) + 0.05)
    const v = Math.max(-vmax, Math.min(vmax, 0.85 * ex)) + 1.1 * sw + 0.55 * sv
    let trolley = Math.max(-1, Math.min(1, v / 7))
    let hoist = 0
    if (!landing && Math.abs(sw) < 0.12 && Math.abs(sv) < 0.3 && Math.abs(x - s.loadX) < 0.08) landing = true
    if (s.auto) hoist = 0
    else if (s.rest && !s.rest.seated && s.rest.kind !== 'ground') {
      hoist = 0.6
      landing = false
    } else if (landing && !s.rest) hoist = -Math.max(0.13, Math.min(1, 0.13 + 0.4 * (s.bottomY - surface - 0.4)))
    else if (s.rest) {
      trolley = 0
      if (s.rest.seated && !press) {
        shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
        return
      }
      if (s.rest.seated && !s.twistlock) shift.dispatch({ type: 'lock' })
    }
    shift.dispatch({ type: 'input', trolley, hoist })
    shift.tick(STEP_S)
  }
}
