/**
 * The ground of a rail terminal with gantries (#602): the paving under the cranes and of the tractors' road, the ways in and out, the
 * marked and numbered stands, the gantries' rails and the line nobody crosses beside a train. Pure: flat pieces, in the scene's own
 * directions, for `landsideRenderer.ts` to paint.
 */
import { LANE_A_M, LANE_B_M, STAND_AT_M, STAND_TURN_DEG, trackPoint, trackYaw, yardPoint, type LandsideGraph, type RailLayout } from '../engine'
import { GANTRY_LEGS_Z } from './railGantryModel'
import { stencilNumber } from './truckPlaceSigns'

export interface TurnedPiece {
  kind: 'paving' | 'concrete' | 'line' | 'yellow' | 'steel'
  x: number
  z: number
  /** Along its own direction and across it (m). */
  w: number
  d: number
  yaw: number
}

const LINE_M = 0.15
/** Paving beside the middle of a lane, and past the ends of the road and the row (m). */
const HALF_LANE_M = 4.5
const PAST_M = 16
/** A box and its cassette, as marked (m). */
const STAND_BOX = { long: 13, wide: 3.3 }
const CLEAR_OF_TRAIN_M = 2.6
const NUMBER_M = 1.3

export function cassetteYardGround(g: LandsideGraph, rail: RailLayout): TurnedPiece[] {
  const yard = rail.gantries
  if (!yard || !g.track || g.yardEndX === null) return []
  const out: TurnedPiece[] = []
  const yaw = trackYaw(yard)
  const tg = yard.towardsGate
  /** A piece along the tracks: `x` along them, `inland` from the first. */
  const along = (kind: TurnedPiece['kind'], x0: number, x1: number, inland: number, d: number) => {
    out.push({ kind, ...trackPoint(yard, (x0 + x1) / 2, yard.z + inland), w: Math.abs(x1 - x0), d, yaw })
  }
  const last = rail.tracksZ[rail.tracksZ.length - 1] - rail.trackZ
  const [far, gate] = [Math.min(g.yardEndX - tg * PAST_M, rail.trainX0 - 12), Math.max(g.yardEndX - tg * PAST_M, rail.trainX0 + rail.trainM + 12)].sort((a, b) => tg * (a - b))
  const waysX = g.track.onX + tg * HALF_LANE_M
  const roadEnd = tg * Math.max(tg * gate, tg * waysX)
  along('paving', far, roadEnd, (LANE_A_M + GANTRY_LEGS_Z[0]) / 2 - HALF_LANE_M / 2, GANTRY_LEGS_Z[0] - LANE_A_M + HALF_LANE_M)
  along('concrete', far, roadEnd, (GANTRY_LEGS_Z[0] + last + 6) / 2, last + 6 - GANTRY_LEGS_Z[0])
  // the ways in and out bend from the truck road to the tracks
  for (const x of [g.track.offX, g.track.onX]) {
    const steps = 14
    const z0 = g.gate.roadOutZ
    const points = Array.from({ length: steps + 1 }, (_, i) => yardPoint(yard, x, z0 + ((yard.z + LANE_A_M - z0) * i) / steps))
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]]
      out.push({ kind: 'paving', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, w: Math.hypot(b.x - a.x, b.z - a.z) + 1.2, d: 2 * HALF_LANE_M, yaw: -Math.atan2(b.z - a.z, b.x - a.x) })
    }
  }
  // lane edges and the dashes between the two lanes
  along('line', far, roadEnd, LANE_A_M - 3.4, LINE_M)
  along('line', far, roadEnd, LANE_B_M + 3.4, LINE_M)
  for (let x = Math.min(far, waysX); x < Math.max(far, waysX) - 3; x += 9) along('line', x, x + 3, (LANE_A_M + GANTRY_LEGS_Z[0]) / 2 + 2, LINE_M)
  // rails for the gantries, in concrete
  for (const z of GANTRY_LEGS_Z) {
    along('concrete', far, roadEnd, z, 1.6)
    along('steel', far, roadEnd, z, 0.12)
  }
  // each wagon's number as the Trains page has it, and a mark where one wagon ends
  const wagons = Math.round(rail.trainM / rail.spec.pitchM)
  for (let i = 0; i <= wagons; i++) {
    const x = rail.trainX0 + i * rail.spec.pitchM
    out.push({ kind: 'yellow', ...trackPoint(yard, x, yard.z - CLEAR_OF_TRAIN_M - 0.55), w: LINE_M, d: 1.1, yaw })
    if (i < wagons) for (const p of stencilNumber(i + 1, NUMBER_M)) out.push({ kind: 'yellow', ...trackPoint(yard, x + rail.spec.pitchM / 2 - p.x, yard.z - CLEAR_OF_TRAIN_M - 1.15 - p.z), w: p.w, d: p.d, yaw })
  }
  along('yellow', rail.trainX0 - 6, rail.trainX0 + rail.trainM + 6, -CLEAR_OF_TRAIN_M, LINE_M)
  // stands, at 45 degrees: a frame of lines with its number on the side the tractors come from
  const turn = (tg * STAND_TURN_DEG * Math.PI) / 180
  for (const bay of g.track.bays) {
    const centre = trackPoint(yard, bay.x, yard.z + STAND_AT_M)
    const way = yaw + turn
    const at = (ahead: number, right: number) => ({ x: centre.x + Math.cos(way) * ahead + Math.sin(way) * right, z: centre.z - Math.sin(way) * ahead + Math.cos(way) * right })
    for (const s of [-1, 1]) {
      out.push({ kind: 'yellow', ...at(0, (s * STAND_BOX.wide) / 2), w: STAND_BOX.long, d: LINE_M, yaw: way })
      out.push({ kind: 'yellow', ...at((s * STAND_BOX.long) / 2, 0), w: LINE_M, d: STAND_BOX.wide, yaw: way })
    }
    for (const p of stencilNumber(bay.index + 1, NUMBER_M)) out.push({ kind: 'yellow', ...at(-STAND_BOX.long / 2 - 1.3 - p.z, -p.x), w: p.d, d: p.w, yaw: way })
  }
  return out
}
