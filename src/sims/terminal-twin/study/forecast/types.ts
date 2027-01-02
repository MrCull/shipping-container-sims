/**
 * What is kept of a forecast of a ship's finish and of what came of it (#665). Forecast and outcome stay apart: a row holds
 * only what was known at its moment. All times are seconds from the start of their shift.
 */

/** What the outcomes are: this simulator's own, made-up data, or what a terminal recorded. Never mixed in one study. */
export type Basis = 'simulated' | 'synthetic' | 'observed'
/** When the ship got its cranes, or one hour after that. */
export type Checkpoint = 'initial' | 'refresh'
/** Shifts to learn handling rates from, shifts to learn the errors from, and shifts to be judged on. */
export type SplitGroup = 'fit' | 'calibration' | 'test'
export const SPLIT_GROUPS: readonly SplitGroup[] = ['fit', 'calibration', 'test']
export const CHECKPOINTS: readonly Checkpoint[] = ['initial', 'refresh']

export interface ShiftMeta {
  id: string
  group: SplitGroup
  /** Shifts with the same value are one day: the digest of the demand (a rerun with another seed or policy is no other day), or in a file the date. */
  day: string
  workload: string
  layout: string
  /** Simulated shifts only. */
  seed?: number
  configDigest?: string
  /** Start of the shift, ms since 1970, where it is a real moment. */
  originMs?: number
}

export interface ForecastRow {
  shift: string
  call: string
  checkpoint: Checkpoint
  atS: number
  /** When the last required package of the ship ends. */
  finishS: number
  /** Cranes on the ship, and box moves still to do: both boxes of a twin, planned empties once, hatch covers none. */
  cranes: number
  remainingMoves: number
  revision: number
  predictor: string
  /** Events of the run so far: the order within one second. */
  events?: number
}

export type SkipReason = 'completed-before' | 'stopped-before' | 'no-plan' | 'no-observed-state'

export interface SkippedForecast {
  shift: string
  call: string
  checkpoint: Checkpoint
  reason: SkipReason
}

export interface ForecastOutcome {
  shift: string
  call: string
  /** End of the last required package; null = known to be unfinished when the record stops. */
  finishS: number | null
}

export interface ForecastData {
  study: string
  basis: Basis
  engineVersion: string
  shifts: ShiftMeta[]
  forecasts: ForecastRow[]
  skipped: SkippedForecast[]
  outcomes: ForecastOutcome[]
  /** Made-up days whose run broke a rule: their ships are left out. Absent when there are none. */
  failed?: { shift: string; why: string }[]
}
