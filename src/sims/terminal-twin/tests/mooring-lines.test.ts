import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MODELS_DIR } from '../cli/assets/budgetCheck'
import { BOLLARD_PITCH_M } from '../modules/infrastructureLayout'
import { mooringLines, ropeGeometry } from '../modules/mooringLines'
import { HULL_ASSET_FILES, type HullMeta } from '../modules/vesselHull'
import { VESSEL_SIZE_CLASSES } from '../scenario/vesselClasses'

const meta = (file: string) => JSON.parse(readFileSync(join(MODELS_DIR, 'vessels', `${file}.meta.json`), 'utf8')) as HullMeta

describe('mooring lines', () => {
  it.each(VESSEL_SIZE_CLASSES)('%s: every line runs from the hull down to a quay bollard', (sizeClass) => {
    const m = meta(HULL_ASSET_FILES[sizeClass])
    const berthX = 60
    const quayLengthM = 900
    const lines = mooringLines(m, berthX, quayLengthM)
    expect(lines.length).toBeGreaterThanOrEqual(6)
    for (const line of lines) {
      const [start, end] = [line[0], line[line.length - 1]]
      expect(start[2]).toBeLessThan(0) // on the ship, off the quay edge
      expect(start[1]).toBeGreaterThan(end[1])
      const bollard = (berthX + end[0] - BOLLARD_PITCH_M / 2) / BOLLARD_PITCH_M
      expect(bollard).toBeCloseTo(Math.round(bollard), 6)
      expect(berthX + end[0]).toBeGreaterThan(0)
      expect(berthX + end[0]).toBeLessThan(quayLengthM)
      expect(Math.min(...line.map((p) => p[1]))).toBeGreaterThan(-2.5) // never under water
    }
    const { position, normal } = ropeGeometry(lines)
    expect(position.length).toBe(normal.length)
    expect(position.every(Number.isFinite)).toBe(true)
    expect(position.length / 9).toBeLessThan(600) // triangles per ship
  })

  it.each(VESSEL_SIZE_CLASSES)('%s: the bow name boards lie on the plating, inside the beam', (sizeClass) => {
    const m = meta(HULL_ASSET_FILES[sizeClass])
    const boards = m.attachPoints.filter((a) => a.surface)
    expect(boards.map((b) => b.name)).toEqual(['nameboard_bow_quay', 'nameboard_bow_sea'])
    for (const b of boards) {
      expect(b.surface!.bottom.length).toBe(b.surface!.top.length)
      for (const p of [...b.surface!.bottom, ...b.surface!.top]) {
        expect(Math.sign(p[2])).toBe(b.normal![2])
        expect(Math.abs(p[2])).toBeLessThan(m.dimensions.beamM / 2 + 0.01)
      }
    }
  })
})
