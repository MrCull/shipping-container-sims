/** Automated stacking crane (ASC): bounds, inspector view, dev-API state and its scene renderer (procedural placeholder, then the rigged GLB). */
import * as THREE from 'three'
import { ascSpanM, extraSpanM, type AscState } from '../../engine'
import { AscRig, loadAscModel, widenAscModel } from '../ascAssets'
import { ASC_MODEL, ascScaleY, HC_HEIGHT_M } from '../ascRig'
import type { EntityView } from '../entityInspector'
import { ASC, ascHeightM } from '../equipmentDims'
import { ascBeaconOffsets } from '../gantryBeacons'
import { SpreaderMotion, spreaderLengthRatio } from '../spreaderMode'
import type { EquipmentKindDef, KindFrame, KindRenderer, KindRendererHost } from './types'
import { inLivery, machineLiveryOf } from '../machineLivery'
import { offerHeroEquipmentAtLod0 } from '../heroEquipmentMount'

interface AscParts {
  group: THREE.Group
  trolley: THREE.Mesh
  spreader: THREE.Mesh
  ropes: THREE.Mesh
  blockX: number
  height: number
  tiers: number
  extraSpan: number
  rig?: AscRig
}

class AscRenderer implements KindRenderer {
  /** Custody loads decide each crane's spreader mode (#142). */
  readonly wantsContainerOwners = true
  private ascs = new Map<string, AscParts>()
  private spreaders = new SpreaderMotion({ canTwin: false })

  constructor(private host: KindRendererHost) {
    for (const id of host.model.ascIds) {
      this.addAsc(id)
      // Amber beacons at the model's `beaconMounts` (outer face of each leg), stretched with the model for tall blocks.
      host.beacons.add(id, ascBeaconOffsets(ascScaleY(host.model.blockOfAsc(id).tiers), extraSpanM(host.model.blockOfAsc(id).rows)))
    }
    if (host.model.ascIds.length > 0) {
      loadAscModel().then(
        (loaded) => {
          if (host.isDisposed()) return
          const painted = { source: inLivery(loaded.source, 'asc', machineLiveryOf(host.model.config)) }
          // every block of a terminal has the same rows
          const ascModel = widenAscModel(painted, extraSpanM(host.model.blockOfAsc(host.model.ascIds[0]!).rows))
          if (ascModel !== painted) ascModel.source.traverse((o) => (o as THREE.Mesh).isMesh && host.track((o as THREE.Mesh).geometry))
          for (const [id, entry] of this.ascs) {
            entry.rig = new AscRig(ascModel, id)
            entry.group.visible = false
            host.scene.add(entry.rig.root)
          }
        },
        (err: unknown) => console.warn('Terminal Twin: ASC GLB failed to load; keeping placeholders', err),
      )
    }
  }

  /**
   * Procedural ASC: a portal on two rails that spans the rows (legs at the
   * rails, a girder across), a trolley on the girder and a hoisted spreader.
   * The group sits at the gantry Z; the trolley and spreader move in local X.
   */
  private addAsc(id: string): void {
    const track = this.host.track.bind(this.host)
    const block = this.host.model.blockOfAsc(id)
    const height = ascHeightM(block)
    const span = ascSpanM(block.rows)
    const group = new THREE.Group()
    group.name = id
    const frame = track(new THREE.MeshStandardMaterial({ color: '#2f6fb3', roughness: 0.55, metalness: 0.25 }))
    const accent = track(new THREE.MeshStandardMaterial({ color: '#f2b705', roughness: 0.6 }))
    const dark = track(new THREE.MeshStandardMaterial({ color: '#23272e', roughness: 0.8 }))
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat)
      m.position.set(x, y, z)
      m.castShadow = true
      group.add(m)
      return m
    }
    for (const side of [-1, 1]) {
      const x = (side * span) / 2
      box(ASC.legWidth, height, ASC.legWidth, frame, x, height / 2, -ASC.legLength / 2 + 0.5)
      box(ASC.legWidth, height, ASC.legWidth, frame, x, height / 2, ASC.legLength / 2 - 0.5)
      box(ASC.legWidth * 1.4, 0.6, ASC.legLength + 1, dark, x, 0.4, 0) // bogie
      box(ASC.legWidth, 0.8, ASC.legLength, accent, x, height * 0.55, 0) // leg tie
    }
    box(span + 6, ASC.girderHeight, ASC.girderDepth, frame, 0, height + ASC.girderHeight / 2, 0)
    const trolley = box(3.2, 1.2, ASC.girderDepth - 0.4, accent, 0, height + ASC.girderHeight + 0.6, 0)
    const ropes = box(0.12, 1, 0.12, dark, 0, 0, 0)
    const spreader = box(6.4, 0.35, 2.6, accent, 0, 0, 0)
    this.host.scene.add(group)
    this.ascs.set(id, { group, trolley, spreader, ropes, blockX: block.x, height: height + ASC.girderHeight, tiers: block.tiers, extraSpan: extraSpanM(block.rows) })
  }

  update(frame: KindFrame): void {
    const { model } = this.host
    const { t, cameraPosition } = frame
    for (const [id, parts] of this.ascs) {
      const pose = model.ascPose(id, t)
      const gantrying = frame.live && model.isGantrying(id, t)
      this.host.beacons.update(id, { x: parts.blockX, y: 0, z: pose.z }, gantrying, frame.flashOn)
      if (gantrying) frame.sounds.push({ machine: 'asc', id, motion: 'gantrying', x: parts.blockX, y: 4, z: pose.z })
      const motion = frame.live && model.hoistMotion(id, t)
      if (motion) frame.sounds.push({ machine: 'asc', id, motion, x: pose.x, y: pose.hoistY + HC_HEIGHT_M, z: pose.z })
      const lx = pose.x - parts.blockX
      const boxHeight = frame.carried.get(id)
      // Twist-lock plane: the top of the carried box; empty, where the top of its next box would be.
      const attachY = pose.hoistY + (boxHeight ?? model.emptyLiftHeight(id, t))
      // An ASC carries one box at a time (no twin-20). Empty, it slides to the length of its next lift on the way there.
      const spreader = this.spreaders.at(id, t, frame.loads.get(`asc:${id}`), model.nextLift(id, t))
      if (parts.rig) {
        parts.rig.chooseLod(Math.hypot(cameraPosition.x - pose.x, cameraPosition.y - 12, cameraPosition.z - pose.z) / frame.lodScale)
        parts.rig.pose({
          blockX: parts.blockX,
          trolleyX: lx,
          gantryZ: pose.z,
          attachY,
          carrying: boxHeight !== undefined,
          tiers: parts.tiers,
          extraSpanM: parts.extraSpan,
          spreader,
        })
        offerHeroEquipmentAtLod0(frame, id, 'asc', parts.rig.rigState.lod, parts.rig.heroMount)
        continue
      }
      parts.group.position.set(parts.blockX, 0, pose.z)
      parts.trolley.position.x = lx
      const spreaderY = attachY + 0.2
      parts.spreader.position.set(lx, spreaderY, 0)
      parts.spreader.scale.x = spreaderLengthRatio(spreader.lengthM)
      const ropeLen = Math.max(0.1, parts.height - spreaderY)
      parts.ropes.scale.y = ropeLen
      parts.ropes.position.set(lx, parts.height - ropeLen / 2, 0)
    }
  }

  rigState(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const [id, { rig }] of this.ascs) if (rig) out[id] = { ...rig.rigState }
    return out
  }

  stats() {
    const ascLods = { lod0: 0, lod1: 0, lod2: 0 }
    let ascRigged = 0
    for (const { rig } of this.ascs.values()) {
      if (!rig) continue
      ascRigged++
      ascLods[`lod${rig.rigState.lod}` as keyof typeof ascLods]++
    }
    return { ascs: this.ascs.size, ascLods, ascAssets: ascRigged > 0 ? ('loaded' as const) : ('placeholder' as const) }
  }

  dispose(): void {
    // shared geometry and materials are disposed through the host's track()
  }
}

function ascView(asc: Readonly<AscState>): EntityView {
  return {
    kind: 'asc',
    id: asc.id,
    facts: [
      { label: 'inspector.fact.status', value: asc.status },
      { label: 'inspector.fact.block', value: asc.blockId },
      { label: 'inspector.fact.stacked', value: asc.stacked },
      { label: 'inspector.fact.carrying', value: asc.carrying, link: asc.carrying !== null },
    ],
    job:
      asc.jobId !== null
        ? [
            { label: 'inspector.fact.job', value: asc.jobId },
            { label: 'inspector.fact.container', value: asc.carrying, link: asc.carrying !== null },
          ]
        : null,
    custody: [],
  }
}

export const ascKind: EquipmentKindDef<'asc'> = {
  kind: 'asc',
  sceneKey: 'ascs',
  rigKey: 'ascRigs',
  labelled: true,
  ids: (model) => model.ascIds,
  bounds(model, id, time) {
    // The ASC GLB's overall box (rails to e-house roof), stretched for blocks taller than the model's design stack.
    const block = model.blockOfAsc(id)
    const height = ASC_MODEL.heightM * ascScaleY(block.tiers)
    return { x: block.x, y: height / 2, z: model.ascPose(id, time).z, sx: ASC_MODEL.widthM + extraSpanM(block.rows), sy: height, sz: ASC_MODEL.lengthM, yaw: 0 }
  },
  sceneState: (model, id, t) => ({ status: model.statusAt('asc', id, t), ...model.ascPose(id, t), gantrying: model.isGantrying(id, t) }),
  describe: (state) => ascView(state as AscState),
  createRenderer: (host) => new AscRenderer(host),
}
