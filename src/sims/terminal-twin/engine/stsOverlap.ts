/**
 * Hoist and trolley at the same time (`kinematics.sts.overlap`): a crane starts to lower while the trolley still travels
 * landside, and starts to trolley out to the ship while it still hoists, as an operator does. Over the ship the spreader stays at
 * the safe height; over the quay it keeps above shuttle carriers and boxes until it is over its lane.
 */
import { planSegment, positionAt, travelTime, type AxisProfile, type MotionSegment } from './kinematics'

/** [A] Landside of this Z (m from the quay edge) nothing of the ship is below the spreader. */
const SHIP_CLEAR_Z = 2
/** [A] Hoist height kept over the quay until the spreader is over its lane (m): a shuttle carrier (9.7 m), a hanging box (2.9 m) and some room. */
export const QUAY_CLEAR_HOIST_M = 16
/** [A] Over its lane: this close to the lane's middle (m). */
const OVER_LANE_M = 3

/** When a segment first is at `at` (s), or its start or end when `at` lies outside it. */
function timeAt(seg: MotionSegment, at: number): number {
  const up = seg.to >= seg.from
  if (up ? at <= seg.from : at >= seg.from) return seg.t0
  if (up ? at >= seg.to : at <= seg.to) return seg.t1
  let [lo, hi] = [seg.t0, seg.t1]
  while (hi - lo > 0.01) {
    const mid = (lo + hi) / 2
    if (up ? positionAt(seg, mid) < at : positionAt(seg, mid) > at) lo = mid
    else hi = mid
  }
  return hi
}

/** Earliest start (s) of a hoist move that follows trolley move `trolley` to a lane: with the trolley over the ship, or going there, its end. */
export function loweringStart(trolley: MotionSegment, hoist: MotionSegment): number {
  if (trolley.to <= SHIP_CLEAR_Z || trolley.to < trolley.from || hoist.from < QUAY_CLEAR_HOIST_M || hoist.to > hoist.from) return trolley.t1
  const offShip = timeAt(trolley, SHIP_CLEAR_Z)
  const overLane = timeAt(trolley, trolley.to - OVER_LANE_M)
  return Math.max(offShip, overLane - (timeAt(hoist, QUAY_CLEAR_HOIST_M) - hoist.t0))
}

/** Earliest start (s) of a trolley move out to the ship that follows hoist move `hoist`: otherwise the hoist's end. */
export function trolleyStart(hoist: MotionSegment, trolley: MotionSegment): number {
  if (trolley.from <= SHIP_CLEAR_Z || trolley.to > trolley.from || hoist.to < QUAY_CLEAR_HOIST_M || hoist.to < hoist.from) return hoist.t1
  const leavesLane = timeAt(trolley, trolley.from - OVER_LANE_M) - trolley.t0
  const overShip = timeAt(trolley, SHIP_CLEAR_Z) - trolley.t0
  return Math.max(hoist.t0, timeAt(hoist, QUAY_CLEAR_HOIST_M) - leavesLane, hoist.t1 - overShip)
}

/** Seconds from the start of a landside trolley move at the safe height to the end of the lowering. */
export function carryDownTime(fromZ: number, laneZ: number, safeM: number, toM: number, trolley: AxisProfile, hoist: AxisProfile): number {
  const t = planSegment('', 'trolley', fromZ, laneZ, 0, trolley)
  return loweringStart(t, planSegment('', 'hoist', safeM, toM, 0, hoist)) + travelTime(safeM - toM, hoist)
}

/** Seconds from the start of a hoist from the lane to the end of the trolley move out to the ship. */
export function liftOutTime(laneZ: number, toZ: number, fromM: number, safeM: number, trolley: AxisProfile, hoist: AxisProfile): number {
  return trolleyStart(planSegment('', 'hoist', fromM, safeM, 0, hoist), planSegment('', 'trolley', laneZ, toZ, 0, trolley)) + travelTime(toZ - laneZ, trolley)
}
