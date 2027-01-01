/**
 * Down the coast from the port: Coryton's point, Canvey Island behind its sea wall and the towns on the downs beyond. The houses
 * are 3 to 14 km from the terminal, so a terrace of them is one gabled block. Places from the
 * map (`coastData.ts`); [A] the houses themselves, seeded.
 */
import type * as THREE from 'three'
import { lcg } from '../../modules/backdropGeometry'
import { FACADE, footprintPoint, MeshPainter, type Footprint, type Point } from '../../modules/meshPainter'
import { CANVEY, CANVEY_SHEDS, COAST_JETTIES, COAST_TANKS, CORYTON_POINT, TOWN, TWO_TREE } from './coastData'
import { addDeck, addTank } from './eastSide'
import { drawnLandHeight } from './landscape'
import type { Line, Spot } from './mapData'
import { beside, distanceTo, inside, plotOf } from './paint'

const MUD = '#71695a'
/** Just above the river, which is at -2.5. */
const MUD_Y = -2.35

/** A strip between two lines beside a closed outline, from `a` metres inside it at height `ay` to `b` metres inside at `by`. */
function rim(p: MeshPainter, outline: Line, [a, ay]: Spot, [b, by]: Spot, colour: string): void {
  const closed = [...outline, ...outline.slice(0, 3)]
  const at = (line: Spot[], y: number) => line.map(([x, z]): Point => [x, y, z])
  const outer = at(beside(closed, a), ay)
  const inner = at(beside(closed, b), by)
  // from the second corner round to it again: there the line knows both its neighbours
  for (let i = 1; i <= outline.length; i++) p.face([outer[i + 1]!, inner[i + 1]!, inner[i]!, outer[i]!], colour)
}

/** The flat ground of the islands and the point, for the ground material. */
export function addCoastGround(p: MeshPainter): void {
  for (const [outline, colour] of [[CORYTON_POINT, '#7f8560'], [CANVEY, '#7b8260'], [TWO_TREE, '#77805a']] as const) {
    plotOf(p, outline, 0, colour)
    rim(p, outline, [-55, MUD_Y], [0, MUD_Y], MUD)
    rim(p, outline, [-4, -4], [2, 0], MUD)
  }
  // Canvey lies as low as the river: a sea wall with a grass back runs all the way round
  rim(p, CANVEY, [0, MUD_Y], [9, 3.2], '#a19d90')
  rim(p, CANVEY, [9, 3.2], [20, 0], '#7d8a58')
}

const WALLS = ['#b9a48c', '#a98670', '#cdc3b2', '#9c7461', '#d6d0c4'] as const
const ROOFS = ['#7a6257', '#726c67', '#80685b', '#64615f', '#8a7668'] as const
/** Canvey's outline, closed. */
const CANVEY_ROUND: Line = [...CANVEY, CANVEY[0]!]
/** Streets this far apart (m), each drawn as one row of houses. */
const STREET_M = 62.5

function addTown(painterAt: (onCanvey: boolean) => MeshPainter): void {
  const random = lcg(97)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const { cellM } = TOWN
  TOWN.rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '.') continue
      const cell: Footprint = { x: TOWN.x - (i + 0.5) * cellM, z: TOWN.z - (j + 0.5) * cellM, length: 0, width: 0, heading: ((row.charCodeAt(i) - 97) * Math.PI) / 18 }
      for (let b = -1.5; b <= 1.5; b++) {
        for (const a of [-1, 0, 1]) {
          const length = 34 + random() * 32
          const [x, z] = footprintPoint(cell, (a * cellM) / 3 + (random() - 0.5) * 16, b * STREET_M + (random() - 0.5) * 8)
          const f: Footprint = { x, z, length, width: 10 + random() * 4, heading: cell.heading }
          // the downs are twice as far off: fewer houses will do
          const spots = [0, -0.5, 0.5].map((k) => footprintPoint(f, k * length, 0))
          const onCanvey = spots.every(([sx, sz]) => inside(CANVEY, sx, sz))
          // the sea wall and its back are 20 m wide
          if (spots.some(([sx, sz]) => distanceTo(CANVEY_ROUND, sx, sz) < 28)) continue
          if (!onCanvey && random() < 0.55) continue
          const grounds = spots.map(([sx, sz]) => (onCanvey ? 0 : drawnLandHeight(sx, sz)))
          const ground = grounds[0]!
          // neither in the creeks nor on a big shed
          if (Math.min(...grounds) < -0.5 || CANVEY_SHEDS.some(([sx, sz, l, w]) => Math.hypot(sx - x, sz - z) < (Math.hypot(l, w) + length) / 2)) continue
          const p = painterAt(onCanvey)
          const eaves = ground + (random() < 0.35 ? 3.2 : 5.6)
          const wall = pick(WALLS)
          p.walls(f, Math.min(...grounds) - 1.5, eaves, wall, FACADE.windows)
          p.roof(f, eaves, 3 + random(), pick(ROOFS), 0, wall)
        }
      }
    }
  })
}

/** Canvey and the point as one mesh, the towns on the downs as another: each is drawn only when it is in view. */
export function coastGeometry(): { canvey: THREE.BufferGeometry; downs: THREE.BufferGeometry } {
  const canvey = new MeshPainter()
  const downs = new MeshPainter()
  const random = lcg(89)
  addTown((onCanvey) => (onCanvey ? canvey : downs))
  for (const [x, z, length, width, degrees, height] of CANVEY_SHEDS) canvey.box({ x, z, length, width, heading: (degrees * Math.PI) / 180 }, -0.5, height, random() < 0.5 ? '#c3c8c8' : '#a9b3b8', '#b4babb', FACADE.cladding)
  for (const tank of COAST_TANKS) addTank(canvey, random, tank, tank[2] > 12 ? 12 : 8)
  for (const line of COAST_JETTIES) addDeck(canvey, line, 6, 60)
  return { canvey: canvey.build(), downs: downs.build() }
}
