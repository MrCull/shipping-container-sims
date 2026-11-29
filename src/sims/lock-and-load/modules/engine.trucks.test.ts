import { beforeAll, describe, expect, it } from 'vitest'
import type { Shift, ShiftEvent } from '../types/engine'
import { createShift, guideTarget, LOCK_TIME, STEP_S, TRUCK_CLEAR } from './engine'
import { CHASSIS_TOP, DECK_Y, ROW_X, TRUCK_X } from './geometry'
import { bayFrom, LEVELS, STOW_ORDER, stowCell } from './levels'

const L3 = LEVELS[2]!

function run(shift: Shift, seconds: number, trolley = 0, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}
/** Lowers gently until the spreader (or box) rests, then releases the hoist. */
function lowerToRest(shift: Shift, hoist = -0.3): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist })
  for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
  run(shift, 0.1)
}
/** Lowers onto the truck box, locks on and waits for the twistlocks. */
function lockOn(shift: Shift): void {
  lowerToRest(shift)
  expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
  run(shift, LOCK_TIME + 0.05)
}

/** A chase-the-swing controller: lift to travel height, carry over `x`, lower softly and press Lock when seated. */
function flyTo(shift: Shift, x: number, surface: number, maxS = 40): void {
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
      // Not seated: lift a little and try again.
      hoist = 0.6
      landing = false
    } else if (landing && !s.rest) hoist = -Math.max(0.13, Math.min(1, 0.13 + 0.4 * (s.bottomY - surface - 0.4)))
    else if (s.rest) {
      trolley = 0
      if (s.rest.seated && !s.twistlock) shift.dispatch({ type: 'lock' })
    }
    shift.dispatch({ type: 'input', trolley, hoist })
    shift.tick(STEP_S)
  }
}

describe('level data: the stow sequence', () => {
  it('loads tier by tier, alternating either side of the centreline', () => {
    expect([0, 1, 2, 3, 4, 5].map((k) => stowCell(k).row)).toEqual(STOW_ORDER)
    expect(stowCell(6)).toEqual({ row: 3, tier: 1 })
    expect(bayFrom(7)).toEqual([1, 1, 1, 2, 1, 1])
  })

  it('every loading level targets the next cells of the sequence after its start bay', () => {
    for (const level of LEVELS) {
      const loaded = level.bay.reduce((a, h) => a + h, 0)
      expect(level.bay, `L${level.n}`).toEqual(bayFrom(loaded))
      // A 20 ft box at the aft end shares the cell of the fore one before it (LL12).
      level.jobs
        .filter((job) => job.from !== 'deck' && !(job.size === 20 && job.end === 'aft'))
        .forEach((job, i) => expect(job.target, `L${level.n} job ${i}`).toBe(stowCell(loaded + i).row))
    }
  })

  it('level 3: two boxes from trucks, the second a hot box with its timer', () => {
    expect(L3.name).toBe('Pick It Up')
    expect(L3.jobs.map((j) => [j.from, j.kind])).toEqual([
      ['truck', 'std'],
      ['truck', 'hot'],
    ])
    expect(L3.jobs[1]!.hot).toBe(22)
  })
})

describe('trucks and the pick-up cycle', () => {
  it('starts empty over the lane with the first truck parked and loaded', () => {
    const shift = createShift(L3)
    expect(shift.state.load).toBeNull()
    expect(shift.state.trolleyX).toBe(TRUCK_X)
    expect(shift.state.truck).toEqual({ phase: 'parked', z: 0, box: { kind: 'std' } })
    expect(guideTarget(shift.state, L3)).toMatchObject({ x: TRUCK_X, row: null })
  })

  it('rejects lock while hanging and when misaligned on the box; locks when seated', () => {
    const hanging = createShift(L3)
    expect(hanging.dispatch({ type: 'lock' })).toMatchObject({ ok: false, rejection: { code: 'nothing-to-lock' } })

    const off = createShift(L3)
    run(off, 0.3, 0.2)
    run(off, 3)
    expect(Math.abs(off.state.loadX - TRUCK_X)).toBeGreaterThan(0.3)
    lowerToRest(off)
    expect(off.state.rest).toMatchObject({ kind: 'truck', seated: false })
    expect(off.dispatch({ type: 'lock' })).toMatchObject({ ok: false, rejection: { code: 'not-seated' } })

    const seated = createShift(L3)
    lowerToRest(seated)
    expect(seated.state.rest).toMatchObject({ kind: 'truck', seated: true })
    expect(seated.dispatch({ type: 'lock' }).ok).toBe(true)
  })

  it('does not move the crane during the 0.35 s lock, then carries the truck box', () => {
    const shift = createShift(L3)
    lowerToRest(shift)
    shift.dispatch({ type: 'lock' })
    const { trolleyX, rope } = shift.state
    run(shift, LOCK_TIME - 0.02, 1, 1)
    expect(shift.state.trolleyX).toBe(trolleyX)
    expect(shift.state.rope).toBe(rope)
    expect(shift.state.load).toBeNull()
    run(shift, 0.05, 0, 0)
    expect(shift.state.load).toEqual({ kind: 'std' })
    expect(shift.state.truck.box).toBeNull()
    expect(shift.events.filter((e) => e.type === 'lock')).toHaveLength(1)
  })

  it('the truck leaves once its box is lifted clear, and the next arrives with the next job box', () => {
    const shift = createShift(L3)
    lockOn(shift)
    run(shift, 0.2)
    expect(shift.state.truck.phase).toBe('parked')
    let liftedAt = -1
    shift.dispatch({ type: 'input', trolley: 0, hoist: 1 })
    for (let i = 0; i < 600 && liftedAt < 0; i++) {
      shift.tick(STEP_S)
      if (shift.state.truck.phase === 'leave') liftedAt = shift.state.time
    }
    expect(shift.state.bottomY).toBeGreaterThan(CHASSIS_TOP + TRUCK_CLEAR - 0.1)
    expect(shift.events.map((e) => e.type)).toContain('truckLeft')
    run(shift, 0.5)
    const arrived = () => shift.events.find((e): e is Extract<ShiftEvent, { type: 'truckArrived' }> => e.type === 'truckArrived')
    for (let i = 0; i < 120 * 20 && !arrived(); i++) shift.tick(STEP_S)
    expect(arrived()!.t - liftedAt).toBeLessThan(12)
    expect(shift.state.truck).toEqual({ phase: 'parked', z: 0, box: { kind: 'hot' } })
  })

  it('runs the hot-box timer only while it is carried, and reports it on delivery', () => {
    const level = { ...L3, jobs: [L3.jobs[1]!] }
    const shift = createShift(level)
    run(shift, 2, 0, -0.01)
    expect(shift.state.hotLeft).toBeNull()
    lockOn(shift)
    expect(shift.state.hotLeft).toBeCloseTo(22 - 0.05, 1)
    run(shift, 1)
    expect(shift.state.hotLeft).toBeCloseTo(21 - 0.05, 1)
    shift.dispatch({ type: 'pause', paused: true })
    run(shift, 1)
    expect(shift.state.hotLeft).toBeCloseTo(21 - 0.05, 1)
    shift.dispatch({ type: 'pause', paused: false })
    flyTo(shift, ROW_X[level.jobs[0]!.target]!, DECK_Y)
    const done = shift.events.find((e) => e.type === 'moveComplete')
    expect(done).toMatchObject({ kind: 'hot', hotOnTime: true })
    expect(shift.state.hotLeft).toBeNull()
  })
})

describe('level 3, Pick It Up', () => {
  let shift: Shift
  beforeAll(() => {
    shift = createShift(L3)
    for (let box = 0; box < 2; box++) {
      for (let i = 0; i < 120 * 15 && shift.state.truck.phase !== 'parked'; i++) {
        shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
        shift.tick(STEP_S)
      }
      flyTo(shift, TRUCK_X, CHASSIS_TOP + 2.59)
      flyTo(shift, ROW_X[L3.jobs[box]!.target]!, DECK_Y)
    }
  })

  it('is playable to a medal: two truck boxes into the next two cells of the stow sequence', () => {
    const result = shift.state.result
    expect(result).not.toBeNull()
    expect(result!.hardImpacts).toBe(0)
    expect(['bronze', 'silver', 'gold', 'master']).toContain(result!.medal)
    expect(result!.time).toBeLessThan(L3.medals.silver)
    expect(shift.state.bay).toEqual(bayFrom(6))
  })

  it('follows the job order: the jobs complete in turn with their kinds', () => {
    const kinds = shift.events.filter((e) => e.type === 'moveComplete').map((e) => (e.type === 'moveComplete' ? e.kind : ''))
    expect(kinds).toEqual(['std', 'hot'])
    expect(shift.events.filter((e) => e.type === 'truckArrived')).toHaveLength(1)
  })
})
