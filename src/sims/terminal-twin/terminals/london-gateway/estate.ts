/**
 * What stands round London Gateway, in one geometry: the railway behind the yard, the terminal's own small buildings, the
 * logistics park (`logisticsPark.ts`) and what lies east of the yard (`eastSide.ts`), both placed from the map (`mapData.ts`).
 * Scenery only: the tracks the trains use are drawn with them (`modules/equipmentKinds/train.ts`), the line they come along is
 * here. Seeded, so it is the same on every load.
 */
import type * as THREE from 'three'
import { lcg } from '../../modules/backdropGeometry'
import { FACADE, footprintPoint, MeshPainter, type Footprint, type Point } from '../../modules/meshPainter'
import type { ParkedCar } from '../../modules/parkedCars'
import type { ParkedTruck } from '../../modules/parkedTrucks'
import type { TreeSpot } from '../../modules/trees'
import { addEastSide } from './eastSide'
import { APRON, essexM, GATE_GROUND, kentM, landHeight } from './landscape'
import { addLogisticsPark, PLOT_Y } from './logisticsPark'
import { addCoastGround } from './coast'
import { BARE_PLOTS, BYPASS, EAST_SHORE, OCEAN_BOULEVARD, ROADS, THAMES_HAVEN, WOOD, type Line, type Spot } from './mapData'
import { LG_RAIL_PLACE, LG_TRACK_M, LG_TRACKS_M, LG_WORKING_TRACKS } from './railTerminal'
import { along, beside, distanceTo, groundOf, inside, plotOf, ribbon, smooth } from './paint'

/** `alongM` is west, `inland` away from the river. */
const RAIL: Footprint = { x: LG_RAIL_PLACE.x, z: LG_RAIL_PLACE.z, length: 0, width: 0, heading: (-LG_RAIL_PLACE.turnDeg * Math.PI) / 180 }
const railPoint = (alongM: number, inland: number): [number, number] => footprintPoint(RAIL, alongM, inland)
const plot = (alongM: number, inland: number, length: number, width: number): Footprint => {
  const [x, z] = railPoint(alongM, inland)
  return { x, z, length, width, heading: RAIL.heading }
}

const TRACKS_M = LG_TRACKS_M
const RAILWAY = { eastM: -LG_TRACK_M, westM: 4200, terminalWestM: 25 }
/** Where the working tracks end without trains (m). */
const WORKING_WEST_M = 1900
/** Inland edge of the railway's bed (m from the first track). */
const RAIL_EDGE_M = 49
const GAUGE_M = 1.435
/** Where the lorries' road to the gate crosses the railway (x). */
const CROSSING_X = 2506.7

const railLine = (p: MeshPainter, from: number, to: number, inland: number, width: number, y0: number, y1: number, side: string, top = side) =>
  p.box(plot((from + to) / 2, inland, to - from, width), y0, y1, side, top)

function addTrack(p: MeshPainter, inland: number, from: number, to: number): void {
  railLine(p, from, to, inland, 2.5, 0.03, 0.06, '#4c4843')
  for (const side of [-1, 1]) railLine(p, from, to, inland + (side * GAUGE_M) / 2, 0.16, 0.06, 0.12, '#5c4a40', '#8f8e8b')
}

const addBufferStop = (p: MeshPainter, inland: number) => p.box(plot(RAILWAY.eastM - 1.5, inland, 1, 2.6), 0, 1.3, '#b3302a')

/** The bed of the whole railway and its three through lines. */
function addRailway(p: MeshPainter): void {
  const middle = (TRACKS_M[0]! + TRACKS_M[TRACKS_M.length - 1]!) / 2
  railLine(p, RAILWAY.eastM - 8, RAILWAY.westM, middle, TRACKS_M[TRACKS_M.length - 1]! + 7, -0.4, 0.03, '#5b5751', '#5f5a53')
  for (const inland of TRACKS_M.slice(LG_WORKING_TRACKS)) {
    addTrack(p, inland, RAILWAY.eastM, RAILWAY.westM)
    addBufferStop(p, inland)
  }
}

/**
 * The working tracks: with trains only the line they come along, from where the trains' own drawing of it ends (`railEndX`);
 * without, all six and the tractors' road beside them.
 */
export function workingTracks(railEndX: number | null): THREE.BufferGeometry {
  const p = new MeshPainter()
  const tracks = TRACKS_M.slice(0, LG_WORKING_TRACKS)
  if (railEndX !== null) addTrack(p, 0, railEndX - LG_RAIL_PLACE.x, RAILWAY.westM)
  else {
    railLine(p, RAILWAY.eastM, RAILWAY.terminalWestM + 60, -24, 36, -0.4, 0.03, '#77787a')
    for (const inland of tracks) {
      addTrack(p, inland, RAILWAY.eastM, WORKING_WEST_M)
      addBufferStop(p, inland)
    }
  }
  return p.build()
}

/** Small buildings of the terminal itself: the examination sheds by the gate road and the workshop past the last block. */
function addTerminalBuildings(p: MeshPainter): void {
  // clear of the way from the truck road to the rail terminal, at x 1667 to 1677
  for (const x of [1755, 1895]) {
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

/** The lorries' way in: from Ocean Boulevard over the railway to the gate. They drive at height 0, so the rails and this road are kept low. */
function addGateRoad(p: MeshPainter): void {
  const [z0, z1] = [640, 1118]
  p.box({ x: CROSSING_X, z: (z0 + z1) / 2, length: 16, width: z1 - z0, heading: 0 }, -0.5, 0.13, '#6a6c6e', '#5d6063')
}

const GRASS = '#7f8560'
/** How far inland the painted top of the river bank reaches (m). */
const BANK_M = 70

/** Bare and overgrown ground on the terminal's concrete that nothing uses yet, and the creeks that wind through the marsh west of it. */
function groundPatches(): THREE.BufferGeometry {
  const p = new MeshPainter()
  const random = lcg(41)
  const patch = (x0: number, x1: number, z0: number, z1: number, colour: string) => p.box({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, length: x1 - x0, width: z1 - z0, heading: 0 }, -0.4, 0.05, colour)
  patch(APRON.minX, 899, 560, APRON.maxZ, GRASS)
  // north of the railway the terminal's concrete ends
  const northOfRails = (alongM: number) => railPoint(alongM, RAIL_EDGE_M)
  plotOf(p, [northOfRails(-785), northOfRails(1240), [GATE_GROUND.maxX, GATE_GROUND.maxZ], [899, APRON.maxZ]], 0.05, GRASS)
  for (const outline of BARE_PLOTS) groundOf(p, outline, PLOT_Y, '#b09870')
  groundOf(p, THAMES_HAVEN, 0.1, '#8d8468')
  plotOf(p, WOOD, PLOT_Y, '#4d5a38')
  addCoastGround(p)
  // the made bank from the creek to the quay: its flat top, and the stones down into the river
  const bank: Line = [...EAST_SHORE.slice(EAST_SHORE.findIndex(([x]) => x > -1000)), [APRON.minX, 72]]
  ribbon(p, beside(bank, -BANK_M / 2 - 9), BANK_M, 0.02, GRASS)
  const top = beside(bank, -9)
  const foot = beside(bank, 4)
  const at = ([x, z]: Spot, y: number): Point => [x, y, z]
  for (let i = 0; i + 1 < bank.length; i++) p.face([at(foot[i + 1]!, -4), at(foot[i]!, -4), at(top[i]!, 0.02), at(top[i + 1]!, 0.02)], '#77736a')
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
  cars: ParkedCar[]
  trees: TreeSpot[]
}

export function estateGeometry(): Estate {
  const p = new MeshPainter()
  const parked = { trucks: [] as ParkedTruck[], cars: [] as ParkedCar[] }
  addRailway(p)
  addGateRoad(p)
  addTerminalBuildings(p)
  addLogisticsPark(p, lcg(67), parked)
  addEastSide(p)
  return { patches: groundPatches(), buildings: p.build(), ...parked, trees: trees(lcg(29)) }
}

/** The logistics park and the ground up to its bypass: only the trees planted there stand on it. */
const PARK: Line = [[2650, 760], [2650, 2300], [2230, 1990], [1900, 1905], [1464, 1935], [1250, 1990], [950, 1870], [360, 1410], [100, 1330], [-200, 1200], [-200, 560], [900, 560]]

/** Uneven belts along the bypass, bushes beside Ocean Boulevard, the wood east of the yard, hedges on the marsh and a few trees in Kent. */
function trees(random: () => number): TreeSpot[] {
  const out: TreeSpot[] = []
  const roads = [...ROADS, ...BYPASS, ...[OCEAN_BOULEVARD.north, OCEAN_BOULEVARD.south].map((line) => ({ width: 8.4, line })), { width: 13, line: OCEAN_BOULEVARD.single }]
    .map(({ width, line }) => ({ reachM: width / 2 + 1.5, line: smooth(line) }))
  const add = (x: number, z: number, height: number) => {
    if (roads.some(({ reachM, line }) => distanceTo(line, x, z) < reachM)) return
    out.push({ x, z, y: Math.max(landHeight(x, z), z < APRON.maxZ ? -0.1 : -Infinity) - 0.2, height, variety: random(), kind: 'broadleaf' })
  }
  const row = (line: Line, step: number, share: number, height: () => number) => {
    for (const { x, z } of along(line, step, random() * step)) if (random() < share) add(x + (random() - 0.5) * 5, z + (random() - 0.5) * 5, height())
  }
  for (const { line, belt } of BYPASS) row(beside(line, belt), 19, 0.8, () => 5 + random() * 6)
  row(beside(OCEAN_BOULEVARD.single, -13), 24, 0.7, () => 3 + random() * 4)
  row(beside(OCEAN_BOULEVARD.south, 13), 26, 0.7, () => 3.5 + random() * 4.5)
  for (let i = 0; i < 420; i++) {
    const [x, z] = [-440 + random() * 375, 75 + random() * 345]
    if (inside(WOOD, x, z)) add(x, z, 6 + random() * 5)
  }
  for (let i = 0; i < 260; i++) {
    const x = -5000 + random() * 12000
    const z = 1500 + random() * 2600
    if (essexM(x, z) > 500 && !inside(PARK, x, z)) add(x, z, 7 + random() * 7)
  }
  for (let i = 0; i < 140; i++) {
    const x = -4000 + random() * 9500
    const z = -2300 - random() * 2600
    if (kentM(x, z) > 350) add(x, z, 6 + random() * 7)
  }
  return out
}
