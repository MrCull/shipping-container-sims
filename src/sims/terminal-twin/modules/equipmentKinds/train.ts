/** Container trains (#564): the track with its wagons and locomotive, bounds, inspector view and dev-API state. The boxes on the wagons are drawn with all other boxes. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RAIL_TOP_M, type TrainState } from '../../engine'
import type { EntityView } from '../entityInspector'
import { glowTexture } from '../glowTexture'
import { bufferStop, RailKit } from '../railKit'
import { loadTrainModels, LOCO, LOCO_LAMPS, TRACK, type ModelPart, type TrainModels, type TrainSet } from '../trainModels'
import { railGeometry, stoneBed, TRACK_BED_HALF_M } from '../railTrack'
import type { EquipmentKindDef, KindFrame, KindRenderer, KindRendererHost } from './types'

/** Wagons and the locomotive nearer than this get the full model (m, at the quality level's distance scale 1). */
const NEAR_M = 65
/** Sleepers get their clips this near (m). */
const SLEEPER_NEAR_M = 26
/** The track goes on this far past the train to the east, where trains come from (m). */
const TRACK_AWAY_M = 900
/** The top of the sleepers above the ground (m). */
const SLEEPER_TOP_M = 0.065
/** How far a well train's coupler stands ahead of its outer truck when it grips the locomotive's (m). */
const WELL_COUPLER_M = 0.7
/** [A] Empty wagons that wait on the last track, where there is more than one: how many, and how far from the buffer stop (m). */
const WAITING = { wagons: 13, fromM: 62 }
/** How much lighter or darker one wagon's paint is than the next: a train is never one even colour. */
const WEAR = ['#ffffff', '#d9d4cc', '#efe9e2', '#c9c6c2', '#f7f0e8', '#dcdfe0']

/** The red lamps on the last wagon (height above the rail and from the middle, m). */
const TAIL_LAMPS = [[1.32, -1.12], [1.32, 1.12]] as const

/** One mesh of the models, drawn at a list of places. */
class Fleet {
  readonly mesh: THREE.InstancedMesh
  private readonly at = new THREE.Matrix4()

  constructor(part: { geometry: THREE.BufferGeometry; material: THREE.Material }, most: number, shadow = true) {
    this.mesh = new THREE.InstancedMesh(part.geometry, part.material, most)
    this.mesh.castShadow = shadow
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.count = 0
  }

  add(x: number, z: number, turned = false, colour?: THREE.Color): void {
    const { mesh } = this
    if (turned) this.at.makeRotationY(Math.PI).setPosition(x, RAIL_TOP_M, z)
    else this.at.makeTranslation(x, RAIL_TOP_M, z)
    mesh.setMatrixAt(mesh.count, this.at)
    if (colour) mesh.setColorAt(mesh.count, colour)
    mesh.count++
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
}

type FleetName = 'shade' | 'wagon' | 'wagonFar' | 'truck' | 'end' | 'body' | 'bogie' | 'glass' | 'locoFar'

class TrainRenderer implements KindRenderer {
  private readonly group = new THREE.Group()
  private readonly set: TrainSet
  private fleets: Partial<Record<FleetName, Fleet>> = {}
  private readonly colours = WEAR.map((c) => new THREE.Color(c))
  /** Middle of the locomotive ahead of the end of the wagons (m). */
  private readonly locoAhead: number
  private nearSleepers: THREE.InstancedMesh | null = null
  private trackX0 = 0
  private lamps: THREE.Points | null = null

  constructor(private readonly host: KindRendererHost) {
    const { rail } = host.model
    this.set = rail && rail.spec.deckSlots.length > 1 ? 'well' : 'flat'
    // a flat wagon ends where its buffers do, a well where its truck stands: there the coupler comes on top
    this.locoAhead = LOCO[this.set].halfM + (this.set === 'well' ? WELL_COUPLER_M : 0)
    if (!rail) return
    this.trackX0 = rail.trainX0 - 4
    this.addRails(this.trackX0, rail.trainX0 + rail.trainM + TRACK_AWAY_M, rail.tracksZ)
    host.scene.add(this.group)
    loadTrainModels(this.set)
      .then((models) => {
        if (!host.isDisposed()) this.addModels(models)
      })
      .catch((e: unknown) => console.warn('Train models not loaded:', e))
  }

  /** What needs no model: kerbs, rails and the buffer stop at the west end. */
  private addRails(x0: number, x1: number, tracksZ: readonly number[]): void {
    const { host } = this
    const [length, mid] = [x1 - x0, (x0 + x1) / 2]
    const kit = new RailKit(true)
    for (const z of tracksZ) {
      for (const s of [-1, 1]) kit.box(length, 0.1, 0.22, [mid, 0.05, z + s * (TRACK_BED_HALF_M + 0.11)], '#84837d', [0, 0, 0], 0)
      bufferStop(kit, x0 + 2.1, z, RAIL_TOP_M)
    }
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(host.track(geometry), host.track(material))
      mesh.receiveShadow = true
      this.group.add(mesh)
    }
    add(kit.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 }))
    const { steel, running } = railGeometry(x0, x1, tracksZ, TRACK[this.set].gaugeM, SLEEPER_TOP_M + 0.011, RAIL_TOP_M)
    add(steel, new THREE.MeshStandardMaterial({ color: '#5a3d2d', roughness: 0.85, metalness: 0.25 }))
    add(running, new THREE.MeshStandardMaterial({ color: '#c3c6c9', roughness: 0.28, metalness: 0.9 }))
  }

  private addModels({ loco, wagon, track }: TrainModels): void {
    const { host } = this
    const rail = host.model.rail!
    const wagons = Math.round(rail.trainM / rail.spec.pitchM) + (rail.tracksZ.length > 1 ? WAITING.wagons : 0)
    const fleets: [FleetName, ModelPart | undefined, number][] = [
      ['wagon', wagon.wagon, wagons],
      ['wagonFar', wagon.far, wagons],
      ['truck', wagon.truck, wagons + 1],
      ['end', wagon.end, 2],
      ['body', loco.body, 1],
      ['bogie', loco.bogie, 2],
      ['locoFar', loco.far, 1],
      ['glass', loco.glass && { ...loco.glass, material: host.track(new THREE.MeshStandardMaterial({ color: '#0d1417', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.62, depthWrite: false })) }, 1],
    ]
    for (const [name, part, most] of fleets) {
      if (!part) continue
      const fleet = new Fleet(part, most, name !== 'glass' && name !== 'wagonFar')
      this.fleets[name] = fleet
      this.group.add(fleet.mesh)
    }
    // from afar a wagon's shadow is that of a box: a mesh that draws nothing and only casts
    const shade = new Fleet({ geometry: host.track(new THREE.BoxGeometry(rail.spec.pitchM - 1.2, 0.8, 2.5).translate(0, 0.75, 0)), material: host.track(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })) }, wagons)
    this.fleets.shade = shade
    this.group.add(shade.mesh)
    this.addLamps(rail.trainM)
    this.addBed(track, rail.tracksZ, rail.trainX0 + rail.trainM + TRACK_AWAY_M)
  }

  /** White lamps at the locomotive's leading end and red ones on the last wagon, placed from the last wagon's end. */
  private addLamps(trainM: number): void {
    const map = glowTexture()
    if (!map) return
    const front = LOCO_LAMPS[this.set].map(([x, y, z]) => [x + trainM + this.locoAhead, y, z])
    const tail = TAIL_LAMPS.map(([y, z]) => [-0.1, y, z])
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([...front, ...tail].flat(), 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute([...front.map(() => [1, 0.96, 0.86]), ...tail.map(() => [1, 0.08, 0.04])].flat(), 3))
    const { host } = this
    this.lamps = new THREE.Points(host.track(geometry), host.track(new THREE.PointsMaterial({ map: host.track(map), size: 0.95, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })))
    this.lamps.frustumCulled = false
    this.group.add(this.lamps)
  }

  /** The ballast and the sleepers in it: with their clips near the camera, plain tops along the whole track. */
  private addBed(track: TrainModels['track'], tracksZ: readonly number[], x1: number): void {
    const { host, trackX0: x0 } = this
    const { sleeperPitchM: pitch, bedM } = TRACK[this.set]
    const stones = track.ballast.material.clone()
    stones.vertexColors = true
    const bed = new THREE.Mesh(host.track(mergeGeometries(tracksZ.map((z) => stoneBed(x0, x1, z, bedM[0])))), host.track(stones))
    bed.receiveShadow = true
    this.group.add(bed)
    const count = Math.floor((x1 - x0) / pitch)
    const plain = new THREE.InstancedMesh(host.track(new THREE.PlaneGeometry(0.22, 2.59).rotateX(-Math.PI / 2)), host.track(new THREE.MeshStandardMaterial({ color: '#817a6d', roughness: 0.95 })), count * tracksZ.length)
    const near = new THREE.InstancedMesh(track.sleeper.geometry, track.sleeper.material, 2 * Math.ceil(SLEEPER_NEAR_M / pitch))
    const at = new THREE.Matrix4()
    // a plain one lies a hair under the full one that covers it
    tracksZ.forEach((z, k) => {
      for (let i = 0; i < count; i++) plain.setMatrixAt(k * count + i, at.makeTranslation(x0 + (i + 0.5) * pitch, SLEEPER_TOP_M - 0.004, z))
    })
    for (let i = 0; i < near.count; i++) near.setMatrixAt(i, at.makeTranslation((i + 0.5) * pitch, 0, 0))
    near.position.y = SLEEPER_TOP_M
    near.visible = false
    for (const mesh of [plain, near]) {
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      this.group.add(mesh)
    }
    this.nearSleepers = near
  }

  update(frame: KindFrame): void {
    const { fleets: f, nearSleepers } = this
    const { model } = this.host
    const { rail } = model
    if (!rail) return
    const { cameraPosition: c } = frame
    const { trackZ: z } = rail
    if (nearSleepers) {
      const pitch = TRACK[this.set].sleeperPitchM
      // of the track nearest to the camera only
      const track = rail.tracksZ.reduce((a, b) => (Math.abs(b - c.z) < Math.abs(a - c.z) ? b : a))
      nearSleepers.position.z = track
      nearSleepers.visible = Math.hypot(c.y, c.z - track) < SLEEPER_NEAR_M * frame.lodScale
      const first = Math.max(0, Math.round((c.x - this.trackX0) / pitch) - nearSleepers.count / 2)
      nearSleepers.position.x = this.trackX0 + first * pitch
    }
    for (const fleet of Object.values(f)) fleet.mesh.count = 0
    if (this.lamps) this.lamps.visible = false
    const isNear = (x: number, atZ = z) => Math.hypot(c.x - x, c.y, c.z - atZ) < NEAR_M * frame.lodScale
    if (rail.tracksZ.length > 1) {
      const last = rail.tracksZ[rail.tracksZ.length - 1]
      for (let i = 0; i < WAITING.wagons; i++) {
        const x = this.trackX0 + WAITING.fromM + (i + 0.5) * rail.spec.pitchM
        const near = isNear(x, last)
        ;(near ? f.wagon : f.wagonFar)?.add(x, last, false, this.colours[(i * 5 + 2) % this.colours.length])
        if (!near) f.shade?.add(x, last)
      }
    }
    for (const id of model.trainIds) {
      const offset = model.trainOffset(id, frame.t)
      if (offset === null) continue
      const [first, last] = [rail.trainX0 + offset, rail.trainX0 + rail.trainM + offset]
      const { pitchM } = rail.spec
      for (let x = first + pitchM / 2, i = 0; x < last; x += pitchM, i++) {
        const near = isNear(x)
        ;(near ? f.wagon : f.wagonFar)?.add(x, z, false, this.colours[(i * 5 + id.length) % this.colours.length])
        if (near) f.truck?.add(x - pitchM / 2, z)
        else f.shade?.add(x, z)
      }
      f.truck?.add(last, z)
      f.end?.add(first, z, true)
      f.end?.add(last, z)
      if (this.lamps) {
        this.lamps.visible = true
        this.lamps.position.set(first, RAIL_TOP_M, z)
      }
      const x = last + this.locoAhead
      if (!isNear(x)) f.locoFar?.add(x, z)
      else {
        f.body?.add(x, z)
        f.glass?.add(x, z)
        for (const at of LOCO[this.set].bogieX) f.bogie?.add(x + at, z, at < 0)
      }
    }
  }

  rigState(): Record<string, unknown> {
    return {}
  }

  stats() {
    return {}
  }

  dispose(): void {
    for (const fleet of Object.values(this.fleets)) fleet.mesh.dispose()
    this.nearSleepers?.dispose()
    this.group.removeFromParent()
  }
}

function trainView(train: Readonly<TrainState>): EntityView {
  const boxes = Object.values(train.boxes)
  const done = (way: 'in' | 'out', stages: readonly string[]) => {
    const mine = boxes.filter((b) => b.way === way)
    return `${mine.filter((b) => stages.includes(b.stage)).length} / ${mine.length}`
  }
  return {
    kind: 'train',
    id: train.id,
    facts: [
      { label: 'inspector.fact.status', value: train.status },
      { label: 'inspector.fact.boxesOff', value: done('in', ['row', 'moving', 'yard']) },
      { label: 'inspector.fact.boxesOn', value: done('out', ['aboard']) },
    ],
    job: null,
    custody: [],
  }
}

export const trainKind: EquipmentKindDef<'train'> = {
  kind: 'train',
  sceneKey: 'trains',
  rigKey: 'trainRigs',
  labelled: true,
  ids: (model) => model.trainIds,
  bounds(model, id, time) {
    const offset = model.trainOffset(id, time)
    if (offset === null || !model.rail) return null
    const { trainX0, trainM, trackZ } = model.rail
    // the locomotive: the wagons are under their boxes, which are picked themselves
    const { halfM } = LOCO[model.rail.spec.deckSlots.length > 1 ? 'well' : 'flat']
    return { x: trainX0 + trainM + halfM + offset, y: 2.3, z: trackZ, sx: 2 * halfM, sy: 4.6, sz: 3.4, yaw: 0 }
  },
  sceneState: (model, id, t) => ({ status: model.statusAt('train', id, t), offset: model.trainOffset(id, t) }),
  describe: (state) => trainView(state as TrainState),
  createRenderer: (host) => new TrainRenderer(host),
}
