/** The shape of the road where the trucks' way out crosses the track (#600): it rises to the top of the rails, and lifts the trucks. Pure; drawn by `levelCrossing.ts`. */
import { RAIL_TOP_M } from '../engine'

export interface LevelCrossing {
  /** The middle of the first and the last lane that cross, and the track (m). */
  x0: number
  x1: number
  trackZ: number
}

/** Half the length of the rubber panels along the road, and from there down to the road (m). */
export const PANEL_HALF_M = 1.7
export const RAMP_M = 13
/** From the middle of the outer lanes to the edge of the road (m). */
export const EDGE_M = 3
/** The road's surface, and the top of the panels, just under the rails (m). */
export const ROAD_Y = 0.062
export const PANEL_Y = RAIL_TOP_M - 0.008

/** How much higher than the ground a wheel stands at `z`, on a lane that crosses (m). */
export function crossingRiseM(crossing: LevelCrossing | null, x: number, z: number): number {
  if (!crossing || x < crossing.x0 - EDGE_M || x > crossing.x1 + EDGE_M) return 0
  const away = Math.abs(z - crossing.trackZ) - PANEL_HALF_M
  return away >= RAMP_M ? 0 : (PANEL_Y - ROAD_Y) * (away <= 0 ? 1 : 1 - away / RAMP_M)
}
