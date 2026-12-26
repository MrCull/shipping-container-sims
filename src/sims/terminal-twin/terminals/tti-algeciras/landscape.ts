/**
 * The land around TTI Algeciras as one smooth height field: the beach and coast that curve north and round the head of the
 * bay towards La Linea, flat ground for the town, green hills and higher mountains inland. [V] what lies where, from the
 * bay map and aerial (`docs/reference/tti-algeciras/`); [A] every height and curve. Scene axes: +x south, +z inland.
 */
import * as THREE from 'three'
import { lcg } from '../../modules/backdropGeometry'

/** Built ground (aprons, North Quay basin, tarmac) covers this strip: the land starts behind it. */
export const BUILT_GROUND = { minX: -600, maxX: 3850, maxZ: 900 }
/** The sea's height (m), as `QUAY_ABOVE_WATER_M`. */
const SEA_Y = -2.5

/** The shoreline: z (m) of the water's edge by x, north to south. North of -6 km the coast turns east round the bay. */
const COAST: readonly (readonly [x: number, z: number])[] = [
  [-6900, -13000], [-6450, -7600], [-6000, -4300], [-5300, -2100], [-4300, -700], [-3200, 60], [-2200, 330], [-1300, 260], [-760, 60], [-600, 40],
  [-520, 870], [BUILT_GROUND.maxX - 60, 870], [BUILT_GROUND.maxX, 60], [4300, 160], [5200, 700], [6400, 900], [8000, 300], [9500, 700], [14500, 1500],
]

function coastAt(x: number): { z: number; slope: number } {
  if (x <= COAST[0][0]) return { z: -Infinity, slope: 0 }
  const i = Math.max(1, COAST.findIndex(([cx]) => cx >= x))
  const [x0, z0] = COAST[i - 1]
  const [x1, z1] = COAST[i]
  const slope = (z1 - z0) / (x1 - x0)
  return { z: z0 + slope * (x - x0), slope }
}

/** How far inland a point is (m), negative in the water. */
export function inlandM(x: number, z: number): number {
  const c = coastAt(x)
  return c.z === -Infinity ? 5000 : (z - c.z) / Math.hypot(1, c.slope)
}

/**
 * [V] The flat land at the head of the bay that joins La Linea and the isthmus to the coast: how far from its own shore a
 * point is (m), negative outside it. [A] its outline. The `scenery-shore` asset (La Linea's blocks, the runway) stands on it.
 */
function headlandM(x: number, z: number): number {
  return Math.min(-2300 - x, -7100 + 120 * Math.sin(x / 700) - z, z + 9800)
}

/** The headland's height (m), just under the asset's ground, which falls from 8 m above the sea to 2 m on its east side. */
function headlandHeight(x: number, z: number): number {
  return SEA_Y + Math.min(THREE.MathUtils.clamp(headlandM(x, z) * 0.04, -6, 8), 1.3 + 6 * THREE.MathUtils.clamp((z + 8900) / 900, 0, 1))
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

/** Height of the land (m, scene y); below the sea's height it is sea bed. */
export function landHeight(x: number, z: number): number {
  const { smoothstep } = THREE.MathUtils
  const inland = inlandM(x, z)
  // an even slope through the water's edge, wide enough for the grid: the shoreline then runs smoothly between grid points
  const shore = SEA_Y + THREE.MathUtils.clamp(inland * 0.04, -6, 3)
  const underBuiltGround = x > BUILT_GROUND.minX && x < BUILT_GROUND.maxX && z < BUILT_GROUND.maxZ
  if (underBuiltGround) return Math.min(shore, -1)
  if (inland < 0) return Math.max(shore, headlandHeight(x, z))
  const rise = smoothstep(inland, 250, 3200)
  const hills = 40 * rise + 430 * smoothstep(inland, 1500, 4600) * Math.max(0, rolling(x, z, 2600) - 0.22)
  const mountains = 900 * smoothstep(inland, 4200, 9000) * rolling(x + 5000, z, 4200)
  return Math.max(shore + 22 * rise * rolling(x, z, 900) + hills + mountains, headlandHeight(x, z))
}

const BEACH = new THREE.Color('#cdbd93')
const TOWN = new THREE.Color('#a49f8c')
const FIELD = new THREE.Color('#8b9558')
const DRY = new THREE.Color('#a89a68')
const WOOD = new THREE.Color('#57693c')
const ROCK = new THREE.Color('#8d8a7c')

function landColour(x: number, z: number, y: number, steep: number, target: THREE.Color): THREE.Color {
  const { smoothstep } = THREE.MathUtils
  const inland = Math.max(inlandM(x, z), headlandM(x, z))
  target.lerpColors(FIELD, DRY, smoothstep(rolling(x, z, 700), 0.38, 0.62))
  target.lerp(WOOD, smoothstep(rolling(x + 3000, z, 1100) + y / 1400, 0.42, 0.6))
  target.lerp(TOWN, 0.85 * townDensity(x, z))
  target.lerp(ROCK, Math.max(smoothstep(steep, 0.28, 0.5), 0.8 * smoothstep(y, 480, 760)))
  return target.lerp(BEACH, 1 - smoothstep(inland, 60, 150))
}

/** How built-up a spot is, 0 to 1: dense behind the port and thinning uphill, with green gaps. */
export function townDensity(x: number, z: number): number {
  const { smoothstep } = THREE.MathUtils
  const inland = inlandM(x, z)
  const alongCoast = smoothstep(x, -5200, -4200) * (1 - smoothstep(x, 3800, 5400))
  const uphill = smoothstep(inland, 130, 240) * (1 - smoothstep(inland, 1500, 2900))
  return alongCoast * uphill * smoothstep(rolling(x, z + 5000, 800), 0.27, 0.4)
}

/** Grid lines from `from` to `to`: `fine` metres apart inside [a, b], growing outside. */
function lines(from: number, to: number, a: number, b: number, fine: number): number[] {
  const out: number[] = []
  for (let v = a; v <= b; v += fine) out.push(v)
  for (let v = a, step = fine; v > from; ) out.unshift((v = Math.max(from, v - (step *= 1.06))))
  for (let v = out[out.length - 1], step = fine; v < to; ) out.push((v = Math.min(to, v + (step *= 1.06))))
  return out
}

/** The land as one smooth-shaded mesh in scene coordinates; squares wholly under water or under built ground are left out. */
export function landGeometry(): THREE.BufferGeometry {
  const xs = lines(-15000, 14000, -3600, 5000, 130)
  const zs = lines(-12900, 12900, -200, 3200, 95)
  const positions: number[] = []
  for (const z of zs) for (const x of xs) positions.push(x, landHeight(x, z), z)
  const indices: number[] = []
  const w = xs.length
  const y = (i: number) => positions[i * 3 + 1]
  for (let j = 0; j + 1 < zs.length; j++) {
    for (let i = 0; i + 1 < w; i++) {
      const a = j * w + i
      const quad = [a, a + w, a + w + 1, a + 1]
      if (quad.every((k) => y(k) < SEA_Y - 2.5)) continue
      if (xs[i] > BUILT_GROUND.minX && xs[i + 1] < BUILT_GROUND.maxX && zs[j + 1] < BUILT_GROUND.maxZ) continue
      indices.push(a, a + w, a + w + 1, a, a + w + 1, a + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const normal = g.getAttribute('normal')
  const colours: number[] = []
  const colour = new THREE.Color()
  for (let i = 0; i < normal.count; i++) landColour(positions[i * 3], positions[i * 3 + 2], y(i), 1 - normal.getY(i), colour).toArray(colours, i * 3)
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  return g
}
