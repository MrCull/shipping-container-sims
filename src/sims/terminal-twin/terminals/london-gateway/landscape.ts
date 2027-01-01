/**
 * The land round London Gateway as one height field: the port's reclaimed flat ground, the marsh and mud to the west where the
 * Thames bends south, the creeks to the east, a low ridge inland, and the low Kent bank opposite. [P] what lies where, from
 * `docs/reference/london-gateway/scene/Terrain.md`; [A] every curve and height. Scene axes: +x west (upstream), +z inland.
 */
import * as THREE from 'three'
import { gridLines, landMesh, rolling } from '../../modules/backdropGeometry'
import { MAINLAND_SHORE } from './coastData'
import { EAST_SHORE, type Line } from './mapData'

/** The terminal's own concrete: the apron the scene draws, and the ground round the gate beside it. */
export const APRON = { minX: -60, maxX: 2290, maxZ: 900 }
export const GATE_GROUND = { minX: 2290, maxX: 2900, minZ: 330, maxZ: 900 }
/** The river's height (m), as `QUAY_ABOVE_WATER_M`, and that of the reclaimed ground, just under the concrete. */
const RIVER_Y = -2.5
const GROUND_Y = -0.1

/** Between the two banks (z, m): what is said of the apron ends here, or Kent would have a hole as wide as the terminal. */
const MIDSTREAM_Z = -800

/** The Essex waterline, downstream (east) to upstream. */
const ESSEX: Line = [
  ...MAINLAND_SHORE, ...EAST_SHORE, [APRON.minX, 72], [APRON.maxX, 60],
  [2900, 95], [3300, 270], [3800, 470], [4400, 560], [5000, 520], [5700, 290], [6400, -140], [7100, -760], [7700, -1520], [8300, -2600], [8800, -3900], [9200, -5500], [9600, -8200], [10000, -12500], [15000, -12900],
]
/** The Kent waterline opposite, about 1.7 km off the quay. */
const KENT: Line = [[-15000, -4300], [-8000, -3000], [-3500, -2050], [-1200, -1780], [500, -1700], [2200, -1760], [3400, -1950], [4400, -2280], [5200, -2750], [5900, -3400], [6500, -4250], [7000, -5300], [7400, -6700], [7800, -9000], [8200, -12900], [15000, -13500]]

function onLine(line: Line, x: number): { z: number; slope: number } {
  const i = Math.max(1, line.findIndex(([at]) => at >= x))
  const [x0, z0] = line[i - 1]
  const [x1, z1] = line[i]
  const slope = (z1 - z0) / (x1 - x0)
  // an uneven edge, but true to the line beside the port
  const wander = 130 * (rolling(x + z0, 0, 900) - 0.45) * THREE.MathUtils.smoothstep(Math.abs(x - 1100), 1900, 3200)
  return { z: z0 + slope * (x - x0) + wander, slope }
}

/** How far inland a point of the port's side is (m), negative in the river. */
export function essexM(x: number, z: number): number {
  const { z: edge, slope } = onLine(ESSEX, x)
  return (z - edge) / Math.hypot(1, slope)
}
/** The same for the Kent side. */
export function kentM(x: number, z: number): number {
  const { z: edge, slope } = onLine(KENT, x)
  return (edge - z) / Math.hypot(1, slope)
}

const within = (x: number, z: number): boolean => (x > APRON.minX && x < APRON.maxX && z > MIDSTREAM_Z && z < APRON.maxZ) || (x >= APRON.maxX && x < GATE_GROUND.maxX && z > GATE_GROUND.minZ && z < GATE_GROUND.maxZ)

/** 1 where the shore is a made bank (the oil and container jetties' side of Holehaven Creek), 0 on the open marsh. */
const bankedAt = (x: number): number => THREE.MathUtils.smoothstep(x, -1030, -980) * (1 - THREE.MathUtils.smoothstep(x, APRON.minX, 0))

export function landHeight(x: number, z: number): number {
  const { clamp, smoothstep } = THREE.MathUtils
  const essex = essexM(x, z)
  const kent = kentM(x, z)
  // mud slopes so gently that the shore reads as a wide brown band; between the creek and the quay a bank holds the land
  const slope = 0.016 + 0.084 * bankedAt(x)
  // that bank is painted (`estate.ts`), so the coarser grid of the land stays a little behind it
  const banked = essex - 14 * bankedAt(x)
  const shore = RIVER_Y + clamp(Math.max(banked * (banked > 0 ? slope / 0.016 : 1), kent) * 0.016, -6, GROUND_Y - RIVER_Y)
  if (within(x, z)) return Math.min(shore, -1)
  const ridge = 34 * smoothstep(essex, 2600, 5200) * rolling(x, z, 2400) + 55 * smoothstep(kent, 2600, 6000) * rolling(x + 4000, z, 3000)
  // the downs behind Canvey: Benfleet and Hadleigh at their highest, lower towards Southend
  const downs = (62 - 26 * smoothstep(-x, 8500, 11500)) * smoothstep(-x, 3700, 4700) * smoothstep(essex, 150, 1300)
  return shore + ridge + downs
}

const MUD = new THREE.Color('#71695a')
const MARSH = new THREE.Color('#82865d')
const GRASS = new THREE.Color('#7f8f55')
const WOOD = new THREE.Color('#55663f')
const YARD = new THREE.Color('#80855f')

function landColour(x: number, z: number, _y: number, _steep: number, target: THREE.Color): THREE.Color {
  const { smoothstep } = THREE.MathUtils
  const essex = essexM(x, z)
  const inland = Math.max(essex, kentM(x, z))
  target.lerpColors(MARSH, GRASS, smoothstep(rolling(x, z, 800), 0.35, 0.65))
  target.lerp(WOOD, 0.8 * smoothstep(rolling(x + 3000, z, 1100) + inland / 30000, 0.52, 0.68))
  // the land made for berths 5 and 6 west of the quay, and the estate's plots inland
  const made = smoothstep(x, -1300, -900) * (1 - smoothstep(x, 2900, 3150)) * smoothstep(essex, 10, 60) * (1 - smoothstep(essex, 1700, 1900))
  target.lerp(YARD, 0.75 * made)
  return target.lerp(MUD, 1 - smoothstep(inland * (essex > 0 ? 1 + 5 * bankedAt(x) : 1), 90, 190))
}

/** Grid lines that also fall on the edges of the concrete, so that the land meets it without a gap. */
const withEdges = (lines: number[], edges: readonly number[]): number[] => [...lines.filter((v) => edges.every((e) => Math.abs(v - e) > 20)), ...edges].sort((a, b) => a - b)

const LAND_XS = withEdges(gridLines(-15000, 15000, -1600, 5200, 100), [-1010, -957, -900, -846, -770, -694, -645, -554, -460, -368, -300, -237, -164, -110, APRON.minX, APRON.maxX, GATE_GROUND.maxX])
const LAND_ZS = withEdges(gridLines(-12900, 12900, -200, 2000, 80), [40, 70, 105, 140, 180, 220, 290, GATE_GROUND.minZ, APRON.maxZ])

/** The height of the land as its mesh draws it, which far from the port is up to 15 m off `landHeight`: its squares are hundreds of metres wide there. */
export function drawnLandHeight(x: number, z: number): number {
  const i = Math.max(1, LAND_XS.findIndex((v) => v >= x))
  const j = Math.max(1, LAND_ZS.findIndex((v) => v >= z))
  const [x0, x1, z0, z1] = [LAND_XS[i - 1]!, LAND_XS[i]!, LAND_ZS[j - 1]!, LAND_ZS[j]!]
  const [u, v] = [(x - x0) / (x1 - x0), (z - z0) / (z1 - z0)]
  const [a, b, c, d] = [landHeight(x0, z0), landHeight(x1, z0), landHeight(x0, z1), landHeight(x1, z1)]
  // the two triangles `landMesh` cuts a square into
  return v >= u ? a + v * (c - a) + u * (d - c) : a + u * (b - a) + v * (d - b)
}

export function landGeometry(): THREE.BufferGeometry {
  return landMesh({
    xs: LAND_XS,
    zs: LAND_ZS,
    height: landHeight,
    leftOut: (x0, x1, z0, z1, ys) =>
      ys.every((y) => y < RIVER_Y - 2.5) || (x0 >= APRON.minX && x1 <= APRON.maxX && z0 > MIDSTREAM_Z && z1 <= APRON.maxZ) || (x0 >= GATE_GROUND.minX && x1 <= GATE_GROUND.maxX && z0 >= GATE_GROUND.minZ && z1 <= GATE_GROUND.maxZ),
    colour: landColour,
  })
}
