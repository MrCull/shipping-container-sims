/**
 * Geometry of the reach stacker beside the track (#564), of the pieces of `railKit.ts`: a 45 t machine with a 6 m wheelbase, 3 m wide
 * at the back and 4.1 m over its double front tyres, the cab low between the lift rams so that the arm passes over it. Faces +z, front
 * axle at the origin, ground at y = 0. Measures follow published data of common machines, no maker's drawing.
 */
import * as THREE from 'three'
import model from '../assets/models/stacker/stacker-spreader.meta.json'
import type { RailKit, V3 } from './railKit'

const RED = '#ad201b', RED_DARK = '#7e1814', FRAME = '#2b2d30', BLACK = '#17181a', STEEL = '#9a9c9d', GREY = '#5e6164', TANK = '#3b3e42'
const ARM_STEEL = '#34373a'
const SPREADER = '#3a3b3d', SPREADER_EDGE = '#2f3032'
const YELLOW = '#dda51b', WHITE = '#e6e3da', RIM = '#b9b7ae'

/** Outlines given as [z, y] of the machine's side, extruded across it. */
const SIDE: V3 = [0, -Math.PI / 2, 0]
/** Outlines given as [x, z] seen from above, extruded upwards. */
const PLAN: V3 = [Math.PI / 2, 0, 0]
const SIDES = [-1, 1]

const TYRE_R = 0.84
const REAR_Z = -6
/** Top of the walkways beside the cab (m). */
const DECK_M = 1.62

/** Where the arm turns. */
export const STACKER_PIVOT: Readonly<V3> = [0, 3.95, -6.25]
/** The lift rams: where they stand on the frame, and how far along the arm and below its middle they push (m). */
export const STACKER_RAM = { x: 0.93, footY: 1.35, footZ: -0.95, alongM: 5.7, belowM: 0.38 }
/** The pin the head turns on: above the top of the box and ahead of its middle, and how far under the arm's middle line it hangs (m), as in the detailed spreader (`stackerModels.ts`). */
export const STACKER_PIN = { upM: model.pin[1], aheadM: model.pin[2], underArmM: model.armAboveM }
const ARM_M = 7.3

const arc = (cx: number, cy: number, r: number, from: number, to: number, steps: number): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
  })

/** An earthmover tyre on a dished rim, axle along x; `out` is the side its hub faces. */
function tyre(k: RailKit, [x, y, z]: V3, w: number, out: number, hub: boolean): void {
  const r = TYRE_R
  const full = [[r * 0.46, -w / 2 + 0.05], [r * 0.52, -w / 2 + 0.02], [r * 0.72, -w / 2 - 0.02], [r * 0.9, -w / 2], [r * 0.97, -w * 0.4], [r * 0.975, 0], [r * 0.97, w * 0.4], [r * 0.9, w / 2], [r * 0.72, w / 2 + 0.02], [r * 0.52, w / 2 - 0.02], [r * 0.46, w / 2 - 0.05]]
  const profile = k.detail ? full : [full[1], full[3], full[7], full[9]]
  k.add(new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), k.detail ? 32 : 9), '#1d1e1f', [x, y, z], [0, 0, Math.PI / 2])
  if (k.detail) {
    // deep lugs, set in a herringbone
    for (let i = 0; i < 22; i++) {
      for (const s of SIDES) {
        const a = ((i + (s > 0 ? 0.5 : 0)) / 22) * Math.PI * 2
        k.at([x + s * w * 0.25, y + Math.cos(a) * r * 0.975, z + Math.sin(a) * r * 0.975], [a, 0, 0], () => k.box(w * 0.5, 0.055, 0.12, [0, 0, 0], '#191a1b', [0, s * 0.4, 0], 0))
      }
    }
  }
  // the rim: a dish, open towards `out` with the hub in it
  const dish = [[0.41, 0.2], [0.38, 0.2], [0.35, 0.14], [0.31, 0.02], [0.2, -0.02], [0.02, -0.02]]
  if (!k.detail) return k.cyl(0.4, 0.4, w * 0.9, [x, y, z], RIM, 'x')
  k.at([x, y, z], [0, out > 0 ? 0 : Math.PI, 0], () => {
    k.add(new THREE.LatheGeometry(dish.map(([a, b]) => new THREE.Vector2(a, b)), 28), RIM, [0, 0, 0], [0, 0, -Math.PI / 2])
    k.cyl(0.38, 0.38, 0.06, [-0.12, 0, 0], RIM, 'x', 24)
  })
  if (!hub) return
  k.cyl(0.16, 0.16, 0.2, [x + out * 0.08, y, z], GREY, 'x', 18)
  k.cyl(0.1, 0.1, 0.06, [x + out * 0.2, y, z], FRAME, 'x', 12)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    k.cyl(0.022, 0.022, 0.05, [x + out * 0.02, y + Math.cos(a) * 0.23, z + Math.sin(a) * 0.23], FRAME, 'x', 6)
  }
}

/** Yellow and black slanted bars on a plate of `w` by `h` m that faces +z, turned by `r`. */
function hazard(k: RailKit, w: number, h: number, p: V3, r: V3 = [0, 0, 0]): void {
  if (!k.detail) return
  k.at(p, r, () => {
    k.box(w, h, 0.015, [0, 0, 0], YELLOW, [0, 0, 0], 0)
    const n = Math.max(2, Math.round(w / 0.24))
    const [step, lean] = [w / n, h * 0.35]
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + step * (i + 0.25)
      const [a, b] = [Math.max(-w / 2, x - lean / 2), Math.min(w / 2, x + step / 2 + lean / 2)]
      k.ext([[a, -h / 2], [Math.min(w / 2, a + step / 2), -h / 2], [b, h / 2], [Math.max(-w / 2, b - step / 2), h / 2]], 0.006, [0, 0, 0.01], BLACK, [0, 0, 0], 0)
    }
  })
}

/** The digits 4 and 5, 1 m tall. */
const FOUR: [number, number][] = [[0, 0.27], [0, 0.42], [0.3, 1], [0.5, 1], [0.5, 0.42], [0.62, 0.42], [0.62, 0.27], [0.5, 0.27], [0.5, 0], [0.33, 0], [0.33, 0.27]]
const FOUR_HOLE: [number, number][] = [[0.17, 0.42], [0.33, 0.42], [0.33, 0.74]]
const FIVE: [number, number][] = [
  [0.05, 1], [0.55, 1], [0.55, 0.84], [0.22, 0.84], [0.2, 0.64], [0.36, 0.66], [0.52, 0.58], [0.6, 0.44], [0.6, 0.24], [0.5, 0.08],
  [0.34, 0], [0.14, 0], [0.02, 0.08], [0.02, 0.24], [0.14, 0.17], [0.32, 0.16], [0.42, 0.24], [0.42, 0.42], [0.32, 0.5], [0.18, 0.49], [0.05, 0.44],
]

/** "45", the machine's load in tonnes, `h` m tall on a plate that faces +z, turned by `r`. */
function loadPlate(k: RailKit, h: number, p: V3, r: V3): void {
  if (!k.detail) return
  const digit = (points: [number, number][], x: number) => points.map(([a, b]): [number, number] => [(a + x) * h, (b - 0.5) * h])
  k.at(p, r, () => {
    k.ext(digit(FOUR, -0.7), 0.008, [0, 0, 0], WHITE, [0, 0, 0], 0, [digit(FOUR_HOLE, -0.7)])
    k.ext(digit(FIVE, 0.07), 0.008, [0, 0, 0], WHITE, [0, 0, 0], 0)
  })
}

function wheels(k: RailKit): void {
  for (const s of SIDES) {
    tyre(k, [s * 1.8, TYRE_R, 0], 0.5, s, true)
    tyre(k, [s * 1.22, TYRE_R, 0], 0.5, s, false)
    tyre(k, [s * 1.24, TYRE_R, REAR_Z], 0.5, s, true)
  }
  // drive axle with its gear, steering axle
  k.cyl(0.24, 0.24, 2.9, [0, TYRE_R, 0], FRAME, 'x', 16)
  k.cyl(0.34, 0.34, 0.4, [0, TYRE_R, 0], FRAME, 'z', 18)
  k.cyl(0.36, 0.3, 0.1, [0, TYRE_R, 0.24], GREY, 'z', 18)
  k.box(1.6, 0.42, 0.12, [0, 1.4, 0.74], RED, [0, 0, 0], 0.03) // cross plate in front, with the tow eyes
  for (const s of SIDES) k.box(0.1, 0.16, 0.12, [s * 0.4, 1.32, 0.84], STEEL)
  k.box(2.0, 0.34, 0.5, [0, TYRE_R, REAR_Z], FRAME, [0, 0, 0], 0.05)
}

/** Frame, tanks, walkways, mudguards, rails and steps. */
function chassis(k: RailKit): void {
  k.box(1.5, 0.12, 5.4, [0, 0.95, -2.7], FRAME)
  for (const s of SIDES) {
    k.ext([[0.72, 1.62], [0.95, 1.3], [0.8, 0.98], [-0.9, 0.62], [-4.9, 0.62], [-5.1, 1.62]], 0.1, [s * 0.74, 0, 0], FRAME, SIDE, 0.02)
    // front mudguard over the double tyres, with its skirt
    k.ext([...arc(0, TYRE_R, 1.06, 0.12, Math.PI * 0.93, 16), ...arc(0, TYRE_R, 1.0, Math.PI * 0.93, 0.12, 16)], 1.24, [s * 1.46, 0, 0], FRAME, SIDE, 0)
    k.ext([...arc(0, TYRE_R, 1.08, 0.12, Math.PI * 0.93, 16), ...arc(0, TYRE_R, 0.95, Math.PI * 0.93, 0.12, 16)], 0.03, [s * 2.085, 0, 0], RED, SIDE, 0)
    // tank on one side, batteries and valves on the other
    k.ext([[-1.3, 0.72], [-1.3, DECK_M - 0.06], [-4.75, DECK_M - 0.06], [-4.75, 0.9], [-4.45, 0.58], [-1.5, 0.58]], 0.92, [s * 1.26, 0, 0], TANK, SIDE, 0.05)
    if (s > 0) {
      for (const z of [-1.9, -4.1]) k.box(0.02, 0.9, 0.09, [s * 1.735, 1.08, z], FRAME, [0, 0, 0], 0)
      k.cyl(0.09, 0.09, 0.08, [s * 1.5, DECK_M + 0.05, -4.3], BLACK, 'y', 12)
    } else {
      for (const z of [-2.0, -3.03, -4.06]) {
        k.box(0.02, 0.74, 0.94, [s * 1.735, 1.1, z], '#4b4e52', [0, 0, 0], 0.01)
        k.box(0.03, 0.05, 0.16, [s * 1.75, 1.18, z + 0.34], BLACK, [0, 0, 0], 0)
      }
      for (let i = 0; i < 8; i++) k.box(0.03, 0.03, 0.7, [s * 1.745, 0.86 + i * 0.06, -4.06], BLACK, [0, 0, 0], 0)
    }
    k.box(1.02, 0.05, 3.55, [s * 1.27, DECK_M - 0.02, -3.0], '#3b3d3f', [0, 0, 0], 0)
    if (k.detail) for (let i = 0; i < 14; i++) k.box(0.94, 0.012, 0.03, [s * 1.27, DECK_M + 0.01, -1.45 - i * 0.24], '#55585a', [0, 0, 0], 0)
    // steps behind the front wheel, in a frame of flat bars
    for (let i = 0; i < 3; i++) k.box(0.3, 0.035, 0.55, [s * 1.9, 0.5 + i * 0.37, -1.5], STEEL, [0, 0, 0], 0)
    for (const z of [-1.2, -1.8]) k.box(0.3, 1.16, 0.03, [s * 1.9, 0.98, z], FRAME, [0, 0, 0], 0)
    // handrails: along the walkway, and one to each side of the steps
    const x = s * 1.72
    for (const z of [-1.95, -2.9, -3.85, -4.7]) k.bar([x, DECK_M, z], [x, DECK_M + 1.0, z], 0.021, YELLOW, 8)
    for (const y of [0.52, 1.0]) k.bar([x, DECK_M + y, -1.95], [x, DECK_M + y, -4.7], 0.021, YELLOW, 8)
    k.bar([s * 2.04, 0.9, -1.84], [x, DECK_M + 1.0, -1.95], 0.02, YELLOW, 8)
    k.bar([s * 2.04, 0.9, -1.16], [s * 1.95, DECK_M + 0.95, -1.12], 0.02, YELLOW, 8)
    // lamps and a mirror on the mudguard
    k.box(0.34, 0.2, 0.14, [s * 1.72, 1.98, 0.42], BLACK, [-0.25, 0, 0], 0.03)
    k.cyl(0.075, 0.075, 0.03, [s * 1.64, 1.96, 0.5], '#fbf3da', 'z', 14)
    k.cyl(0.075, 0.075, 0.03, [s * 1.81, 1.96, 0.5], '#fbf3da', 'z', 14)
    k.box(0.12, 0.09, 0.04, [s * 2.0, 1.9, 0.48], '#e08a1e', [0, 0, 0], 0)
    k.bar([s * 1.95, 1.88, 0.2], [s * 2.02, 2.62, 0.34], 0.018, BLACK, 6)
    k.box(0.26, 0.42, 0.05, [s * 2.0, 2.72, 0.35], BLACK, [0, s * 0.2, 0], 0.03)
    k.box(0.21, 0.36, 0.01, [s * 2.0, 2.72, 0.318], '#93a7b4', [0, s * 0.2, 0], 0)
  }
}

/** Engine hood, counterweight over the steering axle, and the two plates that hold the arm. */
function rear(k: RailKit): void {
  k.ext([[-3.55, DECK_M - 0.1], [-3.55, 2.32], [-3.75, 2.5], [-5.3, 2.5], [-5.3, DECK_M - 0.1]], 1.4, [0, 0, 0], RED, SIDE, 0.05)
  for (const s of SIDES) for (let i = 0; i < 9; i++) k.box(0.02, 0.035, 1.15, [s * 0.71, 1.8 + i * 0.066, -4.45], BLACK, [0, 0, 0], 0)
  k.cyl(0.085, 0.085, 0.85, [0.5, 2.85, -3.95], '#6d6a66', 'y', 14)
  k.cyl(0.12, 0.12, 0.5, [0.5, 2.8, -3.95], '#4c4b49', 'y', 14)
  k.bar([0.5, 3.24, -3.95], [0.5, 3.36, -4.12], 0.085, '#6d6a66', 12)
  k.cyl(0.17, 0.17, 0.3, [-0.45, 2.68, -4.0], BLACK, 'y', 16)

  // cast weight with wheel arches: the sides in profile, the tail rounded as seen from above
  const arch = arc(REAR_Z, TYRE_R, 0.98, 0, Math.PI, 14)
  const profile: [number, number][] = [[-5.02, 2.32], [-5.02, TYRE_R], ...arch, [-7.12, TYRE_R], [-7.12, 2.32]]
  for (const s of SIDES) k.ext(profile, 0.62, [s * 1.2, 0, 0], RED, SIDE, 0.05)
  k.box(1.8, 1.3, 2.1, [0, 1.67, -6.07], RED_DARK)
  const tail = (half: number, back: number): [number, number][] => [[-half, -7.0], ...arc(-half + 0.45, back + 0.45, 0.45, Math.PI, Math.PI * 1.5, 6), ...arc(half - 0.45, back + 0.45, 0.45, Math.PI * 1.5, Math.PI * 2, 6), [half, -7.0]]
  k.ext(tail(1.51, -7.72), 1.18, [0, 1.12, 0], RED, PLAN, 0.05)
  k.ext(tail(1.46, -7.6), 0.62, [0, 2.0, 0], RED, PLAN, 0.05)
  k.box(3.0, 0.1, 2.3, [0, 2.34, -6.1], RED, [0, 0, 0], 0.045)
  // radiator behind bars, lamps, tow pin, warning bars
  k.box(1.5, 0.5, 0.05, [0, 1.99, -7.645], BLACK, [0, 0, 0], 0)
  for (let i = 0; i < 8; i++) k.box(1.46, 0.02, 0.05, [0, 1.8 + i * 0.056, -7.67], GREY, [0, 0, 0], 0)
  k.box(0.4, 0.22, 0.1, [0, 0.85, -7.79], FRAME)
  k.cyl(0.035, 0.035, 0.34, [0, 0.9, -7.86], STEEL, 'y', 10)
  hazard(k, 2.1, 0.2, [0, 1.42, -7.785], [0, Math.PI, 0])
  for (const s of SIDES) {
    k.box(0.36, 0.16, 0.05, [s * 0.96, 2.05, -7.64], BLACK, [0, 0, 0], 0)
    k.box(0.15, 0.12, 0.02, [s * 1.04, 2.05, -7.675], '#b3201a', [0, 0, 0], 0)
    k.box(0.12, 0.12, 0.02, [s * 0.88, 2.05, -7.675], '#e08a1e', [0, 0, 0], 0)
    loadPlate(k, 0.34, [s * 1.516, 2.02, -5.4], [0, (s * Math.PI) / 2, 0])
    // arm support: a heavy plate with a stiffening edge, rounded about the pin
    const [, py, pz] = STACKER_PIVOT
    k.ext([[-5.1, 2.3], ...arc(pz, py, 0.36, -0.15, Math.PI * 1.02, 10), [-7.05, 2.3]], 0.1, [s * 0.62, 0, 0], RED, SIDE, 0.02, [arc(pz + 0.12, 2.95, 0.24, 0, Math.PI * 1.9, 12)])
    k.ext([[-5.35, 2.36], [-5.35, 2.62], [-6.75, 2.62], [-6.75, 2.36]], 0.36, [s * 0.76, 0, 0], RED, SIDE, 0.02)
    k.cyl(0.22, 0.22, 0.05, [s * 0.69, py, pz], GREY, 'x', 18)
  }
  k.cyl(0.12, 0.12, 1.5, [...STACKER_PIVOT], STEEL, 'x', 14)
  // beacon on its own post: the arm would sweep one off the cab
  k.bar([-1.25, 2.36, -6.9], [-1.25, 3.3, -6.9], 0.025, FRAME, 8)
  k.cyl(0.08, 0.1, 0.18, [-1.25, 3.38, -6.9], '#ee8a18', 'y', 14)
}

/** The cab: low, glass all round, on slides so that it can be moved back for service. */
function cab(k: RailKit, glass: RailKit): void {
  const [w, z0, z1, y0, y1] = [0.68, -1.25, -3.1, 1.55, 3.42]
  for (const s of SIDES) k.box(0.09, 0.1, 2.5, [s * 0.5, 1.5, -2.3], STEEL, [0, 0, 0], 0)
  // lower shell, roof
  k.ext([[z0 + 0.1, y0], [z0 + 0.22, y0 + 0.5], [z1, y0 + 0.62], [z1, y0]], 2 * w, [0, 0, 0], RED, SIDE, 0.04)
  k.ext([[z0 - 0.12, y1 - 0.02], [z0 - 0.2, y1 + 0.07], [z1 + 0.05, y1 + 0.09], [z1 - 0.03, y1]], 2 * w + 0.06, [0, 0, 0], '#d3d3cf', SIDE, 0.03)
  for (const s of SIDES) {
    k.bar([s * w * 0.97, y0 + 0.5, z0 + 0.2], [s * w * 0.95, y1, z0 - 0.16], 0.042, BLACK, 8)
    k.bar([s * w * 0.97, y0 + 0.55, -2.12], [s * w * 0.95, y1, -2.12], 0.036, BLACK, 8)
    k.bar([s * w * 0.97, y0 + 0.6, z1 + 0.04], [s * w * 0.95, y1, z1 + 0.06], 0.046, BLACK, 8)
    k.bar([s * w * 0.97, y0 + 0.56, z0 + 0.18], [s * w * 0.97, y0 + 0.62, z1 + 0.04], 0.03, BLACK, 6)
    k.box(0.03, 0.05, 0.17, [s * (w + 0.02), y0 + 0.75, -2.28], STEEL, [0, 0, 0], 0)
    // work lamps under the roof's edge
    k.box(0.17, 0.12, 0.1, [s * 0.5, y1 - 0.04, z0 - 0.02], BLACK, [0, 0, 0], 0.02)
    k.box(0.13, 0.08, 0.01, [s * 0.5, y1 - 0.04, z0 + 0.035], '#fbf3da', [0, 0, 0], 0)
  }
  k.bar([-w, y0 + 0.52, z0 + 0.2], [w, y0 + 0.52, z0 + 0.2], 0.03, BLACK, 6)
  k.bar([-0.25, y0 + 0.55, z0 + 0.22], [0.12, y0 + 1.25, z0 + 0.08], 0.013, BLACK, 5)
  // seat, wheel and screen, seen through the glass
  k.box(0.52, 0.14, 0.5, [0, y0 + 0.62, -2.35], '#33363a', [0, 0, 0], 0.05)
  k.box(0.5, 0.72, 0.14, [0, y0 + 1.0, -2.62], '#33363a', [-0.12, 0, 0], 0.05)
  k.box(0.26, 0.18, 0.1, [0, y0 + 1.45, -2.67], '#33363a', [0, 0, 0], 0.04)
  k.bar([0, y0 + 0.4, -1.5], [0, y0 + 0.86, -1.72], 0.04, BLACK, 8)
  k.ring(0.2, 0.018, BLACK, [0, y0 + 0.88, -1.74], [Math.PI / 2 - 0.45, 0, 0])
  k.box(0.28, 0.2, 0.03, [0.42, y0 + 0.98, -1.5], BLACK, [-0.2, -0.3, 0], 0.01)

  const pane = '#22303a'
  glass.ext([[z0 + 0.19, y0 + 0.54], [z0 - 0.16, y1 - 0.02], [z1 + 0.06, y1 - 0.02], [z1 + 0.05, y0 + 0.64]], 2 * w - 0.05, [0, 0, 0], pane, SIDE, 0)
}

/** The reach stacker without its arm. The glass is apart, for its own material. */
export function stackerBody(k: RailKit, glass: RailKit): void {
  wheels(k)
  chassis(k)
  rear(k)
  cab(k, glass)
  // feet of the lift rams
  for (const s of SIDES) {
    k.box(0.36, 0.5, 0.6, [s * STACKER_RAM.x, STACKER_RAM.footY - 0.12, STACKER_RAM.footZ], FRAME, [0, 0, 0], 0.05)
    k.cyl(0.09, 0.09, 0.5, [s * STACKER_RAM.x, STACKER_RAM.footY, STACKER_RAM.footZ], STEEL, 'x', 12)
  }
}

/** The arm's outer part from its pivot along +z: a welded box, deeper in the middle where the rams push. */
export function stackerArm(k: RailKit): void {
  k.ext([[-0.34, -0.2], [-0.34, 0.22], [0.5, 0.6], [ARM_M, 0.52], [ARM_M, -0.44], [6.2, -0.52], [4.6, -0.52], [0.9, -0.34]], 0.86, [0, 0, 0], RED, SIDE, 0.03)
  // flanges past the side plates, and the collar the inner part slides through
  k.bar([0, 0.57, 0.9], [0, 0.51, ARM_M - 0.1], 0.02, RED_DARK, 4)
  for (const s of SIDES) {
    k.box(0.05, 0.05, ARM_M - 0.9, [s * 0.44, 0.545, ARM_M / 2 + 0.25], RED_DARK, [0.012, 0, 0], 0)
    k.box(0.05, 0.05, 3.0, [s * 0.44, -0.49, 5.5], RED_DARK, [0, 0, 0], 0)
    k.box(0.12, 0.5, 0.75, [s * 0.5, -0.36, STACKER_RAM.alongM], RED, [0, 0, 0], 0.04) // ram lug
    k.cyl(0.1, 0.1, 0.34, [s * STACKER_RAM.x * 0.8, -STACKER_RAM.belowM, STACKER_RAM.alongM], STEEL, 'x', 12)
    k.box(0.16, 0.11, 0.1, [s * 0.56, 0.2, ARM_M + 0.02], BLACK, [0.35, 0, 0], 0.02) // lamp on the load
    k.box(0.12, 0.08, 0.01, [s * 0.56, 0.185, ARM_M + 0.075], '#fbf3da', [0.35, 0, 0], 0)
    loadPlate(k, 0.42, [s * 0.438, 0.05, 3.0], [0, (s * Math.PI) / 2, 0])
  }
  k.box(0.98, 1.1, 0.16, [0, 0.03, ARM_M - 0.08], RED_DARK, [0, 0, 0], 0.03)
  // hydraulic lines along the top and the chain that carries hoses to the head
  for (const x of [-0.3, -0.23, -0.16]) k.bar([x, 0.63, 0.7], [x, 0.56, ARM_M - 0.3], 0.018, BLACK, 5)
  for (const z of [1.5, 3.2, 4.9, 6.6]) k.box(0.26, 0.05, 0.08, [-0.23, 0.62 - z * 0.008, z], GREY, [0, 0, 0], 0)
  k.box(0.13, 0.17, 4.6, [0.27, 0.65, 4.7], BLACK, [0.012, 0, 0], 0.03)
}

/** The inner part, in a frame whose origin is on the arm's middle line above the head's pin; it slides in the outer one. `bare`: without the head, for the detailed one. */
export function stackerArmInner(k: RailKit, bare = false): void {
  k.box(0.66, 0.72, 4.6, [0, 0, -4.7], ARM_STEEL, [0, 0, 0], 0.03)
  for (const s of SIDES) for (const y of [-0.3, 0.3]) k.box(0.012, 0.05, 4.5, [s * 0.333, y, -4.7], STEEL, [0, 0, 0], 0)
  if (bare) return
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
  hazard(k, 1.4, 0.24, [6.108, 0.34, 0], [0, Math.PI / 2, 0])
  for (const s of SIDES) {
    k.box(0.32, 0.2, 0.26, [5.93, 0.13, s * 1.1], FRAME, [0, 0, 0], 0.02)
    k.cyl(0.045, 0.045, 0.16, [5.93, 0.0, s * 1.13], STEEL, 'y', 10)
    k.box(0.13, 0.05, 0.07, [5.93, -0.07, s * 1.13], STEEL, [0, 0.5, 0], 0)
    k.bar([5.9, 0.48, s * 0.4], [5.9, 0.3, s * 1.02], 0.028, STEEL, 6)
    k.box(0.05, 0.34, 0.2, [6.12, 0.08, s * 1.12], FRAME, [0, 0, 0.25], 0) // guide plate
  }
}
