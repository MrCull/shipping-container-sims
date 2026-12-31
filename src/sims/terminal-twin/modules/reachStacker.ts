/**
 * What the reach stacker (#564) shows from afar in place of its detailed spreader: the end of its boom, the turning head and the
 * spreader, of the pieces of `railKit.ts`. The machine itself is a model (`stackerModels.ts`). Faces +z, ground at y = 0.
 */
import type { RailKit, V3 } from './railKit'
import { STACKER_PIN } from './stackerModels'

const FRAME = '#2b2d30', BLACK = '#17181a', STEEL = '#9a9c9d', GREY = '#5e6164', ARM_STEEL = '#34373a'
const SPREADER = '#3a3b3d', SPREADER_EDGE = '#2f3032'

/** Outlines given as [z, y] of the machine's side, extruded across it. */
const SIDE: V3 = [0, -Math.PI / 2, 0]
const SIDES = [-1, 1]

const arc = (cx: number, cy: number, r: number, from: number, to: number, steps: number): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
  })

/** The inner part, in a frame whose origin is on the arm's middle line above the head's pin; it slides in the outer one. */
export function stackerArmInner(k: RailKit): void {
  k.box(0.66, 0.72, 4.6, [0, 0, -4.7], ARM_STEEL, [0, 0, 0], 0.03)
  for (const s of SIDES) for (const y of [-0.3, 0.3]) k.box(0.012, 0.05, 4.5, [s * 0.333, y, -4.7], STEEL, [0, 0, 0], 0)
  const pin = -STACKER_PIN.underArmM
  k.box(0.66, 0.72, 2.9, [0, 0, -1.1], ARM_STEEL, [0, 0, 0], 0.03)
  // two cheeks bent down to the head's pin
  for (const s of SIDES) {
    k.ext([[-0.9, 0.36], [0.35, 0.36], [0.42, 0.1], ...arc(0, pin, 0.24, 0.4, -Math.PI, 8), [-0.9, -0.36]], 0.09, [s * 0.3, 0, 0], ARM_STEEL, SIDE, 0.02)
    k.cyl(0.15, 0.15, 0.05, [s * 0.36, pin, 0], GREY, 'x', 16)
  }
}

/** Head, turning ring and the middle of the spreader over the top of the box, which lies along x: from afar, and until the detailed one has loaded. */
export function stackerSpreader(k: RailKit): void {
  const { upM: pin, aheadM } = STACKER_PIN
  k.at([0, 0, aheadM], [0, 0, 0], () => k.ext([...arc(0, pin, 0.2, 0, Math.PI, 8), [-0.36, 1.2], [0.36, 1.2]], 0.42, [0, 0, 0], ARM_STEEL, SIDE, 0.03))
  // turning ring with its bolts and two motors
  k.cyl(0.56, 0.56, 0.1, [0, 1.16, 0], GREY, 'y', 28)
  k.cyl(0.5, 0.5, 0.14, [0, 1.04, 0], GREY, 'y', 28)
  k.cyl(0.6, 0.6, 0.1, [0, 0.93, 0], SPREADER, 'y', 28)
  if (k.detail) for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; k.cyl(0.022, 0.022, 0.04, [Math.cos(a) * 0.51, 1.225, Math.sin(a) * 0.51], STEEL, 'y', 6) }
  for (const s of SIDES) { k.cyl(0.09, 0.09, 0.34, [s * 0.42, 1.38, 0.22], BLACK, 'y', 12); k.box(0.22, 0.1, 0.22, [s * 0.42, 1.22, 0.22], FRAME) }
  // carriage that shifts sideways on the frame
  k.ext([[-0.72, 0.6], [-0.72, 0.72], [-0.5, 0.9], [0.5, 0.9], [0.72, 0.72], [0.72, 0.6]], 1.7, [0, 0, 0], SPREADER, SIDE, 0.02)
  for (const z of [-0.68, 0.68]) for (const x of [-0.65, 0.65]) k.box(0.3, 0.42, 0.06, [x, 0.5, z], SPREADER)
  k.bar([-1.5, 0.66, 0.2], [-0.8, 0.66, 0.2], 0.05, STEEL, 8); k.bar([-2.4, 0.66, 0.2], [-1.4, 0.66, 0.2], 0.075, FRAME, 10)
  // frame: two hollow beams with cross plates, open between them
  for (const z of [-0.44, 0.44]) {
    k.box(5.7, 0.4, 0.34, [0, 0.4, z], SPREADER)
    k.box(5.74, 0.035, 0.42, [0, 0.61, z], SPREADER_EDGE, [0, 0, 0], 0)
    k.box(5.74, 0.035, 0.42, [0, 0.19, z], SPREADER_EDGE, [0, 0, 0], 0)
    for (const x of [-2.84, 2.84]) k.box(0.1, 0.5, 0.42, [x, 0.4, z], SPREADER_EDGE)
  }
  for (const x of [-2.75, -1.4, 0, 1.4, 2.75]) k.box(0.12, 0.34, 0.6, [x, 0.4, 0], SPREADER_EDGE)
  // valve block, oil lines and the lamps that show whether the locks have the box
  k.box(0.75, 0.24, 0.42, [1.75, 0.74, 0], FRAME); k.box(0.4, 0.28, 0.3, [2.4, 0.76, 0.1], GREY)
  k.bar([-2.7, 0.66, -0.2], [2.7, 0.66, -0.2], 0.02, BLACK, 5); k.bar([-2.7, 0.66, -0.27], [2.7, 0.66, -0.27], 0.02, BLACK, 5)
  k.box(0.5, 0.16, 0.1, [-1.75, 0.76, -0.5], BLACK)
  for (const [i, c] of ['#c5281f', '#e8a31d', '#3aa34a'].entries()) k.cyl(0.05, 0.05, 0.03, [-1.9 + i * 0.15, 0.76, -0.56], c, 'z', 12)
}

/** One end of the spreader (+x), made for a 40 ft box; it slides in 3 m for a 20 ft one. */
export function stackerSpreaderEnd(k: RailKit): void {
  for (const z of [-0.44, 0.44]) k.box(3.5, 0.28, 0.24, [4.2, 0.4, z], SPREADER_EDGE, [0, 0, 0], 0.02)
  // end beam, tapered to its corners
  k.ext([[-1.21, 0.14], [-1.21, 0.36], [-0.72, 0.56], [0.72, 0.56], [1.21, 0.36], [1.21, 0.14]], 0.34, [5.93, 0, 0], SPREADER, [0, -Math.PI / 2, 0], 0.02)
  k.box(0.5, 0.4, 1.1, [5.68, 0.38, 0], SPREADER_EDGE)
  for (const s of SIDES) {
    k.box(0.32, 0.2, 0.26, [5.93, 0.13, s * 1.1], FRAME, [0, 0, 0], 0.02)
    k.cyl(0.045, 0.045, 0.16, [5.93, 0.0, s * 1.13], STEEL, 'y', 10)
    k.box(0.13, 0.05, 0.07, [5.93, -0.07, s * 1.13], STEEL, [0, 0.5, 0], 0)
    k.bar([5.9, 0.48, s * 0.4], [5.9, 0.3, s * 1.02], 0.028, STEEL, 6)
    k.box(0.05, 0.34, 0.2, [6.12, 0.08, s * 1.12], FRAME, [0, 0, 0.25], 0) // guide plate
  }
}
