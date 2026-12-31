/** Small geometry helpers for the distant scenery (backdrop and terminal scenery). */
import * as THREE from 'three'

/** Tiny deterministic generator: the backdrop looks the same every run. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** A silhouette (x along the ridge, height y) extruded `depth` metres along z, centred on z. */
export function ridge(points: [number, number][], depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(points[0][0], 0)
  for (const [x, y] of points) shape.lineTo(x, y)
  shape.lineTo(points[points.length - 1][0], 0)
  shape.closePath()
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  g.translate(0, 0, -depth / 2)
  return g
}

/** A jagged ridge of the given length with heights between `lo` and `hi`. */
export function jaggedRidge(length: number, step: number, lo: number, hi: number, seed: number): [number, number][] {
  const rnd = lcg(seed)
  const pts: [number, number][] = []
  let h = (lo + hi) / 2
  for (let x = -length / 2; x <= length / 2; x += step) {
    h = Math.min(hi, Math.max(lo, h + (rnd() - 0.5) * (hi - lo) * 0.7))
    pts.push([x, h])
  }
  return pts
}

/** Smooth noise, 0 to 1, over cells of 1 unit. */
const NOISE = 64
const noiseGrid = (() => {
  const random = lcg(19)
  return Float32Array.from({ length: NOISE * NOISE }, random)
})()
function noise(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const u = THREE.MathUtils.smoothstep(x - ix, 0, 1)
  const v = THREE.MathUtils.smoothstep(z - iz, 0, 1)
  const at = (i: number, j: number) => noiseGrid[(((iz + j) % NOISE) + NOISE) % NOISE * NOISE + ((((ix + i) % NOISE) + NOISE) % NOISE)]
  const { lerp } = THREE.MathUtils
  return lerp(lerp(at(0, 0), at(1, 0), u), lerp(at(0, 1), at(1, 1), u), v)
}

/** Several octaves of `noise`, about 0 to 1; `size` is the widest feature (m). */
export function rolling(x: number, z: number, size: number): number {
  return 0.58 * noise(x / size, z / size) + 0.28 * noise((x + 900) / (size * 0.43), z / (size * 0.43)) + 0.14 * noise(x / (size * 0.19), (z + 700) / (size * 0.19))
}

/** Grid lines from `from` to `to`: `fine` metres apart inside [a, b], growing outside. */
export function gridLines(from: number, to: number, a: number, b: number, fine: number): number[] {
  const out: number[] = []
  for (let v = a; v <= b; v += fine) out.push(v)
  for (let v = a, step = fine; v > from; ) out.unshift((v = Math.max(from, v - (step *= 1.06))))
  for (let v = out[out.length - 1], step = fine; v < to; ) out.push((v = Math.min(to, v + (step *= 1.06))))
  return out
}

export interface LandMesh {
  xs: readonly number[]
  zs: readonly number[]
  height(x: number, z: number): number
  /** A square of the grid that is not drawn: under water or under built ground. `ys` are its corners' heights. */
  leftOut(x0: number, x1: number, z0: number, z1: number, ys: readonly number[]): boolean
  /** Writes the colour of a point into `target`; `steep` is 0 on flat ground and 1 on a cliff. */
  colour(x: number, z: number, y: number, steep: number, target: THREE.Color): THREE.Color
}

/** Land as one smooth-shaded mesh with vertex colours, in scene coordinates. */
export function landMesh({ xs, zs, height, leftOut, colour }: LandMesh): THREE.BufferGeometry {
  const positions: number[] = []
  for (const z of zs) for (const x of xs) positions.push(x, height(x, z), z)
  const indices: number[] = []
  const w = xs.length
  const y = (i: number) => positions[i * 3 + 1]
  for (let j = 0; j + 1 < zs.length; j++) {
    for (let i = 0; i + 1 < w; i++) {
      const a = j * w + i
      if (leftOut(xs[i], xs[i + 1], zs[j], zs[j + 1], [a, a + w, a + w + 1, a + 1].map(y))) continue
      indices.push(a, a + w, a + w + 1, a, a + w + 1, a + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const normal = g.getAttribute('normal')
  const colours: number[] = []
  const at = new THREE.Color()
  for (let i = 0; i < normal.count; i++) colour(positions[i * 3], positions[i * 3 + 2], y(i), 1 - normal.getY(i), at).toArray(colours, i * 3)
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  return g
}
