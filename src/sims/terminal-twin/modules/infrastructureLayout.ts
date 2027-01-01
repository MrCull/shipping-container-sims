/**
 * Where the phase 2 infrastructure models go (TT-28): a pure function of the scenario, so it is testable without
 * WebGL. The renderer turns each placement into one instance of a shared InstancedMesh per geometry key.
 *
 * Scene axes: quay along +x, water towards -z, up +y. Gate modules face +Z (the direction a truck drives):
 * inbound and out-of-gauge lanes are yawed pi (trucks drive -Z), outbound lanes are not.
 */
import { apronLayout, ascSpanM, GATE_ISLAND_W_M, GATE_LANE_W_M, GATE_OOG_LANE_W_M, LANE_A_M, railEndZ, railLayoutOf, railStartZ, stacksEndZ, trackPoint, transferStallLayout, type BlockSpec, type LandsideGraph, type RailLayout } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { ASC, STS } from './equipmentDims'
import type { InfraKey } from './infrastructureAssets'

export interface InfraPlacement {
  key: InfraKey
  x: number
  y: number
  z: number
  /** Rotation about +Y (rad). */
  yaw: number
  /** Stretch along the model's X (the last segment of a run). */
  scaleX: number
}

/** The slice of the scene model the layout needs. */
export interface InfraLayoutInput {
  config: ScenarioConfig
  landside: LandsideGraph | null
  pads: readonly { x: number; z: number }[]
  /** Trucks are served at the block ends (default); false = in a handover area beside the gate (#577), so the blocks have no truck bays. */
  truckBays?: boolean
  blocks: BlockSpec[]
}

/** Sizes of the repeated modules (m). Mirrors the sidecars (the sidecars are checked against these in tests). */
export const SEGMENT_M = 10
export const FENCE_SEGMENT_M = 5
export const MAX_MASTS = 400
/** Spacing of bollards, fenders and masts along the quay (m). */
export const BOLLARD_PITCH_M = 25
export const FENDER_PITCH_M = 15
export const MAST_PITCH_M = 90

/** Z of the landside (second) STS rail. */
export const LAND_RAIL_Z = STS.waterRailZ + STS.gauge

const place = (key: InfraKey, x: number, z: number, yaw = 0, y = 0, scaleX = 1): InfraPlacement => ({ key, x, y, z, yaw, scaleX })

/** Segments of an instanced run along X from `x0` to `x1`; the last is stretched to end exactly at `x1`. */
function runAlongX(key: InfraKey, x0: number, x1: number, z: number, segment: number): InfraPlacement[] {
  const n = Math.max(1, Math.ceil((x1 - x0) / segment - 1e-9))
  const len = (x1 - x0) / n
  return Array.from({ length: n }, (_, i) => place(key, x0 + (i + 0.5) * len, z, 0, 0, len / segment))
}

/** Segments of an instanced run along Z (model X rotated onto +Z). */
function runAlongZ(key: InfraKey, z0: number, z1: number, x: number, segment: number): InfraPlacement[] {
  const n = Math.max(1, Math.ceil((z1 - z0) / segment - 1e-9))
  const len = (z1 - z0) / n
  return Array.from({ length: n }, (_, i) => place(key, x, z0 + (i + 0.5) * len, -Math.PI / 2, 0, len / segment))
}

/** Half the width of a yard block's footprint across X (m): the ASC rail span plus the leg width. No mast stands inside it. */
export const footprintHalfXM = (b: Pick<BlockSpec, 'rows'>): number => ascSpanM(b.rows) / 2 + ASC.legWidth
/** Fence line from a block's centre line, beside the ASC rail (m). */
const fenceOffsetM = (b: Pick<BlockSpec, 'rows'>): number => ascSpanM(b.rows) / 2 + 2.4
/** Two fences nearer to each other than this become one (m): a mast with its base must fit between them. */
const SHARED_FENCE_GAP_M = 2
/** How far a mast stands outside a block's footprint when there is no neighbour to share the gap with (m). */
const MAST_SIDE_CLEARANCE_M = 6

/**
 * The quay row of masts: just behind the landside rail, or, where the STS lanes lie there, between the last of them and the
 * apron, away from the X where SHCs drive across.
 */
export function quayMastRow(config: ScenarioConfig): { z: number; clearX: (x: number) => number } {
  const { stsGroundLaneZ0M, stsGroundLaneSpacingM } = config.layout
  if (stsGroundLaneZ0M <= LAND_RAIL_Z) return { z: LAND_RAIL_Z + 6, clearX: (x) => x }
  const lanes = Math.max(1, ...config.sts.map((s) => s.groundPositions))
  const { westboundZ, stationSpacingM } = apronLayout(config)
  return {
    z: (stsGroundLaneZ0M + (lanes - 1) * stsGroundLaneSpacingM + westboundZ) / 2,
    // the spines stand 15 m and 10 m before every multiple of the station spacing (`laneGraph.ts`): halfway to the next pair
    clearX: (x) => Math.round(x / stationSpacingM) * stationSpacingM,
  }
}

/**
 * High-mast positions (also used by the atmosphere's night glow): the quay row, then the yard. Yard masts stand only
 * in the gaps between neighbouring blocks (mid-gap) and beside the outermost blocks, never inside a block footprint:
 * a block's centre line is where its ASCs travel (V11-03). Each gap lights both blocks beside it. Last the truck roads
 * and the gate (`landsideMastSpots`), and the tracks (`railMastSpots`).
 */
export function mastSpots(input: Pick<InfraLayoutInput, 'config' | 'blocks'> & { landside?: LandsideGraph | null }): [number, number][] {
  const spots: [number, number][] = []
  const quayLen = input.config.quay.lengthM
  const row = quayMastRow(input.config)
  for (let x = -40; x <= quayLen + 40; x += MAST_PITCH_M) spots.push([row.clearX(x), row.z])
  const blocks = [...input.blocks].sort((a, b) => a.x - b.x)
  const zsOf = (b: BlockSpec): number[] => {
    const out: number[] = []
    const endZ = stacksEndZ(b)
    for (let z = b.lastPadZ + 7 + 25; z <= endZ; z += 70) out.push(z)
    return out
  }
  for (let i = 0; blocks.length > 0 && i <= blocks.length; i++) {
    const west = blocks[i - 1]
    const east = blocks[i]
    let x: number
    if (!west) x = east.x - footprintHalfXM(east) - MAST_SIDE_CLEARANCE_M
    else if (!east) x = west.x + footprintHalfXM(west) + MAST_SIDE_CLEARANCE_M
    else x = Math.min((west.x + east.x) / 2, west.x + footprintHalfXM(west) + 20)
    const zs = new Set<number>([...(west ? zsOf(west) : []), ...(east ? zsOf(east) : [])])
    for (const z of [...zs].sort((a, b) => a - b)) spots.push([x, z])
  }
  if (input.landside) spots.push(...landsideMastSpots(input.landside))
  const rail = railLayoutOf(input.config)
  if (rail) spots.push(...railMastSpots(rail, input.landside ?? null))
  return spots.slice(0, MAX_MASTS)
}

/** Kept between a mast and the line a truck drives (m): half a lane, half the mast's base and some room. */
export const MAST_ROAD_CLEARANCE_M = 4
/** From the middle of the outer lane to the row of masts beside it (m). */
const MAST_ROADSIDE_M = 7
/** From the middle of the access road to the masts behind its other half, where trucks come the other way (m). */
const MAST_ACROSS_ROAD_M = 20

/** Distance from a point to the nearest line a truck can drive (m). */
export function distanceToTruckPathM(g: LandsideGraph, x: number, z: number): number {
  let best = Infinity
  for (const e of g.edges) {
    const a = g.nodes[e.from]
    const b = g.nodes[e.to]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len2 = dx * dx + dz * dz
    const f = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0
    best = Math.min(best, Math.hypot(a.x + f * dx - x, a.z + f * dz - z))
  }
  return best
}

/** Where masts stand west and east of a gate (x, m). */
const besideGate = (slots: GateLaneSlot[]): [number, number] => [slots[0].x - MAST_ROADSIDE_M, slots[slots.length - 1].x + MAST_ROADSIDE_M]

/** Middles of equal stretches of about a mast pitch between `x0` and `x1`. */
function evenly(x0: number, x1: number): number[] {
  const n = Math.max(1, Math.round((x1 - x0) / MAST_PITCH_M))
  return Array.from({ length: n }, (_, i) => x0 + ((i + 0.5) * (x1 - x0)) / n)
}

/**
 * Masts of the landside: along the outer side of the truck road and of the access road, and both sides of the gate and
 * its queue. They follow the landside graph, whatever its layout; a spot too near a line trucks drive is left out.
 */
export function landsideMastSpots(g: LandsideGraph): [number, number][] {
  const spots: [number, number][] = []
  const [west, east] = besideGate(gateClusters(g)[0])
  // from behind the kiosks out along the queue, to the access road where there is one
  const outerZ = g.access ? g.access.z - MAST_ROADSIDE_M : g.gate.queueHeadZ + MAST_PITCH_M
  for (let z = g.gate.queueHeadZ; z <= outerZ; z += MAST_PITCH_M) spots.push([west, z], [east, z])
  g.stretches.forEach((s, i) => {
    const nearX = i === 0 ? (g.dir === 1 ? east : west) : s.outX + g.dir * MAST_ROADSIDE_M
    const farX = g.stretches[i + 1]?.outX ?? g.gate.eastX
    for (const x of evenly(Math.min(nearX, farX), Math.max(nearX, farX))) spots.push([x, s.roadOutZ + MAST_ROADSIDE_M])
  })
  if (g.farExit) {
    // both sides of the way out behind its kiosks, then along the exit road
    const sides = besideGate(gateClusters(g)[1])
    const from = g.gate.queueHeadZ
    for (const x of sides) for (const z of evenly(from, g.exitRoad ? g.exitRoad.z - MAST_ROADSIDE_M : from + MAST_PITCH_M)) spots.push([x, z])
    if (g.exitRoad) for (const x of evenly(Math.min(sides[g.dir === 1 ? 1 : 0], g.exitRoad.toX), Math.max(sides[g.dir === 1 ? 1 : 0], g.exitRoad.toX))) spots.push([x, g.exitRoad.z + MAST_ROADSIDE_M])
  }
  if (g.access) for (const x of g.dir === 1 ? evenly(east, g.access.fromX) : evenly(g.access.fromX, west)) spots.push([x, g.access.z + MAST_ACROSS_ROAD_M])
  return spots.filter(([x, z]) => distanceToTruckPathM(g, x, z) >= MAST_ROAD_CLEARANCE_M)
}

/** From the middle of the last track to the masts behind it (m). */
const MAST_BEHIND_TRACK_M = 6.5

/** Under rail gantries (#602) the masts stand on the other side: behind the cranes the through lines may run. */
const MAST_BESIDE_LANE_A_M = 6.5

/** A row of masts behind the tracks, along the train and its locomotive. */
export function railMastSpots(rail: RailLayout, g: LandsideGraph | null): [number, number][] {
  const yard = rail.gantries
  const z = yard ? yard.z + LANE_A_M - MAST_BESIDE_LANE_A_M : rail.tracksZ[rail.tracksZ.length - 1] + MAST_BEHIND_TRACK_M
  const clear = (x: number, atZ: number) => !g || distanceToTruckPathM(g, x, atZ) >= MAST_ROAD_CLEARANCE_M
  const spots = evenly(rail.trainX0 - 10, rail.trainX0 + rail.trainM + 40).filter((x) => clear(x, z))
  if (!yard) return spots.map((x) => [x, z])
  // the engine's map has the ways of the tractors, the ground the truck road
  return spots.map((x) => trackPoint(yard, x, z)).filter((p) => clear(p.x, p.z)).map((p) => [p.x, p.z])
}

/** One gate cluster lane as laid out: what the assembly is built from. */
export interface GateLaneSlot {
  kind: 'in' | 'out' | 'oog'
  x: number
  widthM: number
}

/** The lanes west to east (in lanes, the out-of-gauge lane, out lanes) with their widths. */
export function gateLaneSlots(g: LandsideGraph): GateLaneSlot[] {
  const slots: GateLaneSlot[] = [
    ...g.inLanes.map((l) => ({ kind: 'in' as const, x: l.x, widthM: GATE_LANE_W_M })),
    ...(g.oogX !== null ? [{ kind: 'oog' as const, x: g.oogX, widthM: GATE_OOG_LANE_W_M }] : []),
    ...g.outLanes.map((l) => ({ kind: 'out' as const, x: l.x, widthM: GATE_LANE_W_M })),
  ]
  return slots.sort((a, b) => a.x - b.x)
}

/** The lanes by gate: one gate, or the way in and the way out apart (`LandsideGraph.farExit`, #601). */
export function gateClusters(g: LandsideGraph): GateLaneSlot[][] {
  const slots = gateLaneSlots(g)
  return g.farExit ? [slots.filter((s) => s.kind !== 'out'), slots.filter((s) => s.kind === 'out')] : [slots]
}

/** Where the trucks' exit road crosses to the public road (x, m), with room to pass beside it; null without one. */
export const wayOutOf = (g: LandsideGraph | null): { x0: number; x1: number } | null => (g?.exitRoad ? { x0: g.exitRoad.toX - 8, x1: g.exitRoad.toX + 8 } : null)

const laneYaw = (kind: GateLaneSlot['kind']): number => (kind === 'out' ? 0 : Math.PI)

/**
 * The gate assembly: a lane module per lane (3.5 m truck lanes, the 8 m out-of-gauge lane), an island between every
 * two neighbouring lanes and at both ends, and the control office west of the cluster. Modules tile the cluster
 * exactly: lane edge to island edge with no gap or overlap (tests check this for 1 to 6 lanes). A way out at the far end
 * of the road is a gate of its own, without an office.
 */
export function gatePlacements(g: LandsideGraph): InfraPlacement[] {
  const out = gateClusters(g).flatMap((slots) => clusterPlacements(slots, g.gate.kioskZ))
  // control office: west of the lanes, its window side facing east (the lanes)
  out.push(place('gate-office', g.gate.westX - 14 * g.dir, g.gate.kioskZ, (g.dir * Math.PI) / 2))
  return out
}

function clusterPlacements(slots: GateLaneSlot[], z: number): InfraPlacement[] {
  const out: InfraPlacement[] = slots.map((s) => place(s.kind === 'oog' ? 'gate-lane-oog' : 'gate-lane', s.x, z, laneYaw(s.kind)))
  const first = slots[0]
  const last = slots[slots.length - 1]
  out.push(place('gate-island', first.x - first.widthM / 2 - GATE_ISLAND_W_M / 2, z, laneYaw(first.kind)))
  for (let i = 0; i + 1 < slots.length; i++) {
    const a = slots[i]
    out.push(place('gate-island', a.x + a.widthM / 2 + GATE_ISLAND_W_M / 2, z, laneYaw(slots[i + 1].kind)))
  }
  out.push(place('gate-island', last.x + last.widthM / 2 + GATE_ISLAND_W_M / 2, z, laneYaw(last.kind)))
  return out
}

/** Office, workshop and substation in the landside area west of the gate (only when there is a landside). */
export function buildingPlacements(g: LandsideGraph): InfraPlacement[] {
  const x = g.gate.westX - 48 * g.dir
  const z = g.gate.kioskZ
  const yaw = (g.dir * Math.PI) / 2
  return [place('building-control', x, z + 4, yaw), place('building-workshop', x, z + 52, yaw), place('building-substation', x, z - 24, yaw)]
}

export function quayPlacements(config: ScenarioConfig): InfraPlacement[] {
  const len = config.quay.lengthM
  const out: InfraPlacement[] = []
  out.push(...runAlongX('quay-edge', -40, len + 40, 0, SEGMENT_M))
  out.push(...runAlongX('quay-rail', -40, len + 40, STS.waterRailZ, SEGMENT_M))
  out.push(...runAlongX('quay-rail', -40, len + 40, LAND_RAIL_Z, SEGMENT_M))
  for (let x = BOLLARD_PITCH_M / 2; x < len; x += BOLLARD_PITCH_M) out.push(place('quay-bollard', x, 1.6))
  for (let x = FENDER_PITCH_M / 2; x < len; x += FENDER_PITCH_M) out.push(place('quay-fender', x, 0))
  return out
}

export function yardPlacements(input: InfraLayoutInput): InfraPlacement[] {
  const out: InfraPlacement[] = []
  const seenFence = new Set<number>()
  for (const b of input.blocks) {
    const z0 = railStartZ(b)
    const z1 = railEndZ(b)
    for (const dx of [-ascSpanM(b.rows) / 2, ascSpanM(b.rows) / 2]) out.push(...runAlongZ('yard-asc-rail', z0, z1, b.x + dx, SEGMENT_M))
    for (const side of [-1, 1]) {
      // blocks close together share one fence halfway, where two would stand under a metre apart (#563)
      const near = input.blocks.find((o) => (o.x - b.x) * side > 0 && (o.x - b.x) * side < 2 * fenceOffsetM(b) + SHARED_FENCE_GAP_M)
      const x = Math.round((near ? (b.x + near.x) / 2 : b.x + side * fenceOffsetM(b)) * 10) / 10
      if (seenFence.has(x)) continue
      seenFence.add(x)
      out.push(...runAlongZ('yard-fence', z0, z1, x, FENCE_SEGMENT_M))
    }
    for (const st of input.truckBays === false ? [] : transferStallLayout(b)) out.push(place('yard-markings:transfer_stall', st.x, st.z, 0, 0.03))
  }
  for (const p of input.pads) out.push(place('yard-markings:wtp_pad', p.x, p.z, 0, 0.03))
  for (const [x, z] of mastSpots(input)) out.push(place('yard-mast', x, z))
  return out
}

/** Every placement of the scene, in a stable order. */
export function infrastructurePlacements(input: InfraLayoutInput): InfraPlacement[] {
  const out = [...quayPlacements(input.config), ...yardPlacements(input)]
  if (input.landside) out.push(...gatePlacements(input.landside), ...buildingPlacements(input.landside))
  return out
}

/** Placement counts per geometry key. */
export function countByKey(placements: InfraPlacement[]): Partial<Record<InfraKey, number>> {
  const counts: Partial<Record<InfraKey, number>> = {}
  for (const p of placements) counts[p.key] = (counts[p.key] ?? 0) + 1
  return counts
}
