/**
 * How long a study will take, before it starts (#685). A run costs more per move the more there is in the terminal: about
 * moves to the power 1.5, held against runs of 80 to 4,500 moves, and was within a factor of two for every run of more than a second. So it is
 * always said as a range, and a closer one once this computer has done a study of the same terminal.
 */
import type { ScenarioConfig } from '../scenario/types'
import { MAX_REPLAYS } from './cranes'
import { LEAST_WORK } from './forecast/simulate'
import type { SplitGroup } from './forecast/types'
import { boxMoves } from './progress'

/** Seconds per unit of work where nothing was measured. */
export const DEFAULT_PACE = 1e-3
/** How far the truth may lie from the estimate: unmeasured, and measured on this terminal. */
const SPREAD = { guess: [0.5, 2], measured: [0.8, 1.3] } as const

export const runWork = (moves: number): number => moves ** 1.5

/** Boxes a quay crane handles in an hour, to guess when the last ship is done. */
const MOVES_PER_CRANE_HOUR = 25
function lengthS(s: ScenarioConfig): number {
  const done = s.vessels.map((v) => v.arrivalS + (boxMoves({ ...s, vessels: [v] }) * 3600) / (MOVES_PER_CRANE_HOUR * Math.max(1, v.maxSts)))
  return Math.max(1, Math.min(s.endConditions.simDurationS ?? Infinity, Math.max(...done)))
}
/** The plan as it is, the other splits, and the one with a bay that changes cranes. */
export const craneRuns = (transfer: boolean): number => 1 + MAX_REPLAYS + (transfer ? 1 : 0)
/** One whole run; the others start when the ship gets its cranes. */
export function craneWork(s: ScenarioConfig, vesselId: string, transfer: boolean): number {
  const arrivalS = s.vessels.find((v) => v.id === vesselId)?.arrivalS ?? 0
  return runWork(boxMoves(s)) * (1 + (craneRuns(transfer) - 1) * (1 - Math.min(1, arrivalS / lengthS(s))))
}

/** Once from the start to the horizon, and twice from the stop to the horizon. */
export function outageWork(s: ScenarioConfig, atS: number, horizonS: number): number {
  const end = lengthS(s)
  const part = (t: number): number => Math.min(1, t / end)
  return runWork(boxMoves(s)) * (3 * part(horizonS) - 2 * part(atS))
}

const AVERAGE_DAY = (1 + LEAST_WORK) / 2
export const forecastWork = (s: ScenarioConfig, days: Record<SplitGroup, number>): number => (days.fit + days.calibration + days.test) * runWork(AVERAGE_DAY * boxMoves(s))

/** Seconds per unit of work, as measured on this computer; `same` = on the same terminal. */
export interface Pace {
  perWork: number
  same: boolean
}
export interface Duration {
  lowS: number
  highS: number
  likelyS: number
}
export function durationOf(work: number, pace: Pace | null): Duration {
  const likelyS = work * (pace?.perWork ?? DEFAULT_PACE)
  const [low, high] = pace?.same ? SPREAD.measured : SPREAD.guess
  return { lowS: likelyS * low, highS: likelyS * high, likelyS }
}

/** From this share on, only the pace of the study itself counts. */
const TRUST_SHARE = 0.1
/** Time left (s): the first estimate at the start, more and more the measured pace as the work gets done. */
export function timeLeft(likelyS: number, share: number, elapsedS: number): number {
  if (share <= 0) return Math.max(0, likelyS - elapsedS)
  const measured = elapsedS / share
  const trust = Math.min(1, share / TRUST_SHARE)
  return Math.max(0, trust * measured + (1 - trust) * Math.max(likelyS, elapsedS) - elapsedS)
}

/** Days to start with: fewer where the usual number would take this long. */
const LONG_STUDY_S = 30 * 60
export const isLong = (d: Duration): boolean => d.likelyS > LONG_STUDY_S
export const USUAL_DAYS: Record<SplitGroup, number> = { fit: 5, calibration: 20, test: 10 }
/** Enough to see whether forecasts come early or late; too few for a range. */
export const FEW_DAYS: Record<SplitGroup, number> = { fit: 2, calibration: 0, test: 4 }
export const startDays = (s: ScenarioConfig, pace: Pace | null): Record<SplitGroup, number> => (isLong(durationOf(forecastWork(s, USUAL_DAYS), pace)) ? FEW_DAYS : USUAL_DAYS)
