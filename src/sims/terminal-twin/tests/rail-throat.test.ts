/** The tracks of the rail terminal run into one line with real curves, clear of the train and of each other (#564). */
import { describe, expect, it } from 'vitest'
import { railLayoutOf } from '../engine'
import { TTI_PRESET_NAME, presets } from '../terminals/presets'
import { railSignals } from '../modules/railSignals'
import { railThroat } from '../modules/railThroat'
import { LOCO } from '../modules/trainModels'

const rail = railLayoutOf(presets[TTI_PRESET_NAME]())!
const throat = railThroat(rail, 0, 2000)
const zAt = (k: number, x: number): number => {
  const line = throat.lines[k]
  const i = line.findIndex((p) => p[0] >= x)
  const [[xa, za], [xb, zb]] = [line[i - 1], line[i]]
  return za + ((zb - za) * (x - xa)) / (xb - xa)
}

describe('where the tracks run together', () => {
  it('keeps the trains on a straight line and brings every other track into it', () => {
    expect(new Set(throat.lines[0].map((p) => p[1]))).toEqual(new Set([rail.trackZ]))
    throat.lines.slice(1).forEach((line, k) => {
      expect(line[0][1]).toBe(rail.tracksZ[k + 1])
      expect(line.at(-1)).toEqual([expect.closeTo(throat.joinX[k], 6), expect.closeTo(rail.trackZ, 6)])
    })
  })

  it('never turns a track more sharply than 1 in 9', () => {
    for (const line of throat.lines) for (let i = 1; i < line.length; i++) expect(Math.abs((line[i][1] - line[i - 1][1]) / (line[i][0] - line[i - 1][0]))).toBeLessThan(1 / 9 + 1e-6)
  })

  it('starts beyond a standing train, and keeps the second and third track a train’s width apart until the second has joined', () => {
    expect(throat.startX).toBeGreaterThan(rail.trainX0 + rail.trainM + 2 * LOCO.flat.halfM)
    for (let x = throat.startX; x < throat.joinX[0]; x += 2) expect(zAt(2, x) - zAt(1, x)).toBeGreaterThan(4)
  })

  it('has a signal beside every track, clear of a wagon, and one for trains that come in', () => {
    const signals = railSignals(rail, throat)
    expect(signals.map((s) => s.frees)).toEqual(['out', null, null, 'in'])
    for (const s of signals) for (const z of rail.tracksZ) expect(Math.abs(s.z - z)).toBeGreaterThan(2.2)
  })
})
