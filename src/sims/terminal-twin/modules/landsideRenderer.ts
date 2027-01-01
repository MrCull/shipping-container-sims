/**
 * Landside scene (TT-13): the truck roads, the gate complex (lanes, kiosks, canopy, barriers, the unused
 * out-of-gauge lane), the transfer stalls and the trucks. Procedural low-poly. The phase 2 gate modules (TT-28,
 * `infrastructureRenderer.ts`) replace the gate furniture: the procedural gate stays in `gatePlaceholder` until they
 * have loaded (`useGateModels`); the road asphalt, queue approach and stall spurs stay procedural. Trucks use the phase 2 GLBs (TT-26: `truckAssets.ts`, LOD switching, articulation) once they have
 * loaded; until then (and if loading fails) a truck is a handful of merged procedural meshes (skeletal chassis, tractor,
 * cab, glass, wheels). The box on the chassis is drawn by the ContainerInstancer. Nothing here is reactive.
 */
import * as THREE from 'three'
import { withGroundDetail } from './groundDetail'
import { cassetteYardGround } from './cassetteYardGround'
import { GROUND_ROTATION_X, StaticBatch } from './staticBatch'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isCassetteId, isCassetteTractorId, ROAD_HALF_WIDTH_M, roadLine, TRUCK_DECK_M, TRUCK_FRONT_M, TRUCK_TURN_RADIUS_M } from '../engine'
import { TRUCK, TRUCK_BAY } from './equipmentDims'
import { LevelCrossingView } from './levelCrossing'
import type { SceneModel } from './sceneModel'
import { NUMBER_M, shelterAt, shelterParts, stencilNumber } from './truckPlaceSigns'
import { TruckRig, type TruckModels, type TruckRigState } from './truckAssets'
import { pathPoints, roundedPath, type PlanPoint } from './truckPath'
import { offerHeroEquipmentAtLod0, type HeroOfferSink } from './heroEquipmentMount'

/** Asphalt behind the middle of a tractor's bay (m): from there on the ground is the reach stackers'. */
export const TRACTOR_BAY_PAVED_M = 2.4

export interface LandsideStats {
  /** Trucks drawn at the last update. */
  trucks: number
  /** Trucks standing in the gate queue (status queued). */
  queued: number
  /** Holding positions drawn (TT-R16; zero without `config.landside.holding`). */
  holdingPositions: number
  /** Trucks standing in a holding position at the last update. */
  holding: number
  /** Trucks drawn from the GLB models per LOD (zero until they load). */
  lods: { lod0: number; lod1: number; lod2: number }
  assets: 'placeholder' | 'loaded'
}

/** [A] Cab colours (haulier fleets). */
const CAB_COLOURS = ['#c0392b', '#2471a3', '#f4f4f4', '#d4ac0d', '#1e8449', '#5d6d7e']

interface TruckMeshes {
  group: THREE.Group
  front?: THREE.Mesh
  /** Set when the GLB model draws this truck (the procedural group is then unused). */
  rig?: TruckRig
}

/** A flat strip `width` wide along the curve trucks drive through `points`, facing up. */
function ribbon(points: PlanPoint[], width: number): THREE.BufferGeometry {
  const line = pathPoints(roundedPath(points))
  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  line.forEach((p, i) => {
    for (const side of [-0.5, 0.5]) {
      position.push(p.x + Math.sin(p.yaw) * width * side, 0, p.z + Math.cos(p.yaw) * width * side)
      normal.push(0, 1, 0)
      uv.push(i, side + 0.5)
    }
    const a = 2 * i
    if (i > 0) index.push(a - 2, a - 1, a, a, a - 1, a + 1)
  })
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    .setIndex(index)
}

export class LandsideScene {
  readonly group = new THREE.Group()
  private disposables: { dispose(): void }[] = []
  private trucks = new Map<string, TruckMeshes>()
  private cabMats: THREE.MeshStandardMaterial[]
  private bodyGeo: THREE.BufferGeometry
  private cabGeo: THREE.BufferGeometry
  private glassGeo: THREE.BufferGeometry
  private wheelGeo: THREE.BufferGeometry
  private frontGeo: THREE.BufferGeometry
  private crossing: LevelCrossingView | null = null
  private darkMat: THREE.MeshStandardMaterial
  private glassMat: THREE.MeshStandardMaterial
  private wheelMat: THREE.MeshStandardMaterial
  private current: LandsideStats = { trucks: 0, queued: 0, holdingPositions: 0, holding: 0, lods: { lod0: 0, lod1: 0, lod2: 0 }, assets: 'placeholder' }
  private models: TruckModels | null = null
  /** Procedural gate furniture (lane lines, islands, kiosks, canopy, barriers, office, OOG lane); hidden once the phase 2 gate models draw. */
  readonly gatePlaceholder = new THREE.Group()

  constructor(private model: SceneModel) {
    this.group.name = 'landside'
    this.gatePlaceholder.name = 'gate-placeholder'
    this.group.add(this.gatePlaceholder)
    this.darkMat = this.track(new THREE.MeshStandardMaterial({ color: '#30353c', roughness: 0.7, metalness: 0.3 }))
    this.glassMat = this.track(new THREE.MeshStandardMaterial({ color: '#7fb3d5', roughness: 0.2, metalness: 0.4 }))
    this.wheelMat = this.track(new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.9 }))
    this.cabMats = CAB_COLOURS.map((c) => this.track(new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.2 })))
    this.bodyGeo = this.track(this.buildBody())
    this.cabGeo = this.track(this.box(TRUCK.cabX1 - TRUCK.cabX0, TRUCK.cabHeight, TRUCK.width, (TRUCK.cabX0 + TRUCK.cabX1) / 2, 1.2 + TRUCK.cabHeight / 2, 0))
    this.glassGeo = this.track(this.box(0.08, 1.2, TRUCK.width - 0.3, TRUCK.cabX1 + 0.02, 3.1, 0))
    this.wheelGeo = this.track(this.buildWheels(false))
    this.frontGeo = this.track(this.buildWheels(true))
    if (model.landside) this.buildStatic()
  }

  private track<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing)
    return thing
  }

  private box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
    return new THREE.BoxGeometry(w, h, d).translate(x, y, z)
  }

  /** Skeletal chassis (two longitudinal beams, cross members, twist-lock pins, landing legs) plus the tractor frame, fifth wheel and bumper. */
  private buildBody(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    const y = TRUCK_DECK_M - 0.25
    const len = TRUCK.couplingX + 0.4 - TRUCK.rearX
    const mid = (TRUCK.couplingX + 0.4 + TRUCK.rearX) / 2
    for (const z of [-0.9, 0.9]) parts.push(this.box(len, 0.32, 0.22, mid, y, z))
    for (let x = TRUCK.rearX + 0.3; x < TRUCK.couplingX; x += 1.5) parts.push(this.box(0.18, 0.2, 2.2, x, y, 0))
    for (const x of [TRUCK.rearX + 0.5, -2.9 + 0.0, 2.9, 5.5])
      for (const z of [-1.0, 1.0]) parts.push(this.box(0.25, 0.14, 0.25, x, TRUCK_DECK_M + 0.07, z)) // twist-lock pins
    parts.push(this.box(0.2, 0.6, 0.2, 3.8, 0.75, -0.9), this.box(0.2, 0.6, 0.2, 3.8, 0.75, 0.9)) // landing legs
    parts.push(this.box(TRUCK.frontX - TRUCK.couplingX + 0.4, 0.4, 1.1, (TRUCK.frontX + TRUCK.couplingX - 0.4) / 2, 1.0, 0)) // tractor frame
    parts.push(this.box(1.6, 0.25, 2.0, TRUCK.couplingX, 1.3, 0)) // fifth wheel
    parts.push(this.box(0.3, 0.5, TRUCK.width, TRUCK.frontX, 0.8, 0)) // bumper
    return mergeGeometries(parts) as THREE.BufferGeometry
  }

  /** Wheels (axis along Z): the front steering pair, or the six trailer and four drive wheels. */
  private buildWheels(front: boolean): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    const wheel = (x: number, z: number) =>
      parts.push(new THREE.CylinderGeometry(TRUCK.wheelRadius, TRUCK.wheelRadius, 0.32, 12).rotateX(Math.PI / 2).translate(x, TRUCK.wheelRadius, z))
    if (front) for (const z of [-1.05, 1.05]) wheel(0, z)
    else {
      for (const x of [-4.6, -3.3, -2.0, 4.6, 5.9]) for (const z of [-1.05, 1.05]) wheel(x, z)
    }
    return mergeGeometries(parts) as THREE.BufferGeometry
  }

  private static readonly FRONT_AXLE_X = 9.6

  /** The phase 2 gate modules draw the gate: hide the procedural gate furniture. */
  useGateModels(): void {
    this.gatePlaceholder.visible = false
  }

  /** The GLB models have loaded: trucks are drawn from them from the next update on. */
  setTruckModels(models: TruckModels): void {
    this.models = models
    for (const meshes of this.trucks.values()) this.group.remove(meshes.group)
    this.trucks.clear() // rebuilt on the next update
  }

  private makeTruck(id: string): TruckMeshes {
    if (this.models) {
      const rig = new TruckRig(this.models, id)
      this.group.add(rig.root)
      return { group: rig.root, rig }
    }
    const group = new THREE.Group()
    group.name = id
    const n = Number(id.slice(1)) || 0
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true) => {
      const m = new THREE.Mesh(geo, mat)
      m.castShadow = shadow
      group.add(m)
      return m
    }
    put(this.bodyGeo, this.darkMat)
    put(this.cabGeo, this.cabMats[n % this.cabMats.length])
    put(this.glassGeo, this.glassMat, false)
    put(this.wheelGeo, this.wheelMat)
    const front = put(this.frontGeo, this.wheelMat)
    front.position.x = LandsideScene.FRONT_AXLE_X
    this.group.add(group)
    return { group, front }
  }

  /** Road surfaces, spurs, lane markings, kiosks, canopy, barriers and the out-of-gauge lane. */
  private buildStatic(): void {
    const g = this.model.landside
    if (!g) return
    const asphalt = this.track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.95 }), 'asphalt'))
    const line = this.track(new THREE.MeshBasicMaterial({ color: '#e8e8e8' }))
    const yellow = this.track(new THREE.MeshStandardMaterial({ color: '#f2c94c', roughness: 0.8 }))
    // static scenery is merged per material (StaticBatch): a handful of draw calls instead of hundreds
    const batch = new StaticBatch()
    const gate = new StaticBatch() // gate furniture: separate so the phase 2 gate models can hide it
    const plane = (w: number, d: number, x: number, z: number, mat: THREE.Material, y: number, shadow = false, into: StaticBatch = batch) => {
      const geo = new THREE.PlaneGeometry(w, d)
      into.add(geo, mat, { x, y, z }, { rotationX: GROUND_ROTATION_X, receiveShadow: shadow })
      geo.dispose()
    }
    const slab = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, into: StaticBatch = batch) => {
      const geo = new THREE.BoxGeometry(w, h, d)
      into.add(geo, mat, { x, y, z }, { castShadow: true })
      geo.dispose()
    }
    /** Asphalt along the curve trucks drive through `points`, with its centre line. */
    const road = (points: PlanPoint[], centreLine = true) => {
      for (const [width, mat, y] of [[w, asphalt, 0.05], [0.15, line, 0.06]] as const) {
        if (mat === line && !centreLine) continue
        const geo = ribbon(points, width)
        batch.add(geo, mat, { x: 0, y, z: 0 }, { receiveShadow: mat === asphalt })
        geo.dispose()
      }
    }
    const { roadInZ, roadOutZ, eastX, westX, kioskZ, entryZ } = g.gate
    const { dir } = g
    const far = g.stretches[g.stretches.length - 1]
    const w = 2 * ROAD_HALF_WIDTH_M
    /** A flat strip between two X, whichever way round. */
    const strip = (xa: number, xb: number, d: number, z: number, mat: THREE.Material, y: number, shadow = false) => plane(Math.abs(xb - xa), d, (xa + xb) / 2, z, mat, y, shadow)
    /** A truck road along its corners: straight strips, with a curve round each step (#602). */
    const alongRoad = (corners: PlanPoint[]) => {
      const last = corners.length - 1
      for (let i = 0; i < last; i += 2) {
        const [a, b] = [corners[i], corners[i + 1]]
        const start = i === 0 ? a.x : a.x + dir * TRUCK_TURN_RADIUS_M
        const end = i + 1 === last ? b.x : b.x - dir * TRUCK_TURN_RADIUS_M
        strip(start - (i === 0 ? (dir * w) / 2 : 0), end, w, a.z, asphalt, 0.05, true)
        strip(start, end, 0.15, a.z, line, 0.06)
        if (i + 1 < last) road([{ x: end, z: b.z }, b, corners[i + 2], { x: corners[i + 2].x + dir * TRUCK_TURN_RADIUS_M, z: corners[i + 2].z }])
      }
    }
    // inbound (eastbound) and outbound (westbound) roads and the turnaround at their end
    const inX0 = g.inLanes[0].x
    alongRoad(roadLine(g, 'in', inX0))
    const outX0 = g.outLanes[0].x
    // beside the gate (#577) trucks drive straight over to the outbound road; else they ease onto it round the turnaround, as far as this
    const beside = g.loop.length === 0 && !g.farExit
    const joinX = beside ? eastX : eastX - 14 * dir
    if (!g.farExit) alongRoad(roadLine(g, 'out', outX0, joinX))
    if (g.loop.length > 0) road([{ x: eastX, z: far.roadInZ }, ...g.loop, { x: joinX, z: far.roadOutZ }])
    // the turn off the road into the first out lane cuts the corner beside the gate pavement
    const firstOut = g.farExit ? outX0 : g.outLanes[g.outLanes.length - 1].x
    road([{ x: firstOut + dir * (g.farExit ? -14 : 14), z: roadOutZ }, { x: firstOut, z: roadOutZ }, { x: firstOut, z: roadOutZ + 14 }], false)
    // access road (#146): from the south end along the Isla Verde carriageway, then right into the terminal road at the gate
    if (g.access) {
      const { z: az, fromX } = g.access
      const gx = g.gate.queueX
      const roadEnd = entryZ + 8 + 70 // where the gate approach pavement ends
      road([{ x: fromX, z: az }, { x: gx, z: az }, { x: gx, z: roadEnd }], false)
      // trucks keep to this half of it: the line between the two is on their left (#614)
      strip(fromX, gx - dir * TRUCK_TURN_RADIUS_M, 0.15, az + w / 2, line, 0.06)
    }
    // the manoeuvring lanes, off the road: one apron from the bays to the road, and an edge line that opens where trucks turn on and off
    const apron = (x0: number, x1: number, z0: number, z1 = roadInZ - w / 2) => plane(x1 - x0, z1 - z0, (x0 + x1) / 2, (z0 + z1) / 2, asphalt, 0.05, true)
    for (const stretch of g.stretches) {
      const lanes = g.lanes.filter((l) => l.z === stretch.laneZ)
      const roadEdgeZ = stretch.roadInZ - w / 2
      const ends = lanes.flatMap((l) => [l.inX, l.outX]).sort((p, q) => p - q)
      const laneX0 = ends[0]
      const laneX1 = ends[ends.length - 1]
      const ids = new Set(lanes.map((l) => l.blockId))
      const truckEndZ = Math.max(...g.stalls.filter((s) => ids.has(s.blockId)).map((s) => s.z)) + TRUCK_BAY.frontM
      apron(laneX0 - 14, laneX1 + 14, truckEndZ, roadEdgeZ)
      // in front of a shorter block the paving runs on to its own places
      for (const l of lanes) {
        const own = g.stalls.filter((s) => s.blockId === l.blockId)
        const z = own[0].z + TRUCK_BAY.frontM
        const xs = own.map((s) => s.x)
        if (z < truckEndZ - 0.1) apron(Math.min(...xs) - 6, Math.max(...xs) + 6, z, truckEndZ)
      }
      if (beside) apron(laneX0 - 14, laneX1 + 14, roadInZ + w / 2, roadOutZ - w / 2)
      let edgeFrom = laneX0 - 14
      for (const x of beside ? [] : [...ends, Infinity]) {
        const to = Math.min(x - 8, laneX1 + 14)
        if (to > edgeFrom) plane(to - edgeFrom, 0.15, (edgeFrom + to) / 2, roadEdgeZ, line, 0.06)
        edgeFrom = Math.max(edgeFrom, x + 8)
      }
    }
    for (const l of g.lanes) strip(l.inX, l.outX, 0.15, l.z, line, 0.06)
    // stall spurs, each with a bay long enough for the whole truck
    const bayL = TRUCK_BAY.rearM + TRUCK_BAY.frontM
    const bayDz = (TRUCK_BAY.frontM - TRUCK_BAY.rearM) / 2
    for (const s of g.stalls) {
      plane(3.6, TRUCK_BAY.frontM, s.x, s.z + TRUCK_BAY.frontM / 2, asphalt, 0.05, true)
      plane(3.6, bayL, s.x, s.z + bayDz, yellow, 0.07)
      plane(3.2, bayL - 0.5, s.x, s.z + bayDz, asphalt, 0.075)
    }
    if (beside) {
      // #577: every place has its number in front of the cab and a shelter where the driver stands while the shuttle is over the trailer
      const steel = this.track(new THREE.MeshStandardMaterial({ color: '#4a4f54', roughness: 0.55, metalness: 0.3 }))
      const pane = this.track(new THREE.MeshStandardMaterial({ color: '#9fb9c4', roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.32, depthWrite: false }))
      g.stalls.forEach((s, i) => {
        for (const p of stencilNumber(i + 1, NUMBER_M)) plane(p.w, p.d, s.x + p.x, s.z + TRUCK_BAY.frontM + 1.6 + p.z, yellow, 0.08)
        const { x, z } = shelterAt(s)
        for (const p of shelterParts(i + 1)) slab(p.w, p.h, p.d, x + p.x, p.y, z + p.z, { steel, pane, yellow, line }[p.of])
      })
    }
    if (this.model.rail?.gantries) {
      const steel = this.track(new THREE.MeshStandardMaterial({ color: '#8b8f92', roughness: 0.35, metalness: 0.8 }))
      const concrete = this.track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#8f8e88', roughness: 0.95 }), 'asphalt'))
      const paint = { paving: [asphalt, 0.045], concrete: [concrete, 0.055], line: [line, 0.07], yellow: [yellow, 0.07], steel: [steel, 0.08] } as const
      for (const p of cassetteYardGround(g, this.model.rail)) {
        const geo = new THREE.PlaneGeometry(p.w, p.d).rotateX(GROUND_ROTATION_X).rotateY(p.yaw)
        const [mat, y] = paint[p.kind]
        batch.add(geo, mat, { x: p.x, y, z: p.z }, { receiveShadow: p.kind === 'paving' || p.kind === 'concrete' })
        geo.dispose()
      }
    } else if (g.track) {
      // #600: the tractors' lane beside the track, off the road behind the last block and on again before the first, and a bay each
      const { laneZ, onX, offX, bays } = g.track
      road([{ x: offX - 14, z: roadInZ }, { x: offX, z: roadInZ }, { x: offX, z: laneZ }, { x: onX, z: laneZ }, { x: onX, z: roadInZ }, { x: onX + 14, z: roadInZ }])
      const [first, last] = [bays[0], bays[bays.length - 1]]
      apron(first.x - 24, last.x + 24, laneZ + w / 2 - 0.3, first.z + TRACTOR_BAY_PAVED_M)
      for (const b of bays) {
        // the trailer's tail is to the east; the cab stands where its lane runs on
        const x = b.x - bayDz
        plane(bayL, 3.6, x, b.z, yellow, 0.07)
        plane(bayL - 0.5, 3.2, x, b.z, asphalt, 0.075)
        for (const p of stencilNumber(b.index + 1, NUMBER_M)) plane(p.w, p.d, x + bayL / 2 + 1.6 + p.x, b.z + p.z, yellow, 0.08)
      }
    }
    if (this.model.crossing) {
      this.crossing = new LevelCrossingView(this.model.crossing, g.outLanes.map((l) => l.x), (thing) => this.track(thing))
      this.group.add(this.crossing.group)
    }
    // holding positions (TT-R16): a spur off the inbound road with a blue-edged bay at its end, well clear of the roads
    const blue = this.track(new THREE.MeshStandardMaterial({ color: '#2e86c1', roughness: 0.8 }))
    const holdingXs = g.holding.map((h) => h.x)
    // room to back out to the west and swing in from it
    if (g.holding.length > 0) apron(Math.min(...holdingXs) - 14, Math.max(...holdingXs) + 14, g.holding[0].z + TRUCK_BAY.frontM)
    for (const h of g.holding) {
      plane(3.6, TRUCK_BAY.frontM, h.x, h.z + TRUCK_BAY.frontM / 2, asphalt, 0.05, true)
      plane(3.6, bayL, h.x, h.z + bayDz, blue, 0.07)
      plane(3.2, bayL - 0.5, h.x, h.z + bayDz, asphalt, 0.075)
      plane(2.4, 0.5, h.x, h.z + TRUCK_BAY.frontM - 0.75, blue, 0.08) // stop bar at the end of the bay
    }
    // gate: lane pavement from the roads to the queue, lane lines, kiosks and a canopy over the kiosk row
    const laneW = 3.6 // placeholder lane pitch (the engine pitch is GATE_LANE_W_M plus islands; the placeholder is only an approximation)
    const depth = entryZ + 8 - roadInZ
    const inXs = g.inLanes.map((l) => l.x)
    plane(Math.max(...inXs) - Math.min(...inXs) + 4.7, 70, g.gate.queueX, entryZ + 8 + 35, asphalt, 0.05, true) // approach (the queue)
    const red = this.track(new THREE.MeshStandardMaterial({ color: '#b03a2e', roughness: 0.8 }))
    const hatch = this.track(new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.8 }))
    const concrete = this.track(new THREE.MeshStandardMaterial({ color: '#c9c9c4', roughness: 0.9 }))
    const glass = this.track(new THREE.MeshStandardMaterial({ color: '#7fb3d5', roughness: 0.2, metalness: 0.4 }))
    const arm = this.track(new THREE.MeshStandardMaterial({ color: '#d35400', roughness: 0.6 }))
    const addGate = (all: { x: number; direction: 'in' | 'out' }[], oogX: number | null) => {
      const lanes = [...all].sort((p, q) => p.x - q.x)
      const x0 = Math.min(...lanes.map((l) => l.x), oogX ?? Infinity) - 3 // 3 m: the end islands of the phase 2 gate sit on this pavement
      const x1 = Math.max(...lanes.map((l) => l.x), oogX ?? -Infinity) + 3
      plane(x1 - x0, depth, (x0 + x1) / 2, roadInZ + depth / 2, asphalt, 0.05, true)
      const edges = [...lanes.map((l) => l.x - laneW / 2), x1]
      if (oogX !== null) edges.push(oogX - laneW / 2, oogX + laneW / 2)
      for (const x of new Set(edges)) plane(0.12, depth, x, roadInZ + depth / 2, line, 0.06, false, gate)
      if (oogX !== null) {
        plane(laneW - 0.4, depth, oogX, roadInZ + depth / 2, red, 0.065, false, gate) // out-of-gauge lane: drawn, never routed
        for (let z = roadOutZ + 2; z < entryZ + 6; z += 4) plane(laneW - 0.4, 1, oogX, z, hatch, 0.07, false, gate)
        slab(laneW - 0.6, 1.1, 0.25, oogX, 0.6, kioskZ - 3.5, red, gate) // closed barrier
      }
      for (let i = 0; i + 1 < lanes.length; i++) {
        const x = (lanes[i].x + lanes[i + 1].x) / 2
        if (lanes[i].direction !== lanes[i + 1].direction || (oogX !== null && Math.abs(x - oogX) < laneW)) continue
        slab(1.6, 0.3, 4.5, x, 0.15, kioskZ, concrete, gate) // island
        slab(1.4, 2.6, 3.4, x, 1.6, kioskZ, concrete, gate) // kiosk
        slab(1.46, 0.9, 2.4, x, 2.0, kioskZ, glass, gate)
      }
      for (const l of lanes) slab(laneW - 0.6, 0.15, 0.15, l.x, 1.2, kioskZ - 2.6, arm, gate) // barrier arms
      slab(x1 - x0 + 2, 0.5, 12, (x0 + x1) / 2, 6, kioskZ, concrete, gate) // canopy
      for (const x of [x0 - 1, x1 + 1]) for (const dz of [-5, 5]) slab(0.5, 6, 0.5, x, 3, kioskZ + dz, concrete, gate)
    }
    if (g.farExit) {
      // #601: the way in and the way out are gates of their own; the lanes of the second one run on behind it
      addGate(g.inLanes, g.oogX)
      addGate(g.outLanes, null)
      const from = entryZ + 8
      const to = g.exitRoad ? g.exitRoad.z + w / 2 : g.nodes[g.outLanes[0].endNode].z + TRUCK_FRONT_M
      const xs = g.outLanes.map((l) => l.x)
      if (g.exitRoad) {
        const { z, toX, endZ } = g.exitRoad
        const last = xs[xs.length - 1]
        road([{ x: last, z: z - 14 }, { x: last, z }, { x: last + 14 * dir, z }], false)
        road([{ x: last, z }, { x: toX, z }, { x: toX, z: endZ + TRUCK_FRONT_M }])
      }
      plane(Math.max(...xs) - Math.min(...xs) + 4.7, to - from, (Math.min(...xs) + Math.max(...xs)) / 2, (from + to) / 2, asphalt, 0.05, true)
      for (let i = 1; i < xs.length; i++) plane(0.12, to - from, (xs[i - 1] + xs[i]) / 2, (from + to) / 2, line, 0.06)
    } else addGate([...g.inLanes, ...g.outLanes], g.oogX)
    slab(14, 4, 8, westX - 14 * dir, 2, kioskZ + 6, concrete, gate) // gatehouse office
    slab(14.2, 1, 0.1, westX - 14 * dir, 2.6, kioskZ + 1.95, glass, gate)
    for (const m of batch.build((x) => this.track(x))) this.group.add(m)
    for (const m of gate.build((x) => this.track(x))) this.gatePlaceholder.add(m)
  }

  /** Poses the trucks for time `t`; each GLB truck drawn at LOD0 is offered to `hero` (the kind's frame) for the hero truck (#276). */
  update(t: number, cameraPosition: THREE.Vector3, hero?: HeroOfferSink): void {
    const model = this.model
    this.crossing?.update(t, model.crossingClosed(t))
    let drawn = 0
    let queued = 0
    let holding = 0
    const lods = { lod0: 0, lod1: 0, lod2: 0 }
    const seen = new Set<string>()
    for (const id of model.truckIds) {
      if (isCassetteId(id) || isCassetteTractorId(id)) continue // `cassetteFleet.ts`
      const pose = model.truckPose(id, t)
      let meshes = this.trucks.get(id)
      if (!meshes) {
        meshes = this.makeTruck(id)
        this.trucks.set(id, meshes)
      }
      seen.add(id)
      meshes.group.visible = pose.visible
      if (!pose.visible) continue
      drawn++
      const status = model.statusAt('truck', id, t)
      if (status === 'queued') queued++
      else if (status === 'holding') holding++
      if (meshes.rig) {
        meshes.rig.pose(pose)
        const lod = meshes.rig.chooseLod(Math.hypot(pose.x - cameraPosition.x, cameraPosition.y, pose.z - cameraPosition.z))
        lods[`lod${lod}` as keyof typeof lods]++
        if (hero) offerHeroEquipmentAtLod0(hero, id, meshes.rig.heroKind, lod, meshes.rig.heroMount)
        continue
      }
      meshes.group.position.set(pose.x, pose.y ?? 0, pose.z)
      meshes.group.rotation.y = pose.yaw
      if (meshes.front) meshes.front.rotation.y = pose.steerRad
    }
    for (const [id, meshes] of this.trucks)
      if (!seen.has(id)) {
        this.group.remove(meshes.group)
        this.trucks.delete(id)
      }
    this.current = { trucks: drawn, queued, holdingPositions: this.model.landside?.holding.length ?? 0, holding, lods, assets: this.models ? 'loaded' : 'placeholder' }
  }

  /** Rig state per truck drawn from the GLB models at the last update (empty until they have loaded). */
  rigStates(): Record<string, TruckRigState> {
    const out: Record<string, TruckRigState> = {}
    for (const [id, m] of this.trucks) if (m.rig && m.group.visible) out[id] = { ...m.rig.rigState }
    return out
  }

  stats(): LandsideStats {
    return { ...this.current }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose()
    this.disposables = []
  }
}
