/**
 * The ground of the handover area (#577): the road of the land-side shuttle carriers with its two lanes, the way onto each
 * truck place and landside pad, the carriers' parking bays and a stop line in front of every truck place. Pure: flat
 * pieces for the scene to paint. The trucks' side of the area is drawn with the other truck roads (`landsideRenderer.ts`).
 */
import { TRACK_CLEAR_M, type LandCarrierGraph, type RailLayout } from '../engine'
import { SHC } from './equipmentDims'
import { stencilNumber } from './truckPlaceSigns'

export interface GroundPiece {
  kind: 'paving' | 'apron' | 'line' | 'warning'
  x: number
  z: number
  /** Metres along X and along Z. */
  w: number
  d: number
}

/** Paving beside a carrier's centre line (m): half the machine over its walkways and room to steer. */
const HALF_LANE_M = SHC.width / 2 + 1.4
const LINE_M = 0.15
const DASH_M = 3
const DASH_GAP_M = 5
/** Half a trailer place (m): where the carrier's way ends. */
const HALF_BOX_M = 6.8

/** Half a marked place of the row, and the way in and out beyond its ends (m). */
const HALF_ROW_BOX_M = 6.6
const ROW_WAY_M = 18
/** From the middle of the track to the yellow line beside it (m): half a wagon and an arm's length. */
const CLEAR_OF_TRAIN_M = 2.6
/** Height of the number painted beside each wagon, and from the yellow line to its middle (m). */
const WAGON_NUMBER_M = 1.4
const WAGON_NUMBER_IN_M = 1.15

/** The row beside the track, the reach stackers' lane and the tracks: one pad of pale concrete from `fromZ` on, as at the real rail terminal, every place marked. */
export function railGround(rail: RailLayout, fromZ: number): GroundPiece[] {
  const out: GroundPiece[] = []
  const add = (kind: GroundPiece['kind'], x: number, z: number, w: number, d: number) => out.push({ kind, x, z, w, d })
  const row = rail.rowOf.flat()
  const [a, b] = [Math.min(row[0].x - ROW_WAY_M, rail.trainX0 - 8), Math.max(row[row.length - 1].x + ROW_WAY_M, rail.trainX0 + rail.trainM + 30)]
  const padS = rail.tracksZ[rail.tracksZ.length - 1] + TRACK_CLEAR_M
  add('apron', (a + b) / 2, (fromZ + padS) / 2, b - a, padS - fromZ)
  // nobody on foot comes nearer to a train than this line
  add('warning', (a + b) / 2, rail.trackZ - CLEAR_OF_TRAIN_M, b - a, LINE_M)
  // each wagon's number as the Trains page has it, read from the stackers' lane, and a mark where one wagon ends
  const wagons = Math.round(rail.trainM / rail.spec.pitchM)
  const lineZ = rail.trackZ - CLEAR_OF_TRAIN_M
  for (let i = 0; i <= wagons; i++) {
    const x = rail.trainX0 + i * rail.spec.pitchM
    add('warning', x, lineZ - 0.55, LINE_M, 1.1)
    if (i < wagons) for (const b of stencilNumber(i + 1, WAGON_NUMBER_M)) add('warning', x + rail.spec.pitchM / 2 - b.x, lineZ - WAGON_NUMBER_IN_M - b.z, b.w, b.d)
  }
  // the bays of the tractors are drawn with their lane (`landsideRenderer.ts`)
  for (const p of rail.rowIsVehicles ? [] : row) {
    for (const s of [-1, 1]) {
      add('line', p.x + s * HALF_ROW_BOX_M, p.z, LINE_M, 3.4)
      add('line', p.x, p.z + s * 1.7, 2 * HALF_ROW_BOX_M, LINE_M)
    }
  }
  return out
}

export function handoverGround(graph: LandCarrierGraph, rail: RailLayout | null = null): GroundPiece[] {
  const { westboundZ, eastboundZ, x0, x1 } = graph.road
  const out: GroundPiece[] = []
  const add = (kind: GroundPiece['kind'], x: number, z: number, w: number, d: number) => out.push({ kind, x, z, w, d })
  const [north, south] = [westboundZ - HALF_LANE_M, eastboundZ + HALF_LANE_M]
  const [west, east] = [x0 - 10, x1 + 10]
  add('paving', (west + east) / 2, (north + south) / 2, east - west, south - north)
  // the ways onto the places and the parking bays: one paved area as wide as the row
  const side = (xs: number[], toZ: number) => {
    const [a, b] = [Math.min(...xs) - HALF_LANE_M, Math.max(...xs) + HALF_LANE_M]
    add('paving', (a + b) / 2, (south + toZ) / 2, b - a, toZ - south)
  }
  const placeZ = graph.places[0].z
  const parking = Object.values(graph.parkingNode).map((id) => graph.nodes[id])
  side(graph.places.map((p) => p.x), placeZ + HALF_BOX_M)
  side(parking.map((p) => p.x), parking[0].z + SHC.length / 2 + 1)
  if (rail) out.push(...railGround(rail, south))
  add('line', (west + east) / 2, north, east - west, LINE_M)
  for (let x = west + DASH_M / 2; x < east; x += DASH_M + DASH_GAP_M) add('line', x, (westboundZ + eastboundZ) / 2, DASH_M, LINE_M)
  // where the drivers' ground begins: nobody walks past this line
  const placesX = graph.places.map((p) => p.x)
  add('warning', (Math.min(...placesX) + Math.max(...placesX)) / 2, placeZ - HALF_BOX_M - 1.4, Math.max(...placesX) - Math.min(...placesX) + 6, 0.35)
  for (const p of parking) {
    const [w, d] = [SHC.width + 0.8, SHC.length + 1]
    for (const side of [-1, 1]) {
      add('line', p.x + (side * w) / 2, p.z, LINE_M, d)
      add('line', p.x, p.z + (side * d) / 2, w, LINE_M)
    }
  }
  return out
}
