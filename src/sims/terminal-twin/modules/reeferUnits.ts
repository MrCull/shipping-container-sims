/**
 * The cooling unit on the front of every reefer, drawn over the plain box wherever it goes: after a Carrier Transicold PrimeLINE
 * (69NT40), which fills the whole front wall. From the top: two access panels to the evaporator, the round fresh-air vent between
 * them, the condenser grille with its fan, and below it the control box with its display beside the open compressor bay, where
 * the cable is coiled. [A] its proportions, from memory of it: no drawing and no photo was used.
 */
import * as THREE from 'three'
import type { ContainerSize } from '../scenario/types'
import { BLACK, createPaintedMaterial, METAL, own, PartPainter, type Finish, type Point } from './paintedParts'
import { CONTAINER_DIMS } from './sceneModel'

const PANEL = own('#dfe2e1', 0.45)
const EDGE = own('#b4b9ba', 0.5)
const GRILLE = own('#565c60', 0.6)
const BLUE = own('#1c4f9c', 0.4)
const DISPLAY = own('#c7e06a', 0.3)
const CABLE = own('#d8b21f', 0.7)

/** Beyond these camera distances a unit is plain, or not drawn (m). */
const NEAR_M = 55
const FAR_M = 420
/** The camera moves this far before the units are sorted again (m). */
const RESORT_M = 4

/** A many-sided disc facing -z. */
function disc(p: PartPainter, cx: number, cy: number, r: number, z: number, sides: number, f: Finish): void {
  p.face(Array.from({ length: sides }, (_, i): Point => [cx - r * Math.cos((i / sides) * 2 * Math.PI), cy + r * Math.sin((i / sides) * 2 * Math.PI), z]), f)
}

/** The unit in the frame of a box 2.591 m high whose front is at z = 0, facing -z. */
export function nearUnitGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  const z = -0.03
  // the frame round it, and the wall
  p.box(-1.1, 1.1, 0.16, 2.43, z, 0, EDGE)
  const plate = (x0: number, x1: number, y0: number, y1: number, f: Finish, out = 0.03) => p.box(x0, x1, y0, y1, z - out, z, f)
  plate(-1.04, -0.2, 1.72, 2.36, PANEL)
  plate(0.2, 1.04, 1.72, 2.36, PANEL)
  plate(-0.17, 0.17, 1.72, 2.36, PANEL, 0.015)
  for (const [x, y] of [[-0.98, 1.78], [-0.26, 1.78], [-0.98, 2.3], [-0.26, 2.3], [0.26, 1.78], [0.98, 1.78], [0.26, 2.3], [0.98, 2.3]]) disc(p, x, y, 0.022, z - 0.033, 6, METAL)
  disc(p, 0, 2.14, 0.13, z - 0.02, 14, EDGE)
  disc(p, 0, 2.14, 0.09, z - 0.026, 14, BLACK)
  plate(0.36, 0.88, 2.0, 2.12, BLUE, 0.034)
  // condenser: louvres over the whole width, the fan's guard in the middle
  plate(-1.04, 1.04, 0.98, 1.68, GRILLE, 0.01)
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) p.endPanel(-1, z - 0.02, s < 0 ? -1.0 : 0.42, s < 0 ? -0.42 : 1.0, 1.02 + i * 0.073, 1.05 + i * 0.073, PANEL)
  disc(p, 0, 1.33, 0.34, z - 0.02, 20, EDGE)
  disc(p, 0, 1.33, 0.31, z - 0.024, 20, BLACK)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI + 0.3
    const at = (r: number, t: number): Point => [-r * Math.cos(t), 1.33 + r * Math.sin(t), z - 0.028]
    p.face([at(0.07, a), at(0.29, a), at(0.29, a + 0.75), at(0.07, a + 1.1)], METAL)
  }
  disc(p, 0, 1.33, 0.08, z - 0.034, 10, GRILLE)
  // compressor bay on the left as seen, control box on the right
  plate(0.02, 1.04, 0.22, 0.92, BLACK, 0.004)
  p.box(0.42, 0.72, 0.3, 0.72, z - 0.05, z, GRILLE)
  p.box(0.46, 0.68, 0.72, 0.8, z - 0.045, z, METAL)
  p.box(0.08, 0.34, 0.26, 0.5, z - 0.045, z, METAL)
  for (const r of [0.13, 0.1]) disc(p, 0.88, 0.5, r, z - 0.012 - (0.13 - r) * 0.1, 12, r > 0.12 ? CABLE : BLACK)
  plate(-1.04, -0.06, 0.22, 0.92, PANEL, 0.045)
  plate(-0.62, -0.3, 0.66, 0.82, BLACK, 0.05)
  plate(-0.58, -0.42, 0.7, 0.78, DISPLAY, 0.054)
  p.endPanel(-1, z - 0.047, -0.98, -0.7, 0.3, 0.86, EDGE)
  plate(-0.5, -0.2, 0.3, 0.5, own('#c9a21a', 0.6), 0.047)
  return p.build()
}

/** The unit from far off: the dark condenser and compressor bay on the white wall. */
export function farUnitGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  p.endPanel(-1, -0.05, -1.08, 1.08, 0.18, 2.41, PANEL)
  p.endPanel(-1, -0.07, -1.02, 1.02, 0.98, 1.68, GRILLE)
  p.endPanel(-1, -0.07, 0.02, 1.02, 0.22, 0.92, BLACK)
  disc(p, 0, 1.33, 0.33, -0.09, 8, BLACK)
  return p.build()
}

/** Where a reefer is: its centre and turn, as posed. */
export interface ReeferPose {
  x: number
  y: number
  z: number
  yaw: number
  size: ContainerSize
}

export class ReeferUnits {
  readonly group = new THREE.Group()
  private near: THREE.InstancedMesh
  private far: THREE.InstancedMesh
  private readonly poses = new Map<number, ReeferPose>()
  private readonly material = createPaintedMaterial()
  private stale = true
  private readonly sortedFrom = new THREE.Vector3(Infinity, 0, 0)
  private readonly matrix = new THREE.Matrix4()
  private readonly turn = new THREE.Quaternion()
  private readonly at = new THREE.Vector3()
  private readonly scale = new THREE.Vector3(1, 1, 1)

  constructor(capacity = 256) {
    this.group.name = 'reeferUnits'
    this.near = this.mesh(nearUnitGeometry(), capacity)
    this.far = this.mesh(farUnitGeometry(), capacity)
  }

  private mesh(geometry: THREE.BufferGeometry, capacity: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geometry, this.material, capacity)
    m.count = 0
    m.frustumCulled = false
    m.receiveShadow = true
    this.group.add(m)
    return m
  }

  /** Box `key` stands or moves here now; null when it is not in the scene. */
  set(key: number, pose: ReeferPose | null): void {
    if (pose) this.poses.set(key, pose)
    else if (!this.poses.delete(key)) return
    this.stale = true
  }

  update(eye: THREE.Vector3): void {
    if (!this.stale && eye.distanceToSquared(this.sortedFrom) < RESORT_M * RESORT_M) return
    this.stale = false
    this.sortedFrom.copy(eye)
    if (this.poses.size > this.near.instanceMatrix.count) this.grow(this.poses.size)
    let [near, far] = [0, 0]
    for (const p of this.poses.values()) {
      const [dx, dy, dz] = [eye.x - p.x, eye.y - p.y, eye.z - p.z]
      const d2 = dx * dx + dy * dy + dz * dz
      // the front is at the box's -x end: seen from behind, its unit is hidden
      const { length, height } = CONTAINER_DIMS[p.size]
      const [fx, fz] = [-Math.cos(p.yaw), Math.sin(p.yaw)]
      if (d2 > FAR_M * FAR_M || dx * fx + dz * fz < length / 2) continue
      this.at.set(p.x + (fx * length) / 2, p.y - height / 2, p.z + (fz * length) / 2)
      this.turn.setFromAxisAngle(UP, p.yaw + Math.PI / 2)
      this.scale.y = height / 2.591
      this.matrix.compose(this.at, this.turn, this.scale)
      if (d2 < NEAR_M * NEAR_M) this.near.setMatrixAt(near++, this.matrix)
      else this.far.setMatrixAt(far++, this.matrix)
    }
    for (const [m, n] of [[this.near, near], [this.far, far]] as const) {
      m.count = n
      m.visible = n > 0
      m.instanceMatrix.needsUpdate = true
    }
  }

  /** Room for more reefers: the buffers are made anew. */
  private grow(atLeast: number): void {
    const capacity = Math.ceil(atLeast * 1.5)
    const [near, far] = [this.near, this.far]
    this.near = this.mesh(near.geometry, capacity)
    this.far = this.mesh(far.geometry, capacity)
    for (const m of [near, far]) {
      this.group.remove(m)
      m.dispose()
    }
  }

  /** Units drawn nearby and far off, for tests. */
  get drawn(): [number, number] {
    return [this.near.count, this.far.count]
  }

  dispose(): void {
    for (const m of [this.near, this.far]) {
      m.geometry.dispose()
      m.dispose()
    }
    this.material.dispose()
  }
}

const UP = new THREE.Vector3(0, 1, 0)
