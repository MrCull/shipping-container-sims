/**
 * Wear on the ground where the machines really drive: tyre tracks along the lane graphs, turning arcs at the truck stalls and the turnaround,
 * oil where vehicles stand, repaired asphalt and slot drains. `wearPieces` is a pure function of the graphs; the mesh is
 * one draw call of flat quads just above the paint, near-black with a varying alpha, so it darkens whatever it lies on
 * by day and by night and needs no light or shadow of its own.
 */
import * as THREE from 'three'
import { ascSpanM, QUEUE_PITCH_M, STALL_LENGTH_M, TRUCK_TURN_RADIUS_M, type BlockSpec, type LandCarrierGraph, type LandsideGraph, type LaneGraph, bayZ, LANE_A_M, LANE_B_M, STAND_AT_M, trackPoint, type RailLayout } from '../engine'
import { SHC, STS } from './equipmentDims'
import { surfaceTextures } from './surfaceTextures'
import { pathPoints, roundedPath, type PlanPoint } from './truckPath'

export type WearKind = 'truckTrack' | 'shcTrack' | 'oil' | 'patch' | 'drain'
const KIND_CODE: Record<WearKind, number> = { truckTrack: 0, shcTrack: 1, oil: 2, patch: 3, drain: 4 }

/** A flat piece centred on (x, z), or (with `curve`) one along those points. */
export interface WearPiece {
  kind: WearKind
  x: number
  z: number
  /** Metres along the piece and across it. */
  length: number
  width: number
  alongX: boolean
  /** Darkness, 0 to 1. */
  strength: number
  curve?: (PlanPoint & { yaw: number })[]
}

/** Above the road markings (0.08 at most). */
const WEAR_Y = 0.09
const TRUCK_HALF_TRACK_M = 1
const SHC_HALF_TRACK_M = SHC.width / 2 - SHC.leg / 2

interface GraphLike {
  nodes: Record<string, { x: number; z: number }>
  edges: { from: string; to: string; axis: 'x' | 'z' }[]
}

/** Seeded, so every load of a scenario looks the same. */
function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** The lanes of a graph as straight runs: edges on one line that touch or overlap (also both ways) become one run. */
export function laneRuns(graph: GraphLike): { axis: 'x' | 'z'; at: number; from: number; to: number }[] {
  const lines = new Map<string, { axis: 'x' | 'z'; at: number; spans: [number, number][] }>()
  for (const e of graph.edges) {
    const a = graph.nodes[e.from]
    const b = graph.nodes[e.to]
    const at = e.axis === 'x' ? a.z : a.x
    const [p, q] = e.axis === 'x' ? [a.x, b.x] : [a.z, b.z]
    if (p === q) continue
    const key = `${e.axis}${at}`
    let line = lines.get(key)
    if (!line) lines.set(key, (line = { axis: e.axis, at, spans: [] }))
    line.spans.push([Math.min(p, q), Math.max(p, q)])
  }
  const runs: { axis: 'x' | 'z'; at: number; from: number; to: number }[] = []
  for (const { axis, at, spans } of lines.values()) {
    spans.sort((a, b) => a[0] - b[0])
    let current: { axis: 'x' | 'z'; at: number; from: number; to: number } | null = null
    for (const [from, to] of spans) {
      if (current && from <= current.to + 0.01) current.to = Math.max(current.to, to)
      else runs.push((current = { axis, at, from, to }))
    }
  }
  return runs
}

export interface WearInput {
  graph: LaneGraph
  landside: LandsideGraph | null
  landCarriers?: LandCarrierGraph | null
  /** With rail gantries (#602) the tractors' lanes stand at the tracks' angle. */
  rail?: RailLayout | null
  blocks: BlockSpec[]
  quayLengthM: number
}

/** An edge of the ways between the truck road and the cassettes' stands (`engine/cassetteYard.ts`). */
const ofCassetteYard = (e: { from: string; to: string }): boolean => [e.from, e.to].some((id) => /^ls:(Y|RL)/.test(id))

export function wearPieces({ graph, landside, landCarriers, rail, blocks, quayLengthM }: WearInput): WearPiece[] {
  const random = seeded(17)
  const out: WearPiece[] = []
  const tracks = (g: GraphLike, kind: 'truckTrack' | 'shcTrack', strength: (axis: 'x' | 'z') => number) => {
    const half = kind === 'shcTrack' ? SHC_HALF_TRACK_M : TRUCK_HALF_TRACK_M
    for (const r of laneRuns(g)) {
      const mid = (r.from + r.to) / 2
      const alongX = r.axis === 'x'
      out.push({ kind, x: alongX ? mid : r.at, z: alongX ? r.at : mid, length: r.to - r.from, width: 2 * half + 2.6, alongX, strength: strength(r.axis) })
    }
  }
  /** A few drips around a spot. */
  const oil = (x: number, z: number, count: number, spreadX: number, spreadZ: number) => {
    for (let i = 0; i < count; i++) {
      const size = 0.7 + 1.9 * random() ** 2
      out.push({ kind: 'oil', x: x + (random() - 0.5) * spreadX, z: z + (random() - 0.5) * spreadZ, length: size, width: size, alongX: true, strength: 0.2 + 0.3 * random() })
    }
  }
  if (graph.edges.length > 0) tracks(graph, 'shcTrack', (axis) => (axis === 'x' ? 0.2 : 0.09))
  for (const id of Object.values(graph.parkingNode)) oil(graph.nodes[id].x, graph.nodes[id].z, 3, 7, 3)
  if (landCarriers) {
    tracks({ nodes: landCarriers.nodes, edges: Object.values(landCarriers.out).flat() }, 'shcTrack', (axis) => (axis === 'x' ? 0.12 : 0.07))
    for (const id of Object.values(landCarriers.parkingNode)) oil(landCarriers.nodes[id].x, landCarriers.nodes[id].z, 3, 3, 7)
  }
  for (const p of [...graph.pads, ...(landCarriers?.pads ?? [])]) oil(p.x, p.z, 2, 2.5, 10)
  // slot drains: along the quay behind the cranes, and down the middle of each gap between two blocks (their masts stand in it, so to one side)
  out.push({ kind: 'drain', x: quayLengthM / 2, z: STS.waterRailZ + STS.gauge + 3, length: quayLengthM + 80, width: 0.45, alongX: true, strength: 0.45 })
  const sorted = [...blocks].sort((a, b) => a.x - b.x)
  for (let i = 0; i + 1 < sorted.length; i++) {
    const [a, b] = [sorted[i], sorted[i + 1]]
    if (b.x - a.x < ascSpanM(a.rows) + 6) continue
    const z0 = a.firstBayZ
    const length = bayZ(a, a.bays) - z0
    out.push({ kind: 'drain', x: (a.x + b.x) / 2 + 1.6, z: z0 + length / 2, length, width: 0.4, alongX: false, strength: 0.35 })
  }
  if (!landside) return out

  /** Tracks along the curve trucks drive through `points`. */
  const curved = (points: PlanPoint[], strength: number) => {
    const path = roundedPath(points)
    const curve = pathPoints(path, 3) // soft-edged, so coarser than the road surface
    const mid = path.at(path.length / 2)
    // the curve cuts the corners of the path it is measured along
    const length = curve.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - curve[i - 1].x, p.z - curve[i - 1].z)), 0)
    out.push({ kind: 'truckTrack', x: mid.x, z: mid.z, length, width: 2 * TRUCK_HALF_TRACK_M + 2.6, alongX: true, strength, curve })
  }
  // the access road belongs to the scenery around the terminal: no wear on it; the turnaround and the lane links are curves
  const access = landside.access
  const bent = (e: { zone: string | null }) => /^ls:(loop|LI@|LO@|ST[IO]|TOFF|TON|TB)/.test(e.zone ?? '')
  const { westX, eastX, kioskZ, queueX, queueHeadZ } = landside.gate
  const { dir, stretches } = landside
  const far = stretches[stretches.length - 1]
  const yard = rail?.gantries ?? null
  const LINK_M = 14 * dir // how far along either road a link's curve reaches
  // the outbound road's own tracks start where the turnaround's curve has joined it
  const turnaround = landside.loop.length > 0
  const joinId = turnaround ? landside.out['ls:LP4'][0].to : null
  const nodes = joinId === null ? landside.nodes : { ...landside.nodes, [joinId]: { ...landside.nodes[joinId], x: eastX - LINK_M } }
  tracks({ nodes, edges: landside.edges.filter((e) => e.from !== access?.startNode && !e.zone?.startsWith('ls:SE@') && !bent(e) && !(yard && ofCassetteYard(e))) }, 'truckTrack', () => 0.3)
  for (const s of landside.stalls) {
    // the tractor stands on the road side of the stall
    oil(s.x, s.z + STALL_LENGTH_M / 2 - 2, 3, 1.8, 5)
    // trucks back in from the east and leave to the east: one arc joins the spur to the manoeuvring lane
    const lane = landside.nodes[landside.stallJunction[s.id]]
    curved([{ x: lane.x, z: lane.z - TRUCK_TURN_RADIUS_M }, lane, { x: lane.x + dir * TRUCK_TURN_RADIUS_M, z: lane.z }], 0.2)
  }
  for (const l of landside.lanes) {
    const { roadInZ } = stretches.find((s) => s.laneZ === l.z)!
    curved([{ x: l.inX - LINK_M, z: roadInZ }, { x: l.inX, z: roadInZ }, { x: l.inX, z: l.z }, { x: l.inX + LINK_M, z: l.z }], 0.2)
    curved([{ x: l.outX - LINK_M, z: l.z }, { x: l.outX, z: l.z }, { x: l.outX, z: roadInZ }, { x: l.outX + LINK_M, z: roadInZ }], 0.2)
  }
  if (turnaround) curved([{ x: eastX, z: far.roadInZ }, ...landside.loop, { x: eastX - LINK_M, z: far.roadOutZ }], 0.3)
  // round the steps of the road (#602)
  for (const [i, s] of stretches.slice(1).entries())
    for (const [x, z0, z1] of [[s.inX, stretches[i].roadInZ, s.roadInZ], [s.outX, stretches[i].roadOutZ, s.roadOutZ]]) curved([{ x: x - LINK_M, z: z0 }, { x, z: z0 }, { x, z: z1 }, { x: x + LINK_M, z: z1 }], 0.3)
  if (landside.track && yard) {
    const xs = landside.track.bays.map((b) => b.x)
    for (const inland of [LANE_A_M, LANE_B_M]) curved([trackPoint(yard, Math.min(...xs) - LINK_M, yard.z + inland), trackPoint(yard, Math.max(...xs) + LINK_M, yard.z + inland)], 0.25)
    for (const b of landside.track.bays) {
      const at = trackPoint(yard, b.x, yard.z + STAND_AT_M)
      oil(at.x, at.z, 2, 5, 5)
    }
  } else if (landside.track) {
    const { roadInZ } = landside.gate
    // #600: off the road, onto the tractors' lane and back, and in and out of every bay
    const { laneZ, onX, offX, bays } = landside.track
    curved([{ x: offX - LINK_M, z: roadInZ }, { x: offX, z: roadInZ }, { x: offX, z: laneZ }, { x: offX - LINK_M, z: laneZ }], 0.2)
    curved([{ x: onX + LINK_M, z: laneZ }, { x: onX, z: laneZ }, { x: onX, z: roadInZ }, { x: onX + LINK_M, z: roadInZ }], 0.2)
    for (const b of bays) {
      const [inX, outX] = [landside.nodes[`${b.nodeId}<`].x, landside.nodes[`${b.nodeId}>`].x]
      curved([{ x: inX + LINK_M, z: laneZ }, { x: inX, z: laneZ }, { x: inX, z: b.z }, { x: inX - LINK_M, z: b.z }], 0.15)
      curved([{ x: outX + LINK_M, z: b.z }, { x: outX, z: b.z }, { x: outX, z: laneZ }, { x: outX - LINK_M, z: laneZ }], 0.15)
      oil(b.x - 7, b.z, 3, 5, 1.8)
    }
  }
  if (landside.exitRoad) {
    // each out lane joins the exit road round a corner; the last one's tracks go all the way
    const { z, toX, endZ } = landside.exitRoad
    const last = landside.outLanes[landside.outLanes.length - 1]
    for (const l of landside.outLanes) {
      const from = { x: l.x, z: landside.gate.entryZ }
      curved(l === last ? [from, { x: l.x, z }, { x: toX, z }, { x: toX, z: endZ }] : [from, { x: l.x, z }, { x: l.x + LINK_M, z }], 0.3)
    }
  }
  for (const h of landside.holding) oil(h.x, h.z + 4, 3, 1.8, 5)
  for (const l of [...landside.inLanes, ...landside.outLanes]) oil(l.x, kioskZ + (l.direction === 'in' ? 3 : -3), 3, 1.6, 8)
  for (let i = 0; i < 6; i++) oil(queueX, queueHeadZ + i * QUEUE_PITCH_M, 2, 1.8, 6)
  // repairs: a rectangle of newer, darker asphalt every so often, inside one lane
  stretches.forEach((s, i) => {
    const [nearX, farX] = [i === 0 ? westX : s.inX, stretches[i + 1]?.inX ?? eastX]
    const [x0, x1] = [Math.min(nearX, farX), Math.max(nearX, farX)]
    for (const z of new Set([s.roadInZ, s.roadOutZ])) {
      for (let x = x0 + 30 * random(); x < x1 - 12; x += 25 + 70 * random()) {
        const length = 2 + 5 * random()
        out.push({ kind: 'patch', x: x + length / 2, z: z + (random() < 0.5 ? -1 : 1) * 1.7, length, width: 1.4 + 1.2 * random(), alongX: true, strength: 0.1 + 0.1 * random() })
      }
    }
  })
  return out
}

const SHADER_HEAD = /* glsl */ `
varying vec3 vWearGround;
varying vec2 vWearAt;
varying vec4 vWearOf;
uniform sampler2D groundNoise;
// alpha of the wear: vWearAt = metres across (0 in the middle) and along; vWearOf = kind, strength, length, width
float wearAlpha() {
  float across = vWearAt.x;
  float along = vWearAt.y;
  float kind = vWearOf.x;
  float size = vWearOf.z;
  float fine = texture2D(groundNoise, vWearGround.xz / 5.3).r;
  float broad = texture2D(groundNoise, vWearGround.zx / 61.0).r;
  float pixel = max(fwidth(across), 0.02);
  if (kind < 1.5) {
    float halfTrack = kind < 0.5 ? ${TRUCK_HALF_TRACK_M.toFixed(2)} : ${SHC_HALF_TRACK_M.toFixed(2)};
    float side = abs(across + (broad - 0.5) * 0.9);
    float tyre = 1.0 - smoothstep(0.16, 0.42 + pixel, abs(side - halfTrack));
    float film = 1.0 - smoothstep(halfTrack - 0.2, halfTrack + 1.1, side);
    float ends = smoothstep(0.0, 4.0, min(along, size - along));
    return ends * (tyre * (0.35 + 0.9 * fine) + 0.4 * film * (0.3 + broad)) * smoothstep(0.15, 0.6, broad + 0.25);
  }
  if (kind < 2.5) {
    float r = length(vec2(across, along - 0.5 * size)) / (0.5 * size);
    return 1.0 - smoothstep(0.25, 0.95, r + (fine - 0.5) * 1.1);
  }
  float edge = min(0.5 * vWearOf.w - abs(across), min(along, size - along));
  if (kind < 3.5) return (0.75 + 0.4 * fine) + 0.9 * (1.0 - smoothstep(0.05, 0.12 + pixel, edge));
  float slotPixel = fwidth(along * 4.0);
  float slots = mix(step(0.45, fract(along * 4.0)), 0.55, smoothstep(0.3, 0.8, slotPixel));
  return 0.5 + 0.8 * slots;
}`

/** The material: unlit near-black with the alpha of `wearAlpha`, so it darkens the lit ground below by the same share at any hour. */
export function createWearMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: '#0b0a09', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.groundNoise = { value: surfaceTextures().noise }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 wearAt;\nattribute vec4 wearOf;\nvarying vec3 vWearGround;\nvarying vec2 vWearAt;\nvarying vec4 vWearOf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWearGround = (modelMatrix * vec4(position, 1.0)).xyz;\nvWearAt = wearAt;\nvWearOf = wearOf;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${SHADER_HEAD}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a = clamp(vWearOf.y * wearAlpha(), 0.0, 0.85);')
  }
  material.customProgramCacheKey = () => 'ground-wear'
  return material
}

/** Every piece as quads in one geometry (a curve is a strip of them). */
export function wearGeometry(pieces: readonly WearPiece[]): THREE.BufferGeometry {
  const position: number[] = []
  const at: number[] = []
  const of: number[] = []
  const index: number[] = []
  const vertex = (p: WearPiece, x: number, z: number, across: number, along: number) => {
    position.push(x, WEAR_Y, z)
    at.push(across, along)
    of.push(KIND_CODE[p.kind], p.strength, p.length, p.width)
  }
  for (const p of pieces) {
    const steps = p.curve ? p.curve.length - 1 : 1
    const first = position.length / 3
    let along = 0
    for (let i = 0; i <= steps; i++) {
      if (i > 0) along += p.curve ? Math.hypot(p.curve[i].x - p.curve[i - 1].x, p.curve[i].z - p.curve[i - 1].z) : p.length
      for (const side of [-1, 1]) {
        const across = (side * p.width) / 2
        if (p.curve) {
          const c = p.curve[i]
          vertex(p, c.x + Math.sin(c.yaw) * across, c.z + Math.cos(c.yaw) * across, across, along)
        } else if (p.alongX) vertex(p, p.x - p.length / 2 + along, p.z + across, across, along)
        else vertex(p, p.x + across, p.z - p.length / 2 + along, across, along)
      }
    }
    for (let i = 0; i < steps; i++) {
      const a = first + i * 2
      index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('wearAt', new THREE.Float32BufferAttribute(at, 2))
  geometry.setAttribute('wearOf', new THREE.Float32BufferAttribute(of, 4))
  geometry.setIndex(index)
  return geometry
}

/** The wear of a scenario as one mesh; the caller disposes its geometry and material. */
export function buildGroundWear(input: WearInput): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const material = createWearMaterial()
  material.side = THREE.DoubleSide // pieces along x and along z wind opposite ways
  const mesh = new THREE.Mesh(wearGeometry(wearPieces(input)), material)
  mesh.name = 'groundWear'
  return mesh
}
