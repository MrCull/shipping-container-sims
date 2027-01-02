import { describe, expect, it } from 'vitest'
import { MAX_PX_M, trackRows } from '../modules/trackRows'

const LONG = { wagons: 30, pitchM: 19.64, locoM: 23, places: 50 }

describe('the rows of the track drawing', () => {
  it.each([[350, 4], [1180, 7], [1830, 8], [2460, 11]])('keeps a 30-wagon train readable at %i px', (widthPx, pxPerM) => {
    const t = trackRows({ ...LONG, widthPx })
    expect(t.pxPerM).toBeGreaterThanOrEqual(pxPerM)
    // every wagon and place once, in order
    expect(t.rows.flatMap((r) => Array.from({ length: r.wagons }, (_, i) => r.first + i))).toEqual(Array.from({ length: 30 }, (_, i) => i))
    expect(t.rows.flatMap((r) => r.places.map((p) => p.index))).toEqual(Array.from({ length: 50 }, (_, i) => i))
    // nothing sticks out, the locomotive included
    t.rows.forEach((r, i) => {
      expect(r.wagons * LONG.pitchM + (i === t.rows.length - 1 ? LONG.locoM : 0)).toBeLessThanOrEqual(t.widthM + 1e-9)
      for (const p of r.places) expect(p.xM + t.placeM / 2).toBeLessThanOrEqual(r.wagons * LONG.pitchM + 1e-9)
    })
  })

  it('takes fewer rows on a wider page', () => {
    const rows = Array.from({ length: 110 }, (_, i) => 320 + 20 * i).map((widthPx) => trackRows({ ...LONG, widthPx }).rows.length)
    expect(rows).toEqual([...rows].sort((a, b) => b - a))
    expect(rows[0]).toBeGreaterThan(rows[rows.length - 1])
  })

  it('leaves a short train in one row, not blown up', () => {
    const t = trackRows({ wagons: 7, pitchM: 16.2, locoM: 22.63, places: 8, widthPx: 2460 })
    expect(t.rows).toHaveLength(1)
    expect(t.pxPerM).toBe(MAX_PX_M)
  })

  it('has an answer for a track too narrow for one wagon', () => {
    const t = trackRows({ wagons: 2, pitchM: 90, locoM: 23, places: 0, widthPx: 10 })
    expect(t.rows.map((r) => r.wagons)).toEqual([1, 1])
    expect(t.pxPerM).toBeGreaterThan(0)
  })
})
