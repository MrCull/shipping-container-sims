/**
 * Landside road graph (TT-13): the one-way roads external trucks drive, the
 * gate lanes and the transfer stalls. Pure and deterministic, generated from
 * the yard blocks and the gate configuration. Every edge runs along X or Z.
 *
 * It is a separate graph from the waterside lane graph (`laneGraph.ts`): trucks
 * never enter the waterside network and SHCs never use the gate (invariant
 * `landside.segregation`). Every node and zone id here starts with `ls:`
 * (except the transfer stalls, which are `<block>-TS<n>`).
 *
 * Plan view, Z grows landside (west on the left):
 *
 *   gate                              blocks (stalls at their landside end)
 *   ┌───────────────┐
 *   │ in … OOG out … │  kiosks at zK, queue behind the in lanes (+Z)
 *   └───────────────┘
 *   RO westbound ◄────────────────────────────────────────┐  z = roadOutZ
 *   RI eastbound ─────┬───────┬──S────┬──S───────────S───►┘  z = roadInZ
 *                     │ spur  │ spur  │      (one spur per transfer stall;
 *                    stall   stall   stall    S = a stall's set-up point)
 *
 * Reversing in (#455): ──────►┬────────S   drive past the junction to S, pause,
 *                             │◄───────┘   back west to the junction, then
 *                             ▼            back down the spur; out cab first.
 *
 * An inbound truck leaves its in lane onto the eastbound road and drives past
 * the junction of its stall to the stall's set-up point (`setupM` further east,
 * #455). There it pauses to line up, then reverses into the stall in two legs:
 * west along the road back to the junction, then down the spur (the edge pair
 * of `stallReverse`, never used for routing). After the interchange it drives
 * out forwards, cab first, onto the inbound road and continues east to the end
 * connector (at TTI the teardrop loop,
 * driven at speed), returns on the westbound road and leaves through an out lane.
 * With an access road (TTI, #146) trucks come from the south along z = access.z
 * and turn right (-z) into the queue road at the gate. The out-of-gauge (OOG) lane between the
 * in and out lanes is drawn but never used.
 */
import { shortestPath, type PathGraph } from './laneGraph'
import { blockSpecs, transferStallLayout, type TransferStallLayout } from './yardLayout'
import type { GateConfig, ScenarioConfig, StallReverseConfig } from '../scenario/types'

/** [A] The reverse into a transfer stall (#455): set-up point 15 m past the junction, back in at 2 m/s after a 10 s pause. */
export const DEFAULT_STALL_REVERSE: Required<StallReverseConfig> = { setupM: 15, reverseSpeedMps: 2, alignPauseS: 10 }

/** The stall reverse parameters of a config, defaults filled in. */
export function stallReverseOf(config: ScenarioConfig): Required<StallReverseConfig> {
  return { ...DEFAULT_STALL_REVERSE, ...config.landside?.stallReverse }
}

export const DEFAULT_GATE_LAYOUT: GateConfig = { inLanes: 4, outLanes: 4, inProcessingS: 40, outProcessingS: 20, processingVariationPct: 0, oogLane: true }

/** Width of a gate truck lane (m): 3.5 m [V] (TT-28 gate modules use the same). */
export const GATE_LANE_W_M = 3.5
/** Width of the out-of-gauge lane (m): 8 m [V]. */
export const GATE_OOG_LANE_W_M = 8
/** [A] Width of the concrete island (kiosk pedestal) between two neighbouring gate lanes (m). */
export const GATE_ISLAND_W_M = 1.2
/** [A] Distance kept between consecutive trucks of the gate queue (head to head, m). */
export const QUEUE_PITCH_M = 19
/** [A] Distance a vehicle reserves before and after a conflict point (m): roughly a truck length. */
export const TRUCK_ZONE_CLEARANCE_M = 10
/** Front of a truck's cab ahead of its centre, the box centre (m). */
export const TRUCK_FRONT_M = 9.5
/** Half the width of a terminal road as drawn (m). */
export const ROAD_HALF_WIDTH_M = 3.5
/** From a stall centre to the centre line of the inbound road (m): a parked truck's cab stops 1.5 m short of the road edge. */
const ROAD_GAP_M = ROAD_HALF_WIDTH_M + TRUCK_FRONT_M + 1.5
/** Between the centre lines of the two roads (m). */
const ROAD_PITCH_M = 8
/** [A] Longest conflict zone on the outbound road (m): longer sections are cut into pieces so trucks leaving pipeline (about the inbound stall pitch). */
export const OUT_ROAD_SECTION_M = 40
/** Gate kiosks sit this far landside of the outbound road, lane entries / exits this far (m). */
const KIOSK_DZ = 14
const ENTRY_DZ = 26
const DESPAWN_DZ = 60
/** Distance west of the first block that the gate cluster ends (m). */
const GATE_WEST_GAP_M = 40
/** [A] Pitch of the holding positions along the inbound road (m): wider than the stalls, no crane spans them. */
export const HOLDING_PITCH_M = 5.5
/**
 * First holding spur this far west of the centre line of the westmost block (m): the fence beside the ASC rail stands
 * 15.1 m out, so an 18.5 m spur leaves its 3.6 m wide bay 1.6 m clear. The gate cluster keeps clear of the last spur (m).
 */
const HOLDING_BLOCK_GAP_M = 18.5
const HOLDING_WEST_CLEAR_M = 12
/** The roads extend this far east of the last block (m). */
const ROAD_EAST_GAP_M = 20
/** Teardrop loop (#146), metres: the loop reaches this far beyond the end of the roads, bulges this far past the outbound road, and its return leg stands this far in. */
export const LOOP_REACH_M = 14
export const LOOP_BULGE_M = 12
export const LOOP_RETURN_M = 4

export type LandsideNodeKind = 'road' | 'access' | 'loop' | 'queue' | 'inEntry' | 'inKiosk' | 'outKiosk' | 'outExit' | 'despawn' | 'stall' | 'holding'

export interface LandsideNode {
  id: string
  x: number
  z: number
  kind: LandsideNodeKind
  zone: string | null
  /** A corner a truck takes at speed without stopping (the teardrop loop, #146). */
  rolling?: true
}

export interface LandsideEdge {
  from: string
  to: string
  lengthM: number
  axis: 'x' | 'z'
  zone: string | null
}

export interface LandsideZone {
  id: string
  kind: 'intersection' | 'road' | 'stall' | 'gateLane' | 'holding'
  x0: number
  x1: number
  z0: number
  z1: number
}

export interface GateLaneLayout {
  id: string
  index: number
  direction: 'in' | 'out'
  x: number
  /** Where the truck waits for processing (in: before the kiosk node is reached; out: at the kiosk). */
  kioskNode: string
  /** In lanes: first node of the lane (queue side); out lanes: where the truck leaves the lane. */
  endNode: string
  /** In lanes: the queue-side waypoint above the lane (QL); out lanes: the road node the lane starts at. */
  approachNode: string
  kioskZ: number
}

/** A holding position (TT-R16): a dead-end spur off the inbound road, west of every stall spur. */
export interface HoldingLayout {
  /** `H<n>`; its node is `ls:H<n>`. */
  id: string
  x: number
  z: number
  nodeId: string
  /** The road node its spur starts at. */
  junction: string
}

export interface LandsideGraph {
  layout: { zoneClearanceM: number }
  /** The access road (#146): trucks enter at `ls:AS` and turn right (-z) into the terminal road at `ls:AJ`; null = they spawn on the terminal road. */
  access: { z: number; fromX: number; startNode: string; junctionNode: string } | null
  /** The teardrop loop at the far end of the terminal road (#146): its corners in driving order; empty = the two end turns. */
  loop: { x: number; z: number; nodeId: string }[]
  nodes: Record<string, LandsideNode>
  edges: LandsideEdge[]
  out: Record<string, LandsideEdge[]>
  zones: Record<string, LandsideZone>
  stalls: TransferStallLayout[]
  /** Stall id → its node (the truck centre when parked). */
  stallNode: Record<string, string>
  /** Stall id → the road node its spur starts at. */
  stallJunction: Record<string, string>
  /**
   * Stall id → its reverse-in (#455): the set-up node on the inbound road `setupM` east of the junction, the edge pair the
   * truck backs along (west along the road to the junction, then down the spur; not in `out`, so no route uses them),
   * and the nodes it backs through, set-up node first and stall node last.
   */
  stallReverse: Record<string, { setupNode: string; edges: [LandsideEdge, LandsideEdge]; path: string[] }>
  /** Holding positions (empty without `config.landside.holding`). */
  holding: HoldingLayout[]
  inLanes: GateLaneLayout[]
  outLanes: GateLaneLayout[]
  /** Out-of-gauge lane centre X (rendered, never routed); null when disabled. */
  oogX: number | null
  gate: {
    /** Centre of the in-lane cluster: the queue lies along Z at this X. */
    queueX: number
    /** Z of the first queue slot (the head of the queue, nearest the lanes). */
    queueHeadZ: number
    /** Z where trucks join the queue from (beyond the last slot they are not drawn). */
    spawnZ: number
    kioskZ: number
    entryZ: number
    roadInZ: number
    roadOutZ: number
    westX: number
    eastX: number
    /** The single node trucks start the trip to a lane from. */
    queueHeadNode: string
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000
const roadId = (dir: 'I' | 'O', x: number) => `ls:R${dir}@${r3(x)}`

/** Z of queue slot `index` (0 = the head). */
export const queueSlotZ = (g: LandsideGraph, index: number): number => r3(g.gate.queueHeadZ + index * QUEUE_PITCH_M)

/**
 * Where queue slot `index` stands. The queue lies along the terminal road at the gate's queue X; with an access road (#146)
 * a queue longer than the terminal road backs up along the access road (south, +x) instead of running on past it.
 */
export function queueSlotAt(g: LandsideGraph, index: number): { x: number; z: number } {
  const z = queueSlotZ(g, index)
  if (!g.access || z <= g.access.z) return { x: g.gate.queueX, z }
  return { x: r3(g.gate.queueX + (z - g.access.z)), z: g.access.z }
}

export function gateOf(config: ScenarioConfig): GateConfig {
  return { ...DEFAULT_GATE_LAYOUT, ...config.landside?.gate }
}

/** True when the scenario can have a landside: it is configured and some block has transfer stalls. */
export function hasLandside(config: ScenarioConfig): boolean {
  // per config object, like `landsideGraphOf`: the invariants and reactors ask after every event (#269)
  let has = hasLandsideCache.get(config)
  if (has === undefined) {
    has = !!config.landside && blockSpecs(config).some((b) => b.transferStalls > 0)
    hasLandsideCache.set(config, has)
  }
  return has
}
const hasLandsideCache = new WeakMap<ScenarioConfig, boolean>()

export function buildLandsideGraph(config: ScenarioConfig): LandsideGraph {
  const gate = gateOf(config)
  const blocks = blockSpecs(config)
  const stalls = blocks.flatMap(transferStallLayout)
  const nodes: Record<string, LandsideNode> = {}
  const edges: LandsideEdge[] = []
  const zones: Record<string, LandsideZone> = {}
  const node = (id: string, x: number, z: number, kind: LandsideNodeKind, zone: string | null) => {
    nodes[id] = { id, x: r3(x), z: r3(z), kind, zone }
  }
  const edge = (from: string, to: string, zone: string | null = null) => {
    const a = nodes[from]
    const b = nodes[to]
    if (a.x !== b.x && a.z !== b.z) throw new Error(`Landside edge ${from} → ${to} is not axis-aligned`)
    edges.push({ from, to, lengthM: r3(Math.abs(b.x - a.x) + Math.abs(b.z - a.z)), axis: a.z === b.z ? 'x' : 'z', zone })
  }
  const zone = (id: string, kind: LandsideZone['kind'], x0: number, x1: number, z0: number, z1: number) => {
    zones[id] = { id, kind, x0: r3(x0), x1: r3(x1), z0: r3(z0), z1: r3(z1) }
  }

  const stallZmax = Math.max(...stalls.map((s) => s.z))
  const roadInZ = r3(stallZmax + ROAD_GAP_M)
  const roadOutZ = r3(roadInZ + ROAD_PITCH_M)
  const kioskZ = r3(roadOutZ + KIOSK_DZ)
  const entryZ = r3(roadOutZ + ENTRY_DZ)
  const despawnZ = r3(roadOutZ + DESPAWN_DZ)
  const queueHeadZ = r3(entryZ + 8)
  const minX = Math.min(...stalls.map((s) => s.x)) - 3
  const maxX = Math.max(...stalls.map((s) => s.x)) + 3
  const holdingCount = Math.max(0, Math.floor(config.landside?.holding?.positions ?? 0))
  const firstStallX = Math.min(...stalls.map((s) => s.x))
  const firstHoldingX = Math.min(...blocks.map((b) => b.x)) - HOLDING_BLOCK_GAP_M
  // holding spurs lie between the gate and the first stall spur: widen that gap only when holding is configured
  const westGap = holdingCount > 0 ? Math.max(GATE_WEST_GAP_M, firstStallX - firstHoldingX + HOLDING_WEST_CLEAR_M + holdingCount * HOLDING_PITCH_M) : GATE_WEST_GAP_M
  const clusterRight = minX - westGap
  // lane centres west to east: in lanes, the out-of-gauge lane, out lanes, an island between neighbours; the last lane ends the cluster
  const widths = [
    ...Array<number>(gate.inLanes).fill(GATE_LANE_W_M),
    ...(gate.oogLane === false ? [] : [GATE_OOG_LANE_W_M]),
    ...Array<number>(gate.outLanes).fill(GATE_LANE_W_M),
  ]
  const centres: number[] = []
  {
    let x = clusterRight
    for (let i = widths.length - 1; i >= 0; i--) {
      centres[i] = x
      if (i > 0) x -= widths[i] / 2 + GATE_ISLAND_W_M + widths[i - 1] / 2
    }
  }
  const laneX = (i: number) => r3(centres[i])
  const inX = (k: number) => laneX(k)
  const oogX = gate.oogLane === false ? null : laneX(gate.inLanes)
  const outX = (j: number) => laneX(gate.inLanes + (oogX === null ? 0 : 1) + j)
  const reverse = stallReverseOf(config)
  const setupX = (x: number) => r3(x + reverse.setupM)
  // the road runs on past the last stall's set-up point
  const eastX = r3(Math.max(maxX + ROAD_EAST_GAP_M, Math.max(...stalls.map((s) => setupX(s.x))) + 8))
  const queueX = r3((inX(0) + inX(gate.inLanes - 1)) / 2)

  // road X positions
  const riXs = new Set<number>()
  for (let k = 0; k < gate.inLanes; k++) riXs.add(inX(k))
  for (const s of stalls) riXs.add(s.x)
  // a set-up node per stall (#455), also where it falls between or on other stalls' junctions
  for (const s of stalls) riXs.add(setupX(s.x))
  riXs.add(eastX)
  const holdingXs = Array.from({ length: holdingCount }, (_, k) => r3(firstHoldingX - k * HOLDING_PITCH_M))
  for (const x of holdingXs) riXs.add(x)
  const roIds = new Set<number>()
  for (let j = 0; j < gate.outLanes; j++) roIds.add(outX(j))
  roIds.add(eastX)
  const riSorted = [...riXs].sort((a, b) => a - b)
  const roSorted = [...roIds].sort((a, b) => a - b)

  for (const x of riSorted) node(roadId('I', x), x, roadInZ, 'road', roadId('I', x))
  for (const x of roSorted) node(roadId('O', x), x, roadOutZ, 'road', roadId('O', x))
  for (const x of riSorted) zone(roadId('I', x), 'intersection', x - 2, x + 2, roadInZ - 2, roadInZ + 2)
  for (const x of roSorted) zone(roadId('O', x), 'intersection', x - 2, x + 2, roadOutZ - 2, roadOutZ + 2)
  // eastbound inbound road; each section is a conflict zone
  for (let i = 0; i + 1 < riSorted.length; i++) {
    const id = `ls:SI@${riSorted[i]}`
    zone(id, 'road', riSorted[i] + 2, riSorted[i + 1] - 2, roadInZ - 2, roadInZ + 2)
    edge(roadId('I', riSorted[i]), roadId('I', riSorted[i + 1]), id)
  }
  // the far end of the terminal road: two sharp turns (end connector), or at TTI a teardrop loop driven without stopping
  const loop: LandsideGraph['loop'] = []
  if (config.landside?.teardropLoop) {
    // east on the inbound road, north (+z) past the outbound road, back west, south, and west onto the outbound road
    const topZ = r3(roadOutZ + LOOP_BULGE_M)
    const pts: [number, number][] = [
      [eastX + LOOP_REACH_M, roadInZ],
      [eastX + LOOP_REACH_M, topZ],
      [eastX + LOOP_RETURN_M, topZ],
      [eastX + LOOP_RETURN_M, roadOutZ],
    ]
    pts.forEach(([x, z], i) => {
      node(`ls:LP${i + 1}`, x, z, 'loop', 'ls:loop')
      nodes[`ls:LP${i + 1}`].rolling = true
      loop.push({ x: r3(x), z: r3(z), nodeId: `ls:LP${i + 1}` })
    })
    zone('ls:loop', 'road', eastX + 2, eastX + LOOP_REACH_M + 2, roadInZ + 2, topZ + 2)
    edge(roadId('I', eastX), 'ls:LP1', 'ls:loop')
    for (let i = 1; i < pts.length; i++) edge(`ls:LP${i}`, `ls:LP${i + 1}`, 'ls:loop')
    edge('ls:LP4', roadId('O', eastX), 'ls:loop')
  } else {
    node('ls:end', eastX, r3((roadInZ + roadOutZ) / 2), 'road', null)
    zone('ls:end', 'road', eastX - 2, eastX + 2, roadInZ + 2, roadOutZ - 2)
    edge(roadId('I', eastX), 'ls:end', 'ls:end')
    edge('ls:end', roadId('O', eastX), 'ls:end')
  }
  // westbound outbound road
  // A section longer than OUT_ROAD_SECTION_M is cut into pieces of that length (one conflict zone each), so trucks
  // leaving follow each other in a pipeline like they do on the inbound road, whose spurs cut it into short sections.
  for (let i = roSorted.length - 1; i > 0; i--) {
    const east = roSorted[i]
    const west = roSorted[i - 1]
    const pieces = Math.max(1, Math.ceil((east - west) / OUT_ROAD_SECTION_M - 1e-9))
    const xAt = (k: number) => r3(east - (k * (east - west)) / pieces)
    let prev = roadId('O', east)
    for (let k = 0; k < pieces; k++) {
      const last = k === pieces - 1
      const id = pieces === 1 ? `ls:SO@${west}` : `ls:SO@${west}.${k}`
      const toId = last ? roadId('O', west) : `ls:RO@${west}.${k}`
      if (!last) node(toId, xAt(k + 1), roadOutZ, 'road', null)
      zone(id, 'road', k === pieces - 1 ? west + 2 : xAt(k + 1), k === 0 ? east - 2 : xAt(k), roadOutZ - 2, roadOutZ + 2)
      edge(prev, toId, id)
      prev = toId
    }
  }

  // transfer stalls: a spur off the inbound road, in and out (the truck reverses out)
  const stallNode: Record<string, string> = {}
  const stallJunction: Record<string, string> = {}
  for (const s of stalls) {
    node(`ls:${s.id}`, s.x, s.z, 'stall', s.id)
    stallNode[s.id] = `ls:${s.id}`
    stallJunction[s.id] = roadId('I', s.x)
    zone(s.id, 'stall', s.x - 1.8, s.x + 1.8, s.z - 8.5, roadInZ + 2)
    edge(roadId('I', s.x), `ls:${s.id}`, s.id)
    edge(`ls:${s.id}`, roadId('I', s.x), s.id)
  }
  // the reverse-in (#455): back west along the inbound road from the set-up node to the junction, then down the spur
  const stallReverse: LandsideGraph['stallReverse'] = {}
  for (const s of stalls) {
    const setupNode = roadId('I', setupX(s.x))
    const roadNodes = riSorted.filter((x) => x >= s.x && x <= setupX(s.x)).reverse().map((x) => roadId('I', x))
    const lengthM = r3(setupX(s.x) - s.x)
    const spur = edges.find((e) => e.from === roadId('I', s.x) && e.to === `ls:${s.id}`) as LandsideEdge
    stallReverse[s.id] = {
      setupNode,
      edges: [{ from: setupNode, to: roadId('I', s.x), lengthM, axis: 'x', zone: null }, spur],
      path: [...roadNodes, `ls:${s.id}`],
    }
  }

  // holding positions: a spur off the inbound road west of every stall spur (so a truck can reach every stall from
  // any of them), in and out (the truck reverses out); they never lie on a road, a junction or a gate exit
  const holding: HoldingLayout[] = holdingXs.map((x, k) => {
    const id = `H${k + 1}`
    const z = r3(stallZmax)
    node(`ls:${id}`, x, z, 'holding', id)
    zone(id, 'holding', x - 1.8, x + 1.8, z - 8.5, roadInZ + 2)
    edge(roadId('I', x), `ls:${id}`, id)
    edge(`ls:${id}`, roadId('I', x), id)
    return { id, x, z, nodeId: `ls:${id}`, junction: roadId('I', x) }
  })

  // gate: in lanes (queue → entry → kiosk → inbound road), out lanes (outbound road → kiosk → exit → despawn)
  node('ls:QH', queueX, queueHeadZ, 'queue', null)
  const inLanes: GateLaneLayout[] = []
  for (let k = 0; k < gate.inLanes; k++) {
    const x = inX(k)
    const lane = `ls:GI${k + 1}`
    node(`ls:QL${k + 1}`, x, queueHeadZ, 'queue', null)
    node(`ls:IE${k + 1}`, x, entryZ, 'inEntry', lane)
    node(`ls:IK${k + 1}`, x, kioskZ, 'inKiosk', lane)
    zone(lane, 'gateLane', x - GATE_LANE_W_M / 2 + 0.3, x + GATE_LANE_W_M / 2 - 0.3, roadInZ, entryZ)
    edge('ls:QH', `ls:QL${k + 1}`)
    edge(`ls:QL${k + 1}`, `ls:IE${k + 1}`)
    edge(`ls:IE${k + 1}`, `ls:IK${k + 1}`, lane)
    edge(`ls:IK${k + 1}`, roadId('I', x), lane)
    inLanes.push({ id: lane, index: k, direction: 'in', x, kioskNode: `ls:IK${k + 1}`, endNode: roadId('I', x), approachNode: `ls:QL${k + 1}`, kioskZ })
  }
  const outLanes: GateLaneLayout[] = []
  for (let j = 0; j < gate.outLanes; j++) {
    const x = outX(j)
    const lane = `ls:GO${j + 1}`
    node(`ls:OK${j + 1}`, x, kioskZ, 'outKiosk', lane)
    node(`ls:OX${j + 1}`, x, entryZ, 'outExit', lane)
    node(`ls:OD${j + 1}`, x, despawnZ, 'despawn', null)
    zone(lane, 'gateLane', x - GATE_LANE_W_M / 2 + 0.3, x + GATE_LANE_W_M / 2 - 0.3, roadOutZ, entryZ)
    edge(roadId('O', x), `ls:OK${j + 1}`, lane)
    edge(`ls:OK${j + 1}`, `ls:OX${j + 1}`, lane)
    edge(`ls:OX${j + 1}`, `ls:OD${j + 1}`)
    outLanes.push({ id: lane, index: j, direction: 'out', x, kioskNode: `ls:OK${j + 1}`, endNode: `ls:OD${j + 1}`, approachNode: roadId('O', x), kioskZ })
  }

  // access road (#146): from the south end along z to the gate's queue X, then right (towards the water) into the terminal road
  const accessCfg = config.landside?.accessRoad
  let access: LandsideGraph['access'] = null
  if (accessCfg) {
    node('ls:AS', accessCfg.fromX, accessCfg.z, 'access', null)
    node('ls:AJ', queueX, accessCfg.z, 'access', null)
    edge('ls:AS', 'ls:AJ')
    edge('ls:AJ', 'ls:QH')
    access = { z: r3(accessCfg.z), fromX: r3(accessCfg.fromX), startNode: 'ls:AS', junctionNode: 'ls:AJ' }
  }

  const out: Record<string, LandsideEdge[]> = {}
  for (const id of Object.keys(nodes)) out[id] = []
  for (const e of edges) out[e.from].push(e)
  return {
    layout: { zoneClearanceM: TRUCK_ZONE_CLEARANCE_M },
    access,
    loop,
    nodes,
    edges,
    out,
    zones,
    stalls,
    stallNode,
    stallJunction,
    stallReverse,
    holding,
    inLanes,
    outLanes,
    oogX,
    gate: {
      queueX,
      queueHeadZ,
      spawnZ: r3(queueHeadZ + 12 * QUEUE_PITCH_M),
      kioskZ,
      entryZ,
      roadInZ,
      roadOutZ,
      westX: laneX(0),
      eastX,
      queueHeadNode: 'ls:QH',
    },
  }
}

const cache = new WeakMap<ScenarioConfig, LandsideGraph>()

/** The (cached) landside graph of a config object. Do not mutate a config after creating a simulation from it. */
export function landsideGraphOf(config: ScenarioConfig): LandsideGraph {
  let g = cache.get(config)
  if (!g) {
    g = buildLandsideGraph(config)
    cache.set(config, g)
  }
  return g
}

/** Route over the landside roads; throws if there is none. */
export function landsideRoute(graph: LandsideGraph, from: string, to: string): string[] {
  const path = shortestPath(graph as PathGraph, from, to)
  if (!path) throw new Error(`No landside route ${from} → ${to}`)
  return path
}
