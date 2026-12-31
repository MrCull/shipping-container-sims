/**
 * How trucks drive in the queue before the gate (#614): along one way from where they appear to its head, never nearer than
 * `QUEUE_GAP_M` to the truck in front. No conflict zones here: the queue is one file, so a truck only has to watch the ones ahead.
 * It sets off as soon as the whole drive keeps that distance. Pure and deterministic.
 *
 *   gate lanes  <-  head (0 m)  <-  slots  <-  turn off the access road  <-  slots  <-  where trucks appear
 *                   passing file, `PASSING_FILE_M` to the driver's left: a truck that goes ahead of a blocked head (#184)
 *
 * A place on the way is given in metres before the head. Trucks are drawn cutting the corner (`modules/truckPath.ts`), which
 * brings them nearer each other there than the road distance says, and swinging over to their gate lane, which starts before the head:
 * `drawnBeforeM` counts what is left.
 */
import { positionAt, type AxisProfile, type CornerModel, type MotionSegment } from './kinematics'
import { GATE_ISLAND_W_M, GATE_LANE_W_M, QUEUE_PITCH_M, queueCornerM, queueSlotM, TRUCK_TURN_RADIUS_M, type LandsideGraph } from './landsideGraph'
import { TripBuilder, type Waypoint } from './subsystems/shc'

/** [A] Least distance between two trucks driving in the queue, box centre to box centre (m): 0.6 m between their bumpers in the worst case (`QUEUE_PITCH_M`). */
export const QUEUE_GAP_M = 20
/** The passing file runs this far beside the queue (m): the pitch of the gate's lanes. */
const PASSING_FILE_M = GATE_LANE_W_M + GATE_ISLAND_W_M
/** A corner drawn as a quarter circle is this much shorter per metre of road. */
const CORNER_SHARE = Math.PI / 4
/** The swing over from the queue to a gate lane is drawn over this much road before the head and after it (m): `SIDESTEP_REACH_M` in `modules/truckPath.ts`. */
const LANE_SWING_M = 14
/** Steps in which a start is put off, and in which a drive is checked (s). */
const START_STEP_S = 0.25
const CHECK_STEP_S = 0.5

interface Place {
  x: number
  z: number
}

/** The place `m` metres before the head, in the queue or in the passing file. */
function placeAt(g: LandsideGraph, m: number, passing: boolean): Place {
  const aside = passing ? PASSING_FILE_M : 0
  const corner = queueCornerM(g)
  if (m <= corner) return { x: r3(g.gate.queueX - g.dir * aside), z: r3(g.gate.queueHeadZ + m) }
  return { x: r3(g.gate.queueX + g.dir * (m - corner)), z: (g.access as NonNullable<LandsideGraph['access']>).z + aside }
}

/** Metres before the head of a place on the way; below 0 past the head, on the way through the gate. */
function metresBefore(g: LandsideGraph, p: Place): number {
  if (g.access && p.z >= g.access.z - 1e-6) return queueCornerM(g) + Math.max(0, g.dir * (p.x - g.gate.queueX))
  return p.z - g.gate.queueHeadZ
}

/** Metres before the head along the curve trucks are drawn on. */
function drawnM(g: LandsideGraph, m: number): number {
  const into = m - (queueCornerM(g) - TRUCK_TURN_RADIUS_M)
  if (!(into > 0)) return m
  return m - (1 - CORNER_SHARE) * Math.min(into, 2 * TRUCK_TURN_RADIUS_M)
}

/** Position on one axis at `t`: on the drive under way, before the first one where it starts, after the last where it ended. */
function axisAt(motion: readonly MotionSegment[], axis: 'x' | 'z', t: number, rest: number): number {
  let at: MotionSegment | undefined
  for (const s of motion) if (s.axis === axis && (at === undefined || s.t0 <= t)) at = s
  return at ? positionAt(at, t) : rest
}

/** Where a truck is drawn at `t`, in metres before the head: `rest` is where it stands on an axis it has no drive on. */
function drawnBeforeM(g: LandsideGraph, motion: readonly MotionSegment[], t: number, rest: Place = { x: g.gate.queueX, z: g.gate.queueHeadZ }): number {
  const place = { x: axisAt(motion, 'x', t, rest.x), z: axisAt(motion, 'z', t, rest.z) }
  const m = metresBefore(g, place)
  if (m >= LANE_SWING_M) return drawnM(g, m)
  // on its way to a gate lane it drives across at the head and then on; drawn, it does both at once and is a little behind
  const last = motion[motion.length - 1]
  if (!last || last.axis !== 'z' || last.to >= g.gate.queueHeadZ) return m
  const across = Math.abs(axisAt(motion, 'x', Infinity, rest.x) - g.gate.queueX)
  const driven = LANE_SWING_M - m + (m > 0 ? 0 : Math.abs(place.x - g.gate.queueX))
  const swing = 2 * LANE_SWING_M + across
  return driven >= swing ? m : LANE_SWING_M - (2 * LANE_SWING_M * driven) / swing
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000

const placeOf = (g: LandsideGraph, motion: readonly MotionSegment[], t: number): Place => ({
  x: axisAt(motion, 'x', t, g.gate.queueX),
  z: axisAt(motion, 'z', t, g.gate.queueHeadZ),
})

/** When a truck's planned drives are over (0 without any). */
export const restAt = (motion: readonly MotionSegment[]): number => motion.reduce((t, s) => Math.max(t, s.t1), 0)

/** The drives of `motion` still to be known at `now`: those not over, and the last one of each axis, which says where the truck stands. */
export function currentMotion(motion: readonly MotionSegment[], now: number): MotionSegment[] {
  return motion.filter((s, i) => s.t1 > now || !motion.some((o, k) => k > i && o.axis === s.axis))
}

export interface QueueDrive {
  id: string
  now: number
  drive: AxisProfile
  corner: CornerModel
  instant: boolean
  /** The trucks in front: their planned drives. */
  ahead: readonly (readonly MotionSegment[])[]
}

/** The way from `from` to `to` as corners, with the change to the passing file first. */
function wayTo(g: LandsideGraph, from: Place, to: number, passing: boolean): Waypoint[] {
  const m = metresBefore(g, from)
  const corner = queueCornerM(g)
  const places = [placeAt(g, m, passing)]
  if (m > corner && to < corner) {
    const [before, after] = [placeAt(g, corner + 1, passing), placeAt(g, corner - 1, passing)]
    places.push({ x: after.x, z: before.z })
  }
  places.push(placeAt(g, to, passing))
  return places.map((p) => ({ nodeId: '', ...p, zone: null, edgeZone: null }))
}

/** A drive along the queue to `to` metres before the head, starting no sooner than `earliest` and as soon as it keeps its distance all the way. */
function driveTo(g: LandsideGraph, q: QueueDrive, from: Place, to: number, passing: boolean, earliest: number): MotionSegment[] {
  const trip = new TripBuilder({ layout: { zoneClearanceM: 0 } }, q.id, { nodeId: '', ...from, zone: null, edgeZone: null }, q.instant, q.corner)
  trip.driveThrough(wayTo(g, from, to, passing), q.drive)
  if (trip.segments.length === 0) return []
  const clear = (start: number): boolean => {
    for (let t = 0; ; t = Math.min(trip.t, t + CHECK_STEP_S)) {
      const mine = drawnBeforeM(g, trip.segments, t, from)
      for (const motion of q.ahead) if (mine - drawnBeforeM(g, motion, start + t) < QUEUE_GAP_M - 1e-6) return false
      if (t >= trip.t) return true
    }
  }
  let start = earliest
  if (!q.instant) {
    // once every truck in front stands there is nothing left to wait for
    const latest = Math.max(earliest, ...q.ahead.map(restAt))
    while (start < latest && !clear(start)) start = Math.min(latest, start + START_STEP_S)
  }
  return trip.segments.map((s) => ({ ...s, t0: s.t0 + start, t1: s.t1 + start }))
}

/**
 * The drive in of a truck that arrives now, to slot `index`. It appears where the access road or the terminal road starts, and behind
 * the truck in front when that one is still near there or the queue reaches that far.
 */
export function arrivalDrive(g: LandsideGraph, index: number, q: QueueDrive): MotionSegment[] {
  const to = queueSlotM(g, index)
  let m = Math.max(to, g.access ? queueCornerM(g) + Math.abs(g.access.fromX - g.gate.queueX) : g.gate.spawnZ - g.gate.queueHeadZ)
  if (!q.instant)
    for (const motion of q.ahead) {
      const short = QUEUE_PITCH_M - (drawnM(g, m) - drawnBeforeM(g, motion, q.now))
      if (short > 0) m += short
    }
  const from = placeAt(g, m, false)
  const driven = driveTo(g, q, from, to, false, q.now)
  // an axis it does not move on still says where it stands
  const still = (['x', 'z'] as const)
    .filter((axis) => !driven.some((s) => s.axis === axis))
    .map((axis): MotionSegment => ({ entityId: q.id, axis, from: from[axis], to: from[axis], t0: q.now, t1: q.now, vPeak: 0, accel: q.drive.accel, decel: q.drive.decel }))
  return [...still, ...driven]
}

/** The drive up of a queued truck from where its planned drives end: to slot `index`, or (`passing`) past the queue to its head. Empty when it stands there. */
export function moveUpDrive(g: LandsideGraph, motion: readonly MotionSegment[], index: number, passing: boolean, q: QueueDrive): MotionSegment[] {
  const earliest = Math.max(q.now, restAt(motion))
  return driveTo(g, q, placeOf(g, motion, earliest), passing ? 0 : queueSlotM(g, index), passing, earliest)
}

/** Whether the truck with drives `motion` is, at `t`, in front of the one with drives `of`. */
export const isAhead = (g: LandsideGraph, motion: readonly MotionSegment[], of: readonly MotionSegment[], t: number): boolean =>
  metresBefore(g, placeOf(g, motion, t)) < metresBefore(g, placeOf(g, of, t))
