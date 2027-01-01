/**
 * Trucks past the gate keep clear of each other as they are drawn (#622). Conflict zones (`reservations.ts`) share out the road by where a
 * truck's centre is; they do not see the cab that reaches past a set-up point, nor the trailer that swings round a corner. So a trip that
 * has its zones is checked once more, body against body, with every trip already planned, and starts later until it touches none.
 * It waits where it stands: in a gate lane, a holding position or its stall. Pure and deterministic.
 *
 * A truck that stands with no trip planned is not looked at: waiting does not make it go away, and the places lie clear of the roads. So
 * there is always a start: at the latest when every other trip is over.
 */
import { positionAt, type MotionSegment } from './kinematics'
import { addToRuns, drivenLeg, driveYaw, KINGPIN_M, onRuns, type DrivenLeg, type TruckRun } from './truckPath'

/** Trailer and tractor of the truck model (m along the truck from its centre, and from the fifth wheel), and half its width with what trucks keep between them. */
const TRAILER_M = [-6.6, 6.2] as const
const TRACTOR_M = [-0.9, 4.8] as const
const HALF_WIDTH_M = 1.275
/** [A] Trucks pass at least this far apart (m). */
export const TRUCK_GAP_M = 0.3
/** Trucks whose centres are further apart than this on the engine's lines are clear of each other, however they turn (m). */
const NEAR_M = 34
/** Steps in which trips are compared, and in which a start is put off (s). */
const CHECK_STEP_S = 0.25
const START_STEP_S = 0.5

/** A rectangle on the ground: its middle, its direction and half its length. */
interface Body {
  x: number
  z: number
  ux: number
  uz: number
  half: number
}

/** A trip as it is drawn: where the truck's trailer and tractor are at any time of it. */
export interface DrawnTrip {
  end: number
  /** Its highest speed along an axis (m/s). */
  topSpeed: number
  centre(t: number): { x: number; z: number }
  bodies(t: number): Body[]
}

const bodyAt = (x: number, z: number, yaw: number, [rear, front]: readonly [number, number]): Body => {
  const [ux, uz] = [Math.cos(yaw), -Math.sin(yaw)]
  const middle = (rear + front) / 2
  return { x: x + ux * middle, z: z + uz * middle, ux, uz, half: (front - rear) / 2 }
}

/** The trip `motion` as it is drawn. `loadOffsetM`: how far the truck stands ahead of the box centre (`truckPath.ts`). Null when it goes nowhere. */
export function drawnTrip(motion: readonly MotionSegment[], loadOffsetM: number): DrawnTrip | null {
  const legs: DrivenLeg[] = []
  const runs: TruckRun[] = []
  for (const s of motion) {
    if (s.axis !== 'x' && s.axis !== 'z') continue
    if (s.from === s.to) continue
    const prev = legs[legs.length - 1]
    // it starts in line with its first leg, tail first when that is driven in reverse
    const ahead = driveYaw(s.axis, s.from, s.to)
    const leg = drivenLeg(s, prev ? prev.yaw1 : s.reverse ? ahead + Math.PI : ahead)
    addToRuns(runs, leg, prev)
    legs.push(leg)
  }
  const first = legs[0]
  if (!first) return null
  const axisAt = (axis: 'x' | 'z', t: number): number | null => {
    let at: DrivenLeg | undefined
    for (const l of legs) if (l.axis === axis && (at === undefined || l.t0 <= t)) at = l
    return at ? positionAt(at.seg, t) : null
  }
  /** An axis it never moves on: the stationary segment says where it stands. */
  const still = (axis: 'x' | 'z'): number => motion.find((s) => s.axis === axis)?.from ?? 0
  const centre = (t: number) => ({ x: axisAt('x', t) ?? still('x'), z: axisAt('z', t) ?? still('z') })
  for (const run of runs) run.start = centre(run.t0)
  const end = legs.reduce((t, l) => Math.max(t, l.t1), 0)
  return {
    end,
    topSpeed: legs.reduce((v, l) => Math.max(v, l.seg.vPeak), 0),
    centre,
    bodies(t) {
      const p = onRuns(runs, Math.max(t, first.t0), loadOffsetM)!
      const at = (m: number) => [p.x + Math.cos(p.yaw) * (loadOffsetM + m), p.z - Math.sin(p.yaw) * (loadOffsetM + m)] as const
      return [bodyAt(...at(0), p.yaw, TRAILER_M), bodyAt(...at(KINGPIN_M), p.yaw + p.articulationRad, TRACTOR_M)]
    },
  }
}

/** Whether two bodies are nearer than `TRUCK_GAP_M` (separating axes). */
function touch(a: Body, b: Body): boolean {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  const cos = Math.abs(a.ux * b.ux + a.uz * b.uz)
  const sin = Math.abs(a.ux * b.uz - a.uz * b.ux)
  for (const [p, q] of [[a, b], [b, a]]) {
    if (Math.abs(dx * p.ux + dz * p.uz) >= p.half + q.half * cos + HALF_WIDTH_M * sin + TRUCK_GAP_M) return false
    if (Math.abs(dz * p.ux - dx * p.uz) >= HALF_WIDTH_M + q.half * sin + HALF_WIDTH_M * cos + TRUCK_GAP_M) return false
  }
  return true
}

/**
 * The first start, out of those `next` offers (the first at or after a time that its zones allow), at which `trip` (times from its own
 * start) touches none of `others`. `stays`: it stands where the trip ends, so those that still pass there count too.
 */
export function clearTruckStart(trip: DrawnTrip | null, others: readonly DrawnTrip[], earliest: number, next: (from: number) => number, stays: boolean): number {
  let start = next(earliest)
  if (!trip) return start
  const mine = new Map<number, Body[]>()
  const bodiesOf = (k: number): Body[] => {
    let b = mine.get(k)
    if (!b) mine.set(k, (b = trip.bodies(k * CHECK_STEP_S)))
    return b
  }
  /** How far apart the two are at step `k` beyond `NEAR_M` (m). */
  const apart = (o: DrawnTrip, k: number): number => {
    const t = k * CHECK_STEP_S
    const [a, b] = [trip.centre(t), o.centre(start + t)]
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) - NEAR_M
  }
  const touchAt = (o: DrawnTrip, k: number): boolean => {
    const his = o.bodies(start + k * CHECK_STEP_S)
    return bodiesOf(k).some((p) => his.some((q) => touch(p, q)))
  }
  // where the last start failed is where the next one most likely fails
  let last: { o: DrawnTrip; k: number } | null = null
  const clash = (): boolean => {
    if (last && start + last.k * CHECK_STEP_S < last.o.end && touchAt(last.o, last.k)) return true
    for (const o of others) {
      const until = stays ? o.end - start : Math.min(o.end - start, trip.end)
      const closing = (trip.topSpeed + o.topSpeed) * CHECK_STEP_S
      for (let k = 0; k * CHECK_STEP_S < until; ) {
        const gap = apart(o, k)
        // too far apart to be near each other before this many steps
        if (gap > 0) k += Math.max(1, Math.floor(gap / closing))
        else if (touchAt(o, k)) {
          last = { o, k }
          return true
        } else k++
      }
    }
    return false
  }
  while (clash()) start = next(start + START_STEP_S)
  return start
}
