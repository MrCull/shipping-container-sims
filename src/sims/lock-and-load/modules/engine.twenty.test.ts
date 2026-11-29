import { describe, expect, it } from 'vitest'
import type { Job, LevelData, Shift, Twenty } from '../types/engine'
import { createShift, guideTarget, landingTier, lockOption, LOCK_TIME, moveCells, STEP_S, TELESCOPE_TIME } from './engine'
import { BOX_H, BOX_HALF, DECK_Y, ROW_X } from './geometry'
import { bayPlan, surfaceBelow } from './guidance'
import { objectiveFor } from './presentation'
import { levelByNumber, medalsFrom } from './levels'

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

/** A one-job level with the box hanging 1.5 m above one box height at `x` (trolley free). */
function hangingAt(job: Omit<Job, 'from' | 'start'>, bay: number[], twenties: Twenty[], x: number): LevelData {
  return { ...attachedLevel(job, bay, twenties), hoistOnly: false, jobs: [{ ...job, from: 'attached', start: { x, bottom: DECK_Y + BOX_H + 1.5 } }] }
}

describe('a carried box meets neighbouring stacks by its real footprint (owner bug, L5)', () => {
  // The owner's L5 report: a box resting on the deck beside Row 03, the stick held a little down (slack rope) while
  // trolleying towards Row 03, was dragged (`DRAG_DIST`) along the deck straight into Row 03's box: the rest code moved
  // it without checking the stacks beside it. 20 ft into a 40 ft stack, 40 ft into a 20 ft pair, 20 ft into 20 ft.
  const cases: { name: string; job: Omit<Job, 'from' | 'start'>; twenties: Twenty[] }[] = [
    { name: '20 ft into a 40 ft stack', job: { kind: 'std', target: 5, size: 20, end: 'fore' }, twenties: [] },
    { name: '40 ft into a 20 ft pair', job: { kind: 'std', target: 5 }, twenties: [{ row: 4, tier: 0, end: 'fore' }, { row: 4, tier: 0, end: 'aft' }] },
    { name: '20 ft into a 20 ft stack', job: { kind: 'std', target: 5, size: 20, end: 'fore' }, twenties: [{ row: 4, tier: 0, end: 'fore' }] },
  ]
  it.each(cases)('a box resting on the deck is not dragged into the stack beside it: $name', ({ job, twenties }) => {
    for (const trolley of [-0.1, -0.3]) {
      const shift = createShift(hangingAt(job, [0, 0, 0, 0, 1, 0], twenties, ROW_X[5]! - 0.3))
      lowerToRest(shift)
      expect(shift.state.rest?.kind).toBe('deck')
      let inside = 0
      for (let i = 0; i < 7 / STEP_S; i++) {
        shift.dispatch({ type: 'input', trolley, hoist: shift.state.rest ? -0.05 : -0.4 })
        shift.tick(STEP_S)
        const s = shift.state
        const overlapX = ROW_X[4]! + BOX_HALF - (s.loadX - BOX_HALF)
        const overlapY = DECK_Y + BOX_H - s.bottomY
        if (overlapX > 0.02 && s.loadX + BOX_HALF > ROW_X[4]! - BOX_HALF) inside = Math.max(inside, Math.min(overlapX, overlapY))
      }
      expect(inside, `trolley ${trolley}`).toBeLessThan(0.05)
    }
  })

  it('a fore 20 ft box lowered over a row holding only an aft 20 ft box passes beside it to the deck', () => {
    // Row 03 is a neighbour here (the job targets Row 01), so only the footprint lets it pass.
    const lv = hangingAt({ kind: 'std', target: 3, size: 20, end: 'fore' }, [0, 0, 0, 0, 1, 0], [{ row: 4, tier: 0, end: 'aft' }], ROW_X[4]!)
    const shift = createShift(lv)
    lowerToRest(shift)
    expect(shift.state.rest?.kind).toBe('deck')
    expect(shift.state.bottomY).toBeCloseTo(DECK_Y, 1)
  })

  it('a 40 ft box lowered over a row holding a single 20 ft box lands on it', () => {
    const shift = createShift(hangingAt({ kind: 'std', target: 4 }, [0, 0, 0, 0, 1, 0], [{ row: 4, tier: 0, end: 'aft' }], ROW_X[4]!))
    lowerToRest(shift)
    expect(shift.state.rest?.kind).toBe('stack')
    expect(shift.state.bottomY).toBeCloseTo(DECK_Y + BOX_H, 1)
  })

  it('a fore 20 ft box lowered over a 40 ft box lands on it', () => {
    const shift = createShift(hangingAt({ kind: 'std', target: 3, size: 20, end: 'fore' }, [0, 0, 0, 0, 1, 0], [], ROW_X[4]!))
    lowerToRest(shift)
    expect(shift.state.rest?.kind).toBe('stack')
  })
})

describe('level 5, a bay of 20s, names the odd bays and the settle marker sees 20 ft ends', () => {
  it('every loaded cell holds a fore and an aft 20 ft box, and every move is a 20 ft load in bay 13 or 15', () => {
    const lv = levelByNumber(5)
    expect(lv.name).not.toMatch(/Forty/)
    expect(lv.jobs.every((j) => j.size === 20)).toBe(true)
    const shift = createShift(lv)
    lv.bay.forEach((h, row) => {
      for (let tier = 0; tier < h; tier++) expect(shift.state.twenties.filter((t) => t.row === row && t.tier === tier)).toHaveLength(2)
    })
    expect(bayPlan(shift.state, lv).title).toBe('Bay 13 · pick-up on truck')
    const carrying = { ...shift.state, load: { kind: 'std' as const, size: 20 as const } }
    expect(bayPlan(carrying, lv).title).toBe('Bay 13')
    expect(objectiveFor(carrying, lv)).toBe('Lower onto Bay 13 · Row 05 · Tier 82')
    const aft = { ...carrying, jobIndex: 1 }
    expect(bayPlan(aft, lv).title).toBe('Bay 15')
  })

  it('surfaceBelow: a fore 20 ft load sees the deck beside a lone aft 20 ft box, a 40 ft load sees its top', () => {
    const shift = createShift(attachedLevel({ kind: 'std', target: 4, size: 20, end: 'fore' }, [0, 0, 0, 0, 1, 0], [{ row: 4, tier: 0, end: 'aft' }]))
    expect(surfaceBelow(shift.state, ROW_X[4]!, 'fore')).toBeCloseTo(DECK_Y)
    expect(surfaceBelow(shift.state, ROW_X[4]!, 'aft')).toBeCloseTo(DECK_Y + BOX_H)
    expect(surfaceBelow(shift.state, ROW_X[4]!)).toBeCloseTo(DECK_Y + BOX_H)
  })
})
