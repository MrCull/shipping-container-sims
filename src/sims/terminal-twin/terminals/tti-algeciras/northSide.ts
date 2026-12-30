/**
 * The ground between TTI's yard and the North Quay, in use as scenery. [V] what stands where, from the aerial photo
 * (`docs/reference/tti-algeciras/aerial-tti-terminal-road-layout.webp`, 0.96 m a pixel): beside the quay, stacks of empties by
 * line and then boxed trailers; in the middle, loose lines of boxes and then trailers in bays; against the first yard block, a
 * row of trailers. [A] tiers, sizes and lines. The first strip keeps to the quay, the last to the yard and the middle one
 * lies halfway, so the picture follows when the yard or the shuttle lanes move. Seeded, so it is the same on every load.
 */
import { lcg } from '../../modules/backdropGeometry'
import { liveryIndexForBox } from '../../modules/boxLivery'
import type { GroundSite, GroundStore } from '../../modules/groundStore'
import { CONTAINER_DIMS } from '../../modules/sceneModel'
import { LINE_OWNER_PREFIX } from '../../scenario/lines'
import type { ContainerSize } from '../../scenario/types'
import { NORTH_QUAY_LENGTH_M, TTI_GROUND } from './constants'

/** Widths of the strips (x, m). */
const STRIP = { quay: 33, middle: 44, yard: 13 }
/** Between the quay's edge and the first strip, and between the last one and the yard's fence and masts (m). */
const QUAY_CLEAR_M = 10
const YARD_CLEAR_M = 9
/** Least width of the two driving lanes between the strips (m); without it there is no store. */
const AISLE_M = 11
/** Kept clear of where shuttles drive or park, and of the truck road and the gate buildings (m). */
const SHUTTLE_CLEAR_M = 14
const ROAD_CLEAR_M = 34
/** The strip beside the quay runs on inland past the gate, and ends this far before the end of the gate queue (m). */
const LAND_CLEAR_M = 140

const ROW_M = 2.5
const BAY_M = 12.7
const TRAILER_PITCH_M = 3.4
/** Top of a chassis above the ground it stands on (m). */
const CHASSIS_TOP_M = 1.3
/** Top of the North Quay's slab (m). */
const SLAB_Y = 0.21

interface Paint {
  line: string
  livery: number
}

/** Serials from 990000 on: the simulation's own start at the bottom, 500000 (trucks) and 700000 (the yard at the start). */
const idOf = (line: string, index: number) => `${LINE_OWNER_PREFIX[line] ?? 'TTIU'}${990000 + index}`

interface Span {
  x0: number
  x1: number
  z0: number
  z1: number
}

/** The three strips, or null where the yard leaves no room for them. */
export function northStrips(site: GroundSite): { quay: Span; middle: Span; yard: Span } | null {
  const quayX = -TTI_GROUND.northQuayEdgeM + QUAY_CLEAR_M
  const yardX = site.yardX - YARD_CLEAR_M - STRIP.yard
  const aisle = (yardX - quayX - STRIP.quay - STRIP.middle) / 2
  if (aisle < AISLE_M) return null
  const strip = (x0: number, width: number, z1: number): Span => {
    const x1 = x0 + width
    return { x0, x1, z0: Math.max(site.yardZ0, site.shuttlesTo(x0 - SHUTTLE_CLEAR_M, x1 + SHUTTLE_CLEAR_M) + SHUTTLE_CLEAR_M), z1 }
  }
  const beside = site.roadZ - ROAD_CLEAR_M
  return {
    quay: strip(quayX, STRIP.quay, site.landZ - LAND_CLEAR_M),
    middle: strip(quayX + STRIP.quay + aisle, STRIP.middle, beside),
    yard: strip(yardX, STRIP.yard, beside),
  }
}

export function northSideStore(site: GroundSite): GroundStore | null {
  const strips = northStrips(site)
  if (!strips || site.lines.length === 0) return null
  const random = lcg(47)
  const store: GroundStore = { boxes: [], trailers: [], lines: [] }
  /** A line's box as the yard holds them: in its livery or a leasing company's. */
  const anyPaint = (): Paint => {
    const line = site.lines[Math.floor(random() * site.lines.length)]
    return { line, livery: liveryIndexForBox(`${line}${random()}`, line) }
  }
  const groundY = (x: number, z: number, halfX: number, halfZ: number) =>
    x - halfX < 0 && z + halfZ > TTI_GROUND.northQuayStartZ && z - halfZ < TTI_GROUND.northQuayStartZ + NORTH_QUAY_LENGTH_M ? SLAB_Y : 0

  /** A box on top of `bottom` (m); returns its own top. */
  const addBox = (size: ContainerSize, { line, livery }: Paint, x: number, z: number, bottom: number, yaw: number, stacked: boolean): number => {
    const { height } = CONTAINER_DIMS[size]
    store.boxes.push({ id: idOf(line, store.boxes.length), line, livery, size, x, y: bottom + height / 2, z, yaw, stacked })
    return bottom + height
  }

  /** Boxes lying along z, `tiers` high, a hand's breadth out of line. */
  const addPile = (size: ContainerSize, paint: () => Paint, x: number, z: number, tiers: number): void => {
    const { length, width } = CONTAINER_DIMS[size]
    let y = groundY(x, z, width / 2, length / 2)
    for (let tier = 0; tier < tiers; tier++) y = addBox(size, paint(), x, z + (random() - 0.5) * 0.12, y, Math.PI / 2, true)
  }

  /** A block of empties, one bay long: neighbouring rows are mostly of one paint, as lines and lessors stack their own together. */
  const addStack = (x0: number, z: number, rows: number, tiers: number): void => {
    const size: ContainerSize = random() < 0.6 ? '40HC' : '40'
    let paint = anyPaint()
    for (let row = 0; row < rows; row++) {
      if (random() < 0.25) paint = anyPaint()
      const own = paint
      const last = row >= rows - 2
      addPile(size, () => (random() < 0.9 ? own : anyPaint()), x0 + (row + 0.5) * ROW_M, z, last ? 1 + Math.floor(random() * tiers) : tiers - (random() < 0.2 ? 1 : 0))
    }
  }

  /** A row of bays side by side along z, a trailer's length wide from `x0`: `taken` of them hold a trailer, `boxed` of those a box. */
  const addTrailers = (x0: number, z0: number, z1: number, taken: number, boxed: number): void => {
    const bays = Math.floor((z1 - z0) / TRAILER_PITCH_M)
    const x = x0 + STRIP.yard / 2
    let busy = random() < taken
    for (let bay = 0; bay <= bays; bay++) {
      const edge = z0 + bay * TRAILER_PITCH_M
      store.lines.push({ x0, x1: x0 + STRIP.yard, z0: edge - 0.07, z1: edge + 0.07, y: groundY(x, edge, STRIP.yard / 2, 0) + 0.03 })
      if (bay === bays) break
      if (random() < 0.3) busy = random() < taken
      if (!busy) continue
      const z = edge + TRAILER_PITCH_M / 2 + (random() - 0.5) * 0.2
      const skew = (random() - 0.5) * 0.02
      const y = groundY(x, z, STRIP.yard / 2, 1.3)
      store.trailers.push({ x, z, y, yaw: Math.PI / 2 + skew, colour: Math.floor(random() * 5) })
      if (random() < boxed) addBox(random() < 0.6 ? '40HC' : '40', anyPaint(), x, z, y + CHASSIS_TOP_M, skew, false)
    }
  }

  /** Lines of boxes in pairs, one or two high, with gaps where some have gone. */
  const addLooseLines = (s: Span, pairs: number, fill: number): void => {
    const pitch = (s.x1 - s.x0 - 2 * ROW_M) / Math.max(1, pairs - 1)
    for (let row = 0; row < pairs * 2; row++) {
      const x = s.x0 + Math.floor(row / 2) * pitch + ((row % 2) + 0.5) * ROW_M
      let there = random() < fill
      for (let z = s.z0 + BAY_M / 2; z + BAY_M / 2 <= s.z1; z += BAY_M) {
        if (random() < 0.45) there = random() < fill
        if (!there) continue
        const tiers = random() < 0.35 ? 2 : 1
        if (random() < 0.25) for (const side of [-1, 1]) addPile('20', anyPaint, x, z + side * 3.1, tiers)
        else addPile(random() < 0.5 ? '40HC' : '40', anyPaint, x, z, tiers)
      }
    }
  }

  // Beside the quay, from the water inland: a few loose boxes, the stacks in twos and ones, then boxed trailers.
  const { quay, middle, yard } = strips
  let z = quay.z0
  const next = (length: number, gap: number): number | null => {
    const from = z
    if (from + length > quay.z1) return null
    z += length + gap
    return from
  }
  const loose = next(2 * BAY_M, 8)
  if (loose !== null) addLooseLines({ ...quay, x1: quay.x0 + 22, z0: loose, z1: loose + 2 * BAY_M }, 3, 0.7)
  for (const [bays, rows, tiers, gap] of [[2, 13, 5, 12], [2, 13, 5, 10], [2, 7, 3, 9], [1, 13, 5, 5], [1, 13, 4, 5], [1, 12, 4, 6]] as const) {
    const from = next(bays * BAY_M, gap)
    if (from !== null) for (let bay = 0; bay < bays; bay++) addStack(quay.x0, from + (bay + 0.5) * BAY_M, rows, tiers)
  }
  const boxed = Math.min(quay.z1 - z, 96)
  if (boxed > 20) addTrailers(quay.x0, z, z + boxed, 0.95, 0.9)

  // In the middle: the loose lines nearest the water, then two rows of bays.
  const split = middle.z0 + (middle.z1 - middle.z0) * 0.5
  addLooseLines({ ...middle, z1: split - 9 }, 4, 0.62)
  addTrailers(middle.x1 - STRIP.yard, split + 9, middle.z1, 0.75, 0.8)
  addTrailers(middle.x0 + 5, split + 9, middle.z1, 0.25, 0.2)

  // Against the yard.
  addTrailers(yard.x0, yard.z0, Math.min(yard.z1, yard.z0 + 115), 0.85, 0.35)
  return store
}
