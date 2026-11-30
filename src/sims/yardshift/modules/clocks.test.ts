/**
 * Yardshift clocks (#383): the shift and next-truck clocks driven only by the injected `tick(dtMs)`, overtime, pause
 * reasons and the crane-busy guard. Tests go through `createShift` and `dispatch`/`tick` only.
 */
import { describe, expect, it } from 'vitest'
import { BAY_RETURN_MS, createShift, MAX_STEP_MS, SHIFT_LOW_SECONDS, TRUCK_LOW_SHARE } from './engine'
import { levelByNumber, LEVELS, TUTORIAL, truckSecondsFrom } from './levels'
import { FX_MS } from './yardEffects'
import type { LevelDef, PauseReason, Shift, ShiftEvent } from '../types/engine'

/** Four exposed-in-order collections and room to rehandle; first truck 12 s, shift 40 s, overtime 3x. */
const timed: LevelDef = {
  ...TUTORIAL,
  number: 98,
  name: 'Timed',
  stacks: [[1], [2], [3], [4], []],
  capacity: 3,
  count: 4,
  maxRehandles: 2,
  shiftSeconds: 40,
  truckSeconds: truckSecondsFrom(12),
  overtimeMultiplier: 3,
}

function run(shift: Shift, ms: number): void {
  for (let t = 0; t < ms; t += MAX_STEP_MS) shift.tick(Math.min(MAX_STEP_MS, ms - t))
}

function collecting(shift: Shift): ShiftEvent[] {
  const seen: ShiftEvent[] = []
  shift.onEvent((e) => seen.push(e))
  return seen
}

describe('Yardshift clocks', () => {
  it('starts with the full shift and the first-truck allowance', () => {
    expect(createShift(timed).state).toMatchObject({ shiftMs: 40_000, truckMs: 12_000, truckAllowanceMs: 12_000 })
    expect(createShift(TUTORIAL).state).toMatchObject({ shiftMs: 150_000, truckMs: 30_000 })
  })

  it('tutorial allowances are 30, 20, then 15 s from level data', () => {
    const shift = createShift(TUTORIAL)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckMs).toBe(20_000)
    shift.dispatch({ type: 'rehandle', from: 1, to: 3 })
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckMs).toBe(15_000)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckMs).toBe(15_000)
  })

  it('other levels use first x 1, 0.6 and 0.45 (owner round 9)', () => {
    const shift = createShift(timed)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckAllowanceMs).toBe(7_200)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckAllowanceMs).toBe(5_400)
  })

  it('both clocks run 1x through tick', () => {
    const shift = createShift(timed)
    run(shift, 2_000)
    expect(shift.state).toMatchObject({ shiftMs: 38_000, truckMs: 10_000, overtime: false })
  })

  it('a rehandle adds exactly +1 s to the next-truck clock only, without a reset', () => {
    const shift = createShift(timed)
    const seen = collecting(shift)
    run(shift, 5_000)
    shift.dispatch({ type: 'rehandle', from: 3, to: 4 })
    expect(shift.state).toMatchObject({ truckMs: 8_000, shiftMs: 35_000, truckAllowanceMs: 12_000 })
    expect(seen).toContainEqual({ type: 'time-credit', ms: 1000 })
  })

  it('the next-truck clock resets only when a truck operation completes', () => {
    const shift = createShift(timed)
    run(shift, 3_000)
    shift.dispatch({ type: 'pause', reason: 'player' })
    shift.dispatch({ type: 'resume', reason: 'player' })
    expect(shift.state.truckMs).toBe(9_000)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckMs).toBe(7_200)
  })

  it('at 0 the shift drains at the overtime multiplier, and a collection recovers', () => {
    const shift = createShift(timed)
    const seen = collecting(shift)
    run(shift, 12_000)
    expect(shift.state).toMatchObject({ truckMs: 0, overtime: true, shiftMs: 28_000 })
    expect(seen.filter((e) => e.type === 'overtime-start')).toHaveLength(1)
    run(shift, 1_000)
    expect(shift.state.shiftMs).toBe(25_000)
    shift.dispatch({ type: 'collect' })
    expect(shift.state).toMatchObject({ overtime: false, truckMs: 7_200 })
    expect(seen.filter((e) => e.type === 'overtime-end')).toHaveLength(1)
    run(shift, 1_000)
    expect(shift.state.shiftMs).toBe(24_000)
  })

  it('the tutorial overtime drains 2x', () => {
    const shift = createShift(TUTORIAL)
    run(shift, 31_000)
    expect(shift.state.shiftMs).toBe(150_000 - 30_000 - 2_000)
  })

  it('a step that crosses 0 drains only its overtime part faster', () => {
    const shift = createShift({ ...timed, truckSeconds: [0.05, 0.05, 0.05] })
    shift.tick(100)
    expect(shift.state.shiftMs).toBe(40_000 - 50 - 3 * 50)
  })

  it('a rehandle in overtime credits +1 s to the truck clock, never to the shift', () => {
    const shift = createShift(timed)
    run(shift, 13_000)
    const shiftBefore = shift.state.shiftMs
    shift.dispatch({ type: 'rehandle', from: 3, to: 4 })
    expect(shift.state).toMatchObject({ truckMs: 1_000, overtime: false, shiftMs: shiftBefore })
  })

  it.each<PauseReason>(['intro', 'player', 'animation', 'hidden'])('clocks freeze while %s is held', (reason) => {
    const shift = createShift(timed)
    shift.dispatch({ type: 'pause', reason })
    run(shift, 5_000)
    expect(shift.state).toMatchObject({ shiftMs: 40_000, truckMs: 12_000 })
    shift.dispatch({ type: 'resume', reason })
    run(shift, 1_000)
    expect(shift.state).toMatchObject({ shiftMs: 39_000, truckMs: 11_000 })
  })

  it('reasons are held independently: clocks run only when all are released', () => {
    const shift = createShift(timed)
    shift.dispatch({ type: 'pause', reason: 'hidden' })
    shift.dispatch({ type: 'pause', reason: 'player' })
    shift.dispatch({ type: 'resume', reason: 'hidden' })
    run(shift, 1_000)
    expect(shift.state.shiftMs).toBe(40_000)
  })

  it('one tick applies at most 100 ms', () => {
    const shift = createShift(timed)
    shift.tick(5_000)
    expect(shift.state).toMatchObject({ shiftMs: 39_900, truckMs: 11_900 })
    shift.tick(-50)
    shift.tick(Number.NaN)
    expect(shift.state.shiftMs).toBe(39_900)
  })

  it('no clock goes negative, and the shift fails once on timeout with a reason', () => {
    const shift = createShift(timed)
    const seen = collecting(shift)
    run(shift, 60_000)
    expect(shift.state).toMatchObject({ shiftMs: 0, truckMs: 0, status: 'failed' })
    expect(shift.state.failure?.reason).toBe('timeout')
    expect(shift.state.failure?.message).toMatch(/time/i)
    expect(seen.filter((e) => e.type === 'failed')).toHaveLength(1)
    expect(shift.dispatch({ type: 'collect' }).ok).toBe(false)
  })

  it('the rehandle cap blocks rehandles while collections stay legal', () => {
    const shift = createShift(timed)
    shift.dispatch({ type: 'rehandle', from: 3, to: 4 })
    shift.dispatch({ type: 'rehandle', from: 4, to: 3 })
    const r = shift.dispatch({ type: 'rehandle', from: 3, to: 4 })
    expect(!r.ok && r.rejection.reason).toBe('rehandle-cap')
    expect(shift.dispatch({ type: 'collect' }).ok).toBe(true)
  })

  it('invalid actions grant no time', () => {
    const shift = createShift(timed)
    run(shift, 2_000)
    const before = shift.state
    expect(shift.dispatch({ type: 'rehandle', from: 0, to: 0 }).ok).toBe(false)
    expect(shift.dispatch({ type: 'collect', from: 1 }).ok).toBe(false)
    expect(shift.state).toBe(before)
  })

  it('while the crane animates, moves are rejected (no double move) and the clocks hold', () => {
    const shift = createShift(timed)
    shift.dispatch({ type: 'pause', reason: 'animation' })
    const r = shift.dispatch({ type: 'collect' })
    expect(!r.ok && r.rejection.reason).toBe('crane-busy')
    run(shift, 400)
    shift.dispatch({ type: 'resume', reason: 'animation' })
    expect(shift.dispatch({ type: 'collect' }).ok).toBe(true)
    expect(shift.state).toMatchObject({ collected: 1, shiftMs: 40_000 + 350 })
  })

  it('emits shift-low once per threshold at 9, 5, 3, 2 and 1 s, never per tick', () => {
    expect(SHIFT_LOW_SECONDS).toEqual([9, 5, 3, 2, 1])
    const shift = createShift({ ...timed, shiftSeconds: 12, truckSeconds: [60, 60, 60] })
    const seen = collecting(shift)
    run(shift, 15_000)
    const lows = seen.filter((e) => e.type === 'shift-low')
    expect(lows).toEqual([9, 5, 3, 2, 1].map((seconds) => ({ type: 'shift-low', seconds })))
  })

  it('emits truck-low once when the next-truck clock crosses 35% of its allowance', () => {
    expect(TRUCK_LOW_SHARE).toBe(0.35)
    const shift = createShift(timed)
    const seen = collecting(shift)
    run(shift, 7_700)
    expect(seen.filter((e) => e.type === 'truck-low')).toEqual([])
    run(shift, 200) // 12 s x 0.35 = 4.2 s left at 7.8 s
    expect(seen.filter((e) => e.type === 'truck-low')).toEqual([{ type: 'truck-low' }])
    run(shift, 6_000)
    expect(seen.filter((e) => e.type === 'truck-low')).toHaveLength(1)
  })
})


/** Owner round 9 review (playtest2): the collection truck's return, the bonus window and the allowance curve. */
describe('Yardshift clocks, round 9', () => {
  it('the next-truck clock waits while the collection truck drives off and back (A2)', () => {
    expect(BAY_RETURN_MS).toBe(FX_MS.collect)
    const shift = createShift(timed)
    shift.dispatch({ type: 'collect' })
    expect(shift.state).toMatchObject({ bayMs: BAY_RETURN_MS, truckMs: 7_200 })
    run(shift, BAY_RETURN_MS)
    expect(shift.state).toMatchObject({ bayMs: 0, truckMs: 7_200, shiftMs: 40_000 + 350 - BAY_RETURN_MS })
    run(shift, 1_000)
    expect(shift.state.truckMs).toBe(6_200)
  })

  it('the bay clock keeps running while the crane animates (the truck drives on), not while paused', () => {
    const shift = createShift(timed)
    shift.dispatch({ type: 'collect' })
    shift.dispatch({ type: 'pause', reason: 'animation' })
    run(shift, 600)
    expect(shift.state).toMatchObject({ bayMs: BAY_RETURN_MS - 600, shiftMs: 40_350 })
    shift.dispatch({ type: 'resume', reason: 'animation' })
    shift.dispatch({ type: 'pause', reason: 'player' })
    run(shift, 600)
    expect(shift.state.bayMs).toBe(BAY_RETURN_MS - 600)
  })

  it('the last collection sends the truck off with no return', () => {
    const shift = createShift(timed)
    for (let i = 0; i < 4; i++) shift.dispatch({ type: 'collect' })
    expect(shift.state).toMatchObject({ status: 'complete', bayMs: 0 })
  })

  it('the bonus window opens when the truck stops, and counts from there (A1)', () => {
    const level: LevelDef = { ...timed, bonusIds: [2], bonusWindowSeconds: 2 }
    const shift = createShift(level)
    const seen = collecting(shift)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.bonusMs).toBe(2_000)
    expect(seen.some((e) => e.type === 'bonus-window')).toBe(false)
    run(shift, BAY_RETURN_MS)
    expect(seen.filter((e) => e.type === 'bonus-window')).toEqual([{ type: 'bonus-window', id: 2, ms: 2_000 }])
    expect(shift.state.bonusMs).toBe(2_000)
    run(shift, 1_900)
    expect(shift.state.bonusMs).toBe(100)
    shift.dispatch({ type: 'collect' })
    expect(seen.some((e) => e.type === 'bonus-awarded')).toBe(true)
  })

  it('a bonus collected before the truck is back still counts', () => {
    const shift = createShift({ ...timed, bonusIds: [2], bonusWindowSeconds: 2 })
    shift.dispatch({ type: 'collect' })
    run(shift, 500)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.golds).toBe(1)
  })

  it('every bonus window is at least 2 s, the tutorial 2.5 s (A1)', () => {
    expect(TUTORIAL.bonusWindowSeconds).toBe(2.5)
    for (const l of LEVELS.slice(1)) expect(l.bonusWindowSeconds).toBeGreaterThanOrEqual(2)
  })

  it('allowances step x1, x0.6, then x0.45 (A3)', () => {
    expect(truckSecondsFrom(10)).toEqual([10, 6, 4.5])
    expect(levelByNumber(13)!.truckSeconds).toEqual([8, 4.8, 3.6])
    expect(TUTORIAL.truckSeconds).toEqual([30, 20, 15])
  })

  it('receipts reset the clock but never step the allowance down (A3)', () => {
    const level: LevelDef = { ...timed, count: 5, arrivals: [{ after: 0, id: 5, moves: 3 }] }
    const shift = createShift(level)
    shift.dispatch({ type: 'receive', to: 4 })
    expect(shift.state).toMatchObject({ truckAllowanceMs: 12_000, truckMs: 12_000 })
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckAllowanceMs).toBe(7_200)
    shift.dispatch({ type: 'collect' })
    expect(shift.state.truckAllowanceMs).toBe(5_400)
  })
})
