/** Geometry of a railway track (#564): the rails' real section and the bed of stone, along any centre line (`railThroat.ts`). */
import * as THREE from 'three'

/** Half the width of the bed of stone (m). */
export const TRACK_BED_HALF_M = 1.85

/** Half a 54 kg/m rail in section, `[z, y]` as parts of its height, from the foot up; the last two points are the running surface. */
const SECTION: [number, number][] = [[0.44, 0], [0.44, 0.07], [0.11, 0.18], [0.055, 0.26], [0.055, 0.68], [0.22, 0.76], [0.225, 0.93], [0.17, 1], [0, 1.004]]
const RUNNING = SECTION.length - 2

/** A track's centre line, `[x, z]` from west to east (m). */
export type TrackLine = readonly (readonly [x: number, z: number])[]

/** How much lower a branch lies than the main line it runs into (m): the main line's rails cover it where they are one. */
const BRANCH_SINK_M = 0.004

/** The points of a line with, at each, the unit vector across the track to its right (+z for a track along x). */
function across(line: TrackLine): { x: number; z: number; nx: number; nz: number }[] {
  return line.map(([x, z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]]
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
    const l = Math.hypot(dx, dz)
    return { x, z, nx: -dz / l, nz: dx / l }
  })
}

/** The two rails of every track, foot at `y0` and top at `y1`: their rusty steel, and the bright strip the wheels run on. The first line is the main one. `gaugeM` is between the inner faces. */
export function railGeometry(lines: readonly TrackLine[], gaugeM: number, y0: number, y1: number): { steel: THREE.BufferGeometry; running: THREE.BufferGeometry } {
  const h = y1 - y0
  const outline = [...SECTION.map(([a, b]) => [a * h, y0 + b * h]), ...SECTION.slice(0, -1).reverse().map(([a, b]) => [-a * h, y0 + b * h])]
  const middle = gaugeM / 2 + 0.225 * h
  const strips = (parts: [number, number][]) => {
    const p: number[] = []
    lines.forEach((line, k) => {
      const stations = across(line)
      const sink = k > 0 ? BRANCH_SINK_M : 0
      for (const rail of [-middle, middle]) {
        for (const [from, to] of parts) {
          for (let i = from; i < to; i++) {
            const [[za, ya], [zb, yb]] = [outline[i], outline[i + 1]]
            for (let j = 0; j + 1 < stations.length; j++) {
              const at = (s: (typeof stations)[number], off: number, y: number) => [s.x + s.nx * (rail + off), y - sink, s.z + s.nz * (rail + off)]
              const [s, e] = [stations[j], stations[j + 1]]
              p.push(...at(s, za, ya), ...at(e, za, ya), ...at(e, zb, yb), ...at(s, za, ya), ...at(e, zb, yb), ...at(s, zb, yb))
            }
          }
        }
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    g.computeVertexNormals()
    return g
  }
  return { steel: strips([[0, RUNNING], [RUNNING + 2, outline.length - 1]]), running: strips([[RUNNING, RUNNING + 2]]) }
}

/** A little above the slab it lies on (m), lower at its edges. */
const [CROWN_M, EDGE_M] = [0.052, 0.042]

/** No stretch of the bed is longer than this, so that its tone changes along the track (m). */
const BED_STEP_M = 8

function inSteps(line: TrackLine): [number, number][] {
  const out: [number, number][] = [[...line[0]]]
  for (let i = 1; i < line.length; i++) {
    const [[xa, za], [xb, zb]] = [line[i - 1], line[i]]
    const n = Math.ceil(Math.hypot(xb - xa, zb - za) / BED_STEP_M)
    for (let k = 1; k <= n; k++) out.push([xa + ((xb - xa) * k) / n, za + ((zb - za) * k) / n])
  }
  return out
}

/** The bed of stone along a track, its picture repeating every `repeatM`; darker and browner between the rails, and never the same twice. A `branch` lies a hair lower than the main line. */
export function stoneBed(line: TrackLine, repeatM: number, branch = false): THREE.BufferGeometry {
  const rows = [-1, -0.62, -0.47, -0.3, 0, 0.3, 0.47, 0.62, 1]
  const stations = across(inSteps(line))
  const sink = branch ? BRANCH_SINK_M : 0
  const [position, uv, colour, index]: number[][] = [[], [], [], []]
  stations.forEach(({ x, z, nx, nz }, i) => {
    const patch = 0.5 + 0.5 * Math.sin(i * 1.7) * Math.sin(i * 0.61 + 2)
    rows.forEach((r, j) => {
      position.push(x + nx * r * TRACK_BED_HALF_M, (Math.abs(r) > 0.8 ? EDGE_M : CROWN_M) - sink, z + nz * r * TRACK_BED_HALF_M)
      uv.push(x / repeatM, (r + 1) / 2)
      // brake dust and rust by the rails, oil in the middle
      const near = Math.abs(Math.abs(r) - 0.47) < 0.05 ? 1 : 0
      const oil = Math.abs(r) < 0.1 ? 0.35 * patch : 0
      const tone = (0.86 + 0.14 * patch) * (1 - oil)
      colour.push(tone * (1 - 0.1 * near), tone * (1 - 0.22 * near), tone * (1 - 0.36 * near))
      if (i > 0 && j > 0) {
        const [a, b] = [(i - 1) * rows.length + j, i * rows.length + j]
        index.push(a - 1, a, b, a - 1, b, b - 1)
      }
    })
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
