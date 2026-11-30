/**
 * Test helper for Lock & Load unit tests (not shipped: only test files import it). A chase-the-swing controller
 * that plays the engine through its public seam, as a careful player would, from the expert autopilot's parts
 * (modules/autopilot.ts) but aimed at a given point.
 */
import type { Shift } from '../types/engine'
import { chase, descentHoist } from './autopilot'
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
    const c = chase(s, x)
    let trolley = c.trolley
    let hoist = 0
    if (!landing && c.settled) landing = true
    if (s.auto) hoist = 0
    else if (s.rest && !s.rest.seated && s.rest.kind !== 'ground') {
      hoist = 0.6
      landing = false
    } else if (landing && !s.rest) hoist = descentHoist(s, surface)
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
