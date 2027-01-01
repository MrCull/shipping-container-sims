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
 *   RO westbound ◄──────────────────────────────────────── loop  z = roadOutZ
 *   RI eastbound ──┬───────────────────┬──┬────────────►  at    z = roadInZ
 *                  └─►──┬───────┬──S───┘  └─►── next      the    z = laneZ (manoeuvring lane, one per block)
 *                       │ spur  │ spur        block       end
 *                      stall   stall    S = a stall's set-up point
 *
 * Reversing in (#455): ──────►┬────────S   drive along the lane past the junction to S, pause,
 *                             │◄───────┘   back west to the junction, then
 *                             ▼            back down the spur; out cab first.
 *
 * An inbound truck leaves its in lane onto the eastbound road, turns into the manoeuvring lane in front of its block and
 * drives past the junction of its stall to the stall's set-up point (`setupM` further east, #455). There it pauses to line
 * up, then reverses into the stall in two legs: west along the lane back to the junction, then down the spur (the edge
 * pair of `stallReverse`, never used for routing). All of that is off the road, so other trucks drive past. After the
 * interchange it drives out forwards, cab first, along the lane and back onto the inbound road, round the loop at the
 * east end and west along the outbound road to an out lane.
 * With an access road (TTI, #146) trucks come from the south along z = access.z
 * and turn right (-z) into the queue road at the gate. The out-of-gauge (OOG) lane between the
 * in and out lanes is drawn but never used.
 * With `gate.outAt: 'far-end'` (#601) there is no outbound road and no loop: the one road runs on past the last block to the
 * out lanes, which leave it towards +Z there, and may go on along an exit road (`landside.exitRoad`).
 * With terminal tractors for the trains (`rail.carriers`, #600) that road becomes a loop: from the last block a lane leads back
 * west beside the track, past a bay for every tractor, and joins the road again before the first block (`LandsideGraph.track`).
 * With `gate.end: 'high-x'` (#602) the gate stands at the other end: the graph is built the same way from the blocks seen in a
 * mirror and turned back at the end, so "east" and "west" above change places, and trucks keep right where they kept left. `dir` tells the two apart.
 * With cassettes for the trains (`rail.gantries`, #602) a rail terminal with a road of its own lies landside of the truck road: `cassetteYard.ts`.
 * With `truckRoad: 'stepped'` the roads and lanes move towards the quay past a wide gap, where the blocks beyond it are shorter.
 */
import { buildCassetteYard, cassettesOf, yardWays, type LegCrossing, type YardWays } from './cassetteYard'
import { HANDOVER_ID, handoverPlaces, RAIL_ROW_ID, type LandPadLayout } from './landCarrierGraph'
import { shortestPath, type PathGraph } from './laneGraph'
import { blockSpecs, transferStallLayout, type TransferStallLayout } from './yardLayout'
import type { GateConfig, RailTractorsConfig, ScenarioConfig, StallReverseConfig } from '../scenario/types'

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
/**
 * [A] Distance between consecutive trucks of the gate queue, box centre to box centre (m). A truck is 16.3 m long, and one with a single
 * 20 ft box stands 3.1 m further back than the centre of that box: this leaves 1.6 m behind it, and 4.7 m between two others.
 */
export const QUEUE_PITCH_M = 21
/** Trucks appear this far from the head of the queue without an access road (m). */
const QUEUE_RUNUP_M = 228
/** The queue leaves the turn off the access road free: no truck stands nearer the corner than this, on the terminal road and on the access road (m). */
const QUEUE_CORNER_M = { before: 11, after: 14 }
/** [A] Distance a vehicle reserves before and after a conflict point (m): roughly a truck length. */
export const TRUCK_ZONE_CLEARANCE_M = 10
/** Front of a truck's cab ahead of its centre, the box centre (m). */
export const TRUCK_FRONT_M = 9.5
/** Half the width of a terminal road as drawn (m). */
export const ROAD_HALF_WIDTH_M = 3.5
/** Turning radius of a tractor and trailer, at the centre of its box (m): the turnaround, and every corner as drawn (`modules/truckPath.ts`). */
export const TRUCK_TURN_RADIUS_M = 12
/**
 * From a stall centre to the centre line of the manoeuvring lane (m): room to swing round at `TRUCK_TURN_RADIUS_M` clear of
 * the trucks in the stalls beside. A parked truck's cab stops 3.5 m short of the lane's edge.
 */
const LANE_GAP_M = ROAD_HALF_WIDTH_M + TRUCK_FRONT_M + 3.5
/** From the manoeuvring lane to the inbound road, centre lines (m): a cab swinging round into a stall reaches 2.7 m out, the road edge is 4.5 m out. */
const LANE_TO_ROAD_M = 8
/** A block's manoeuvring lane leaves the road this far west of its first stall and joins it again this far east of its last (m). */
const LANE_IN_M = 6
const LANE_OUT_M = 19
/** [A] A truck leaving a holding position backs this far west along the road before it drives off east (m). */
const HOLDING_BACK_M = 12
/** [A] Clearance on the lane links and the loop (m): trucks cut those corners, so they are nearer each other than the road distance says. */
const TURN_CLEARANCE_M = 13
/** Between the centre lines of the two roads (m). */
const ROAD_PITCH_M = 8
/** [A] Longest conflict zone on the two roads (m): longer sections are cut into pieces so trucks leaving pipeline (about the inbound stall pitch). */
export const OUT_ROAD_SECTION_M = 40
/** Gate kiosks sit this far landside of the outbound road, lane entries / exits this far (m). */
const KIOSK_DZ = 14
const ENTRY_DZ = 26
/** The head of the queue stands this far before the lane entries (m): a truck that swings over to its lane passes clear of the one at the kiosk beside. */
const QUEUE_HEAD_DZ = 11
const DESPAWN_DZ = 60
/** From the last manoeuvring lane's end to the first out lane at the far end of the road (m, #601): a truck back on the road can still turn off into it. */
const FAR_EXIT_GAP_M = TRUCK_TURN_RADIUS_M
/** An exit road ends this far before the middle of the access road (m): the trucks stop being drawn at its edge, clear of the ones coming in. */
const EXIT_ROAD_GAP_M = 22
/** [A] From a gate at the far end to where trucks vanish at least (m): the cab is through it before the truck goes. */
const WAY_OUT_MIN_M = 10
/** Distance west of the first block that the gate cluster ends (m). */
const GATE_WEST_GAP_M = 40
/** A stepped road (#602) moves only where it gains at least two truck corners, and turns this far before the first lane beyond the gap (m). */
const ROAD_STEP_MIN_M = 2 * TRUCK_TURN_RADIUS_M
const ROAD_STEP_BEFORE_M = ROAD_PITCH_M + 2 * TRUCK_TURN_RADIUS_M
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
/**
 * The turnaround (#146), metres: trucks swing round a half circle, whose far side lies this far beyond the end of the
 * roads, then ease back down to the outbound road round `LOOP_RETURN_M`.
 */
const LOOP_REACH_M = 30
const LOOP_RETURN_M = 2

/** From the truck road to the tractors' lane beside the track, centre lines (m, #600): two turns, one after the other. */
const TRACK_LANE_DZ = 2 * TRUCK_TURN_RADIUS_M
/** The tractors' lane joins the truck road this far west of the first block's own lane (m): a turn, and the trailer straight again. */
const TRACK_ON_GAP_M = 17
/** From that lane to the row of bays (m), from a bay to its ways in and out (m), and from one bay to the next (m). */
const BAY_DZ = LANE_TO_ROAD_M
export const BAY_WAY_M = 17
export const TRACTOR_BAY_PITCH_M = 40

/** The terminal tractors that run boxes between the blocks and the track (#600), or null when shuttle carriers do or no trains come. */
export const railTractorsOf = (config: Pick<ScenarioConfig, 'rail'>): RailTractorsConfig | null => (config.rail?.carriers?.kind === 'tractors' ? config.rail.carriers : null)

/** `TT1`, `TT2`, …: told apart from the trucks that come in by the gate (`T0001`, …). */
export const railTractorId = (index: number): string => `TT${index + 1}`
/** The terminal's own trailers for the trains: tractors with a fixed trailer (`TT1`) and cassettes (`CS1`, #602). */
export const isRailTractorId = (id: string): boolean => /^(TT|CS)\d+$/.test(id)
export const cassetteId = (index: number): string => `CS${index + 1}`
export const isCassetteId = (id: string): boolean => /^CS\d+$/.test(id)
export const cassetteTractorId = (index: number): string => `TL${index + 1}`
export const isCassetteTractorId = (id: string): boolean => /^TL\d+$/.test(id)
/** A gantry over the tracks (#602); reach stackers are `RS1` up. */
export const isRailGantryId = (id: string): boolean => /^RG\d+$/.test(id)
/** Any of the rail terminal's own vehicles on the ground, as the scene names them. */
export const isRailVehicleId = (id: string): boolean => isRailTractorId(id) || isCassetteTractorId(id)

export type LandsideNodeKind = 'road' | 'lane' | 'access' | 'loop' | 'queue' | 'inEntry' | 'inKiosk' | 'outKiosk' | 'outExit' | 'exitRoad' | 'despawn' | 'stall' | 'holding' | 'bay'

export interface LandsideNode {
  id: string
  x: number
  z: number
  kind: LandsideNodeKind
  zone: string | null
}

export interface LandsideEdge {
  from: string
  to: string
  lengthM: number
  /** What routing counts the edge as (m), when not its length: the manoeuvring lanes count more, so through traffic keeps to the road. */
  costM?: number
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
  /** A truck leaves in reverse: out of the spur and back west along the road to the last of these nodes, then east forwards. */
  backOut: string[]
}

/** A straight part of the truck road, in driving order from the gate; more than one only with `landside.truckRoad: 'stepped'`. */
export interface RoadStretch {
  laneZ: number
  roadInZ: number
  roadOutZ: number
  /** Where the inbound and the outbound road reach this stretch, coming from the gate; the gate's end of them for the first. */
  inX: number
  outX: number
}

export interface LandsideGraph {
  /** Which way trucks drive away from the gate along the inbound road: 1 = +X, -1 = -X (`gate.end: 'high-x'`). */
  dir: 1 | -1
  /** The truck road from the gate to its far end. `gate.roadInZ` and `roadOutZ` are those of the first stretch. */
  stretches: RoadStretch[]
  /** `clearanceM`: zones with their own clearance (the lane links and the loop). */
  layout: { zoneClearanceM: number; clearanceM: Record<string, number> }
  /** The access road (#146): trucks enter at `ls:AS` and turn right (-z) into the terminal road at `ls:AJ`; null = they spawn on the terminal road. */
  access: { z: number; fromX: number; startNode: string; junctionNode: string } | null
  /** The out lanes stand at the far end of the one truck road, away from the in lanes (#601, `gate.outAt`). */
  farExit: boolean
  /** The road behind those out lanes (`landside.exitRoad`): south along `z` to `toX`, landward to `endZ`; null = trucks vanish behind the gate. */
  exitRoad: { z: number; toX: number; endZ: number } | null
  /**
   * The way of the terminal tractors along the track (#600), null without them: a one-way lane west at `laneZ`, off the truck road
   * at `offX` and back onto it at `onX`, and beside it a bay per tractor, west to east. A bay is a place in the row beside the track (`RL<n>`).
   */
  track: { laneZ: number; onX: number; offX: number; bays: (LandPadLayout & { nodeId: string })[]; legCrossings?: LegCrossing[] } | null
  /** `track` is the road of a rail terminal with cassettes (#602, `cassetteYard.ts`) and ends here; null otherwise. */
  yardEndX: number | null
  /** The turnaround at the far end of the terminal road (#146): its corners in driving order. Empty with a handover area beside the gate (#577) or `farExit`. */
  loop: { x: number; z: number; nodeId: string }[]
  nodes: Record<string, LandsideNode>
  edges: LandsideEdge[]
  out: Record<string, LandsideEdge[]>
  zones: Record<string, LandsideZone>
  stalls: TransferStallLayout[]
  /** Stall id → its node (the truck centre when parked). */
  stallNode: Record<string, string>
  /** The manoeuvring lanes, one per block with stalls: where they leave the road and join it again. */
  lanes: { blockId: string; inX: number; outX: number; z: number }[]
  /** Stall id → the manoeuvring lane node its spur starts at. */
  stallJunction: Record<string, string>
  /**
   * Stall id → its reverse-in (#455): the set-up node on the manoeuvring lane `setupM` east of the junction, the edge pair the
   * truck backs along (west along the lane to the junction, then down the spur; not in `out`, so no route uses them),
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
    /** Z where trucks appear without an access road; further out when the queue reaches that far (`engine/gateQueue.ts`). */
    spawnZ: number
    kioskZ: number
    entryZ: number
    roadInZ: number
    /** The outbound road; the inbound one with `farExit`, where there is only one. */
    roadOutZ: number
    /** The gate's end of the truck road, and its far end: west and east as in the plan above, the other way round with `dir` -1. */
    westX: number
    eastX: number
    /** The single node trucks start the trip to a lane from. */
    queueHeadNode: string
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000
const roadId = (dir: 'I' | 'O', x: number) => `ls:R${dir}@${r3(x)}`
const laneId = (x: number) => `ls:M@${r3(x)}`

/** Along the queue from its head to the turn off the access road (m); without an access road it never turns. */
export const queueCornerM = (g: LandsideGraph): number => (g.access ? r3(g.access.z - g.gate.queueHeadZ) : Infinity)

/** How far queue slot `index` (0 = the head) is from the head, along the way trucks come (m). */
export function queueSlotM(g: LandsideGraph, index: number): number {
  const beforeCorner = Math.max(0, Math.floor((queueCornerM(g) - QUEUE_CORNER_M.before) / QUEUE_PITCH_M))
  return index <= beforeCorner ? index * QUEUE_PITCH_M : r3(queueCornerM(g) + QUEUE_CORNER_M.after + (index - beforeCorner - 1) * QUEUE_PITCH_M)
}

/**
 * Where queue slot `index` stands. The queue lies along the terminal road at the gate's queue X; with an access road (#146)
 * a queue longer than the terminal road backs up along the access road (south, +x) instead of running on past it.
 */
export function queueSlotAt(g: LandsideGraph, index: number): { x: number; z: number } {
  const m = queueSlotM(g, index)
  if (!g.access || m <= queueCornerM(g)) return { x: g.gate.queueX, z: r3(g.gate.queueHeadZ + m) }
  return { x: r3(g.gate.queueX + g.dir * (m - queueCornerM(g))), z: g.access.z }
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
  const dir: 1 | -1 = gate.end === 'high-x' && handoverPlaces(config).length === 0 ? -1 : 1
  /** World X to the X this function works in, where the gate always stands at the low end, and back. */
  const flip = (x: number) => (dir === 1 ? x : 0 - x)
  const blocks = blockSpecs(config)
    .map((b) => ({ ...b, x: flip(b.x) }))
    .sort((a, b) => (dir === 1 ? 0 : a.x - b.x))
  // #577: with a handover area every stall is a truck place beside the gate, whatever the block
  const handover = handoverPlaces(config)
  const stalls = handover.length > 0 ? handover : blockSpecs(config).flatMap(transferStallLayout).map((s) => ({ ...s, x: flip(s.x) }))
  const nodes: Record<string, LandsideNode> = {}
  const edges: LandsideEdge[] = []
  const zones: Record<string, LandsideZone> = {}
  const node = (id: string, x: number, z: number, kind: LandsideNodeKind, zone: string | null) => {
    nodes[id] = { id, x: r3(x), z: r3(z), kind, zone }
  }
  const edge = (from: string, to: string, zone: string | null = null, costFactor = 1) => {
    const a = nodes[from]
    const b = nodes[to]
    if (a.x !== b.x && a.z !== b.z) throw new Error(`Landside edge ${from} → ${to} is not axis-aligned`)
    const lengthM = r3(Math.abs(b.x - a.x) + Math.abs(b.z - a.z))
    edges.push({ from, to, lengthM, ...(costFactor === 1 ? {} : { costM: lengthM * costFactor }), axis: a.z === b.z ? 'x' : 'z', zone })
  }
  const zone = (id: string, kind: LandsideZone['kind'], x0: number, x1: number, z0: number, z1: number) => {
    zones[id] = { id, kind, x0: r3(x0), x1: r3(x1), z0: r3(z0), z1: r3(z1) }
  }

  // the block runs a stretch of the road serves: one, or with steps a new one past each wide gap where all blocks beyond end nearer the quay
  const byBlock = blocks.map((b) => stalls.filter((s) => s.blockId === b.id)).filter((s) => s.length > 0)
  const farthestFrom = (i: number) => Math.max(...byBlock.slice(i).flat().map((s) => s.z))
  const steps: { fromX: number; stallZ: number }[] = [{ fromX: -Infinity, stallZ: Math.max(...stalls.map((s) => s.z)) }]
  if (config.landside?.truckRoad === 'stepped' && handover.length === 0)
    for (let i = 1; i < byBlock.length; i++) {
      const last = Math.min(...byBlock[i].map((s) => s.x)) - LANE_IN_M - ROAD_STEP_BEFORE_M
      const first = Math.max(...byBlock[i - 1].map((s) => s.x)) + LANE_OUT_M + TRUCK_TURN_RADIUS_M
      const room = last >= first
      // a rail terminal at an angle comes nearer to the road: that makes way as soon as it can
      const at = cassettesOf(config) ? first : last
      const stallZ = farthestFrom(i)
      if (room && steps[steps.length - 1].stallZ - stallZ >= ROAD_STEP_MIN_M) steps.push({ fromX: r3(at), stallZ })
    }
  const laneZs = steps.map((s) => r3(s.stallZ + LANE_GAP_M))
  const laneZ = laneZs[0]
  /** The stretch a place on the lanes or the inbound road belongs to. */
  const stepAt = (x: number) => steps.reduce((k, s, i) => (x > s.fromX ? i : k), 0)
  const laneZAt = (x: number) => laneZs[stepAt(x)]
  const roadInZAt = (x: number) => r3(laneZAt(x) + LANE_TO_ROAD_M)
  const roadInZ = r3(laneZ + LANE_TO_ROAD_M)
  const beside = handover.length > 0
  const farExit = gate.outAt === 'far-end' && !beside
  // the gates stand as far from the inbound road with one road as with two
  const outerZ = r3(roadInZ + ROAD_PITCH_M)
  const roadOutZ = farExit ? roadInZ : outerZ
  const kioskZ = r3(outerZ + KIOSK_DZ)
  const entryZ = r3(outerZ + ENTRY_DZ)
  const accessCfg = config.landside?.accessRoad
  // a way out at the far end leads towards the access road and ends short of it
  const beforeAccessZ = farExit && accessCfg ? accessCfg.z - EXIT_ROAD_GAP_M : Infinity
  const despawnZ = r3(Math.min(outerZ + DESPAWN_DZ, beforeAccessZ))
  const queueHeadZ = r3(entryZ + QUEUE_HEAD_DZ)
  const minX = Math.min(...stalls.map((s) => s.x)) - 3
  const maxX = Math.max(...stalls.map((s) => s.x)) + 3
  const holdingCount = Math.max(0, Math.floor(config.landside?.holding?.positions ?? 0))
  const firstStallX = Math.min(...stalls.map((s) => s.x))
  const firstHoldingX = Math.min(...blocks.map((b) => b.x)) - HOLDING_BLOCK_GAP_M
  // holding spurs lie between the gate and the first stall spur: widen that gap only when holding is configured
  const nearestGate = holdingCount > 0 ? Math.max(GATE_WEST_GAP_M, firstStallX - firstHoldingX + HOLDING_WEST_CLEAR_M + holdingCount * HOLDING_PITCH_M) : GATE_WEST_GAP_M
  const westGap = Math.max(nearestGate, gate.distanceM ?? 0)
  const clusterRight = minX - westGap
  // lane centres west to east: in lanes, the out-of-gauge lane, out lanes, an island between neighbours; the last lane ends the cluster
  const widths = [
    ...Array<number>(gate.inLanes).fill(GATE_LANE_W_M),
    ...(gate.oogLane === false ? [] : [GATE_OOG_LANE_W_M]),
    ...(farExit ? [] : Array<number>(gate.outLanes).fill(GATE_LANE_W_M)),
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
  const reverse = stallReverseOf(config)
  const setupX = (x: number) => r3(x + reverse.setupM)
  const lanes = (handover.length > 0 ? [{ id: HANDOVER_ID }] : blocks)
    .map((b) => ({ blockId: b.id, xs: stalls.filter((s) => s.blockId === b.id).map((s) => s.x) }))
    .filter((b) => b.xs.length > 0)
    .map(({ blockId, xs }) => ({ blockId, inX: r3(Math.min(...xs) - LANE_IN_M), outX: r3(Math.max(...xs) + LANE_OUT_M), z: laneZAt(xs[0]), endX: Math.max(r3(Math.max(...xs) + LANE_OUT_M), setupX(Math.max(...xs))) }))
  const lanesEndX = Math.max(...lanes.map((l) => l.outX))
  const outX = (j: number) => (farExit ? r3(lanesEndX + FAR_EXIT_GAP_M + j * (GATE_LANE_W_M + GATE_ISLAND_W_M)) : laneX(gate.inLanes + (oogX === null ? 0 : 1) + j))
  // the road runs on past the last lane, or to the last out lane
  const eastX = farExit ? outX(gate.outLanes - 1) : r3(Math.max(maxX + ROAD_EAST_GAP_M, lanesEndX + LANE_OUT_M - LANE_IN_M))
  const queueX = r3((inX(0) + inX(gate.inLanes - 1)) / 2)

  // road X positions
  const riXs = new Set<number>()
  for (let k = 0; k < gate.inLanes; k++) riXs.add(inX(k))
  // #577: beside the gate every place has its own way in from the road and out across it, so trucks do not queue behind each other
  for (const l of lanes) riXs.add(l.inX).add(beside ? l.inX : l.outX)
  if (beside) for (const s of stalls) riXs.add(s.x)
  else riXs.add(eastX)
  const holdingXs = Array.from({ length: holdingCount }, (_, k) => r3(firstHoldingX - k * HOLDING_PITCH_M))
  const tractors = railTractorsOf(config)
  const trackOnX = r3(Math.min(...lanes.map((l) => l.inX)) - TRACK_ON_GAP_M)
  if (tractors && farExit) riXs.add(trackOnX)
  const cassettes = beside || farExit || !config.rail?.gantries ? null : cassettesOf(config)
  const ways = yardWays(Math.min(...lanes.map((l) => l.inX)))
  if (cassettes) riXs.add(ways.onX)
  for (const x of holdingXs) riXs.add(x).add(r3(x - HOLDING_BACK_M))
  for (const s of steps.slice(1)) riXs.add(s.fromX)
  const roIds = new Set<number>(cassettes ? [ways.onX, ways.offX] : [])
  // the outbound road turns this much later, so that the two stay side by side round a step
  const outStepX = (s: { fromX: number }) => r3(s.fromX + ROAD_PITCH_M)
  if (!farExit) for (const s of steps.slice(1)) roIds.add(outStepX(s))
  const roadOutZAt = (x: number) => (farExit ? roadInZAt(x) : r3(laneZs[steps.reduce((k, s, i) => (x > outStepX(s) ? i : k), 0)] + LANE_TO_ROAD_M + ROAD_PITCH_M))
  for (let j = 0; j < gate.outLanes; j++) (farExit ? riXs : roIds).add(outX(j))
  if (beside) for (const s of stalls) roIds.add(s.x)
  else if (!farExit) roIds.add(eastX)
  // a longer section of the inbound road is cut up, so trucks follow each other along it (as on the outbound road below)
  const riJoints = [...riXs].sort((a, b) => a - b)
  for (let i = 0; i + 1 < riJoints.length; i++) {
    const pieces = Math.ceil((riJoints[i + 1] - riJoints[i]) / OUT_ROAD_SECTION_M - 1e-9)
    for (let k = 1; k < pieces; k++) riXs.add(r3(riJoints[i] + (k * (riJoints[i + 1] - riJoints[i])) / pieces))
  }
  const riSorted = [...riXs].sort((a, b) => a - b)
  const roSorted = [...roIds].sort((a, b) => a - b)

  for (const x of riSorted) node(roadId('I', x), x, roadInZAt(x), 'road', roadId('I', x))
  for (const x of roSorted) node(roadId('O', x), x, roadOutZAt(x), 'road', roadId('O', x))
  for (const x of riSorted) zone(roadId('I', x), 'intersection', x - 2, x + 2, roadInZAt(x) - 2, roadInZAt(x) + 2)
  for (const x of roSorted) zone(roadId('O', x), 'intersection', x - 2, x + 2, roadOutZAt(x) - 2, roadOutZAt(x) + 2)
  // the steps (#602): on each road from the corner on the stretch nearer the gate (a road node) down to one on the next, cut up like the road
  const stepNode = (road: 'I' | 'O', i: number) => `ls:S${road}${i}`
  const stepLeg = (road: 'I' | 'O', x: number, i: number, z0: number, z1: number) => {
    node(stepNode(road, i), x, z1, 'road', stepNode(road, i))
    zone(stepNode(road, i), 'intersection', x - 2, x + 2, z1 - 2, z1 + 2)
    const pieces = Math.max(1, Math.ceil((z0 - z1) / OUT_ROAD_SECTION_M - 1e-9))
    const ids = [roadId(road, x), ...Array.from({ length: pieces - 1 }, (_, k) => `${stepNode(road, i)}.${k + 1}`), stepNode(road, i)]
    ids.slice(1, -1).forEach((id, k) => node(id, x, z0 - ((k + 1) * (z0 - z1)) / pieces, 'road', null))
    for (let k = 0; k < pieces; k++) {
      const [a, b] = [nodes[ids[k]], nodes[ids[k + 1]]]
      const id = `ls:ST${road}${i}.${k}`
      zone(id, 'road', x - 2, x + 2, b.z + (k === pieces - 1 ? 2 : 0), a.z - (k === 0 ? 2 : 0))
      if (road === 'I') edge(a.id, b.id, id)
      else edge(b.id, a.id, id)
    }
  }
  steps.forEach((s, i) => {
    if (i === 0) return
    stepLeg('I', s.fromX, i, roadInZAt(s.fromX), r3(laneZs[i] + LANE_TO_ROAD_M))
    if (!farExit) stepLeg('O', outStepX(s), i, roadOutZAt(outStepX(s)), r3(laneZs[i] + LANE_TO_ROAD_M + ROAD_PITCH_M))
  })
  /** The node the road goes on from past `x`: the foot of a step that starts there, else the road node itself. */
  const pastStep = (road: 'I' | 'O', x: number) => {
    const i = steps.findIndex((s, k) => k > 0 && (road === 'I' ? s.fromX : outStepX(s)) === x)
    return i > 0 ? stepNode(road, i) : roadId(road, x)
  }
  // eastbound inbound road; each section is a conflict zone
  for (let i = 0; i + 1 < riSorted.length; i++) {
    const id = `ls:SI@${riSorted[i]}`
    const z = roadInZAt(riSorted[i + 1])
    zone(id, 'road', riSorted[i] + 2, riSorted[i + 1] - 2, z - 2, z + 2)
    edge(pastStep('I', riSorted[i]), roadId('I', riSorted[i + 1]), id)
  }
  // the manoeuvring lanes (one-way, eastbound): a node per junction and set-up point (#455), a link from and to the road
  const laneXs = new Set<number>()
  for (const l of lanes) laneXs.add(l.inX).add(l.outX)
  for (const s of stalls) laneXs.add(s.x).add(setupX(s.x))
  const laneSorted = [...laneXs].sort((a, b) => a - b)
  for (const x of laneSorted) {
    node(laneId(x), x, laneZAt(x), 'lane', laneId(x))
    zone(laneId(x), 'intersection', x - 2, x + 2, laneZAt(x) - 2, laneZAt(x) + 2)
  }
  for (let i = 0; i + 1 < laneSorted.length; i++) {
    const [west, east] = [laneSorted[i], laneSorted[i + 1]]
    if (!lanes.some((l) => l.inX <= west && east <= l.endX)) continue
    const id = `ls:SM@${west}`
    zone(id, 'road', west + 2, east - 2, laneZAt(west) - 2, laneZAt(west) + 2)
    edge(laneId(west), laneId(east), id, 2)
  }
  const clearanceM: Record<string, number> = {}
  for (const l of lanes) {
    for (const [id, x] of [[`ls:LI@${l.inX}`, l.inX], ...(beside ? [] : [[`ls:LO@${l.outX}`, l.outX] as const])] as const) {
      zone(id, 'road', x - 2, x + 2, l.z + 2, roadInZAt(x) - 2)
      clearanceM[id] = TURN_CLEARANCE_M
    }
    edge(roadId('I', l.inX), laneId(l.inX), `ls:LI@${l.inX}`)
    if (beside) continue
    edge(laneId(l.outX), roadId('I', l.outX), `ls:LO@${l.outX}`)
  }
  if (beside)
    for (const s of stalls) {
      // in from the road at the place itself, out straight across it to the outbound road
      const id = `ls:LX@${s.x}`
      zone(id, 'road', s.x - 2, s.x + 2, laneZ + 2, roadInZ - 2)
      edge(roadId('I', s.x), laneId(s.x), id)
      edge(laneId(s.x), roadId('I', s.x), id)
      zone(`ls:SX@${s.x}`, 'road', s.x - 2, s.x + 2, roadInZ + 2, roadOutZ - 2)
      edge(roadId('I', s.x), roadId('O', s.x), `ls:SX@${s.x}`)
    }
  // the turnaround at the far end: east on the inbound road, a half circle to +z past the outbound road, back west, and
  // down onto the outbound road; a zone per leg, so trucks follow each other round
  const farInZ = roadInZAt(eastX)
  const farOutZ = roadOutZAt(eastX)
  const topZ = r3(farInZ + 2 * TRUCK_TURN_RADIUS_M)
  const loop: LandsideGraph['loop'] = beside || farExit ? [] : [
    { x: r3(eastX + LOOP_REACH_M), z: farInZ, nodeId: 'ls:LP1' },
    { x: r3(eastX + LOOP_REACH_M), z: topZ, nodeId: 'ls:LP2' },
    { x: r3(eastX + LOOP_RETURN_M), z: topZ, nodeId: 'ls:LP3' },
    { x: r3(eastX + LOOP_RETURN_M), z: farOutZ, nodeId: 'ls:LP4' },
  ]
  if (loop.length > 0) {
    const west = eastX + 2
    const east = loop[0].x
    zone('ls:loop1', 'road', west, east - 2, farInZ - 2, farInZ + 2)
    zone('ls:loop2', 'road', east - 2, east + 2, farInZ - 2, topZ + 2)
    zone('ls:loop3', 'road', loop[2].x + 2, east - 2, topZ - 2, topZ + 2)
    zone('ls:loop4', 'road', west, loop[2].x + 2, farOutZ + 2, topZ + 2)
    let prev = roadId('I', eastX)
    loop.forEach((p, i) => {
      node(p.nodeId, p.x, p.z, 'loop', null)
      edge(prev, p.nodeId, `ls:loop${i + 1}`)
      clearanceM[`ls:loop${i + 1}`] = TURN_CLEARANCE_M
      prev = p.nodeId
    })
    edge(prev, roadId('O', eastX), 'ls:loop4')
  }
  // westbound outbound road
  // A section longer than OUT_ROAD_SECTION_M is cut into pieces of that length (one conflict zone each), so trucks
  // leaving follow each other in a pipeline.
  for (let i = roSorted.length - 1; i > 0; i--) {
    const east = roSorted[i]
    const west = roSorted[i - 1]
    const pieces = Math.max(1, Math.ceil((east - west) / OUT_ROAD_SECTION_M - 1e-9))
    const z = roadOutZAt(east)
    const xAt = (k: number) => r3(east - (k * (east - west)) / pieces)
    let prev = roadId('O', east)
    for (let k = 0; k < pieces; k++) {
      const last = k === pieces - 1
      const id = pieces === 1 ? `ls:SO@${west}` : `ls:SO@${west}.${k}`
      const toId = last ? pastStep('O', west) : `ls:RO@${west}.${k}`
      if (!last) node(toId, xAt(k + 1), z, 'road', null)
      zone(id, 'road', k === pieces - 1 ? west + 2 : xAt(k + 1), k === 0 ? east - 2 : xAt(k), z - 2, z + 2)
      edge(prev, toId, id)
      prev = toId
    }
  }

  // the tractors' lane along the track (#600)
  let track: LandsideGraph['track'] = null
  if (tractors && farExit) {
    const trackLaneZ = r3(roadInZ + TRACK_LANE_DZ)
    const bayZ = r3(trackLaneZ + BAY_DZ)
    const offX = r3(lanesEndX)
    const middle = (trackOnX + offX) / 2
    const bays = Array.from({ length: tractors.count }, (_, k) => ({ id: `RL${k + 1}`, blockId: RAIL_ROW_ID, index: k, x: r3(middle + (k - (tractors.count - 1) / 2) * TRACTOR_BAY_PITCH_M), z: bayZ, nodeId: `ls:RL${k + 1}` }))
    track = { laneZ: trackLaneZ, onX: trackOnX, offX, bays }
    const at = (x: number) => `ls:T@${r3(x)}`
    const joints = [...new Set([trackOnX, offX, ...bays.flatMap((b) => [r3(b.x - BAY_WAY_M), r3(b.x + BAY_WAY_M)])])].sort((a, b) => b - a)
    const xs = joints.flatMap((x, i) => {
      const next = joints[i + 1]
      const pieces = next === undefined ? 1 : Math.ceil((x - next) / OUT_ROAD_SECTION_M - 1e-9)
      return Array.from({ length: pieces }, (_, k) => r3(x - (k * (x - (next ?? x))) / pieces))
    })
    for (const x of xs) {
      node(at(x), x, trackLaneZ, 'road', at(x))
      zone(at(x), 'intersection', x - 2, x + 2, trackLaneZ - 2, trackLaneZ + 2)
    }
    for (let i = 0; i + 1 < xs.length; i++) {
      const id = `ls:ST@${xs[i + 1]}`
      zone(id, 'road', xs[i + 1] + 2, xs[i] - 2, trackLaneZ - 2, trackLaneZ + 2)
      edge(at(xs[i]), at(xs[i + 1]), id)
    }
    for (const [id, x, from, to] of [['ls:TOFF', offX, roadId('I', offX), at(offX)], ['ls:TON', trackOnX, at(trackOnX), roadId('I', trackOnX)]] as const) {
      zone(id, 'road', x - 2, x + 2, roadInZ + 2, trackLaneZ - 2)
      clearanceM[id] = TURN_CLEARANCE_M
      edge(from, to, id)
    }
    bays.forEach((b, k) => {
      const [inX, outX] = [r3(b.x + BAY_WAY_M), r3(b.x - BAY_WAY_M)]
      // the way into a bay and the way out of the next one cross: one zone for the two
      const [inZone, outZone] = [`ls:TB${k + 2}`, `ls:TB${k + 1}`]
      node(`${b.nodeId}<`, inX, bayZ, 'lane', null)
      node(b.nodeId, b.x, bayZ, 'bay', b.id)
      node(`${b.nodeId}>`, outX, bayZ, 'lane', null)
      zone(b.id, 'stall', outX, inX, bayZ - 1.8, bayZ + 1.8)
      for (const [id, x0, x1] of [[outZone, b.x - TRACTOR_BAY_PITCH_M + BAY_WAY_M, outX], [inZone, inX, b.x + TRACTOR_BAY_PITCH_M - BAY_WAY_M]] as const) {
        zone(id, 'road', x0 - 2, x1 + 2, trackLaneZ + 2, bayZ - 2)
        clearanceM[id] = TURN_CLEARANCE_M
      }
      edge(at(inX), `${b.nodeId}<`, inZone)
      edge(`${b.nodeId}<`, b.nodeId, b.id)
      edge(b.nodeId, `${b.nodeId}>`, b.id)
      edge(`${b.nodeId}>`, at(outX), outZone)
    })
  }

  let yard: YardWays | null = null
  if (cassettes) {
    const firstLaneX = Math.min(...lanes.map((l) => l.inX))
    yard = buildCassetteYard({ firstLaneX, roadInZ, roadOutZ, dir, node, edge, zone, corner: (id) => (clearanceM[id] = TURN_CLEARANCE_M), roadId }, cassettes.count, config.rail!.gantries!.z)
    track = { laneZ: yard.laneZ, onX: yard.onX, offX: yard.offX, bays: yard.bays, legCrossings: yard.legCrossings }
  }

  // transfer stalls: a spur off the manoeuvring lane, in (reversing) and out
  const stallNode: Record<string, string> = {}
  const stallJunction: Record<string, string> = { ...yard?.junction }
  for (const s of stalls) {
    node(`ls:${s.id}`, s.x, s.z, 'stall', s.id)
    stallNode[s.id] = `ls:${s.id}`
    stallJunction[s.id] = laneId(s.x)
    zone(s.id, 'stall', s.x - 1.8, s.x + 1.8, s.z - 8.5, laneZAt(s.x) + 2)
    edge(laneId(s.x), `ls:${s.id}`, s.id)
    edge(`ls:${s.id}`, laneId(s.x), s.id)
  }
  // the reverse-in (#455): back west along the lane from the set-up node to the junction, then down the spur
  const stallReverse = { ...yard?.reverse } as LandsideGraph['stallReverse']
  for (const s of stalls) {
    const setupNode = laneId(setupX(s.x))
    const laneNodes = laneSorted.filter((x) => x >= s.x && x <= setupX(s.x)).reverse().map(laneId)
    const lengthM = r3(setupX(s.x) - s.x)
    const spur = edges.find((e) => e.from === laneId(s.x) && e.to === `ls:${s.id}`) as LandsideEdge
    stallReverse[s.id] = {
      setupNode,
      edges: [{ from: setupNode, to: laneId(s.x), lengthM, axis: 'x', zone: null }, spur],
      path: [...laneNodes, `ls:${s.id}`],
    }
  }

  // holding positions: a spur off the inbound road west of every stall spur (so a truck can reach every stall from
  // any of them), in and out (the truck reverses out); they never lie on a road, a junction or a gate exit
  const holding: HoldingLayout[] = holdingXs.map((x, k) => {
    const id = `H${k + 1}`
    const z = r3(roadInZ - LANE_GAP_M)
    node(`ls:${id}`, x, z, 'holding', id)
    zone(id, 'holding', x - 1.8, x + 1.8, z - 8.5, roadInZ + 2)
    edge(roadId('I', x), `ls:${id}`, id)
    edge(`ls:${id}`, roadId('I', x), id)
    const backOut = [`ls:${id}`, ...riSorted.filter((r) => r <= x && r >= r3(x - HOLDING_BACK_M)).reverse().map((r) => roadId('I', r))]
    return { id, x, z, nodeId: `ls:${id}`, junction: roadId('I', x), backOut }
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
  const exitCfg = farExit ? config.landside?.exitRoad : undefined
  // a yard made wider or longer in the settings moves the out lanes, the road's own place is fixed: it never leads back past
  // them, and there is none where a truck out of the gate has no room to turn on to it
  const pastLanesX = outX(gate.outLanes - 1) + TRUCK_TURN_RADIUS_M
  const roomToTurn = exitCfg !== undefined && exitCfg.z > entryZ + TRUCK_TURN_RADIUS_M
  const exitRoad = roomToTurn
    ? { z: r3(exitCfg.z), toX: r3(Math.max(flip(exitCfg.toX), pastLanesX)), endZ: r3(accessCfg ? beforeAccessZ : exitCfg.z + DESPAWN_DZ) }
    : null
  /** A road to a node that exists, cut up into conflict zones, so that trucks follow each other along it. */
  const follow = (from: string, to: string) => {
    const [a, b] = [nodes[from], nodes[to]]
    const pieces = Math.max(1, Math.ceil((Math.abs(b.x - a.x) + Math.abs(b.z - a.z)) / OUT_ROAD_SECTION_M - 1e-9))
    let prev = from
    for (let k = 1; k <= pieces; k++) {
      const at = k === pieces ? to : `${to}<${from.slice(3)}.${k}`
      if (k < pieces) node(at, a.x + ((b.x - a.x) * k) / pieces, a.z + ((b.z - a.z) * k) / pieces, 'exitRoad', null)
      const [p, q] = [nodes[prev], nodes[at]]
      const id = `ls:SE@${prev.slice(3)}`
      zone(id, 'road', Math.min(p.x, q.x) - 2, Math.max(p.x, q.x) + 2, Math.min(p.z, q.z) - 2, Math.max(p.z, q.z) + 2)
      edge(prev, at, id)
      prev = at
    }
  }
  if (exitRoad) {
    // the lanes join the road one after the other, then all trucks take the same way
    const joins = Array.from({ length: gate.outLanes }, (_, j) => outX(j)).sort((a, b) => a - b).map((x) => ({ id: `ls:EX@${x}`, x }))
    for (const { id, x } of joins) {
      node(id, x, exitRoad.z, 'exitRoad', id)
      zone(id, 'intersection', x - 2, x + 2, exitRoad.z - 2, exitRoad.z + 2)
    }
    node('ls:EC', exitRoad.toX, exitRoad.z, 'exitRoad', null)
    node('ls:ED', exitRoad.toX, exitRoad.endZ, 'despawn', null)
    joins.forEach(({ id }, i) => follow(id, joins[i + 1]?.id ?? 'ls:EC'))
    follow('ls:EC', 'ls:ED')
  }
  const outRoadNode = (x: number) => roadId(farExit ? 'I' : 'O', x)
  for (let j = 0; j < gate.outLanes; j++) {
    const x = outX(j)
    const lane = `ls:GO${j + 1}`
    node(`ls:OK${j + 1}`, x, kioskZ, 'outKiosk', lane)
    node(`ls:OX${j + 1}`, x, entryZ, 'outExit', lane)
    if (!exitRoad) node(`ls:OD${j + 1}`, x, despawnZ, 'despawn', null)
    zone(lane, 'gateLane', x - GATE_LANE_W_M / 2 + 0.3, x + GATE_LANE_W_M / 2 - 0.3, roadOutZ, entryZ)
    edge(outRoadNode(x), `ls:OK${j + 1}`, lane)
    edge(`ls:OK${j + 1}`, `ls:OX${j + 1}`, lane)
    if (exitRoad) follow(`ls:OX${j + 1}`, `ls:EX@${x}`)
    else if (track) follow(`ls:OX${j + 1}`, `ls:OD${j + 1}`) // a train crosses it: it needs a zone
    else edge(`ls:OX${j + 1}`, `ls:OD${j + 1}`)
    outLanes.push({ id: lane, index: j, direction: 'out', x, kioskNode: `ls:OK${j + 1}`, endNode: exitRoad ? 'ls:ED' : `ls:OD${j + 1}`, approachNode: outRoadNode(x), kioskZ })
  }

  // access road (#146): from the south end along z to the gate's queue X, then right (towards the water) into the terminal road
  let access: LandsideGraph['access'] = null
  if (accessCfg) {
    node('ls:AS', flip(accessCfg.fromX), accessCfg.z, 'access', null)
    node('ls:AJ', queueX, accessCfg.z, 'access', null)
    edge('ls:AS', 'ls:AJ')
    edge('ls:AJ', 'ls:QH')
    access = { z: r3(accessCfg.z), fromX: r3(flip(accessCfg.fromX)), startNode: 'ls:AS', junctionNode: 'ls:AJ' }
  }

  const out: Record<string, LandsideEdge[]> = {}
  for (const id of Object.keys(nodes)) out[id] = []
  for (const e of edges) out[e.from].push(e)
  const stretches = steps.map((s, i): RoadStretch => ({
    laneZ: laneZs[i],
    roadInZ: r3(laneZs[i] + LANE_TO_ROAD_M),
    roadOutZ: r3(laneZs[i] + LANE_TO_ROAD_M + (farExit ? 0 : ROAD_PITCH_M)),
    inX: i === 0 ? inX(0) : s.fromX,
    outX: i === 0 ? outX(0) : outStepX(s),
  }))
  const graph: LandsideGraph = {
    dir,
    stretches,
    layout: { zoneClearanceM: TRUCK_ZONE_CLEARANCE_M, clearanceM },
    access,
    farExit,
    exitRoad,
    track,
    yardEndX: yard?.endX ?? null,
    loop,
    lanes: lanes.map(({ blockId, inX, outX, z }) => ({ blockId, inX, outX, z })),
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
      spawnZ: r3(queueHeadZ + (gate.runupM ?? QUEUE_RUNUP_M)),
      kioskZ,
      entryZ,
      roadInZ,
      roadOutZ,
      westX: laneX(0),
      eastX,
      queueHeadNode: 'ls:QH',
    },
  }
  return dir === 1 ? graph : mirrored(graph)
}

/** The graph with every X turned round, in place: the gate at the high-X end (#602). Ids keep the X they were built with. */
function mirrored(g: LandsideGraph): LandsideGraph {
  const turn = (p: { x: number }) => (p.x = 0 - p.x)
  for (const list of [Object.values(g.nodes), g.stalls, g.holding, g.loop, g.inLanes, g.outLanes]) list.forEach(turn)
  for (const l of [...g.lanes, ...g.stretches]) Object.assign(l, { inX: 0 - l.inX, outX: 0 - l.outX })
  for (const z of Object.values(g.zones)) [z.x0, z.x1] = [0 - z.x1, 0 - z.x0]
  if (g.oogX !== null) g.oogX = 0 - g.oogX
  if (g.access) g.access.fromX = 0 - g.access.fromX
  if (g.exitRoad) g.exitRoad.toX = 0 - g.exitRoad.toX
  if (g.track) {
    g.track.bays.forEach(turn)
    g.track.legCrossings?.forEach(turn)
    Object.assign(g.track, { onX: 0 - g.track.onX, offX: 0 - g.track.offX })
  }
  if (g.yardEndX !== null) g.yardEndX = 0 - g.yardEndX
  for (const k of ['queueX', 'westX', 'eastX'] as const) g.gate[k] = 0 - g.gate[k]
  return g
}

/** The corners of the inbound or outbound road from the gate to its far end: two points, and two more a step (#602). */
export function roadLine(g: LandsideGraph, road: 'in' | 'out', fromX: number, toX = g.gate.eastX): { x: number; z: number }[] {
  const z = (s: RoadStretch) => (road === 'in' ? s.roadInZ : s.roadOutZ)
  const at = (s: RoadStretch) => (road === 'in' ? s.inX : s.outX)
  const steps = g.stretches.slice(1).flatMap((s, i) => [{ x: at(s), z: z(g.stretches[i]) }, { x: at(s), z: z(s) }])
  return [{ x: fromX, z: z(g.stretches[0]) }, ...steps, { x: toX, z: z(g.stretches[g.stretches.length - 1]) }]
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

/**
 * How a truck leaves a stall (#563): along the manoeuvring lane for `LANE_OUT_M` (or up to `to`) before it may turn off. With blocks close
 * together the neighbour's link to the road lies right beside this stall, and a truck taking it swings through the next stall.
 */
function firstMetres(graph: LandsideGraph, from: string, to: string): string[] {
  const stall = graph.stalls.find((s) => graph.stallNode[s.id] === from)
  // #577: beside the gate a truck pulls straight out of its place and across the road
  if (!stall || stall.blockId === HANDOVER_ID) return [from]
  const path = [from, graph.stallJunction[stall.id]]
  while (path[path.length - 1] !== to) {
    const at = graph.nodes[path[path.length - 1]]
    if (graph.dir * (at.x - stall.x) >= LANE_OUT_M) break
    const next = (graph.out[at.id] ?? []).find((e) => graph.nodes[e.to].kind === 'lane')
    if (!next) break
    path.push(next.to)
  }
  return path
}

/** Route over the landside roads; throws if there is none. */
export function landsideRoute(graph: LandsideGraph, from: string, to: string): string[] {
  const start = firstMetres(graph, from, to)
  const path = shortestPath(graph as PathGraph, start[start.length - 1], to)
  if (!path) throw new Error(`No landside route ${from} → ${to}`)
  return [...start.slice(0, -1), ...path]
}

/** Whether trucks that leave at the far end have room between the gate and the access road (#609): blocks made much longer push the gate on to it. */
export function wayOutFits(config: ScenarioConfig): boolean {
  if (!hasLandside(config) || config.landside?.gate.outAt !== 'far-end') return true
  // not the cached graph: the caller may still change the config it checks
  const g = buildLandsideGraph(config)
  return !g.farExit || g.outLanes.every((l) => g.nodes[l.endNode].z >= g.gate.entryZ + WAY_OUT_MIN_M)
}
