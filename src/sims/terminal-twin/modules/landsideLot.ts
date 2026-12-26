/**
 * [A] A strip of empty trailers parked beside the truck roads, one double row. Scenery only: the simulation does not know
 * it, and it never holds a container, so nothing here can be taken for a box the simulation tracks. The strip is
 * narrow on purpose: the ground beyond it belongs to the terminal's own scenery (at TTI a truck park, `PORT_PLOTS`).
 * `lotLayout` is a pure function of the landside graph; the scene part is two draw calls and one per cluster of trailers in view
 * (`parkedClusters.ts`).
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { LandsideGraph } from '../engine'
import { withGroundDetail } from './groundDetail'
import { buildParkedClusters, type ParkedSpot } from './parkedClusters'
import { StaticBatch, GROUND_ROTATION_X } from './staticBatch'

export interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}

/** The trailer's length lies along z at yaw 0. */
export interface ParkedTrailer extends ParkedSpot {
  /** Index into `TRAILER_COLOURS`. */
  colour: number
}

export interface LotLayout {
  trailerPark: Rect
  /** Painted bay lines. */
  lines: Rect[]
  trailers: ParkedTrailer[]
}

const BAY = { width: 4, depth: 15 }
const MARGIN_M = 3
/** Between the two rows, which stand back to back (m). */
const ROW_GAP_M = 0.4
/** Kept clear of the gate's lanes, the outbound road (and its loop) and the access road (m). */
const CLEAR = { gateX: 22, roadZ: 22, accessZ: 30 }
/** Depth of the strip (m). */
export const LOT_DEPTH_M = 2 * (BAY.depth + MARGIN_M) + ROW_GAP_M
const MAX_LENGTH_M = 360
/** Share of the bays taken, in clusters. */
const FILL = 0.7
const TRAILER_COLOURS = ['#5b626a', '#6d3a34', '#3c5470', '#7d7f80', '#4a4f55']

function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** The lot of a scenario, or null when there is no room for one. */
export function lotLayout(g: LandsideGraph): LotLayout | null {
  const x0 = Math.max(...g.outLanes.map((l) => l.x), ...g.inLanes.map((l) => l.x), g.gate.queueX) + CLEAR.gateX
  const x1 = Math.min(g.gate.eastX, x0 + MAX_LENGTH_M)
  const z0 = g.gate.roadOutZ + CLEAR.roadZ
  const z1 = z0 + LOT_DEPTH_M
  if (x1 - x0 < 60 || (g.access && z1 > g.access.z - CLEAR.accessZ)) return null
  const random = seeded(29)
  const lines: Rect[] = []
  const trailers: ParkedTrailer[] = []
  const columns = Math.floor((x1 - x0 - 2 * MARGIN_M) / BAY.width)
  const left = (x0 + x1 - columns * BAY.width) / 2
  for (const row of [0, 1]) {
    const z = z0 + MARGIN_M + row * (BAY.depth + ROW_GAP_M)
    for (let c = 0; c <= columns; c++) lines.push({ x0: left + c * BAY.width - 0.08, x1: left + c * BAY.width + 0.08, z0: z, z1: z + BAY.depth })
    let taken = random() < FILL
    for (let c = 0; c < columns; c++) {
      if (random() < 0.22) taken = random() < FILL
      if (!taken || random() < 0.08) continue
      trailers.push({
        x: left + (c + 0.5) * BAY.width + (random() - 0.5) * 0.35,
        z: z + BAY.depth / 2 + (random() - 0.5) * 0.8,
        yaw: (row === 0 ? 0 : Math.PI) + (random() - 0.5) * 0.03,
        colour: Math.floor(random() * TRAILER_COLOURS.length),
      })
    }
  }
  return { trailerPark: { x0, x1, z0, z1 }, lines, trailers }
}

/** Index range of a BoxGeometry's underside (its fourth face, six indices a face). */
const UNDERSIDE = { start: 18, count: 6 }

/** Boxes (size, centre) without their undersides, merged with a grey level each, which the instance colour multiplies. */
function tonedBoxes(list: [w: number, h: number, d: number, x: number, y: number, z: number, tone: number][]): THREE.BufferGeometry {
  const parts = list.map(([w, h, d, x, y, z, tone]) => {
    const geo = new THREE.BoxGeometry(w, h, d).translate(x, y, z)
    const index = Array.from(geo.index!.array)
    index.splice(UNDERSIDE.start, UNDERSIDE.count)
    geo.setIndex(index)
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(tone), 3))
    return geo
  })
  const merged = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return merged
}

/** Wheels of an empty chassis: axles along z, tyre radius, outer face and width (m). */
const WHEEL = { axles: [-5, -3.7, -2.4], radius: 0.48, outer: 1.21, width: 0.42 }

/** Beams, bolsters and landing legs of an empty skeletal chassis. */
const CHASSIS: Parameters<typeof tonedBoxes>[0] = [
  [0.18, 0.34, 12.6, -0.5, 1.12, 0, 1],
  [0.18, 0.34, 12.6, 0.5, 1.12, 0, 1],
  [2.44, 0.2, 0.3, 0, 1.2, 6, 1],
  [2.44, 0.2, 0.3, 0, 1.2, 0.1, 1],
  [2.44, 0.24, 0.3, 0, 1.18, -6, 1],
  [0.14, 0.95, 0.16, -0.8, 0.5, 3.4, 0.6],
  [0.14, 0.95, 0.16, 0.8, 0.5, 3.4, 0.6],
]

/** From far off its wheels are boxes. */
const farTrailerGeometry = (): THREE.BufferGeometry =>
  tonedBoxes([
    ...CHASSIS,
    ...WHEEL.axles.flatMap((z): typeof CHASSIS => [-1, 1].map((side) => [WHEEL.width, 0.96, 0.92, side, 0.5, z, 0.12])),
  ])

/** Nearby: round tyres with a rim, on axles. */
function nearTrailerGeometry(): THREE.BufferGeometry {
  const { axles, radius, outer, width } = WHEEL
  const parts = [tonedBoxes([...CHASSIS, ...axles.map((z): (typeof CHASSIS)[number] => [1.7, 0.14, 0.14, 0, radius, z, 0.4])])]
  const add = (geo: THREE.BufferGeometry, side: number, x: number, z: number, tone: number) => {
    geo.rotateY((side * Math.PI) / 2).translate(side * x, radius, z)
    parts.push(geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(tone), 3)))
  }
  for (const z of axles) {
    for (const side of [-1, 1]) {
      add(new THREE.CylinderGeometry(radius, radius, width, 12, 1, true).rotateX(Math.PI / 2), side, outer - width / 2, z, 0.12)
      add(new THREE.CircleGeometry(radius, 12), side, outer, z, 0.12)
      add(new THREE.CircleGeometry(0.28, 8), side, outer + 0.01, z, 1.1)
    }
  }
  const merged = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return merged
}

/** The lot as a group; everything it makes goes through `track` for disposal. */
export function buildLandsideLot(layout: LotLayout, track: <T extends { dispose(): void }>(thing: T) => T): THREE.Group {
  const group = new THREE.Group()
  group.name = 'landsideLot'
  const batch = new StaticBatch()
  const flat = (r: Rect, y: number, material: THREE.Material) => {
    const geo = new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0)
    batch.add(geo, material, { x: (r.x0 + r.x1) / 2, y, z: (r.z0 + r.z1) / 2 }, { rotationX: GROUND_ROTATION_X, receiveShadow: true })
    geo.dispose()
  }
  const asphalt = track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#5d6063', roughness: 0.95 }), 'asphalt'))
  const paint = track(new THREE.MeshStandardMaterial({ color: '#a9aba8', roughness: 0.9 }))
  flat(layout.trailerPark, 0.04, asphalt)
  for (const l of layout.lines) flat(l, 0.06, paint)
  for (const m of batch.build(track)) group.add(m)

  const material = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }))
  const colour = new THREE.Color()
  group.add(buildParkedClusters(layout.trailers, {
    name: 'parkedTrailers',
    near: track(nearTrailerGeometry()),
    far: track(farTrailerGeometry()),
    material,
    y: 0.04,
    paint: (mesh, members) => members.forEach((i, n) => mesh.setColorAt(n, colour.set(TRAILER_COLOURS[layout.trailers[i].colour]))),
  }, track))
  return group
}
