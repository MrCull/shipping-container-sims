/**
 * The ground of a rail terminal with cassettes and rail gantries (#602, `rail.gantries`): the tractors' road, the stands and the
 * tracks. Pure and deterministic.
 *
 * Plan view, Z grows landside, the gate to the left:
 *
 *   ════ outbound truck road ══▲═│═══════════════════
 *                              │ ▼                     the way in and out, by the gate's end
 *   A  ──────────────────────  └────►──┬────►──┬───►   away from the gate
 *   B  ◄──┴──◄──┬──◄──┬──◄──┬──◄───────┴───◄───┘       past the stands, back towards the gate
 *             ╲     ╲     ╲                            the stands, at 45 degrees: a tractor backs in from B
 *   ═══════════════════════════════════════════════   the tracks, all under the gantries
 *
 * The engine plans on a flat map on which the terminal lies square to the quay and a stand straight behind its junction. The real one
 * stands at an angle: `yardPoint` turns a place on the flat map into the place it is drawn at. The two maps agree at the way in and
 * out, where the turn starts, so that a tractor drives nearly as far on the one as on the other.
 */
import type { RailCassettesConfig, RailGantriesConfig, ScenarioConfig } from '../scenario/types'
import { RAIL_ROW_ID, type LandPadLayout } from './landCarrierGraph'

/** [M] The middle of the stands, [A] the two lanes of the tractors' road: landside of the first track (m). The real road is 22 m wide. */
export const STAND_AT_M = -12
export const LANE_B_M = -23.5
export const LANE_A_M = -40
const SPUR_M = STAND_AT_M - LANE_B_M
/** [A] From one stand to the next (m); the real ones stand closer. */
export const STAND_PITCH_M = 12
/** Between the way out and the way in, and from the first block's lane to the way in (m). */
const WAY_PITCH_M = 10
const WAY_GAP_M = 17
/** Links between the two lanes, one way and the other in turn, each at the junction of a stand (m). */
const LINK_PITCH_M = 6 * STAND_PITCH_M
/** The road goes on past the last stand to a turn (m). */
const END_M = 14
/** From here to here (m landside of the first track) the way in and out turns from the quay's direction to the tracks'. */
const TURN_FROM_M = -84
const TURN_TO_M = -48
/** Longest piece of a lane one tractor has to itself (m). */
const PIECE_M = 40

export const cassettesOf = (config: Pick<ScenarioConfig, 'rail'>): RailCassettesConfig | null => (config.rail?.carriers?.kind === 'cassettes' ? config.rail.carriers : null)

/** The stands (0 based, along the row) under whose cassettes the tractors stand at the start. */
export const parkedTractors = (tractors: number, stands: number): number[] => Array.from({ length: tractors }, (_, i) => Math.floor(((i + 0.5) * stands) / tractors))

export interface GantryYard extends RailGantriesConfig {
  /** Towards the gate along X. */
  towardsGate: 1 | -1
}

export function gantryYardOf(config: ScenarioConfig): GantryYard | null {
  const gantries = config.rail?.gantries
  return gantries ? { ...gantries, towardsGate: config.landside?.gate.end === 'high-x' ? 1 : -1 } : null
}

const smooth = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))

/** Where a place on the engine's flat map really lies. Only for what belongs to the rail terminal: a truck on the terminal road stays where it is. */
export function yardPoint(yard: GantryYard, x: number, z: number): { x: number; z: number } {
  const inland = z - yard.z
  const share = smooth((inland - TURN_FROM_M) / (TURN_TO_M - TURN_FROM_M))
  if (share === 0) return { x, z }
  const intoStand = Math.min(SPUR_M, Math.max(0, inland - LANE_B_M))
  const along = x - yard.x - yard.towardsGate * intoStand
  const turn = (yard.towardsGate * share * yard.turnDeg * Math.PI) / 180
  return { x: yard.x + along * Math.cos(turn) - inland * Math.sin(turn), z: yard.z + along * Math.sin(turn) + inland * Math.cos(turn) }
}

/** Where something on or along the tracks lies: `x` along them, `z` landside, both on the engine's flat map. */
export function trackPoint(yard: GantryYard, x: number, z: number): { x: number; z: number } {
  const [along, inland, turn] = [x - yard.x, z - yard.z, -trackYaw(yard)]
  return { x: yard.x + along * Math.cos(turn) - inland * Math.sin(turn), z: yard.z + along * Math.sin(turn) + inland * Math.cos(turn) }
}

/** The way a vehicle on the flat map really faces at a place (yaw: 0 = +X, turning towards -Z). */
export function yardYaw(yard: GantryYard, x: number, z: number, yaw: number): number {
  // looked at ahead only: the way off a stand starts at the stand itself
  const h = 0.05
  const [a, b] = [yardPoint(yard, x, z), yardPoint(yard, x + Math.cos(yaw) * h, z - Math.sin(yaw) * h)]
  const turned = Math.atan2(-(b.z - a.z), b.x - a.x)
  return yaw + Math.atan2(Math.sin(turned - yaw), Math.cos(turned - yaw))
}

/** The angle of the tracks (yaw), and of a cassette on its stand to them (degrees). */
export const trackYaw = (yard: GantryYard): number => (-yard.towardsGate * yard.turnDeg * Math.PI) / 180
export const STAND_TURN_DEG = 45

/** What the graph is built with: `engine/landsideGraph.ts`. X here grows away from the gate. */
export interface YardBuilder {
  /** The first block's lane starts here (x). */
  firstLaneX: number
  roadInZ: number
  roadOutZ: number
  dir: 1 | -1
  node(id: string, x: number, z: number, kind: 'road' | 'lane' | 'bay', zone: string | null): void
  edge(from: string, to: string, zone?: string | null): void
  zone(id: string, kind: 'intersection' | 'road' | 'stall', x0: number, x1: number, z0: number, z1: number): void
  /** A corner: its zone keeps vehicles further apart. */
  corner(zone: string): void
  roadId(road: 'I' | 'O', x: number): string
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000

/** Where the tractors turn off the outbound road, and where they come back to the inbound one: x as in `YardBuilder`. */
export function yardWays(firstLaneX: number): { offX: number; onX: number } {
  const offX = r3(firstLaneX - WAY_GAP_M)
  return { offX, onX: r3(offX - WAY_PITCH_M) }
}

/** A piece of the tractors' road that runs under the waterside sills of the gantries. */
export interface LegCrossing {
  zone: string
  x: number
}

export interface YardWays {
  laneZ: number
  /** Where a gantry's legs and the tractors meet (#626): the links between the lanes and the way back. */
  legCrossings: LegCrossing[]
  onX: number
  offX: number
  /** The road's far end. */
  endX: number
  bays: (LandPadLayout & { nodeId: string })[]
  /** Stand → the lane node before it, and the way a tractor backs in: from the set-up node through the junction. */
  junction: Record<string, string>
  reverse: Record<string, { setupNode: string; edges: { from: string; to: string; lengthM: number; axis: 'x' | 'z'; zone: string | null }[]; path: string[] }>
}

/** Adds the tractors' road and the stands to the graph. The stands' `x` is where the box stands along the track, not where its junction is. */
export function buildCassetteYard(b: YardBuilder, cassettes: number, yardZ: number): YardWays {
  const { offX, onX } = yardWays(b.firstLaneX)
  const [zA, zB, zS] = [LANE_A_M, LANE_B_M, STAND_AT_M].map((m) => r3(yardZ + m))
  const junctionX = (k: number): number => r3(offX + (k + 1) * STAND_PITCH_M)
  const boxX = (k: number): number => r3(junctionX(k) + SPUR_M)
  const endX = r3(junctionX(cassettes - 1) + END_M)
  const toB: number[] = [endX]
  const toA: number[] = [offX]
  for (let x = offX + LINK_PITCH_M; x < endX - LINK_PITCH_M / 2; x += LINK_PITCH_M) {
    toB.push(r3(x))
    toA.push(r3(x - LINK_PITCH_M / 2))
  }
  const lane = (name: 'A' | 'B', z: number, joints: number[]): ((x: number) => string) => {
    const id = (x: number) => `ls:Y${name}@${r3(x)}`
    const sorted = [...new Set(joints)].sort((p, q) => p - q)
    const xs = sorted.flatMap((x, i) => {
      const next = sorted[i + 1]
      const pieces = next === undefined ? 1 : Math.ceil((next - x) / PIECE_M - 1e-9)
      return Array.from({ length: pieces }, (_, k) => r3(x + (k * ((next ?? x) - x)) / pieces))
    })
    for (const x of xs) {
      b.node(id(x), x, z, 'road', id(x))
      b.zone(id(x), 'intersection', x - 2, x + 2, z - 2, z + 2)
    }
    for (let i = 0; i + 1 < xs.length; i++) {
      const zone = `ls:YS${name}@${xs[i]}`
      b.zone(zone, 'road', xs[i], xs[i + 1], z - 2, z + 2)
      if (name === 'A') b.edge(id(xs[i]), id(xs[i + 1]), zone)
      else b.edge(id(xs[i + 1]), id(xs[i]), zone)
    }
    return id
  }
  const junctions = Array.from({ length: cassettes }, (_, k) => junctionX(k))
  const atA = lane('A', zA, [...toB, ...toA])
  const atB = lane('B', zB, [onX, ...junctions, ...toB, ...toA])
  const link = (zone: string, x: number, from: string, to: string, z0: number, z1: number) => {
    b.zone(zone, 'road', x - 2, x + 2, z0 + 2, z1 - 2)
    b.corner(zone)
    b.edge(from, to, zone)
  }
  for (const x of toB) link(`ls:YL@${x}`, x, atA(x), atB(x), zA, zB)
  for (const x of toA) link(`ls:YL@${x}`, x, atB(x), atA(x), zA, zB)
  link('ls:YOFF', offX, b.roadId('O', offX), atA(offX), b.roadOutZ, zA)
  // the way back crosses the outbound road: the crossing is that road's own zone, but no way leads from the one on to the other
  const across = 'ls:YX'
  b.node(across, onX, b.roadOutZ, 'road', b.roadId('O', onX))
  link('ls:YON', onX, atB(onX), across, b.roadOutZ, zB)
  link('ls:YIN', onX, across, b.roadId('I', onX), b.roadInZ, b.roadOutZ)

  const junction: YardWays['junction'] = {}
  const reverse: YardWays['reverse'] = {}
  // numbered so that the stands count up with the scene's X, as every row beside a track does
  const bays = junctions.map((x, k) => {
    const index = b.dir === 1 ? k : cassettes - 1 - k
    const id = `RL${index + 1}`
    const nodeId = `ls:${id}`
    b.node(nodeId, x, zS, 'bay', id)
    b.zone(id, 'stall', x - 1.8, x + 1.8, zB + 2, zS + 6)
    b.edge(atB(x), nodeId, id)
    b.edge(nodeId, atB(x), id)
    const setupX = r3(x - STAND_PITCH_M)
    junction[id] = atB(x)
    reverse[id] = {
      setupNode: atB(setupX),
      edges: [
        { from: atB(setupX), to: atB(x), lengthM: STAND_PITCH_M, axis: 'x', zone: null },
        { from: atB(x), to: nodeId, lengthM: SPUR_M, axis: 'z', zone: id },
      ],
      path: [atB(setupX), atB(x), nodeId],
    }
    return { id, blockId: RAIL_ROW_ID, index, x: boxX(k), z: zS, nodeId }
  })
  bays.sort((p, q) => p.index - q.index)
  const legCrossings = [...new Set([...toB, ...toA])].map((x) => ({ zone: `ls:YL@${x}`, x }))
  return { laneZ: zA, legCrossings: [{ zone: 'ls:YON', x: onX }, ...legCrossings], onX, offX, endX, bays, junction, reverse }
}
