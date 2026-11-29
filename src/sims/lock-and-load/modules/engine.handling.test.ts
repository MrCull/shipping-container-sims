/** LL2 (#404): contacts, edge rest, drag, travel and approach height, pause and level 2, through the engine seam. */
import { describe, expect, it } from 'vitest'
import type { LevelData, Shift } from '../types/engine'
import { APPROACH_HEIGHT, autoRope, createShift, routeTop, SEAT_TOLERANCE, STEP_S, TRAVEL_CLEARANCE, TRAVEL_ROPE } from './engine'
import { BOX_H, BOX_HALF, DECK_Y, HEADBLOCK_TO_BOTTOM, ROW_X, SHEAVE_Y } from './geometry'
import { LEVELS } from './levels'

const L2 = LEVELS[1]!

function level(job: Partial<LevelData['jobs'][number]> & { x: number; bottom: number }, bay = [1, 0, 0, 0, 0, 0]): LevelData {
  const { x, bottom, ...rest } = job
  return { ...L2, bay, jobs: [{ from: 'attached', kind: 'std', target: 2, start: { x, bottom }, ...rest }] }
}

function run(shift: Shift, seconds: number, trolley = 0, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}

function lowerToRest(shift: Shift, hoist = -0.3): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist })
  for (let i = 0; i < 4000 && !shift.state.rest; i++) shift.tick(STEP_S)
  run(shift, 0.1)
}

/** Drives the box sideways into the row-0 stack at trolley input `u`; returns the box speed into the stack just
 * before the contact and its speed away from it just after. */
function sideImpact(u: number, loaded = true, startX = 1): { before: number; after: number; shift: Shift } {
  // The rope is sized for a loaded start; an empty spreader starts a box height lower so it meets the stack too.
  const shift = createShift(level({ x: startX, bottom: loaded ? 4.4 : 4.4 - BOX_H }))
  if (!loaded) shift.state.load = null
  const face = ROW_X[0]! - BOX_HALF
  shift.dispatch({ type: 'input', trolley: u, hoist: 0 })
  let prev = shift.state.loadX
  let before = 0
  for (let i = 0; i < 6000; i++) {
    shift.tick(STEP_S)
    const v = (shift.state.loadX - prev) / STEP_S
    prev = shift.state.loadX
    if (shift.state.loadX + BOX_HALF >= face - 0.01) {
      shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
      shift.tick(STEP_S)
      const after = -(shift.state.loadX - prev) / STEP_S
      return { before, after, shift }
    }
    before = v
  }
  throw new Error('no contact')
}

describe('side contacts are near-inelastic', () => {
  it('does not rebound below 0.5 m/s', () => {
    const { before, after } = sideImpact(0.05)
    expect(before).toBeGreaterThan(0.1)
    expect(before).toBeLessThan(0.5)
    expect(after).toBeLessThan(0.02)
  })

  it('rebounds at most about 15 % of the impact speed above 0.5 m/s', () => {
    const { before, after } = sideImpact(0.2)
    expect(before).toBeGreaterThan(0.5)
    expect(after).toBeGreaterThan(0)
    expect(after).toBeLessThanOrEqual(0.15 * before + 0.05)
  })
})

describe('contact tiers', () => {
  it('a light contact is a claim, not a hard impact', () => {
    const { shift } = sideImpact(0.2)
    expect(shift.events.filter((e) => e.type === 'contact')).toHaveLength(1)
    expect(shift.state).toMatchObject({ contacts: 1, hardImpacts: 0 })
  })

  it('above 2.4 m/s loaded is a hard impact; the empty spreader takes up to 3.6 m/s as a light contact', () => {
    const loaded = sideImpact(0.5, true, -12)
    expect(loaded.before).toBeGreaterThan(2.4)
    expect(loaded.before).toBeLessThan(3.6)
    expect(loaded.shift.state.hardImpacts).toBe(1)
    const empty = sideImpact(0.5, false, -12)
    expect(empty.shift.state).toMatchObject({ contacts: 1, hardImpacts: 0 })
    const emptyFast = sideImpact(0.75, false, -20)
    expect(emptyFast.before).toBeGreaterThan(3.6)
    expect(emptyFast.shift.state.hardImpacts).toBe(1)
  })
})

describe('edge rest and drag', () => {
  it('a box landing 0.6 m off a stack rests on the cones unseated and does not slide', () => {
    const shift = createShift(level({ x: ROW_X[0]! + 0.6, bottom: DECK_Y + BOX_H + 3 }))
    lowerToRest(shift)
    expect(shift.state.rest).toMatchObject({ kind: 'stack', row: 0, seated: false })
    const x = shift.state.loadX
    run(shift, 3)
    expect(shift.state.rest).toMatchObject({ kind: 'stack', seated: false })
    expect(Math.abs(shift.state.loadX - x)).toBeLessThan(0.01)
    expect(Math.abs(shift.state.rest!.offset)).toBeGreaterThan(SEAT_TOLERANCE)
  })

  it('beyond about 1 m off it slides off the stack slowly', () => {
    const shift = createShift(level({ x: ROW_X[0]! + 1.1, bottom: DECK_Y + BOX_H + 3 }))
    lowerToRest(shift)
    expect(shift.state.rest).toMatchObject({ kind: 'stack' })
    const x = shift.state.loadX
    run(shift, 0.5)
    expect(shift.state.loadX - x).toBeGreaterThan(0.005)
    expect(shift.state.loadX - x).toBeLessThan(0.5)
    run(shift, 6)
    expect(shift.state.rest?.kind).not.toBe('stack')
  })

  it('moving the trolley more than 1.3 m from a resting box drags it, once per landing', () => {
    const shift = createShift(level({ x: ROW_X[2]!, bottom: DECK_Y + 2 }))
    lowerToRest(shift)
    expect(shift.state.rest).toMatchObject({ kind: 'deck', seated: true })
    // Slack rope (the hoist still paying out) keeps the box down while the trolley moves away and back.
    run(shift, 1.5, 0.3, -0.2)
    run(shift, 1.5, -0.3, -0.2)
    run(shift, 1.5, 0.3, -0.2)
    const drags = () => shift.events.filter((e) => e.type === 'drag').length
    expect(drags()).toBe(1)
    expect(shift.state.rest).not.toBeNull()
    run(shift, 1, 0, 1)
    expect(shift.state.rest).toBeNull()
    lowerToRest(shift)
    expect(shift.state.rest?.kind).toBe('deck')
    run(shift, 1.5, -0.3, -0.2)
    expect(drags()).toBe(2)
  })
})

describe('travel and approach height', () => {
  it('the travel target clears the highest stack on the route by 2.4 m with a rope of 10 m or shorter', () => {
    const tall = createShift(level({ x: -15, bottom: 4 }, [0, 3, 1, 0, 0, 0]))
    const rope = autoRope(tall.state, L2, 'travel')!
    const bottom = SHEAVE_Y - rope - HEADBLOCK_TO_BOTTOM - BOX_H
    expect(routeTop(tall.state)).toBeCloseTo(DECK_Y + 3 * BOX_H)
    expect(bottom).toBeGreaterThanOrEqual(DECK_Y + 3 * BOX_H + TRAVEL_CLEARANCE - 1e-9)
    expect(rope).toBeLessThanOrEqual(TRAVEL_ROPE)

    expect(tall.dispatch({ type: 'auto', target: 'travel' }).ok).toBe(true)
    run(tall, 6)
    expect(tall.state.auto).toBeNull()
    expect(tall.state.rope).toBeLessThanOrEqual(TRAVEL_ROPE)
    expect(tall.state.bottomY).toBeGreaterThan(DECK_Y + 3 * BOX_H + TRAVEL_CLEARANCE - 0.1)
  })

  it('flick down drops to about 1.8 m above the target; manual hoist input cancels an auto move', () => {
    const shift = createShift(L2)
    shift.dispatch({ type: 'auto', target: 'approach' })
    run(shift, 6)
    expect(shift.state.bottomY).toBeCloseTo(DECK_Y + APPROACH_HEIGHT, 0)

    const cancel = createShift(L2)
    cancel.dispatch({ type: 'auto', target: 'travel' })
    run(cancel, 0.3)
    expect(cancel.state.auto).not.toBeNull()
    run(cancel, 0.1, 0, -1)
    expect(cancel.state.auto).toBeNull()
  })
})

describe('pause', () => {
  it('holds the clock and the state exactly, releases input, and rejects input until resumed', () => {
    const shift = createShift(L2)
    run(shift, 1.5, 1, 0.5)
    expect(shift.dispatch({ type: 'pause', paused: true }).ok).toBe(true)
    const before = JSON.stringify(shift.state)
    for (let i = 0; i < 240; i++) shift.tick(STEP_S)
    expect(JSON.stringify(shift.state)).toBe(before)
    expect(shift.state.input).toEqual({ trolley: 0, hoist: 0 })
    expect(shift.dispatch({ type: 'input', trolley: 1, hoist: 0 })).toMatchObject({ ok: false, rejection: { code: 'paused' } })
    expect(shift.dispatch({ type: 'auto', target: 'travel' })).toMatchObject({ ok: false, rejection: { code: 'paused' } })
    shift.dispatch({ type: 'pause', paused: false })
    const t = shift.state.levelTime
    run(shift, 0.5, 1, 0)
    expect(shift.state.levelTime).toBeCloseTo(t + 0.5, 6)
  })
})

describe('level 2, Across the Quay', () => {
  it('starts with a standard box over the truck lane, targeting the next cell of the stow sequence', () => {
    const shift = createShift(L2)
    expect(shift.state.load).toEqual({ kind: 'std' })
    expect(shift.state.loadX).toBe(-15)
    expect(L2.bay.filter((h) => h > 0)).toHaveLength(3)
    expect(L2.jobs[0]!.target).toBe(1)
    expect(L2.bay[1]).toBe(0)
  })

  it('shows the one-time swing hint when a long rope swings far', () => {
    const shift = createShift(L2)
    run(shift, 1.5, 1)
    run(shift, 1.5, -1)
    expect(shift.state.swingHintAt).not.toBeNull()
  })

  it('is playable to a medal: travel height, trolley across, approach, land and unlock', () => {
    const shift = createShift(L2)
    const tx = ROW_X[1]!
    shift.dispatch({ type: 'auto', target: 'travel' })
    let landing = false
    for (let i = 0; i < 120 * 40 && !shift.state.done; i++) {
      const s = shift.state
      const sw = s.loadX - s.trolleyX
      const sv = s.rope * s.swingV * Math.cos(s.swing)
      const ex = tx - s.trolleyX
      const vmax = Math.min(7, Math.sqrt(2 * 5 * 0.8 * Math.abs(ex)) + 0.05)
      const v = Math.max(-vmax, Math.min(vmax, 0.85 * ex)) + 1.1 * sw + 0.55 * sv
      let trolley = Math.max(-1, Math.min(1, v / 7))
      let hoist = 0
      if (!landing && Math.abs(sw) < 0.12 && Math.abs(sv) < 0.3 && Math.abs(tx - s.loadX) < 0.08) landing = true
      if (s.auto) hoist = 0
      else if (landing && !s.rest) {
        const h = s.bottomY - DECK_Y
        hoist = -Math.max(0.13, Math.min(1, 0.13 + 0.4 * (h - 0.4)))
      } else if (s.rest) {
        trolley = 0
        if (s.rest.seated && !s.twistlock) shift.dispatch({ type: 'lock' })
      }
      shift.dispatch({ type: 'input', trolley, hoist })
      shift.tick(STEP_S)
    }
    const result = shift.state.result
    expect(result).not.toBeNull()
    expect(result!.hardImpacts).toBe(0)
    expect(['silver', 'gold', 'master']).toContain(result!.medal)
    expect(shift.state.bay[1]).toBe(1)
  })
})
