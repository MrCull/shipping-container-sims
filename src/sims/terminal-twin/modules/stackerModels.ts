/**
 * The reach stacker's detailed spreader with its turning head and boom end (#564): "Kalmar reachstacker spreader" by All_Klem,
 * CC BY 4.0, made ready by `cli/assets/stackerSpreader.ts`. Loaded once per page; the machines share geometry and material.
 */
import * as THREE from 'three'
import meta from '../assets/models/stacker/stacker-spreader.meta.json'
import { loadGltf } from './containerAssets'

const URL_GLB = new URL('../assets/models/stacker/stacker-spreader.glb', import.meta.url).href

export const STACKER_PIECES = ['frame', 'end', 'head', 'damperRear', 'damperFront'] as const
export type StackerPiece = (typeof STACKER_PIECES)[number]
export type StackerModels = Record<StackerPiece, THREE.Mesh>

/** The dampers' pins on the turning head and on the boom end, in the spreader's frame when the boom end stands as modelled, and their length (m). */
export const STACKER_DAMPERS = [
  { piece: 'damperRear', ...meta.dampers.rear },
  { piece: 'damperFront', ...meta.dampers.front },
] as const

/** The slope of the boom end as modelled (rad). */
export const STACKER_HEAD_SLOPE = meta.headSlopeRad

let cached: Promise<StackerModels> | null = null

export function loadStackerModels(): Promise<StackerModels> {
  cached ??= loadGltf(URL_GLB).then(({ scene }) => {
    const pieces = {} as StackerModels
    for (const name of STACKER_PIECES) {
      const mesh = scene.getObjectByName(name) as THREE.Mesh
      mesh.castShadow = mesh.receiveShadow = true
      const material = mesh.material as THREE.MeshStandardMaterial
      if (material.map) material.map.anisotropy = 4
      pieces[name] = mesh
    }
    return pieces
  })
  return cached
}
