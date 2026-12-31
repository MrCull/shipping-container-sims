/** The rail terminal's cassettes, and the tractors with their low trailers that move them (#602): instanced, each piece in two levels. */
import * as THREE from 'three'
import { isCassetteId, isCassetteTractorId } from '../engine'
import { cassetteModel, KINGPIN_X_M, TERMINAL_TRACTOR, terminalTractorModel, tractorWheel, TRANSLIFTER, translifterModel, translifterWheels } from './cassetteModels'
import { RailKit, weatheredPaint } from './railKit'
import type { SceneModel } from './sceneModel'

/** Nearer than this a vehicle gets its full shape (m, at distance scale 1). */
const NEAR_M = 75

const PIECES = { cassette: cassetteModel, trailer: translifterModel, tractor: terminalTractorModel, wheel: tractorWheel, trailerWheels: translifterWheels }
type Piece = keyof typeof PIECES
/** Where a wheel's middle is across the tractor (m). */
const WHEEL_ACROSS_M = 1.04

export class CassetteFleet {
  readonly group = new THREE.Group()
  private readonly meshes = new Map<string, THREE.InstancedMesh>()
  private readonly made: { dispose(): void }[] = []
  private readonly at = new THREE.Matrix4()
  private readonly local = new THREE.Matrix4()
  private readonly turn = new THREE.Matrix4()

  private readonly ids: string[]

  constructor(private readonly model: SceneModel) {
    this.group.name = 'cassettes'
    const own = (of: (id: string) => boolean) => model.truckIds.filter(of)
    this.ids = [...own(isCassetteId), ...own(isCassetteTractorId)]
    const cassettes = own(isCassetteId).length
    const tractors = own(isCassetteTractorId).length
    if (cassettes === 0) return
    const paint = weatheredPaint()
    this.made.push(paint)
    const most: Record<Piece, number> = { cassette: cassettes, trailer: tractors, tractor: tractors, wheel: 4 * tractors, trailerWheels: 2 * TRANSLIFTER.axlesM.length * tractors }
    for (const piece of Object.keys(PIECES) as Piece[])
      for (const near of [true, false]) {
        const kit = new RailKit(near)
        PIECES[piece](kit)
        const geometry = kit.geometry()
        const mesh = new THREE.InstancedMesh(geometry, paint, most[piece])
        mesh.castShadow = mesh.receiveShadow = true
        // they are spread over the whole terminal, and few
        mesh.frustumCulled = false
        mesh.count = 0
        this.made.push(geometry, mesh)
        this.meshes.set(`${piece}:${near}`, mesh)
        this.group.add(mesh)
      }
  }

  private add(piece: Piece, near: boolean, matrix: THREE.Matrix4): void {
    const mesh = this.meshes.get(`${piece}:${near}`)!
    mesh.setMatrixAt(mesh.count++, matrix)
  }

  update(t: number, camera: THREE.Vector3, lodScale: number): void {
    if (this.meshes.size === 0) return
    for (const mesh of this.meshes.values()) mesh.count = 0
    const { model, at, local, turn } = this
    const raised: { x: number; z: number; y: number }[] = []
    // the cassettes come first: a trailer is raised as far as the one on it
    for (const id of this.ids) {
      const tractor = isCassetteTractorId(id)
      const p = model.truckPose(id, t)
      const near = Math.hypot(camera.x - p.x, camera.y, camera.z - p.z) < NEAR_M * lodScale
      at.makeRotationY(p.yaw).setPosition(p.x, p.y ?? 0, p.z)
      if (!tractor) {
        if (p.y) raised.push({ x: p.x, z: p.z, y: p.y })
        this.add('cassette', near, at)
        continue
      }
      const under = raised.find((c) => Math.hypot(c.x - p.x, c.z - p.z) < 0.5)
      if (under) at.setPosition(p.x, under.y, p.z)
      this.add('trailer', near, at)
      at.setPosition(p.x, 0, p.z)
      const trailerRoll = -p.odometerM / TRANSLIFTER.wheelM
      for (const x of TRANSLIFTER.axlesM)
        for (const s of [-1, 1]) this.add('trailerWheels', near, local.makeRotationZ(trailerRoll).setPosition(x, TRANSLIFTER.wheelM, s * TRANSLIFTER.acrossM).premultiply(at))
      at.multiply(local.makeRotationY(p.articulationRad).setPosition(KINGPIN_X_M, 0, 0))
      this.add('tractor', near, at)
      const roll = -p.odometerM / TERMINAL_TRACTOR.wheelM
      for (const [x, steers] of [[TERMINAL_TRACTOR.rearM, false], [TERMINAL_TRACTOR.frontM, true]] as const)
        for (const s of [-1, 1]) {
          local.makeRotationY((steers ? p.steerRad : 0) + (s < 0 ? Math.PI : 0)).setPosition(x, TERMINAL_TRACTOR.wheelM, s * WHEEL_ACROSS_M)
          this.add('wheel', near, local.premultiply(at).multiply(turn.makeRotationZ(s * roll)))
        }
    }
    for (const mesh of this.meshes.values()) mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose()
  }
}
