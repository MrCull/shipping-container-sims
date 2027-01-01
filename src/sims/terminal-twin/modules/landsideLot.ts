/**
 * [A] A strip of empty trailers parked beside the truck roads, one double row. Scenery only: the simulation does not know
 * it, and it never holds a container, so nothing here can be taken for a box the simulation tracks (a terminal's own ground
 * store, `groundStore.ts`, may: its trailers are drawn with these). The strip is narrow on purpose: the ground beyond it belongs to the terminal's own scenery (at TTI a truck park, `PORT_PLOTS`).
 * `lotLayout` is a pure function of the landside graph; the scene part is at most four draw calls
 * and one for shadows (`parkedVehicles.ts`).
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { LandsideGraph } from '../engine'
import { withGroundDetail } from './groundDetail'
import { ParkedVehicles, type ParkedSpot } from './parkedVehicles'
import { instancedTruckMaterial, liveryColours, liveryShift, truckPart } from './truckAssets'
import { StaticBatch, GROUND_ROTATION_X } from './staticBatch'

export interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
  /** Height of its paint, where it differs from the lot's (m). */
  y?: number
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
/** Kept clear of the gate's lanes, the outbound road (the turnaround lies east of the strip) and the access road (m). */
const CLEAR = { gateX: 22, roadZ: 14, accessZ: 30 }
/** Depth of the strip (m). */
export const LOT_DEPTH_M = 2 * (BAY.depth + MARGIN_M) + ROW_GAP_M
const MAX_LENGTH_M = 360
/** Share of the bays taken, in clusters. */
const FILL = 0.7
/** The trailers wear the chassis colours of these truck liveries. */
const TRAILER_LIVERIES = [2, 1, 5, 2, 0]
const TRAILER_COLOURS = TRAILER_LIVERIES.map((l) => liveryColours(l).chassis)
/** Within this a trailer is the truck model's own chassis (m). */
const MODEL_WITHIN_M = 55

function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** The lot of a scenario, or null when there is no room for one. */
export function lotLayout(g: LandsideGraph): LotLayout | null {
  if (g.track && g.yardEndX === null) return null // the tractors' lane and the tracks are there (#600)
  // on the far side of the gate from its office, along the outbound road up to its first step
  const gateXs = [...(g.farExit ? [] : g.outLanes.map((l) => l.x)), ...g.inLanes.map((l) => l.x), g.gate.queueX].map((x) => x * g.dir)
  const near = Math.max(...gateXs) + CLEAR.gateX
  // a rail terminal with gantries (#602) has its ways off the road nearer to the gate than the step
  const ways = g.track ? Math.min(g.track.offX * g.dir, g.track.onX * g.dir) - CLEAR.gateX : Infinity
  const end = Math.min((g.stretches[1]?.inX ?? g.gate.eastX) * g.dir, near + MAX_LENGTH_M, ways)
  const [x0, x1] = g.dir === 1 ? [near, end] : [-end, -near]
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

/** Puts a part made facing +z on a wheel, facing outwards, in one grey level. */
function wheelPart(geo: THREE.BufferGeometry, side: number, x: number, z: number, tone: number): THREE.BufferGeometry {
  geo.rotateY((side * Math.PI) / 2).translate(side * x, WHEEL.radius, z)
  return geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(tone), 3))
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return merged
}

/** From far off, and for shadows: no landing legs, and the tyres of a side are one box with three rims. */
function farTrailerGeometry(): THREE.BufferGeometry {
  const { axles, radius, outer, width } = WHEEL
  const middle = (axles[0] + axles[2]) / 2
  const tyres = [-1, 1].map((side): (typeof CHASSIS)[number] => [width, 2 * radius, axles[2] - axles[0] + 2 * radius, side * (outer - width / 2), radius, middle, 0.12])
  const rims = axles.flatMap((z) => [-1, 1].map((side) => wheelPart(new THREE.PlaneGeometry(0.46, 0.46), side, outer + 0.02, z, 1.1)))
  return merge([tonedBoxes([...CHASSIS.slice(0, 5), ...tyres]), ...rims])
}

/** Nearby: round tyres with a rim, on axles. */
function nearTrailerGeometry(): THREE.BufferGeometry {
  const { axles, radius, outer, width } = WHEEL
  const parts = [tonedBoxes([...CHASSIS, ...axles.map((z): (typeof CHASSIS)[number] => [1.7, 0.14, 0.14, 0, radius, z, 0.4])])]
  for (const z of axles) {
    for (const side of [-1, 1]) {
      parts.push(
        wheelPart(new THREE.CylinderGeometry(radius, radius, width, 10, 1, true).rotateX(Math.PI / 2), side, outer - width / 2, z, 0.12),
        wheelPart(new THREE.CircleGeometry(radius, 10), side, outer, z, 0.12),
        wheelPart(new THREE.CircleGeometry(0.28, 8), side, outer + 0.01, z, 1.1),
      )
    }
  }
  return merge(parts)
}

/** The parked trailers of a scene, in one group: the landside lot and those of a terminal's ground store. Everything it makes goes through `track` for disposal. */
export function buildLandsideLot(layout: Omit<LotLayout, 'trailerPark'> & { trailerPark?: Rect }, track: <T extends { dispose(): void }>(thing: T) => T): THREE.Group {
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
  if (layout.trailerPark) flat(layout.trailerPark, 0.04, asphalt)
  for (const l of layout.lines) flat(l, l.y ?? 0.06, paint)
  for (const m of batch.build(track)) group.add(m)

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 })
  const park = new ParkedVehicles(layout.trailers, {
    name: 'parkedTrailers',
    near: nearTrailerGeometry(),
    far: farTrailerGeometry(),
    material,
    y: 0.04,
    paint: { instanceColor: (i) => TRAILER_COLOURS[layout.trailers[i].colour] },
  }, track)
  park.useTruckModels = (models) =>
    park.addCloseUp([{
      // the model faces +x with its axles at -3.4 to -6 m; here they are at WHEEL.axles, facing +z
      geometry: truckPart(models, 'high', 0, 'chassis').rotateY(-Math.PI / 2).translate(0, 0, 1),
      material: instancedTruckMaterial(models),
      has: () => true,
      fromM: 0,
      toM: MODEL_WITHIN_M,
      replaces: true,
      paint: { liveryTile: (i) => liveryShift(TRAILER_LIVERIES[layout.trailers[i].colour]) },
    }])
  group.add(park)
  return group
}
