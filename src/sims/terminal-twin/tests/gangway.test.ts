import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MODELS_DIR } from '../cli/assets/budgetCheck'
import { STS_WATER_RAIL_Z } from '../engine'
import { gangwayEnds, gangwayGeometry } from '../modules/gangway'
import { mooringLines } from '../modules/mooringLines'
import { HULL_ASSET_FILES, type HullMeta } from '../modules/vesselHull'
import { FENDER_GAP_M, VESSEL_SIZE_CLASSES } from '../scenario/vesselClasses'

const meta = (file: string) => JSON.parse(readFileSync(join(MODELS_DIR, 'vessels', `${file}.meta.json`), 'utf8')) as HullMeta

describe('gangway', () => {
  it.each(VESSEL_SIZE_CLASSES)('%s: leads from the hull at deck height down to the quay edge, clear of crane rail and mooring lines', (sizeClass) => {
    const m = meta(HULL_ASSET_FILES[sizeClass])
    const { landing, foot } = gangwayEnds(m)
    expect(landing[2]).toBeGreaterThan(-FENDER_GAP_M)
    expect(foot[2]).toBeGreaterThan(0)
    expect(landing[0]).toBeLessThan(m.dimensions.loaM * 0.8)
    const { position, normal } = gangwayGeometry(m)
    expect(position.length).toBe(normal.length)
    expect(position.length / 9).toBeLessThan(700) // triangles
    const zs = position.filter((_, i) => i % 3 === 2)
    expect(Math.max(...zs)).toBeLessThan(STS_WATER_RAIL_Z - 1.5)
    expect(Math.min(...zs)).toBeGreaterThan(-FENDER_GAP_M - 0.01)
    for (const line of mooringLines(m, 60, 900)) {
      for (const p of line) expect(p[0] < foot[0] - 1 || p[0] > landing[0] + 3, `${p}`).toBe(true)
    }
  })

  it('faces outwards: every triangle winds the way its normal points', () => {
    const { position, normal } = gangwayGeometry(meta(HULL_ASSET_FILES.feeder))
    for (let i = 0; i < position.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((k) => position.slice(i + k, i + k + 3))
      const u = b.map((v, k) => v - a[k])
      const v = c.map((w, k) => w - a[k])
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      expect(n[0] * normal[i] + n[1] * normal[i + 1] + n[2] * normal[i + 2]).toBeGreaterThan(0)
    }
  })
})
