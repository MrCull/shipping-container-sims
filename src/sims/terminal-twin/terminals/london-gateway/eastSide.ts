/**
 * East of the yard: the tanks of Shell Haven and Coryton, the power station, the old pipe rack beside Ocean Boulevard and the
 * two jetties. Places from the map (`mapData.ts`), the look of them from street view and satellite pictures, [E] most heights.
 */
import { lcg } from '../../modules/backdropGeometry'
import { FACADE, footprintPoint, type Footprint, type MeshPainter, type Point } from '../../modules/meshPainter'
import { CHIMNEY_M, CHIMNEYS, CONDENSER, CORYTON, OLD_JETTY, TANKS, type Line } from './mapData'
import { along, between } from './paint'

/** An upright cylinder: on a tank a shallow cone and, on those near the port, a wind girder and a stair up the shell. */
function addTank(p: MeshPainter, x: number, z: number, radius: number, height: number, colour: string, near: boolean): void {
  const sides = near ? 28 : 14
  const at = (i: number, r: number, y: number): Point => [x + r * Math.cos((i / sides) * 2 * Math.PI), y, z - r * Math.sin((i / sides) * 2 * Math.PI)]
  for (let i = 0; i < sides; i++) {
    p.face([at(i, radius, -0.5), at(i + 1, radius, -0.5), at(i + 1, radius, height), at(i, radius, height)], colour)
    if (near) p.face([at(i, radius + 0.35, height - 0.5), at(i + 1, radius + 0.35, height - 0.5), at(i + 1, radius + 0.35, height), at(i, radius + 0.35, height)], '#b9bcb8')
    const rim = near ? radius + 0.35 : radius
    p.face([at(i, rim, height), at(i + 1, rim, height), [x, height + radius * 0.09, z]], '#d5d6d1')
  }
  for (let i = 0; near && i < 10; i++) {
    const [a, b] = [at(i, radius + 0.9, 0.4 + ((height - 1) * i) / 10), at(i + 1, radius + 0.9, 0.4 + ((height - 1) * (i + 1)) / 10)]
    p.face([a, b, [b[0], b[1] + 1, b[2]], [a[0], a[1] + 1, a[2]]], '#7d8488')
  }
}

function addTanks(p: MeshPainter): void {
  const random = lcg(31)
  for (const [x, z, radius] of TANKS) {
    const height = radius >= 20 ? 17 : radius >= 12 ? 14 : 9
    addTank(p, x, z, radius, height * (0.92 + 0.16 * random()), random() < 0.75 ? '#e8e8e3' : '#d3cfc0', x > 0)
  }
  // the low bank round the four big tanks nearest the yard
  const bank: Footprint = { x: 318, z: 718, length: 122, width: 122, heading: -0.17 }
  for (const [a, b, length, width] of [[0, -60, 122, 3], [0, 60, 122, 3], [-60, 0, 3, 122], [60, 0, 3, 122]] as const) {
    const [x, z] = footprintPoint(bank, a, b)
    p.box({ x, z, length, width, heading: bank.heading }, -0.5, 1.6, '#7c7f5c', '#7f8a5b')
  }
}

function addPowerStation(p: MeshPainter): void {
  const c = CONDENSER
  const heading = (c.degrees * Math.PI) / 180
  const f: Footprint = { x: c.x, z: c.z, length: c.length, width: c.width, heading }
  const at = (a: number, b: number, length: number, width: number): Footprint => {
    const [x, z] = footprintPoint(f, a, b)
    return { x, z, length, width, heading }
  }
  // the condenser: columns, the fan deck, and the ribbed wind wall above it
  for (let a = -c.length / 2 + 2; a <= c.length / 2 - 2; a += (c.length - 4) / 6) for (const b of [-c.width / 2 + 2, 0, c.width / 2 - 2]) p.walls(at(a, b, 1.6, 1.6), -0.5, c.legsM, '#6d757a')
  p.box(f, c.legsM - 1.5, c.legsM, '#59626a')
  p.walls(f, c.legsM, c.topM, '#8b9498')
  for (let a = -c.length / 2; a <= c.length / 2; a += c.length / 12) p.walls(at(a, 0, 0.8, c.width + 0.8), c.legsM, c.topM, '#6b757b')
  for (let i = 0; i < 6; i++) p.roof(at(-c.length / 2 + (i + 0.5) * (c.length / 6), 0, c.length / 6 - 1, c.width), c.topM - 4, 3.5, '#70797e', 0)
  for (const [x, z, length, width, degrees, height] of CORYTON) p.box({ x, z, length, width, heading: (degrees * Math.PI) / 180 }, -0.5, height, height > 15 ? '#9aa3a7' : '#c3c8c8', '#a9b0b2', FACADE.cladding)
  for (const [x, z] of CHIMNEYS) {
    const ring = (i: number, y: number): Point => [x + 3 * Math.cos((i / 10) * 2 * Math.PI), y, z - 3 * Math.sin((i / 10) * 2 * Math.PI)]
    for (let i = 0; i < 10; i++) p.face([ring(i, 0), ring(i + 1, 0), ring(i + 1, CHIMNEY_M), ring(i, CHIMNEY_M)], '#6f7c86')
  }
}

const RUST = ['#6b4a38', '#7a5743', '#5a4334'] as const

/** The disused pipe rack that starts beside the bend of Ocean Boulevard: rusty frames, a few pipes, one lifted over the end. */
function addPipeRack(p: MeshPainter): void {
  const line: Line = [[720, 867], [432, 809]]
  const f = between(line[0]!, line[1]!, 5)
  const beam = (a: number, b: number, length: number, width: number, y0: number, y1: number, colour: string) => {
    const [x, z] = footprintPoint(f, a, b)
    p.box({ x, z, length, width, heading: f.heading }, y0, y1, colour)
  }
  let i = 0
  for (let a = -f.length / 2; a <= f.length / 2; a += 9, i++) {
    for (const b of [-2.3, 2.3]) beam(a, b, 0.3, 0.3, -0.5, 6, RUST[i % 3]!)
    for (const y of [3.4, 5.4]) beam(a, 0, 0.25, 5.2, y, y + 0.3, RUST[(i + 1) % 3]!)
  }
  for (const [b, y, size, colour] of [[-1.9, 5.7, 0.5, RUST[0]], [-0.7, 5.7, 0.35, '#8b8176'], [0.6, 5.7, 0.6, RUST[1]], [1.8, 3.7, 0.4, RUST[2]], [0.4, 3.7, 0.3, '#8b8176']] as const) beam(0, b, f.length, size, y, y + size, colour)
  for (const b of [-2.3, 2.3]) beam(0, b, f.length, 0.2, 4.4, 4.6, RUST[2])
  // the fat pipe that rises over the near end and turns down
  beam(-f.length / 2 + 14, 0, 40, 0.8, 7.2, 8, RUST[1])
  beam(-f.length / 2 - 6, 0, 0.8, 0.8, 4.5, 8, RUST[1])
}

/** The oil jetty: x of the trestle, the loading platform and the mooring points, in line with the quay ([P] measured). */
const JETTY = { trestleX: -228, shoreZ: 46, platform: { x0: -272, x1: -227, z0: 0, z1: 15 }, mooringX: [-119.5, -168, -196, -302, -334, -364, -392] }
const JETTY_DECK_Y = 1.2
const CONCRETE = '#a3a197'
const pile = (p: MeshPainter, x: number, z: number) => p.box({ x, z, length: 0.9, width: 0.9, heading: 0 }, -6, JETTY_DECK_Y - 0.8, '#5d5a50')

function addOilJetty(p: MeshPainter): void {
  const steel = '#7b858c'
  const box = (x: number, z: number, length: number, width: number, y0: number, y1: number, side: string, top = side) => p.box({ x, z, length, width, heading: 0 }, y0, y1, side, top)
  const { trestleX, shoreZ, platform } = JETTY
  const midZ = (platform.z1 + shoreZ) / 2
  const runM = shoreZ - platform.z1
  // the trestle: a road, and pipes on a rack beside it
  box(trestleX, midZ, 5, runM, JETTY_DECK_Y - 0.8, JETTY_DECK_Y, CONCRETE)
  for (let z = platform.z1 + 6; z < shoreZ; z += 12) for (const dx of [-5, 2]) pile(p, trestleX + dx, z)
  for (let i = 0; i < 6; i++) box(trestleX - 3.4 - i * 0.75, midZ, 0.45, runM, JETTY_DECK_Y - 0.2, JETTY_DECK_Y + 0.25, i % 3 === 0 ? '#c9ccc9' : steel)
  for (const dx of [-2.4, 2.4]) box(trestleX + dx, midZ, 0.08, runM, JETTY_DECK_Y + 1, JETTY_DECK_Y + 1.08, '#d8b23a')
  // the loading platform with its arms, a hut and a fire tower
  const px = (platform.x0 + platform.x1) / 2
  box(px, 7.5, platform.x1 - platform.x0, 15, JETTY_DECK_Y - 1.2, JETTY_DECK_Y, CONCRETE, '#b0aea4')
  for (let x = platform.x0 + 3; x < platform.x1; x += 7.5) for (const z of [2, 7.5, 13]) pile(p, x, z)
  for (let i = 0; i < 4; i++) {
    const x = px - 9 + i * 6
    box(x, 4, 0.8, 0.8, JETTY_DECK_Y, JETTY_DECK_Y + 11, '#d9dcd9')
    box(x, 0.6, 0.45, 7, JETTY_DECK_Y + 10.4, JETTY_DECK_Y + 10.9, '#d9dcd9')
    box(x, -2.6, 0.4, 0.4, JETTY_DECK_Y + 4, JETTY_DECK_Y + 10.6, '#c23b2e')
  }
  box(px + 16, 10, 6, 4, JETTY_DECK_Y, JETTY_DECK_Y + 3, '#e4e2d8', '#8d9499')
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) box(px - 18 + dx, 9 + dz, 0.25, 0.25, JETTY_DECK_Y, JETTY_DECK_Y + 16, '#b7302a')
  for (let y = 4; y <= 16; y += 4) box(px - 18, 9, 2.6, 2.6, JETTY_DECK_Y + y - 0.15, JETTY_DECK_Y + y, '#b7302a')
  // mooring points, joined by a catwalk
  for (const x of JETTY.mooringX) {
    box(x, 9, 7, 7, JETTY_DECK_Y - 1.6, JETTY_DECK_Y, CONCRETE)
    for (const [dx, dz] of [[-2.5, -2.5], [2.5, -2.5], [2.5, 2.5], [-2.5, 2.5]] as const) pile(p, x + dx, 9 + dz)
    box(x, 8, 0.8, 0.8, JETTY_DECK_Y, JETTY_DECK_Y + 0.9, '#2f3438')
  }
  const westX = JETTY.mooringX[0]!
  const eastX = JETTY.mooringX[JETTY.mooringX.length - 1]!
  for (const [a, b] of [[eastX, platform.x0], [platform.x1, westX]] as const) {
    box((a + b) / 2, 11, b - a, 1.2, JETTY_DECK_Y - 0.4, JETTY_DECK_Y, steel)
    for (const dz of [-0.55, 0.55]) box((a + b) / 2, 11 + dz, b - a, 0.07, JETTY_DECK_Y + 1, JETTY_DECK_Y + 1.07, '#d8b23a')
  }
}

/** The jetty east of it, out of use: a bent concrete deck on piles, the way to it and a walkway to its mooring points. */
function addOldJetty(p: MeshPainter): void {
  for (const [line, width, spacing] of [[OLD_JETTY.deck, 13, 14], [OLD_JETTY.approach, 6, 16], [OLD_JETTY.walkway, 1.6, 22]] as const) {
    for (let i = 0; i + 1 < line.length; i++) {
      // long enough to meet the next one in the bend
      const deck = between(line[i]!, line[i + 1]!, width)
      p.box({ ...deck, length: deck.length + width * 0.3 }, JETTY_DECK_Y - 0.9, JETTY_DECK_Y, '#8b877a', '#9b978a')
    }
    for (const { x, z, heading } of along(line, spacing, 3)) {
      for (const side of width > 3 ? [-1, 1] : [0]) pile(p, ...footprintPoint({ x, z, length: 0, width: 0, heading }, 0, side * (width / 2 - 1)))
    }
  }
}

export function addEastSide(p: MeshPainter): void {
  addTanks(p)
  addPowerStation(p)
  addPipeRack(p)
  addOilJetty(p)
  addOldJetty(p)
}
