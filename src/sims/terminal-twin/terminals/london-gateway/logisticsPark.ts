/**
 * The logistics park behind the railway: its sheds where they stand on the map, the roads between them, the plots stripped for
 * building, the lorry yards and car parks. DHL and UPS are built as themselves after street view and satellite pictures; no
 * company's lettering is drawn.
 */
import { lcg } from '../../modules/backdropGeometry'
import { FACADE, footprintPoint, type Footprint, type MeshPainter, type Point } from '../../modules/meshPainter'
import type { ParkedCar } from '../../modules/parkedCars'
import { parkedTruckAt, type ParkedTruck } from '../../modules/parkedTrucks'
import { BARE_PLOTS, CAR_PARKS, DHL, OCEAN_BOULEVARD, PARK_HEADING, ROADS, ROUNDABOUTS, SHEDS, TRUCK_PARK, UPS, type Line, type Shed, type Side } from './mapData'
import { along, beside, between, inside, plotOf, ribbon, smooth } from './paint'

export interface Parked {
  trucks: ParkedTruck[]
  cars: ParkedCar[]
}

export const PLOT_Y = 0.12
const ROAD_Y = 0.17
const LINE_Y = 0.23
const TARMAC = '#66686a'
const ROAD = '#5d6063'

const WALLS = ['#d3d7d8', '#c4cacd', '#dcdcd6', '#b7c0c5', '#cdd3ce'] as const
const TRIMS = ['#5b6770', '#8b9499', '#4b5a66', '#737c80'] as const
const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** A part of a building: `a` along and `b` across from the middle of `f`, turned with it. */
const part = (f: Footprint, a: number, b: number, length: number, width: number): Footprint => {
  const [x, z] = footprintPoint(f, a, b)
  return { x, z, length, width, heading: f.heading }
}

/** Low double-pitched bays behind the parapet, with strips of roof lights across each, or rows of solar panels. */
function addRoof(p: MeshPainter, random: () => number, f: Footprint, eaves: number, wall: string, panels: boolean): void {
  const bays = Math.max(1, Math.round(f.width / 34))
  const bayM = f.width / bays
  const rise = bayM * 0.055
  for (let b = 0; b < bays; b++) {
    const bay = part(f, 0, -f.width / 2 + (b + 0.5) * bayM, f.length - 0.6, bayM - 0.2)
    p.roof(bay, eaves - 0.3, rise, pick(random, ['#b9c2c5', '#b2bbbe']), 0, wall)
    const strip = (a: number, long: number, from: number, to: number, side: number, colour: string) => {
      const corner = (da: number, k: number): Point => {
        const [x, z] = footprintPoint(bay, a + da, side * (bayM / 2) * k)
        return [x, eaves - 0.3 + rise * (1 - k) + 0.12, z]
      }
      const face = [corner(0, to), corner(long, to), corner(long, from), corner(0, from)]
      p.face(side > 0 ? face : face.reverse(), colour)
    }
    for (const side of [-1, 1]) {
      if (panels && (b + side) % 2 !== 0) for (let a = -f.length / 2 + 8; a < f.length / 2 - 26; a += 22) strip(a, 19, 0.25, 0.75, side, '#3d4652')
      else for (let a = -f.length / 2 + 9; a < f.length / 2 - 6; a += 15) strip(a, 1.6, 0.14, 0.86, side, '#e4eaec')
    }
  }
}

/** Dock doors with their hoods along one long side of `f` (-1 or 1 across), and lorries backed on to some of them. */
function addDocks(p: MeshPainter, random: () => number, trucks: ParkedTruck[], f: Footprint, side: number, share = 0.24): void {
  const face = side * (f.width / 2 + 0.1)
  for (let a = -f.length / 2 + 9; a < f.length / 2 - 9; a += 6) {
    p.walls(part(f, a, face, 3.1, 0.5), 1.1, 4.4, '#e9ebe8')
    p.walls(part(f, a, face, 4.2, 1.1), 4.4, 5.2, '#33383c')
    if (random() >= share) continue
    const [x, z] = footprintPoint(f, a, face + side * 9.4)
    const truck = parkedTruckAt(random, x, z)
    trucks.push({ ...truck, yaw: truck.yaw + f.heading + (side > 0 ? Math.PI : 0) })
  }
}

/** The building with the given side as a long side facing `across` 1: north, and west once turned a quarter. */
function facing(f: Footprint, side: Side): { f: Footprint; across: 1 | -1 } {
  if (side === 'north' || side === 'south') return { f, across: side === 'north' ? 1 : -1 }
  return { f: { ...f, length: f.width, width: f.length, heading: f.heading + Math.PI / 2 }, across: side === 'west' ? 1 : -1 }
}

function addShed(p: MeshPainter, random: () => number, trucks: ParkedTruck[], shed: Shed): void {
  const f: Footprint = { x: shed.x, z: shed.z, length: shed.length, width: shed.width, heading: PARK_HEADING }
  const wall = pick(random, WALLS)
  const top = shed.eavesM
  p.walls(f, -0.5, 2.2, '#7f8587')
  p.walls(f, 2.2, top * 0.62, wall, FACADE.cladding)
  p.walls(f, top * 0.62, top - 1.6, pick(random, WALLS), FACADE.cladding)
  p.walls(part(f, 0, 0, f.length + 0.3, f.width + 0.3), top - 1.6, top + 0.8, pick(random, TRIMS), FACADE.cladding)
  // the roof's ridges run along the longer side
  addRoof(p, random, f.width > f.length ? facing(f, 'west').f : f, top, wall, shed.panels ?? false)
  let office = true
  for (const [side, courtM] of Object.entries(shed.docks) as [Side, number][]) {
    const { f: turned, across } = facing(f, side)
    p.box(part(turned, 0, across * (turned.width / 2 + courtM / 2), turned.length + 8, courtM), -0.5, PLOT_Y, TARMAC)
    addDocks(p, random, trucks, turned, across)
    // the office stands at one end of the yard
    if (office) p.box(part(turned, turned.length / 2 + 0.5, across * (turned.width / 2 - 14), 7, 24), -0.5, Math.min(10.4, top - 2), '#9fb0ba', '#9da3a5', FACADE.windows)
    office = false
  }
}

/** DHL: grey bands, the southern half stepped up to a high-bay store, a yellow panel at its top corner. */
function addDhl(p: MeshPainter, random: () => number, trucks: ParkedTruck[]): void {
  const whole: Footprint = { x: DHL.x, z: DHL.z, length: DHL.length, width: DHL.lowWidth + DHL.tallWidth, heading: PARK_HEADING }
  const low = part(whole, 0, DHL.tallWidth / 2, DHL.length, DHL.lowWidth)
  const tall = part(whole, 0, -DHL.lowWidth / 2, DHL.length - 8, DHL.tallWidth)
  const band = (f: Footprint, y0: number, y1: number, colour: string) => p.walls(f, y0, y1, colour, FACADE.cladding)
  p.box(part(whole, 0, 0, whole.length + 26, whole.width + 26), -0.5, PLOT_Y, TARMAC)
  p.box(part(whole, -whole.length / 2 - 28, 6, 56, 150), -0.5, PLOT_Y, TARMAC)
  band(low, -0.5, 7, '#3c444c')
  band(low, 7, 15, '#a3a6a8')
  band(low, 15, DHL.lowM + 0.8, '#8d9092')
  addRoof(p, random, low, DHL.lowM, '#8d9092', true)
  const steps: [number, string][] = [[7, '#3c444c'], [14, '#8d8f92'], [21, '#9b9da0'], [28, '#abadaf'], [35, '#9d9fa2'], [DHL.tallM + 0.8, '#86888b']]
  let y = -0.5
  for (const [to, colour] of steps) {
    band(tall, y, to, colour)
    y = to
  }
  addRoof(p, random, tall, DHL.tallM, '#86888b', true)
  // paler cladding that climbs in steps from the foot of the west end
  const west = (across: number, width: number, y0: number, y1: number, colour: string, out: number) => p.walls(part(tall, tall.length / 2, across, out, width), y0, y1, colour)
  west(28, 30, 0, 7, '#c3c5c6', 0.5)
  west(8, 40, 0, 4.5, '#c3c5c6', 0.4)
  west(-DHL.tallWidth / 2 + 13, 17, DHL.tallM - 7, DHL.tallM - 2.5, '#f2bd13', 0.6)
  // the stair and lift house over the edge of the roof, the low offices on the road
  p.box(part(tall, tall.length / 2 - 5, DHL.tallWidth / 2 - 6, 9, 11), DHL.lowM, DHL.tallM + 4, '#94979a')
  p.box(part(whole, -80, -whole.width / 2 - 7, 92, 14), -0.5, 11, '#58616a', '#8f9599', FACADE.windows)
  addDocks(p, random, trucks, part(facing(whole, 'east').f, 0, 0, whole.width, DHL.length), -1, 0.4)
}

/** UPS: a long bar with two legs towards the road, doors all along them and trailers parked in rows. */
function addUps(p: MeshPainter, random: () => number, trucks: ParkedTruck[]): void {
  const site: Footprint = { x: UPS.x, z: UPS.z, length: 0, width: 0, heading: PARK_HEADING }
  const top = UPS.eavesM
  p.box(part(site, 0, 8, 336, 246), -0.5, PLOT_Y, TARMAC)
  /** One wing from a0 to a1 along and b0 to b1 across. */
  const wing = (a0: number, a1: number, b0: number, b1: number, panels: boolean) => {
    const f = part(site, (a0 + a1) / 2, (b0 + b1) / 2, a1 - a0, b1 - b0)
    p.walls(f, -0.5, 1, '#8b8f90')
    p.walls(f, 1, top - 2.4, '#d9dbd8', FACADE.cladding)
    p.walls(part(f, 0, 0, f.length + 0.3, f.width + 0.3), top - 2.4, top + 0.8, '#5d4b3c', FACADE.cladding)
    addRoof(p, random, f.width > f.length ? facing(f, 'west').f : f, top, '#d9dbd8', panels)
    return f
  }
  const bar = wing(-146, 155, 73.7, 103, false)
  wing(-146, 1.5, 21, 73.7, true)
  const legs = [wing(-44, 1.5, -92, 21, true), wing(-146, -102, -92, 21, false)]
  addDocks(p, random, trucks, part(bar, 75, 0, 150, bar.width), -1, 0.45)
  for (const leg of legs) for (const side of ['west', 'east'] as const) {
    const { f, across } = facing(leg, side)
    addDocks(p, random, trucks, f, across, 0.35)
  }
  for (const b of [40, -4, -48]) {
    for (let a = 38; a < 148; a += 4.2) {
      if (random() < 0.3) continue
      const truck = parkedTruckAt(random, ...footprintPoint(site, a, b))
      trucks.push({ ...truck, yaw: truck.yaw + PARK_HEADING })
    }
  }
}

function addRoads(p: MeshPainter): void {
  const { north, south, single } = OCEAN_BOULEVARD
  for (const { width, line } of ROADS) ribbon(p, smooth(line), width, ROAD_Y, ROAD)
  for (const line of [north, south]) ribbon(p, line, 8.4, ROAD_Y, ROAD)
  ribbon(p, single, 13, ROAD_Y, ROAD)
  // red lines along the kerbs: no stopping
  for (const [line, asides] of [[north, [-3.7]], [south, [3.7]], [single, [-6, 6]]] as const) {
    for (const aside of asides) ribbon(p, beside(line, aside), 0.2, LINE_Y, '#93504e')
  }
  const dash = (line: Line, step: number, colour = '#dfe0da') => {
    for (const { x, z, heading } of along(line, step, 30)) p.slab({ x, z, length: step / 3, width: 0.16, heading }, LINE_Y, colour)
  }
  for (const line of [north, south, single]) dash(line, 9)
  for (const { line } of ROADS.slice(0, 4)) dash(line, 12)
  for (const { x, z, radius } of ROUNDABOUTS) {
    const ring = (r: number): Line => Array.from({ length: 24 }, (_, i) => [x + r * Math.cos((i / 12) * Math.PI), z + r * Math.sin((i / 12) * Math.PI)] as const)
    plotOf(p, ring(radius), ROAD_Y + 0.02, ROAD)
    plotOf(p, ring(radius - 10), LINE_Y + 0.12, '#7f8a58')
  }
}

const LAMP_BLUE = '#33436f'

/** What lines Ocean Boulevard: blue lamp posts, the hedge and barrier between the carriageways, reeds and a silt fence. */
function addRoadside(p: MeshPainter): void {
  const random = lcg(83)
  const { north, single } = OCEAN_BOULEVARD
  const lamps = [...along(beside(single, 10), 46, 12), ...along(beside(north, -8), 46, 12)].filter((at) => at.x < 2500)
  for (const { x, z, heading } of lamps) {
    const post: Footprint = { x, z, length: 0.24, width: 0.24, heading }
    p.walls({ ...post, length: 0.5, width: 0.5 }, 0, 1.5, LAMP_BLUE)
    p.walls(post, 1.5, 10, LAMP_BLUE)
    p.box(part(post, 0, -1.3, 0.16, 2.8), 9.9, 10.05, LAMP_BLUE)
    p.box(part(post, 0, -2.9, 0.3, 0.9), 9.85, 10.05, '#aeb4ba')
  }
  // between the carriageways
  const median: Line = [[1766, 1049], [1862, 1050], [1938, 1052], [2013, 1053], [2090, 1061], [2210, 1081], [2300, 1094]]
  for (let i = 0; i + 1 < median.length; i++) {
    p.box(between(median[i]!, median[i + 1]!, 1.3), 0, 0.95, '#59683a', '#6b7a42')
    const rail = beside([median[i]!, median[i + 1]!], -1.1)
    p.box(between(rail[0]!, rail[1]!, 0.12), 0.45, 0.78, '#a6abad')
  }
  // reeds in the ditch south of the road, up to the black fence of the building plot
  const plot = BARE_PLOTS[0]!
  p.box(between([plot[0]![0], plot[0]![1] + 3], [plot[1]![0], plot[1]![1] + 3], 0.15), 0, 1, '#23282b')
  for (const aside of [-17, -19.5, -22, -25, -28]) {
    let last: { foot: Point; tip: Point } | null = null
    for (const { x, z } of along(beside(single, aside), 1.7, random())) {
      const [px, pz] = [x + (random() - 0.5) * 0.8, z + (random() - 0.5) * 1.8]
      if (inside(plot, px, pz - 4)) {
        last = null
        continue
      }
      const now: { foot: Point; tip: Point } = { foot: [px, -0.1, pz], tip: [px, 0.7 + random() * 1.5, pz + (random() - 0.5) * 0.7] }
      if (last) {
        const [a, b] = [last, now]
        const colour = pick(random, ['#74804a', '#808a52', '#99915d', '#6f7a45', '#8d8a58'])
        p.face([a.foot, b.foot, b.tip, a.tip], colour, undefined, [0.45, 0.45, 1, 1])
        p.face([b.foot, a.foot, a.tip, b.tip], colour, undefined, [0.45, 0.45, 1, 1])
      }
      last = now
    }
  }
}

const CAR_PAINTS = ['#d9dbdc', '#1f2225', '#7d8388', '#2f4f86', '#a02a2a', '#e8e8e4', '#3a3f44', '#5c6f7e', '#9aa0a5'] as const

function addCarParks(p: MeshPainter, random: () => number, cars: ParkedCar[]): void {
  for (const outline of CAR_PARKS) {
    plotOf(p, outline, PLOT_Y, TARMAC)
    const xs = outline.map(([x]) => x)
    const zs = outline.map(([, z]) => z)
    const middle: Footprint = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2, length: 0, width: 0, heading: PARK_HEADING }
    // pairs of rows nose to nose, an aisle of 6 m between the pairs
    for (let a = -110; a <= 110; a += 16) {
      for (const [row, yaw] of [[-2.6, Math.PI / 2], [2.6, -Math.PI / 2]] as const) {
        for (let b = -110; b <= 110; b += 2.6) {
          const [x, z] = footprintPoint(middle, a + row, b)
          if (random() < 0.4 || ![-3, 3].every((d) => inside(outline, x + d, z + d) && inside(outline, x + d, z - d))) continue
          cars.push({ x, z, yaw: yaw + PARK_HEADING, paint: pick(random, CAR_PAINTS) })
        }
      }
    }
  }
}

function addTruckPark(p: MeshPainter, random: () => number, trucks: ParkedTruck[]): void {
  plotOf(p, TRUCK_PARK, PLOT_Y, TARMAC)
  const middle: Footprint = { x: 2765, z: 977, length: 0, width: 0, heading: PARK_HEADING }
  for (const b of [-80, -45, -5, 30, 70]) {
    for (let a = -110; a <= 110; a += 4.4) {
      const [x, z] = footprintPoint(middle, a, b)
      if (random() < 0.45 || ![-10, 10].every((d) => inside(TRUCK_PARK, x, z + d))) continue
      const truck = parkedTruckAt(random, x, z)
      trucks.push({ ...truck, yaw: truck.yaw + PARK_HEADING })
    }
  }
}

export function addLogisticsPark(p: MeshPainter, random: () => number, parked: Parked): void {
  addRoads(p)
  addRoadside(p)
  addCarParks(p, random, parked.cars)
  addTruckPark(p, random, parked.trucks)
  for (const shed of SHEDS) addShed(p, random, parked.trucks, shed)
  addDhl(p, random, parked.trucks)
  addUps(p, random, parked.trucks)
}
