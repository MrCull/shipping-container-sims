/**
 * The reach stacker's models (#564). The machine, a Kalmar DRG450-65S5 with baked maps, comes from `assets/generators/tt_assets/stacker.py`.
 * Its detailed spreader with its turning head and boom end (#564) is "Kalmar reachstacker spreader" by All_Klem,
 * CC BY 4.0, made ready by `cli/assets/stackerSpreader.ts`. Loaded once per page; the machines share geometry and material.
 */
import * as THREE from 'three'
import body from '../assets/models/reach-stacker/stacker-body.meta.json'
import meta from '../assets/models/stacker/stacker-spreader.meta.json'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { loadGltf } from './containerAssets'
import { loadModelParts, type ModelPart } from './trainModels'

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

/** The pin the head turns on: above the top of the box and ahead of its middle, and how far under the boom's middle line it hangs (m). */
export const STACKER_PIN = { upM: meta.pin[1], aheadM: meta.pin[2], underArmM: meta.armAboveM }

const [pivot, foot, lug] = ['boomPivot', 'ramFoot', 'ramLug'].map((name) => body.attachPoints.find((p) => p.name === name)!)
/** Where the boom turns, in the machine's frame (forward, up). */
export const STACKER_PIVOT = { forwardM: pivot.x!, upM: pivot.y! }
/** The lift rams: their feet on the frame, and their pins along the boom and below its middle line (m). */
export const STACKER_RAM = { x: foot.z!, footY: foot.y!, footForwardM: foot.x!, alongM: lug.alongM!, belowM: lug.belowM!, lugX: lug.z! }

/** Its lit lamps, in the model's frame (m): two on each mudguard, two on the cab's brow, two on the bracket at the back. */
export const STACKER_LAMPS: [number, number, number][] = [-1, 1].flatMap((s): [number, number, number][] => [[0.78, 1.94, s * 1.42], [0.78, 1.94, s * 1.64], [-0.96, 3.24, s * 0.5], [-7.75, 2.78, s * 1.28]])

/** The machine's meshes: its body with the wheels and the boom, each near and far, the glass and the part that slides out of the boom. */
export type StackerBody = Record<'body' | 'glass' | 'wheels' | 'boom' | 'inner' | 'far' | 'boomFar', ModelPart>

const URL_BODY = new URL('../assets/models/reach-stacker/stacker-body.glb', import.meta.url).href
let cachedBody: Promise<StackerBody> | null = null

/** Loaded once per page; the six wheels are one mesh. */
export function loadStackerBody(): Promise<StackerBody> {
  cachedBody ??= loadModelParts(URL_BODY).then((parts) => {
    const wheels = body.wheels.map((w) => parts.wheel.geometry.clone().rotateY(w.side > 0 ? 0 : Math.PI).translate(w.x, w.y, w.z))
    return { ...parts, boomFar: parts['boom-far'], wheels: { geometry: mergeGeometries(wheels), material: parts.wheel.material } } as unknown as StackerBody
  })
  return cachedBody
}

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
