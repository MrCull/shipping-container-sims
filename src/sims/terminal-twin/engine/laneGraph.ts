/**
 * Waterside lane graph (TT-05): a one-way graph generated from the scenario
 * config, used by SHC routing, conflict-zone reservations and the 3D lane
 * overlay. Pure and deterministic; every edge runs along X or Z.
 *
 * STS cranes travel the whole quay (TT-09), so the STS ground lanes are
 * continuous along it. Layout from water to land (Z grows landside):
 *
 *   STS lanes   one per ground-position lane j, Z = stsGroundLaneZ0M + j × spacing,
 *               one-way +X from before the quay start to past its end. A box
 *               grounded at X lies on lane j at X; an SHC picks it up there.
 *   stations    every `stationSpacingM` along the quay: a down spine at x_k
 *               (westbound apron → lane J … lane 1, nodes `D<k>:<j>`) and an up
 *               spine at x_k + 5 (lane 1 … lane J → westbound apron, `U<k>:<j>`).
 *               SHCs enter a lane at a down spine and leave at an up spine.
 *   westbound apron lane (-X) Z = westboundZ; eastbound (+X) Z = eastboundZ;
 *               crossovers both ways at every apron X (they make the loop).
 *   WTP spurs   eastbound node → pad clear position C → WTP pad P and back. With more rows of pads (`padRows`) the spur
 *               goes on over the front pad to the one behind it: the SHC straddles a box that stands there.
 *   parking     (#160) a parking area west of everything, on land inside the terminal apron for any
 *               SHC count: a two-way aisle (`PA:<row>`) runs landside (+Z) from the eastbound lane at
 *               `parkingAisleOffsetM` west of the westmost apron X, and each row has a spot either side
 *               of it (`S:<shcId>`, `parkingSideM` away along X, rows `parkingPitchM` apart from
 *               `parkingZ`). SHCs drive past parked SHCs on the aisle, never through them.
 *   queue areas (TT-R12, `config.queueAreas`) spurs off the eastbound lane at `queueZ`: a row of spots per
 *               STS (`QS:<stsId>`, near its start gantry X) and per block (`QB:<blockId>`, beside its pads).
 *               Queue spots are rest nodes only (kind 'queue', no conflict zone), like parking.
 *
 * Conflict zones: every apron and spine node (intersections), every STS lane
 * section between two lane nodes (`L<j>@<x>`; the STS reserves the sections it
 * sets a box down in), and each WTP pad with its spur.
 */
import type { CrossingOpen } from './craneClearance'
import type { ApronLayout, ScenarioConfig } from '../scenario/types'
import { HALF_OFFSET_M } from '../scenario/vesselClasses'
import { parsePlaceId } from './twinPositions'

export const DEFAULT_APRON_LAYOUT: ApronLayout = {
  westboundZ: 40,
  eastboundZ: 46,
  padClearZ: 52,
  parkingZ: 54,
  wtpZ: 64,
  padPitchM: 5.5,
  stationSpacingM: 25,
  parkingPitchM: 6,
  parkingAisleOffsetM: 25,
  parkingSideM: 10,
  zoneClearanceM: 4,
  queueZ: 58,
  queuePitchM: 8,
}

/**
 * [A] How far from a box's centre an SHC may turn into or out of its lane: the body swings for about 8 m and must be
 * straight before its legs pass the box (m).
 */
export const BOX_TURN_CLEAR_M = 20
/** [A] How far past the box it took (or set down) an SHC turns out of the lane (m). */
const BOX_EXIT_CLEAR_M = 14

/** Half the length of a WTP pad along Z (m). */
const PAD_HALF_LENGTH_M = 6.5

/** Offset of a station's up spine from its down spine (m). */
const UP_SPINE_OFFSET_M = 5
/** STS lanes start this far before the quay and end this far past it (m). */
const LANE_MARGIN_M = 15
/** One more station (`D-1`, `U-1`) this far west of the first: a way in past a crane at the very start of the quay. */
const WEST_STATION_OFFSET_M = 10

export type LaneNodeKind = 'apron' | 'laneDown' | 'laneUp' | 'padClear' | 'wtpPad' | 'parking' | 'parkingAisle' | 'queue'

export interface LaneNode {
  id: string
  x: number
  z: number
  kind: LaneNodeKind
  /** Conflict zone this node belongs to (null = free). */
  zone: string | null
}

export type LaneEdgeKind = 'apron' | 'crossover' | 'spine' | 'stsLane' | 'wtpSpur' | 'parkingAisle' | 'parkingSpur' | 'queueSpur'

export interface LaneEdge {
  from: string
  to: string
  lengthM: number
  axis: 'x' | 'z'
  kind: LaneEdgeKind
  zone: string | null
  /** A second zone held along the edge: the pad an SHC drives over on its way to or from the pad behind it. */
  overZone?: string
}

export type ConflictZoneKind = 'intersection' | 'stsLane' | 'wtpPad'

export interface ConflictZone {
  id: string
  kind: ConflictZoneKind
  /** Plan rectangle (for overlays). */
  x0: number
  x1: number
  z0: number
  z1: number
}

export interface WtpPadLayout {
  id: string
  blockId: string
  /** Place among the block's pads: the row nearest the quay first. */
  index: number
  /** Row, 0 = nearest the quay. */
  row: number
  x: number
  z: number
}

/** A queue area (TT-R12): where SHCs wait near an STS (empty, for work) or a block (loaded, for a free pad). */
export interface QueueArea {
  id: string
  kind: 'sts' | 'block'
  /** The STS or block id. */
  ownerId: string
  /** Spot node ids, in order of use. */
  nodes: string[]
}

export interface LaneGraph {
  layout: ApronLayout
  nodes: Record<string, LaneNode>
  edges: LaneEdge[]
  /** Outgoing edges per node id, in a deterministic order. */
  out: Record<string, LaneEdge[]>
  zones: Record<string, ConflictZone>
  pads: WtpPadLayout[]
  /** Z of each STS lane (index = ground-position lane). */
  laneZ: number[]
  /** Nodes of each STS lane in driving order (+X): D0, U0, D1, U1, … */
  laneNodes: string[][]
  padNode: Record<string, string>
  padClearNode: Record<string, string>
  /** SHC id → its parking spot node. */
  parkingNode: Record<string, string>
  /** Queue areas (TT-R12), STS areas first. */
  queueAreas: QueueArea[]
  /** Queue spot node id → its area id. */
  queueAreaOf: Record<string, string>
}

export function apronLayout(config: ScenarioConfig): ApronLayout {
  return { ...DEFAULT_APRON_LAYOUT, ...config.apron }
}

export function wtpPadId(blockId: string, index: number): string {
  return `${blockId}-WTP${index + 1}`
}

const r3 = (n: number) => Math.round(n * 1000) / 1000
const apronId = (dir: 'W' | 'E', x: number) => `A${dir}@${r3(x)}`

/** Z of a row of WTP pads (0 = nearest the quay). */
export const padRowZ = (layout: ApronLayout, row: number): number => r3(layout.wtpZ + row * (layout.padRowPitchM ?? 0))
/** Z of the row of WTP pads nearest the stacks. */
export const lastPadRowZ = (layout: ApronLayout): number => padRowZ(layout, (layout.padRows ?? 1) - 1)

/** WTP pads of every block, row by row from the quay, centred on the block across X. */
export function wtpPadLayout(config: ScenarioConfig): WtpPadLayout[] {
  const layout = apronLayout(config)
  const pads: WtpPadLayout[] = []
  for (const b of config.yard?.blocks ?? []) {
    for (let row = 0; row < (layout.padRows ?? 1); row++)
      for (let k = 0; k < b.wtpPads; k++) {
        const index = row * b.wtpPads + k
        pads.push({
          id: wtpPadId(b.id, index),
          blockId: b.id,
          index,
          row,
          x: r3(b.x + (k - (b.wtpPads - 1) / 2) * layout.padPitchM),
          z: padRowZ(layout, row),
        })
      }
  }
  return pads
}

/** An SHC drives over a standing box only with its own box, or its empty spreader, above a high cube (m). */
export const STRADDLE_CARRY_M = 2.9

/** Throws if the STS lanes would run into the apron lanes (too many ground positions for SHCs), or if SHCs cannot drive over the front pads to a second row. */
export function validateLaneLayout(config: ScenarioConfig): void {
  const layout = apronLayout(config)
  const lanes = Math.max(0, ...config.sts.map((s) => s.groundPositions))
  const lastZ = config.layout.stsGroundLaneZ0M + (lanes - 1) * config.layout.stsGroundLaneSpacingM
  if (lanes > 0 && lastZ + 3 > layout.westboundZ)
    throw new Error(
      `With SHCs, STS ground lanes must stay clear of the apron: ${lanes} lanes reach Z ${lastZ} m, ` +
        `the westbound apron lane is at Z ${layout.westboundZ} m (use fewer ground positions per STS)`,
    )
  const { padRows = 1, padRowPitchM = 0, keepClear } = layout
  if (!Number.isInteger(padRows) || padRows < 1) throw new Error(`apron.padRows must be a whole number from 1, not ${padRows}`)
  if (padRows === 1) return
  if (padRowPitchM < 2 * PAD_HALF_LENGTH_M) throw new Error(`apron.padRowPitchM must be at least ${2 * PAD_HALF_LENGTH_M} m, so that two pads do not overlap (it is ${padRowPitchM} m)`)
  const carryM = config.kinematics.shc?.liftHeightM ?? 0
  if (!keepClear || carryM < STRADDLE_CARRY_M)
    throw new Error(`More than one row of WTP pads needs apron.keepClear and SHCs that carry a box at least ${STRADDLE_CARRY_M} m up (kinematics.shc.liftHeightM is ${carryM} m): they drive over the front pads`)
}

export function buildLaneGraph(config: ScenarioConfig): LaneGraph {
  const layout = apronLayout(config)
  const nodes: Record<string, LaneNode> = {}
  const edges: LaneEdge[] = []
  const zones: Record<string, ConflictZone> = {}
  const { stsGroundLaneZ0M: z0, stsGroundLaneSpacingM: dz } = config.layout
  const lanes = Math.max(0, ...config.sts.map((s) => s.groundPositions))
  const graph: LaneGraph = {
    layout,
    nodes,
    edges,
    out: {},
    zones,
    pads: wtpPadLayout(config),
    laneZ: Array.from({ length: lanes }, (_, j) => z0 + j * dz),
    laneNodes: Array.from({ length: lanes }, () => []),
    padNode: {},
    padClearNode: {},
    parkingNode: {},
    queueAreas: [],
    queueAreaOf: {},
  }
  const half = 2
  const node = (id: string, x: number, z: number, kind: LaneNodeKind, zone: string | null) => {
    nodes[id] = { id, x: r3(x), z: r3(z), kind, zone }
    if (zone === id) zones[id] = { id, kind: 'intersection', x0: x - half, x1: x + half, z0: z - half, z1: z + half }
  }
  const edge = (from: string, to: string, kind: LaneEdgeKind, zone: string | null = null, overZone?: string) => {
    const a = nodes[from]
    const b = nodes[to]
    if (a.x !== b.x && a.z !== b.z) throw new Error(`Lane edge ${from} → ${to} is not axis-aligned`)
    edges.push({ from, to, lengthM: r3(Math.abs(b.x - a.x) + Math.abs(b.z - a.z)), axis: a.z === b.z ? 'x' : 'z', kind, zone, ...(overZone ? { overZone } : {}) })
  }

  // Stations along the quay.
  const stations: number[] = []
  if (lanes > 0) {
    stations.push(-LANE_MARGIN_M - WEST_STATION_OFFSET_M)
    for (let x = -LANE_MARGIN_M; ; x += layout.stationSpacingM) {
      stations.push(r3(x))
      if (x >= config.quay.lengthM + LANE_MARGIN_M) break
    }
  }

  // Apron X positions: spines, pads, the parking aisle.
  const xs = new Set<number>()
  for (const x of stations) {
    xs.add(x)
    xs.add(r3(x + UP_SPINE_OFFSET_M))
  }
  for (const p of graph.pads) xs.add(p.x)
  const shcs = config.shcs ?? []
  // The parking area keeps its distance from the regular stations; the extra one lies between them and the aisle.
  const westmost = Math.min(...[...xs].filter((x) => stations.length === 0 || x >= -LANE_MARGIN_M), Infinity)
  // #160: one aisle into a parking area that grows landside (+Z) with the fleet, two spots per row (east side first).
  const aisleX = r3((Number.isFinite(westmost) ? westmost : 0) - layout.parkingAisleOffsetM)
  const parkingRowZ = (row: number) => r3(layout.parkingZ + row * layout.parkingPitchM)
  const parkingSpot = (i: number) => ({ row: Math.floor(i / 2), x: r3(aisleX + (i % 2 === 0 ? 1 : -1) * layout.parkingSideM) })
  if (shcs.length > 0) xs.add(aisleX)
  // Queue areas (TT-R12): rows of spots clear of every pad column and of each other.
  const qa = config.queueAreas
  const takenX: number[] = graph.pads.map((p) => p.x)
  const queueXs = (want: number, count: number): number[] => {
    const out: number[] = []
    let x = want
    const clear = (v: number) => takenX.every((t) => Math.abs(t - v) >= layout.queuePitchM * 0.75)
    for (let k = 0; k < count; k++) {
      while (!clear(x)) x += layout.queuePitchM
      out.push(r3(x))
      takenX.push(x)
      x += layout.queuePitchM
    }
    return out
  }
  // `queueReachM`: the nearest room either way, or no spot; the nearest free place is the wanted one or right beside a taken one
  const nearestQueueX = (want: number, reachM: number): number | null => {
    const clearM = layout.queuePitchM * 0.75
    let best: number | null = null
    for (const v of [want, ...takenX.flatMap((t) => [t - clearM, t + clearM])]) {
      const awayM = Math.abs(v - want)
      if (awayM > reachM || v < 0 || v > config.quay.lengthM || (best !== null && awayM >= Math.abs(best - want))) continue
      if (takenX.every((t) => Math.abs(t - v) >= clearM - 1e-6)) best = v
    }
    return best
  }
  const spots = (want: number, count: number): number[] => (layout.queueReachM === undefined ? queueXs(want, count) : [])
  const queuePlan: { id: string; kind: 'sts' | 'block'; owner: string; want: number; xs: number[] }[] = []
  if (shcs.length > 0 && qa) {
    for (const s of config.sts) {
      const n = qa.stsCapacity ?? 0
      if (n > 0) queuePlan.push({ id: `QS:${s.id}`, kind: 'sts', owner: s.id, want: s.gantryX + layout.queuePitchM, xs: spots(s.gantryX + layout.queuePitchM, n) })
    }
    for (const b of config.yard?.blocks ?? []) {
      const n = qa.blockCapacity ?? 0
      const east = b.x + (b.wtpPads / 2) * layout.padPitchM + layout.queuePitchM / 2
      if (n > 0) queuePlan.push({ id: `QB:${b.id}`, kind: 'block', owner: b.id, want: east, xs: spots(east, n) })
    }
  }
  if (layout.queueReachM !== undefined) {
    // room is short, so the areas take turns, blocks first: a loaded SHC waits for a pad only at a block's spot, an empty one at any
    const turns = [...queuePlan.filter((q) => q.kind === 'block'), ...queuePlan.filter((q) => q.kind === 'sts')]
    for (let k = 0; k < Math.max(qa?.stsCapacity ?? 0, qa?.blockCapacity ?? 0); k++)
      for (const q of turns) {
        if (k >= ((q.kind === 'sts' ? qa?.stsCapacity : qa?.blockCapacity) ?? 0)) continue
        const x = nearestQueueX(q.want, layout.queueReachM)
        if (x === null) continue
        q.xs.push(r3(x))
        takenX.push(x)
      }
  }
  for (const q of queuePlan) for (const x of q.xs) xs.add(x)
  const sorted = [...xs].sort((a, b) => a - b)

  for (const x of sorted) {
    node(apronId('W', x), x, layout.westboundZ, 'apron', apronId('W', x))
    node(apronId('E', x), x, layout.eastboundZ, 'apron', apronId('E', x))
  }
  for (let i = 0; i + 1 < sorted.length; i++) {
    edge(apronId('E', sorted[i]), apronId('E', sorted[i + 1]), 'apron')
    edge(apronId('W', sorted[i + 1]), apronId('W', sorted[i]), 'apron')
  }
  for (const x of sorted) {
    edge(apronId('W', x), apronId('E', x), 'crossover')
    edge(apronId('E', x), apronId('W', x), 'crossover')
  }

  // STS lanes and spines.
  stations.forEach((x, i) => {
    const k = i - 1
    for (let j = 0; j < lanes; j++) {
      node(`D${k}:${j + 1}`, x, graph.laneZ[j], 'laneDown', `D${k}:${j + 1}`)
      node(`U${k}:${j + 1}`, x + UP_SPINE_OFFSET_M, graph.laneZ[j], 'laneUp', `U${k}:${j + 1}`)
      graph.laneNodes[j].push(`D${k}:${j + 1}`, `U${k}:${j + 1}`)
    }
    edge(apronId('W', x), `D${k}:${lanes}`, 'spine')
    for (let j = lanes; j > 1; j--) edge(`D${k}:${j}`, `D${k}:${j - 1}`, 'spine')
    for (let j = 1; j < lanes; j++) edge(`U${k}:${j}`, `U${k}:${j + 1}`, 'spine')
    edge(`U${k}:${lanes}`, apronId('W', r3(x + UP_SPINE_OFFSET_M)), 'spine')
  })
  graph.laneNodes.forEach((list, j) => {
    for (let i = 0; i + 1 < list.length; i++) {
      const a = nodes[list[i]]
      const b = nodes[list[i + 1]]
      const zone = `L${j + 1}@${a.x}`
      zones[zone] = { id: zone, kind: 'stsLane', x0: a.x + half, x1: b.x - half, z0: a.z - 1.5, z1: a.z + 1.5 }
      edge(a.id, b.id, 'stsLane', zone)
    }
  })

  // WTP spurs.
  for (const p of graph.pads) {
    const pad = `P:${p.id}`
    if (p.row > 0) {
      const front = graph.pads.find((o) => o.blockId === p.blockId && o.row === p.row - 1 && o.x === p.x)!
      const frontPad = graph.padNode[front.id]
      node(pad, p.x, p.z, 'wtpPad', p.id)
      zones[p.id] = { id: p.id, kind: 'wtpPad', x0: p.x - 1.6, x1: p.x + 1.6, z0: p.z - PAD_HALF_LENGTH_M, z1: p.z + PAD_HALF_LENGTH_M }
      graph.padNode[p.id] = pad
      graph.padClearNode[p.id] = graph.padClearNode[front.id]
      edge(frontPad, pad, 'wtpSpur', p.id, front.id)
      edge(pad, frontPad, 'wtpSpur', p.id, front.id)
      continue
    }
    const c = `C:${p.id}`
    node(c, p.x, layout.padClearZ, 'padClear', null)
    node(pad, p.x, p.z, 'wtpPad', p.id)
    zones[p.id] = { id: p.id, kind: 'wtpPad', x0: p.x - 1.6, x1: p.x + 1.6, z0: layout.padClearZ, z1: p.z + PAD_HALF_LENGTH_M }
    graph.padNode[p.id] = pad
    graph.padClearNode[p.id] = c
    edge(apronId('E', p.x), c, 'wtpSpur')
    edge(c, pad, 'wtpSpur', p.id)
    edge(pad, c, 'wtpSpur', p.id)
    edge(c, apronId('E', p.x), 'wtpSpur')
  }

  // Parking area (#160): the aisle, both ways, then a spur either side of each aisle node.
  const rows = Math.ceil(shcs.length / 2)
  let prev = apronId('E', aisleX)
  for (let row = 0; row < rows; row++) {
    const id = `PA:${row + 1}`
    node(id, aisleX, parkingRowZ(row), 'parkingAisle', null)
    edge(prev, id, 'parkingAisle')
    edge(id, prev, 'parkingAisle')
    prev = id
  }
  shcs.forEach((shc, i) => {
    const { row, x } = parkingSpot(i)
    const id = `S:${shc.id}`
    node(id, x, parkingRowZ(row), 'parking', null)
    graph.parkingNode[shc.id] = id
    edge(`PA:${row + 1}`, id, 'parkingSpur')
    edge(id, `PA:${row + 1}`, 'parkingSpur')
  })

  // Queue spots (TT-R12).
  for (const q of queuePlan) {
    const area: QueueArea = { id: q.id, kind: q.kind, ownerId: q.owner, nodes: [] }
    q.xs.forEach((x, k) => {
      const id = `${q.id}:${k + 1}`
      node(id, x, layout.queueZ, 'queue', null)
      edge(apronId('E', x), id, 'queueSpur')
      edge(id, apronId('E', x), 'queueSpur')
      area.nodes.push(id)
      graph.queueAreaOf[id] = q.id
    })
    graph.queueAreas.push(area)
  }

  for (const id of Object.keys(nodes)) graph.out[id] = []
  for (const e of edges) graph.out[e.from].push(e)
  return graph
}

/**
 * How an SHC reaches a box at `x` on STS lane `lane` (0-based): enter at the
 * last open down spine before it, drive +X, leave at the first open up spine after it
 * (`open`: crossings no crane stands in, `craneClearance.ts`).
 * `walk` = lane nodes from entry to exit; the box lies between `walk[before]`
 * and `walk[before + 1]`.
 */
export function laneAccess(graph: LaneGraph, lane: number, x: number, open: CrossingOpen = () => true): { walk: string[]; before: number } {
  const list = graph.laneNodes[lane]
  if (!list || list.length === 0) throw new Error(`No STS lane ${lane + 1} in the lane graph`)
  const at = (id: string) => graph.nodes[id].x
  const { keepClear } = graph.layout
  let entry = 0
  for (let i = 0; i < list.length; i += 2) if (at(list[i]) <= x - (keepClear ? BOX_TURN_CLEAR_M : 1) && open(at(list[i]), graph.laneZ[lane])) entry = i
  let exit = list.length - 1
  for (let i = list.length - 1; i >= 1; i -= 2) if (at(list[i]) >= x + (keepClear ? BOX_EXIT_CLEAR_M : 1) && open(at(list[i]), graph.laneZ[lane])) exit = i
  const walk = list.slice(entry, exit + 1)
  let before = 0
  for (let i = 0; i < walk.length - 1; i++) if (at(walk[i]) <= x) before = i
  return { walk, before }
}

/**
 * Shortest route `from` → `to` that crosses the crane rails at open crossings only. An SHC in a lane drives on to the
 * first open up spine; one bound for a lane goes in at the spine it was given. Null if unreachable.
 */
export function laneRoute(graph: LaneGraph, from: string, to: string, open: CrossingOpen): string[] | null {
  if (from === to) return [from]
  const { nodes } = graph
  const J = graph.laneZ.length - 1
  const at = (id: string): { lane: number; i: number } => {
    const lane = graph.laneNodes.findIndex((list) => list.includes(id))
    return { lane, i: graph.laneNodes[lane].indexOf(id) }
  }
  const out: string[] = []
  let start = from
  if (nodes[from].kind === 'laneUp' || nodes[from].kind === 'laneDown') {
    const { lane, i } = at(from)
    const list = graph.laneNodes[lane]
    let exit = i
    while (exit < list.length - 1 && !(nodes[list[exit]].kind === 'laneUp' && open(nodes[list[exit]].x, nodes[from].z))) exit++
    out.push(...list.slice(i, exit + 1))
    for (let j = lane + 1; j <= J; j++) out.push(graph.laneNodes[j][exit])
    start = apronId('W', nodes[list[exit]].x)
  }
  const tail: string[] = []
  let end = to
  if (nodes[to].kind === 'laneDown') {
    const { lane, i } = at(to)
    for (let j = J; j >= lane; j--) tail.push(graph.laneNodes[j][i])
    end = apronId('W', nodes[to].x)
  }
  const middle = shortestPath(graph, start, end)
  return middle && [...out, ...middle, ...tail]
}

/** Where a box stands on a WTP pad: the pad, or one half of it (`<pad>a` waterside, `<pad>f` landside). `zone` is the pad's conflict zone. */
export function padPlace(graph: LaneGraph, id: string): { id: string; zone: string; blockId: string; x: number; z: number } | null {
  const { placeId, half } = parsePlaceId(id)
  const pad = graph.pads.find((p) => p.id === placeId)
  return pad ? { id, zone: pad.id, blockId: pad.blockId, x: pad.x, z: pad.z + (half === null ? 0 : half === 'aft' ? -HALF_OFFSET_M : HALF_OFFSET_M) } : null
}

/** Conflict zones (lane sections and lane nodes) of STS lane `lane` within `halfLength` of `x`. */
export function laneZonesAt(graph: LaneGraph, lane: number, x: number, halfLength: number): string[] {
  const list = graph.laneNodes[lane] ?? []
  const lo = x - halfLength
  const hi = x + halfLength
  const out: string[] = []
  for (let i = 0; i < list.length; i++) {
    const a = graph.nodes[list[i]]
    if (a.x >= lo && a.x <= hi && a.zone) out.push(a.zone)
    const b = list[i + 1] ? graph.nodes[list[i + 1]] : null
    if (b && a.x < hi && b.x > lo) out.push(`L${lane + 1}@${a.x}`)
  }
  return out
}

/** What path finding needs of a graph: waterside lane graph and landside road graph both satisfy it. */
export interface PathGraph {
  nodes: Record<string, { x: number; z: number }>
  out: Record<string, { from: string; to: string; lengthM: number; costM?: number; zone: string | null; overZone?: string }[]>
}

const graphCache = new WeakMap<ScenarioConfig, LaneGraph>()
const pathCache = new WeakMap<PathGraph, Map<string, string[] | null>>()

/** The (cached) lane graph of a config object. */
export function laneGraphOf(config: ScenarioConfig): LaneGraph {
  let g = graphCache.get(config)
  if (!g) {
    g = buildLaneGraph(config)
    graphCache.set(config, g)
  }
  return g
}

/** A path graph in numbers: nodes in the order of their ids, so that a tie between ids is one between numbers. */
interface GraphIndex {
  ids: string[]
  at: Map<string, number>
  /** Ways out of node n: `to` and `cost` from `first[n]` to `first[n + 1]`. */
  first: Int32Array
  to: Int32Array
  cost: Float64Array
  searches: Map<number, Search>
}

/** Dijkstra from one node, as far as it was needed until now: the next goal goes on from there. */
interface Search {
  dist: Float64Array
  prev: Int32Array
  settled: Uint8Array
  /** Binary heap by distance, then node. */
  heap: { d: number; n: number }[]
}

const indexCache = new WeakMap<PathGraph, GraphIndex>()

function indexOf(graph: PathGraph): GraphIndex {
  let index = indexCache.get(graph)
  if (index) return index
  const ids = Object.keys(graph.nodes).sort((a, b) => (a < b ? -1 : 1))
  const at = new Map(ids.map((id, n) => [id, n]))
  const ways = ids.map((id) => graph.out[id])
  const first = new Int32Array(ids.length + 1)
  ways.forEach((out, n) => (first[n + 1] = first[n] + out.length))
  const all = ways.flat()
  index = { ids, at, first, to: Int32Array.from(all, (e) => at.get(e.to)!), cost: Float64Array.from(all, (e) => e.costM ?? e.lengthM), searches: new Map() }
  indexCache.set(graph, index)
  return index
}

function searchFrom(index: GraphIndex, start: number): Search {
  let search = index.searches.get(start)
  if (search) return search
  const size = index.ids.length
  search = { dist: new Float64Array(size).fill(Infinity), prev: new Int32Array(size).fill(-1), settled: new Uint8Array(size), heap: [{ d: 0, n: start }] }
  search.dist[start] = 0
  index.searches.set(start, search)
  return search
}

function settle({ first, to, cost }: GraphIndex, { dist, prev, settled, heap }: Search, goal: number): void {
  const less = (a: number, b: number) => heap[a].d < heap[b].d || (heap[a].d === heap[b].d && heap[a].n < heap[b].n)
  const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b], heap[a]])
  while (!settled[goal] && heap.length > 0) {
    const { d, n } = heap[0]
    const last = heap.pop()!
    if (heap.length > 0) {
      heap[0] = last
      for (let i = 0; ; ) {
        let m = i
        for (let child = 2 * i + 1; child <= 2 * i + 2; child++) if (child < heap.length && less(child, m)) m = child
        if (m === i) break
        swap(i, m)
        i = m
      }
    }
    if (settled[n]) continue
    settled[n] = 1
    for (let e = first[n]; e < first[n + 1]; e++) {
      const next = d + cost[e]
      const node = to[e]
      if (next >= dist[node] - 1e-9) continue
      dist[node] = next
      prev[node] = n
      heap.push({ d: next, n: node })
      for (let i = heap.length - 1; i > 0; ) {
        const parent = (i - 1) >> 1
        if (!less(i, parent)) break
        swap(i, parent)
        i = parent
      }
    }
  }
}

/** Shortest path (node ids, inclusive) by length (an edge's `costM` when it has one); ties broken by node id. Null if unreachable. */
export function shortestPath(graph: PathGraph, from: string, to: string): string[] | null {
  let cache = pathCache.get(graph)
  if (!cache) {
    cache = new Map()
    pathCache.set(graph, cache)
  }
  const key = `${from}>${to}`
  if (cache.has(key)) return cache.get(key) ?? null
  if (!graph.nodes[from] || !graph.nodes[to]) throw new Error(`shortestPath: unknown node ${graph.nodes[from] ? to : from}`)
  const index = indexOf(graph)
  const goal = index.at.get(to)!
  const search = searchFrom(index, index.at.get(from)!)
  settle(index, search, goal)
  let path: string[] | null = null
  if (search.settled[goal]) {
    path = []
    for (let n = goal; n !== -1; n = search.prev[n]) path.push(index.ids[n])
    path.reverse()
  }
  cache.set(key, path)
  return path
}

export function pathLength(graph: PathGraph, path: string[]): number {
  let total = 0
  for (let i = 1; i < path.length; i++) {
    const a = graph.nodes[path[i - 1]]
    const b = graph.nodes[path[i]]
    total += Math.abs(b.x - a.x) + Math.abs(b.z - a.z)
  }
  return r3(total)
}

/** The edge from → to (throws if absent). */
export function edgeBetween<G extends PathGraph>(graph: G, from: string, to: string): G['out'][string][number] {
  const e = graph.out[from]?.find((x) => x.to === to)
  if (!e) throw new Error(`No lane edge ${from} → ${to}`)
  return e
}
