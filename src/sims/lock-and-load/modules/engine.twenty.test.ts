import { describe, expect, it } from 'vitest'
import type { Job, LevelData, Shift, Twenty } from '../types/engine'
import { createShift, guideTarget, landingTier, lockOption, LOCK_TIME, STEP_S, TELESCOPE_TIME } from './engine'
import { BOX_H, DECK_Y, ROW_X } from './geometry'
import { bayPlan } from './guidance'
import { levelByNumber, medalsFrom } from './levels'
import { moveCells } from './presentation'

function run(shift: Shift, seconds: number, trolley = 0, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}
function lowerToRest(shift: Shift): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist: -0.3 })
  for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
  run(shift, 0.1)
}
/** A one-job level with the box hanging 1.5 m above the target row's stack. */
function attachedLevel(job: Omit<Job, 'from' | 'start'>, bay: number[], twenties: Twenty[] = []): LevelData {
  const h = Math.max(...bay)
  return {
    n: 99,
    name: 'test',
    hoistOnly: true,
    bay,
    twenties,
    jobs: [{ ...job, from: 'attached', start: { x: ROW_X[job.target]!, bottom: DECK_Y + h * BOX_H + 1.5 } }],
    reference: 10,
    medals: medalsFrom(10),
  }
}

describe('20 ft boxes: a 20 ft box seats only in a 20 ft position', () => {
  it('seats on the deck and takes the fore half of the 40 ft bay', () => {
    const shift = createShift(attachedLevel({ kind: 'std', target: 2, size: 20, end: 'fore' }, [0, 0, 0, 0, 0, 0]))
    expect(shift.state.load).toEqual({ kind: 'std', size: 20 })
    expect(shift.state.spreader.length).toBe(20)
    lowerToRest(shift)
    expect(shift.state.rest?.seated).toBe(true)
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    run(shift, LOCK_TIME + 0.05)
    expect(shift.state.twenties).toEqual([{ row: 2, tier: 0, end: 'fore' }])
    expect(shift.state.bay[2]).toBe(1)
  })

  it('lands beside a single 20 ft box at the other end, on the same tier', () => {
    const shift = createShift(attachedLevel({ kind: 'std', target: 2, size: 20, end: 'aft' }, [0, 0, 1, 0, 0, 0], [{ row: 2, tier: 0, end: 'fore' }]))
    expect(landingTier(shift.state, 2, 20, 'aft')).toBe(0)
    lowerToRest(shift)
    expect(shift.state.bottomY).toBeCloseTo(DECK_Y, 1)
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    run(shift, LOCK_TIME + 0.05)
    expect(shift.state.twenties).toHaveLength(2)
    expect(shift.state.bay[2]).toBe(1)
  })

  it('does not seat on a 40 ft box: unlock is refused', () => {
    const shift = createShift(attachedLevel({ kind: 'std', target: 3, size: 20, end: 'fore' }, [0, 0, 0, 1, 0, 0]))
    lowerToRest(shift)
    expect(shift.state.rest?.row).toBe(3)
    expect(shift.state.rest?.seated).toBe(false)
    const r = shift.dispatch({ type: 'lock' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.rejection.code).toBe('not-supported')
  })
})

describe('20 ft boxes: a 40 ft box needs both 20 ft halves', () => {
  it('a 40 ft box cannot land on a single 20 ft box', () => {
    const shift = createShift(attachedLevel({ kind: 'std', target: 2 }, [0, 0, 1, 0, 0, 0], [{ row: 2, tier: 0, end: 'aft' }]))
    lowerToRest(shift)
    expect(shift.state.rest?.seated).toBe(false)
    const r = shift.dispatch({ type: 'lock' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.rejection.code).toBe('not-supported')
  })

  it('a 40 ft box seats on a pair of 20 ft boxes', () => {
    const pair: Twenty[] = [
      { row: 2, tier: 0, end: 'fore' },
      { row: 2, tier: 0, end: 'aft' },
    ]
    const shift = createShift(attachedLevel({ kind: 'std', target: 2 }, [0, 0, 1, 0, 0, 0], pair))
    lowerToRest(shift)
    expect(shift.state.rest?.seated).toBe(true)
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
  })
})

describe('the telescoping spreader: its length must match the box to lock', () => {
  it('telescopes from 40 ft to 20 ft by itself before the pick, and only then locks', () => {
    const lv = levelByNumber(5)
    const shift = createShift(lv)
    expect(lv.jobs[0]!.size).toBe(20)
    expect(shift.state.spreader.length).toBe(40)
    shift.tick(STEP_S)
    expect(shift.state.spreader.telescope?.to).toBe(20)
    // Mid-telescope, seated on the box: no Lock.
    const seated = { ...shift.state, rest: { kind: 'truck' as const, row: null, seated: true, offset: 0 } }
    expect(lockOption(seated, lv)).toBeNull()
    expect(lockOption({ ...seated, spreader: { length: 20, telescope: null } }, lv)).toBe('lock')
    run(shift, TELESCOPE_TIME)
    expect(shift.state.spreader).toEqual({ length: 20, telescope: null })
    lowerToRest(shift)
    shift.state.spreader.length = 40 // a stuck spreader: the lock is refused with the reason
    const r = shift.dispatch({ type: 'lock' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.rejection.code).toBe('spreader')
    shift.state.spreader.length = 20
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    run(shift, LOCK_TIME + 0.05)
    expect(shift.state.load).toEqual({ kind: lv.jobs[0]!.kind, size: 20 })
  })
})

describe('20 ft cells in the guidance and the bay plan', () => {
  it('aims at the free half of the bay, beside the single 20 ft box, and names its end', () => {
    const lv = attachedLevel({ kind: 'std', target: 2, size: 20, end: 'aft' }, [0, 0, 1, 0, 0, 0], [{ row: 2, tier: 0, end: 'fore' }])
    const shift = createShift(lv)
    expect(guideTarget(shift.state, lv)?.surface).toBeCloseTo(DECK_Y)
    const plan = bayPlan(shift.state, lv)
    expect(plan.target).toEqual({ row: 2, tier: 0, end: 'aft' })
    expect(plan.head).toBe('Row 02 · Tier 82 · 20 ft aft')
    expect(plan.rows[2]!.twenties).toEqual([{ tier: 0, end: 'fore' }])
    expect(moveCells(shift.state, lv)?.to).toEqual({ row: '02', tier: '82' })
  })
})
