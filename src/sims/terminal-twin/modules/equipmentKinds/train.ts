/** Container trains (#564): the track with its wagons and locomotive, bounds, inspector view and dev-API state. The boxes on the wagons are drawn with all other boxes. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RAIL_TOP_M, trackYaw, workedTracks, type RailLayout, type TrainState } from '../../engine'
import type { EntityView } from '../entityInspector'
import { glowTexture } from '../glowTexture'
import { bufferStop, RailKit } from '../railKit'
import { loadTrainModels, LOCO, LOCO_LAMPS, TRACK, type ModelPart, type TrainModels, type TrainSet } from '../trainModels'
import { ASPECTS, lampY, railSideKit, railSignals, type Aspect, type RailSignal } from '../railSignals'
import { railThroat, type RailThroat } from '../railThroat'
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

/** Length of a sleeper, and from this far beside the line a branch has sleepers of its own; nearer, long timbers carry both (m). */
const SLEEPER_M = 2.59
const OWN_SLEEPERS_M = 2.75
const SIGNAL_LIGHT: Record<Aspect, string> = { green: '#2dff8a', red: '#ff2a1c', yellow: '#ffc53a' }

/** The red lamps on the last wagon (height above the rail and from the middle, m). */
const TAIL_LAMPS = [[1.32, -1.12], [1.32, 1.12]] as const

/** One mesh of the models, drawn at a list of places. */
class Fleet {
  readonly mesh: THREE.InstancedMesh
  private readonly at = new THREE.Matrix4()
  private readonly around = new THREE.Box3()
  private readonly place = new THREE.Vector3()
  /** From a place to the farthest point of the mesh there (m). */
  private readonly reachM: number

  constructor(part: { geometry: THREE.BufferGeometry; material: THREE.Material }, most: number, shadow = true) {
    this.mesh = new THREE.InstancedMesh(part.geometry, part.material, most)
    this.mesh.castShadow = shadow
    this.mesh.receiveShadow = true
    this.mesh.boundingSphere = new THREE.Sphere()
    part.geometry.computeBoundingSphere()
    this.reachM = part.geometry.boundingSphere!.center.length() + part.geometry.boundingSphere!.radius + 2
    this.clear()
  }

  clear(): void {
    this.mesh.count = 0
    this.around.makeEmpty()
  }

  add(x: number, z: number, turned = false, colour?: THREE.Color, yaw = 0): void {
    const { mesh } = this
    if (turned || yaw !== 0) this.at.makeRotationY(yaw + (turned ? Math.PI : 0)).setPosition(x, RAIL_TOP_M, z)
    else this.at.makeTranslation(x, RAIL_TOP_M, z)
    mesh.setMatrixAt(mesh.count, this.at)
    if (colour) mesh.setColorAt(mesh.count, colour)
    mesh.count++
    // out of the camera's sight, nothing of it is drawn
    this.around.expandByPoint(this.place.setFromMatrixPosition(this.at)).getBoundingSphere(mesh.boundingSphere!)
    mesh.boundingSphere!.radius += this.reachM
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
}

type FleetName = 'shade' | 'wagon' | 'wagonFar' | 'truck' | 'end' | 'body' | 'bogie' | 'glass' | 'locoFar'

/** Where the sleepers lie: under every track, and long ones where a branch leaves the line at `lineZ`. */
function sleeperPlaces(lines: RailThroat['lines'], lineZ: number, pitch: number): { x: number; z: number; yaw: number; longM: number }[] {
  const out: { x: number; z: number; yaw: number; longM: number }[] = []
  const [x0, x1] = [lines[0][0][0], lines[0][1][0]]
  const line = Array.from({ length: Math.floor((x1 - x0) / pitch) }, (_, i) => ({ x: x0 + (i + 0.5) * pitch, z: lineZ, yaw: 0, longM: 0 }))
  for (const branch of lines.slice(1)) {
    let next = pitch / 2
    let gone = 0
    for (let i = 1; i < branch.length; i++) {
      const [[xa, za], [xb, zb]] = [branch[i - 1], branch[i]]
      const l = Math.hypot(xb - xa, zb - za)
      for (; next < gone + l; next += pitch) {
        const k = (next - gone) / l
        const [x, aside] = [xa + (xb - xa) * k, za + (zb - za) * k - lineZ]
        if (aside > OWN_SLEEPERS_M) out.push({ x, z: lineZ + aside, yaw: -Math.atan2(zb - za, xb - xa), longM: 0 })
        else {
          const under = line[Math.min(line.length - 1, Math.max(0, Math.round((x - x0) / pitch - 0.5)))]
          Object.assign(under, { z: lineZ + aside / 2, longM: aside })
        }
      }
      gone += l
    }
  }
  return [...line, ...out]
}

class TrainRenderer implements KindRenderer {
  private readonly group = new THREE.Group()
  private readonly set: TrainSet
  private fleets: Partial<Record<FleetName, Fleet>> = {}
  private readonly colours = WEAR.map((c) => new THREE.Color(c))
  /** Middle of the locomotive ahead of the end of the wagons (m). */
  private readonly locoAhead: number
  private nearSleepers: THREE.InstancedMesh | null = null
  private trackX0 = 0
  private throat: RailThroat | null = null
  private moving: string | null | undefined
  /** The camera as the tracks see it: on the engine's map, whatever angle they stand at. */
  private readonly camera = new THREE.Vector3()
  private readonly dark = new THREE.Color(0, 0, 0)
  private readonly lamp = new THREE.Color()
  private signals: { of: RailSignal[]; lens: THREE.InstancedMesh; glow: THREE.Points | null } | null = null
  /** One for each train that can stand here at once. */
  private readonly lamps: THREE.Points[] = []
  /** Empty wagons stand on the last track: only where no train uses it. */
  private readonly waiting: boolean = false

  constructor(private readonly host: KindRendererHost) {
    const { rail } = host.model
    this.set = rail && rail.spec.deckSlots.length > 1 ? 'well' : 'flat'
    // a flat wagon ends where its buffers do, a well where its truck stands: there the coupler comes on top
    this.locoAhead = LOCO[this.set].halfM + (this.set === 'well' ? WELL_COUPLER_M : 0)
    if (!rail) return
    this.waiting = rail.tracksZ.length > workedTracks(rail)
    this.trackX0 = rail.trainX0 - 4
    if (rail.gantries) {
      const { x, z } = rail.gantries
      const yaw = trackYaw(rail.gantries)
      this.group.rotation.y = yaw
      this.group.position.set(-x, 0, -z).applyAxisAngle(this.group.up, yaw).add(new THREE.Vector3(x, 0, z))
    }
    this.throat = railThroat(rail, this.trackX0, rail.trainX0 + rail.trainM + TRACK_AWAY_M)
    this.addRails(this.throat, rail)
    this.addSignals(railSignals(rail, this.throat, workedTracks(rail)))
    host.scene.add(this.group)
    loadTrainModels(this.set)
      .then((models) => {
        if (!host.isDisposed()) this.addModels(models)
      })
      .catch((e: unknown) => console.warn('Terminal Twin: train GLBs failed to load; drawing the tracks only', e))
  }

  /** What needs no model: kerbs, rails, the buffer stops at the west end and what stands beside the tracks. */
  private addRails(throat: RailThroat, rail: RailLayout): void {
    const { host, trackX0: x0 } = this
    const { lines, startX, joinX } = throat
    const kit = new RailKit(true)
    const kerb = (from: number, to: number, z: number) => kit.box(to - from, 0.1, 0.22, [(from + to) / 2, 0.05, z], '#84837d', [0, 0, 0], 0)
    const end = lines[0][1][0]
    rail.tracksZ.forEach((z, k) => {
      const beside = TRACK_BED_HALF_M + 0.11
      // no kerb where the tracks run together, but for the far side of the line
      kerb(x0, k === 0 ? end : startX, z - beside)
      kerb(x0, k === 0 && joinX.length === 0 ? end : startX, z + beside)
      if (k === 0 && joinX.length > 0) kerb(Math.max(...joinX), end, z + beside)
      bufferStop(kit, x0 + 2.1, z, RAIL_TOP_M)
    })
    railSideKit(kit, rail, throat)
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(host.track(geometry), host.track(material))
      mesh.receiveShadow = true
      this.group.add(mesh)
      return mesh
    }
    add(kit.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 })).castShadow = true
    const { steel, running } = railGeometry(lines, TRACK[this.set].gaugeM, SLEEPER_TOP_M + 0.011, RAIL_TOP_M)
    add(steel, new THREE.MeshStandardMaterial({ color: '#5a3d2d', roughness: 0.85, metalness: 0.25 }))
    add(running, new THREE.MeshStandardMaterial({ color: '#c3c6c9', roughness: 0.28, metalness: 0.9 }))
  }

  /** The lamps of the signals: lenses that light up, and their glow. */
  private addSignals(of: RailSignal[]): void {
    const { host } = this
    const lens = new THREE.InstancedMesh(host.track(new THREE.CircleGeometry(0.09, 16)), host.track(new THREE.MeshBasicMaterial()), of.length * ASPECTS.length)
    const at = new THREE.Matrix4()
    const spots = of.flatMap((s) => ASPECTS.map((a) => ({ ...s, y: lampY(a) })))
    spots.forEach(({ x, y, z, faces }, i) => {
      lens.setMatrixAt(i, at.makeRotationY((faces * Math.PI) / 2).setPosition(x + faces * 0.052, y, z))
      lens.setColorAt(i, this.dark)
    })
    this.group.add(lens)
    const map = glowTexture()
    let glow: THREE.Points | null = null
    if (map) {
      const geometry = host.track(new THREE.BufferGeometry())
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap(({ x, y, z, faces }) => [x + faces * 0.09, y, z]), 3))
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(spots.length * 3), 3))
      glow = new THREE.Points(geometry, host.track(new THREE.PointsMaterial({ map: host.track(map), size: 0.8, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })))
      this.group.add(glow)
    }
    this.signals = { of, lens, glow }
    this.light(null)
  }

  /** Every signal is red but the one for the train that moves now, `in` or `out`. */
  private light(moving: 'in' | 'out' | null, track = 0): void {
    const key = moving && `${moving}${track}`
    if (!this.signals || this.moving === key) return
    this.moving = key
    const { of, lens, glow } = this.signals
    const shine = glow?.geometry.getAttribute('color')
    of.forEach((s, k) => {
      const lit: Aspect = moving !== null && s.frees === moving && (moving === 'in' || s.track === track) ? 'green' : 'red'
      ASPECTS.forEach((a, j) => {
        const i = k * ASPECTS.length + j
        const colour = this.lamp.set(SIGNAL_LIGHT[a])
        if (a !== lit) colour.multiplyScalar(0.06)
        lens.setColorAt(i, colour)
        shine?.setXYZ(i, ...(a === lit ? colour.toArray() : [0, 0, 0]) as [number, number, number])
      })
    })
    lens.instanceColor!.needsUpdate = true
    if (shine) shine.needsUpdate = true
  }

  private addModels({ loco, wagon, track }: TrainModels): void {
    const { host } = this
    const rail = host.model.rail!
    const trains = workedTracks(rail)
    const wagons = trains * Math.round(rail.trainM / rail.spec.pitchM) + (this.waiting ? WAITING.wagons : 0)
    const fleets: [FleetName, ModelPart | undefined, number][] = [
      ['wagon', wagon.wagon, wagons],
      ['wagonFar', wagon.far, wagons],
      ['truck', wagon.truck, wagons + trains],
      ['end', wagon.end, 2 * trains],
      ['body', loco.body, trains],
      ['bogie', loco.bogie, 2 * trains],
      ['locoFar', loco.far, trains],
      ['glass', loco.glass && { ...loco.glass, material: host.track(new THREE.MeshStandardMaterial({ color: '#0d1417', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.62, depthWrite: false })) }, trains],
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
    this.addLamps(rail.trainM, trains)
    this.addBed(track, this.throat!, rail.tracksZ)
  }

  /** White lamps at the locomotive's leading end and red ones on the last wagon, placed from the last wagon's end. */
  private addLamps(trainM: number, trains: number): void {
    const map = glowTexture()
    if (!map) return
    const front = LOCO_LAMPS[this.set].map(([x, y, z]) => [x + trainM + this.locoAhead, y, z])
    const tail = TAIL_LAMPS.map(([y, z]) => [-0.1, y, z])
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([...front, ...tail].flat(), 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute([...front.map(() => [1, 0.96, 0.86]), ...tail.map(() => [1, 0.08, 0.04])].flat(), 3))
    const { host } = this
    const material = host.track(new THREE.PointsMaterial({ map: host.track(map), size: 0.95, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
    host.track(geometry)
    for (let i = 0; i < trains; i++) {
      const lamps = new THREE.Points(geometry, material)
      lamps.frustumCulled = false
      this.lamps.push(lamps)
      this.group.add(lamps)
    }
  }

  /** The ballast and the sleepers in it: with their clips near the camera, plain tops along the whole track. */
  private addBed(track: TrainModels['track'], { lines }: RailThroat, tracksZ: readonly number[]): void {
    const { host } = this
    const { sleeperPitchM: pitch, bedM } = TRACK[this.set]
    const stones = track.ballast.material.clone()
    stones.vertexColors = true
    const bed = new THREE.Mesh(host.track(mergeGeometries(lines.map((line, k) => stoneBed(line, bedM[0], k > 0)))), host.track(stones))
    bed.receiveShadow = true
    this.group.add(bed)
    const at = new THREE.Matrix4()
    const places = sleeperPlaces(lines, tracksZ[0], pitch)
    const plain = new THREE.InstancedMesh(host.track(new THREE.PlaneGeometry(0.22, SLEEPER_M).rotateX(-Math.PI / 2)), host.track(new THREE.MeshStandardMaterial({ color: '#817a6d', roughness: 0.95 })), places.length)
    const near = new THREE.InstancedMesh(track.sleeper.geometry, track.sleeper.material, 2 * Math.ceil(SLEEPER_NEAR_M / pitch))
    // a plain one lies a hair under the full one that covers it
    places.forEach(({ x, z, yaw, longM }, i) => plain.setMatrixAt(i, at.makeRotationY(yaw).scale(new THREE.Vector3(1, 1, 1 + longM / SLEEPER_M)).setPosition(x, SLEEPER_TOP_M - 0.004, z)))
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
    const { group, camera: c } = this
    c.copy(frame.cameraPosition).sub(group.position).applyAxisAngle(group.up, -group.rotation.y)
    const { trackZ: z } = rail
    if (nearSleepers) {
      const pitch = TRACK[this.set].sleeperPitchM
      // of the track nearest to the camera only
      const track = rail.tracksZ.reduce((a, b) => (Math.abs(b - c.z) < Math.abs(a - c.z) ? b : a))
      nearSleepers.position.z = track
      nearSleepers.visible = Math.hypot(c.y, c.z - track) < SLEEPER_NEAR_M * frame.lodScale
      const first = Math.max(0, Math.min(track === z ? Infinity : Math.floor((this.throat!.startX - this.trackX0) / pitch) - nearSleepers.count, Math.round((c.x - this.trackX0) / pitch) - nearSleepers.count / 2))
      nearSleepers.position.x = this.trackX0 + first * pitch
    }
    for (const fleet of Object.values(f)) fleet.clear()
    for (const lamps of this.lamps) lamps.visible = false
    let moving: 'in' | 'out' | null = null
    let onTrack = 0
    let shown = 0
    const isNear = (x: number, atZ: number) => Math.hypot(c.x - x, c.y, c.z - atZ) < NEAR_M * frame.lodScale
    if (this.waiting) {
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
      const trackZ = model.trainTrackZ(id)
      /** Every piece on its own place on the line, round the curves too. */
      const put = (fleet: Fleet | undefined, x: number, turned = false, colour?: THREE.Color) => {
        if (!fleet) return
        const line = model.lineAt(x, trackZ)
        fleet.add(x, line.z, turned, colour, line.yaw)
      }
      if (offset > 0) {
        onTrack = rail.tracksZ.indexOf(trackZ)
        const next = model.trainOffset(id, frame.t + 1)
        moving = next !== null && next < offset ? 'in' : 'out'
      }
      const [first, last] = [rail.trainX0 + offset, rail.trainX0 + rail.trainM + offset]
      const { pitchM } = rail.spec
      for (let x = first + pitchM / 2, i = 0; x < last; x += pitchM, i++) {
        const near = isNear(x, trackZ)
        put(near ? f.wagon : f.wagonFar, x, false, this.colours[(i * 5 + id.length) % this.colours.length])
        if (near) put(f.truck, x - pitchM / 2)
        else put(f.shade, x)
      }
      put(f.truck, last)
      put(f.end, first, true)
      put(f.end, last)
      const lamps = this.lamps[shown++]
      if (lamps) {
        lamps.visible = true
        lamps.position.set(first, RAIL_TOP_M, model.lineAt(first, trackZ).z)
      }
      const x = last + this.locoAhead
      if (!isNear(x, trackZ)) put(f.locoFar, x)
      else {
        put(f.body, x)
        put(f.glass, x)
        for (const at of LOCO[this.set].bogieX) put(f.bogie, x + at, at < 0)
      }
    }
    this.light(moving, onTrack)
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
    const { trainX0, trainM } = model.rail
    // the locomotive: the wagons are under their boxes, which are picked themselves
    const { halfM } = LOCO[model.rail.spec.deckSlots.length > 1 ? 'well' : 'flat']
    return { ...model.onTrack(trainX0 + trainM + halfM + offset, model.trainTrackZ(id)), y: 2.3, sx: 2 * halfM, sy: 4.6, sz: 3.4 }
  },
  sceneState: (model, id, t) => ({ status: model.statusAt('train', id, t), offset: model.trainOffset(id, t) }),
  describe: (state) => trainView(state as TrainState),
  createRenderer: (host) => new TrainRenderer(host),
}
