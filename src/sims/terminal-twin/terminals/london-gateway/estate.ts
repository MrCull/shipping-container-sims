/**
 * What stands round London Gateway: the oil jetty beyond the east end of the quay and the tanks behind it, the railway behind
 * the yard, and the long warehouses of the logistics park with their lorry courts. [P] what stands where, from
 * `docs/reference/london-gateway/` (the jetty and the tracks measured from the map); [A] every building's size and place.
 * Scenery only: the simulation runs no trains here yet. Seeded, so it is the same on every load.
 */
import type * as THREE from 'three'
import { lcg } from '../../modules/backdropGeometry'
import { FACADE, footprintPoint, MeshPainter, type Footprint, type Point } from '../../modules/meshPainter'
import { parkedTruckAt, type ParkedTruck } from '../../modules/parkedTrucks'
import type { TreeSpot } from '../../modules/trees'
import { APRON, essexM, GATE_GROUND, kentM, landHeight } from './landscape'

/** The tracks run at 7.8 degrees to the quay: map bearing 87.4 against 79.6. `along` is west, `inland` away from the river. */
const RAIL: Footprint = { x: 1677.5, z: 620, length: 0, width: 0, heading: (-7.76 * Math.PI) / 180 }
const railPoint = (along: number, inland: number): [number, number] => footprintPoint(RAIL, along, inland)
const plot = (along: number, inland: number, length: number, width: number): Footprint => {
  const [x, z] = railPoint(along, inland)
  return { x, z, length, width, heading: RAIL.heading }
}

/** Track centre lines inland of the first (m): six working tracks and three through lines. */
const TRACKS_M = [0, 4.2, 9.6, 15, 19.4, 24.7, 33.1, 38.5, 44.1]
const RAILWAY = { eastM: -780, westM: 4200, terminalWestM: 25 }
const GAUGE_M = 1.435
/** Where the lorries' road to the gate crosses the railway (x). */
const CROSSING_X = 2506.7

const PLOT_Y = 0.12
const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]

function addRailway(p: MeshPainter): void {
  const middle = (TRACKS_M[0] + TRACKS_M[TRACKS_M.length - 1]) / 2
  const line = (from: number, to: number, inland: number, width: number, y0: number, y1: number, side: string, top = side) => p.box(plot((from + to) / 2, inland, to - from, width), y0, y1, side, top)
  line(RAILWAY.eastM - 8, RAILWAY.westM, middle, TRACKS_M[TRACKS_M.length - 1] + 7, -0.4, 0.03, '#5b5751', '#5f5a53')
  // the tractors' road and the row for the trailers along the working tracks
  line(RAILWAY.eastM, RAILWAY.terminalWestM + 60, -24, 36, -0.4, 0.03, '#77787a')
  TRACKS_M.forEach((inland, i) => {
    const west = i < 6 ? RAILWAY.westM - 2300 : RAILWAY.westM
    line(RAILWAY.eastM, west, inland, 2.5, 0.03, 0.06, '#4c4843')
    for (const side of [-1, 1]) line(RAILWAY.eastM, west, inland + (side * GAUGE_M) / 2, 0.16, 0.06, 0.12, '#5c4a40', '#8f8e8b')
    p.box(plot(RAILWAY.eastM - 1.5, inland, 1, 2.6), 0, 1.3, '#b3302a') // buffer stop
  })
}

/** An upright cylinder with a shallow cone on it. */
function addTank(p: MeshPainter, x: number, z: number, radius: number, height: number, colour: string): void {
  const sides = 28
  const at = (i: number, r: number, y: number): Point => [x + r * Math.cos((i / sides) * 2 * Math.PI), y, z - r * Math.sin((i / sides) * 2 * Math.PI)]
  for (let i = 0; i < sides; i++) {
    p.face([at(i, radius, -0.5), at(i + 1, radius, -0.5), at(i + 1, radius, height), at(i, radius, height)], colour)
    p.face([at(i, radius + 0.35, height - 0.5), at(i + 1, radius + 0.35, height - 0.5), at(i + 1, radius + 0.35, height), at(i, radius + 0.35, height)], '#b9bcb8') // wind girder
    p.face([at(i, radius + 0.35, height), at(i + 1, radius + 0.35, height), [x, height + radius * 0.09, z]], '#d5d6d1')
  }
  // the stair that winds up the shell
  for (let i = 0; i < 10; i++) {
    const [a, b] = [at(i, radius + 0.9, 0.4 + ((height - 1) * i) / 10), at(i + 1, radius + 0.9, 0.4 + ((height - 1) * (i + 1)) / 10)]
    p.face([a, b, [b[0], b[1] + 1, b[2]], [a[0], a[1] + 1, a[2]]], '#7d8488')
  }
}

/** Tank groups east of the terminal, each inside its own bank. */
const TANK_GROUPS = [
  { x: -390, z: 330, cols: 3, rows: 2, radius: 21, height: 15 },
  { x: -395, z: 520, cols: 4, rows: 3, radius: 14, height: 13 },
  { x: -780, z: 400, cols: 3, rows: 3, radius: 30, height: 18 },
  { x: -1240, z: 480, cols: 4, rows: 2, radius: 38, height: 19 },
  { x: -820, z: 740, cols: 5, rows: 2, radius: 18, height: 14 },
  { x: -1330, z: 800, cols: 4, rows: 3, radius: 24, height: 16 },
] as const

function addTanks(p: MeshPainter): void {
  const random = lcg(31)
  for (const g of TANK_GROUPS) {
    const pitch = g.radius * 2.7
    const bund = { x: g.x, z: g.z, length: g.cols * pitch + 10, width: g.rows * pitch + 10, heading: 0 }
    p.box(bund, -0.5, 0.06, '#8d8a79', '#97937f')
    for (const [x, z, length, width] of [
      [bund.x, bund.z - bund.width / 2, bund.length, 2], [bund.x, bund.z + bund.width / 2, bund.length, 2],
      [bund.x - bund.length / 2, bund.z, 2, bund.width], [bund.x + bund.length / 2, bund.z, 2, bund.width],
    ]) p.box({ x, z, length, width, heading: 0 }, -0.5, 1.8, '#8f8b72', '#7f8a5b')
    for (let c = 0; c < g.cols; c++) {
      for (let r = 0; r < g.rows; r++) {
        if (random() < 0.1) continue
        addTank(p, g.x + (c - (g.cols - 1) / 2) * pitch, g.z + (r - (g.rows - 1) / 2) * pitch, g.radius * (0.82 + 0.18 * random()), g.height * (0.85 + 0.2 * random()), pick(random, ['#dfe0db', '#e8e8e3', '#cfd3cf', '#d9d4c4']))
      }
    }
  }
}

/** The oil jetty: x of the trestle, the loading platform and the mooring points, in line with the quay ([P] measured). */
const JETTY = { trestleX: -228, shoreZ: 150, platform: { x0: -272, x1: -227, z0: 0, z1: 15 }, mooringX: [-119.5, -168, -196, -302, -334, -364, -392] }
const JETTY_DECK_Y = 1.2

function addJetty(p: MeshPainter): void {
  const concrete = '#a3a197'
  const steel = '#7b858c'
  const box = (x: number, z: number, length: number, width: number, y0: number, y1: number, side: string, top = side) => p.box({ x, z, length, width, heading: 0 }, y0, y1, side, top)
  const pile = (x: number, z: number) => box(x, z, 0.9, 0.9, -6, JETTY_DECK_Y - 0.8, '#5d5a50')
  const { trestleX, shoreZ, platform } = JETTY
  const midZ = (platform.z1 + shoreZ) / 2
  const runM = shoreZ - platform.z1
  // the trestle: a road, and pipes on a rack beside it
  box(trestleX, midZ, 5, runM, JETTY_DECK_Y - 0.8, JETTY_DECK_Y, concrete)
  for (let z = platform.z1 + 6; z < shoreZ; z += 12) for (const dx of [-5, 2]) pile(trestleX + dx, z)
  for (let i = 0; i < 6; i++) box(trestleX - 3.4 - i * 0.75, midZ, 0.45, runM, JETTY_DECK_Y - 0.2, JETTY_DECK_Y + 0.25, i % 3 === 0 ? '#c9ccc9' : steel)
  for (const dx of [-2.4, 2.4]) box(trestleX + dx, midZ, 0.08, runM, JETTY_DECK_Y + 1, JETTY_DECK_Y + 1.08, '#d8b23a')
  // the loading platform with its arms, a hut and a fire tower
  const px = (platform.x0 + platform.x1) / 2
  box(px, 7.5, platform.x1 - platform.x0, 15, JETTY_DECK_Y - 1.2, JETTY_DECK_Y, concrete, '#b0aea4')
  for (let x = platform.x0 + 3; x < platform.x1; x += 7.5) for (const z of [2, 7.5, 13]) pile(x, z)
  for (let i = 0; i < 4; i++) {
    const x = px - 9 + i * 6
    box(x, 4, 0.8, 0.8, JETTY_DECK_Y, JETTY_DECK_Y + 11, '#d9dcd9')
    box(x, 0.6, 0.45, 7, JETTY_DECK_Y + 10.4, JETTY_DECK_Y + 10.9, '#d9dcd9')
    box(x, -2.6, 0.4, 0.4, JETTY_DECK_Y + 4, JETTY_DECK_Y + 10.6, '#c23b2e')
  }
  box(px + 16, 10, 6, 4, JETTY_DECK_Y, JETTY_DECK_Y + 3, '#e4e2d8', '#8d9499')
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(px - 18 + dx, 9 + dz, 0.25, 0.25, JETTY_DECK_Y, JETTY_DECK_Y + 16, '#b7302a')
  for (let y = 4; y <= 16; y += 4) box(px - 18, 9, 2.6, 2.6, JETTY_DECK_Y + y - 0.15, JETTY_DECK_Y + y, '#b7302a')
  // mooring points, joined by a catwalk
  for (const x of JETTY.mooringX) {
    box(x, 9, 7, 7, JETTY_DECK_Y - 1.6, JETTY_DECK_Y, concrete)
    for (const [dx, dz] of [[-2.5, -2.5], [2.5, -2.5], [2.5, 2.5], [-2.5, 2.5]]) pile(x + dx, 9 + dz)
    box(x, 8, 0.8, 0.8, JETTY_DECK_Y, JETTY_DECK_Y + 0.9, '#2f3438')
  }
  const westX = JETTY.mooringX[0]
  const eastX = JETTY.mooringX[JETTY.mooringX.length - 1]
  for (const [a, b] of [[eastX, platform.x0], [platform.x1, westX]]) {
    box((a + b) / 2, 11, b - a, 1.2, JETTY_DECK_Y - 0.4, JETTY_DECK_Y, steel)
    for (const dz of [-0.55, 0.55]) box((a + b) / 2, 11 + dz, b - a, 0.07, JETTY_DECK_Y + 1, JETTY_DECK_Y + 1.07, '#d8b23a')
  }
}

const SHEET = ['#d3d7d8', '#c4cacd', '#dcdcd6', '#b7c0c5', '#cdd3ce'] as const
const TRIM = ['#33536f', '#5b6770', '#7a3a34', '#39584a', '#8b9499'] as const

/** A distribution warehouse with its lorry court and an office at one end. `side` -1: the dock doors face the river. */
function addWarehouse(p: MeshPainter, random: () => number, trucks: ParkedTruck[], along: number, inland: number, length: number, width: number, side: -1 | 1): void {
  const f = plot(along, inland, length, width)
  const wall = pick(random, SHEET)
  const trim = pick(random, TRIM)
  const eaves = 17 + random() * 5
  const at = (a: number, b: number, l: number, w: number): Footprint => {
    const [x, z] = footprintPoint(f, a, b)
    return { x, z, length: l, width: w, heading: f.heading }
  }
  const courtM = 48
  p.box(at(0, side * (width / 2 + courtM / 2), length + 24, courtM), -0.5, PLOT_Y, '#6f7173', '#66686a')
  p.walls(f, -0.5, 2.2, '#8b8f90')
  p.walls(f, 2.2, eaves - 2, wall, FACADE.cladding)
  p.walls(at(0, 0, length + 0.3, width + 0.3), eaves - 2, eaves + 0.8, trim, FACADE.cladding)
  // low double-pitched bays behind the parapet, with strips of roof lights across each
  const bays = Math.max(2, Math.round(width / 34))
  const bayM = width / bays
  for (let b = 0; b < bays; b++) {
    const across = -width / 2 + (b + 0.5) * bayM
    const bay = at(0, across, length - 0.6, bayM - 0.2)
    const rise = bayM * 0.055
    p.roof(bay, eaves - 0.3, rise, pick(random, ['#b9c2c5', '#b2bbbe']), 0, wall)
    for (let a = -length / 2 + 9; a < length / 2 - 6; a += 12) {
      for (const s of [-1, 1]) {
        const corner = (da: number, k: number): Point => {
          const [x, z] = footprintPoint(bay, a + da, s * (bayM / 2) * k)
          return [x, eaves - 0.3 + rise * (1 - k) + 0.12, z]
        }
        const strip = [corner(0, 0.86), corner(1.6, 0.86), corner(1.6, 0.14), corner(0, 0.14)]
        p.face(s > 0 ? strip : strip.reverse(), '#e4eaec')
      }
    }
  }
  // dock doors, their hoods and buffers, and lorries backed on to some of them
  const face = side * (width / 2 + 0.1)
  for (let a = -length / 2 + 14; a < length / 2 - 26; a += 6) {
    p.walls(at(a, face, 3.1, 0.5), 1.1, 4.4, '#e9ebe8')
    p.walls(at(a, face, 4.2, 1.1), 4.4, 5.2, '#33383c')
    if (random() < 0.2) {
      const [x, z] = footprintPoint(f, a, face + side * 9.4)
      const truck = parkedTruckAt(random, x, z)
      trucks.push({ ...truck, yaw: truck.yaw + f.heading + (side > 0 ? Math.PI : 0) })
    }
  }
  p.box(at(length / 2 - 13, side * (width / 2 + 6), 24, 12), -0.5, 10.4, pick(random, ['#e6e4dc', '#9fb0ba']), '#9da3a5', FACADE.windows)
}

/** The estate roads: Ocean Boulevard behind the railway, and roads on inland between the plots. */
function addRoads(p: MeshPainter): void {
  const road = (f: Footprint) => {
    p.box(f, -0.5, PLOT_Y, '#6a6c6e', '#5d6063')
    const alongLength = f.length > f.width
    p.slab({ ...f, length: alongLength ? f.length : 0.2, width: alongLength ? 0.2 : f.width }, PLOT_Y + 0.05, '#dfe0da')
  }
  road(plot(740, 84, 2900, 14))
  road(plot(740, 640, 2900, 12))
  for (const along of [-640, 170, 1010, 1830]) road(plot(along, 362, 12, 556))
  // the lorries' way in: over the railway to the gate. They drive at height 0, so the rails and this road are kept low
  const [, z1] = railPoint(CROSSING_X - RAIL.x, 84)
  p.box({ x: CROSSING_X, z: (640 + z1) / 2, length: 16, width: z1 - 640, heading: 0 }, -0.5, 0.13, '#6a6c6e', '#5d6063')
}

/** Warehouses: place along and inland of the railway, size, and which way the docks face. */
const WAREHOUSES: readonly (readonly [along: number, inland: number, length: number, width: number, side: -1 | 1])[] = [
  [-430, 210, 330, 104, 1], [-60, 200, 270, 96, 1], [395, 214, 370, 118, 1], [800, 200, 280, 96, 1], [1230, 214, 330, 120, 1], [1610, 200, 260, 92, 1],
  [-410, 440, 340, 112, 1], [-50, 440, 290, 100, 1], [420, 450, 390, 130, 1], [810, 440, 270, 104, 1], [1240, 450, 350, 126, 1], [1640, 436, 250, 96, 1],
  [-250, 770, 420, 128, -1], [330, 780, 460, 140, -1], [900, 760, 380, 116, -1], [1480, 770, 420, 130, -1],
]

/** Small buildings of the terminal itself: the examination sheds by the gate road and the workshop past the last block. */
function addTerminalBuildings(p: MeshPainter): void {
  for (const x of [1690, 1830]) {
    const f = { x, z: 575, length: 120, width: 26, heading: 0 }
    p.walls(f, 0, 7.5, '#d5d8d6', FACADE.cladding)
    p.roof({ ...f, length: 121, width: 27 }, 7.5, 1.6, '#9ca4a8', 0, '#d5d8d6')
    for (let a = -52; a <= 52; a += 8) p.walls({ ...f, x: x + a, z: f.z - 13.1, length: 4, width: 0.4 }, 0, 4.6, '#4d6f8c')
  }
  const shop = { x: -96, z: 420, length: 60, width: 130, heading: 0 }
  p.walls(shop, 0, 14, '#cfd4d5', FACADE.cladding)
  p.roof({ ...shop, x: shop.x, length: 131, width: 61, heading: Math.PI / 2 }, 14, 3, '#a7afb2', 0, '#cfd4d5')
  for (let dz = -52; dz <= 52; dz += 13) p.walls({ ...shop, x: shop.x + 30.1, z: shop.z + dz, length: 0.4, width: 8 }, 0, 11.5, '#e0a128')
}

/** Bare and overgrown ground on the terminal's concrete that nothing uses yet, and the creeks that wind through the marsh west of it. */
function groundPatches(): THREE.BufferGeometry {
  const p = new MeshPainter()
  const random = lcg(41)
  const patch = (x0: number, x1: number, z0: number, z1: number, colour: string) => p.box({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, length: x1 - x0, width: z1 - z0, heading: 0 }, -0.4, 0.05, colour)
  patch(APRON.minX, 780, 560, APRON.maxZ, '#8a8868')
  patch(1790, APRON.maxX, 20, 480, '#938b78') // the land of berth 5
  patch(GATE_GROUND.minX + 330, GATE_GROUND.maxX, GATE_GROUND.minZ, 500, '#8a8868')
  for (let creek = 0; creek < 14; creek++) {
    let x = 3050 + creek * 210 + random() * 120
    let z = 0
    while (essexM(x, z) < 20) z += 20
    let heading = 1.2 + random() * 0.7
    let width = 16 + random() * 14
    let left: Point | null = null
    let right: Point | null = null
    for (let step = 0; step < 34 && width > 2.5; step++) {
      const y = landHeight(x, z) + 0.12
      const [nx, nz] = [-Math.sin(heading) * width / 2, Math.cos(heading) * width / 2]
      const a: Point = [x + nx, y, z + nz]
      const b: Point = [x - nx, y, z - nz]
      if (left && right) p.face([left, a, b, right], step % 9 === 0 ? '#5f5a4e' : '#686152')
      left = a
      right = b
      heading += (random() - 0.5) * 1.1 + (1.57 - heading) * 0.12
      x += Math.cos(heading) * 26
      z += Math.sin(heading) * 26
      width *= 0.955
    }
  }
  return p.build()
}

export interface Estate {
  /** Flat ground, for the ground material. */
  patches: THREE.BufferGeometry
  buildings: THREE.BufferGeometry
  trucks: ParkedTruck[]
  trees: TreeSpot[]
}

export function estateGeometry(): Estate {
  const p = new MeshPainter()
  const random = lcg(67)
  const trucks: ParkedTruck[] = []
  addRailway(p)
  addRoads(p)
  addJetty(p)
  addTanks(p)
  addTerminalBuildings(p)
  for (const [along, inland, length, width, side] of WAREHOUSES) addWarehouse(p, random, trucks, along, inland, length, width, side)
  return { patches: groundPatches(), buildings: p.build(), trucks, trees: trees(lcg(29)) }
}

/** A thin, uneven belt behind the roofs, hedges on the marsh and a few trees on the Kent side. */
function trees(random: () => number): TreeSpot[] {
  const out: TreeSpot[] = []
  const add = (x: number, z: number, height: number) => out.push({ x, z, y: landHeight(x, z) - 0.2, height, variety: random(), kind: 'broadleaf' })
  for (let along = -1500; along < 2500; along += 9 + random() * 26) add(...railPoint(along, 905 + random() * 40), 6 + random() * 7)
  for (let along = -1100; along < 2200; along += 26 + random() * 14) if (random() < 0.7) add(...railPoint(along, 97), 5 + random() * 3)
  for (let i = 0; i < 260; i++) {
    const x = -5000 + random() * 12000
    const z = 1500 + random() * 2600
    if (essexM(x, z) > 500) add(x, z, 7 + random() * 7)
  }
  for (let i = 0; i < 140; i++) {
    const x = -4000 + random() * 9500
    const z = -2300 - random() * 2600
    if (kentM(x, z) > 350) add(x, z, 6 + random() * 7)
  }
  return out.filter((t) => t.x < APRON.minX || t.x > GATE_GROUND.maxX || t.z > APRON.maxZ)
}
