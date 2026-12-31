/**
 * The phase 2 truck models (TT-26): three tractors (`high` a Volvo FH, `mid` a Scania R, `day` a DAF XF), each GLB holding the tractor and the skeletal chassis
 * (`assets/models/trucks/truck-cab-{high,mid,day}.glb`). Loaded once per page; one rigged instance per truck (cloned LOD
 * subtrees sharing geometry; materials are shared per cab shape and livery tile). `TruckRig.pose()` drives the rig from a
 * scene-model truck pose: wheel roll from the odometer, front steering, the tractor swinging about the fifth wheel, and
 * the model's offset along its heading so the box rests on the right twist-locks.
 *
 * Livery: TEXCOORD_0 is authored for atlas tile 0 of a 4 x 2 tile atlas (cab colour + maker wordmark); a livery is a
 * texture clone whose offset shifts the UVs to its tile (clones share the image). The surface map (gloss, metal) is not shifted:
 * it is the same for every livery and laid out for tile 0 only. A cab wears only its own maker's liveries.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { loadGltf, toFloatGeometry } from './containerAssets'
import { isRailTractorId } from '../engine'
import { TRUCK } from './equipmentDims'
import type { HeroEquipmentKind } from './heroEquipmentAssets'
import { heroBodyMount, type HeroMount } from './heroEquipmentMount'
import high from '../assets/models/trucks/truck-cab-high.meta.json'
import mid from '../assets/models/trucks/truck-cab-mid.meta.json'
import day from '../assets/models/trucks/truck-cab-day.meta.json'

/** GLTFLoader renames duplicate node names (`wheel_fl_1`); the file's own name is kept in `userData.name`. */
const nodeName = (o: THREE.Object3D): string => (o.userData.name as string | undefined) ?? o.name

export const TRUCK_SHAPES = ['high', 'mid', 'day'] as const
export type TruckShape = (typeof TRUCK_SHAPES)[number]

export const TRUCK_ASSET_URLS: Record<TruckShape, string> = {
  high: new URL('../assets/models/trucks/truck-cab-high.glb', import.meta.url).href,
  mid: new URL('../assets/models/trucks/truck-cab-mid.glb', import.meta.url).href,
  day: new URL('../assets/models/trucks/truck-cab-day.glb', import.meta.url).href,
}
const META = { high, mid, day }

/** Sidecar facts the renderer needs (read from the sidecars, not hard-coded). */
export const TRUCK_RIG = {
  tyreRadiusM: high.wheel.radiusM,
  steerMaxRad: THREE.MathUtils.degToRad(high.travelLimits.steer_fl.maxDeg),
  articulationMaxRad: THREE.MathUtils.degToRad(high.travelLimits.fifth_wheel.maxDeg),
  deckY: high.chassis.deckY,
  tileCols: high.atlas.tileCols,
  tileRows: high.atlas.tileRows,
  liveries: high.liveries.length,
  /** Where the twist-locks of each load sit along the truck (m ahead of the 40 ft centre), from the sidecar. */
  loads: Object.fromEntries(high.attachPoints.filter((a) => a.name.startsWith('load_')).map((a) => [a.name, a.position[0]])) as Record<string, number>,
}

/** [A] LOD switch distances (m) from the camera, with 15% hysteresis. */
export const TRUCK_LOD_DISTANCES = { lod0: 60, lod1: 200, hysteresis: 1.15 }

/** The livery tiles each cab may wear: those that carry its own maker's name. */
export const TRUCK_LIVERIES = Object.fromEntries(
  TRUCK_SHAPES.map((shape) => [shape, high.liveries.filter((l) => l.maker === META[shape].cab.maker).map((l) => l.index)]),
) as Record<TruckShape, number[]>

/** Cab shape and livery tile number `n` (any integer): deterministic, spread evenly. */
export function truckVariantOf(n: number): { shape: TruckShape; livery: number } {
  const h = Math.imul(n + 1, 2654435761) >>> 0 // Knuth multiplicative hash: neighbouring ids get unrelated variants
  const shape = TRUCK_SHAPES[n % TRUCK_SHAPES.length]
  return { shape, livery: TRUCK_LIVERIES[shape][(h >>> 16) % TRUCK_LIVERIES[shape].length] }
}

/** The trucks that run the train's boxes (#600) are one haulier's DAF XF day cabs (`truck-cab-day`), all in one livery: Ineco has road vehicles do this at Algeciras, so the rail tractor (GLOSSARY.md) is drawn as one. */
const RAIL_TRACTOR_VARIANT = 2

/** Cab shape and livery tile for a truck id (`T17`). */
export function truckVariant(id: string): { shape: TruckShape; livery: number } {
  if (isRailTractorId(id)) return truckVariantOf(RAIL_TRACTOR_VARIANT)
  return truckVariantOf(Number(id.replace(/\D/g, '')) || 0)
}

/** Maker wordmark of a livery tile (sidecar `liveries`). */
export function truckMaker(livery: number): string {
  return high.liveries[livery]?.maker ?? ''
}

export interface TruckRigPose {
  x: number
  z: number
  y?: number
  yaw: number
  steerRad: number
  odometerM: number
  articulationRad: number
  loadOffsetM: number
}

/** What the rig was last told (dev API / smoke tests). */
export interface TruckRigState {
  lod: 0 | 1 | 2
  shape: TruckShape
  livery: number
  maker: string
  /** Body yaw drawn (rad about +Y; 0 = cab towards +X, -PI/2 = towards +Z, the road from a transfer stall). */
  yaw: number
  steerRad: number
  articulationRad: number
  wheelRollRad: number
  loadOffsetM: number
  /** World position of the box's bottom centre on the chassis twist-locks (a 20 ft box on the front pins, else the 40 ft centre). */
  loadCentre: [number, number, number]
}

export interface TruckModels {
  sources: Record<TruckShape, THREE.Object3D>
  /** Materials per shape and livery tile (shared by every truck of that variant). */
  materialFor(shape: TruckShape, livery: number): THREE.Material
}

let cached: Promise<TruckModels> | null = null

export function loadTruckModels(): Promise<TruckModels> {
  if (!cached) {
    cached = (async () => {
      const entries = await Promise.all(TRUCK_SHAPES.map(async (s) => [s, await loadGltf(TRUCK_ASSET_URLS[s])] as const))
      const sources = {} as Record<TruckShape, THREE.Object3D>
      const base = {} as Record<TruckShape, THREE.MeshStandardMaterial>
      for (const [shape, gltf] of entries) {
        const source = gltf.scene.children[0] ?? gltf.scene
        sources[shape] = source
        source.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          const mat = mesh.material as THREE.MeshStandardMaterial
          if (mat.map) mat.map.anisotropy = 4
          base[shape] = mat
        })
      }
      const cache = new Map<string, THREE.Material>()
      const materialFor = (shape: TruckShape, livery: number): THREE.Material => {
        const key = `${shape}:${livery}`
        let m = cache.get(key)
        if (!m) {
          const mat = base[shape].clone()
          if (base[shape].map) {
            mat.map = base[shape].map.clone()
            mat.map.offset.set((livery % TRUCK_RIG.tileCols) / TRUCK_RIG.tileCols, Math.floor(livery / TRUCK_RIG.tileCols) / TRUCK_RIG.tileRows)
            mat.map.needsUpdate = true
          }
          m = mat
          cache.set(key, m)
        }
        return m
      }
      return { sources, materialFor }
    })()
    cached.catch(() => {
      cached = null
    })
  }
  return cached
}

/**
 * Part of a truck model at one level as a single geometry in the truck's frame, for many parked at once: the tractor with
 * its wheels, or the trailer with its own. The models' quantized attributes are read back to plain numbers.
 */
export function truckPart(models: TruckModels, shape: TruckShape, level: 0 | 1, part: 'tractor' | 'chassis'): THREE.BufferGeometry {
  const root = models.sources[shape]
  root.updateWorldMatrix(true, true)
  const lod = root.getObjectByName(`LOD${level}`)!
  const toRoot = root.matrixWorld.clone().invert()
  const parts: THREE.BufferGeometry[] = []
  const visit = (o: THREE.Object3D): void => {
    if (nodeName(o) === 'fifth_wheel' && part === 'chassis') return
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) {
      const g = toFloatGeometry(mesh.geometry)
      parts.push(g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld)))
    }
    o.children.forEach(visit)
  }
  visit(part === 'tractor' ? lod.children.find((o) => nodeName(o) === 'fifth_wheel')! : lod)
  const merged = mergeGeometries(parts)!
  for (const g of parts) g.dispose()
  return merged
}

/** The truck material for instances that each wear their own livery: attribute `liveryTile` holds the tile's UV shift (`liveryShift`). */
export function instancedTruckMaterial(models: TruckModels): THREE.Material {
  const material = models.materialFor('high', 0).clone()
  material.name = 'parkedTractor'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 liveryTile;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv += liveryTile.xy;')
  }
  material.customProgramCacheKey = () => 'parkedTractor'
  return material
}

export const liveryShift = (livery: number): [number, number, number] => [(livery % TRUCK_RIG.tileCols) / TRUCK_RIG.tileCols, Math.floor(livery / TRUCK_RIG.tileCols) / TRUCK_RIG.tileRows, 0]

/** Colours of a livery tile (sidecar `liveries`). */
export const liveryColours = (livery: number): { cab: string; chassis: string } => ({ cab: high.liveries[livery].cabColour, chassis: high.liveries[livery].chassisColour })

/** One truck instance: three LOD clones, a pose method and the LOD choice. */
export class TruckRig {
  readonly root = new THREE.Group()
  readonly shape: TruckShape
  readonly livery: number
  /** Holds the model; slid along the heading so the box sits on its twist-locks. */
  private readonly body = new THREE.Group()
  private readonly lods: THREE.Object3D[] = []
  private readonly fifthWheel: THREE.Object3D[] = []
  private readonly steer: Record<'fl' | 'fr', THREE.Object3D[]> = { fl: [], fr: [] }
  private readonly wheels: THREE.Object3D[] = []
  private lod: 0 | 1 | 2 = 0
  private state: TruckRigState
  /**
   * Hero truck (#276): the whole LOD0 (chassis and tractor), offered to the hero equipment level at LOD0. The hero
   * chassis and cab wear this rig's livery material (shared per shape and tile) by material name; the level copies
   * the rig's wheel roll, steering and articulation onto the hero nodes of the same name each frame.
   */
  readonly heroMount: HeroMount
  /** The hero file kind for this truck's cab shape. */
  readonly heroKind: HeroEquipmentKind

  constructor(models: TruckModels, id: string) {
    this.root.name = id
    const { shape, livery } = truckVariant(id)
    this.shape = shape
    this.livery = livery
    const clone = models.sources[shape].clone(true)
    const material = models.materialFor(shape, livery)
    for (const n of ['LOD0', 'LOD1', 'LOD2']) {
      const lod = clone.getObjectByName(n)
      if (!lod) throw new Error(`truck-cab-${shape}.glb has no ${n}`)
      this.lods.push(lod)
      lod.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = n !== 'LOD2'
          mesh.material = material
        }
        const name = nodeName(o)
        if (name === 'fifth_wheel') this.fifthWheel.push(o)
        else if (name === 'steer_fl') this.steer.fl.push(o)
        else if (name === 'steer_fr') this.steer.fr.push(o)
        else if (name.startsWith('wheel_')) this.wheels.push(o)
      })
      this.body.add(lod)
    }
    this.root.add(this.body)
    this.heroKind = `truck-${shape}`
    // the rest pose the level measures the rig's motion against: the shape's unposed source LOD0, read once per shape
    const template = models.sources[shape].getObjectByName('LOD0')!
    this.heroMount = heroBodyMount(this.lods[0], template, new THREE.Vector3((TRUCK.rearX + TRUCK.frontX) / 2, TRUCK.height / 2, 0), { materials: new Map([[material.name, material]]) })
    this.state = { lod: 0, shape, livery, maker: truckMaker(livery), yaw: 0, steerRad: 0, articulationRad: 0, wheelRollRad: 0, loadOffsetM: 0, loadCentre: [0, TRUCK_RIG.deckY, 0] }
    this.setLod(0)
  }

  /** Picks the LOD for a camera distance (with hysteresis) and shows only that subtree. */
  chooseLod(distance: number): 0 | 1 | 2 {
    const h = this.lod === 0 ? TRUCK_LOD_DISTANCES.hysteresis : 1
    const h1 = this.lod <= 1 ? TRUCK_LOD_DISTANCES.hysteresis : 1
    const next = distance <= TRUCK_LOD_DISTANCES.lod0 * h ? 0 : distance <= TRUCK_LOD_DISTANCES.lod1 * h1 ? 1 : 2
    this.setLod(next)
    return next
  }

  setLod(level: 0 | 1 | 2): void {
    this.lod = level
    this.lods.forEach((n, i) => (n.visible = i === level))
    this.state.lod = level
  }

  /** Poses the whole vehicle. */
  pose(p: TruckRigPose): void {
    this.root.position.set(p.x, p.y ?? 0, p.z)
    this.root.rotation.y = p.yaw
    this.body.position.x = p.loadOffsetM
    const roll = -p.odometerM / TRUCK_RIG.tyreRadiusM
    for (const n of this.wheels) n.rotation.z = roll
    for (const n of this.steer.fl) n.rotation.y = p.steerRad
    for (const n of this.steer.fr) n.rotation.y = p.steerRad
    for (const n of this.fifthWheel) n.rotation.y = p.articulationRad
    // where the chassis twist-locks are in the world: the sidecar's attach point for the load this truck carries
    const attachX = p.loadOffsetM < 0 ? TRUCK_RIG.loads.load_20_front : TRUCK_RIG.loads.load_40
    this.body.updateWorldMatrix(true, false)
    const c = this.body.localToWorld(new THREE.Vector3(attachX, TRUCK_RIG.deckY, 0))
    this.state = { ...this.state, lod: this.lod, yaw: p.yaw, steerRad: p.steerRad, articulationRad: p.articulationRad, wheelRollRad: roll, loadOffsetM: p.loadOffsetM, loadCentre: [c.x, c.y, c.z] }
  }

  get rigState(): TruckRigState {
    return this.state
  }
}

export { META as TRUCK_META }
