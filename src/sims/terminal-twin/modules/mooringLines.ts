/**
 * Mooring lines of a vessel alongside: head, breast and spring lines from the hull's own bollards (sidecar attach
 * points) to the quay bollards, sagging a little. Pure geometry in the vessel's root frame (stern at x = 0, y = 0 on the
 * quay, quay edge at z = 0); the renderer merges a ship's lines into one mesh, so they cost one draw call.
 */
import { BOLLARD_PITCH_M } from './infrastructureLayout'
import { hullPlacement, type HullMeta } from './vesselHull'

/** Quay bollards stand this far behind the quay edge, and a line's eye sits this high on one (m). */
const QUAY_BOLLARD_Z = 1.6
const EYE_Y = 0.45
/** [A] Radius a line is drawn at: a real 70 mm line would vanish at any normal distance. */
const LINE_RADIUS_M = 0.055
const SEGMENTS = 8

/** Where each line leads, along the quay from its hull bollard (m, + forward). */
const LEADS: { from: string; reach: number[] }[] = [
  { from: 'bollard_fwd_1_quay', reach: [38, 30] }, // head lines
  { from: 'bollard_fwd_2_quay', reach: [8] }, // forward breast
  { from: 'bollard_fwd_3_quay', reach: [-42, -34] }, // forward springs
  { from: 'bollard_aft_1_quay', reach: [-38, -30] }, // stern lines
  { from: 'bollard_aft_2_quay', reach: [-6, 44] }, // aft breast and spring
]

export type Point = [number, number, number]

/** Each line as a polyline: over the hull's side at its own bollard, then sagging to the quay bollard nearest its lead. */
export function mooringLines(meta: HullMeta, berthX: number, quayLengthM: number): Point[][] {
  const place = hullPlacement(meta, 0)
  const lines: Point[][] = []
  const last = Math.floor((quayLengthM - BOLLARD_PITCH_M / 2) / BOLLARD_PITCH_M)
  for (const { from, reach } of LEADS) {
    const at = meta.attachPoints.find((a) => a.name === from)
    if (!at) continue
    reach.forEach((dx, i) => {
      const deck: Point = [at.position[0] + place.x + i * 0.5, at.position[1] + place.y - 0.2, at.position[2] + place.z]
      const k = Math.max(0, Math.min(last, Math.round((berthX + deck[0] + dx - BOLLARD_PITCH_M / 2) / BOLLARD_PITCH_M)))
      const quay: Point = [BOLLARD_PITCH_M / 2 + k * BOLLARD_PITCH_M - berthX, EYE_Y, QUAY_BOLLARD_Z]
      // over the ship's side: through a fairlead 1.5 m outboard of the bollard
      const share = 1.75 / Math.max(1.75, quay[2] - deck[2])
      const lead: Point = [deck[0] + (quay[0] - deck[0]) * share * 0.5, deck[1] + 0.25, deck[2] + 1.75]
      const span = Math.hypot(quay[0] - lead[0], quay[1] - lead[1], quay[2] - lead[2])
      const line: Point[] = [deck]
      for (let s = 0; s <= SEGMENTS; s++) {
        const t = s / SEGMENTS
        const sag = 0.035 * span * 4 * t * (1 - t)
        line.push([lead[0] + (quay[0] - lead[0]) * t, lead[1] + (quay[1] - lead[1]) * t - sag, lead[2] + (quay[2] - lead[2]) * t])
      }
      lines.push(line)
    })
  }
  return lines
}

/** Three-sided tubes along the lines: positions and normals of a triangle list. */
export function ropeGeometry(lines: readonly Point[][], radius = LINE_RADIUS_M): { position: number[]; normal: number[] } {
  const position: number[] = []
  const normal: number[] = []
  for (const line of lines) {
    const rings = line.map((p, i) => {
      const a = line[Math.max(0, i - 1)]
      const b = line[Math.min(line.length - 1, i + 1)]
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const n = Math.hypot(...d) || 1
      const [dx, dy, dz] = d.map((v) => v / n)
      // side = d x up (a line is never vertical), then over = side x d
      const flat = Math.hypot(dx, dz) || 1
      const side = [-dz / flat, 0, dx / flat]
      const over = [side[1] * dz - side[2] * dy, side[2] * dx - side[0] * dz, side[0] * dy - side[1] * dx]
      return [0, 1, 2].map((k) => {
        const q = Math.PI / 2 + (k * 2 * Math.PI) / 3
        const out = [0, 1, 2].map((c) => side[c] * Math.cos(q) + over[c] * Math.sin(q))
        return { p: [0, 1, 2].map((c) => p[c] + out[c] * radius), n: out }
      })
    })
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3
        const [a, b, c, d] = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]]
        for (const v of [a, b, c, a, c, d]) {
          position.push(...v.p)
          normal.push(...v.n)
        }
      }
    }
  }
  return { position, normal }
}
