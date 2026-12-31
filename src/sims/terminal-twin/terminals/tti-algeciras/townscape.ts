/**
 * What stands on the land around TTI: Algeciras in street blocks (terracotta houses, taller flats), port sheds, the truck
 * park and scrub plots between the terminal road and the Isla Verde road, and the trees. [V] what lies where, from the
 * aerials (`docs/reference/tti-algeciras/`); [A] every size and place. Seeded, so it is the same on every load.
 */
import type * as THREE from 'three'
import { lcg } from '../../modules/backdropGeometry'
import { FACADE, footprintPoint, MeshPainter, type Footprint } from '../../modules/meshPainter'
import type { ParkedCar } from '../../modules/parkedCars'
import type { ParkedTruck } from '../../modules/parkedTrucks'
import { liveryColours, truckVariantOf } from '../../modules/truckAssets'
import type { TreeSpot } from '../../modules/trees'
import { TTI_GROUND } from './constants'
import { BUILT_GROUND, inlandM, landHeight, rolling, townDensity } from './landscape'

type Random = () => number
const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]

const WALLS = ['#e9dfca', '#f1ece0', '#dcc9a8', '#e6d2b4', '#d9b897', '#ece6d8', '#cfc6b6'] as const
const TILES = ['#a8705a', '#9c6450', '#b08068', '#94655a', '#a37a62'] as const
const FLAT_ROOFS = ['#b9b2a4', '#c9c4b8', '#a9927d'] as const

/** Street grid: a block and the street beside it (m). */
const BLOCK = { length: 104, width: 66, street: 16 }

/** A quarter of the town keeps one street direction (rad): it changes slowly over the map. */
const streetHeading = (x: number, z: number) => Math.round(rolling(x, z, 2200) * 8) * 0.2

/** Streets that leave a green or a square empty. */
const EMPTY_BLOCKS = 0.1

/** Side of the squares the town is split into (m): only those in view are drawn. */
const TOWN_CHUNK_M = 1700

export function townGeometry(): { chunks: THREE.BufferGeometry[]; trees: TreeSpot[] } {
  const painters = new Map<string, MeshPainter>()
  const random = lcg(71)
  const trees: TreeSpot[] = []
  const pitchX = BLOCK.length + BLOCK.street
  const pitchZ = BLOCK.width + BLOCK.street
  for (let x = -5000; x < 5200; x += pitchX) {
    for (let z = -900; z < 3900; z += pitchZ) {
      const built = random() < townDensity(x, z)
      const inBuiltGround = x > BUILT_GROUND.minX - 80 && x < BUILT_GROUND.maxX + 80 && z < BUILT_GROUND.maxZ + 90
      if (inBuiltGround || inlandM(x, z) < 110) continue
      const block: Footprint = { x, z, length: BLOCK.length, width: BLOCK.width, heading: streetHeading(x, z) }
      if (!built) {
        if (random() < 0.22) trees.push(treeAt(random, x + random() * 60, z + random() * 40))
        continue
      }
      if (random() < EMPTY_BLOCKS) {
        for (let i = 0; i < 3; i++) trees.push(treeAt(random, ...footprintPoint(block, (random() - 0.5) * 80, (random() - 0.5) * 50)))
        continue
      }
      const chunk = `${Math.floor(x / TOWN_CHUNK_M)},${Math.floor(z / TOWN_CHUNK_M)}`
      if (!painters.has(chunk)) painters.set(chunk, new MeshPainter())
      addBlock(painters.get(chunk)!, random, block)
    }
  }
  return { chunks: [...painters.values()].map((p) => p.build()), trees }
}

const treeAt = (random: Random, x: number, z: number): TreeSpot => ({ x, z, y: landHeight(x, z) - 0.2, height: 7 + random() * 7, variety: random(), kind: 'broadleaf' })

/** One block: two or three buildings side by side, or a tower or two among gardens. */
function addBlock(p: MeshPainter, random: Random, block: Footprint): void {
  const flats = random() < 0.24
  // two rows back to back near the port, where the camera gets close; one row farther up
  const rows = flats || inlandM(block.x, block.z) > 1000 ? 1 : 2
  const count = flats ? 2 : 3 + Math.floor(random() * 2)
  const share = block.length / count
  for (let i = 0; i < count * rows; i++) {
    const row = rows === 1 ? 0 : (Math.floor(i / count) - 0.5) * (block.width / 2)
    const [x, z] = footprintPoint(block, -block.length / 2 + share * ((i % count) + 0.5), row)
    const foot = Math.min(landHeight(x - 35, z), landHeight(x + 35, z), landHeight(x, z - 35), landHeight(x, z + 35)) - 0.5
    const ground = landHeight(x, z)
    const wall = pick(random, WALLS)
    if (flats) {
      const f = { ...block, x, z, length: 22 + random() * 14, width: 17 + random() * 6 }
      const top = ground + 3.2 * (7 + Math.floor(random() * 7))
      p.box(f, foot, top, wall, pick(random, FLAT_ROOFS), FACADE.windows)
      p.box({ ...f, length: 7, width: 6 }, top, top + 3, wall)
    } else {
      const f = { ...block, x, z, length: share - 1, width: rows === 1 ? 24 + random() * 14 : (block.width / 2) * (0.62 + random() * 0.36) }
      const top = ground + 3.2 * (2 + Math.floor(random() * 4))
      p.walls(f, foot, top, wall, FACADE.windows)
      if (random() < 0.8) p.roof(f, top, 3.5 + random() * 2, pick(random, TILES), random() < 0.5 ? Math.min(f.length, f.width) * 0.35 : 0, wall)
      else p.slab(f, top, pick(random, FLAT_ROOFS))
    }
  }
}

const CLADDING = ['#c9ced2', '#b4bcc2', '#d6d3c8', '#8fa3b3', '#a9b7ab'] as const

/** A port shed: ribbed walls on a plinth, roller doors and a canopy on the side facing the quay, a gabled roof with roof lights. */
function addShed(p: MeshPainter, random: Random, f: Footprint): void {
  const eaves = 9 + random() * 3
  const rise = f.width * 0.1
  const wall = pick(random, CLADDING)
  const roof = pick(random, ['#8b9299', '#9aa1a6', '#7e8a92'] as const)
  p.walls(f, 0, 1.2, '#8f8f8a')
  p.walls(f, 1.2, eaves, wall, FACADE.cladding)
  p.roof({ ...f, length: f.length + 1.2, width: f.width + 1.6 }, eaves, rise, roof, 0, wall)
  // roof lights: strips laid on both slopes
  const half = (f.width + 1.6) / 2
  for (let along = -f.length / 2 + 8; along < f.length / 2 - 6; along += 14) {
    for (const side of [-1, 1]) {
      const at = (dx: number, k: number): [number, number, number] => {
        const [x, z] = footprintPoint(f, along + dx, side * half * k)
        return [x, eaves + rise * (1 - k) + 0.25, z]
      }
      const strip = [at(0, 0.85), at(2.4, 0.85), at(2.4, 0.2), at(0, 0.2)]
      p.face(side > 0 ? strip : strip.reverse(), '#dfe7ea')
    }
  }
  // doors with their canopy, on the seaward long side (-z)
  const door = pick(random, ['#3f6286', '#7d3b34', '#5f6d74', '#d5d7d6'] as const)
  for (let along = -f.length / 2 + 9; along < f.length / 2 - 8; along += 11) {
    const [x, z] = footprintPoint(f, along, -f.width / 2 - 0.1)
    p.walls({ ...f, x, z, length: 5, width: 0.4 }, 0, 5.2, door)
  }
  const [cx, cz] = footprintPoint(f, 0, -f.width / 2 - 1.6)
  p.box({ ...f, x: cx, z: cz, length: f.length - 6, width: 3.2 }, 5.9, 6.3, '#6d757b')
  // an office at one end
  const [ox, oz] = footprintPoint(f, f.length / 2 + 6, -f.width / 2 + 8)
  p.box({ ...f, x: ox, z: oz, length: 11, width: 15 }, 0, 6.8, '#e8e5dc', '#a7a49b', FACADE.windows)
}

/** Top of a plot on the apron (m). */
export const PLOT_Y = 0.18
/** A kerbed plot on the apron. */
const addPlot = (p: MeshPainter, f: Footprint, colour: string): void => p.box(f, 0, PLOT_Y, '#b9b7ae', colour)

const VEHICLES = ['#e6e6e2', '#c3c7ca', '#4a5058', '#8a2f2b', '#2f4f7a', '#d8d2c2'] as const

function parkedCar(random: Random, x: number, z: number): ParkedCar {
  const paint = pick(random, VEHICLES)
  const own = lcg(Math.round(x * 11 + z * 71))
  own()
  return { x: x + (own() - 0.5) * 0.3, z: z + (own() - 0.5) * 0.5, yaw: (own() < 0.6 ? 0 : Math.PI) + (own() - 0.5) * 0.05, paint }
}

const TRAILERS = ['#e4e4df', '#d3d7d9', '#8e3d30', '#2d5b8c', '#c9c2ae'] as const
const STRIPES = ['#2f5f92', '#a03329', '#3c6e52', '#c98a2b', '#4a5058'] as const
/** Trailers dark enough to carry a white stripe. */
const DARK: readonly string[] = ['#8e3d30', '#2d5b8c']

/** A lorry in its bay, a little off the middle and not quite straight. Which one it is follows from where it stands. */
function parkedTruck(random: Random, x: number, z: number): ParkedTruck {
  const { shape, livery } = truckVariantOf(Math.floor(random() * 997))
  const trailer = pick(random, TRAILERS)
  const own = lcg(Math.round(x * 7 + z * 131))
  own()
  return {
    x: x + (own() - 0.5) * 0.4,
    z: z + (own() - 0.5) * 0.9,
    yaw: (own() - 0.5) * 0.03,
    shape,
    livery,
    cab: liveryColours(livery).cab,
    trailer,
    stripe: DARK.includes(trailer) ? '#e4e4df' : pick(own, STRIPES),
  }
}

/** Row of parked vehicles along x, about `fill` of the bays taken, with painted bay lines. */
function addParking(p: MeshPainter, random: Random, x0: number, x1: number, z: number, bay: number, depth: number, fill: number, park: (x: number, z: number) => void): void {
  for (let x = x0; x <= x1; x += bay) {
    p.slab({ x, z, length: 0.3, width: depth, heading: 0 }, PLOT_Y + 0.04, '#e4e4de')
    if (x + bay <= x1 && random() < fill) park(x + bay / 2, z)
  }
}

/** Ground kept clear by the engine's gate queue, terminal road, railway tracks (2028's end at z = 516, their masts at 522) and Isla Verde road: plots and sheds stay inside these. */
export const PORT_PLOTS = {
  truckPark: { x: 300, z: 585.5, length: 360, width: 121, heading: 0 },
  scrub: { x: 660, z: 584, length: 280, width: 118, heading: 0 },
  southField: { x: 1330, z: 400, length: 620, width: 420, heading: 0 },
  farField: { x: 2450, z: 420, length: 1300, width: 460, heading: 0 },
  northPark: { x: -435, z: 640, length: 250, width: 300, heading: 0 },
} satisfies Record<string, Footprint>

/** Sheds of the port: a row inland of the Isla Verde road and two on the ground north of the channel. */
export const PORT_SHEDS: readonly Footprint[] = [
  ...[[60, 96], [200, 120], [345, 84], [475, 110], [600, 80], [1290, 130], [1460, 90], [1620, 140], [1800, 100], [1980, 120], [2220, 150], [2420, 100]].map(([x, length], i) => ({
    x, z: 820 + (i % 3) * 6, length, width: 44 + (i % 2) * 12, heading: 0,
  })),
  { x: -440, z: 190, length: 150, width: 52, heading: Math.PI / 2 },
  { x: -440, z: 380, length: 120, width: 46, heading: Math.PI / 2 },
]

/** Sheds and the truck park (`geometry`), the lorries and cars on it, the scrub fields (`fields`, for the ground material) and the trees. */
export function portGeometry(): { geometry: THREE.BufferGeometry; fields: THREE.BufferGeometry; trees: TreeSpot[]; trucks: ParkedTruck[]; cars: ParkedCar[] } {
  const p = new MeshPainter()
  const fields = new MeshPainter()
  const random = lcg(83)
  const trees: TreeSpot[] = []
  const plots = PORT_PLOTS
  for (const shed of PORT_SHEDS) addShed(p, random, shed)

  addPlot(p, plots.truckPark, '#5b5d60')
  const trucks: ParkedTruck[] = []
  const cars: ParkedCar[] = []
  const parkTruck = (x: number, z: number) => void trucks.push(parkedTruck(random, x, z))
  const left = plots.truckPark.x - plots.truckPark.length / 2 + 8
  const right = plots.truckPark.x + plots.truckPark.length / 2 - 8
  addParking(p, random, left, right, plots.truckPark.z - 49.5, 4, 18, 0.55, parkTruck)
  addParking(p, random, left, right, plots.truckPark.z - 16, 4, 18, 0.4, parkTruck)
  for (const dz of [16.5, 28.5, 52.5]) addParking(p, random, left, right, plots.truckPark.z + dz, 2.7, 5.2, 0.6, (x, z) => void cars.push(parkedCar(random, x, z)))

  for (const [plot, colour, count] of [[plots.scrub, '#968c66', 34], [plots.southField, '#9a8f69', 60], [plots.farField, '#8d8b60', 80], [plots.northPark, '#88905c', 46]] as const) {
    addPlot(fields, plot, colour)
    for (let i = 0; i < count; i++) {
      const [x, z] = footprintPoint(plot, (random() - 0.5) * (plot.length - 16), (random() - 0.5) * (plot.width - 16))
      trees.push({ x, z, y: PLOT_Y, height: 3 + random() * 6, variety: random(), kind: 'broadleaf' })
    }
  }
  // the avenue: trees between the parking and the Isla Verde road, and behind the sheds
  for (let x = 90; x < 3300; x += 19 + random() * 8) trees.push({ x, z: 672 + random() * 3, y: 0, height: 7 + random() * 3, variety: random(), kind: 'pine' })
  for (let x = 0; x < 3300; x += 24 + random() * 22) trees.push({ x, z: 882 + random() * 12, y: 0, height: 7 + random() * 5, variety: random(), kind: 'pine' })
  return { geometry: p.build(), fields: fields.build(), trees, trucks, cars }
}

/** Walls of the North Quay basin (the sea channel): the quay face, the far bank and the inland end, down into the water. */
export function basinGeometry(): THREE.BufferGeometry {
  const p = new MeshPainter()
  const south = -TTI_GROUND.northQuayEdgeM
  const north = south - TTI_GROUND.seaChannelM
  const depth = BUILT_GROUND.maxZ
  const wall = (f: Footprint) => p.box(f, -4, 0.25, '#77766c', '#a5a39a')
  wall({ x: south + 0.6, z: depth / 2, length: 1.4, width: depth, heading: 0 })
  wall({ x: north - 0.6, z: depth / 2, length: 1.4, width: depth, heading: 0 })
  wall({ x: (south + north) / 2, z: depth + 2, length: TTI_GROUND.seaChannelM + 4, width: 5, heading: 0 })
  return p.build()
}
