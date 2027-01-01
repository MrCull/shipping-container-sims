/**
 * What stands beside the tracks of the rail terminal (#564): the signals, the machines that move the switch blades, and the gate with
 * cameras that read the numbers of the boxes on a passing train. Of the pieces of `railKit.ts`; x along the track, heights from the ground. [A] in place and size.
 */
import type { RailLayout } from '../engine'
import type { RailKit } from './railKit'
import type { RailThroat } from './railThroat'

const BLACK = '#17191b', STEEL = '#8d9294', DARK = '#3c4144', CONCRETE = '#9b9a93', WHITE = '#e4e2da', RED = '#b3261e'

/** From the middle of a track to a signal beside it (m): clear of a wagon, and midway between two tracks. */
const BESIDE_M = 2.75
/** The lamps of a signal, from the top (m). */
const LAMP_Y = { green: 5.0, red: 4.66, yellow: 4.32 } as const
export type Aspect = keyof typeof LAMP_Y
export const ASPECTS = Object.keys(LAMP_Y) as Aspect[]
export const lampY = (a: Aspect): number => LAMP_Y[a]

export interface RailSignal {
  x: number
  z: number
  /** The way its lamps shine along x: against the train that reads it. */
  faces: 1 | -1
  /** Which movement it lets go: out of the trains' own track, in from the line, or none (the other tracks). */
  frees: 'out' | 'in' | null
  /** Of a signal at a track's end: which. */
  track?: number
}

/** From the last switch to the camera gate, and to the signal for trains that come in (m). */
const PORTAL_M = 22
const ENTRY_M = 48

/** One signal at the end of every track, to the right of a driver who leaves, and one on the line for trains that come in. */
export function railSignals(rail: Pick<RailLayout, 'trackZ' | 'tracksZ'>, { startX, joinX }: RailThroat, worked = 1): RailSignal[] {
  const out = rail.tracksZ.map((z, k): RailSignal => ({ x: startX - 4, z: z + BESIDE_M, faces: -1, frees: k < worked ? 'out' : null, track: k }))
  return [...out, { x: Math.max(startX, ...joinX) + ENTRY_M, z: rail.trackZ - BESIDE_M, faces: 1, frees: 'in' }]
}

function signal(k: RailKit, { x, z, faces }: RailSignal, n: number): void {
  k.box(0.6, 0.3, 0.6, [x, 0.12, z], CONCRETE, [0, 0, 0], 0)
  k.cyl(0.075, 0.09, 4.0, [x, 2.2, z], STEEL, 'y', 12)
  // the black head with its rounded ends, and a hood over each lamp
  const [mid, tall] = [LAMP_Y.red, LAMP_Y.green - LAMP_Y.yellow]
  k.box(0.09, tall, 0.46, [x, mid, z], BLACK, [0, 0, 0], 0)
  for (const y of [mid - tall / 2, mid + tall / 2]) k.cyl(0.23, 0.23, 0.09, [x, y, z], BLACK, 'x', 18)
  for (const y of Object.values(LAMP_Y)) {
    k.box(0.24, 0.015, 0.25, [x + faces * 0.16, y + 0.13, z], BLACK, [0, 0, -faces * 0.1], 0)
    for (const s of [-1, 1]) k.box(0.2, 0.15, 0.012, [x + faces * 0.14, y + 0.055, z + s * 0.125], BLACK, [0, 0, 0], 0)
  }
  k.box(0.2, 0.7, 0.36, [x - faces * 0.14, mid, z], DARK, [0, 0, 0], 0)
  // plate with red and white bars, and one with its number of dots
  for (let i = 0; i < 4; i++) k.box(0.03, 0.16, 0.24, [x + faces * 0.1, 3.0 + i * 0.16, z], i % 2 ? WHITE : RED, [0, 0, 0], 0)
  k.box(0.03, 0.24, 0.34, [x + faces * 0.1, 2.6, z], WHITE, [0, 0, 0], 0)
  for (let i = 0; i < n; i++) k.box(0.01, 0.13, 0.03, [x + faces * 0.12, 2.6, z + (i - (n - 1) / 2) * 0.07], BLACK, [0, 0, 0], 0)
  // ladder and platform at the back
  for (const s of [-1, 1]) k.bar([x - faces * 0.42, 0.25, z + s * 0.17], [x - faces * 0.42, 5.0, z + s * 0.17], 0.018, STEEL, 6)
  for (let y = 0.5; y < 4.0; y += 0.3) k.bar([x - faces * 0.42, y, z - 0.17], [x - faces * 0.42, y, z + 0.17], 0.012, STEEL, 5)
  k.box(0.42, 0.03, 0.5, [x - faces * 0.24, 3.85, z], STEEL, [0, 0, 0], 0)
  k.box(0.34, 0.55, 0.3, [x - faces * 0.1, 0.9, z + 0.28], STEEL, [0, 0, 0], 0)
}

/** The motor beside a pair of blades, with its rods under the rails and the lamp that shows which way they lie. */
function switchMachine(k: RailKit, x: number, trackZ: number): void {
  const z = trackZ - 1.62
  k.box(0.86, 0.3, 0.5, [x, 0.27, z], DARK, [0, 0, 0], 0.04)
  k.box(0.9, 0.04, 0.54, [x, 0.43, z], STEEL, [0, 0, 0], 0)
  for (const dx of [-0.16, 0.16]) k.bar([x + dx, 0.13, z + 0.2], [x + dx, 0.13, trackZ + 0.78], 0.022, STEEL, 6)
  k.bar([x + 0.7, 0.1, z], [x + 0.7, 0.75, z], 0.03, STEEL, 8)
  k.box(0.2, 0.26, 0.2, [x + 0.7, 0.86, z], BLACK, [0, 0, 0], 0)
  k.box(0.21, 0.12, 0.09, [x + 0.7, 0.87, z], WHITE, [0, 0, 0], 0)
}

/** A frame over the line with cameras and lamps on both sides and above. */
function cameraGate(k: RailKit, x: number, z: number): void {
  const [half, top] = [3.6, 6.4]
  for (const s of [-1, 1]) {
    k.box(0.9, 0.3, 0.9, [x, 0.12, z + s * half], CONCRETE, [0, 0, 0], 0)
    k.box(0.26, top, 0.26, [x, top / 2, z + s * half], STEEL, [0, 0, 0], 0)
    k.box(0.5, 1.3, 0.4, [x + 0.45, 0.95, z + s * (half + 0.12)], WHITE, [0, 0, 0], 0)
    // a lamp bar beside each pair of cameras, all turned to the train
    for (const y of [2.2, 3.6]) {
      k.box(0.12, 0.9, 0.12, [x - 0.3, y, z + s * (half - 0.2)], '#dfe7ea', [0, 0, 0], 0)
      for (const dx of [0.28, 0.5]) {
        k.box(0.13, 0.13, 0.34, [x + dx, y, z + s * (half - 0.24)], WHITE, [0, 0, 0], 0)
        k.cyl(0.045, 0.045, 0.03, [x + dx, y, z + s * (half - 0.42)], BLACK, 'z', 12)
      }
      k.box(0.9, 0.07, 0.07, [x + 0.1, y - 0.12, z + s * (half - 0.12)], STEEL, [0, 0, 0], 0)
    }
    for (let i = 0; i < 6; i++) k.box(0.28, 0.2, 0.28, [x, 0.4 + i * 0.2, z + s * half], i % 2 ? BLACK : '#e2b11d', [0, 0, 0], 0)
    k.bar([x, top - 1.1, z + s * half], [x, top, z + s * (half - 1.1)], 0.05, STEEL, 6)
  }
  for (const dx of [-0.32, 0.32]) k.box(0.12, 0.16, 2 * half + 0.26, [x + dx, top, z], STEEL, [0, 0, 0], 0)
  for (let i = -4; i < 4; i++) k.bar([x - 0.32, top, z + (i * half) / 4], [x + 0.32, top, z + ((i + 1) * half) / 4], 0.03, STEEL, 5)
  for (const dz of [-1.1, 0, 1.1]) {
    k.box(0.16, 0.3, 0.16, [x, top - 0.22, z + dz], WHITE, [0, 0, 0], 0)
    k.cyl(0.05, 0.05, 0.03, [x, top - 0.39, z + dz], BLACK, 'y', 12)
  }
}

/** Everything beside the tracks that never moves. */
export function railSideKit(k: RailKit, rail: Pick<RailLayout, 'trackZ' | 'tracksZ'>, throat: RailThroat): void {
  railSignals(rail, throat).forEach((s, i) => signal(k, s, i + 1))
  for (const x of throat.joinX) switchMachine(k, x - 1.5, rail.trackZ)
  cameraGate(k, Math.max(throat.startX, ...throat.joinX) + PORTAL_M, rail.trackZ)
}
