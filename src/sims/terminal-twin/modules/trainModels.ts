/**
 * The trains' models (#564): locomotives, wagons and track made by `assets/generators/tt_assets/trains.py`, each with its own
 * baked maps. A twin loads only the set its wagons need, once per page; every train and wagon shares it.
 */
import * as THREE from 'three'
import euro4000 from '../assets/models/trains/loco-eu.meta.json'
import sd70 from '../assets/models/trains/loco-na.meta.json'
import iberian from '../assets/models/trains/track-iberian.meta.json'
import standard from '../assets/models/trains/track-standard.meta.json'
import { loadGltf, toFloatGeometry } from './containerAssets'

/** Flat wagons behind a European locomotive, or wells behind an American one. */
export type TrainSet = 'flat' | 'well'

const FILES: Record<TrainSet, Record<'loco' | 'wagon' | 'track', string>> = {
  flat: {
    loco: new URL('../assets/models/trains/loco-eu.glb', import.meta.url).href,
    wagon: new URL('../assets/models/trains/wagon-flat.glb', import.meta.url).href,
    track: new URL('../assets/models/trains/track-iberian.glb', import.meta.url).href,
  },
  well: {
    loco: new URL('../assets/models/trains/loco-na.glb', import.meta.url).href,
    wagon: new URL('../assets/models/trains/wagon-well.glb', import.meta.url).href,
    track: new URL('../assets/models/trains/track-standard.glb', import.meta.url).href,
  },
}

/** Half a locomotive, to where it meets the first wagon, and the middles of its bogies (m). */
export const LOCO: Record<TrainSet, { halfM: number; bogieX: number[] }> = {
  flat: { halfM: euro4000.dimensions.overBuffersM / 2, bogieX: euro4000.attachPoints.map((p) => p.x) },
  well: { halfM: sd70.dimensions.overCouplersM / 2, bogieX: sd70.attachPoints.map((p) => p.x) },
}
/** The lit lamps at a locomotive's leading end, in its own frame (m). */
export const LOCO_LAMPS: Record<TrainSet, [number, number, number][]> = {
  flat: [[11.16, 2.24, -0.54], [11.16, 2.24, 0.54], [10.2, 3.87, 0]],
  well: [[10.72, 1.98, -0.98], [10.72, 1.98, 0.98], [9.97, 3, 0]],
}
export const TRACK = { flat: iberian.dimensions, well: standard.dimensions }

/** One mesh of a model, its geometry in the vehicle's own frame. */
export interface ModelPart {
  geometry: THREE.BufferGeometry
  material: THREE.MeshStandardMaterial
}
export type ModelParts = Record<string, ModelPart>
export type TrainModels = Record<'loco' | 'wagon' | 'track', ModelParts>

/** Every mesh of a model by its name. */
export async function loadModelParts(url: string): Promise<ModelParts> {
  const { scene } = await loadGltf(url)
  scene.updateMatrixWorld(true)
  const parts: ModelParts = {}
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.MeshStandardMaterial
    for (const map of [material.map, material.normalMap, material.roughnessMap]) if (map) map.anisotropy = 8
    parts[mesh.name] = { geometry: toFloatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld), material }
  })
  return parts
}

const cached: Partial<Record<TrainSet, Promise<TrainModels>>> = {}

export function loadTrainModels(set: TrainSet): Promise<TrainModels> {
  const { loco, wagon, track } = FILES[set]
  return (cached[set] ??= Promise.all([loadModelParts(loco), loadModelParts(wagon), loadModelParts(track)]).then(([l, w, t]) => ({ loco: l, wagon: w, track: t })))
}
