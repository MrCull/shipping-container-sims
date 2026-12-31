/**
 * The cars of the people who work at the terminal, parked up as scenery. One shape for all, built in code: a SEAT León
 * five-door (4.37 m long, 1.8 m wide, 1.46 m high, 2.69 m between the axles), a car seen everywhere in Spain. [A] its lines
 * are drawn from memory of it, no drawing and no photo was used. The front is at -z.
 */
import * as THREE from 'three'
import { BLACK, createPaintedMaterial, GLASS, HEADLIGHT, METAL, own, PartPainter, RUBBER, SLOT, TAIL_LIGHT, type Finish, type Point } from './paintedParts'
import { ParkedVehicles, type ParkedSpot } from './parkedVehicles'

export interface ParkedCar extends ParkedSpot {
  paint: string
}

const BODY: Finish = { slot: SLOT.cab, colour: '#ffffff', roughness: 0.3 }
/** The crease along the doors catches less light below it. */
const LOWER: Finish = { slot: SLOT.cab, colour: '#d2d2d2', roughness: 0.35 }
const TRIM = own('#1d1f22', 0.7)

const SILL_Y = 0.2
const AXLES = [-1.33, 1.36] as const
const WHEEL = { radius: 0.32, outer: 0.89, width: 0.22, arch: 0.375 }

/** The body from nose to tail: where, how high the bonnet or boot stands, half its width low, at the crease and on top; height of the lower edge. */
const STATIONS = [
  { z: -2.18, top: 0.66, low: 0.56, crease: 0.62, edge: 0.58, foot: 0.26 },
  { z: -2.04, top: 0.74, low: 0.76, crease: 0.8, edge: 0.7, foot: 0.2 },
  { z: -1.72, top: 0.83, low: 0.84, crease: 0.88, edge: 0.76, foot: SILL_Y },
  { z: -0.98, top: 0.95, low: 0.85, crease: 0.895, edge: 0.8, foot: SILL_Y },
  { z: 0.4, top: 0.99, low: 0.85, crease: 0.9, edge: 0.82, foot: SILL_Y },
  { z: 1.72, top: 1.02, low: 0.85, crease: 0.89, edge: 0.79, foot: SILL_Y },
  { z: 2.08, top: 1.0, low: 0.8, crease: 0.83, edge: 0.7, foot: 0.24 },
  { z: 2.19, top: 0.92, low: 0.66, crease: 0.72, edge: 0.62, foot: 0.32 },
] as const
const CREASE_Y = (top: number) => 0.62 * top + 0.05

/** The cabin: the glass stands on the body from `base` to `tail`, the roof from `fore` to `aft`. */
const CABIN = { base: -0.98, tail: 2.02, fore: -0.2, aft: 1.42, baseY: 0.95, tailY: 1.0, roofY: 1.45, half: 0.8, roof: 0.59 }

function addBody(p: PartPainter, near: boolean): void {
  const at = near ? STATIONS : STATIONS.filter((_, i) => [0, 3, 7].includes(i))
  const corners = (s: (typeof STATIONS)[number]) => {
    const y = CREASE_Y(s.top)
    if (!near) {
      // far off the sides are plain and the tail is square
      const half = s === STATIONS[0] ? s.crease : 0.88
      return { foot: [half, s.foot, s.z] as Point, crease: [half, y, s.z] as Point, top: [half - 0.05, s.top, s.z] as Point }
    }
    return { foot: [s.low, s.foot, s.z] as Point, crease: [s.crease, y, s.z] as Point, top: [s.edge, s.top, s.z] as Point }
  }
  for (let i = 0; i + 1 < at.length; i++) {
    const [a, b] = [corners(at[i]), corners(at[i + 1])]
    if (near) {
      p.sides([b.foot, a.foot, a.crease, b.crease], LOWER)
      p.sides([b.crease, a.crease, a.top, b.top], BODY)
    } else p.sides([b.foot, a.foot, a.top, b.top], BODY)
    // bonnet, and the shelf the cabin stands on
    const [l, r] = [a.top, b.top]
    p.face([[-r[0], r[1], r[2]], r, l, [-l[0], l[1], l[2]]], BODY)
  }
  for (const [s, facing] of [[at[0], -1], [at[at.length - 1], 1]] as const) {
    const { foot, crease, top } = corners(s)
    const flat = (q: Point): Point => [-q[0], q[1], q[2]]
    for (const [low, high] of near ? [[foot, crease], [crease, top]] : [[foot, top]]) {
      const face: Point[] = [flat(low), low, high, flat(high)]
      p.face(facing > 0 ? face : face.reverse(), BODY)
    }
  }
}

/** The cabin's four sides and roof. */
function addCabin(p: PartPainter, near: boolean): void {
  const c = CABIN
  const edge = c.roof - 0.09
  const screen: Point[] = [[c.half, c.baseY, c.base], [-c.half, c.baseY, c.base], [-c.roof, c.roofY - 0.04, c.fore], [c.roof, c.roofY - 0.04, c.fore]]
  const hatch: Point[] = [[-c.half + 0.04, c.tailY, c.tail], [c.half - 0.04, c.tailY, c.tail], [c.roof, c.roofY - 0.05, c.aft], [-c.roof, c.roofY - 0.05, c.aft]]
  p.face(screen, near ? BODY : GLASS)
  p.face(hatch, near ? BODY : GLASS)
  // side: from the base line up to the roof's edge
  const side = (z: number, k: number, lift = 0): Point => [c.half + (c.roof - c.half) * k + lift, c.baseY + (c.roofY - 0.045 - c.baseY) * k, z]
  p.sides([side(c.tail, 0), side(c.base, 0), side(c.fore, 1), side(c.aft, 1)], near ? BODY : GLASS)
  const [f, a] = [c.fore, c.aft]
  if (!near) return void p.face([[-c.roof, c.roofY, a], [c.roof, c.roofY, a], [c.roof, c.roofY, f], [-c.roof, c.roofY, f]], BODY)
  // roof: a middle and two falling edges
  p.face([[-edge, c.roofY - 0.01, a], [edge, c.roofY - 0.01, a], [edge, c.roofY, f + 0.1], [-edge, c.roofY, f + 0.1]], BODY)
  p.sides([[c.roof, c.roofY - 0.05, a], [c.roof, c.roofY - 0.04, f], [edge, c.roofY, f + 0.1], [edge, c.roofY - 0.01, a]], BODY)
  p.face([[c.roof, c.roofY - 0.04, f], [-c.roof, c.roofY - 0.04, f], [-edge, c.roofY, f + 0.1], [edge, c.roofY, f + 0.1]], BODY)
  // glass set in its frames, a little proud of them
  const inset = (q: readonly Point[], m: number, out: Point): Point[] => {
    const mid = [0, 1, 2].map((i) => q.reduce((sum, v) => sum + v[i], 0) / q.length)
    return q.map((v) => [0, 1, 2].map((i) => v[i] + (mid[i] - v[i]) * m + out[i]) as unknown as Point)
  }
  p.face(inset(screen, 0.07, [0, 0.008, -0.01]), GLASS)
  p.face(inset(hatch, 0.12, [0, 0.008, 0.01]), GLASS)
  const windows: [number, number, number, number][] = [[-0.62, -0.08, 0.42, 0.42], [0.5, 0.5, 1.28, 1.2], [1.36, 1.27, 1.66, 1.42]]
  for (const [z0, z1, z2, z3] of windows) p.sides([side(z2, 0.1, 0.008), side(z0, 0.1, 0.008), side(z1, 0.88, 0.008), side(z3, 0.88, 0.008)], GLASS)
}

/** The car from nearby. */
export function nearCarGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addBody(p, true)
  addCabin(p, true)
  // wheels in their dark arches
  for (const z of AXLES) {
    const n = 8
    const arch = Array.from({ length: n + 1 }, (_, i): Point => [0.893, WHEEL.radius + WHEEL.arch * Math.sin((i / n) * Math.PI), z + WHEEL.arch * Math.cos((i / n) * Math.PI)])
    p.sides([[0.893, SILL_Y - 0.02, z + WHEEL.arch], [0.893, SILL_Y - 0.02, z - WHEEL.arch], ...[...arch].reverse()], BLACK)
    p.wheels(z, WHEEL.outer + 0.015, WHEEL.width, true, WHEEL.radius)
  }
  // black sills, door seams and handles
  p.sides([[0.875, SILL_Y - 0.02, 0.98], [0.875, SILL_Y - 0.02, -0.95], [0.885, 0.3, -0.95], [0.885, 0.3, 0.98]], TRIM)
  for (const z of [-0.7, 0.46]) p.sides([[0.903, 0.3, z + 0.006], [0.903, 0.3, z - 0.006], [0.912, 0.66, z - 0.006], [0.912, 0.66, z + 0.006]], TRIM)
  for (const z of [0.24, 1.16]) p.boxes(0.86, 0.9, 0.76, 0.79, z, z + 0.16, BODY)
  // nose: grille with its badge, lower intake, slanted lamps, plate
  const nose = STATIONS[0].z - 0.006
  p.endPanel(-1, nose, -0.36, 0.36, 0.5, 0.62, BLACK)
  p.endPanel(-1, nose - 0.006, -0.05, 0.05, 0.52, 0.61, METAL)
  p.endPanel(-1, nose, -0.5, 0.5, 0.28, 0.4, BLACK)
  p.endPanel(-1, nose - 0.008, -0.26, 0.26, 0.41, 0.5, own('#dfe0d8'))
  p.sides([[0.8, 0.6, -2.055], [0.6, 0.56, -2.19], [0.56, 0.655, -2.19], [0.74, 0.72, -2.055]], HEADLIGHT)
  // tail: the lamps join in one band across the hatch, plate in the bumper, a black skirt
  const tail = STATIONS[STATIONS.length - 1].z + 0.006
  p.endPanel(1, tail, -0.64, 0.64, 0.78, 0.84, TAIL_LIGHT)
  p.sides([[0.7, 0.74, 2.2], [0.83, 0.74, 2.09], [0.78, 0.9, 2.09], [0.64, 0.88, 2.2]], TAIL_LIGHT)
  p.endPanel(1, tail, -0.6, 0.6, 0.33, 0.46, TRIM)
  p.endPanel(1, tail + 0.005, -0.26, 0.26, 0.52, 0.62, own('#dfe0d8'))
  p.box(-0.55, 0.55, 1.4, 1.44, 1.4, 1.56, BODY)
  // mirrors
  p.boxes(0.84, 1.0, 0.98, 1.1, -0.74, -0.62, BODY)
  p.box(-0.8, 0.8, 0.16, 0.24, -1.9, 1.95, BLACK)
  return p.build()
}

/** The car from far off. */
export function farCarGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addBody(p, false)
  addCabin(p, false)
  for (const z of AXLES) p.sidePanel(WHEEL.outer + 0.02, 0.02, 0.62, z - 0.3, z + 0.3, RUBBER)
  return p.build()
}

/** The cars standing on ground `y` high; everything made goes through `track` for disposal. */
export function buildParkedCars(cars: readonly ParkedCar[], y: number, track: <T extends { dispose(): void }>(thing: T) => T): ParkedVehicles {
  return new ParkedVehicles(cars, {
    name: 'parkedCars',
    near: nearCarGeometry(),
    far: farCarGeometry(),
    material: createPaintedMaterial(),
    y,
    paint: { cabPaint: (i) => cars[i].paint },
  }, track)
}
