import { beforeAll, describe, expect, it } from 'vitest'
import type { LevelResult } from '../types/engine'
import { createAutopilot, runAutopilot } from './autopilot'
import { createShift, STEP_S } from './engine'
import { LEVELS, MEDAL_FACTORS, MEDAL_STEP, medalsFrom } from './levels'

// One headless run per slice level (no rendering), shared by every test here: the four together take well under 1 s.
const runs = new Map<number, LevelResult | null>()
beforeAll(() => {
  for (const lv of LEVELS) runs.set(lv.n, runAutopilot(lv).result)
})

describe('expert autopilot: the reference controller', () => {
  for (const lv of LEVELS)
    it(`finishes level ${lv.n} with no contact, within the Gold time`, () => {
      const r = runs.get(lv.n)!
      expect(r).not.toBeNull()
      expect(r.contacts).toBe(0)
      expect(r.hardImpacts).toBe(0)
      expect(r.time).toBeLessThanOrEqual(lv.medals.gold)
      expect(['gold', 'master']).toContain(r.medal)
    })

  it('recorded B is the autopilot time and every medal time is the B-derived value within the rounding', () => {
    for (const lv of LEVELS) {
      const b = runs.get(lv.n)!.time
      expect(Math.abs(lv.reference - b), `level ${lv.n} B ${b.toFixed(2)}`).toBeLessThanOrEqual(0.05)
      expect(lv.medals).toEqual(medalsFrom(lv.reference))
      for (const m of ['master', 'gold', 'silver'] as const)
        expect(Math.abs(lv.medals[m] - MEDAL_FACTORS[m] * b), `level ${lv.n} ${m}`).toBeLessThanOrEqual(MEDAL_STEP / 2 + 0.06)
    }
  })

  it('sends only player actions and nothing while paused', () => {
    const lv = LEVELS[1]!
    const shift = createShift(lv)
    const pilot = createAutopilot(lv)
    const types = new Set<string>()
    for (let i = 0; i < 240; i++) {
      for (const a of pilot.step(shift.state)) {
        types.add(a.type)
        shift.dispatch(a)
      }
      shift.tick(STEP_S)
    }
    expect([...types].every((t) => ['input', 'auto', 'lock'].includes(t))).toBe(true)
    shift.dispatch({ type: 'pause', paused: true })
    expect(pilot.step(shift.state)).toEqual([])
  })
})
