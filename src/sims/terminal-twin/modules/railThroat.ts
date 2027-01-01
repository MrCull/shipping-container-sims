/**
 * Where the tracks of the rail terminal run together into the one line to the outside (#564). Pure. [A] turnouts of the common
 * kind for yards, 1 in 9 with a 190 m curve: every other track leaves the trains' own on a curve, crosses over at 1 in 9 and curves
 * back beside it.
 */
import type { RailLayout } from '../engine'
import type { TrackLine } from './railTrack'

const RADIUS_M = 190
const SLOPE = 1 / 9
/** The curve's length along the track, and how far it takes a track aside (m). */
const CURVE_M = RADIUS_M * SLOPE
const CURVE_ASIDE_M = CURVE_M ** 2 / (2 * RADIUS_M)
const STEP_M = 3
/** From the last wagon to where the first track starts to turn: a locomotive and its stopping room (m). */
export const THROAT_AHEAD_M = 45

/** The track goes on this far past the train to the east, where trains come from (m). Under rail gantries the scenery's own line goes on from there. */
const TRACK_AWAY_M = 900
const GANTRY_TRACK_AWAY_M = 750

/** From where to where the tracks are drawn, on the engine's map (x). */
export function trackEnds({ trainX0, trainM, gantries }: Pick<RailLayout, 'trainX0' | 'trainM' | 'gantries'>): { x0: number; x1: number } {
  const x0 = trainX0 - 4
  if (!gantries) return { x0, x1: trainX0 + trainM + TRACK_AWAY_M }
  return { x0: gantries.tracksM === undefined ? x0 : Math.min(x0, gantries.x - gantries.tracksM), x1: trainX0 + trainM + GANTRY_TRACK_AWAY_M }
}

/** Length along the line of a branch that comes from `asideM` beside it (m). */
export const branchM = (asideM: number): number => 2 * CURVE_M + (asideM - 2 * CURVE_ASIDE_M) / SLOPE

/** How far from the line a branch from `asideM` stands `u` metres before the point where they are one. */
export function asideAt(asideM: number, u: number): number {
  const length = branchM(asideM)
  if (u <= 0) return 0
  if (u < CURVE_M) return u ** 2 / (2 * RADIUS_M)
  if (u > length) return asideM
  return u > length - CURVE_M ? asideM - (length - u) ** 2 / (2 * RADIUS_M) : CURVE_ASIDE_M + (u - CURVE_M) * SLOPE
}

export interface RailThroat {
  /** The trains' own track first, all the way out; the others end where they run into it. */
  lines: TrackLine[]
  /** Where the tracks begin to turn, and per branch where it has become one with the line (x). */
  startX: number
  joinX: number[]
}

/** The tracks from their buffer stops at `x0` to the edge of what is drawn at `x1`. */
export function railThroat(rail: Pick<RailLayout, 'trackZ' | 'tracksZ' | 'trainX0' | 'trainM'>, x0: number, x1: number): RailThroat {
  const { trackZ } = rail
  const startX = rail.trainX0 + rail.trainM + THROAT_AHEAD_M
  const joinX: number[] = []
  const branches = rail.tracksZ.slice(1).map((z): TrackLine => {
    const aside = z - trackZ
    const length = branchM(aside)
    joinX.push(startX + length)
    const steps = Math.ceil(length / STEP_M)
    return [[x0, z], ...Array.from({ length: steps + 1 }, (_, i): [number, number] => {
      const along = (length * i) / steps
      return [startX + along, trackZ + asideAt(aside, length - along)]
    })]
  })
  return { lines: [[[x0, trackZ], [x1, trackZ]], ...branches], startX, joinX }
}
