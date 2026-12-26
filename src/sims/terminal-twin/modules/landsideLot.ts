/**
 * [A] The trailer park and staff car park on the bare ground between the truck roads and the access road. Scenery only: the
 * simulation does not know it. It holds empty chassis and cars and never a container, so nothing here can be taken for
 * a box the simulation tracks. `lotLayout` is a pure function of the landside graph; the scene part is five draw calls.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { LandsideGraph } from '../engine'
import { withGroundDetail } from './groundDetail'
import { StaticBatch, GROUND_ROTATION_X } from './staticBatch'

export interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}

export interface ParkedVehicle {
  x: number
  z: number
  /** Rotation about +Y (rad); the vehicle's length lies along z at 0. */
  yaw: number
  /** Index into the colours of its kind. */
  colour: number
}

export interface LotLayout {
  trailerPark: Rect
  carPark: Rect | null
  verges: Rect[]
  /** Painted bay lines. */
  lines: Rect[]
  trailers: ParkedVehicle[]
  cars: ParkedVehicle[]
}

const TRAILER_BAY = { width: 4, depth: 15, aisle: 22 }
const CAR_BAY = { width: 2.6, depth: 5.2, aisle: 7 }
/** Kept clear of the gate's out lanes, the outbound road (and its loop) and the access road (m). */
const CLEAR = { gateX: 22, roadZ: 22, accessZ: 30 }
/** Depth used when no access road bounds the ground (m). */
const DEFAULT_DEPTH_M = 110
export const MAX_TRAILERS = 240
export const MAX_CARS = 120
const TRAILER_COLOURS = ['#5b626a', '#6d3a34', '#3c5470', '#7d7f80', '#4a4f55']
const CAR_COLOURS = ['#d9dbdc', '#8d9399', '#2f3338', '#7c2f2b', '#2f4d73', '#e8e6df']

function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** Rows of bays, two back to back between aisles, filled in clusters: the rows nearest the gate road most. */
function fillBays(area: Rect, bay: typeof TRAILER_BAY, cap: number, colours: number, random: () => number): { lines: Rect[]; parked: ParkedVehicle[] } {
  const lines: Rect[] = []
  const parked: ParkedVehicle[] = []
  const columns = Math.floor((area.x1 - area.x0 - 6) / bay.width)
  const x0 = (area.x0 + area.x1 - columns * bay.width) / 2
  let row = 0
  for (let z = area.z0 + bay.aisle * 0.6; z + bay.depth <= area.z1 - 2; row++) {
    for (let c = 0; c <= columns; c++) lines.push({ x0: x0 + c * bay.width - 0.08, x1: x0 + c * bay.width + 0.08, z0: z, z1: z + bay.depth })
    const fill = Math.max(0.3, 0.92 - 0.13 * row)
    let taken = random() < fill
    for (let c = 0; c < columns; c++) {
      if (random() < 0.22) taken = random() < fill
      if (!taken || parked.length >= cap || random() < 0.08) continue
      parked.push({
        x: x0 + (c + 0.5) * bay.width + (random() - 0.5) * 0.35,
        z: z + bay.depth / 2 + (random() - 0.5) * 0.8,
        yaw: (row % 2 === 0 ? 0 : Math.PI) + (random() - 0.5) * 0.03,
        colour: Math.floor(random() * colours),
      })
    }
    z += bay.depth + (row % 2 === 0 ? 0.4 : bay.aisle)
  }
  return { lines, parked }
}

/** The lot of a scenario, or null when there is no room for one. */
export function lotLayout(g: LandsideGraph): LotLayout | null {
  const x0 = Math.max(...g.outLanes.map((l) => l.x), ...g.inLanes.map((l) => l.x), g.gate.queueX) + CLEAR.gateX
  const x1 = g.gate.eastX
  const z0 = g.gate.roadOutZ + CLEAR.roadZ
  const z1 = g.access ? g.access.z - CLEAR.accessZ : z0 + DEFAULT_DEPTH_M
  if (x1 - x0 < 60 || z1 - z0 < 50) return null
  const random = seeded(29)
  const wide = x1 - x0 > 220
  const trailerPark: Rect = { x0, x1: wide ? x0 + (x1 - x0) * 0.62 : x1, z0, z1: Math.min(z1, z0 + 132) }
  const trailers = fillBays(trailerPark, TRAILER_BAY, MAX_TRAILERS, TRAILER_COLOURS.length, random)
  let carPark: Rect | null = null
  let cars: ReturnType<typeof fillBays> = { lines: [], parked: [] }
  const verges: Rect[] = []
  if (wide) {
    carPark = { x0: trailerPark.x1 + 16, x1: Math.min(x1, trailerPark.x1 + 116), z0, z1: Math.min(z1, z0 + 62) }
    cars = fillBays(carPark, CAR_BAY, MAX_CARS, CAR_COLOURS.length, random)
    verges.push({ x0: trailerPark.x1 + 4, x1: trailerPark.x1 + 12, z0, z1: trailerPark.z1 })
  }
  if (z1 - trailerPark.z1 > 12) verges.push({ x0, x1: carPark ? x1 : trailerPark.x1, z0: trailerPark.z1 + 6, z1: Math.min(z1, trailerPark.z1 + 20) })
  return { trailerPark, carPark, verges, lines: [...trailers.lines, ...cars.lines], trailers: trailers.parked, cars: cars.parked }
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

/** An empty skeletal chassis on its landing legs: beams, bolsters, legs and three axles. */
const trailerGeometry = (): THREE.BufferGeometry =>
  tonedBoxes([
    [0.18, 0.34, 12.6, -0.5, 1.12, 0, 1],
    [0.18, 0.34, 12.6, 0.5, 1.12, 0, 1],
    [2.44, 0.2, 0.3, 0, 1.2, 6, 1],
    [2.44, 0.2, 0.3, 0, 1.2, 0.1, 1],
    [2.44, 0.24, 0.3, 0, 1.18, -6, 1],
    [0.14, 0.95, 0.16, -0.8, 0.5, 3.4, 0.6],
    [0.14, 0.95, 0.16, 0.8, 0.5, 3.4, 0.6],
    ...[-5, -3.7, -2.4].flatMap((z): Parameters<typeof tonedBoxes>[0] => [
      [0.42, 0.96, 0.92, -1, 0.5, z, 0.12],
      [0.42, 0.96, 0.92, 1, 0.5, z, 0.12],
    ]),
  ])

const carGeometry = (): THREE.BufferGeometry =>
  tonedBoxes([
    [1.76, 0.62, 4.3, 0, 0.65, 0, 1],
    [1.56, 0.5, 2.2, 0, 1.2, -0.25, 0.16],
    [1.5, 0.06, 1.8, 0, 1.47, -0.25, 1],
    [1.8, 0.6, 0.62, 0, 0.31, 1.35, 0.06],
    [1.8, 0.6, 0.62, 0, 0.31, -1.35, 0.06],
  ])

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
  const grass = track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#56683f', roughness: 1 }), 'grass'))
  flat(layout.trailerPark, 0.04, asphalt)
  if (layout.carPark) flat(layout.carPark, 0.04, asphalt)
  for (const v of layout.verges) flat(v, 0.04, grass)
  for (const l of layout.lines) flat(l, 0.06, paint)
  for (const m of batch.build(track)) group.add(m)

  const vehicles = (name: string, geometry: THREE.BufferGeometry, list: ParkedVehicle[], colours: string[], roughness: number) => {
    if (list.length === 0) return geometry.dispose()
    const material = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0.1 }))
    const mesh = track(new THREE.InstancedMesh(track(geometry), material, list.length))
    mesh.name = name
    const m = new THREE.Matrix4()
    const colour = new THREE.Color()
    list.forEach((v, i) => {
      mesh.setMatrixAt(i, m.makeRotationY(v.yaw).setPosition(v.x, 0.04, v.z))
      mesh.setColorAt(i, colour.set(colours[v.colour]))
    })
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  vehicles('parkedTrailers', trailerGeometry(), layout.trailers, TRAILER_COLOURS, 0.7)
  vehicles('parkedCars', carGeometry(), layout.cars, CAR_COLOURS, 0.4)
  return group
}
