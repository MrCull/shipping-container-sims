/**
 * Trucks per hour by what they come to do (drop off, collect or both), or finer, with empty and laden boxes apart: pure TS,
 * no Vue. The hours gone by hold the trucks that came; the hours ahead hold the forecast of `gateForecast.ts` (bookings, or
 * an estimate). The present hour has some of each. Hours are counted from the start of the run, like the slots.
 */
import { HOUR_S } from '../engine'
import type { ScenarioConfig, TruckTransactionKind } from '../scenario/types'
import type { GateBook } from './gateBookings'
import { FORECAST_JOBS, gateForecast, type ForecastHours } from './gateForecast'

export const VISIT_SPLITS = ['visit', 'box'] as const
export type VisitSplit = (typeof VISIT_SPLITS)[number]
export type VisitType = 'drop' | 'both' | 'collect'
/** One coloured part of a bar: a visit type, or one job of it. */
export type VisitPart = VisitType | TruckTransactionKind

/** The parts of a bar, bottom first. A truck that does both brings an export and takes an import, so both boxes are laden. */
export const VISIT_PARTS: Record<VisitSplit, readonly VisitPart[]> = {
  visit: ['drop', 'both', 'collect'],
  box: ['dropExport', 'dropEmpty', 'dual', 'pickImport', 'pickEmpty'],
}
const JOBS_OF: Record<VisitType, readonly TruckTransactionKind[]> = { drop: ['dropExport', 'dropEmpty'], both: ['dual'], collect: ['pickImport', 'pickEmpty'] }

/** Which hours to show: 12 back and 12 on, or 24 one way. */
export const VISIT_PERIODS = ['around', 'past', 'next'] as const
export type VisitPeriod = (typeof VISIT_PERIODS)[number]
const HOURS: Record<VisitPeriod, { back: number; on: ForecastHours | null }> = { around: { back: 12, on: 12 }, past: { back: 24, on: null }, next: { back: 0, on: 24 } }

type Jobs = Record<TruckTransactionKind, number>

export interface VisitCount {
  /** Trucks that have come, and trucks still to come (a mean without bookings). */
  came: number
  due: number
  jobs: Jobs
}

export interface VisitHour extends VisitCount {
  hour: number
  fromS: number
  toS: number
}

export interface GateVisits {
  hours: VisitHour[]
  total: VisitCount
  nowHour: number
  /** The hour with the most trucks (null when there are none). */
  peak: VisitHour | null
}

const blank = (): VisitCount => ({ came: 0, due: 0, jobs: { dropExport: 0, pickImport: 0, dropEmpty: 0, pickEmpty: 0, dual: 0 } })
export const trucksOf = (c: VisitCount): number => c.came + c.due
export const partOf = (c: VisitCount, part: VisitPart): number =>
  part === 'drop' || part === 'both' || part === 'collect' ? JOBS_OF[part].reduce((n, j) => n + c.jobs[j], 0) : c.jobs[part]

export function gateVisits(book: GateBook, config: ScenarioConfig, period: VisitPeriod): GateVisits {
  const nowHour = Math.floor(book.nowS / HOUR_S)
  const { back, on } = HOURS[period]
  const first = Math.max(0, nowHour - back)
  const hours = new Map<number, VisitHour>()
  const at = (hour: number): VisitHour => {
    let h = hours.get(hour)
    if (!h) hours.set(hour, (h = { hour, fromS: hour * HOUR_S, toS: (hour + 1) * HOUR_S, ...blank() }))
    return h
  }
  for (let hour = first; hour <= nowHour; hour++) at(hour)

  for (const r of book.rows) {
    if (r.arrivedS === null) continue
    const hour = Math.floor(r.arrivedS / HOUR_S)
    if (hour < first) continue
    const h = at(hour)
    h.came++
    h.jobs[r.job]++
  }
  if (on !== null) {
    for (const s of gateForecast(book, config, on).slots) {
      const h = at(Math.floor(s.fromS / HOUR_S))
      h.due += s.trucks
      for (const j of FORECAST_JOBS) h.jobs[j] += s.jobs[j]
    }
  }

  const list = [...hours.values()].sort((a, b) => a.hour - b.hour)
  const total = blank()
  for (const h of list) {
    total.came += h.came
    total.due += h.due
    for (const j of FORECAST_JOBS) total.jobs[j] += h.jobs[j]
  }
  const peak = list.reduce<VisitHour | null>((best, h) => (trucksOf(h) > (best ? trucksOf(best) : 0) ? h : best), null)
  return { hours: list, total, nowHour, peak }
}

export type VisitColumn = 'time' | 'trucks' | VisitPart

/** The hours by one column; equal ones stay in time order. */
export function sortVisits(hours: readonly VisitHour[], column: VisitColumn, down: boolean): VisitHour[] {
  const value = (h: VisitHour): number => (column === 'time' ? h.hour : column === 'trucks' ? trucksOf(h) : partOf(h, column))
  return [...hours].sort((a, b) => (down ? value(b) - value(a) : value(a) - value(b)) || a.hour - b.hour)
}
