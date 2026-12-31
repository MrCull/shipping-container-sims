/**
 * The phase 2 stacking-crane model (TT-24): loads `assets/models/asc/asc.glb`
 * once per page and builds one rigged instance per ASC (cloned LOD subtrees
 * sharing geometry and the atlas material). `AscRig.pose()` drives the rig from
 * a scene-model pose through the pure maths in `ascRig.ts`: `gantry` along the
 * block rails, `trolley` across the rows, `hoist` and the scaled `ropes`, and
 * the twist-locks. Every LOD repeats the rig node names, so each name maps to
 * one node per LOD.
 *
 * Offline: the GLB URL is bundled by Vite and the meshopt decoder ships with Three.js.
 */
import * as THREE from 'three'
import { loadGltf } from './containerAssets'
import { ASC_MODEL, ascRigValues, ascScaleY, widenedX } from './ascRig'
import { heroSpreaderMount, type HeroMount } from './heroEquipmentMount'
import { spreaderLengthM, type SpreaderMode, type SpreaderShape } from './spreaderMode'
import { castsSpreaderShadow, SpreaderTelescope } from './spreaderTelescope'
import meta from '../assets/models/asc/asc.meta.json'

/** GLTFLoader renames duplicate node names (`hoist_1`); the file's own name is kept in `userData.name`. */
const nodeName = (o: THREE.Object3D): string => (o.userData.name as string | undefined) ?? o.name

const ASC_REST_PLANE = ASC_MODEL.restAttachY

export const ASC_ASSET_URL = new URL('../assets/models/asc/asc.glb', import.meta.url).href

/** [A] LOD switch distances (m) from the camera (the sidecar's `lods.*.maxDistanceM`), with 15% hysteresis. An ASC is 25 m wide, so these are wider than the SHC's. */
export const ASC_LOD_DISTANCES = { lod0: meta.lods.LOD0.maxDistanceM, lod1: meta.lods.LOD1.maxDistanceM, hysteresis: 1.15 }

export interface AscRigPose {
  /** Block centre line (world X). */
  blockX: number
  /** Trolley offset across the rows from the block centre line. */
  trolleyX: number
  gantryZ: number
  /** Twist-lock plane height above the ground (box top while carrying). */
  attachY: number
  carrying: boolean
  /** Number of tiers the block was configured with (decides the vertical stretch). */
  tiers: number
  /** How much wider than the model the crane is (m). */
  extraSpanM?: number
  /** Spreader length this frame (#142); omitted = 40 ft. */
  spreader?: SpreaderShape
}

/** What the rig was last told (dev API / smoke tests). */
export interface AscRigState {
  lod: 0 | 1 | 2
  gantryZ: number
  trolleyX: number
  hoistM: number
  ropeScale: number
  scaleY: number
  carrying: boolean
  /** Spreader mode (while it slides: the one it slides to) and its twist-lock pattern length (m) as last drawn (#142). */
  spreaderMode: SpreaderMode
  spreaderLengthM: number
}

export interface AscModel {
  /** The loaded scene (root node `asc` with LOD0..LOD2). */
  source: THREE.Object3D
}

let cached: Promise<AscModel> | null = null

export function loadAscModel(): Promise<AscModel> {
  if (!cached) {
    cached = (async () => {
      const gltf = await loadGltf(ASC_ASSET_URL)
      const source = gltf.scene.children[0] ?? gltf.scene
      source.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const mat = mesh.material as THREE.MeshStandardMaterial
        if (mat.map) mat.map.anisotropy = 4
        mat.roughness = Math.min(1, Math.max(mat.roughness, 0.55))
      })
      return { source }
    })()
    cached.catch(() => {
      cached = null
    })
  }
  return cached
}

/** The model with its gantry `extraM` wider (`ascRig.ts#widenedX`), for blocks of more rows; trolley and hoist stay as they are. */
export function widenAscModel(model: AscModel, extraM: number): AscModel {
  if (extraM === 0) return model
  const source = model.source.clone(true)
  const point = new THREE.Vector3()
  source.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || nodeName(o.parent ?? o) !== 'gantry') return
    // the file stores quantised positions under a node that scales them: work in the gantry's own metres
    mesh.updateMatrix()
    const geometry = mesh.geometry.clone()
    const from = mesh.geometry.getAttribute('position')
    const at = new Float32Array(from.count * 3)
    for (let i = 0; i < from.count; i++) {
      point.fromBufferAttribute(from, i).applyMatrix4(mesh.matrix)
      at.set([widenedX(point.x, extraM), point.y, point.z], i * 3)
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(at, 3))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    mesh.geometry = geometry
    mesh.position.set(0, 0, 0)
    mesh.scale.set(1, 1, 1)
  })
  return { source }
}

interface Rest {
  o: THREE.Object3D
  x: number
  y: number
  z: number
}

/** One ASC instance: three LOD clones, a pose method and the LOD choice. */
export class AscRig {
  readonly root = new THREE.Group()
  private readonly lods: THREE.Object3D[] = []
  private readonly gantry: Rest[] = []
  private readonly trolley: Rest[] = []
  private readonly hoist: Rest[] = []
  private readonly ropes: THREE.Object3D[] = []
  private readonly twistlocks: THREE.Object3D[] = []
  private readonly telescope = new SpreaderTelescope('z')
  /** Where the hero spreader goes (#273): the LOD0 `spreader` node and its rest pose. */
  readonly heroMount: HeroMount | null
  private lod: 0 | 1 | 2 = 0
  private state: AscRigState = { lod: 0, gantryZ: 0, trolleyX: 0, hoistM: 0, ropeScale: 1, scaleY: 1, carrying: false, spreaderMode: '40', spreaderLengthM: spreaderLengthM('40') }

  constructor(model: AscModel, id: string) {
    this.root.name = id
    const clone = model.source.clone(true)
    for (const n of ['LOD0', 'LOD1', 'LOD2']) {
      const lod = clone.getObjectByName(n)
      if (!lod) throw new Error('asc.glb has no ' + n)
      this.lods.push(lod)
      lod.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh) mesh.castShadow = n !== 'LOD2' && castsSpreaderShadow(nodeName(o))
        const name = nodeName(o)
        const rest = { o, x: o.position.x, y: o.position.y, z: o.position.z }
        if (name === 'gantry') this.gantry.push(rest)
        else if (name === 'trolley') this.trolley.push(rest)
        else if (name === 'hoist') this.hoist.push(rest)
        else if (name === 'ropes') this.ropes.push(o)
        else if (name.startsWith('twistlock_')) this.twistlocks.push(o)
        this.telescope.add(o, name, n)
      })
      this.root.add(lod)
    }
    this.heroMount = heroSpreaderMount(this.lods[0])
    this.setLod(0)
    this.pose({ blockX: 0, trolleyX: 0, gantryZ: 0, attachY: ASC_REST_PLANE, carrying: false, tiers: 1 })
  }

  /** Picks the LOD for a camera distance (with hysteresis) and shows only that subtree. */
  chooseLod(distance: number): 0 | 1 | 2 {
    const h = this.lod === 0 ? ASC_LOD_DISTANCES.hysteresis : 1
    const h1 = this.lod <= 1 ? ASC_LOD_DISTANCES.hysteresis : 1
    const next = distance <= ASC_LOD_DISTANCES.lod0 * h ? 0 : distance <= ASC_LOD_DISTANCES.lod1 * h1 ? 1 : 2
    this.setLod(next)
    return next
  }

  setLod(level: 0 | 1 | 2): void {
    this.lod = level
    this.lods.forEach((n, i) => (n.visible = i === level))
    this.state.lod = level
  }

  /** Poses the whole crane. */
  pose(p: AscRigPose): void {
    const scaleY = ascScaleY(p.tiers)
    const v = ascRigValues({ trolleyX: p.trolleyX, gantryZ: p.gantryZ, attachY: p.attachY, carrying: p.carrying, scaleY, extraSpanM: p.extraSpanM })
    this.root.position.set(p.blockX, 0, 0)
    this.root.scale.set(1, scaleY, 1)
    for (const r of this.gantry) r.o.position.z = r.z + v.gantryZ
    for (const r of this.trolley) r.o.position.x = r.x + v.trolleyX
    for (const r of this.hoist) r.o.position.y = r.y + v.hoistM
    for (const o of this.ropes) o.scale.y = v.ropeScale
    for (const o of this.twistlocks) o.rotation.y = v.twistRad
    const lengthM = p.spreader?.lengthM ?? spreaderLengthM('40')
    this.telescope.setLength(lengthM)
    this.state = { lod: this.lod, gantryZ: v.gantryZ, trolleyX: v.trolleyX, hoistM: v.hoistM, ropeScale: v.ropeScale, scaleY, carrying: p.carrying, spreaderMode: p.spreader?.mode ?? '40', spreaderLengthM: lengthM }
  }

  get rigState(): AscRigState {
    return this.state
  }
}
