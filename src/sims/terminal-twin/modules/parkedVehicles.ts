/**
 * Many parked vehicles of one shape, cheap to draw. Each frame that the camera moves, every vehicle is sorted into one of
 * three: near ones draw the detailed shape, far ones a plain one, and those well out of view nothing. That is two
 * instanced meshes for the whole park. Shadows always come from the plain shape, near vehicles too.
 */
import * as THREE from 'three'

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
  /** Colour of a vehicle per instanced attribute; `instanceColor` is three.js's own. */
  paint: Record<string, (index: number) => string>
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
  private readonly colours: Record<string, THREE.Color[]>
  private shown = ''
  private readonly frustum = new THREE.Frustum()
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), KEEP_M)
  private readonly eye = new THREE.Vector3()

  constructor(private readonly spots: readonly ParkedSpot[], private readonly shape: ParkedShape, track: Track) {
    super()
    this.name = shape.name
    this.isNear = spots.map(() => false)
    this.matrices = spots.map((s) => new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x, s.y ?? shape.y, s.z))
    this.colours = Object.fromEntries(Object.entries(shape.paint).map(([name, of]) => [name, spots.map((_, i) => new THREE.Color(of(i)))]))
    const mesh = (geometry: THREE.BufferGeometry): THREE.InstancedMesh => {
      const m = track(new THREE.InstancedMesh(track(geometry), track(shape.material), spots.length))
      for (const name of Object.keys(shape.paint)) {
        const attribute = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3)
        if (name === 'instanceColor') m.instanceColor = attribute
        else geometry.setAttribute(name, attribute)
      }
      m.frustumCulled = false // done here, per vehicle
      m.receiveShadow = true
      this.add(m)
      return m
    }
    this.near = mesh(shape.near)
    this.far = mesh(shape.far)
    this.far.castShadow = true
    this.far.onBeforeShadow = () => void (this.far.count = this.casters)
    this.far.onAfterShadow = () => void (this.far.count = this.farCount)
    this.show([], spots.map((_, i) => i))
  }

  override update(camera: THREE.Camera): void {
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
    this.eye.setFromMatrixPosition(camera.matrixWorld)
    const near: number[] = []
    const far: number[] = []
    this.spots.forEach((s, i) => {
      this.sphere.center.set(s.x, s.y ?? this.shape.y, s.z)
      const distance = this.eye.distanceTo(this.sphere.center)
      this.isNear[i] = distance < NEAR_M * (this.isNear[i] ? HYSTERESIS : 1)
      if (this.frustum.intersectsSphere(this.sphere)) (this.isNear[i] ? near : far).push(i)
    })
    const shown = `${near.join()}|${far.join()}`
    if (shown === this.shown) return
    this.shown = shown
    this.show(near, far)
  }

  private show(near: readonly number[], far: readonly number[]): void {
    this.write(this.near, near)
    this.write(this.far, [...far, ...near])
    this.near.count = near.length
    this.far.count = this.farCount = far.length
    this.casters = far.length + near.length
    this.near.visible = near.length > 0
    this.far.visible = this.casters > 0
  }

  private write(mesh: THREE.InstancedMesh, members: readonly number[]): void {
    members.forEach((i, n) => mesh.setMatrixAt(n, this.matrices[i]))
    mesh.instanceMatrix.needsUpdate = true
    for (const [name, colours] of Object.entries(this.colours)) {
      const attribute = name === 'instanceColor' ? mesh.instanceColor! : (mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute)
      members.forEach((i, n) => attribute.setXYZ(n, colours[i].r, colours[i].g, colours[i].b))
      attribute.needsUpdate = true
    }
  }
}
