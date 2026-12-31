/**
 * Gangway of a vessel alongside: the accommodation ladder from the main deck down along the hull to the quay edge, with
 * a landing at the top, steps and handrails. Pure geometry in the vessel's root frame, as the mooring lines
 * (`mooringLines.ts`), which share its mesh: it appears with the last line made fast and costs no draw call of its own.
 */
import type { Point } from './mooringLines'
import { HULL_COAMING_M } from './hullHatchOpening'
import { hullPlacement, type HullMeta } from './vesselHull'

/** [A] Clear width between the stringers, handrail height and slope of the ladder. */
const WIDTH_M = 0.9
const RAIL_M = 1.05
const SLOPE = Math.tan((38 * Math.PI) / 180)
/** The foot stands on the quay edge, short of the bollards (1.6 m) and the crane rail (3 m); the landing hangs just off the hull. */
const FOOT_Z = 0.6
const LANDING_OFF_HULL_M = 0.75
/** The stern spring line leads about 52 m forward: the foot of a ladder ahead of a stern bridge stands clear of it. */
const CLEAR_OF_SPRING_M = 56

/** Middle of the landing at deck height, and of the foot on the quay. The ladder leads aft going down. */
export function gangwayEnds(meta: HullMeta): { landing: Point; foot: Point } {
  const place = hullPlacement(meta, 0)
  const deckY = meta.bayGrid.holdTopY - HULL_COAMING_M + place.y
  const run = deckY / SLOPE
  const bridge = meta.superstructures.find((s) => s.kind === 'bridge')!
  const footX = Math.max(CLEAR_OF_SPRING_M, (bridge.fromX + bridge.toX) / 2 - run)
  return {
    landing: [footX + run, deckY, place.z + meta.dimensions.beamM / 2 + LANDING_OFF_HULL_M],
    foot: [footX, 0.1, FOOT_Z],
  }
}

/** Triangle list of the gangway: positions and flat normals. */
export function gangwayGeometry(meta: HullMeta): { position: number[]; normal: number[] } {
  const { landing, foot } = gangwayEnds(meta)
  const position: number[] = []
  const normal: number[] = []
  const quad = (a: Point, b: Point, c: Point, d: Point, n: Point): void => {
    for (const p of [a, b, c, a, c, d]) {
      position.push(...p)
      normal.push(...n)
    }
  }
  /** A bar of `w` (z) by `h` (y) from `a` to `b`, which differ mostly in x: four sides. */
  const bar = (a: Point, b: Point, w: number, h: number): void => {
    const at = (p: Point, y: number, z: number): Point => [p[0], p[1] + (y * h) / 2, p[2] + (z * w) / 2]
    const [lo, hi] = a[0] <= b[0] ? [a, b] : [b, a]
    quad(at(lo, 1, 1), at(hi, 1, 1), at(hi, 1, -1), at(lo, 1, -1), [0, 1, 0])
    quad(at(lo, -1, -1), at(hi, -1, -1), at(hi, -1, 1), at(lo, -1, 1), [0, -1, 0])
    quad(at(lo, -1, 1), at(hi, -1, 1), at(hi, 1, 1), at(lo, 1, 1), [0, 0, 1])
    quad(at(hi, -1, -1), at(lo, -1, -1), at(lo, 1, -1), at(hi, 1, -1), [0, 0, -1])
  }
  /** An upright of 6 cm square. */
  const post = ([x, y, z]: Point, height: number): void => {
    const r = 0.03
    quad([x - r, y, z + r], [x + r, y, z + r], [x + r, y + height, z + r], [x - r, y + height, z + r], [0, 0, 1])
    quad([x + r, y, z - r], [x - r, y, z - r], [x - r, y + height, z - r], [x + r, y + height, z - r], [0, 0, -1])
    quad([x + r, y, z + r], [x + r, y, z - r], [x + r, y + height, z - r], [x + r, y + height, z + r], [1, 0, 0])
    quad([x - r, y, z - r], [x - r, y, z + r], [x - r, y + height, z + r], [x - r, y + height, z - r], [-1, 0, 0])
  }
  const on = (t: number, dy: number, dz: number): Point => [
    foot[0] + (landing[0] - foot[0]) * t,
    foot[1] + (landing[1] - foot[1]) * t + dy,
    foot[2] + (landing[2] - foot[2]) * t + dz,
  ]
  const length = Math.hypot(landing[0] - foot[0], landing[1] - foot[1])
  const steps = Math.round(length / 0.7)
  const posts = Math.round(length / 3)
  for (const side of [-1, 1]) {
    const z = (side * WIDTH_M) / 2
    bar(on(0, 0.1, z), on(1, 0.1, z), 0.08, 0.3)
    bar(on(0, RAIL_M, z), on(1, RAIL_M, z), 0.06, 0.06)
    for (let i = 0; i <= posts; i++) post(on(i / posts, 0.1, z), RAIL_M - 0.1)
  }
  for (let i = 1; i < steps; i++) {
    const [x, y, z] = on(i / steps, 0.12, 0)
    bar([x - 0.14, y, z], [x + 0.14, y, z], WIDTH_M, 0.04)
  }
  // the landing: a platform along the hull with its outboard rail
  const [x, y, z] = landing
  bar([x, y + 0.1, z], [x + 1.8, y + 0.1, z], WIDTH_M + 0.4, 0.12)
  bar([x, y + RAIL_M, z + WIDTH_M / 2], [x + 1.8, y + RAIL_M, z + WIDTH_M / 2], 0.06, 0.06)
  post([x + 1.77, y + 0.1, z + WIDTH_M / 2], RAIL_M - 0.1)
  return { position, normal }
}
