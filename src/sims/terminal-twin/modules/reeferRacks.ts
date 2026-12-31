/**
 * The reefer racks at the truck end of the yard blocks: a steel gangway four decks high between two 40 ft bays, with a socket
 * cabinet at every box end, so that a man can plug in a reefer on any tier. [V] where they stand and how much room they take: the
 * aerial photo of TTI (`terminals/tti-algeciras/constants.ts#TTI_REEFER_RACKS`). [A] the steelwork, drawn as such racks are built
 * elsewhere (HE columns, grating decks, 1.1 m rails, a stair at one end): no drawing and no close photo of TTI's was used.
 */
import * as THREE from 'three'
import { BLOCK_ROWS, rackZs, REEFER_MAX_TIERS, rowX, ROW_PITCH_M, type BlockSpec } from '../engine'
import { BLACK, createPaintedMaterial, own, PartPainter, type Finish, type Point } from './paintedParts'
import { ParkedVehicles } from './parkedVehicles'

/** Half the rack's depth along the block (m): the boxes' ends stand 2.28 m from its middle. */
const HALF_D = 1.05
/** Height of a deck above the one below (m): a high-cube box. */
const TIER_M = 2.9
const RAIL_M = 1.1
/** The rack over `rows` rows: half its width across the block, where the stair in one half starts (m), and its columns. */
function acrossOf(rows: number) {
  const HALF_W = (rows / 2) * ROW_PITCH_M
  return { HALF_W, STAIR_X0: HALF_W - 3.3, frames: Array.from({ length: rows + 1 }, (_, i) => (i - rows / 2) * ROW_PITCH_M) }
}

const STEEL = own('#a3a9ad', 0.55)
const GRATING = own('#6f767b', 0.8)
const CABINET = own('#d9dcd9', 0.45)
const LID = own('#b3231c', 0.4)
const KERB = own('#c9b23a', 0.8)
const LAMP = own('#eef2f4', 0.2)

const deckY = (deck: number): number => (deck === 0 ? 0.12 : deck * TIER_M)

/** A slanting bar of square section between two points of a plane across the block. */
function bar(p: PartPainter, x0: number, y0: number, x1: number, y1: number, z: number, half: number, f: Finish): void {
  const l = Math.hypot(x1 - x0, y1 - y0)
  const [nx, ny] = [(-(y1 - y0) / l) * half, ((x1 - x0) / l) * half]
  const corners: [number, number][] = [[x0 - nx, y0 - ny], [x1 - nx, y1 - ny], [x1 + nx, y1 + ny], [x0 + nx, y0 + ny]]
  p.face(corners.map(([x, y]): Point => [x, y, z + half]), f)
  p.face([...corners].reverse().map(([x, y]): Point => [x, y, z - half]), f)
  p.face([[x0 + nx, y0 + ny, z + half], [x1 + nx, y1 + ny, z + half], [x1 + nx, y1 + ny, z - half], [x0 + nx, y0 + ny, z - half]], f)
}

/** A thin upright, open below and above. */
function post(p: PartPainter, x: number, z: number, y0: number, y1: number, half: number, f: Finish): void {
  p.endPanel(1, z + half, x - half, x + half, y0, y1, f)
  p.endPanel(-1, z - half, x - half, x + half, y0, y1, f)
  p.face([[x + half, y0, z + half], [x + half, y0, z - half], [x + half, y1, z - half], [x + half, y1, z + half]], f)
  p.face([[x - half, y0, z - half], [x - half, y0, z + half], [x - half, y1, z + half], [x - half, y1, z - half]], f)
}

/** The rack from nearby, its middle at the origin, the block's rows along x. */
export function nearRackGeometry(rows = BLOCK_ROWS): THREE.BufferGeometry {
  const { HALF_W, STAIR_X0, frames } = acrossOf(rows)
  const p = new PartPainter()
  const topRail = deckY(REEFER_MAX_TIERS - 1) + RAIL_M
  p.box(-HALF_W - 0.2, HALF_W + 0.2, 0, 0.12, -HALF_D - 0.2, HALF_D + 0.2, KERB, own('#8b8d8a', 0.95))
  for (const x of frames) for (const z of [-HALF_D, HALF_D]) {
    // HE column: two flanges and the web between them
    p.box(x - 0.09, x + 0.09, 0.12, topRail, z - 0.09, z - 0.07, STEEL)
    p.box(x - 0.09, x + 0.09, 0.12, topRail, z + 0.07, z + 0.09, STEEL)
    p.box(x - 0.012, x + 0.012, 0.12, topRail - 0.02, z - 0.07, z + 0.07, STEEL)
    p.box(x - 0.17, x + 0.17, 0.12, 0.16, z - 0.17, z + 0.17, STEEL)
  }
  for (let deck = 0; deck < REEFER_MAX_TIERS; deck++) {
    const y = deckY(deck)
    if (deck > 0) {
      // edge beams, grating (open where the stair comes up), cross beams and a lamp under it
      for (const z of [-HALF_D, HALF_D]) p.box(-HALF_W, HALF_W, y - 0.2, y, z - 0.05, z + 0.05, STEEL)
      for (const [x0, x1, z0, z1] of [[-HALF_W, STAIR_X0, -HALF_D, HALF_D], [STAIR_X0, HALF_W, -HALF_D, 0.05]]) {
        p.box(x0, x1, y - 0.04, y + 0.01, z0, z1, GRATING)
        p.face([[x0, y - 0.04, z0], [x1, y - 0.04, z0], [x1, y - 0.04, z1], [x0, y - 0.04, z1]], GRATING)
      }
      for (const x of frames) p.box(x - 0.04, x + 0.04, y - 0.18, y - 0.04, -HALF_D, HALF_D, STEEL)
      for (const x of [-8.7, -2.9, 2.9]) p.box(x - 0.6, x + 0.6, y - 0.26, y - 0.18, -0.06, 0.06, LAMP)
    }
    for (const side of [-1, 1]) {
      const z = side * HALF_D
      for (const h of [RAIL_M, 0.55]) p.box(-HALF_W, HALF_W, y + h - 0.025, y + h + 0.025, z - 0.025, z + 0.025, STEEL)
      p.box(-HALF_W, HALF_W, y + 0.01, y + 0.14, z - 0.008, z + 0.008, STEEL)
      for (const x of frames.slice(0, -1)) {
        post(p, x + ROW_PITCH_M / 2, z, y, y + RAIL_M, 0.02, STEEL)
        // cabinet at the box's end: two red socket lids with their switches, a display
        const cx = x + 0.55
        const face = side * (HALF_D - 0.03)
        const inner = side * (HALF_D - 0.27)
        const [z0, z1] = [Math.min(face, inner), Math.max(face, inner)]
        p.box(cx - 0.32, cx + 0.32, y + 0.75, y + 1.5, z0, z1, CABINET)
        // its doors open to the deck
        const front = side > 0 ? z0 : z1
        const inwards = -side as 1 | -1
        for (const dx of [-0.15, 0.15]) {
          const lid = front + inwards * 0.07
          p.box(cx + dx - 0.085, cx + dx + 0.085, y + 0.84, y + 1.04, Math.min(front, lid), Math.max(front, lid), LID)
          p.endPanel(inwards, front + inwards * 0.004, cx + dx - 0.06, cx + dx + 0.06, y + 1.12, y + 1.2, BLACK)
        }
        p.endPanel(inwards, front + inwards * 0.004, cx - 0.2, cx + 0.2, y + 1.26, y + 1.4, BLACK)
      }
    }
    for (const x of [-HALF_W, HALF_W]) for (const h of [RAIL_M, 0.55]) p.box(x - 0.025, x + 0.025, y + h - 0.025, y + h + 0.025, -HALF_D, HALF_D, STEEL)
    if (deck === REEFER_MAX_TIERS - 1) continue
    // the stair to the next deck, up and back in turn
    const up = deck % 2 === 0
    const [xa, xb] = up ? [HALF_W - 0.25, STAIR_X0 + 0.1] : [STAIR_X0 + 0.1, HALF_W - 0.25]
    const [ya, yb] = [y, deckY(deck + 1)]
    for (const z of [0.16, 0.92]) {
      bar(p, xa, ya, xb, yb, z, 0.07, STEEL)
      bar(p, xa, ya + 1, xb, yb + 1, z, 0.02, KERB)
    }
    const steps = 13
    for (let i = 1; i <= steps; i++) {
      const [x, sy] = [xa + ((xb - xa) * i) / (steps + 1), ya + ((yb - ya) * i) / (steps + 1)]
      p.box(x - 0.13, x + 0.13, sy - 0.03, sy, 0.16, 0.92, GRATING)
    }
  }
  // wind bracing in the end fields, on both faces
  for (const z of [-HALF_D, HALF_D]) for (let deck = 0; deck < REEFER_MAX_TIERS - 1; deck++) bar(p, frames[0], deckY(deck), frames[1], deckY(deck + 1) - 0.1, z, 0.025, STEEL)
  return p.build()
}

/** The rack from far off, and its shadow. */
export function farRackGeometry(rows = BLOCK_ROWS): THREE.BufferGeometry {
  const { HALF_W, frames } = acrossOf(rows)
  const p = new PartPainter()
  const top = deckY(REEFER_MAX_TIERS - 1) + RAIL_M
  for (const x of frames.filter((_, i) => i % 2 === 0)) for (const z of [-HALF_D, HALF_D]) post(p, x, z, 0, top, 0.1, STEEL)
  for (let deck = 0; deck < REEFER_MAX_TIERS; deck++) {
    const y = deckY(deck)
    p.box(-HALF_W, HALF_W, y - 0.2, y, -HALF_D, HALF_D, STEEL, GRATING)
    for (const z of [-HALF_D, HALF_D]) {
      p.endPanel(z > 0 ? 1 : -1, z, -HALF_W, HALF_W, y + RAIL_M - 0.06, y + RAIL_M + 0.06, STEEL)
      p.endPanel(z > 0 ? 1 : -1, z * 0.97, -HALF_W + 0.3, HALF_W - 0.3, y + 0.8, y + 1.0, CABINET)
    }
  }
  return p.build()
}

/** The racks of every block; null when none has one. */
export function buildReeferRacks(blocks: readonly BlockSpec[], track: <T extends { dispose(): void }>(thing: T) => T): ParkedVehicles | null {
  const spots = blocks.flatMap((b) => rackZs(b).map((z) => ({ x: (rowX(b, 1) + rowX(b, b.rows)) / 2, z, yaw: 0 })))
  if (spots.length === 0) return null
  const { rows } = blocks[0]!
  return new ParkedVehicles(spots, { name: 'reeferRacks', near: nearRackGeometry(rows), far: farRackGeometry(rows), material: createPaintedMaterial(), y: 0, paint: {} }, track)
}
