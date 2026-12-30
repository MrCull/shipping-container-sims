/**
 * Shuttle carriers keep apart: a trip departs only once its body stays clear of every other SHC's planned drive.
 *
 * Switched on by `apron.keepClear` (the presets). A trip is planned whole, so where each SHC will be is known: `clearStart`
 * steps the new trip through the others' plans and moves its departure on until no two bodies meet. A body is its drawn
 * outline seen from above, plus the box it carries; in a turn it takes the room of both headings. Where an SHC rests
 * without a plan is not known to end, so it counts for `REST_HOLD_S` only; resting places lie clear of the lanes.
 */
import type { ScenarioConfig } from '../scenario/types'
import { positionAt, type MotionSegment } from './kinematics'
import { laneGraphOf, type LaneGraph } from './laneGraph'
import { earliestStartAmong, type WindowSpec } from './reservations'
import type { ShcState, SimState } from './state'

/** [A] Half the length of an SHC over its frame and cab (m; `shc.meta.json`, `hero-shc.meta.json`). */
export const SHC_BODY_HALF_LENGTH_M = 4.6
/** [A] Half the width of an SHC over its walkways as drawn (m; `SHC_WIDTH_SCALE`): two side by side on pads 5.5 m apart just pass. */
export const SHC_BODY_HALF_WIDTH_M = 2.7
/** Half a 40 ft box: it sticks out of both ends of the carrier. */
const BOX_HALF_LENGTH_M = 6.1
const BOX_HALF_WIDTH_M = 1.25
/** Grid of the check (s). Departures lie on it. */
const STEP_S = 0.5
/** The drawn body swings into a new heading over this long (`modules/sceneModel.ts#TURN_S`). */
const TURN_S = 2
/** Room added all round a body that swings into a new heading (m): halfway round its corners reach past both headings. */
const TURN_ROOM_M = 0.5
/** An SHC at the end of its plan is taken to stand there this long (s). */
const REST_HOLD_S = 30
/** [A] The same at the clear position of a pad column with more than one row, where an SHC may wait for its way out behind others (s). */
const COLUMN_HOLD_S = 60
/** Give up looking for a clear departure after this long (s) and go by the zones alone. */
const SEARCH_S = 900

const ALONG_X = 1
const ALONG_Z = 2
const LOADED = 4

/** Where an SHC is at every grid step from `k0`: position and flags (heading, both in a turn; loaded). */
interface Track {
  k0: number
  x: number[]
  z: number[]
  flags: number[]
  /** Steps it is taken to stand at its last place. */
  hold: number
}

/** Rest heading by place: along X in the lanes and the parking area, along Z on the pad and queue spurs. */
function restHeading(graph: LaneGraph, x: number, z: number): number {
  return z > graph.layout.eastboundZ && x > firstSpurX(graph) - 1 ? ALONG_Z : ALONG_X
}

const spurX = new WeakMap<LaneGraph, number>()
function firstSpurX(graph: LaneGraph): number {
  let x = spurX.get(graph)
  if (x === undefined) {
    x = Math.min(...Object.values(graph.nodes).filter((n) => n.kind === 'padClear' || n.kind === 'queue').map((n) => n.x))
    spurX.set(graph, x)
  }
  return x
}

/** Is this the clear position of a pad column with more than one row? An SHC there stands in the way of the other pads of the column. */
const inPadColumn = (graph: LaneGraph, x: number, z: number): boolean => (graph.layout.padRows ?? 1) > 1 && z === graph.layout.padClearZ && graph.pads.some((p) => p.x === x)

/** The track of `segments` (times from 0 or absolute) for a trip that stands at `at` until its first drive. */
function trackOf(graph: LaneGraph, segments: readonly MotionSegment[], at: { x: number; z: number }): Track {
  const drives = segments.filter((s) => (s.axis === 'x' || s.axis === 'z') && s.from !== s.to)
  const lifts = segments.filter((s) => s.axis === 'lift')
  const k0 = Math.floor((segments[0]?.t0 ?? 0) / STEP_S)
  const k1 = Math.ceil((segments[segments.length - 1]?.t1 ?? 0) / STEP_S)
  const track: Track = { k0, x: [], z: [], flags: [], hold: 0 }
  let { x, z } = at
  let heading = restHeading(graph, x, z)
  let i = 0
  for (let k = k0; k <= k1; k++) {
    const t = k * STEP_S
    while (i < drives.length && drives[i].t1 <= t) {
      if (drives[i].axis === 'x') x = drives[i].to
      else z = drives[i].to
      heading = drives[i].axis === 'x' ? ALONG_X : ALONG_Z
      i++
    }
    let flags = heading
    const d = drives[i]
    if (d && d.t0 <= t) {
      if (d.axis === 'x') x = positionAt(d, t)
      else z = positionAt(d, t)
    }
    // the drive under way or just over: its heading, and the one before it while the body still swings
    const last = d && d.t0 <= t ? i : i - 1
    if (last >= 0) {
      const own = drives[last].axis === 'x' ? ALONG_X : ALONG_Z
      const before = last > 0 ? (drives[last - 1].axis === 'x' ? ALONG_X : ALONG_Z) : restHeading(graph, at.x, at.z)
      flags = t - drives[last].t0 < TURN_S ? own | before : own
    }
    let loaded = lifts.length > 0 && lifts[0].from > 0
    for (const l of lifts) if (l.t0 <= t) loaded = l.to > 0 || l.t1 > t
    track.x.push(x)
    track.z.push(z)
    track.flags.push(loaded ? flags | LOADED : flags)
  }
  track.hold = (inPadColumn(graph, x, z) ? COLUMN_HOLD_S : REST_HOLD_S) / STEP_S
  return track
}

const cache = new WeakMap<readonly MotionSegment[], Track>()
/** The track of an SHC's current plan (kept per motion array: a new trip installs a new one). */
function plannedTrack(graph: LaneGraph, shc: ShcState): Track {
  let track = cache.get(shc.motion)
  if (!track) {
    const end = graph.nodes[shc.nodeId]
    const from = (axis: 'x' | 'z'): number => shc.motion.find((s) => s.axis === axis)?.from ?? end[axis]
    track = trackOf(graph, shc.motion, { x: from('x'), z: from('z') })
    cache.set(shc.motion, track)
  }
  return track
}

/** Do two bodies `dx`, `dz` apart meet? */
export function bodiesMeet(dx: number, dz: number, a: number, b: number): boolean {
  const adx = Math.abs(dx)
  const adz = Math.abs(dz)
  const turning = (flags: number): number => ((flags & ALONG_X) && (flags & ALONG_Z) ? TURN_ROOM_M : 0)
  const room = turning(a) + turning(b)
  if (adx >= 2 * BOX_HALF_LENGTH_M + room || adz >= 2 * BOX_HALF_LENGTH_M + room) return false
  for (const ha of [ALONG_X, ALONG_Z]) {
    if (!(a & ha)) continue
    for (const hb of [ALONG_X, ALONG_Z]) {
      if (!(b & hb)) continue
      for (let boxA = 0; boxA <= (a & LOADED ? 1 : 0); boxA++)
        for (let boxB = 0; boxB <= (b & LOADED ? 1 : 0); boxB++) {
          const la = boxA ? BOX_HALF_LENGTH_M : SHC_BODY_HALF_LENGTH_M
          const wa = boxA ? BOX_HALF_WIDTH_M : SHC_BODY_HALF_WIDTH_M
          const lb = boxB ? BOX_HALF_LENGTH_M : SHC_BODY_HALF_LENGTH_M
          const wb = boxB ? BOX_HALF_WIDTH_M : SHC_BODY_HALF_WIDTH_M
          const x = (ha === ALONG_X ? la : wa) + (hb === ALONG_X ? lb : wb)
          const z = (ha === ALONG_X ? wa : la) + (hb === ALONG_X ? wb : lb)
          if (adx < x + room && adz < z + room) return true
        }
    }
  }
  return false
}

/** Does `track`, shifted by `shift` steps, meet `other`? Both stand at their last place for `REST_HOLD_S` after it; `stays`: `track` for as long as `other` has a plan. */
function tracksMeet(track: Track, shift: number, other: Track, stays: boolean): boolean {
  const n = track.x.length
  const m = other.x.length
  const base = track.k0 + shift - other.k0
  const last = Math.min(stays ? Infinity : n - 1 + track.hold, m - 1 + other.hold - base)
  for (let k = 0; k <= last; k++) {
    const i = Math.min(k, n - 1)
    const j = Math.max(0, Math.min(k + base, m - 1))
    // both at rest at their ends: neither moves again within the plans
    if (k > n - 1 && k + base > m - 1) return false
    if (bodiesMeet(track.x[i] - other.x[j], track.z[i] - other.z[j], track.flags[i], other.flags[j])) return true
  }
  return false
}

/**
 * Earliest departure from `from` on at which the trip holds its conflict zones (`earliestStart`) and, with
 * `apron.keepClear`, stays clear of every other SHC's plan.
 */
export function clearStart(state: SimState, config: ScenarioConfig, shc: ShcState, segments: readonly MotionSegment[], windows: WindowSpec[], from: number): number {
  const byZones = earliestStartAmong(state.reservations, windows, from)
  const graph = laneGraphOf(config)
  if (!graph.layout.keepClear || state.subsystems.shc === 'instant' || segments.length === 0) return byZones
  const track = trackOf(graph, segments, graph.nodes[shc.nodeId])
  const others = Object.values(state.shcs)
    .filter((o) => o.id !== shc.id && o.motion.length > 0 && o.motion[o.motion.length - 1].t1 > state.now)
    .map((o) => plannedTrack(graph, o))
  // with more rows of pads an SHC that stands at a clear position is in the way of the other pads of its column (`columnHolders`)
  const stays = inPadColumn(graph, track.x[track.x.length - 1], track.z[track.z.length - 1])
  const grid = (t: number): number => Math.ceil(t / STEP_S - 1e-9)
  let k = grid(byZones)
  const limit = k + SEARCH_S / STEP_S
  while (k <= limit) {
    const zoned = grid(earliestStartAmong(state.reservations, windows, k * STEP_S))
    if (zoned > k) {
      k = zoned
      continue
    }
    const hit = others.findIndex((o) => tracksMeet(track, k, o, stays))
    if (hit < 0) return k * STEP_S
    // the one in the way is likely still in the way half a second later: ask it first
    others.unshift(...others.splice(hit, 1))
    k++
  }
  return byZones
}
