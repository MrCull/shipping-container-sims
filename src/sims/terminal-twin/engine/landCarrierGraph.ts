/**
 * Trucks served beside the gate (#577, `landside.handover`): the truck places, the landside ground pads of the blocks and the
 * road of the land-side shuttle carriers between them. Pure and deterministic, generated from the yard blocks.
 *
 * Plan view, Z grows landside (west on the left):
 *
 *   stacks       B01          B02          B03
 *   pads        ▯▯▯▯▯        ▯▯▯▯▯        ▯▯▯▯▯      under the landside ASC, where the transfer stalls are otherwise
 *   ◄───────────┴┴┴┴┴────────┴┴┴┴┴────────┴┴┴┴┴───   northern lane, westbound
 *   ►────┬┬┬┬┬┬┬┬─────────┬┬┬┬┬─────────────────►   southern lane, eastbound
 *        ▮▮▮▮▮▮▮▮         parking of the carriers
 *        truck places (trailer towards the carriers, cab towards the gate)
 *                                 ▭▭▭▭▭▭▭▭▭▭     with trains (#564): the row beside the track, boxes end to end along it
 *   ════ the trucks' roads and the gate (`landsideGraph.ts`)
 *
 * It is a third road graph, separate from the waterside lane graph and from the trucks' roads: a truck stands at the edge of
 * it, its trailer in the place, and never drives on it; a carrier never drives beyond the places. Every node and zone id
 * starts with `lc:`, except the pads' zones, which carry the pad id because the ASC reserves them too.
 */
import type { HandoverConfig, ScenarioConfig } from '../scenario/types'
import { positionAt, type MotionSegment } from './kinematics'
import type { LandCarrierState } from './state'
import { apronLayout, laneGraphOf, padPlace, shortestPath, type PathGraph } from './laneGraph'
import { blockSpecs, transferStallLayout, transferStallZ, type TransferStallLayout } from './yardLayout'

/** Group id of the truck places (they belong to no block): the `blockId` of a place in requests and events. */
export const HANDOVER_ID = 'TH'
/** [A] Pitch of the truck places (m): a shuttle carrier is 5.4 m wide over its walkways and drives over the trailer. */
export const PLACE_PITCH_M = 6.5
/** [A] From a pad (or a truck's box) to the nearest carrier lane, centre lines (m): the carrier clears the box, then turns. */
const SPUR_M = 16
/** [A] Between the two carrier lanes (m), as between the two apron lanes. */
const LANE_PITCH_M = 6.2
/** [A] The carriers park this far east of the last truck place (m), and this far apart. */
const PARKING_GAP_M = 14
const PARKING_PITCH_M = 7.5
const PARKING_SPUR_M = 11
/** Longest conflict zone on the carriers' lanes (m): longer sections are cut, so carriers follow each other. */
const SECTION_M = 30
/** [A] Distance a carrier keeps before and after a conflict point (m): about half its length and a gap. */
const CLEARANCE_M = 8
/** [A] The row beside the track (#564): its places lie one behind the other along the track, this far apart (m), for boxes up to 45 ft. */
export const ROW_PITCH_ALONG_M = 13.7
/** [A] From the eastbound lane to the row (m): half a carrier each side, a fence and room to steer. */
const ROW_FROM_LANE_M = 12
/** [A] From the last parking bay to the first place of the row, and from the row's ends to the ways in and out (m). */
const ROW_GAP_M = 26
const ROW_END_M = 13
/** Block id of the places in the row beside the track: they belong to no block. */
export const RAIL_ROW_ID = 'RAIL'

/** [A] A carrier is clear of a pad or a trailer once it has driven this far out (m): half a 45 ft box and half its own length. */
export const CARRIER_CLEAR_M = 12.5

export interface LandPadLayout {
  /** `<block>-LP<n>` */
  id: string
  blockId: string
  index: number
  x: number
  z: number
}

export interface LandCarrierNode {
  id: string
  x: number
  z: number
  kind: 'lane' | 'pad' | 'place' | 'parking' | 'row'
  zone: string | null
}

export interface LandCarrierGraph extends PathGraph {
  layout: { zoneClearanceM: number }
  nodes: Record<string, LandCarrierNode>
  out: Record<string, { from: string; to: string; lengthM: number; axis: 'x' | 'z'; zone: string | null }[]>
  pads: LandPadLayout[]
  places: TransferStallLayout[]
  /** The row of ground places beside the track (#564), west to east; empty without trains. A carrier drives along it, over the boxes. */
  row: LandPadLayout[]
  /** Pad or place id → its node. */
  nodeOf: Record<string, string>
  /** Carrier id → its parking node. */
  parkingNode: Record<string, string>
  /** Z of the two lanes, west and east ends. */
  road: { westboundZ: number; eastboundZ: number; x0: number; x1: number }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/** The handover configuration, or null when trucks are served at the block ends. */
export const handoverOf = (config: ScenarioConfig): HandoverConfig | null => (config.landside?.handover?.kind === 'gate-area' ? config.landside.handover : null)

/** Fleet numbers from 101: shuttle carriers like the ships' (`SHC01`…), told apart by the number on the machine. */
const FIRST_NUMBER = 101

export const landCarrierId = (index: number): string => `SHC${FIRST_NUMBER + index}`

export const isLandCarrierId = (id: string): boolean => /^SHC1\d\d$/.test(id)

/** A place in the row beside the track (#564): `RL<n>`. */
export const isRowPlaceId = (id: string): boolean => /^RL\d+$/.test(id)

export const isLandPadId = (id: string): boolean => /-LP\d+$/.test(id)

/** The landside ground pads of every block: as many as its `transferStalls`, in the transfer stalls' row, as far apart as the WTP pads. */
function landPadLayout(config: ScenarioConfig): LandPadLayout[] {
  const { padPitchM } = apronLayout(config)
  return blockSpecs(config).flatMap((b) =>
    Array.from({ length: b.transferStalls }, (_, k) => ({ id: `${b.id}-LP${k + 1}`, blockId: b.id, index: k, x: r3(b.x + (k - (b.transferStalls - 1) / 2) * padPitchM), z: r3(transferStallZ(b)) })),
  )
}

/** The truck places: a row beside the gate, from where the first block's transfer stalls would start, east. */
export function handoverPlaces(config: ScenarioConfig): TransferStallLayout[] {
  const handover = handoverOf(config)
  if (!handover) return []
  const stalls = blockSpecs(config).flatMap(transferStallLayout)
  const x0 = Math.min(...stalls.map((s) => s.x))
  const z = r3(Math.max(...stalls.map((s) => s.z)) + 2 * SPUR_M + LANE_PITCH_M)
  return Array.from({ length: handover.places }, (_, k) => ({ id: `${HANDOVER_ID}${k + 1}`, blockId: HANDOVER_ID, index: k, x: r3(x0 + k * PLACE_PITCH_M), z }))
}

function build(config: ScenarioConfig, handover: HandoverConfig): LandCarrierGraph {
  const pads = landPadLayout(config)
  const places = handoverPlaces(config)
  const nodes: LandCarrierGraph['nodes'] = {}
  const out: LandCarrierGraph['out'] = {}
  const nodeOf: Record<string, string> = {}
  const parkingNode: Record<string, string> = {}
  const node = (id: string, x: number, z: number, kind: LandCarrierNode['kind'], zone: string | null) => {
    nodes[id] = { id, x: r3(x), z: r3(z), kind, zone }
    out[id] = []
  }
  const edge = (from: string, to: string, zone: string | null) => {
    const [a, b] = [nodes[from], nodes[to]]
    out[from].push({ from, to, lengthM: r3(Math.abs(b.x - a.x) + Math.abs(b.z - a.z)), axis: a.z === b.z ? 'x' : 'z', zone })
  }
  const westboundZ = r3(Math.max(...pads.map((p) => p.z)) + SPUR_M)
  const eastboundZ = r3(westboundZ + LANE_PITCH_M)
  const parkingX0 = Math.max(...places.map((p) => p.x)) + PARKING_GAP_M
  const parking = Array.from({ length: handover.carriers }, (_, k) => ({ id: landCarrierId(k), x: r3(parkingX0 + k * PARKING_PITCH_M) }))
  const rowX0 = Math.max(...parking.map((p) => p.x)) + ROW_GAP_M
  const row: LandPadLayout[] = Array.from({ length: config.rail?.carriers?.kind === 'tractors' ? 0 : (config.rail?.rowPlaces ?? 0) }, (_, k) => ({ id: `RL${k + 1}`, blockId: RAIL_ROW_ID, index: k, x: r3(rowX0 + k * ROW_PITCH_ALONG_M), z: r3(eastboundZ + ROW_FROM_LANE_M) }))
  const rowEnds = row.length > 0 ? [r3(row[0].x - ROW_END_M), r3(row[row.length - 1].x + ROW_END_M)] : []
  const joints = [...new Set([...pads.map((p) => p.x), ...places.map((p) => p.x), ...parking.map((p) => p.x), ...rowEnds])].sort((a, b) => a - b)
  const xs: number[] = []
  joints.forEach((x, i) => {
    const pieces = i === 0 ? 1 : Math.ceil((x - joints[i - 1]) / SECTION_M - 1e-9)
    for (let k = 1; k < pieces; k++) xs.push(r3(joints[i - 1] + (k * (x - joints[i - 1])) / pieces))
    xs.push(x)
  })
  const west = (x: number) => `lc:W@${x}`
  const east = (x: number) => `lc:E@${x}`
  for (const x of xs) {
    node(west(x), x, westboundZ, 'lane', west(x))
    node(east(x), x, eastboundZ, 'lane', east(x))
    // a carrier drives either way round, so it changes lanes at any joint without turning
    edge(west(x), east(x), null)
    edge(east(x), west(x), null)
  }
  for (let i = 0; i + 1 < xs.length; i++) {
    edge(west(xs[i + 1]), west(xs[i]), `lc:WS@${xs[i]}`)
    edge(east(xs[i]), east(xs[i + 1]), `lc:ES@${xs[i]}`)
  }
  const spur = (id: string, x: number, z: number, kind: LandCarrierNode['kind'], lane: string, zone: string) => {
    node(id, x, z, kind, zone)
    edge(lane, id, zone)
    edge(id, lane, zone)
  }
  for (const p of pads) spur((nodeOf[p.id] = `lc:${p.id}`), p.x, p.z, 'pad', west(p.x), p.id)
  for (const p of places) spur((nodeOf[p.id] = `lc:${p.id}`), p.x, p.z, 'place', east(p.x), `lc:${p.id}`)
  for (const p of parking) spur((parkingNode[p.id] = `lc:${p.id}`), p.x, eastboundZ + PARKING_SPUR_M, 'parking', east(p.x), `lc:${p.id}`)
  // the row beside the track: in and out at both ends, along it over the boxes, either way
  if (row.length > 0) {
    const ends = rowEnds.map((x, i) => {
      const id = `lc:R${i === 0 ? 'W' : 'E'}`
      node(id, x, row[0].z, 'row', id)
      edge(east(x), id, `${id}-link`)
      edge(id, east(x), `${id}-link`)
      return id
    })
    for (const p of row) node((nodeOf[p.id] = `lc:${p.id}`), p.x, p.z, 'row', p.id)
    const along = [ends[0], ...row.map((p) => nodeOf[p.id]), ends[1]]
    for (let i = 0; i + 1 < along.length; i++) {
      const zone = `lc:RS${i}`
      edge(along[i], along[i + 1], zone)
      edge(along[i + 1], along[i], zone)
    }
  }
  return { layout: { zoneClearanceM: CLEARANCE_M }, nodes, out, pads, places, row, nodeOf, parkingNode, road: { westboundZ, eastboundZ, x0: xs[0], x1: xs[xs.length - 1] } }
}

const cache = new WeakMap<ScenarioConfig, LandCarrierGraph | null>()

/** The (cached) road of the land-side carriers; null when trucks are served at the block ends. Do not mutate a config after creating a simulation from it. */
export function landCarrierGraphOf(config: ScenarioConfig): LandCarrierGraph | null {
  let g = cache.get(config)
  if (g === undefined) {
    const handover = handoverOf(config)
    cache.set(config, (g = handover ? build(config, handover) : null))
  }
  return g
}

/** Route over the carriers' road; throws if there is none. */
export function landCarrierRoute(graph: LandCarrierGraph, from: string, to: string): string[] {
  const path = shortestPath(graph, from, to)
  if (!path) throw new Error(`No route for a land-side carrier ${from} → ${to}`)
  return path
}

const distances = new WeakMap<LandCarrierGraph, Map<string, number>>()

/** Driving distance between two nodes of the carriers' road (m). */
export function landCarrierDistance(graph: LandCarrierGraph, from: string, to: string): number {
  let known = distances.get(graph)
  if (!known) distances.set(graph, (known = new Map()))
  const key = `${from}>${to}`
  let d = known.get(key)
  if (d === undefined) {
    const path = landCarrierRoute(graph, from, to)
    d = 0
    for (let i = 1; i < path.length; i++) d += Math.abs(graph.nodes[path[i]].x - graph.nodes[path[i - 1]].x) + Math.abs(graph.nodes[path[i]].z - graph.nodes[path[i - 1]].z)
    known.set(key, d)
  }
  return d
}

/** A land-side carrier's position (plan view) and the height of its box bottom at `t`, from its current plan; at rest it is at its node. */
export function landCarrierPositionAt(graph: LandCarrierGraph, carrier: Pick<LandCarrierState, 'nodeId' | 'motion' | 'lift'>, t: number): { x: number; z: number; lift: number } {
  const node = graph.nodes[carrier.nodeId]
  const axis = (a: MotionSegment['axis'], rest: number): number => {
    let last: MotionSegment | null = null
    let first: MotionSegment | null = null
    for (const s of carrier.motion) {
      if (s.axis !== a) continue
      first ??= s
      if (s.t0 <= t) last = s
    }
    if (last) return positionAt(last, t)
    return first ? first.from : rest
  }
  return { x: axis('x', node.x), z: axis('z', node.z), lift: axis('lift', carrier.lift) }
}

/** Where a box stands on a ground pad of a block, waterside (`padPlace`) or landside (#577), or in the row beside the track (#564). `zone` is the pad's conflict zone. */
export function blockPadPlace(config: ScenarioConfig, id: string): { id: string; zone: string; blockId: string; x: number; z: number } | null {
  const waterside = padPlace(laneGraphOf(config), id)
  if (waterside) return waterside
  const graph = landCarrierGraphOf(config)
  const pad = graph?.pads.find((p) => p.id === id) ?? graph?.row.find((p) => p.id === id)
  return pad ? { id: pad.id, zone: pad.id, blockId: pad.blockId, x: pad.x, z: pad.z } : null
}
