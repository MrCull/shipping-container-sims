/**
 * The trucks still to come, slot by slot from the display time on: pure TS, no Vue. With a booking system it counts the
 * bookings; without one it gives what the scenario's truck profile makes likely (a mean and a range), because the engine
 * draws those trucks one at a time. It never reads an arrival time the engine has already drawn.
 */
import { appointmentCap, appointmentWindowS, HOUR_S, kpiClockOf } from '../engine'
import { measurementWarmUpOf, type ScenarioConfig, type TruckTransactionKind } from '../scenario/types'
import { bookedWithin, type GateBook } from './gateBookings'

/** The jobs in the order the table shows them. */
export const FORECAST_JOBS = ['dropExport', 'pickImport', 'dropEmpty', 'pickEmpty', 'dual'] as const satisfies readonly TruckTransactionKind[]
/** How far ahead the view can look (hours). */
export const FORECAST_HOURS = [4, 12, 24] as const
export type ForecastHours = (typeof FORECAST_HOURS)[number]

export interface TruckCount {
  /** Trucks still to come: a count of bookings, or a mean. */
  trucks: number
  /** Without bookings: 8 times in 10 the number falls in here. Null with bookings (the number is known). */
  range: { low: number; high: number } | null
  jobs: Record<TruckTransactionKind, number>
}

export interface ForecastSlot extends TruckCount {
  slot: number
  /** The present slot starts at the display time: only what is left of it counts. */
  fromS: number
  toS: number
  /** Bookings the slot can still take (null without a booking system). */
  free: number | null
}

export interface GateForecast {
  booked: boolean
  slots: ForecastSlot[]
  total: TruckCount
  /** Trucks within the next hour. */
  nextHour: number
  /** The slot with the most trucks (null when none come). */
  peak: ForecastSlot | null
  /** Most trucks a slot can take: the booking limit, or what the gate lanes and truck bays get through. */
  capPerSlot: number
}

const noJobs = (): Record<TruckTransactionKind, number> => ({ dropExport: 0, pickImport: 0, dropEmpty: 0, pickEmpty: 0, dual: 0 })

/** The 10th and 90th percentile of a Poisson count with this mean. */
export function likelyRange(mean: number): { low: number; high: number } {
  if (mean <= 0) return { low: 0, high: 0 }
  // sums in logs, so a large mean does not underflow
  let logP = -mean
  let sum = Math.exp(logP)
  let low = sum >= 0.1 ? 0 : -1
  let k = 0
  while (sum < 0.9 && k < mean * 3 + 50) {
    k++
    logP += Math.log(mean / k)
    sum += Math.exp(logP)
    if (low < 0 && sum >= 0.1) low = k
  }
  return { low, high: k }
}

/** Trucks the hourly profile gives between two sim times. */
function profileTrucks(config: ScenarioConfig, fromS: number, toS: number): number {
  const profile = config.landside?.hourlyProfile ?? []
  const start = kpiClockOf(config).startTimeOfDayS
  let n = 0
  for (let t = fromS; t < toS; ) {
    const hour = Math.floor((start + t) / HOUR_S)
    const end = Math.min(toS, (hour + 1) * HOUR_S - start)
    n += ((profile[((hour % 24) + 24) % 24] ?? 0) * (end - t)) / HOUR_S
    t = end
  }
  return n
}

/** Trucks without bookings between two sim times: the profile at the usual mix of jobs, and the scenario's scripted trucks. */
function walkIns(config: ScenarioConfig, fromS: number, toS: number): TruckCount {
  const jobs = noJobs()
  const random = profileTrucks(config, fromS, toS)
  const mix = config.landside?.mix ?? {}
  const weights = FORECAST_JOBS.reduce((sum, j) => sum + (mix[j] ?? 0), 0)
  if (weights > 0) for (const j of FORECAST_JOBS) jobs[j] = (random * (mix[j] ?? 0)) / weights
  const scripted = (config.landside?.scripted ?? []).filter((s) => s.atS > fromS && s.atS <= toS)
  for (const s of scripted) jobs[s.transaction]++
  const range = likelyRange(random)
  return { trucks: random + scripted.length, range: { low: range.low + scripted.length, high: range.high + scripted.length }, jobs }
}

export function gateForecast(book: GateBook, config: ScenarioConfig, hours: ForecastHours): GateForecast {
  const now = book.nowS
  const { slotS } = book
  const runS = config.endConditions?.simDurationS
  const runEndS = runS === undefined ? Infinity : runS + (measurementWarmUpOf(config) ?? 0)
  const capPerSlot = book.capPerSlot ?? Math.floor((appointmentCap(config) * slotS) / appointmentWindowS(config))
  const span = (slot: number) => ({ slot, fromS: Math.max(now, slot * slotS), toS: Math.min(runEndS, (slot + 1) * slotS) })
  const last = book.nowSlot + Math.round((hours * HOUR_S) / slotS)

  const slots: ForecastSlot[] = []
  if (book.booked) {
    // no bookings are made past the last slot of the book, so there is nothing to say about the time after it
    // (but a truck of the last one may still come after it, where drivers stray, #658)
    const overdue = book.rows.some((r) => r.stage === 'due' && r.slot < book.nowSlot)
    for (let slot = book.nowSlot; slot < Math.min(last, Math.max(book.slots.length, overdue ? book.nowSlot + 1 : 0)); slot++) {
      slots.push({ ...span(slot), trucks: 0, range: null, jobs: noJobs(), free: slot < book.slots.length ? Math.max(0, capPerSlot - book.slots[slot].total) : 0 })
    }
    for (const r of book.rows) {
      // a truck that missed its slot and may still come is expected now
      const s = r.stage === 'due' ? slots[Math.max(0, r.slot - book.nowSlot)] : undefined
      if (!s) continue
      s.trucks++
      s.jobs[r.job]++
    }
  } else {
    for (let slot = book.nowSlot; slot < last; slot++) {
      const at = span(slot)
      if (at.toS <= at.fromS) break
      slots.push({ ...at, ...walkIns(config, at.fromS, at.toS), free: null })
    }
  }

  const total: TruckCount =
    book.booked || slots.length === 0
      ? { trucks: 0, range: null, jobs: noJobs() }
      : walkIns(config, now, slots[slots.length - 1].toS)
  if (book.booked) {
    for (const s of slots) {
      total.trucks += s.trucks
      for (const j of FORECAST_JOBS) total.jobs[j] += s.jobs[j]
    }
  }
  const peak = slots.reduce<ForecastSlot | null>((best, s) => (s.trucks > (best?.trucks ?? 0) ? s : best), null)
  return { booked: book.booked, slots, total, nextHour: book.booked ? bookedWithin(book, HOUR_S) : walkIns(config, now, Math.max(now, Math.min(runEndS, now + HOUR_S))).trucks, peak, capPerSlot }
}

export type ForecastColumn = 'time' | 'trucks' | 'free' | 'range' | TruckTransactionKind

/** The slots by one column; equal ones stay in time order. The range sorts by its upper end. */
export function sortForecast(slots: readonly ForecastSlot[], column: ForecastColumn, down: boolean): ForecastSlot[] {
  const value = (s: ForecastSlot): number => {
    if (column === 'time') return s.slot
    if (column === 'trucks') return s.trucks
    if (column === 'free') return s.free ?? 0
    return column === 'range' ? (s.range?.high ?? 0) : s.jobs[column]
  }
  return [...slots].sort((a, b) => (down ? value(b) - value(a) : value(a) - value(b)) || a.slot - b.slot)
}
