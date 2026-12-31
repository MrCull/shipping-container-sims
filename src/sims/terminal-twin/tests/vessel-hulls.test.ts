/**
 * Seam 4, phase 2 asset outputs, vessel hulls (TT-27). Reads the committed
 * GLBs and sidecars (no Blender) and cross-checks them against the engine's
 * bay plan (`scenario/vesselClasses.ts`): a container in any slot, placed on
 * the hull through the sidecar's bay grid, must land where the engine puts it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MODELS_DIR, checkAssetLibrary } from '../cli/assets/budgetCheck'
import { readGlbJson, type GltfJson } from '../cli/assets/glb'
import type { ContainerSize, VesselSizeClass } from '../scenario/types'
import { BAY_PITCH_M, bayAftM, cellCapacity, slotCentre, VESSEL_CLASSES, VESSEL_SIZE_CLASSES, type SlotPosition } from '../scenario/vesselClasses'
import { HULL_COAMING_M } from '../modules/hullHatchOpening'
import { hullGeometry } from '../cli/assets/hullGeometry'
import { HULL_ASSET_FILES, hullPlacement, hullSlotCentre, type HullMeta } from '../modules/vesselHull'

const DIR = join(MODELS_DIR, 'vessels')
const meta = (c: VesselSizeClass) => JSON.parse(readFileSync(join(DIR, `${HULL_ASSET_FILES[c]}.meta.json`), 'utf8')) as HullMeta
const glb = (c: VesselSizeClass) => readGlbJson(join(DIR, `${HULL_ASSET_FILES[c]}.glb`))

function node(json: GltfJson, name: string) {
  const found = (json.nodes ?? []).find((n) => n.name === name)
  if (!found) throw new Error(`no node ${name}`)
  return found
}

/** Asset-space bounds of one mesh node (accessor min/max, dequantised through the node's TRS; no rotation used). */
function meshBounds(json: GltfJson, name: string): { min: number[]; max: number[] } {
  const n = node(json, name)
  const mesh = json.meshes![n.mesh!]
  const t = n.translation ?? [0, 0, 0]
  const s = n.scale ?? [1, 1, 1]
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const p of mesh.primitives) {
    const a = json.accessors![p.attributes.POSITION]
    if (!a.min || !a.max) throw new Error(`${name}: POSITION accessor has no bounds`)
    const unit = a.normalized ? ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[a.componentType ?? 5126] : 1
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], t[k] + (s[k] * a.min[k]) / unit)
      max[k] = Math.max(max[k], t[k] + (s[k] * a.max[k]) / unit)
    }
  }
  return { min, max }
}

describe('vessel hull assets', () => {
  it('there is one hull per size class, each with a sidecar, within the vessel budgets', () => {
    const report = checkAssetLibrary()
    expect(report.problems).toEqual([])
    const hulls = report.assets.filter((a) => a.kind === 'vessel')
    expect(hulls.map((a) => a.name).sort()).toEqual(VESSEL_SIZE_CLASSES.map((c) => HULL_ASSET_FILES[c]).sort())
    for (const h of hulls) {
      expect(h.lods.LOD0.triangles, h.name).toBeGreaterThan(8000)
      expect(h.lods.LOD1.triangles, h.name).toBeGreaterThan(1500)
      expect(h.lods.LOD1.triangles, h.name).toBeLessThan(h.lods.LOD0.triangles)
      expect(h.lods.LOD2.triangles, h.name).toBeLessThan(h.lods.LOD1.triangles)
      expect(h.lods.LOD2.triangles, h.name).toBeGreaterThan(150)
    }
    for (const c of VESSEL_SIZE_CLASSES) {
      for (const view of ['side', 'three-quarter', 'bow']) {
        expect(existsSync(join(DIR, 'previews', `${HULL_ASSET_FILES[c]}-${view}.webp`)), `${c} ${view} preview`).toBe(true)
      }
    }
  })

  it.each(VESSEL_SIZE_CLASSES)('%s: the sidecar bay grid matches the engine bay plan', (sizeClass) => {
    const spec = VESSEL_CLASSES[sizeClass]
    const m = meta(sizeClass)
    expect(m.sizeClass).toBe(sizeClass)
    expect(m.bayGrid).toMatchObject({ bays: spec.bays, rows: spec.rows, holdTiers: spec.holdTiers, deckTiers: spec.deckTiers })
    expect(m.dimensions.loaM).toBeCloseTo(spec.loaM, 3)
    expect(m.dimensions.beamM).toBeCloseTo(spec.beamM, 3)

    const berthX = 137.5
    const tiers = spec.holdTiers + spec.deckTiers
    const slots: SlotPosition[] = []
    for (let bay = 0; bay < spec.bays; bay++)
      for (const row of [0, spec.rows - 1])
        for (const tier of [0, spec.holdTiers - 1, spec.holdTiers, tiers - 1])
          for (const half of [null, 'aft', 'fore'] as const) slots.push({ bay, row, tier, half })
    const place = hullPlacement(m, berthX)
    for (const slot of slots) {
      for (const size of ['20', '40', '40HC'] as ContainerSize[]) {
        const local = hullSlotCentre(m, slot, size)
        const world = { x: local.x + place.x, y: local.y + place.y, z: local.z + place.z }
        const engine = slotCentre(spec, berthX, slot, size)
        const label = `${sizeClass} ${JSON.stringify(slot)} ${size}`
        expect(world.x, label).toBeCloseTo(engine.x, 3)
        expect(world.y, label).toBeCloseTo(engine.y, 3)
        expect(world.z, label).toBeCloseTo(engine.z, 3)
      }
    }
  })

  it.each(VESSEL_SIZE_CLASSES)('%s: the hull geometry is built on that grid', (sizeClass) => {
    const spec = VESSEL_CLASSES[sizeClass]
    const m = meta(sizeClass)
    const json = glb(sizeClass)
    const [ox, oy, oz] = m.bayGrid.origin
    // The bay_grid marker node sits on the sidecar origin.
    const marker = node(json, 'bay_grid')
    expect(marker.translation?.[0]).toBeCloseTo(ox, 3)
    expect(marker.translation?.[1]).toBeCloseTo(oy, 3)
    expect(marker.translation?.[2]).toBeCloseTo(oz, 3)
    // The hull spans the LOA from the stern (x = 0) and the beam about the centreline.
    const hull = meshBounds(json, 'hull')
    expect(hull.min[0]).toBeCloseTo(0, 1)
    expect(hull.max[0]).toBeCloseTo(spec.loaM, 1)
    expect(hull.max[2] - hull.min[2]).toBeCloseTo(spec.beamM, 1)
    expect(hull.min[1]).toBeCloseTo(-m.dimensions.draftM, 1)
    // Hatch-cover tops are the deck-stack base; they cover every bay and row.
    // (1 cm: meshopt quantises positions to ~5 mm over a 300+ m mesh.)
    const hatch = meshBounds(json, 'hatch_covers')
    expect(Math.abs(hatch.max[1] - oy)).toBeLessThan(0.01)
    expect(hatch.min[0]).toBeLessThan(ox + 1)
    expect(hatch.min[0]).toBeGreaterThan(ox)
    const foreEnd = m.bayGrid.bayAftX[spec.bays - 1] + m.bayGrid.bayPitchM
    expect(hatch.max[0]).toBeGreaterThan(foreEnd - 1)
    expect(hatch.max[0]).toBeLessThan(foreEnd)
    expect(hatch.max[2]).toBeGreaterThanOrEqual(oz)
    expect(hatch.min[2]).toBeLessThanOrEqual(oz - spec.rows * m.bayGrid.rowPitchM)
    // Lashing bridges stand between bays, inside the beam.
    const lashing = meshBounds(json, 'lashing_bridges')
    expect(lashing.max[2] - lashing.min[2]).toBeLessThanOrEqual(spec.beamM)
    expect(lashing.max[1]).toBeLessThanOrEqual(oy + spec.deckTiers * m.bayGrid.tierPitchM)
    expect(lashing.min[0]).toBeGreaterThan(ox)
  })
})

/**
 * #302, #568: the engine's superstructure figures (`VesselClassSpec.superstructures`) mirror the committed hull sidecars, so
 * the boom clearance check runs against the hull that is drawn.
 */
describe('vessel superstructure figures', () => {
  it.each(VESSEL_SIZE_CLASSES)('%s: place and height of bridge and funnel match the hull sidecar', (sizeClass) => {
    const m = meta(sizeClass)
    const spec = VESSEL_CLASSES[sizeClass]
    expect(spec.superstructures.map((s) => s.kind)).toEqual(spec.bayGaps ? ['funnel', 'bridge'] : ['bridge'])
    for (const s of spec.superstructures) {
      const drawn = m.superstructures.find((x) => x.kind === s.kind)!
      expect(s.fromM, s.kind).toBeCloseTo(drawn.fromX, 3)
      expect(s.toM, s.kind).toBeCloseTo(drawn.toX, 3)
      expect(s.topM, s.kind).toBeCloseTo(drawn.topY - m.waterline.quayLevelAboveWaterlineM, 3)
    }
    // the mast top is the highest point of the drawn hull
    const bridge = m.superstructures.find((x) => x.kind === 'bridge')!
    expect(bridge.topY).toBeCloseTo(m.dimensions.airDraftM, 3)
    expect(meshBounds(glb(sizeClass), 'hull').max[1]).toBeCloseTo(m.dimensions.airDraftM, 1)
  })
})

describe('bridge forward, funnel aft (#568)', () => {
  const LAYOUT = {
    ulcv: { groups: [[14, 70], [84, 280], [296, 380]], bays: 24, cells: 9288 },
    'neo-panamax': { groups: [[30, 86], [106, 246], [262, 346]], bays: 20, cells: 4720 },
  } as const
  const BIG = Object.keys(LAYOUT) as (keyof typeof LAYOUT)[]

  it.each(BIG)('%s: the bays stand in three runs with the bridge and the funnel in the gaps, and carry as many boxes', (sizeClass) => {
    const spec = VESSEL_CLASSES[sizeClass]
    const { groups, bays, cells } = LAYOUT[sizeClass]
    const runs: number[][] = []
    for (let bay = 0; bay < spec.bays; bay++) {
      const x = bayAftM(spec, bay)
      if (runs.length > 0 && Math.abs(runs[runs.length - 1][1] - x) < 1e-9) runs[runs.length - 1][1] += BAY_PITCH_M
      else runs.push([x, x + BAY_PITCH_M])
    }
    expect(runs).toEqual(groups)
    expect(spec.bays).toBe(bays)
    expect(cellCapacity(spec)).toBe(cells)
    for (const s of spec.superstructures) {
      const between = groups.findIndex((g) => g[0] >= s.toM)
      expect(between, s.kind).toBe(s.kind === 'funnel' ? 1 : 2)
      expect(groups[between - 1][1], s.kind).toBeLessThanOrEqual(s.fromM)
    }
  })

  it.each(BIG)('%s: no hatch cover, lashing bridge or box stands in a gap, and no outer row over the side', async (sizeClass) => {
    const m = meta(sizeClass)
    const spec = VESSEL_CLASSES[sizeClass]
    const gaps = LAYOUT[sizeClass].groups.slice(1).map((g, i) => [LAYOUT[sizeClass].groups[i][1], g[0]])
    const inGap = (x: number) => gaps.some(([a, b]) => x > a + 0.05 && x < b - 0.05)
    const { part } = await hullGeometry(sizeClass)
    const points = (node: string): number[][] => {
      const p = Array.from(part(node).attributes.position.array)
      return Array.from({ length: p.length / 3 }, (_, i) => p.slice(3 * i, 3 * i + 3))
    }
    expect(points('hatch_covers').filter((p) => inGap(p[0]))).toEqual([])
    expect(points('lashing_bridges').filter((p) => inGap(p[0]))).toEqual([])
    // the deck edge is at least as wide as the outer row all along the bays
    const deckY = m.bayGrid.holdTopY - HULL_COAMING_M
    const row = (spec.rows * m.bayGrid.rowPitchM) / 2
    const edge = points('hull').filter((p) => Math.abs(p[1] - deckY) < 0.05 && p[0] >= bayAftM(spec, 0) - 0.1 && p[0] <= spec.loaM - 20 && !gaps.some(([a, b]) => p[0] > a - 0.1 && p[0] < b + 0.1))
    const byX = new Map<number, number>()
    for (const p of edge) byX.set(Math.round(p[0]), Math.max(byX.get(Math.round(p[0])) ?? 0, Math.abs(p[2])))
    const widest = [...byX].filter(([, z]) => z > row - 2)
    expect(widest.length).toBeGreaterThan(5)
    for (const [x, z] of widest) expect(z, `deck edge at ${x} m`).toBeGreaterThanOrEqual(row - 0.02)
  })
})
