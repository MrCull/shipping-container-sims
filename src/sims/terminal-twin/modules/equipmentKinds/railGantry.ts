/** The rail gantries over the tracks (#602), drawn in place of reach stackers: the crane, its trolley and the spreader that turns with the box. */
import * as THREE from 'three'
import { GANTRY_BEAM, GANTRY_ROPES_FROM_M, GANTRY_ROPES_TO_M, GANTRY_WHEEL_M, GANTRY_WHEELS, railGantryFrame, railGantryNumber, railGantryRopes, railGantryRotor, railGantrySpreader, railGantryTrolley, railGantryWheel } from '../railGantryModel'
import { RailKit, weatheredPaint } from '../railKit'
import { stackerSpreaderEnd } from '../reachStacker'
import type { KindFrame, KindRenderer, KindRendererHost } from './types'

/** Nearer than this a gantry gets its full shape (m, at distance scale 1). */
const NEAR_M = 160
/** A 20 ft spreader end stands this much further in (m). */
const SLIDE_20_M = 3.05

const PIECES = { frame: railGantryFrame, trolley: railGantryTrolley, rotor: railGantryRotor, spreader: railGantrySpreader, end: stackerSpreaderEnd }
type Piece = keyof typeof PIECES

/** Ground to the middle of what a click on a gantry picks: beams and trolley, not the boxes under them. */
export const GANTRY_PICK = { y: (GANTRY_BEAM.bottomM + 18) / 2, sy: 18 - GANTRY_BEAM.bottomM, sx: 12, sz: 57 }

export class RailGantryRenderer implements KindRenderer {
  private readonly shapes = new Map<string, THREE.BufferGeometry>()
  private readonly paint: THREE.Material
  private readonly rigs = new Map<string, { root: THREE.Group; trolley: THREE.Group; hang: THREE.Group; ropes: THREE.Mesh; spreader: THREE.Group; ends: THREE.Mesh[]; parts: { mesh: THREE.Mesh; piece: Piece }[]; wheels: THREE.InstancedMesh; near: boolean | null }>()
  private readonly at = new THREE.Matrix4()

  constructor(private readonly host: KindRendererHost) {
    this.paint = host.track(weatheredPaint())
    const ropes = this.solid(this.shape('ropes', railGantryRopes, true))
    host.model.stackerIds.forEach((id, i) => {
      const parts: { mesh: THREE.Mesh; piece: Piece }[] = []
      const put = (piece: Piece, into: THREE.Object3D): THREE.Mesh => {
        const mesh = this.solid(this.shape(piece, PIECES[piece], false))
        parts.push({ mesh, piece })
        into.add(mesh)
        return mesh
      }
      const [root, trolley, hang, spreader] = Array.from({ length: 4 }, () => new THREE.Group())
      put('frame', root)
      root.add(this.solid(this.shape(`number${i}`, (k) => railGantryNumber(k, i + 1), true), false))
      put('trolley', trolley)
      put('rotor', hang)
      put('spreader', spreader)
      const ends = [put('end', spreader), put('end', spreader)]
      ends[1].rotation.y = Math.PI
      const own = ropes.clone()
      hang.add(own, spreader)
      trolley.add(hang)
      root.add(trolley)
      const wheels = new THREE.InstancedMesh(this.shape('wheel', railGantryWheel, true), this.paint, GANTRY_WHEELS.length)
      wheels.frustumCulled = false
      host.track(wheels)
      root.add(wheels)
      host.scene.add(root)
      this.rigs.set(id, { root, trolley, hang, ropes: own, spreader, ends, parts, wheels, near: null })
    })
  }

  private shape(name: string, draw: (k: RailKit) => void, detail: boolean): THREE.BufferGeometry {
    const key = `${name}:${detail}`
    let g = this.shapes.get(key)
    if (!g) {
      const kit = new RailKit(detail)
      draw(kit)
      this.shapes.set(key, (g = this.host.track(kit.geometry())))
    }
    return g
  }

  private solid(geometry: THREE.BufferGeometry, shadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.paint)
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    return mesh
  }

  update(frame: KindFrame): void {
    const { model } = this.host
    const { cameraPosition: c } = frame
    for (const [id, rig] of this.rigs) {
      const p = model.gantryPose(id, frame.t)
      rig.root.position.set(p.x, 0, p.z)
      rig.root.rotation.y = p.yaw
      rig.trolley.position.z = p.trolley
      rig.hang.rotation.y = p.turnRad
      const topM = p.lift + (frame.carried.get(id) ?? model.emptyLiftHeight(id, frame.t))
      rig.spreader.position.y = topM
      rig.ropes.position.y = topM + GANTRY_ROPES_TO_M
      rig.ropes.scale.y = Math.max(0.1, GANTRY_ROPES_FROM_M - topM - GANTRY_ROPES_TO_M)
      const slide = model.nextLift(id, frame.t)?.size === '20' ? SLIDE_20_M : 0
      rig.ends[0].position.x = -slide
      rig.ends[1].position.x = slide
      const near = Math.hypot(c.x - p.box.x, c.y - 10, c.z - p.box.z) < NEAR_M * frame.lodScale
      rig.wheels.visible = near
      if (near) {
        this.at.makeRotationZ(-p.alongM / GANTRY_WHEEL_M)
        GANTRY_WHEELS.forEach((at, i) => rig.wheels.setMatrixAt(i, this.at.setPosition(...at)))
        rig.wheels.instanceMatrix.needsUpdate = true
      }
      if (near === rig.near) continue
      rig.near = near
      for (const { mesh, piece } of rig.parts) mesh.geometry = this.shape(piece, PIECES[piece], near)
      rig.ropes.visible = near
    }
  }

  rigState(): Record<string, unknown> {
    return Object.fromEntries([...this.rigs].map(([id, rig]) => [id, { near: rig.near === true, trolley: rig.trolley.position.z }]))
  }

  stats() {
    return {}
  }

  dispose(): void {
    for (const rig of this.rigs.values()) rig.root.removeFromParent()
  }
}
