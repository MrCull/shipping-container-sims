/** The ASC and SHC telescopic spreaders in the committed GLBs: at 20 ft no part of the ends runs into the fixed housing's end, and the tubes never leave it at 40 ft. */
import { join } from 'node:path'
import { getBounds, NodeIO, type Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { beforeAll, describe, expect, it } from 'vitest'
import { MODELS_DIR } from '../cli/assets/budgetCheck'
import { CASTING_SPACING_M } from '../modules/spreaderMode'

const STROKE_M = (CASTING_SPACING_M.long - CASTING_SPACING_M.short) / 2
const FILES = [
  { file: 'asc/asc.glb', axis: 2 },
  { file: 'shc/shc.glb', axis: 0 },
  { file: 'hero-equipment/hero-spreader-asc.glb', axis: 2 },
  { file: 'hero-equipment/hero-spreader-shc.glb', axis: 0 },
] as const

let io: NodeIO
beforeAll(async () => {
  await MeshoptDecoder.ready
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
})

function find(node: Node, name: string): Node | undefined {
  if (node.getName() === name) return node
  for (const c of node.listChildren()) {
    const hit = find(c, name)
    if (hit) return hit
  }
  return undefined
}

describe('telescopic spreader models', () => {
  it.each(FILES)('$file: a housing shorter than a 20 ft box, with an end on each side carrying its two twist-locks', async ({ file, axis }) => {
    const root = (await io.read(join(MODELS_DIR, file))).getRoot().listScenes()[0].listChildren()[0]
    const lod0 = find(root, 'LOD0')!
    const housing = getBounds(find(lod0, 'spreader_geo')!)
    const housingHalf = housing.max[axis]
    expect(housing.min[axis]).toBeCloseTo(-housingHalf, 2)
    for (const side of ['fore', 'aft']) {
      const end = find(lod0, `spreader_tele_${side}`)!
      const sign = Math.sign(end.getWorldTranslation()[axis])
      const locks = end.listChildren().filter((c) => c.getName().startsWith('twistlock_'))
      expect(locks).toHaveLength(2)
      for (const l of locks) {
        const at = Math.abs(l.getWorldTranslation()[axis])
        expect(at).toBeCloseTo(CASTING_SPACING_M.long / 2, 1)
        expect(at - STROKE_M).toBeGreaterThan(housingHalf) // at 20 ft the locks still stand clear of the housing
      }
      const b = getBounds(find(end, `spreader_tele_${side}_geo`)!)
      const inner = Math.min(b.min[axis] * sign, b.max[axis] * sign)
      expect(inner).toBeLessThan(housingHalf - 0.1) // at 40 ft the tubes are still inside the housing
      expect(inner - STROKE_M).toBeGreaterThan(-housingHalf) // at 20 ft they do not come out of its other end
    }
  })
})
