/**
 * The curve a truck is drawn along. The engine drives trucks along straight, axis-aligned legs that meet at corners; this
 * rounds them: a 90 degree turn becomes a quarter circle, a sidestep between two legs of the same direction (a lane
 * change, the gate's lanes) an S. Off the corners the curve is the engine's own line, so a truck at a kiosk or in a stall
 * stands exactly where the engine has it. Pure; distances are measured along the engine's legs.
 */
import { TRUCK_TURN_RADIUS_M } from '../engine'

export interface PlanPoint {
  x: number
  z: number
}

/** A sidestep up to this wide is drawn as one S (m), reaching this far along the legs before and after it (the gate queue plans with it: `LANE_SWING_M` in `engine/gateQueue.ts`). */
const SIDESTEP_MAX_M = 17
const SIDESTEP_REACH_M = 14

interface Piece {
  s0: number
  s1: number
  kind: 'line' | 'turn' | 'sidestep'
  /** Where the piece starts, its direction there (yaw, rad about +Y: 0 = +X, -PI/2 = +Z) and what it turns or steps by. */
  x: number
  z: number
  yaw: number
  /** turn: signed angle (rad) and radius; sidestep: length along and distance to the left. */
  angle: number
  radius: number
  along: number
  aside: number
}

/** A corner between legs `first` and `last`, reaching `into` the one and `outOf` the other (m): next to each other = a turn, a leg between = a sidestep. */
interface Bend {
  first: number
  last: number
  into: number
  outOf: number
  want: number
}
const isTurn = (b: Bend): boolean => b.last === b.first + 1

export interface PathPoint extends PlanPoint {
  yaw: number
  /** On a straight piece: the truck is on the engine's own line. */
  straight: boolean
}

export interface TruckPath {
  length: number
  /** The point at distance `s`; before the start and after the end the path runs straight on. */
  at(s: number): PathPoint
}

export const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * The rounded path through `points`. `startYaw`: the direction the path is entered in, when it is known (a truck that
 * stands at the start of a sidestep sets off along it, not sideways).
 */
export function roundedPath(points: PlanPoint[], startYaw?: number): TruckPath {
  const legs: { from: PlanPoint; len: number; yaw: number; s: number }[] = []
  let length = 0
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 1e-9) continue
    const raw = Math.atan2(-(b.z - a.z), b.x - a.x)
    const before = legs[legs.length - 1]
    const yaw = before ? before.yaw + wrapPi(raw - before.yaw) : startYaw === undefined ? raw : startYaw + wrapPi(raw - startYaw)
    if (before && Math.abs(yaw - before.yaw) < 1e-6) before.len += len
    else legs.push({ from: a, len, yaw, s: length })
    length += len
  }
  // the corners: which legs they join and how far they reach into each
  const bends: Bend[] = []
  for (let i = 0; i < legs.length; i++) {
    const enterYaw = i === 0 ? startYaw : legs[i - 1].yaw
    const next = legs[i + 1]
    if (next && enterYaw !== undefined && legs[i].len <= SIDESTEP_MAX_M && Math.abs(next.yaw - enterYaw) < 1e-6 && Math.abs(legs[i].yaw - enterYaw) > 1e-6) {
      const taken = bends[bends.length - 1]
      if (taken && taken.last === i) bends.pop() // the turn into this leg is part of the sidestep
      bends.push({ first: i - 1, last: i + 1, into: 0, outOf: 0, want: SIDESTEP_REACH_M })
      i++
      if (legs[i + 1]) bends.push({ first: i, last: i + 1, into: 0, outOf: 0, want: TRUCK_TURN_RADIUS_M })
    } else if (next) bends.push({ first: i, last: i + 1, into: 0, outOf: 0, want: TRUCK_TURN_RADIUS_M })
  }
  bends.forEach((b, k) => {
    // two bends share the leg between them: a turn takes its radius and a sidestep what is left, two alike half each
    const share = (leg: number, other: Bend | undefined) => {
      if (leg < 0) return 0
      const { len } = legs[leg]
      if (!other) return Math.min(b.want, len)
      if (isTurn(b) !== isTurn(other)) return isTurn(b) ? Math.min(b.want, len) : Math.min(b.want, Math.max(0, len - other.want))
      return Math.min(b.want, Math.max(len / 2, len - other.want))
    }
    b.into = share(b.first, bends[k - 1]?.last === b.first ? bends[k - 1] : undefined)
    b.outOf = share(b.last, bends[k + 1]?.first === b.last ? bends[k + 1] : undefined)
    if (isTurn(b)) b.into = b.outOf = Math.min(b.into, b.outOf)
  })
  const pieces: Piece[] = []
  const line = (leg: number, s0: number, s1: number) => {
    const l = legs[leg]
    if (s1 - s0 < 1e-9) return
    pieces.push({ s0, s1, kind: 'line', x: l.from.x + Math.cos(l.yaw) * (s0 - l.s), z: l.from.z - Math.sin(l.yaw) * (s0 - l.s), yaw: l.yaw, angle: 0, radius: 0, along: s1 - s0, aside: 0 })
  }
  let s = 0
  for (const b of bends) {
    const out = legs[b.last]
    const start = b.first < 0 ? 0 : legs[b.first].s + legs[b.first].len - b.into
    const end = out.s + b.outOf
    if (b.first >= 0) line(b.first, s, start)
    const yaw = b.first < 0 ? out.yaw : legs[b.first].yaw
    const from = b.first < 0 ? legs[0].from : { x: legs[b.first].from.x + Math.cos(yaw) * (start - legs[b.first].s), z: legs[b.first].from.z - Math.sin(yaw) * (start - legs[b.first].s) }
    if (end - start > 1e-9) {
      if (isTurn(b)) pieces.push({ s0: start, s1: end, kind: 'turn', ...from, yaw, angle: out.yaw - yaw, radius: b.into, along: 0, aside: 0 })
      else {
        const step = legs[b.first + 1]
        pieces.push({ s0: start, s1: end, kind: 'sidestep', ...from, yaw, angle: 0, radius: 0, along: b.into + b.outOf, aside: step.len * Math.sign(step.yaw - yaw) })
      }
    }
    s = end
  }
  if (legs.length > 0) line(legs.length - 1, s, length)
  const origin = points[0] ?? { x: 0, z: 0 }

  return {
    length,
    at(d) {
      if (pieces.length === 0) return { x: origin.x, z: origin.z, yaw: startYaw ?? 0, straight: true }
      let i = 0
      while (i + 1 < pieces.length && d >= pieces[i].s1) i++
      const p = pieces[i]
      const inside = Math.min(p.s1, Math.max(p.s0, d))
      const over = d - inside // beyond either end of the path: straight on
      const u = (inside - p.s0) / (p.s1 - p.s0)
      const cos = Math.cos(p.yaw)
      const sin = Math.sin(p.yaw)
      let along = inside - p.s0
      let aside = 0
      let yaw = p.yaw
      if (p.kind === 'turn') {
        const a = Math.abs(p.angle) * u
        along = p.radius * Math.sin(a)
        aside = Math.sign(p.angle) * p.radius * (1 - Math.cos(a))
        yaw += p.angle * u
      } else if (p.kind === 'sidestep') {
        along = p.along * u
        aside = p.aside * u * u * (3 - 2 * u)
        yaw += p.along > 0 ? Math.atan2(p.aside * 6 * u * (1 - u), p.along) : 0
      }
      // left of the direction of travel is -Z for a truck facing +X
      return {
        x: p.x + cos * along - sin * aside + Math.cos(yaw) * over,
        z: p.z - sin * along - cos * aside - Math.sin(yaw) * over,
        yaw,
        straight: p.kind === 'line',
      }
    },
  }
}

/** Points along the rounded path, about `stepM` apart in its bends and only the ends of its straights: for what is painted where trucks drive. */
export function pathPoints(path: TruckPath, stepM = 1.5): PathPoint[] {
  const steps = Math.max(1, Math.ceil(path.length / stepM))
  const all = Array.from({ length: steps + 1 }, (_, i) => path.at((path.length * i) / steps))
  return all.filter((p, i) => !(p.straight && all[i - 1]?.straight && all[i + 1]?.straight))
}

/** Where the middle trailer axle, the fifth wheel and the front axle are from the box centre (m, truck frame): the pivots in `truck-cab-high.meta.json`. */
export const BOGIE_M = -4.7
export const KINGPIN_M = 4.9
export const FRONT_AXLE_M = 8.4

/** Rounding noise on a straight reads as straight. */
const tidy = (rad: number): number => (Math.abs(rad) < 1e-9 ? 0 : rad)
const clamp = (v: number, max: number): number => Math.max(-max, Math.min(max, v))
/** This far from either end of its run a truck keeps to the path with its own centre (m). */
const OFFSET_FULL_M = 6

/**
 * A truck at distance `s` of its path: the chassis lies between the points its trailer axles and its fifth wheel follow,
 * the tractor points on to where its front axle goes, and the front wheels along the path there, so the cab leads into a
 * bend and the trailer follows. `forwards` false: it backs along the path, cab trailing. Near either end of the run those
 * points draw in, so a truck stands straight where it starts and stops. `offsetM`: how far the truck's own centre is ahead of
 * the box centre, which is what the engine places (a single 20 ft box: the truck stands 3 m further back). It is the truck
 * that keeps to the path, or its trailer would swing over the place beside; at either end of the run it is the box, for the
 * path may bend within those 3 m.
 */
export function truckOnPath(path: TruckPath, s: number, forwards: boolean, maxArticulation: number, maxSteer: number, offsetM = 0) {
  const f = forwards ? 1 : -1
  const reach = Math.max(0, Math.min(s, path.length - s))
  const offset = offsetM * Math.min(1, reach / OFFSET_FULL_M)
  const centre = s + f * offset
  const here = path.at(centre)
  const towards = (a: number, b: number): number => {
    // the direction from the point `a` m to the point `b` m ahead of the truck's centre, as a yaw of the path there
    if (b - a < 0.3) return path.at(centre + f * a).yaw
    const [p, q] = [path.at(centre + f * a), path.at(centre + f * b)]
    return here.yaw + wrapPi(Math.atan2(-(q.z - p.z), q.x - p.x) + (forwards ? 0 : Math.PI) - here.yaw)
  }
  const kingpin = Math.min(KINGPIN_M, reach)
  const front = Math.min(FRONT_AXLE_M, reach)
  const chassis = towards(Math.max(BOGIE_M, -reach), kingpin)
  const tractor = towards(kingpin, front)
  const yaw = forwards ? chassis : chassis - Math.PI
  return {
    x: here.x - Math.cos(yaw) * offset,
    z: here.z + Math.sin(yaw) * offset,
    straight: here.straight && (offset === 0 || (path.at(s).straight && Math.abs(wrapPi(yaw - here.yaw - (forwards ? 0 : Math.PI))) < 1e-6)),
    yaw,
    articulationRad: tidy(clamp(tractor - chassis, maxArticulation)),
    steerRad: tidy(clamp(path.at(centre + f * Math.min(FRONT_AXLE_M + 2, reach)).yaw - tractor, maxSteer)),
  }
}
