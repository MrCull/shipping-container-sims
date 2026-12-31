/**
 * Gangway of a vessel alongside: an aluminium accommodation ladder after ISO 5488 (0.6 m clear width, steps every 0.35 m,
 * stanchions at most 1.5 m apart, handrails at 1 m and half that height) from a landing at the main deck down along the
 * hull to a roller on the quay edge. Near its foot it hangs by a bail and two wires from a davit on the deck, and a safety
 * net closes both sides. Pure geometry in the vessel's root frame, as the mooring lines (`mooringLines.ts`), which share
 * its mesh: it appears with the last line made fast and costs no draw call of its own.
 */
import { Color } from 'three'
import type { Point } from './mooringLines'
import { HULL_COAMING_M } from './hullHatchOpening'
import { hullPlacement, type HullMeta } from './vesselHull'

/** ISO 5488: clear width, handrail height, step pitch of a ladder over 18 m long, widest stanchion spacing (m). */
const WIDTH_M = 0.6
const RAIL_M = 1
const STEP_M = 0.35
const STANCHION_M = 1.5
/** [A] Slope of the ladder; the standard allows 55 degrees. */
const SLOPE = Math.tan((38 * Math.PI) / 180)
/** The foot stands on the quay edge, short of the bollards (1.6 m) and the crane rail (3 m); the landing hangs just off the hull. */
const FOOT_Z = 0.6
const LANDING_OFF_HULL_M = 0.75
const LANDING_M = 1.8
/** The stern spring line leads about 52 m forward: the foot of a ladder ahead of a stern bridge stands clear of it. */
const CLEAR_OF_SPRING_M = 56
/** [A] The bail sits this far up the ladder from its foot, and the davit's head this far above the deck. */
const BAIL_M = 3.2
const DAVIT_M = 3.4

const ALUMINIUM = new Color('#c6cbcf')
const TREAD = new Color('#8b9399')
const WHITE = new Color('#e9ebed')
const DARK = new Color('#2f3438')
const NET = new Color('#6fb39a')
const ORANGE = new Color('#ee5a1c')

/** Middle of the landing at deck height, and of the foot on the quay. The ladder leads aft going down. */
export function gangwayEnds(meta: HullMeta): { landing: Point; foot: Point } {
  const place = hullPlacement(meta, 0)
  const deckY = meta.bayGrid.holdTopY - HULL_COAMING_M + place.y
  const run = deckY / SLOPE
  const bridge = meta.superstructures.find((s) => s.kind === 'bridge')!
  const footX = Math.max(CLEAR_OF_SPRING_M, (bridge.fromX + bridge.toX) / 2 - run)
  return {
    landing: [footX + run, deckY, place.z + meta.dimensions.beamM / 2 + LANDING_OFF_HULL_M],
    foot: [footX, 0.22, FOOT_Z],
  }
}

export interface GangwayGeometry {
  /** Triangle list: positions, flat normals and colours, three numbers per vertex. */
  position: number[]
  normal: number[]
  colour: number[]
  /** Vertices of the plain ladder at the front of the list; what follows shows only close up. */
  plainVertices: number
}

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: Point): Point => {
  const n = Math.hypot(...a) || 1
  return [a[0] / n, a[1] / n, a[2] / n]
}
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const move = (p: Point, x: number, y: number, z: number): Point => [p[0] + x, p[1] + y, p[2] + z]

export function gangwayGeometry(meta: HullMeta): GangwayGeometry {
  const { landing, foot } = gangwayEnds(meta)
  const hullZ = landing[2] - LANDING_OFF_HULL_M
  const position: number[] = []
  const normal: number[] = []
  const colour: number[] = []

  /** A flat four-sided face seen from the side `towards` points to. */
  const quad = (a: Point, b: Point, c: Point, d: Point, towards: Point, paint: Color): void => {
    let n = unit(cross(sub(b, a), sub(c, a)))
    if (dot(n, towards) < 0) {
      ;[b, d] = [d, b]
      n = [-n[0], -n[1], -n[2]]
    }
    for (const p of [a, b, c, a, c, d]) {
      position.push(...p)
      normal.push(...n)
      colour.push(paint.r, paint.g, paint.b)
    }
  }
  /** A bar of `w` (level) by `h` between two points, open at the ends unless `capped`. */
  const bar = (a: Point, b: Point, w: number, h: number, paint: Color, capped = false): void => {
    const along = unit(sub(b, a))
    const side = unit(cross(along, Math.abs(along[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]))
    const up = cross(side, along)
    const at = (p: Point, s: number, u: number): Point => [0, 1, 2].map((k) => p[k]! + (side[k]! * s * w + up[k]! * u * h) / 2) as Point
    for (const [s0, u0, s1, u1] of [[1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1], [1, -1, 1, 1]] as const) {
      const out = sub(at(a, s0 + s1, u0 + u1), a)
      quad(at(a, s0, u0), at(b, s0, u0), at(b, s1, u1), at(a, s1, u1), out, paint)
    }
    if (!capped) return
    quad(at(a, 1, 1), at(a, -1, 1), at(a, -1, -1), at(a, 1, -1), sub(a, b), paint)
    quad(at(b, 1, 1), at(b, -1, 1), at(b, -1, -1), at(b, 1, -1), sub(b, a), paint)
  }
  /** A cylinder across the ladder (axis z). */
  const roller = ([x, y, z]: Point, r: number, length: number, paint: Color): void => {
    const rim = (k: number, dz: number, f = 1): Point => [x + f * r * Math.cos((k * Math.PI) / 5), y + f * r * Math.sin((k * Math.PI) / 5), z + dz]
    for (let k = 0; k < 10; k++) {
      quad(rim(k, -length / 2), rim(k + 1, -length / 2), rim(k + 1, length / 2), rim(k, length / 2), sub(rim(k + 0.5, 0), [x, y, z]), paint)
      if (k % 2 === 0) for (const s of [-1, 1]) quad(rim(k, (s * length) / 2), rim(k + 1, (s * length) / 2), rim(k + 2, (s * length) / 2), rim(k, (s * length) / 2, 0), [0, 0, s], paint)
    }
  }
  /** A point `t` of the way up the ladder, off its centre line. */
  const on = (t: number, dy: number, dz: number): Point => move(mix(foot, landing, t), 0, dy, dz)
  const length = Math.hypot(...sub(landing, foot))
  const outer = WIDTH_M / 2 + 0.05
  const sides = [-1, 1] as const

  // the plain ladder: stringers, handrails, landing, davit
  for (const side of sides) {
    bar(on(0, 0.05, side * outer), on(1, 0.05, side * outer), 0.07, 0.26, ALUMINIUM, true)
    bar(on(0.01, RAIL_M, side * outer), on(1, RAIL_M, side * outer), 0.05, 0.05, ALUMINIUM)
  }
  const [lx, ly, lz] = landing
  const edge = WIDTH_M / 2 + 0.2
  bar([lx, ly, lz], [lx + LANDING_M, ly, lz], 2 * edge, 0.1, TREAD, true)
  bar([lx, ly + RAIL_M, lz + edge], [lx + LANDING_M, ly + RAIL_M, lz + edge], 0.05, 0.05, ALUMINIUM)
  bar([lx + LANDING_M, ly + RAIL_M, lz + edge], [lx + LANDING_M, ly + RAIL_M, hullZ], 0.05, 0.05, ALUMINIUM)
  const bail = BAIL_M / length
  const hang = on(bail, 0, 0)
  const head: Point = [hang[0], ly + DAVIT_M, hang[2]]
  const post: Point = [hang[0], ly, hullZ - 0.7]
  bar(post, [post[0], head[1] - 0.5, post[2]], 0.34, 0.34, WHITE)
  bar([post[0], head[1] - 0.6, post[2] - 0.2], move(head, 0, 0, 0.25), 0.26, 0.3, WHITE, true)
  bar([post[0], ly + 1.6, post[2]], mix([post[0], head[1] - 0.6, post[2]], head, 0.55), 0.16, 0.16, WHITE)
  const plainVertices = position.length / 3

  // close up: steps, stanchions, middle rails
  const steps = Math.floor(length / STEP_M)
  for (let i = 1; i < steps; i++) {
    const p = on(i / steps, 0.1, 0)
    const at = (dx: number, dz: number, dy = 0): Point => move(p, dx, dy, (dz * WIDTH_M) / 2)
    quad(at(-0.13, -1), at(0.13, -1), at(0.13, 1), at(-0.13, 1), [0, 1, 0], TREAD)
    quad(at(-0.13, -1), at(0.13, -1), at(0.13, 1), at(-0.13, 1), [0, -1, 0], TREAD)
    quad(at(-0.13, -1), at(-0.13, 1), at(-0.13, 1, -0.05), at(-0.13, -1, -0.05), [-1, 0, 0], ALUMINIUM)
  }
  const bays = Math.ceil(length / STANCHION_M)
  for (const side of sides) {
    bar(on(0.01, RAIL_M / 2, side * outer), on(1, RAIL_M / 2, side * outer), 0.035, 0.035, ALUMINIUM)
    for (let i = 0; i <= bays; i++) {
      const t = Math.max(0.01, i / bays)
      bar(on(t, 0.05, side * outer), on(t, RAIL_M, side * outer), 0.045, 0.045, ALUMINIUM)
    }
    // safety net: crossing cords from the stringer to the handrail
    const cords = Math.round(length / 0.6)
    for (let i = 1; i < cords; i++) {
      for (const [y0, y1] of [[0.12, RAIL_M], [RAIL_M, 0.12]] as const) {
        const [a, b] = [on(i / cords, y0, side * (outer + 0.04)), on((i + 1) / cords, y1, side * (outer + 0.04))]
        // 3 cm across the cord, or it would thin out to nothing
        const run = sub(b, a)
        const across = [(-run[1] * 0.03) / Math.hypot(run[0], run[1]), (run[0] * 0.03) / Math.hypot(run[0], run[1])] as const
        for (const s of sides) quad(a, b, move(b, across[0], across[1], 0), move(a, across[0], across[1], 0), [0, 0, s], NET)
      }
    }
  }
  // landing: toe boards, stanchions, middle rail, brackets back to the hull, lifebuoy and lamp
  for (const [x, z] of [[0, edge], [LANDING_M / 2, edge], [LANDING_M, edge], [LANDING_M, -0.2]] as const) bar([lx + x, ly, lz + z], [lx + x, ly + RAIL_M, lz + z], 0.045, 0.045, ALUMINIUM)
  bar([lx, ly + RAIL_M / 2, lz + edge], [lx + LANDING_M, ly + RAIL_M / 2, lz + edge], 0.035, 0.035, ALUMINIUM)
  bar([lx, ly + 0.12, lz + edge], [lx + LANDING_M, ly + 0.12, lz + edge], 0.02, 0.14, ALUMINIUM)
  for (const x of [0.25, LANDING_M - 0.25]) bar([lx + x, ly - 1, hullZ + 0.08], [lx + x, ly - 0.05, lz + edge - 0.1], 0.1, 0.1, WHITE)
  const ring = (k: number): Point => [lx + LANDING_M * 0.75 + 0.3 * Math.cos((k * Math.PI) / 5), ly + 0.62 + 0.3 * Math.sin((k * Math.PI) / 5), lz + edge + 0.08]
  for (let k = 0; k < 10; k++) bar(ring(k), ring(k + 1), 0.11, 0.11, k % 5 === 0 ? WHITE : ORANGE)
  // foot: rollers on their bracket, and the flap that bridges the last step
  for (const side of sides) roller([foot[0] - 0.08, 0.17, foot[2] + side * 0.24], 0.17, 0.12, DARK)
  bar([foot[0] - 0.08, 0.17, foot[2] - outer], [foot[0] - 0.08, 0.17, foot[2] + outer], 0.06, 0.06, ALUMINIUM)
  bar([foot[0] - 0.7, 0.06, foot[2]], [foot[0] + 0.05, 0.34, foot[2]], WIDTH_M, 0.04, TREAD, true)
  // the bail under the ladder, its wires over the davit's sheaves, and the winch
  bar(move(hang, 0, -0.14, -outer - 0.12), move(hang, 0, -0.14, outer + 0.12), 0.1, 0.1, WHITE, true)
  for (const side of sides) {
    const low = move(hang, 0, -0.14, side * (outer + 0.1))
    const top: Point = [head[0], head[1] - 0.2, head[2] + side * 0.12]
    bar(low, move(low, 0, 1.5, 0), 0.07, 0.07, WHITE)
    bar(move(low, 0, 1.5, 0), top, 0.03, 0.03, DARK)
    roller([head[0], head[1] - 0.12, head[2] + side * 0.12], 0.2, 0.06, DARK)
  }
  roller([post[0] + 0.45, ly + 0.55, post[2]], 0.26, 0.5, DARK)
  bar([post[0] + 0.15, ly + 0.2, post[2]], [post[0] + 0.85, ly + 0.2, post[2]], 0.6, 0.4, WHITE, true)
  bar([post[0] + 0.45, ly + 0.8, post[2]], [post[0], head[1] - 0.4, post[2] + 0.1], 0.03, 0.03, DARK)
  return { position, normal, colour, plainVertices }
}
