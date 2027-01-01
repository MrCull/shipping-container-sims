/**
 * Truck appointment planning (TT-R15), pure: books windows from the hourly profile, bunching spans and the
 * per-window cap. The landside subsystem schedules one `TruckArrivalDue` per booking at ScenarioStarted.
 *
 * Demand per window = profile rate at the window's clock hour x window length x the bunching factors of the spans
 * that overlap it. The expected count is rounded with one draw (floor + Bernoulli of the fraction). Demand above the
 * window's cap moves to the nearest window with room within `moveWithinS`, else it is rejected and counted: the generator
 * never books beyond a cap.
 *
 * Drivers may stray from that plan (#658, `attendancePlan`): the plan itself, its ids, windows and jobs stay as they are.
 *
 * A job that cannot be done at its time is swapped while booking (#525, `swapImpossibleJobs`): `JobSupply` says what the
 * terminal will have by then.
 */
import { measurementWarmUpOf, type AppointmentConfig, type LandsideConfig, type ScenarioConfig, type TruckTransactionKind } from '../scenario/types'
import { pickWeighted } from '../scenario/bayPlan'
import { HOUR_S, kpiClockOf } from './kpi/clock'
import type { Appointment, AppointmentBook } from './state'
import { blockSpecs } from './yardLayout'

export const DEFAULT_APPOINTMENT_WINDOW_S = 1800
/** [A] Mean seconds a truck occupies a transfer stall. */
export const DEFAULT_STALL_SERVICE_S = 300
const DEFAULT_HORIZON_S = 24 * HOUR_S

const appointmentsOf = (config: ScenarioConfig): AppointmentConfig => config.landside?.appointments ?? {}
export const appointmentWindowS = (config: ScenarioConfig): number => appointmentsOf(config).windowS ?? DEFAULT_APPOINTMENT_WINDOW_S

/** Most trucks one window can take: the smaller of gate throughput and transfer stall throughput (and `maxPerWindow`). */
export function appointmentCap(config: ScenarioConfig): number {
  const a = appointmentsOf(config)
  const windowS = appointmentWindowS(config)
  const gate = config.landside?.gate
  const gateCap = gate ? Math.floor((gate.inLanes * windowS) / Math.max(1, gate.inProcessingS)) : Infinity
  const stalls = config.landside?.handover?.places ?? blockSpecs(config).reduce((n, b) => n + b.transferStalls, 0)
  const stallCap = Math.floor((stalls * windowS) / Math.max(1, a.stallServiceS ?? DEFAULT_STALL_SERVICE_S))
  return Math.max(0, Math.min(gateCap, stallCap, a.maxPerWindow ?? Infinity))
}

export function appointmentHorizonS(config: ScenarioConfig): number {
  const a = appointmentsOf(config)
  if (a.horizonS !== undefined) return a.horizonS
  const end = config.endConditions?.simDurationS
  if (end === undefined) return DEFAULT_HORIZON_S
  return end + (measurementWarmUpOf(config) ?? 0)
}

export interface AppointmentPlan {
  appointments: Appointment[]
  /** Bookings refused because their window was full. */
  rejected: number
  capPerWindow: number
  windows: number
}

/** What the terminal can serve later, as known when the bookings are made (#525). */
export interface JobSupply {
  /** Sim times from which a truck may collect each import and each empty: known for the boxes in the yard, expected for those still aboard. */
  importsReadyAt: number[]
  emptiesReadyAt: number[]
  /** Empties kept back for the vessels that load empties. */
  emptiesHeld: number
  /** Whether a truck may bring an export at time `t` when `booked` earlier bookings bring one too. */
  takesExport(t: number, booked: number): boolean
}

/**
 * Give every booking whose job cannot be done at its time another job of the mix that can, in arrival order. Each booked
 * pick uses up one box, so no two trucks count on the same one. A booking for which no job of the mix is possible keeps its
 * job: the truck brings an empty if that is still so when it arrives. Draws from `random` only for a swap.
 */
export function swapImpossibleJobs(appointments: Appointment[], mix: LandsideConfig['mix'], supply: JobSupply, random: () => number): void {
  const pool = (readyAt: number[], held = 0) => {
    const times = [...readyAt].sort((a, b) => a - b)
    let ready = 0
    let booked = held
    return {
      has: (t: number) => {
        while (ready < times.length && times[ready] <= t) ready++
        return ready > booked
      },
      take: () => void booked++,
    }
  }
  const imports = pool(supply.importsReadyAt)
  const empties = pool(supply.emptiesReadyAt, supply.emptiesHeld)
  let exportsBooked = 0
  for (const a of appointments) {
    const t = a.arriveAtS
    const canExport = supply.takesExport(t, exportsBooked)
    const canImport = imports.has(t)
    const can: Record<TruckTransactionKind, boolean> = { dropExport: canExport, pickImport: canImport, dropEmpty: true, pickEmpty: empties.has(t), dual: canExport && canImport }
    if (!can[a.transaction]) {
      const possible = Object.fromEntries(Object.entries(mix).filter(([kind, w]) => (w ?? 0) > 0 && can[kind as TruckTransactionKind])) as LandsideConfig['mix']
      if (Object.keys(possible).length === 0) continue
      a.askedFor = a.transaction
      a.transaction = pickWeighted<TruckTransactionKind>(possible, random)
    }
    if (a.transaction === 'dropExport' || a.transaction === 'dual') exportsBooked++
    if (a.transaction === 'pickImport' || a.transaction === 'dual') imports.take()
    if (a.transaction === 'pickEmpty') empties.take()
  }
}

/** Book every window of the horizon. `random` is uniform [0, 1) (the landside RNG stream in the engine); without `supply` no job is swapped. */
export function planAppointments(config: ScenarioConfig, random: () => number, supply?: JobSupply): AppointmentPlan {
  const cfg = config.landside
  const a = appointmentsOf(config)
  const windowS = appointmentWindowS(config)
  const cap = appointmentCap(config)
  const windows = Math.ceil(appointmentHorizonS(config) / windowS)
  const clock = kpiClockOf(config)
  const appointments: Appointment[] = []
  let rejected = 0
  const free: number[] = []
  const tooMany: number[] = []
  const book = (w: number, askedWindow?: number) => {
    const arriveAtS = Math.round((w * windowS + random() * windowS) * 1000) / 1000
    const transaction = cfg ? pickWeighted<TruckTransactionKind>(cfg.mix, random) : 'dropEmpty'
    appointments.push({ id: '', windowIndex: w, arriveAtS, transaction, ...(askedWindow === undefined ? {} : { askedWindow }) })
  }
  for (let w = 0; w < windows; w++) {
    const startS = w * windowS
    const hour = Math.floor((clock.startTimeOfDayS + startS) / HOUR_S)
    const rate = cfg?.hourlyProfile[((hour % 24) + 24) % 24] ?? 0
    const factor = (a.bunching ?? []).filter((s) => s.fromS < startS + windowS && s.toS > startS).reduce((f, s) => f * s.factor, 1)
    const expected = (rate * windowS * factor) / HOUR_S
    const demand = Math.floor(expected) + (random() < expected - Math.floor(expected) ? 1 : 0)
    const booked = Math.min(demand, cap)
    free.push(cap - booked)
    tooMany.push(demand - booked)
    for (let i = 0; i < booked; i++) book(w)
  }
  // a full window: the nearest one with room, the later of two as near; those who asked for a window have it first
  const reach = Math.floor((a.moveWithinS ?? 0) / windowS)
  for (let w = 0; w < windows; w++) {
    for (let d = 1; d <= reach && tooMany[w] > 0; d++) {
      for (const to of [w + d, w - d]) {
        while (tooMany[w] > 0 && (free[to] ?? 0) > 0) {
          book(to, w)
          free[to]--
          tooMany[w]--
        }
      }
    }
    rejected += tooMany[w]
  }
  appointments.sort((x, y) => x.arriveAtS - y.arriveAtS)
  appointments.forEach((ap, i) => (ap.id = `A${String(i + 1).padStart(4, '0')}`))
  if (cfg && supply) swapImpossibleJobs(appointments, cfg.mix, supply, random)
  return { appointments, rejected, capPerWindow: cap, windows }
}

/** How far drivers stray from their booking (#658), all 0 unless set. */
export function strayingOf(config: ScenarioConfig): Required<Pick<AppointmentConfig, 'maxEarlyS' | 'maxLateS' | 'noShowProbability'>> {
  const { maxEarlyS = 0, maxLateS = 0, noShowProbability = 0 } = appointmentsOf(config)
  return { maxEarlyS, maxLateS, noShowProbability }
}

/** #658: whether drivers stray from their booking at all. */
export function driversStray(config: ScenarioConfig): boolean {
  const { maxEarlyS, maxLateS, noShowProbability } = strayingOf(config)
  return maxEarlyS > 0 || maxLateS > 0 || noShowProbability > 0
}

/** When a booking's window ends. */
const slotEndS = (a: { windowIndex: number }, windowS: number): number => (a.windowIndex + 1) * windowS

/**
 * When each booked truck really comes (#658): up to `maxEarlyS` before or `maxLateS` after the time the plan gives it, or null for a
 * driver who stays away. Always two draws per booking, in booking order, so another no-show chance moves nobody else's time.
 */
export function attendancePlan(config: ScenarioConfig, appointments: readonly Appointment[], random: () => number): { appointment: Appointment; arriveAtS: number | null }[] {
  const { maxEarlyS, maxLateS, noShowProbability } = strayingOf(config)
  const windowS = appointmentWindowS(config)
  return appointments.map((appointment) => {
    const absent = random() < noShowProbability
    const offsetS = Math.floor(random() * (maxEarlyS + maxLateS + 1)) - maxEarlyS
    // a planned time can round up to the very end of its window: even then the truck is there before the gate gives up on it
    const latestS = slotEndS(appointment, windowS) + maxLateS - 0.001
    const arriveAtS = Math.round(Math.min(latestS, Math.max(0, appointment.arriveAtS + offsetS)) * 1000) / 1000
    return { appointment, arriveAtS: absent ? null : arriveAtS }
  })
}

/** How a driver kept a booking, as far as the gate can know. `pending`: not here, and it may still come. */
export const ATTENDANCES = ['early', 'onTime', 'late', 'noShow', 'pending'] as const
export type Attendance = (typeof ATTENDANCES)[number]

/** What the gate has seen of one booking; null for what has not happened. */
export interface BookingSeen {
  windowIndex: number
  arrivedAtS: number | null
  gateStartedAtS: number | null
}

/** The driver's side only: the time the truck turned up against its window `[start, end)`, whatever the queue did after that. */
export function attendanceOf(b: BookingSeen, windowS: number, maxLateS: number, nowS: number): Attendance {
  if (b.arrivedAtS === null) return nowS >= slotEndS(b, windowS) + maxLateS ? 'noShow' : 'pending'
  if (b.arrivedAtS < b.windowIndex * windowS) return 'early'
  return b.arrivedAtS < slotEndS(b, windowS) ? 'onTime' : 'late'
}

/** The five add up to the bookings made, at any time. */
export type AttendanceCounts = Record<Attendance, number> & {
  /** The gate's side: trucks that turned up before their window ended, but whose turn at the gate came after it. */
  queueMissed: number
  /** The same, still waiting for that turn now. */
  queueOverrun: number
}

export function countAttendance(bookings: readonly BookingSeen[], windowS: number, maxLateS: number, nowS: number): AttendanceCounts {
  const n: AttendanceCounts = { early: 0, onTime: 0, late: 0, noShow: 0, pending: 0, queueMissed: 0, queueOverrun: 0 }
  for (const b of bookings) {
    n[attendanceOf(b, windowS, maxLateS, nowS)]++
    const endS = slotEndS(b, windowS)
    if (b.arrivedAtS === null || b.arrivedAtS >= endS) continue
    if (b.gateStartedAtS !== null ? b.gateStartedAtS >= endS : nowS >= endS) n[b.gateStartedAtS !== null ? 'queueMissed' : 'queueOverrun']++
  }
  return n
}

/** `countAttendance` of the engine's own book; undefined where drivers keep to their booking. */
export const attendanceOfBook = (book: AppointmentBook, nowS: number): AttendanceCounts | undefined =>
  book.maxLateS === undefined
    ? undefined
    : countAttendance(book.list.map((a) => ({ windowIndex: a.windowIndex, arrivedAtS: a.arrivedAtS ?? null, gateStartedAtS: a.gateStartedAtS ?? null })), book.windowS, book.maxLateS, nowS)
