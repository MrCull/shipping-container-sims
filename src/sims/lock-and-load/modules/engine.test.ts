import { describe, expect, it } from 'vitest'
import type { LevelData, Shift, ShiftEvent } from '../types/engine'
import { ARCADE_V1, createShift, medalFor, STEP_S } from './engine'
import { DECK_Y, ROW_X } from './geometry'
import { LEVELS } from './levels'

const L1 = LEVELS[0]!

/** Level 1 with the reefer hanging `dx` m off its cell, or over another row. */
function level(overrides: Partial<LevelData> & { startX?: number; startBottom?: number } = {}): LevelData {
  const { startX = ROW_X[4]!, startBottom = DECK_Y + 6.5, ...rest } = overrides
  return { ...L1, jobs: [{ from: 'attached', kind: 'reefer', target: 4, start: { x: startX, bottom: startBottom } }], ...rest }
}

function run(shift: Shift, seconds: number, trolley = 0, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}

/** Lowers at a gentle speed until the load rests, then releases the hoist. */
function lowerToRest(shift: Shift, hoist = -0.3): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist })
  for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
  run(shift, 0.1)
}

/** Swing period (s) from successive upward zero crossings of the load's offset from the trolley. */
function swingPeriod(ropeBottom: number): number {
  const shift = createShift(level({ hoistOnly: false, startX: -15, startBottom: ropeBottom }))
  run(shift, 0.4, 1)
  run(shift, 2)
  const crossings: number[] = []
  let prev = shift.state.loadX - shift.state.trolleyX
  for (let i = 0; i < 1800 && crossings.length < 2; i++) {
    shift.tick(STEP_S)
    const off = shift.state.loadX - shift.state.trolleyX
    if (prev < 0 && off >= 0) crossings.push(shift.state.time)
    prev = off
  }
  return crossings[1]! - crossings[0]!
}

describe('pendulum (arcade profile v1)', () => {
  it('swings with a longer period on a longer rope', () => {
    const short = swingPeriod(18) // rope about 8.7 m
    const long = swingPeriod(6) // rope about 20.7 m
    expect(short).toBeGreaterThan(3)
    expect(long).toBeGreaterThan(short * 1.3)
  })

  it('decays with damping, and holds its swing without it', () => {
    const amplitude = (damping: number) => {
      const shift = createShift(level({ hoistOnly: false, startX: -15, startBottom: 12 }), {
        profile: { ...ARCADE_V1, damping },
      })
      run(shift, 0.4, 1)
      run(shift, 1.5)
      const peak = (secs: number) => {
        let m = 0
        for (let i = 0; i < secs / STEP_S; i++) {
          shift.tick(STEP_S)
          m = Math.max(m, Math.abs(shift.state.swing))
        }
        return m
      }
      const first = peak(4)
      run(shift, 4)
      return peak(4) / first
    }
    expect(amplitude(ARCADE_V1.damping)).toBeLessThan(0.5)
    expect(amplitude(0)).toBeGreaterThan(0.9)
  })
})

describe('landing and seating', () => {
  it('seats a box landing within 25 cm of its cell', () => {
    const shift = createShift(level({ startX: ROW_X[4]! + 0.2 }))
    lowerToRest(shift)
    expect(shift.state.rest).toMatchObject({ kind: 'deck', row: 4, seated: true })
    expect(shift.state.rest!.offset).toBeCloseTo(0.2, 2)
  })

  it('does not seat a box landing 40 cm off; it rests on the edge', () => {
    const shift = createShift(level({ startX: ROW_X[4]! + 0.4 }))
    lowerToRest(shift)
    expect(shift.state.rest).toMatchObject({ seated: false })
    run(shift, 1)
    expect(shift.state.rest).not.toBeNull()
  })

  it('keeps a resting box resting with no input: one landing, no drift', () => {
    const shift = createShift(level())
    const events: ShiftEvent[] = []
    shift.onEvent((e) => events.push(e))
    lowerToRest(shift)
    const y = shift.state.bottomY
    run(shift, 2)
    expect(shift.state.rest).not.toBeNull()
    expect(shift.state.bottomY).toBeCloseTo(y, 6)
    expect(shift.state.bottomY).toBeCloseTo(DECK_Y, 6)
    expect(events.filter((e) => e.type === 'landed')).toHaveLength(1)
  })

  it('a fast landing is a hard impact', () => {
    const shift = createShift(level())
    lowerToRest(shift, -1)
    expect(shift.events.some((e) => e.type === 'hardImpact')).toBe(true)
    expect(shift.state.hardImpacts).toBe(1)
  })
})

describe('unlock legality', () => {
  it('rejects unlock while hanging, off-cell and seated in another cell', () => {
    const hanging = createShift(level())
    expect(hanging.dispatch({ type: 'lock' })).toMatchObject({ ok: false, rejection: { code: 'not-seated' } })

    const off = createShift(level({ startX: ROW_X[4]! + 0.4 }))
    lowerToRest(off)
    expect(off.dispatch({ type: 'lock' })).toMatchObject({ ok: false, rejection: { code: 'not-seated' } })

    const wrong = createShift(level({ startX: ROW_X[5]! }))
    lowerToRest(wrong)
    expect(wrong.state.rest).toMatchObject({ row: 5, seated: true })
    expect(wrong.dispatch({ type: 'lock' })).toMatchObject({ ok: false, rejection: { code: 'not-target' } })
  })

  it('unlocks when seated in the target cell, after the twistlocks turn, and completes the level', () => {
    const shift = createShift(level())
    lowerToRest(shift)
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    run(shift, 0.2)
    expect(shift.state.load).not.toBeNull()
    run(shift, 0.2)
    expect(shift.state.load).toBeNull()
    expect(shift.state.bay[4]).toBe(1)
    const types = shift.events.map((e) => e.type)
    expect(types).toEqual(expect.arrayContaining(['landed', 'unlock', 'moveComplete', 'levelComplete']))
    expect(shift.state.done).toBe(true)
    expect(shift.dispatch({ type: 'input', trolley: 0, hoist: 1 }).ok).toBe(false)
  })
})

describe('level timer and medals', () => {
  it('starts the timer on the first input', () => {
    const shift = createShift(level())
    run(shift, 1)
    expect(shift.state.levelTime).toBe(0)
    run(shift, 0.5, 0, -0.2)
    expect(shift.state.levelTime).toBeCloseTo(0.5, 2)
  })

  it('awards medals by time; contact rules out Gold and Master; a hard impact caps at Bronze', () => {
    const m = L1.medals
    expect(medalFor(3.4, 0, 0, m)).toBe('master')
    expect(medalFor(4.5, 0, 0, m)).toBe('gold')
    expect(medalFor(4.0, 1, 0, m)).toBe('silver')
    expect(medalFor(6.5, 0, 0, m)).toBe('silver')
    expect(medalFor(6.6, 0, 0, m)).toBe('bronze')
    expect(medalFor(3.0, 1, 1, m)).toBe('bronze')
  })

  it('a soft, quick level 1 run finishes with Gold or better and records its input stream', () => {
    const shift = createShift(L1, { seed: 7 })
    run(shift, 1.15, 0, -1)
    lowerToRest(shift, -0.45)
    shift.dispatch({ type: 'lock' })
    run(shift, 0.4)
    const result = shift.state.result!
    expect(result.contacts).toBe(0)
    expect(result.medal).toBe(medalFor(result.time, 0, 0, L1.medals))
    expect(['gold', 'master']).toContain(result.medal)
    expect(shift.record).toMatchObject({ level: 1, seed: 7, profileVersion: 1 })
    expect(shift.record.inputs.length).toBeGreaterThanOrEqual(3)
  })
})
