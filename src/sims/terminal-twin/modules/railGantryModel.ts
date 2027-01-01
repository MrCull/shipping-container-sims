/**
 * A rail gantry of London Gateway's rail terminal (#602), built from the pieces of `railKit.ts`: a ZPMC rail-mounted gantry with a
 * slewing trolley. [V] five of them, the two of 2024 for 41 t and about 480 t in weight, main beams of 56 m, 20 m along the track,
 * light paint with yellow walkways. [A] every other measure, and the driver's cab on the trolley: no photo with a free licence was found.
 *
 * Frame: x along the tracks, z landside with 0 on the first track, ground at y = 0. Two levels, as `RailKit` has them.
 */
import { GANTRY_LEG_M } from '../engine'
import type { RailKit, V3 } from './railKit'
import { stencilNumber } from './truckPlaceSigns'

const PAINT = '#dfe1dc', EDGE = '#c9ccc7', WALK = '#e2b21c', GRATE = '#6d7174', DARK = '#2c2f32', STEEL = '#8f9496', GLASS = '#1c2a33', GREY = '#a3a8aa', RED = '#b3261e'

/** Middle of the legs of either side (m from the first track): the trucks' lane beside the stands is inside, the through lines are outside. */
export const GANTRY_LEGS_Z = [GANTRY_LEG_M, 28.7] as const
export const GANTRY_BEAM = { bottomM: 12.6, topM: 14.9, x: 4.4, widthM: 1.25 }
const HALF_M = 10
const SIDES = [-1, 1]
/** Underside of the turning platform under the trolley, where the ropes start (m). */
export const GANTRY_ROPES_FROM_M = 12.1
/** Top of the spreader's frame, where they end (m above the box). */
export const GANTRY_ROPES_TO_M = 1.55

/** A railing along x or z: posts every 2 m, a top and a middle rail. */
function railing(k: RailKit, a: V3, b: V3): void {
  const lengthM = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  const up = (p: V3, h: number): V3 => [p[0], p[1] + h, p[2]]
  k.bar(up(a, 1.1), up(b, 1.1), k.detail ? 0.03 : 0.05, WALK, 5)
  if (!k.detail) return
  k.bar(up(a, 0.55), up(b, 0.55), 0.022, WALK, 4)
  const n = Math.max(1, Math.round(lengthM / 2))
  for (let i = 0; i <= n; i++) {
    const at = a.map((v, j) => v + ((b[j] - v) * i) / n) as V3
    k.box(0.05, 1.1, 0.05, up(at, 0.55), WALK, [0, 0, 0], 0)
  }
}

/** The stairs up one leg: flights that go to and fro between landings. */
function stairs(k: RailKit, z: number): void {
  const [x0, x1] = [-3.2, 1.6]
  let y = 2.7
  for (let i = 0; y < 14; i++, y += 2.45) {
    const [from, to] = i % 2 === 0 ? [x0, x1] : [x1, x0]
    const top = Math.min(y + 2.45, 15.0)
    for (const s of [-0.38, 0.38]) k.bar([from, y, z + s], [to, top, z + s], 0.06, WALK, 4)
    if (k.detail) for (let j = 1; j < 10; j++) k.box(0.26, 0.03, 0.72, [from + ((to - from) * j) / 10, y + ((top - y) * j) / 10, z], GRATE, [0, 0, 0], 0)
    railing(k, [from, y, z + Math.sign(z) * 0.42], [to, top, z + Math.sign(z) * 0.42])
    k.box(1.1, 0.06, 0.95, [to + Math.sign(to - from) * 0.5, top, z], GRATE, [0, 0, 0], 0)
  }
}

const [LEG_M, PIVOT_FROM_LEG_M, WHEEL_FROM_PIVOT_M] = [7.6, 0.95, 0.42]
export const GANTRY_WHEEL_M = 0.33
/** The middle of every wheel of a gantry. */
export const GANTRY_WHEELS: V3[] = GANTRY_LEGS_Z.flatMap((z) => SIDES.flatMap((l) => SIDES.flatMap((p) => SIDES.map((w): V3 => [l * LEG_M + p * PIVOT_FROM_LEG_M + w * WHEEL_FROM_PIVOT_M, GANTRY_WHEEL_M, z]))))

/** One wheel, its middle at the origin: tread, flange, hub, and holes in its disc that show it turn. */
export function railGantryWheel(k: RailKit): void {
  k.cyl(GANTRY_WHEEL_M, GANTRY_WHEEL_M, 0.2, [0, 0, 0], STEEL, 'z', 18)
  k.cyl(0.38, 0.38, 0.04, [0, 0, 0.12], STEEL, 'z', 18)
  k.cyl(0.1, 0.1, 0.62, [0, 0, 0], DARK, 'z', 10)
  for (let i = 0; i < 5; i++) k.cyl(0.045, 0.045, 0.29, [Math.cos((i * Math.PI) / 2.5) * 0.2, Math.sin((i * Math.PI) / 2.5) * 0.2, 0], DARK, 'z', 6)
}

function bogie(k: RailKit, x: number, z: number): void {
  // two trucks of two wheels under one balance beam
  k.ext([[-1.45, 0.95], [-1.45, 1.15], [-0.45, 1.5], [0.45, 1.5], [1.45, 1.15], [1.45, 0.95]], 0.5, [x, 0, z], EDGE, [0, 0, 0], 0.02)
  for (const s of SIDES) {
    k.ext([[-0.72, 0.35], [-0.72, 0.62], [-0.2, 0.98], [0.2, 0.98], [0.72, 0.62], [0.72, 0.35]], 0.56, [x + s * 0.95, 0, z], DARK)
    // near by they are drawn on their own, because they turn
    if (!k.detail) for (const w of [-WHEEL_FROM_PIVOT_M, WHEEL_FROM_PIVOT_M]) k.cyl(GANTRY_WHEEL_M, GANTRY_WHEEL_M, 0.2, [x + s * PIVOT_FROM_LEG_M + w, GANTRY_WHEEL_M, z], STEEL, 'z', 18)
    k.cyl(0.14, 0.14, 0.62, [x + s * 0.95, 0.98, z], GREY, 'z', 12)
  }
  // motor and brake on the outside
  k.box(0.42, 0.42, 0.5, [x + 0.95, 0.72, z + Math.sign(z) * 0.55], '#3f6a86', [0, 0, 0], 0.05)
  k.cyl(0.16, 0.16, 0.5, [x + 0.95, 1.05, z + Math.sign(z) * 0.55], '#3f6a86', 'y', 12)
}

function legs(k: RailKit, z: number): void {
  const out = Math.sign(z)
  const { bottomM, x: beamX } = GANTRY_BEAM
  // sill beam with its stiffeners and end stops
  k.box(2 * HALF_M - 1.4, 1.05, 0.95, [0, 2.05, z], PAINT, [0, 0, 0], 0.05)
  for (let x = -8; x <= 8; x += 2) k.box(0.05, 1.05, 1.03, [x, 2.05, z], EDGE, [0, 0, 0], 0)
  for (const s of SIDES) {
    bogie(k, s * LEG_M, z)
    k.box(0.5, 0.42, 0.42, [s * (HALF_M - 0.55), 1.75, z], DARK)
    k.cyl(0.2, 0.2, 0.35, [s * (HALF_M - 0.18), 1.75, z], RED, 'x', 14)
    // warning stripes at the ends and a lamp above
    if (k.detail) for (let i = 0; i < 5; i++) k.box(0.18, 1.06, 0.97, [s * (HALF_M - 0.85 - i * 0.36), 2.05, z], i % 2 ? '#1f2123' : '#f0c419', [0, 0, 0], 0)
    k.cyl(0.11, 0.13, 0.26, [s * (HALF_M - 1.2), 2.72, z], '#e8891b', 'y', 12)
    // leg: a tapered box that leans in to its beam
    const [foot, head] = [s * 6.6, s * (beamX + 0.1)]
    k.ext([[foot - 0.62, 2.55], [foot + 0.62, 2.55], [head + 0.48, bottomM], [head - 0.48, bottomM]], 0.95, [0, 0, z], PAINT, [0, 0, 0], 0.02)
    for (const h of [4.9, 7.4, 9.9]) {
      const at = foot + ((head - foot) * (h - 2.55)) / (bottomM - 2.55)
      k.box(1.32, 0.07, 1.06, [at, h, z], EDGE, [0, 0, 0], 0)
    }
    // floodlights that shine under the beams
    k.box(0.4, 0.3, 0.22, [s * 5.7, 11.3, z - out * 0.75], '#f4f1df', [out * 0.6, 0, 0], 0)
  }
  // tie between the two legs, under the beams
  k.box(2 * beamX - 0.4, 0.9, 0.8, [0, 11.9, z], PAINT, [0, 0, 0], 0.03)
  for (const s of SIDES) k.bar([s * 5.6, 5.6, z], [0, 11.5, z], 0.13, EDGE, 8)
}

/** What drives along the track: legs, sills, wheels, the two main beams and all that is fixed to them. */
export function railGantryFrame(k: RailKit): void {
  const { bottomM, topM, x: beamX, widthM } = GANTRY_BEAM
  const [z0, z1] = GANTRY_LEGS_Z
  const [from, to] = [z0 - 0.75, z1 + 0.75]
  const mid = (from + to) / 2
  const long = to - from
  for (const s of SIDES) {
    const x = s * beamX
    k.box(widthM, topM - bottomM, long, [x, (topM + bottomM) / 2, mid], PAINT, [0, 0, 0], 0.03)
    // flanges, and the seams of the plates between them
    for (const y of [bottomM + 0.03, topM - 0.03]) k.box(widthM + 0.22, 0.06, long, [x, y, mid], EDGE, [0, 0, 0], 0)
    if (k.detail) for (let z = from + 2; z < to; z += 2.8) k.box(0.04, topM - bottomM - 0.1, 0.07, [x + s * (widthM / 2 + 0.02), (topM + bottomM) / 2, z], EDGE, [0, 0, 0], 0)
    // trolley rail on the inner edge
    k.box(0.09, 0.14, long - 1.2, [x - s * 0.35, topM + 0.07, mid], STEEL, [0, 0, 0], 0)
    // yellow walkway along the outside
    k.box(0.9, 0.06, long, [x + s * (widthM / 2 + 0.5), topM - 0.1, mid], GRATE, [0, 0, 0], 0)
    railing(k, [x + s * (widthM / 2 + 0.93), topM - 0.08, from], [x + s * (widthM / 2 + 0.93), topM - 0.08, to])
    if (k.detail) for (let z = from + 1.4; z < to; z += 2.8) k.bar([x + s * (widthM / 2), topM - 0.9, z], [x + s * (widthM / 2 + 0.85), topM - 0.14, z], 0.04, WALK, 4)
    // buffers at the ends of the trolley's way
    for (const z of [from + 0.7, to - 0.7]) k.box(0.4, 0.5, 0.3, [x - s * 0.35, topM + 0.3, z], RED)
  }
  // end ties and the walkway on them
  for (const z of [from + 0.45, to - 0.45]) {
    k.box(2 * beamX - widthM, 1.3, 0.8, [0, 13.4, z], PAINT, [0, 0, 0], 0.03)
    k.box(2 * beamX + widthM + 1.9, 0.06, 0.9, [0, topM - 0.1, z + (z < 0 ? -0.75 : 0.75)], GRATE, [0, 0, 0], 0)
    railing(k, [-beamX - 1.55, topM - 0.08, z + (z < 0 ? -1.18 : 1.18)], [beamX + 1.55, topM - 0.08, z + (z < 0 ? -1.18 : 1.18)])
  }
  legs(k, z0)
  legs(k, z1)
  stairs(k, z1 + 1.15)
  // switchgear on the landside sill, with doors and coolers, and the reel of the power cable beside it
  k.box(5.2, 2.5, 1.9, [3.4, 3.9, z1 + 1.55], '#d3d6d2', [0, 0, 0], 0.04)
  k.box(5.4, 0.12, 2.1, [3.4, 5.2, z1 + 1.55], GREY, [0, 0, 0], 0)
  for (let i = 0; i < 4; i++) k.box(1.1, 2.0, 0.05, [1.55 + i * 1.24, 3.85, z1 + 2.52], i === 3 ? '#b9bdba' : EDGE, [0, 0, 0], 0)
  k.box(5.4, 0.2, 2.2, [3.4, 2.62, z1 + 1.5], GRATE, [0, 0, 0], 0)
  k.cyl(1.75, 1.75, 0.12, [-6.2, 3.6, z1 + 1.0], '#c98f1c', 'z', 32)
  k.cyl(1.75, 1.75, 0.12, [-6.2, 3.6, z1 + 1.45], '#c98f1c', 'z', 32)
  k.cyl(1.35, 1.35, 0.34, [-6.2, 3.6, z1 + 1.22], '#1d1f21', 'z', 24)
  k.cyl(0.25, 0.25, 0.9, [-6.2, 3.6, z1 + 1.2], DARK, 'z', 14)
  // the chain of cables to the trolley, in its trough
  k.box(0.35, 0.18, long * 0.52, [-beamX - 0.1, topM + 0.12, mid - long * 0.2], DARK, [0, 0, 0], 0)
  // wind gauge and aircraft light
  k.bar([beamX, topM, to - 0.6], [beamX, topM + 2.4, to - 0.6], 0.04, GREY, 6)
  k.cyl(0.1, 0.1, 0.2, [beamX, topM + 2.5, to - 0.6], RED, 'y', 10)
  // what it may lift, 41 t, on the waterside of the beams' ends
  board(k, '41', beamX + widthM / 2 + 0.03, 13.75, mid + 3, 1)
  board(k, '41', -beamX - widthM / 2 - 0.03, 13.75, mid - 3, -1)
}

/** Dark digits 1.1 m high on the outside of a beam (`side`: +x or -x); after the load limit a small t. */
function board(k: RailKit, text: string, x: number, y: number, z: number, side: number): void {
  const heightM = 1.1
  if (!k.detail) return
  for (const p of stencilNumber(Number(text), heightM)) k.box(0.02, p.d, p.w, [x, y - p.z, z - side * p.x], DARK, [0, 0, 0], 0)
  // the t: stem, bar and foot
  k.box(0.02, 0.85, 0.14, [x, y - 0.125, z - side * 1.3], DARK, [0, 0, 0], 0)
  k.box(0.02, 0.13, 0.5, [x, y + 0.08, z - side * 1.36], DARK, [0, 0, 0], 0)
  k.box(0.02, 0.13, 0.28, [x, y - 0.485, z - side * 1.44], DARK, [0, 0, 0], 0)
}

/** Its number, on both beams beside the legs. */
export function railGantryNumber(k: RailKit, n: number): void {
  const x = GANTRY_BEAM.x + GANTRY_BEAM.widthM / 2 + 0.05
  for (const s of SIDES)
    for (const z of [GANTRY_LEGS_Z[0] + 5, GANTRY_LEGS_Z[1] - 5]) {
      k.box(0.03, 1.7, 1.7, [s * x, 13.75, z], '#1f4e79', [0, 0, 0], 0)
      for (const p of stencilNumber(n, 1.25)) k.box(0.02, p.d, p.w, [s * (x + 0.03), 13.75 - p.z, z - s * p.x], '#ffffff', [0, 0, 0], 0)
    }
}

/** The trolley on the beams, z = 0 over the load: frame, wheels, house with the hoist, and the cab that hangs beside it. */
export function railGantryTrolley(k: RailKit): void {
  const top = GANTRY_BEAM.topM + 0.14
  const { x: beamX } = GANTRY_BEAM
  for (const z of [-2.6, 2.6]) {
    k.box(2 * beamX + 0.3, 0.62, 0.55, [0, top + 0.62, z], EDGE, [0, 0, 0], 0.03)
    for (const s of SIDES) {
      k.box(0.36, 0.5, 1.5, [s * (beamX - 0.35), top + 0.42, z], DARK)
      for (const w of [-0.42, 0.42]) k.cyl(0.25, 0.25, 0.14, [s * (beamX - 0.35), top + 0.25, z + w], STEEL, 'x', 16)
    }
  }
  for (const x of [-2.3, 2.3]) k.box(0.45, 0.5, 5.4, [x, top + 0.6, 0], EDGE)
  k.box(8.4, 0.06, 5.9, [0, top + 0.95, 0], GRATE, [0, 0, 0], 0)
  // house: ribbed walls, a door, louvres, a roof with a hatch over the hoist
  k.box(5.6, 2.5, 3.9, [-0.6, top + 2.25, 0], '#e6e7e3', [0, 0, 0], 0.05)
  k.box(5.9, 0.14, 4.2, [-0.6, top + 3.57, 0], GREY, [0, 0, 0], 0)
  if (k.detail) {
    for (let x = -3.1; x <= 1.9; x += 0.5) for (const s of SIDES) k.box(0.05, 2.4, 0.04, [x, top + 2.25, s * 1.96], '#d2d4cf', [0, 0, 0], 0)
    for (let i = 0; i < 6; i++) k.box(0.03, 0.06, 1.1, [2.23, top + 1.8 + i * 0.16, -0.9], DARK, [0, 0, 0], 0)
  }
  k.box(0.05, 1.95, 0.85, [2.23, top + 2.0, 1.1], '#7f8a90', [0, 0, 0], 0)
  k.box(1.8, 0.35, 1.6, [-0.9, top + 3.8, 0], '#c4c8c5')
  for (const z of [-2.92, 2.92]) railing(k, [-4.1, top + 0.98, z], [4.1, top + 0.98, z])
  for (const x of [-4.15, 4.15]) railing(k, [x, top + 0.98, -2.9], [x, top + 0.98, 2.9])
  // four posts down to the ring the load turns on
  for (const x of [-1.9, 1.9]) for (const z of [-1.7, 1.7]) k.box(0.28, 2.6, 0.28, [x, top - 0.9, z], EDGE)
  k.cyl(2.35, 2.35, 0.32, [0, 12.75, 0], DARK, 'y', 36)
  // cab: glass on the side of the load and in the floor
  k.at([6.75, 0, 0.4], [0, 0, 0], () => {
    for (const z of [-0.7, 0.7]) k.box(0.14, 3.0, 0.14, [0, 13.6, z], EDGE)
    k.box(1.7, 0.16, 1.4, [-1.0, 15.1, 0], EDGE)
    k.box(1.75, 0.12, 2.3, [0, 12.45, 0], GREY)
    k.box(1.7, 0.75, 2.25, [0, 10.55, 0], PAINT, [0, 0, 0], 0.05)
    k.box(1.62, 1.2, 2.15, [0, 11.5, 0], GLASS, [0, 0, 0], 0)
    for (const x of [-0.82, 0.82]) for (const z of [-1.08, 0, 1.08]) k.box(0.08, 1.3, 0.08, [x, 11.5, z], PAINT, [0, 0, 0], 0)
    k.box(0.55, 0.9, 0.5, [0.1, 11.2, -0.2], '#30363b')
    k.bar([-0.86, 10.95, -0.5], [-0.86, 11.8, 0.1], 0.015, DARK, 4)
  })
}

/** The ring's lower half with the rope drums' sheaves: it turns with the load. */
export function railGantryRotor(k: RailKit): void {
  k.cyl(2.2, 2.2, 0.26, [0, 12.42, 0], GREY, 'y', 36)
  k.box(5.4, 0.34, 0.5, [0, 12.26, -0.95], EDGE)
  k.box(5.4, 0.34, 0.5, [0, 12.26, 0.95], EDGE)
  for (const x of [-2.4, 2.4]) for (const z of [-0.95, 0.95]) k.cyl(0.32, 0.32, 0.12, [x, 12.02, z], DARK, 'z', 16)
}

/** Eight ropes from the rotor to the head block, 1 m long from y = 0 up: stretched to their length. */
export function railGantryRopes(k: RailKit): void {
  for (const x of [-2.55, -2.25, 2.25, 2.55]) for (const z of [-0.95, 0.95]) k.box(0.035, 1, 0.035, [x, 0.5, z], '#1b1c1d', [0, 0, 0], 0)
}

/** Head block and the middle of the spreader, over the top of the box at y = 0; `stackerSpreaderEnd` makes its ends. */
export function railGantrySpreader(k: RailKit): void {
  k.box(5.6, 0.36, 0.42, [0, 1.12, -0.72], WALK, [0, 0, 0], 0.03)
  k.box(5.6, 0.36, 0.42, [0, 1.12, 0.72], WALK, [0, 0, 0], 0.03)
  for (const x of [-2.4, 0, 2.4]) k.box(0.4, 0.34, 1.9, [x, 1.12, 0], WALK)
  for (const x of [-2.4, 2.4])
    for (const z of [-0.95, 0.95]) {
      k.cyl(0.33, 0.33, 0.1, [x, 1.42, z], DARK, 'z', 18)
      k.box(0.5, 0.35, 0.05, [x, 1.36, z + 0.09], WALK, [0, 0, 0], 0)
    }
  // the basket the lifting cable folds into
  k.cyl(0.62, 0.5, 0.75, [0, 1.6, 0], GREY, 'y', 20)
  for (const z of [-0.44, 0.44]) {
    k.box(5.9, 0.42, 0.34, [0, 0.4, z], '#d8a417', [0, 0, 0], 0.02)
    for (const x of [-2.9, 2.9]) k.box(0.1, 0.5, 0.42, [x, 0.4, z], '#b98a10')
  }
  for (const x of [-2.2, 2.2]) for (const z of [-0.6, 0.6]) k.cyl(0.09, 0.09, 0.34, [x, 0.78, z], STEEL, 'y', 10)
  k.box(1.1, 0.3, 0.55, [0.9, 0.62, 0], DARK)
  k.box(0.6, 0.34, 0.4, [-1.1, 0.62, 0], '#3f6a86')
  for (const [i, c] of ['#c5281f', '#e8a31d', '#3aa34a'].entries()) k.cyl(0.06, 0.06, 0.04, [-0.3 + i * 0.18, 0.66, 0.63], c, 'z', 10)
}
