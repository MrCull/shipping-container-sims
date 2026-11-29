import { beforeAll, describe, expect, it } from 'vitest'
import type { LevelData, Shift } from '../types/engine'
import { createShift, guideTarget, LOCK_TIME, STEP_S } from './engine'
import { BOX_H, CHASSIS_TOP, DECK_Y, ROW_X, TRUCK_X } from './geometry'
import { bayFrom, dischargeJob, LEVELS, stowCell } from './levels'
import { flyTo } from './testPilot'

const L4 = LEVELS[3]!

function run(shift: Shift, seconds: number, trolley = 0, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}
function lowerToRest(shift: Shift, hoist = -0.3): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist })
  for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
  run(shift, 0.1)
}

describe('level data: discharge', () => {
  it('level 4: two boxes off the deck in reverse stow order, top tier first, the second hazardous', () => {
    expect(L4.name).toBe('Coming Ashore')
    expect(L4.bay).toEqual(bayFrom(8))
    expect(L4.jobs.map((j) => [j.from, j.kind])).toEqual([
      ['deck', 'std'],
      ['deck', 'hazard'],
    ])
    // Each discharge job's box is the top of its row when its turn comes.
    const bay = L4.bay.slice()
    for (const job of L4.jobs) {
      expect(job.tier).toBe(bay[job.target]! - 1)
      bay[job.target]!--
    }
    expect(L4.jobs.map((j) => ({ row: j.target, tier: j.tier }))).toEqual([stowCell(7), stowCell(6)])
  })
})

describe('discharge cycle', () => {
  it('starts empty over the first box with an empty truck waiting in the lane', () => {
    const shift = createShift(L4)
    const row = L4.jobs[0]!.target
    expect(shift.state.load).toBeNull()
    expect(shift.state.trolleyX).toBe(ROW_X[row])
    expect(shift.state.truck).toEqual({ phase: 'parked', z: 0, box: null })
    expect(guideTarget(shift.state, L4)).toEqual({ x: ROW_X[row], surface: DECK_Y + 2 * BOX_H, row })
  })

  it('discharge order: a lower-tier box cannot be locked before the box above it is gone', () => {
    const row = stowCell(7).row
    const level: LevelData = { ...L4, jobs: [{ from: 'deck', kind: 'std', target: row, tier: 0 }, dischargeJob(8, 0, 'std')] }
    const early = createShift(level)
    lowerToRest(early)
    expect(early.state.rest).toMatchObject({ kind: 'stack', row, seated: true })
    expect(early.dispatch({ type: 'lock' })).toMatchObject({ ok: false, rejection: { code: 'not-top' } })

    // With the tier 84 box gone, the tier 82 box below it locks.
    const cleared = createShift({ ...level, bay: bayFrom(7) })
    lowerToRest(cleared)
    expect(cleared.dispatch({ type: 'lock' }).ok).toBe(true)
    run(cleared, LOCK_TIME + 0.05)
    expect(cleared.state.load).toEqual({ kind: 'std' })
    expect(cleared.state.bay[row]).toBe(0)
  })

  it('lands and unlocks on the empty chassis; the truck leaves loaded and an empty one arrives', () => {
    const shift = createShift(L4)
    lowerToRest(shift)
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    run(shift, LOCK_TIME + 0.05)
    expect(shift.state.load).toEqual({ kind: 'std' })
    expect(guideTarget(shift.state, L4)).toEqual({ x: TRUCK_X, surface: CHASSIS_TOP, row: null })
    // Unlock is refused anywhere but on the chassis: back down onto the deck cell it came from.
    lowerToRest(shift)
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(false)

    flyTo(shift, TRUCK_X, CHASSIS_TOP)
    expect(shift.state.load).toBeNull()
    expect(shift.state.truck).toEqual({ phase: 'parked', z: 0, box: { kind: 'std' } })
    expect(shift.events.at(-2)).toMatchObject({ type: 'unlock', row: null })
    expect(shift.events.at(-1)).toMatchObject({ type: 'moveComplete', kind: 'std' })
    expect(shift.state.jobIndex).toBe(1)

    run(shift, 0.5)
    expect(shift.state.truck.phase).toBe('parked')
    run(shift, 1.5, 0, 1)
    expect(shift.events.map((e) => e.type)).toContain('truckLeft')
    expect(shift.state.truck).toMatchObject({ phase: 'leave', box: { kind: 'std' } })
    for (let i = 0; i < 120 * 20 && !shift.events.some((e) => e.type === 'truckArrived'); i++) shift.tick(STEP_S)
    expect(shift.state.truck).toEqual({ phase: 'parked', z: 0, box: null })
  })
})

describe('level 4, Coming Ashore', () => {
  let shift: Shift
  beforeAll(() => {
    shift = createShift(L4)
    for (const job of L4.jobs) {
      flyTo(shift, ROW_X[job.target]!, DECK_Y + shift.state.bay[job.target]! * BOX_H)
      for (let i = 0; i < 120 * 15 && !(shift.state.truck.phase === 'parked' && !shift.state.truck.box); i++) {
        shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
        shift.tick(STEP_S)
      }
      flyTo(shift, TRUCK_X, CHASSIS_TOP)
    }
  })

  it('is playable to a medal: both boxes off the deck onto trucks', () => {
    const result = shift.state.result
    expect(result).not.toBeNull()
    expect(result!.hardImpacts).toBe(0)
    expect(result!.time).toBeLessThan(L4.medals.silver)
    expect(shift.state.bay).toEqual(bayFrom(6))
  })

  it('completes the jobs in turn; the hazardous box move reports clean or not for its bonus', () => {
    const moves = shift.events.filter((e) => e.type === 'moveComplete')
    expect(moves.map((e) => (e.type === 'moveComplete' ? e.kind : ''))).toEqual(['std', 'hazard'])
    expect(moves[1]).toHaveProperty('clean')
    // LL7 pays the hazardous bonus from the event: +50 only when that move was clean.
    const hazardClean = moves[1]!.type === 'moveComplete' && moves[1]!.clean
    expect(shift.state.score.earned.bonus).toBe(hazardClean ? 50 : 0)
    expect(shift.state.score.splits).toHaveLength(2)
    expect(shift.events.filter((e) => e.type === 'truckArrived')).toHaveLength(1)
    expect(shift.events.filter((e) => e.type === 'truckLeft')).toHaveLength(2)
  })
})
