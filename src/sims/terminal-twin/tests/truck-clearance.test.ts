/** #622: past the gate trucks keep clear of each other as they are drawn: at the truck places, in front of the blocks, on the roads and in the lanes out. */
import { describe, expect, it } from 'vitest'
import { clearTruckStart, drawnTrip, type MotionSegment } from '../engine'
import { presets } from '../terminals/presets'
import { PEAK_DAY_PRESET_NAME, TTI_2028_PEAK_DAY_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { truckOverlaps } from './truckOverlaps'

describe('trucks past the gate', () => {
  it.each([
    ['TTI, truck places beside the gate', PEAK_DAY_PRESET_NAME, 1600],
    ['TTI 2028, at the block ends', TTI_2028_PEAK_DAY_PRESET_NAME, 3100],
    ['London Gateway, on the left', 'London Gateway, peak day', 2000],
  ])('are never drawn through each other: %s', (_name, preset, until) => {
    const config = presets[preset]({ movesScale: 0.1 })
    // little in the yard: filling London Gateway's took most of the test, and the trucks are as many without it (#632)
    const { overlaps, most } = truckOverlaps({ ...config, yardStart: { ...config.yardStart!, targetPct: 20 } }, until, () => true)
    expect(most).toBeGreaterThanOrEqual(10) // the case is what it says it is
    expect(overlaps).toEqual([])
  })
})

describe('the start of a trip', () => {
  const along = (axis: 'x' | 'z', from: number, to: number, t0: number): MotionSegment => ({ entityId: 'T', axis, from, to, t0, t1: t0 + Math.abs(to - from) / 8, vPeak: 8, accel: 1e6, decel: 1e6 })
  const still = (axis: 'x' | 'z', at: number): MotionSegment => ({ ...along(axis, at, at, 0), t1: 0 })
  const east = (z: number, t0: number) => drawnTrip([still('z', z), along('x', -80, 80, t0)], 0)!
  const north = drawnTrip([still('x', 0), along('z', 80, 0, 0)], 0)
  const any = (from: number) => from

  it('faces the way it drives, or backwards when it sets off in reverse', () => {
    const heading = (more: { reverse?: true }) => drawnTrip([still('z', 0), { ...along('x', 0, 80, 0), ...more }], 0)!.bodies(5)[0].ux
    expect(heading({})).toBeCloseTo(1, 6)
    expect(heading({ reverse: true })).toBeCloseTo(-1, 6)
  })

  it('is at once when nothing is in the way', () => {
    expect(clearTruckStart(north, [east(-40, 5)], 5, any, true)).toBe(5)
  })

  it('is put off until the truck that crosses its way is past', () => {
    const start = clearTruckStart(north, [east(40, -5)], 0, any, false)
    expect(start).toBeGreaterThan(0)
    expect(start).toBeLessThan(20)
  })

  it('counts a truck that passes the place it stands at afterwards, when it stays there', () => {
    const late = [east(0, 30)]
    expect(clearTruckStart(north, late, 0, any, false)).toBe(0)
    expect(clearTruckStart(north, late, 0, any, true)).toBeGreaterThan(10)
  })

  it('takes only starts its zones allow', () => {
    expect(clearTruckStart(north, [east(40, -5)], 0, (from) => Math.ceil(from / 60) * 60, false)).toBe(60)
  })
})
