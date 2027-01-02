/**
 * How good the forecasts were (#665). Three groups of shifts, used in this order and never mixed: handling rates are learned
 * from the first, the spread of the errors from the second, and the third is judged once. Pure: rows and outcomes in, a
 * report out. Errors are outcome − forecast: above 0 = the ship finished later than forecast.
 */
import { StudyError, mean, quantile } from '../common'
import { CHECKPOINTS, SPLIT_GROUPS, type Basis, type Checkpoint, type ForecastData, type ForecastRow, type ShiftMeta, type SkipReason, type SplitGroup } from './types'

/** The 80 % range: from the 10 % to the 90 % point of the earlier errors. */
export const RANGE_QUANTILES = [0.1, 0.9] as const
/** No range from fewer different days than this. */
export const MIN_CALIBRATION_DAYS = 20
/** Each second outside the range costs this many (2 / 0.2 for an 80 % range). */
const MISS_PENALTY = 10
/** Ends of the range count as inside it; this is rounding, not tolerance. */
const EPS_S = 1e-6

/** `plan`: the crane plan (or the planner, for observed data). `rate`: remaining moves at the usual rate. */
export type Predictor = 'plan' | 'rate'
export type NoRangeReason = 'too-few-days' | 'no-forecast' | 'collapsed'

export interface RateEntry {
  layout: string
  workload: string
  checkpoint: Checkpoint
  cranes: number
  movesPerHour: number
  calls: number
  days: number
}

export interface OffsetEntry {
  layout: string
  workload: string
  checkpoint: Checkpoint
  predictor: Predictor
  /** For `plan`: which version of it. */
  version: string
  calls: number
  days: number
  lowS: number
  highS: number
  /** Enough different days to use them. */
  usable: boolean
}

export interface Prediction {
  finishS: number
  range: { lowS: number; highS: number } | null
  noRange: NoRangeReason | null
  errorS: number | null
  inRange: boolean | null
  scoreS: number | null
}

export interface ScoredForecast {
  shift: string
  day: string
  workload: string
  layout: string
  call: string
  checkpoint: Checkpoint
  atS: number
  revision: number
  predictor: string
  /** null = unfinished when the record stopped; absent outcomes are `missing`. */
  outcomeS: number | null
  status: 'scored' | 'unfinished' | 'missing'
  plan: Prediction
  rate: Prediction | null
}

export interface ForecastScore {
  layout: string
  workload: string
  checkpoint: Checkpoint
  predictor: Predictor
  calls: number
  days: number
  /** Mean and median error, and the median of its size (s). */
  biasS: number | null
  medianS: number | null
  medianSizeS: number | null
  ranges: number
  coverage: number | null
  widthS: number | null
  scoreS: number | null
  unfinished: number
  missing: number
}

/** Two forecasts of the same calls with a known end. */
export interface PairedScore {
  layout: string
  workload: string
  checkpoint: Checkpoint | 'both'
  /** `rate`: the plan against the usual rate. `refresh`: the forecast after an hour against the first. */
  against: 'rate' | 'refresh'
  calls: number
  /** How much smaller the error is on average (s), below 0 when it is larger. Plan over rate; refresh over first. */
  gainS: number | null
  better: number
  worse: number
  equal: number
}

export interface ForecastReport {
  kind: 'forecast'
  study: string
  basis: Basis
  engineVersion: string
  minDays: number
  split: Record<SplitGroup, { shifts: string[]; days: string[] }>
  rates: RateEntry[]
  offsets: OffsetEntry[]
  rows: ScoredForecast[]
  scores: ForecastScore[]
  paired: PairedScore[]
  /** Judged calls without a forecast at a checkpoint, and why. */
  skipped: { workload: string; checkpoint: Checkpoint; reason: SkipReason; calls: number }[]
  /** Slow ships drop out of the first group, quick ones of the second: what is left may look better than it is. */
  censored: { unfinished: number; finishedBeforeRefresh: number }
}

const keyOf = (...parts: (string | number)[]): string => JSON.stringify(parts)
const groupBy = <T,>(list: readonly T[], key: (t: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>()
  for (const t of list) out.set(key(t), [...(out.get(key(t)) ?? []), t])
  return out
}
const distinct = (list: readonly string[]): string[] => [...new Set(list)].sort()
const secondsPerMove = (r: RateEntry): number => 3600 / r.movesPerHour

/** The same demand in two groups would let a forecast be judged on what it was tuned to. */
function checkSplit(shifts: readonly ShiftMeta[]): void {
  const group = new Map<string, ShiftMeta>()
  const ids = new Set<string>()
  for (const s of shifts) {
    if (ids.has(s.id)) throw new StudyError('duplicate-shift', `shift ${s.id} is in the study twice`)
    ids.add(s.id)
    const other = group.get(s.day)
    if (other && other.group !== s.group) throw new StudyError('split-overlap', `shifts ${other.id} (${other.group}) and ${s.id} (${s.group}) have the same demand: one day cannot be in two groups`)
    group.set(s.day, s)
  }
}

interface Joined {
  row: ForecastRow
  shift: ShiftMeta
  outcomeS: number | null | undefined
}

function join(data: ForecastData): Joined[] {
  const shifts = new Map(data.shifts.map((s) => [s.id, s]))
  const outcomes = new Map<string, number | null>()
  for (const o of data.outcomes) {
    const k = keyOf(o.shift, o.call)
    if (outcomes.has(k)) throw new StudyError('duplicate-outcome', `two outcomes for ${o.call} in shift ${o.shift}`)
    outcomes.set(k, o.finishS)
  }
  const seen = new Set<string>()
  return data.forecasts.map((row) => {
    const shift = shifts.get(row.shift)
    if (!shift) throw new StudyError('unknown-shift', `a forecast names shift ${row.shift}, which the study does not have`)
    const k = keyOf(row.shift, row.call, row.checkpoint)
    if (seen.has(k)) throw new StudyError('duplicate-forecast', `two ${row.checkpoint} forecasts for ${row.call} in shift ${row.shift}`)
    seen.add(k)
    return { row, shift, outcomeS: outcomes.get(keyOf(row.shift, row.call)) }
  })
}

const finished = (j: Joined): j is Joined & { outcomeS: number } => typeof j.outcomeS === 'number'

/** Moves a ship's cranes together make per hour, from every earlier call like it: all moves over all hours. */
function learnRates(fit: Joined[]): RateEntry[] {
  const out: RateEntry[] = []
  for (const list of groupBy(fit.filter((j) => finished(j) && j.row.remainingMoves > 0), (j) => keyOf(j.shift.layout, j.shift.workload, j.row.checkpoint, j.row.cranes)).values()) {
    const moves = list.reduce((n, j) => n + j.row.remainingMoves, 0)
    const hours = list.reduce((n, j) => n + ((j.outcomeS as number) - j.row.atS) / 3600, 0)
    if (!(hours > 0)) continue
    const { shift, row } = list[0]
    out.push({ layout: shift.layout, workload: shift.workload, checkpoint: row.checkpoint, cranes: row.cranes, movesPerHour: moves / hours, calls: list.length, days: distinct(list.map((j) => j.shift.day)).length })
  }
  return out
}

/** No rate without hatch-free work left, or without an earlier call like it. */
function rateForecast(rates: RateEntry[], { row, shift }: Joined): number | null {
  const r = rates.find((x) => x.layout === shift.layout && x.workload === shift.workload && x.checkpoint === row.checkpoint && x.cranes === row.cranes)
  return r && row.remainingMoves > 0 ? row.atS + row.remainingMoves * secondsPerMove(r) : null
}

const versionOf = (predictor: Predictor, row: ForecastRow): string => (predictor === 'plan' ? row.predictor : 'rate')

function learnOffsets(calibration: Joined[], forecastOf: Record<Predictor, (j: Joined) => number | null>, minDays: number): OffsetEntry[] {
  const out: OffsetEntry[] = []
  for (const predictor of ['plan', 'rate'] as const) {
    const usable = calibration.filter((j) => finished(j) && forecastOf[predictor](j) !== null)
    for (const list of groupBy(usable, (j) => keyOf(j.shift.layout, j.shift.workload, j.row.checkpoint, versionOf(predictor, j.row))).values()) {
      const errors = list.map((j) => (j.outcomeS as number) - (forecastOf[predictor](j) as number))
      const days = distinct(list.map((j) => j.shift.day)).length
      const { shift, row } = list[0]
      const [lowS, highS] = RANGE_QUANTILES.map((p) => quantile(errors, p) as number)
      out.push({ layout: shift.layout, workload: shift.workload, checkpoint: row.checkpoint, predictor, version: versionOf(predictor, row), calls: list.length, days, lowS, highS, usable: days >= minDays })
    }
  }
  return out
}

/** A range around the forecast. A ship still at work cannot have finished before the forecast was made. */
export function rangeOf(finishS: number, atS: number, offsets: { lowS: number; highS: number }): { lowS: number; highS: number } | null {
  const range = { lowS: Math.max(atS, finishS + offsets.lowS), highS: finishS + offsets.highS }
  return Number.isFinite(finishS) && range.highS > range.lowS ? range : null
}

/** Width, and ten times the distance to an outcome outside it (s): lower is better, and a wide range does not win by being wide. */
export function rangeScore(range: { lowS: number; highS: number }, outcomeS: number): { inRange: boolean; scoreS: number } {
  const miss = Math.max(0, range.lowS - outcomeS, outcomeS - range.highS)
  const inRange = miss <= EPS_S
  return { inRange, scoreS: range.highS - range.lowS + (inRange ? 0 : MISS_PENALTY * miss) }
}

function judge(finishS: number, j: Joined, offsets: OffsetEntry | undefined): Prediction {
  const range = offsets?.usable ? rangeOf(finishS, j.row.atS, offsets) : null
  const outcomeS = finished(j) ? j.outcomeS : null
  const score = range && outcomeS !== null ? rangeScore(range, outcomeS) : null
  return { finishS, range, noRange: range ? null : offsets?.usable ? 'collapsed' : 'too-few-days', errorS: outcomeS === null ? null : outcomeS - finishS, inRange: score?.inRange ?? null, scoreS: score?.scoreS ?? null }
}

const numbers = (list: readonly (number | null | undefined)[]): number[] => list.filter((x): x is number => typeof x === 'number')

function scoreOf(list: ScoredForecast[], predictor: Predictor): ForecastScore {
  const { layout, workload, checkpoint } = list[0]
  const own = list.filter((r) => r[predictor] !== null)
  const scored = own.filter((r) => r.status === 'scored')
  const ps = scored.map((r) => r[predictor] as Prediction)
  const errors = numbers(ps.map((p) => p.errorS))
  const ranged = ps.filter((p) => p.range !== null)
  return {
    layout,
    workload,
    checkpoint,
    predictor,
    calls: scored.length,
    days: distinct(scored.map((r) => r.day)).length,
    biasS: mean(errors),
    medianS: quantile(errors, 0.5),
    medianSizeS: quantile(errors.map(Math.abs), 0.5),
    ranges: ranged.length,
    coverage: ranged.length ? ranged.filter((p) => p.inRange).length / ranged.length : null,
    widthS: mean(ranged.map((p) => (p.range as { highS: number }).highS - (p.range as { lowS: number }).lowS)),
    scoreS: mean(numbers(ranged.map((p) => p.scoreS))),
    unfinished: own.filter((r) => r.status === 'unfinished').length,
    missing: own.filter((r) => r.status === 'missing').length,
  }
}

function pairedOf(pairs: [reference: number, candidate: number][], key: Pick<PairedScore, 'layout' | 'workload' | 'checkpoint' | 'against'>): PairedScore {
  const gains = pairs.map(([ref, cand]) => Math.abs(ref) - Math.abs(cand))
  return { ...key, calls: pairs.length, gainS: mean(gains), better: gains.filter((g) => g > 0).length, worse: gains.filter((g) => g < 0).length, equal: gains.filter((g) => g === 0).length }
}

/** Asked before the days are simulated too, which takes minutes. */
export function checkMinDays(minDays: number): void {
  if (!Number.isInteger(minDays) || minDays < 2) throw new StudyError('bad-floor', 'the least number of calibration days must be a whole number of 2 or more')
}

export function evaluateForecasts(data: ForecastData, options: { minDays?: number } = {}): ForecastReport {
  const minDays = options.minDays ?? MIN_CALIBRATION_DAYS
  checkMinDays(minDays)
  checkSplit(data.shifts)
  const joined = join(data)
  const inGroup = (g: SplitGroup): Joined[] => joined.filter((j) => j.shift.group === g)
  const rates = learnRates(inGroup('fit'))
  const forecastOf: Record<Predictor, (j: Joined) => number | null> = { plan: (j) => j.row.finishS, rate: (j) => rateForecast(rates, j) }
  const offsets = learnOffsets(inGroup('calibration'), forecastOf, minDays)
  const offsetsFor = (p: Predictor, { row, shift }: Joined): OffsetEntry | undefined =>
    offsets.find((o) => o.predictor === p && o.layout === shift.layout && o.workload === shift.workload && o.checkpoint === row.checkpoint && o.version === versionOf(p, row))
  const rows = inGroup('test').map((j): ScoredForecast => {
    const { row, shift } = j
    const usual = forecastOf.rate(j)
    return {
      shift: shift.id,
      day: shift.day,
      workload: shift.workload,
      layout: shift.layout,
      call: row.call,
      checkpoint: row.checkpoint,
      atS: row.atS,
      revision: row.revision,
      predictor: row.predictor,
      outcomeS: j.outcomeS ?? null,
      status: j.outcomeS === undefined ? 'missing' : j.outcomeS === null ? 'unfinished' : 'scored',
      plan: judge(row.finishS, j, offsetsFor('plan', j)),
      rate: usual === null ? null : judge(usual, j, offsetsFor('rate', j)),
    }
  })
  const kinds = [...groupBy(rows, (r) => keyOf(r.layout, r.workload)).entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, list]) => list)
  const scores: ForecastScore[] = []
  const paired: PairedScore[] = []
  for (const list of kinds) {
    const { layout, workload } = list[0]
    for (const checkpoint of CHECKPOINTS) {
      const at = list.filter((r) => r.checkpoint === checkpoint)
      if (at.length === 0) continue
      for (const predictor of ['plan', 'rate'] as const) scores.push(scoreOf(at, predictor))
      const both = at.filter((r) => r.status === 'scored' && r.rate !== null)
      paired.push(pairedOf(both.map((r) => [(r.rate as Prediction).errorS as number, r.plan.errorS as number]), { layout, workload, checkpoint, against: 'rate' }))
    }
    const first = new Map(list.filter((r) => r.checkpoint === 'initial').map((r) => [keyOf(r.shift, r.call), r]))
    const updated = list.filter((r) => r.checkpoint === 'refresh' && r.status === 'scored' && first.has(keyOf(r.shift, r.call)))
    paired.push(pairedOf(updated.map((r) => [(first.get(keyOf(r.shift, r.call)) as ScoredForecast).plan.errorS as number, r.plan.errorS as number]), { layout, workload, checkpoint: 'both', against: 'refresh' }))
  }
  const judged = new Map(data.shifts.filter((s) => s.group === 'test').map((s) => [s.id, s]))
  const skippedBy = groupBy(data.skipped.filter((s) => judged.has(s.shift)), (s) => keyOf((judged.get(s.shift) as ShiftMeta).workload, s.checkpoint, s.reason))
  return {
    kind: 'forecast',
    study: data.study,
    basis: data.basis,
    engineVersion: data.engineVersion,
    minDays,
    split: Object.fromEntries(SPLIT_GROUPS.map((g) => {
      const own = data.shifts.filter((s) => s.group === g)
      return [g, { shifts: own.map((s) => s.id), days: distinct(own.map((s) => s.day)) }]
    })) as ForecastReport['split'],
    rates,
    offsets,
    rows,
    scores,
    paired,
    skipped: [...skippedBy.values()].map((l) => ({ workload: (judged.get(l[0].shift) as ShiftMeta).workload, checkpoint: l[0].checkpoint, reason: l[0].reason, calls: l.length })),
    censored: {
      unfinished: rows.filter((r) => r.checkpoint === 'initial' && r.status === 'unfinished').length,
      finishedBeforeRefresh: data.skipped.filter((s) => judged.has(s.shift) && s.reason === 'completed-before').length,
    },
  }
}
