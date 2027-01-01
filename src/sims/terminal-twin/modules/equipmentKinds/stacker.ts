/** Reach stackers beside the track (#564): the machine with its arm and spreader, bounds, inspector view and dev-API state. */
import * as THREE from 'three'
import type { StackerState } from '../../engine'
import type { EntityView } from '../entityInspector'
import { glowTexture } from '../glowTexture'
import { RailKit, weatheredPaint, type V3 } from '../railKit'
import { stackerArmInner, stackerSpreader, stackerSpreaderEnd } from '../reachStacker'
import { loadStackerBody, loadStackerModels, STACKER_DAMPERS, STACKER_HEAD_SLOPE, STACKER_LAMPS, STACKER_PIN, STACKER_PIVOT, STACKER_RAM, type StackerBody, type StackerModels, type StackerPiece } from '../stackerModels'
import { STACKER_BOX_AHEAD_M, type StackerPose } from '../sceneModel'
import { GANTRY_PICK, RailGantryRenderer } from './railGantry'
import type { EquipmentKindDef, KindFrame, KindRenderer, KindRendererHost } from './types'

/** Nearer than this a stacker gets the full model (m, at distance scale 1). */
const NEAR_M = 70
/** The front axle stands this far ahead of the machine's middle, and of an outgoing arm the machine itself drives this share (m, 0 to 1). */
const AXLE_AHEAD_M = 3
const DRIVE_SHARE = 0.6
/** A 20 ft spreader end stands this much further in (m). */
const SLIDE_20_M = 3.05

/** Length of a lift ram's tube; its rod makes up the rest (m). */
const TUBE_M = 2

const PARTS = { armInner: stackerArmInner, spreader: stackerSpreader, spreaderEnd: stackerSpreaderEnd }
type PartName = keyof typeof PARTS
const UP = new THREE.Vector3(0, 1, 0)
const ACROSS = new THREE.Vector3(1, 0, 0)

/** One machine. Its parts face +z as in `reachStacker.ts`; the group turns them to the scene's heading (yaw 0 = +x), and the models, which face +x, back. */
class StackerRig {
  readonly root = new THREE.Group()
  private readonly inner = new THREE.Group()
  /** The model's meshes that show up close, and those that stand in for them from afar. */
  private readonly near: THREE.Object3D[] = []
  private readonly far: THREE.Object3D[] = []
  private readonly arm = new THREE.Group()
  private readonly head = new THREE.Group()
  private readonly spreader = new THREE.Group()
  private readonly ends: THREE.Mesh[] = []
  /** Arm and spreader pieces with their full and plain shape. */
  private readonly parts: { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry }[] = []
  /** Drawn from afar and until the detailed pieces have loaded. */
  private readonly plain: THREE.Mesh[] = []
  /** The detailed spreader and boom end. */
  private readonly fine: THREE.Object3D[] = []
  private readonly fineEnds: THREE.Object3D[] = []
  private readonly dampers: { mesh: THREE.Object3D; low: THREE.Vector3; high: THREE.Vector3; lengthM: number }[] = []
  private readonly rams: { tube: THREE.Mesh; rod: THREE.Mesh; side: number }[] = []

  constructor(private readonly shared: StackerParts) {
    this.inner.rotation.y = Math.PI / 2
    this.root.add(this.inner)
    this.arm.position.set(0, STACKER_PIVOT.upM, STACKER_PIVOT.forwardM)
    const part = (name: PartName): THREE.Mesh => {
      const [mesh, near, far] = [shared.mesh(name), shared.part(name, true), shared.part(name, false)]
      this.parts.push({ mesh, near, far })
      return mesh
    }
    this.arm.add(this.head)
    this.head.add(this.addPlain(part('armInner')))
    this.spreader.add(this.addPlain(part('spreader')))
    for (const s of [1, -1]) {
      const end = this.addPlain(part('spreaderEnd'))
      end.rotation.y = s === 1 ? 0 : Math.PI
      this.ends.push(end)
      this.spreader.add(end)
      const ram = { tube: shared.ram(0.165, false), rod: shared.ram(0.1, true), side: s }
      this.rams.push(ram)
      this.inner.add(ram.tube, ram.rod)
    }
    this.inner.add(this.arm, this.spreader)
  }

  private addPlain(mesh: THREE.Mesh): THREE.Mesh {
    this.plain.push(mesh)
    return mesh
  }

  /** Puts the detailed pieces on the machine. */
  mount(models: StackerModels): void {
    const put = (piece: StackerPiece, into: THREE.Object3D): THREE.Object3D => {
      const copy = models[piece].clone()
      const holder = new THREE.Group()
      holder.add(copy)
      into.add(holder)
      this.fine.push(holder)
      return holder
    }
    put('frame', this.spreader)
    for (const s of [1, -1]) {
      const end = put('end', this.spreader)
      end.rotation.y = s === 1 ? 0 : Math.PI
      this.fineEnds.push(end)
    }
    put('head', this.head).position.y = -STACKER_PIN.underArmM
    for (const d of STACKER_DAMPERS) {
      const high = new THREE.Vector3(...(d.high as V3)).sub(new THREE.Vector3(0, STACKER_PIN.upM, STACKER_PIN.aheadM))
      this.dampers.push({ mesh: put(d.piece, this.spreader), low: new THREE.Vector3(...(d.low as V3)), high, lengthM: d.lengthM })
    }
  }

  /** Puts the machine itself on its place. */
  mountBody(models: StackerBody): void {
    const put = (name: keyof StackerBody, into: THREE.Object3D, list: THREE.Object3D[]) => {
      const mesh = new THREE.Mesh(models[name].geometry, name === 'glass' ? this.shared.glass : models[name].material)
      mesh.castShadow = name !== 'glass' && name !== 'inner'
      mesh.receiveShadow = true
      mesh.rotation.y = -Math.PI / 2
      into.add(mesh)
      list.push(mesh)
    }
    for (const name of ['body', 'glass', 'wheels'] as const) put(name, this.inner, this.near)
    put('boom', this.arm, this.near)
    put('inner', this.head, this.fine)
    put('far', this.inner, this.far)
    put('boomFar', this.arm, this.far)
    const lamps = this.shared.lamps()
    if (lamps) this.inner.add(lamps)
  }

  /** `boxM`: height of the box carried, or that the empty spreader is set for. */
  pose(p: StackerPose, boxM: number, size20: boolean, near: boolean): void {
    const forward = AXLE_AHEAD_M + DRIVE_SHARE * p.reach
    this.root.position.set(p.x, 0, p.z)
    this.root.rotation.y = p.yaw
    this.inner.position.set(forward, 0, 0)
    for (const o of this.near) o.visible = near
    for (const o of this.far) o.visible = !near
    for (const part of this.parts) part.mesh.geometry = near ? part.near : part.far
    // from afar nobody sees the rams, and the spreader's ends need no shadow of their own: a draw call each
    for (const { tube, rod } of this.rams) tube.visible = rod.visible = near
    for (const end of this.ends) end.castShadow = near
    const fine = near && this.fineEnds.length > 0
    for (const o of this.fine) o.visible = fine
    for (const o of this.plain) o.visible = !fine
    const ahead = STACKER_BOX_AHEAD_M + p.reach - forward
    const topM = p.lift + boxM
    const { upM: py, forwardM: pz } = STACKER_PIVOT
    // the pin hangs under the arm's middle line, so the arm aims above it
    const [dy, dz] = [topM + STACKER_PIN.upM - py, ahead + STACKER_PIN.aheadM - pz]
    const slope = Math.atan2(dy, dz) + Math.asin(STACKER_PIN.underArmM / Math.hypot(dy, dz))
    this.arm.rotation.x = -slope
    this.head.position.z = Math.sqrt(dy * dy + dz * dz - STACKER_PIN.underArmM ** 2)
    this.spreader.position.set(0, topM, ahead)
    for (const ends of [this.ends, this.fineEnds]) ends.forEach((end, i) => (end.position.x = (i === 0 ? -1 : 1) * (size20 ? SLIDE_20_M : 0)))
    for (const { mesh, low, high, lengthM } of fine ? this.dampers : []) {
      // the upper pin turns with the boom end
      const to = high.clone().applyAxisAngle(ACROSS, STACKER_HEAD_SLOPE - slope).add(new THREE.Vector3(0, STACKER_PIN.upM, STACKER_PIN.aheadM))
      const along = to.sub(low)
      mesh.position.copy(low)
      mesh.scale.y = along.length() / lengthM
      mesh.quaternion.setFromUnitVectors(UP, along.normalize())
    }
    for (const { tube, rod, side } of this.rams) {
      const from = new THREE.Vector3(side * STACKER_RAM.x, STACKER_RAM.footY, STACKER_RAM.footForwardM)
      const [up, on] = [Math.sin(slope), Math.cos(slope)]
      const to = new THREE.Vector3(side * STACKER_RAM.lugX, py + up * STACKER_RAM.alongM - on * STACKER_RAM.belowM, pz + on * STACKER_RAM.alongM + up * STACKER_RAM.belowM)
      const mid = to.clone().sub(from).setLength(TUBE_M).add(from)
      placeRam(tube, from, mid)
      placeRam(rod, mid, to)
    }
  }
}

function placeRam(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  mesh.position.copy(a).lerp(b, 0.5)
  mesh.scale.y = a.distanceTo(b)
  mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize())
}

/** Geometry and paint the machines share. */
class StackerParts {
  private readonly paint: THREE.Material
  readonly glass: THREE.Material
  private readonly chrome: THREE.Material
  private readonly glow: THREE.Material | null = null
  private readonly geometries = new Map<string, THREE.BufferGeometry>()

  constructor(private readonly host: KindRendererHost) {
    this.paint = host.track(weatheredPaint())
    this.chrome = host.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.85 }))
    const map = glowTexture()
    if (map) this.glow = host.track(new THREE.PointsMaterial({ map: host.track(map), color: '#ffe9c4', size: 0.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
    this.glass = host.track(new THREE.MeshStandardMaterial({ color: '#22303a', roughness: 0.08, metalness: 0.4, transparent: true, opacity: 0.5 }))
  }

  private shared(name: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geometries.get(name)
    if (!g) this.geometries.set(name, (g = this.host.track(build())))
    return g
  }

  private solid(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }

  part(name: PartName, detail: boolean): THREE.BufferGeometry {
    return this.shared(`${name}${detail}`, () => {
      const kit = new RailKit(detail)
      PARTS[name](kit)
      return kit.geometry()
    })
  }

  mesh(name: PartName): THREE.Mesh {
    return this.solid(this.part(name, true), this.paint)
  }

  /** The glow of the lit lamps, or null where there is no canvas. */
  lamps(): THREE.Points | null {
    if (!this.glow) return null
    const points = new THREE.Points(this.shared('lamps', () => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(STACKER_LAMPS.flat(), 3))), this.glow)
    points.rotation.y = -Math.PI / 2
    return points
  }

  /** A cylinder of 1 m along y; `placeRam` stretches it. */
  ram(radius: number, chrome: boolean): THREE.Mesh {
    return this.solid(
      this.shared(`ram${radius}`, () => {
        const kit = new RailKit(true)
        kit.cyl(radius, radius, 1, [0, 0, 0], chrome ? '#a7adb0' : '#34383b', 'y', 18)
        return kit.geometry()
      }),
      chrome ? this.chrome : this.paint,
    )
  }
}

class StackerRenderer implements KindRenderer {
  private readonly rigs = new Map<string, StackerRig>()

  constructor(private readonly host: KindRendererHost) {
    const { stackerIds } = host.model
    if (stackerIds.length === 0) return
    const parts = new StackerParts(host)
    for (const id of stackerIds) {
      const rig = new StackerRig(parts)
      this.rigs.set(id, rig)
      host.scene.add(rig.root)
    }
    const mount = <T>(loading: Promise<T>, put: (rig: StackerRig, models: T) => void) =>
      loading.then(
        (models) => {
          if (!host.isDisposed()) for (const rig of this.rigs.values()) put(rig, models)
        },
        (error: unknown) => console.warn('Terminal Twin: reach stacker GLBs failed to load; the machine stays incomplete', error),
      )
    void mount(loadStackerBody(), (rig, models) => rig.mountBody(models))
    void mount(loadStackerModels(), (rig, models) => rig.mount(models))
  }

  update(frame: KindFrame): void {
    const { model } = this.host
    for (const [id, rig] of this.rigs) {
      const p = model.stackerPose(id, frame.t)
      const { cameraPosition: c } = frame
      const near = Math.hypot(c.x - p.x, c.y, c.z - p.z) < NEAR_M * frame.lodScale
      rig.pose(p, frame.carried.get(id) ?? model.emptyLiftHeight(id, frame.t), model.nextLift(id, frame.t)?.size === '20', near)
    }
  }

  rigState(): Record<string, unknown> {
    return {}
  }

  stats() {
    return {}
  }

  dispose(): void {
    for (const rig of this.rigs.values()) rig.root.removeFromParent()
  }
}

function stackerView(stacker: Readonly<StackerState>): EntityView {
  return {
    kind: 'stacker',
    id: stacker.id,
    facts: [
      { label: 'inspector.fact.status', value: stacker.status },
      { label: 'inspector.fact.carrying', value: stacker.carrying, link: stacker.carrying !== null },
    ],
    job: stacker.lift
      ? [
          { label: 'inspector.fact.container', value: stacker.lift.containerId, link: true },
          { label: 'inspector.fact.from', value: stacker.lift.from },
          { label: 'inspector.fact.to', value: stacker.lift.to },
        ]
      : null,
    custody: [],
  }
}

export const stackerKind: EquipmentKindDef<'stacker'> = {
  kind: 'stacker',
  sceneKey: 'stackers',
  rigKey: 'stackerRigs',
  labelled: true,
  ids: (model) => model.stackerIds,
  bounds(model, id, time) {
    if (model.rail?.gantries) {
      const g = model.gantryPose(id, time)
      return { x: g.x, z: g.z, yaw: g.yaw, ...GANTRY_PICK }
    }
    const p = model.stackerPose(id, time)
    const along = 1 + DRIVE_SHARE * p.reach
    return { x: p.x + Math.cos(p.yaw) * along, y: 2.6, z: p.z - Math.sin(p.yaw) * along, sx: 11, sy: 5.2, sz: 4.4, yaw: p.yaw }
  },
  sceneState: (model, id, t) => ({ status: model.statusAt('stacker', id, t), ...(model.rail?.gantries ? model.gantryPose(id, t) : model.stackerPose(id, t)) }),
  describe: (state) => stackerView(state as StackerState),
  createRenderer: (host) => (host.model.rail?.gantries ? new RailGantryRenderer(host) : new StackerRenderer(host)),
}
