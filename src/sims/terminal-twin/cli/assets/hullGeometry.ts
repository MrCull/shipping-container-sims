/** The committed hull GLBs as plain vertex positions, for the tests that check the drawn geometry. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NodeIO, type Node as GltfNode } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { MODELS_DIR } from './budgetCheck'
import type { HullMeshData } from '../../modules/hullHatchOpening'
import { HULL_ASSET_FILES, type HullMeta } from '../../modules/vesselHull'
import type { VesselSizeClass } from '../../scenario/types'

/** A hull's sidecar, and any node of its GLB with everything under it as non-indexed asset-frame positions (node transforms and meshopt quantisation applied). */
export async function hullGeometry(sizeClass: VesselSizeClass): Promise<{ meta: HullMeta; part: (node: string) => HullMeshData }> {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  const doc = await io.read(join(MODELS_DIR, 'vessels', `${HULL_ASSET_FILES[sizeClass]}.glb`))
  const nodes = doc.getRoot().listNodes()
  const parent = new Map<GltfNode, GltfNode>()
  for (const n of nodes) for (const c of n.listChildren()) parent.set(c, n)
  // scale and translation of a node in the asset frame (the hull GLB has no rotations)
  const frame = (nd: GltfNode) => {
    const chain: GltfNode[] = []
    for (let c: GltfNode | undefined = nd; c; c = parent.get(c)) chain.unshift(c)
    let s = [1, 1, 1]
    let t = [0, 0, 0]
    for (const c of chain) {
      t = t.map((v, i) => v + s[i] * c.getTranslation()[i])
      s = s.map((v, i) => v * c.getScale()[i])
    }
    return { s, t }
  }
  const part = (name: string): HullMeshData => {
    const root = nodes.find((n) => n.getName() === name)
    if (!root) throw new Error(`hull ${sizeClass} has no node ${name}`)
    const out: number[] = []
    const walk = (nd: GltfNode) => {
      const mesh = nd.getMesh()
      if (mesh) {
        const { s, t } = frame(nd)
        for (const prim of mesh.listPrimitives()) {
          const acc = prim.getAttribute('POSITION')
          if (!acc) throw new Error(`hull ${sizeClass} ${name} has a primitive without positions`)
          const pos = acc.getArray()!
          const unit = acc.getNormalized() ? ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[acc.getComponentType()] : 1
          const idx = prim.getIndices()?.getArray() ?? null
          const count = idx ? idx.length : pos.length / 3
          for (let k = 0; k < count; k++) {
            const v = idx ? idx[k] : k
            for (let c = 0; c < 3; c++) out.push((pos[v * 3 + c] / unit) * s[c] + t[c])
          }
        }
      }
      for (const c of nd.listChildren()) walk(c)
    }
    walk(root)
    return { index: null, attributes: { position: { array: Float32Array.from(out), itemSize: 3 } } }
  }
  const meta = JSON.parse(readFileSync(join(MODELS_DIR, 'vessels', `${HULL_ASSET_FILES[sizeClass]}.meta.json`), 'utf8')) as HullMeta
  return { meta, part }
}
