/**
 * The phase 2 shuttle-carrier model (TT-25): loads `assets/models/shc/shc.glb`
 * once per page and builds one rigged instance per SHC (cloned LOD subtrees
 * sharing geometry and the atlas material). `ShcRig.pose()` drives the rig from
 * a scene-model pose: wheel roll from the odometer, steering from the path
 * curvature, hoist from the spreader lift. Every LOD repeats the rig node
 * names, so each name maps to one node per LOD.
 *
 * Offline: the GLB URL is bundled by Vite and the meshopt decoder ships with Three.js.
 */
import * as THREE from 'three'
import { loadGltf } from './containerAssets'
import { heroBodyMount, heroSpreaderMount, type HeroMount } from './heroEquipmentMount'
import { spreaderLengthM, type SpreaderMode, type SpreaderShape } from './spreaderMode'
import { castsSpreaderShadow, SpreaderTelescope } from './spreaderTelescope'
import meta from '../assets/models/shc/shc.meta.json'

/** GLTFLoader renames duplicate node names (`wheel_fl_1`); the file's own name is kept in `userData.name`. */
const nodeName = (o: THREE.Object3D): string => (o.userData.name as string | undefined) ?? o.name

export const SHC_ASSET_URL = new URL('../assets/models/shc/shc.glb', import.meta.url).href

/** Sidecar facts the renderer needs (all read from `shc.meta.json`, not hard-coded). */
export const SHC_RIG = {
  tyreRadiusM: meta.wheel.radiusM,
  /** Height of the twist-lock plane above the ground with the hoist raised (hoist = 0). */
  attachRestY: meta.attachPoints.find((a) => a.name === 'container_attach')!.position[1],
  hoistMinM: meta.travelLimits.hoist.minM,
  hoistMaxM: meta.travelLimits.hoist.maxM,
  steerMaxRad: THREE.MathUtils.degToRad(meta.travelLimits.steer_fl.maxDeg),
  twistLockedRad: THREE.MathUtils.degToRad(meta.travelLimits.twistlock_fl.maxDeg),
  lengthM: meta.dimensions.lengthM,
  widthM: meta.dimensions.widthM,
  heightM: meta.dimensions.heightM,
}

/**
 * [A] The GLB is 6.7 m wide over its walkways; a real shuttle carrier of this class is about 4.9 m and stands on pads 5.5 m apart. The rig is
 * drawn this much narrower (5.4 m over the walkways, 4.6 m over the wheels), so neighbours do not run into each other.
 * The spreader keeps its width: it must fit the box.
 */
export const SHC_WIDTH_SCALE = 0.8

/** [A] LOD switch distances (m) from the camera, with 15% hysteresis. */
export const SHC_LOD_DISTANCES = { lod0: 70, lod1: 380, hysteresis: 1.15 }

/** The fleet number in an SHC id (`SHC07` -> 7), or null when the id carries none. */
export function shcFleetNumber(id: string): number | null {
  const m = /(\d+)$/.exec(id)
  return m ? Number(m[1]) : null
}

/**
 * A copy of the plate material whose UVs point at the fleet-number tile of SHC `number` (1 = tile 0). The
 * GLB authors the plate UVs for tile 0; the tile grid comes from the sidecar. Numbers beyond the plate
 * count wrap, and an id without a number shows tile 0.
 */
export function shcPlateMaterial(source: THREE.MeshStandardMaterial, number: number | null): THREE.MeshStandardMaterial {
  const p = meta.branding.fleetNumbers
  const mat = source.clone()
  const i = (((number ?? 1) - p.first) % p.count + p.count) % p.count
  const offset = new THREE.Vector2((i % p.cols) * p.tileSizeUv[0], Math.floor(i / p.cols) * p.tileSizeUv[1])
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.plateOffset = { value: offset }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 plateOffset;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv += plateOffset;\n#endif')
  }
  mat.customProgramCacheKey = () => 'tt-shc-plate'
  mat.userData.plateIndex = i
  return mat
}

const CORNERS = ['fl', 'fr', 'rl', 'rr'] as const

export interface ShcRigPose {
  x: number
  z: number
  yaw: number
  steerRad: number
  odometerM: number
  /** Twist-lock plane height above the ground (box top while carrying). */
  attachY: number
  /** True while a box hangs from the spreader. */
  carrying: boolean
  /** Spreader length this frame (#142); omitted = 40 ft. */
  spreader?: SpreaderShape
}

/** What the rig was last told (dev API / smoke tests). */
export interface ShcRigState {
  lod: 0 | 1 | 2
  steerRad: number
  wheelRollRad: number
  hoistM: number
  carrying: boolean
  /** Spreader mode (while it slides: the one it slides to) and its twist-lock pattern length (m) as last drawn (#142). */
  spreaderMode: SpreaderMode
  spreaderLengthM: number
}

export interface ShcModel {
  /** The loaded scene (root node `shc` with LOD0..LOD2). */
  source: THREE.Object3D
}

let cached: Promise<ShcModel> | null = null

export function loadShcModel(): Promise<ShcModel> {
  if (!cached) {
    cached = (async () => {
      const gltf = await loadGltf(SHC_ASSET_URL)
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

/** The fleet-number plate material name in shc.glb (and hero-shc.glb): each SHC gets its own copy. */
const SHC_PLATE = 'shc_plate'

/** One SHC instance: three LOD clones, a pose method and the LOD choice. */
export class ShcRig {
  readonly root = new THREE.Group()
  private readonly lods: THREE.Object3D[] = []
  private readonly steer: Record<(typeof CORNERS)[number], THREE.Object3D[]>
  private readonly wheel: Record<(typeof CORNERS)[number], THREE.Object3D[]>
  private readonly hoist: THREE.Object3D[] = []
  private readonly hoistRestY: number[] = []
  private readonly twistlocks: THREE.Object3D[] = []
  private readonly telescope = new SpreaderTelescope('x')
  private readonly plates: THREE.Material[] = []
  /** Where the hero spreader goes (#273): the LOD0 `spreader` node and its rest pose. */
  readonly heroMount: HeroMount | null
  /** Where the hero SHC body goes (#275): the LOD0 node minus its `spreader` subtree, measured to the carrier's centre. */
  readonly heroBodyMount: HeroMount
  private lod: 0 | 1 | 2 = 0
  private state: ShcRigState = { lod: 0, steerRad: 0, wheelRollRad: 0, hoistM: 0, carrying: false, spreaderMode: '40', spreaderLengthM: spreaderLengthM('40') }

  constructor(model: ShcModel, id: string) {
    this.root.name = id
    this.root.scale.z = SHC_WIDTH_SCALE
    const fleetNumber = shcFleetNumber(id)
    const clone = model.source.clone(true)
    this.steer = { fl: [], fr: [], rl: [], rr: [] }
    // the hero body's `shc_plate` mesh takes this SHC's fleet-number plate material (LOD0's)
    const lod0Plates = new Map<string, THREE.Material>()
    this.wheel = { fl: [], fr: [], rl: [], rr: [] }
    for (const n of ['LOD0', 'LOD1', 'LOD2']) {
      const lod = clone.getObjectByName(n)
      if (!lod) throw new Error('shc.glb has no ' + n)
      this.lods.push(lod)
      lod.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = n !== 'LOD2' && castsSpreaderShadow(nodeName(o))
          if (!Array.isArray(mesh.material) && mesh.material.name === SHC_PLATE) {
            mesh.material = shcPlateMaterial(mesh.material as THREE.MeshStandardMaterial, fleetNumber)
            this.plates.push(mesh.material)
            if (n === 'LOD0') lod0Plates.set(SHC_PLATE, mesh.material)
          }
        }
        const name = nodeName(o)
        for (const c of CORNERS) {
          if (name === 'steer_' + c) this.steer[c].push(o)
          else if (name === 'wheel_' + c) this.wheel[c].push(o)
        }
        if (name === 'spreader') o.scale.z /= SHC_WIDTH_SCALE
        if (name === 'hoist') {
          this.hoist.push(o)
          this.hoistRestY.push(o.position.y)
        } else if (name.startsWith('twistlock_')) this.twistlocks.push(o)
        this.telescope.add(o, name, n)
      })
      this.root.add(lod)
    }
    this.heroMount = heroSpreaderMount(this.lods[0])
    this.heroBodyMount = heroBodyMount(this.lods[0], model.source.getObjectByName('LOD0')!, new THREE.Vector3(0, SHC_RIG.heightM / 2, 0), { skip: 'spreader', materials: lod0Plates })
    this.setLod(0)
  }

  /** Picks the LOD for a camera distance (with hysteresis) and shows only that subtree. */
  chooseLod(distance: number): 0 | 1 | 2 {
    const h = this.lod === 0 ? SHC_LOD_DISTANCES.hysteresis : 1
    const h1 = this.lod <= 1 ? SHC_LOD_DISTANCES.hysteresis : 1
    const next = distance <= SHC_LOD_DISTANCES.lod0 * h ? 0 : distance <= SHC_LOD_DISTANCES.lod1 * h1 ? 1 : 2
    this.setLod(next)
    return next
  }

  setLod(level: 0 | 1 | 2): void {
    this.lod = level
    this.lods.forEach((n, i) => (n.visible = i === level))
    this.state.lod = level
  }

  /** Poses the whole vehicle. */
  pose(p: ShcRigPose): void {
    this.root.position.set(p.x, 0, p.z)
    this.root.rotation.y = p.yaw
    const roll = -p.odometerM / SHC_RIG.tyreRadiusM
    for (const c of CORNERS) {
      const front = c[0] === 'f'
      const steer = (front ? 1 : -1) * p.steerRad
      for (const n of this.steer[c]) n.rotation.y = steer
      for (const n of this.wheel[c]) n.rotation.z = roll
    }
    const hoistM = Math.min(SHC_RIG.hoistMaxM, Math.max(SHC_RIG.hoistMinM, p.attachY - SHC_RIG.attachRestY))
    this.hoist.forEach((n, i) => (n.position.y = this.hoistRestY[i] + hoistM))
    for (const n of this.twistlocks) n.rotation.y = p.carrying ? SHC_RIG.twistLockedRad : 0
    const lengthM = p.spreader?.lengthM ?? spreaderLengthM('40')
    this.telescope.setLength(lengthM)
    this.state = { lod: this.lod, steerRad: p.steerRad, wheelRollRad: roll, hoistM, carrying: p.carrying, spreaderMode: p.spreader?.mode ?? '40', spreaderLengthM: lengthM }
  }

  /** Frees this SHC's own plate materials (geometry and the atlas material are shared). */
  dispose(): void {
    for (const m of this.plates) m.dispose()
    this.plates.length = 0
  }

  get rigState(): ShcRigState {
    return this.state
  }
}
