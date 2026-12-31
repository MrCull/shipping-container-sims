/**
 * Many parked vehicles of one shape, cheap to draw. Each frame that the camera moves, every vehicle is sorted into one of
 * three: near ones draw the detailed shape, far ones a plain one, and those well out of view nothing. That is two
 * instanced meshes for the whole park. Shadows always come from the plain shape, near vehicles too.
 *
 * A model that loads later can take over, or complete, the near shape within a distance (`addCloseUp`).
 */
import * as THREE from 'three'
import type { TruckModels } from './truckAssets'

export interface ParkedSpot {
  x: number
  z: number
  /** Height of the ground here, where it differs from the park's (m). */
  y?: number
  /** Rotation about +Y (rad). */
  yaw: number
}

/** Camera distance within which a vehicle is detailed (m). */
const NEAR_M = 120
/** A detailed vehicle stays so this much farther, so it does not flicker at the limit. */
const HYSTERESIS = 1.1
/** Radius round a vehicle's middle that must be out of view before it is dropped: half its length, and room for its shadow (m). */
const KEEP_M = 30

export interface ParkedShape {
  name: string
  near: THREE.BufferGeometry
  far: THREE.BufferGeometry
  material: THREE.Material
  /** Height of the ground they stand on (m). */
  y: number
  paint: Paint
}

/** Colour (or three numbers) of a vehicle per instanced attribute; `instanceColor` is three.js's own. */
export type Paint = Record<string, (index: number) => string | readonly [number, number, number]>

/** A shape drawn for some of the near vehicles, between two distances. */
export interface CloseUp {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  /** Whether a vehicle has this shape. */
  has: (index: number) => boolean
  /** Camera distances it is drawn between (m); none is drawn for a vehicle that is not near. */
  fromM: number
  toM: number
  /** Whether it stands in place of the near shape instead of completing it. */
  replaces: boolean
  paint: Paint
}

interface CloseUpMesh extends CloseUp {
  mesh: THREE.InstancedMesh
  values: Record<string, THREE.Color[]>
}

type Track = <T extends { dispose(): void }>(thing: T) => T

/** A `THREE.LOD` only so that the renderer calls `update` with its camera before it draws or casts shadows. */
export class ParkedVehicles extends THREE.LOD {
  readonly near: THREE.InstancedMesh
  readonly far: THREE.InstancedMesh
  /** Vehicles the far mesh draws; its shadow pass draws `casters`: those, then the near ones. */
  private farCount = 0
  private casters = 0
  private readonly isNear: boolean[]
  private readonly matrices: THREE.Matrix4[]
  /** Set by the builder of a park whose near shape the truck models can improve; called once they have loaded. */
  useTruckModels: ((models: TruckModels) => void) | null = null
  private readonly colours: Record<string, THREE.Color[]>
  private readonly closeUps: CloseUpMesh[] = []
  private readonly distances: number[]
  private shown = ''
  private readonly frustum = new THREE.Frustum()
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), KEEP_M)
  private readonly eye = new THREE.Vector3()

  constructor(private readonly spots: readonly ParkedSpot[], private readonly shape: ParkedShape, private readonly track: Track) {
    super()
    this.name = shape.name
    this.isNear = spots.map(() => false)
    this.distances = spots.map(() => Infinity)
    this.matrices = spots.map((s) => new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x, s.y ?? shape.y, s.z))
    this.colours = this.values(shape.paint)
    const mesh = (geometry: THREE.BufferGeometry) => this.instanced(geometry, shape.material, shape.paint)
    this.near = mesh(shape.near)
    this.far = mesh(shape.far)
    this.far.castShadow = true
    this.far.onBeforeShadow = () => void (this.far.count = this.casters)
    this.far.onAfterShadow = () => void (this.far.count = this.farCount)
    this.show([], spots.map((_, i) => i))
  }

  private values(paint: Paint): Record<string, THREE.Color[]> {
    const colour = (v: string | readonly [number, number, number]) => (typeof v === 'string' ? new THREE.Color(v) : new THREE.Color().fromArray(v))
    return Object.fromEntries(Object.entries(paint).map(([name, of]) => [name, this.spots.map((_, i) => colour(of(i)))]))
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material, paint: Paint): THREE.InstancedMesh {
    const n = this.spots.length
    const m = this.track(new THREE.InstancedMesh(this.track(geometry), this.track(material), n))
    for (const name of Object.keys(paint)) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)
      if (name === 'instanceColor') m.instanceColor = attribute
      else geometry.setAttribute(name, attribute)
    }
    m.frustumCulled = false // done here, per vehicle
    m.receiveShadow = true
    this.add(m)
    return m
  }

  /** Draws a more detailed shape from the next update on. `near`: what the near shape becomes with it (its other half). */
  addCloseUp(closeUps: readonly CloseUp[], near?: THREE.BufferGeometry): void {
    for (const c of closeUps) this.closeUps.push({ ...c, mesh: this.instanced(c.geometry, c.material, c.paint), values: this.values(c.paint) })
    if (near) {
      for (const name of Object.keys(this.colours)) if (name !== 'instanceColor') near.setAttribute(name, this.near.geometry.getAttribute(name))
      this.near.geometry = this.track(near)
    }
    this.shown = ''
  }

  override update(camera: THREE.Camera): void {
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
    this.eye.setFromMatrixPosition(camera.matrixWorld)
    const near: number[] = []
    const far: number[] = []
    this.spots.forEach((s, i) => {
      this.sphere.center.set(s.x, s.y ?? this.shape.y, s.z)
      const distance = this.eye.distanceTo(this.sphere.center)
      this.distances[i] = distance
      this.isNear[i] = distance < NEAR_M * (this.isNear[i] ? HYSTERESIS : 1)
      if (this.frustum.intersectsSphere(this.sphere)) (this.isNear[i] ? near : far).push(i)
    })
    const steps = near.map((i) => this.closeUps.findIndex((c) => c.has(i) && this.distances[i] >= c.fromM && this.distances[i] < c.toM))
    const shown = `${near.join()}|${far.join()}|${steps.join()}`
    if (shown === this.shown) return
    this.shown = shown
    this.show(near, far)
  }

  /** Splits the near vehicles over the close-up shapes; gives those that still show the near one. */
  private showCloseUps(near: readonly number[]): number[] {
    const plain = new Set(near)
    for (const c of this.closeUps) {
      const members = near.filter((i) => c.has(i) && this.distances[i] >= c.fromM && this.distances[i] < c.toM)
      if (c.replaces) for (const i of members) plain.delete(i)
      this.write(c.mesh, members, c.values)
      c.mesh.count = members.length
      c.mesh.visible = members.length > 0
    }
    return [...plain]
  }

  private show(near: readonly number[], far: readonly number[]): void {
    const plain = this.showCloseUps(near)
    this.write(this.near, plain, this.colours)
    this.write(this.far, [...far, ...near], this.colours)
    this.near.count = plain.length
    this.far.count = this.farCount = far.length
    this.casters = far.length + near.length
    this.near.visible = plain.length > 0
    this.far.visible = this.casters > 0
  }

  private write(mesh: THREE.InstancedMesh, members: readonly number[], values: Record<string, THREE.Color[]>): void {
    members.forEach((i, n) => mesh.setMatrixAt(n, this.matrices[i]))
    mesh.instanceMatrix.needsUpdate = true
    for (const [name, colours] of Object.entries(values)) {
      const attribute = name === 'instanceColor' ? mesh.instanceColor! : (mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute)
      members.forEach((i, n) => attribute.setXYZ(n, colours[i].r, colours[i].g, colours[i].b))
      attribute.needsUpdate = true
    }
  }
}
