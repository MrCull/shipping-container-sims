/**
 * Straddles and parked cranes: an SHC never crosses the crane rails where a crane's legs and bogies stand.
 *
 * The lanes run under the cranes, clear of their legs; the spines that join the lanes to the apron cross the landside
 * rail. A crossing is open when it lies clear of the whole rail range `[railLo, railHi]` every crane holds, which covers
 * the crane's current move as well as where it stands. Two rules keep it so:
 *
 * - An SHC trip is planned over open crossings only (`crossingOpen`, used by `laneAccess` and `laneRoute`).
 * - A crane that takes a new rail range starts its gantry move only once every SHC trip planned before has driven
 *   over the crossings in it (`gantryClearAt`). Later trips already avoid the range, so the wait is bounded.
 */
import type { ScenarioConfig } from '../scenario/types'
import { positionAt, type MotionSegment } from './kinematics'
import { apronLayout, BOX_TURN_CLEAR_M, type LaneGraph } from './laneGraph'
import { STS_LAND_RAIL_Z, STS_WATER_RAIL_Z, type ShcState, type SimState, type StsState } from './state'

/** [A] Half an SHC's width plus a margin (m): how far a crossing keeps from the crane's buffers. */
const SHC_SIDE_CLEAR_M = 3
/**
 * [A] Extra room (m) beside a crane for a turn into or out of the waterside lane: the body is still swinging there for the
 * first metres along the lane, and its nose reaches over the waterside rail's bogies.
 */
const WATERSIDE_TURN_CLEAR_M = 6
/** [A] A lane this close to the waterside rail (m) puts a turning SHC's nose over the bogies. */
const WATERSIDE_TURN_REACH_M = 6
/** [A] The body swings into and out of a crossing for this long either side of the drive across (s). */
const TURN_CLEAR_S = 2

/** How far along the rail from a crane's centre a crossing to or from the lane at `laneZ` must keep: half the crane over its buffers, plus the SHC's room. */
export function craneClearHalfM(config: ScenarioConfig, laneZ: number): number {
  return config.quay.stsMinSpacingM / 2 + SHC_SIDE_CLEAR_M + (laneZ < STS_WATER_RAIL_Z + WATERSIDE_TURN_REACH_M ? WATERSIDE_TURN_CLEAR_M : 0)
}

/** Is a crossing at X `x` to or from the lane at `laneZ` one that no crane stands in or is moving through? */
export type CrossingOpen = (x: number, laneZ: number) => boolean

export function crossingOpen(state: SimState, config: ScenarioConfig): CrossingOpen {
  const cranes = Object.values(state.sts)
  const { keepClear } = apronLayout(config)
  const boxes = keepClear ? standingBoxes(state, config) : []
  // a crossing to a lane behind the landside rail meets no legs: only the boxes there matter
  const behindRail = (laneZ: number): boolean => keepClear === true && laneZ > STS_LAND_RAIL_Z
  return (x, laneZ) => {
    const half = craneClearHalfM(config, laneZ)
    return (
      (behindRail(laneZ) || cranes.every((s) => x <= s.railLo - half || x >= s.railHi + half)) &&
      // the lanes between the apron and `laneZ` are driven across, the one at `laneZ` is turned into or out of
      boxes.every((b) => b.z < laneZ - 0.1 || Math.abs(b.x - x) >= (b.z > laneZ + 0.1 ? BOX_CROSS_CLEAR_M : BOX_TURN_CLEAR_M))
    )
  }
}

/** [A] How far along a lane from a standing box's centre an SHC may drive across that lane: half a 40 ft box and half its own width. */
const BOX_CROSS_CLEAR_M = 9.5

/** Where boxes stand in the STS lanes, are to be set down by an SHC on its way, or hang from a crane that has chosen their lane. */
function standingBoxes(state: SimState, config: ScenarioConfig): { x: number; z: number }[] {
  const { stsGroundLaneZ0M: z0, stsGroundLaneSpacingM: dz } = config.layout
  const z = (gp: { lane: number }): number => z0 + gp.lane * dz
  const standing = Object.values(state.groundPositions).filter((gp) => gp.containerId !== null)
  const onTheWay = Object.values(state.shcJobs).filter((j) => j.kind === 'load' && j.shcId !== null)
  const inTheAir = Object.values(state.sts).flatMap((sts) => sts.drops.map((d) => ({ x: sts.gantryX, z: z(state.groundPositions[d.groundPositionId]) })))
  return [...inTheAir, ...standing.map((gp) => ({ x: gp.x ?? 0, z: z(gp) })), ...onTheWay.map((j) => ({ x: j.x, z: z(state.groundPositions[j.groundPositionId]) }))]
}

/** When the last planned SHC drive across (or into) the lane at `laneZ` near `x` is over, or 0: a box is set down there after it. */
export function laneCrossedUntil(state: SimState, config: ScenarioConfig, graph: LaneGraph, x: number, laneZ: number): number {
  let until = 0
  if (!apronLayout(config).keepClear) return until
  for (const shc of Object.values(state.shcs))
    for (const s of shc.motion) {
      if (s.axis !== 'z' || s.t1 <= state.now || Math.min(s.from, s.to) > laneZ + 0.1 || Math.max(s.from, s.to) < laneZ - 0.1) continue
      if (Math.abs(shcPositionAt(graph, shc, s.t0).x - x) < BOX_CROSS_CLEAR_M) until = Math.max(until, s.t1 + TURN_CLEAR_S)
    }
  return until
}

/** Where an SHC is at `t` (plan view), from its current trip's motion; at rest it is at its node. */
export function shcPositionAt(graph: LaneGraph, shc: ShcState, t: number): { x: number; z: number } {
  const node = graph.nodes[shc.nodeId]
  const axis = (a: 'x' | 'z', rest: number): number => {
    let last: MotionSegment | null = null
    let first: MotionSegment | null = null
    for (const s of shc.motion) {
      if (s.axis !== a) continue
      first ??= s
      if (s.t0 <= t) last = s
    }
    if (last) return positionAt(last, t)
    return first ? first.from : rest
  }
  return { x: axis('x', node.x), z: axis('z', node.z) }
}

export interface RailCrossing {
  x: number
  /** Z of the lane the SHC comes from or goes to. */
  laneZ: number
  /** While the SHC is in the crossing, turns included. */
  from: number
  to: number
}

/** The drives over the landside rail in an SHC's current trip that are not over at `now`. */
export function railCrossings(graph: LaneGraph, shc: ShcState, now: number): RailCrossing[] {
  const out: RailCrossing[] = []
  for (const s of shc.motion) {
    if (s.axis !== 'z' || s.t1 <= s.t0 || s.t1 + TURN_CLEAR_S <= now) continue
    if (Math.min(s.from, s.to) >= STS_LAND_RAIL_Z || Math.max(s.from, s.to) <= STS_LAND_RAIL_Z) continue
    out.push({ x: shcPositionAt(graph, shc, s.t0).x, laneZ: Math.min(s.from, s.to), from: s.t0 - TURN_CLEAR_S, to: s.t1 + TURN_CLEAR_S })
  }
  return out
}

/** When `sts` may start to gantry inside the rail range it holds: once every planned SHC crossing in it is over. */
export function gantryClearAt(state: SimState, config: ScenarioConfig, graph: LaneGraph, sts: StsState): number {
  let at = state.now
  if (state.subsystems.shc === 'off' || state.subsystems.quay === 'instant' || sts.railLo === sts.railHi) return at
  for (const shc of Object.values(state.shcs))
    for (const c of railCrossings(graph, shc, state.now)) {
      const half = craneClearHalfM(config, c.laneZ)
      if (c.x > sts.railLo - half && c.x < sts.railHi + half) at = Math.max(at, c.to)
    }
  return at
}
