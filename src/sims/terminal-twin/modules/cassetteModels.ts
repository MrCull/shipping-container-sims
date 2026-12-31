/**
 * What carries boxes between London Gateway's rail terminal and the blocks (#602), built from the pieces of `railKit.ts`:
 *
 * - a cassette: [V] a steel platform of 12.35 x 2.8 x 1.6 m on two long feet, for 62 t (the maker's standard one for 40 ft boxes);
 * - a translifter: the low trailer that goes in between the feet and lifts the cassette on its wheels, its neck on the tractor's plate. [V] London
 *   Gateway's are NT Liftec's (NT Group), as are the cassettes; [A] the type, and all measures of it;
 * - the tractor: a four-wheel-drive terminal tractor after the Terberg RT223 ([A] its measures, and that this terminal has it).
 *
 * All in a truck's frame (`TruckPose`): +x ahead, the middle of the box at x = 0, ground at y = 0. No photo was used.
 */
import { TRUCK_DECK_M } from '../engine'
import type { RailKit } from './railKit'

const RUST = '#6b4a38', FRAME = '#4d5257', EDGE = '#3b4044', DARK = '#1f2224', TYRE = '#17181a', STEEL = '#8d9295', YELLOW = '#d9a514', WHITE = '#e9ebe8', GLASS = '#1b2830', RED = '#b3261e'
const SIDES = [-1, 1]
const HALF_M = 12.35 / 2

/** Between the feet there is room for the trailer. */
export function cassetteModel(k: RailKit): void {
  const top = TRUCK_DECK_M
  for (const s of SIDES) {
    // a foot: a long beam on a flat sole, with ribs
    k.box(2 * HALF_M - 0.5, 0.06, 0.42, [0, 0.03, s * 1.18], RUST, [0, 0, 0], 0)
    k.box(2 * HALF_M - 0.5, top - 0.36, 0.05, [0, (top - 0.3) / 2, s * 1.18], FRAME, [0, 0, 0], 0)
    if (k.detail) for (let x = -5.6; x <= 5.7; x += 0.8) k.box(0.04, top - 0.38, 0.36, [x, (top - 0.3) / 2, s * 1.18], EDGE, [0, 0, 0], 0)
    k.box(2 * HALF_M, 0.3, 0.24, [0, top - 0.17, s * 1.28], FRAME, [0, 0, 0], 0.02)
    for (const x of [-HALF_M + 0.2, HALF_M - 0.2]) {
      // corner plates that guide the box down, and the cones it stands on
      k.box(0.34, 0.3, 0.06, [x, top + 0.12, s * 1.37], YELLOW, [s * 0.2, 0, 0], 0)
      k.box(0.2, 0.05, 0.2, [x - Math.sign(x) * 0.12, top - 0.02, s * 1.13], STEEL, [0, 0, 0], 0)
    }
    if (k.detail) for (let i = 0; i < 6; i++) k.box(0.3, 0.12, 0.02, [-1.5 + i * 0.6, top - 0.17, s * 1.41], i % 2 ? RED : '#eceae4', [0, 0, 0], 0)
  }
  for (let x = -HALF_M + 0.15; x <= HALF_M; x += k.detail ? 1.205 : 3.01) k.box(0.24, 0.26, 2.4, [x, top - 0.18, 0], FRAME, [0, 0, 0], 0)
  k.box(2 * HALF_M - 0.3, 0.05, 0.5, [0, top - 0.06, 0], RUST, [0, 0, 0], 0)
  // the end the trailer goes in at is flared
  for (const s of SIDES) k.box(0.7, 0.5, 0.05, [HALF_M - 0.2, 0.5, s * 0.98], YELLOW, [0, -s * 0.25, 0], 0)
}

/** Axles of the low trailer (m), and the radius and the middle of each pair of wheels across it. */
export const TRANSLIFTER = { axlesM: [-4.6, -3.75, -2.9, -2.05], wheelM: 0.29, acrossM: 0.46 }

/** The trailer rests on the tractor's plate here (m from the middle of the box): ahead of the cassette, which the tractor does not reach under. */
export const KINGPIN_X_M = 7.4

/** The low trailer: a flat frame on eight pairs of small wheels, and a neck up to the tractor's plate. */
export function translifterModel(k: RailKit): void {
  const [tail, neck] = [-HALF_M + 0.5, HALF_M + 0.25]
  k.box(neck - tail, 0.26, 1.5, [(neck + tail) / 2, 0.79, 0], '#c9572a', [0, 0, 0], 0.03)
  for (const s of SIDES) k.box(neck - tail - 0.3, 0.14, 0.18, [(neck + tail) / 2, 0.93, s * 0.66], EDGE, [0, 0, 0], 0)
  if (k.detail) for (let x = tail + 0.6; x < neck; x += 1.2) k.box(0.1, 0.2, 1.54, [x, 0.8, 0], '#a94620', [0, 0, 0], 0)
  k.ext([[neck - 0.6, 0.66], [neck - 0.6, 0.92], [neck - 0.17, 0.92], [neck + 0.12, 1.62], [KINGPIN_X_M + 0.5, 1.62], [KINGPIN_X_M + 0.5, 1.36], [neck + 0.32, 1.36], [neck, 0.66]], 1.1, [0, 0, 0], '#c9572a')
  // rams that lift it, hoses
  for (const s of SIDES) k.bar([neck - 0.1, 0.8, s * 0.38], [KINGPIN_X_M - 0.3, 1.36, s * 0.38], 0.08, STEEL, 10)
  k.bar([KINGPIN_X_M + 0.5, 1.72, 0.2], [KINGPIN_X_M + 1.6, 1.7, 0.25], 0.03, RED, 5)
  k.bar([KINGPIN_X_M + 0.5, 1.72, -0.2], [KINGPIN_X_M + 1.6, 1.7, -0.25], 0.03, '#2b57a5', 5)
  for (const x of TRANSLIFTER.axlesM) k.box(0.16, 0.18, 1.1, [x, 0.5, 0], DARK, [0, 0, 0], 0)
  for (const s of SIDES) k.box(0.05, 0.12, 0.3, [tail - 0.02, 0.78, s * 0.5], RED, [0, 0, 0], 0)
}

/** A pair of its wheels, their middle at the origin. */
export function translifterWheels(k: RailKit): void {
  const r = TRANSLIFTER.wheelM
  for (const z of [-0.16, 0.16]) {
    k.cyl(r, r, 0.24, [0, 0, z], TYRE, 'z', 18)
    k.cyl(0.15, 0.15, 0.26, [0, 0, z], STEEL, 'z', 12)
    if (k.detail) for (let i = 0; i < 5; i++) k.cyl(0.02, 0.02, 0.28, [Math.cos((i * Math.PI) / 2.5) * 0.1, Math.sin((i * Math.PI) / 2.5) * 0.1, z], DARK, 'z', 5)
  }
}

/** Axles and front end of the tractor (m ahead of the plate the trailer rests on) and the radius of its wheels. */
export const TERMINAL_TRACTOR = { rearM: 0.15, frontM: 3.5, noseM: 4.45, wheelM: 0.53 }

/** The tractor in a frame with its plate at x = 0: it swings about it. */
export function terminalTractorModel(k: RailKit): void {
  const { rearM, frontM, noseM: nose } = TERMINAL_TRACTOR
  // frame with its plate, that rises on two rams
  for (const s of SIDES) k.box(nose + 0.6, 0.34, 0.14, [(nose - 0.6) / 2, 0.86, s * 0.46], DARK)
  k.cyl(0.52, 0.52, 0.09, [0, 1.3, 0], STEEL, 'y', 24)
  k.box(1.2, 0.12, 0.8, [0.1, 1.2, 0], EDGE)
  for (const s of SIDES) k.bar([0.8, 0.9, s * 0.35], [0.2, 1.18, s * 0.35], 0.07, STEEL, 8)
  k.box(0.9, 0.3, 2.2, [rearM, 0.62, 0], DARK)
  k.box(0.2, 0.3, 2.3, [frontM, 0.6, 0], DARK, [0, 0, 0], 0)
  // steps, tank, battery box and mudguards along the sides
  for (const s of SIDES) {
    k.box(1.1, 0.55, 0.45, [1.75, 0.8, s * 0.98], s === 1 ? '#a9adab' : DARK, [0, 0, 0], 0.05)
    k.ext(Array.from({ length: 9 }, (_, i) => [Math.cos((i / 8) * Math.PI) * 0.68, Math.sin((i / 8) * Math.PI) * 0.68] as [number, number]).concat(Array.from({ length: 9 }, (_, i) => [Math.cos(((8 - i) / 8) * Math.PI) * 0.63, Math.sin(((8 - i) / 8) * Math.PI) * 0.63] as [number, number])), 0.55, [rearM, 0.62, s * 1.0], DARK, [0, 0, 0], 0)
    k.box(0.5, 0.05, 0.4, [2.55, 0.55, s * 1.1], STEEL, [0, 0, 0], 0)
    k.box(0.5, 0.05, 0.4, [2.55, 0.9, s * 1.02], STEEL, [0, 0, 0], 0)
  }
  // engine cover on the left, low, with its grille; the exhaust behind the cab
  k.box(1.9, 0.75, 1.0, [frontM - 0.1, 1.4, -0.7], WHITE, [0, 0, 0], 0.08)
  k.box(0.05, 0.5, 0.8, [nose - 0.08, 1.35, -0.7], DARK, [0, 0, 0], 0)
  if (k.detail) for (let i = 0; i < 5; i++) k.box(0.03, 0.03, 0.78, [nose - 0.04, 1.17 + i * 0.09, -0.7], STEEL, [0, 0, 0], 0)
  k.cyl(0.08, 0.08, 1.5, [1.55, 2.2, -0.95], STEEL, 'y', 12)
  k.cyl(0.13, 0.13, 0.8, [1.55, 1.75, -0.95], EDGE, 'y', 12)
  // cab: door sill, posts, glass all round, a roof with a visor, the seat and wheel inside
  const [back, front, inner, outer] = [2.15, nose - 0.02, -0.18, 1.25]
  const [cx, cz, long, wide] = [(back + front) / 2, (inner + outer) / 2, front - back, outer - inner]
  k.box(long, 0.75, wide, [cx, 1.4, cz], WHITE, [0, 0, 0], 0.06)
  k.ext([[back + 0.05, 1.75], [front - 0.04, 1.75], [front - 0.32, 3.0], [back + 0.05, 3.0]], wide - 0.08, [0, 0, cz], GLASS, [0, 0, 0], 0)
  for (const z of [inner + 0.03, outer - 0.03]) {
    k.bar([back + 0.05, 1.75, z], [back + 0.05, 3.05, z], 0.055, WHITE, 6)
    k.bar([front - 0.03, 1.75, z], [front - 0.31, 3.05, z], 0.055, WHITE, 6)
    k.bar([cx - 0.15, 1.75, z], [cx - 0.15, 3.05, z], 0.04, WHITE, 6)
  }
  k.box(long - 0.1, 0.16, wide + 0.06, [cx - 0.12, 3.08, cz], WHITE, [0, 0, 0], 0.06)
  k.box(0.35, 0.05, wide, [front - 0.2, 3.02, cz], DARK, [0, 0, -0.25], 0)
  k.box(0.06, 0.4, 0.02, [cx + 0.15, 1.72, outer + 0.02], DARK, [0, 0, 0], 0)
  k.box(0.04, 0.03, 0.7, [front - 0.02, 1.78, cz], DARK, [0.1, 0, 0], 0)
  // mirrors, lamps, beacon, bumper
  for (const z of [-1.28, 1.42]) {
    k.bar([front - 0.2, 2.75, z > 0 ? outer : inner], [front, 2.7, z], 0.02, DARK, 4)
    k.box(0.06, 0.42, 0.22, [front, 2.45, z], DARK)
  }
  k.box(0.22, 0.38, 2.45, [nose + 0.05, 0.72, 0], YELLOW, [0, 0, 0], 0.04)
  if (k.detail) for (let i = 0; i < 6; i++) k.box(0.02, 0.27, 0.2, [nose + 0.165, 0.72, -1.05 + i * 0.42], DARK, [0.5, 0, 0], 0)
  for (const s of SIDES) k.cyl(0.1, 0.1, 0.05, [nose + 0.02, 1.12, s * 1.0], '#fff6dc', 'x', 14)
  k.cyl(0.07, 0.08, 0.16, [back + 0.4, 3.24, cz], '#e8891b', 'y', 12)
  for (const x of [back + 0.1, front - 0.35]) k.box(0.12, 0.12, 0.2, [x, 3.2, cz + 0.4], '#f4f1df', [0, 0, 0], 0)
}

/** One wheel, its middle at the origin, its outer face to +z. */
export function tractorWheel(k: RailKit): void {
  const r = TERMINAL_TRACTOR.wheelM
  k.cyl(r, r, 0.32, [0, 0, 0], TYRE, 'z', 24)
  k.cyl(0.3, 0.3, 0.33, [0, 0, 0], '#c9ccca', 'z', 18)
  k.cyl(0.12, 0.14, 0.4, [0, 0, 0], STEEL, 'z', 12)
  if (k.detail) for (let i = 0; i < 8; i++) k.cyl(0.022, 0.022, 0.36, [Math.cos((i * Math.PI) / 4) * 0.2, Math.sin((i * Math.PI) / 4) * 0.2, 0], EDGE, 'z', 6)
}
