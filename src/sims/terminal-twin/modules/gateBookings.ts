/**
 * Truck bookings at the gatehouse: pure TS, no Vue, no Three.js. `createGateBookReader` runs beside the engine and turns
 * the booking plan and the truck events into one `TruckVisit` per booking (or per truck that came without one);
 * `buildGateBook` turns those into what the panel shows at a display time (the engine runs ahead of the display, so
 * anything that happens later than `asOfS` is not known yet). Read-only: no engine state, event or KPI depends on it.
 */
import { attendanceOf, countAttendance, HANDOVER_ID, type AppointmentBook, type Attendance, type AttendanceCounts, type EngineEvent, type TruckLegInfo } from '../engine'
import type { TruckTransactionKind } from '../scenario/types'
import { percentile } from './frameBenchmark'
import type { LandWorkData } from './landWork'
import { blockOfPad, createTruckPlacesReader, placesNow, type TruckPlacesData, type TruckPlacesNow } from './truckPlaces'

/** Slot length when the scenario has no booking system: arrivals are counted per hour. */
export const WALK_IN_SLOT_S = 3600

export interface TruckVisit {
  /** The booking (null: the truck came without one). */
  bookingId: string | null
  slot: number
  /** What was booked, or what the truck came for once it is here (a booking that can not be served becomes an empty drop). */
  transaction: TruckTransactionKind
  bookedTransaction: TruckTransactionKind | null
  truckId: string | null
  boxes: Pick<TruckLegInfo, 'kind' | 'containerId' | 'size'>[]
  vesselId: string | null
  /** Sim times (s); null until the engine gets there. */
  arrivedS: number | null
  gateStartS: number | null
  gateInS: number | null
  blockId: string | null
  blockS: number | null
  /** Standing in its stall, and the last box handled there. */
  stallS: number | null
  doneS: number | null
  outS: number | null
}

/** What the worker sends: every visit it knows, in booking order, with the booking system's settings. */
export interface GateBookData {
  /** False: the scenario has no booking system and trucks turn up unannounced. */
  booked: boolean
  slotS: number
  slots: number
  /** Most bookings a slot takes (null without a booking system). */
  capPerSlot: number | null
  /** Bookings refused because their slot was full. */
  refused: number
  /** Bookings that got another slot because the one they asked for was full. */
  moved: number
  /** With drivers who stray from their booking (#658): how long after its slot a truck may still come. Null: they all keep to it. */
  maxLateS: number | null
  visits: TruckVisit[]
  /** Trucks are served beside the gate (#577): the truck places and the shuttles that serve them. Null where they drive to the blocks. */
  handover?: TruckPlacesData | null
  /** Where trains come too (#564): what they ask of the same carriers. */
  land?: LandWorkData | null
}

/**
 * Reads only the events added since the last call, so an open panel costs the worker next to nothing. `handover`: the ids of
 * the truck places beside the gate and of the shuttles that serve them, where there are any (#577).
 */
export function createGateBookReader(handover: { places: string[]; carriers: string[] } | null = null) {
  const beside = handover && createTruckPlacesReader(handover.places, handover.carriers)
  let next = 0
  let planned = false
  const visits: TruckVisit[] = []
  const byBooking = new Map<string, TruckVisit>()
  const byTruck = new Map<string, TruckVisit>()
  /** The visit that brings or collects each box, to learn its block from the machines that work the box. */
  const byBox = new Map<string, TruckVisit>()

  function take(e: EngineEvent, slotS: number): void {
    beside?.take(e)
    if (e.type === 'TruckArrived') {
      const p = e.payload
      let v = p.appointmentId === undefined ? undefined : byBooking.get(p.appointmentId)
      if (!v) {
        v = blankVisit(null, Math.floor(e.t / slotS), p.transaction)
        visits.push(v)
      }
      v.truckId = p.truckId
      v.transaction = p.transaction
      v.arrivedS = e.t
      v.boxes = p.legs.map((l) => ({ kind: l.kind, containerId: l.containerId, size: l.size }))
      v.vesselId = p.legs.find((l) => l.vesselId)?.vesselId ?? null
      byTruck.set(p.truckId, v)
      for (const l of p.legs) byBox.set(l.containerId, v)
      return
    }
    if (e.type === 'LandCarrierAssigned' || e.type === 'AscJobAssigned') {
      // beside the gate the truck never goes to a block: its boxes do, and the first one tells which
      const v = beside && byBox.get(e.payload.containerId)
      if (v && v.blockId === null) {
        v.blockId = e.type === 'AscJobAssigned' ? e.payload.blockId : blockOfPad(e.payload.padId)
        v.blockS = e.t
      }
      return
    }
    if (e.type !== 'TruckGateStarted' && e.type !== 'TruckGateIn' && e.type !== 'TruckStallAssigned' && e.type !== 'TruckAtStall' && e.type !== 'TruckInterchangeDone' && e.type !== 'TruckGateOut') return
    const v = byTruck.get(e.payload.truckId)
    if (!v) return
    if (e.type === 'TruckGateStarted') v.gateStartS = e.t
    else if (e.type === 'TruckGateIn') v.gateInS = e.t
    else if (e.type === 'TruckAtStall') v.stallS = e.t
    else if (e.type === 'TruckInterchangeDone') v.doneS = e.t
    else if (e.type === 'TruckGateOut') v.outS = e.t
    else if (e.payload.blockId !== HANDOVER_ID) {
      v.blockId = e.payload.blockId
      v.blockS = e.t
    }
  }

  return {
    read(log: readonly EngineEvent[], book: Readonly<AppointmentBook> | undefined): GateBookData {
      const slotS = book?.windowS ?? WALK_IN_SLOT_S
      if (book && !planned) {
        planned = true
        for (const a of book.list) {
          const v = blankVisit(a.id, a.windowIndex, a.transaction)
          visits.push(v)
          byBooking.set(a.id, v)
        }
      }
      for (; next < log.length; next++) take(log[next], slotS)
      const lastSlot = visits.reduce((m, v) => Math.max(m, v.slot), -1)
      return { booked: !!book, slotS, slots: Math.max(book?.windows ?? 0, lastSlot + 1), capPerSlot: book?.capPerWindow ?? null, refused: book?.rejected ?? 0, moved: book?.list.filter((a) => a.askedWindow !== undefined).length ?? 0, maxLateS: book?.maxLateS ?? null, visits, handover: beside?.data ?? null }
    },
  }
}

function blankVisit(bookingId: string | null, slot: number, transaction: TruckTransactionKind): TruckVisit {
  return {
    bookingId,
    slot,
    transaction,
    bookedTransaction: bookingId === null ? null : transaction,
    truckId: null,
    boxes: [],
    vesselId: null,
    arrivedS: null,
    gateStartS: null,
    gateInS: null,
    blockId: null,
    blockS: null,
    stallS: null,
    doneS: null,
    outS: null,
  }
}

/** Where a truck is, in the order it goes through them. `absent`: it never came (#658). */
export const GATE_STAGES = ['due', 'gate', 'inside', 'gone', 'absent'] as const
export type GateStage = (typeof GATE_STAGES)[number]

export const GATE_GROUPS = ['job', 'slot', 'block', 'vessel'] as const
export type GateGroupBy = (typeof GATE_GROUPS)[number]

export const GATE_VIEWS = ['overview', 'land', 'forecast', 'visits', 'slots', 'groups', 'list'] as const
export type GateView = (typeof GATE_VIEWS)[number]

/** The parts of a visit, arrival to gate-out: queueing, through the gate and to the stall, being worked, driving out. */
export const GATE_PHASES = ['wait', 'in', 'work', 'out'] as const
export type GatePhase = (typeof GATE_PHASES)[number]
export type PhaseTimes = Record<GatePhase, number>

/** A visit as it stands at the display time. */
export interface GateRow {
  key: string
  bookingId: string | null
  slot: number
  stage: GateStage
  /** Through the gate, or still waiting at it, after the end of its booked slot (the `delayed` KPI's rule). */
  late: boolean
  /** How the driver kept the booking (#658); null without a booking, or where all drivers keep to theirs. */
  attendance: Attendance | null
  job: TruckTransactionKind
  truckId: string | null
  boxes: TruckVisit['boxes']
  blockId: string | null
  vesselId: string | null
  arrivedS: number | null
  /** Seconds spent in each part so far (null while still to come). */
  phases: PhaseTimes | null
  /** Queueing so far (s): the `wait` phase, and for a truck still at the gate the time since it arrived. */
  waitS: number | null
  /** Arrival to gate-out (s), or to now for a truck that is still here. */
  totalS: number | null
  /** Came with an empty because the booked job could not be done (no box or ship ready for it). */
  swapped: boolean
  gateStartS: number | null
  outS: number | null
}

export interface GateTotals {
  total: number
  stages: Record<GateStage, number>
  late: number
  /** Mean queueing time of the trucks that have turned up, the ones still waiting included (s). */
  meanWaitS: number | null
  /** Mean arrival to gate-out of the trucks that have left (s). */
  meanTotalS: number | null
}

export interface GateGroup extends GateTotals {
  /** The job, the slot number, the block or the ship; null = not known until the truck is here, or it has none. */
  key: string | null
}

export interface GateSlot extends GateTotals {
  slot: number
  fromS: number
  toS: number
}

export interface GateBook {
  booked: boolean
  slotS: number
  capPerSlot: number | null
  refused: number
  moved: number
  /** Trucks that came without a booking although the scenario takes bookings. */
  unbooked: number
  /** How the drivers kept their bookings so far (#658); null where they all do. */
  attendance: AttendanceCounts | null
  /** How long after its slot a truck may still come (#658): 0 where they all keep to it. */
  maxLateS: number
  nowS: number
  nowSlot: number
  rows: GateRow[]
  totals: GateTotals
  slots: GateSlot[]
  /** The truck places beside the gate and their shuttles now (#577), null where trucks drive to the blocks. */
  handover: TruckPlacesNow | null
  /** What trains ask of those carriers (#564), null without trains. */
  land: LandWorkData | null
}

const reached = (s: number | null, asOfS: number): boolean => s !== null && s <= asOfS

/** The truck has been seen: it is neither still to come nor a no-show. */
const hasCome = (stage: GateStage): boolean => stage !== 'due' && stage !== 'absent'

function stageOf(v: TruckVisit, asOfS: number): GateStage {
  if (!reached(v.arrivedS, asOfS)) return 'due'
  if (!reached(v.gateInS, asOfS)) return 'gate'
  return reached(v.outS, asOfS) ? 'gone' : 'inside'
}

export function totalsOf(rows: readonly GateRow[]): GateTotals {
  const stages: Record<GateStage, number> = { due: 0, gate: 0, inside: 0, gone: 0, absent: 0 }
  let late = 0
  let waitSum = 0
  let waits = 0
  let totalSum = 0
  for (const r of rows) {
    stages[r.stage]++
    if (r.late) late++
    if (r.waitS !== null) {
      waitSum += r.waitS
      waits++
    }
    if (r.stage === 'gone') totalSum += r.totalS ?? 0
  }
  return { total: rows.length, stages, late, meanWaitS: waits > 0 ? waitSum / waits : null, meanTotalS: stages.gone > 0 ? totalSum / stages.gone : null }
}

function phasesOf(v: TruckVisit, asOfS: number): PhaseTimes {
  const marks = [v.arrivedS, v.gateStartS, v.stallS, v.doneS, v.outS]
  const out: PhaseTimes = { wait: 0, in: 0, work: 0, out: 0 }
  GATE_PHASES.forEach((phase, i) => {
    if (!reached(marks[i], asOfS)) return
    out[phase] = (reached(marks[i + 1], asOfS) ? (marks[i + 1] as number) : asOfS) - (marks[i] as number)
  })
  return out
}

export function buildGateBook(data: GateBookData, asOfS: number): GateBook {
  const rows: GateRow[] = []
  let unbooked = 0
  const seen = (v: TruckVisit) => ({ windowIndex: v.slot, arrivedAtS: reached(v.arrivedS, asOfS) ? v.arrivedS : null, gateStartedAtS: reached(v.gateStartS, asOfS) ? v.gateStartS : null })
  for (const v of data.visits) {
    const attendance = v.bookingId === null || data.maxLateS === null ? null : attendanceOf(seen(v), data.slotS, data.maxLateS, asOfS)
    const stage = attendance === 'noShow' ? 'absent' : stageOf(v, asOfS)
    const here = hasCome(stage)
    if (v.bookingId === null) {
      if (!here) continue // nobody knows about a truck without a booking until it turns up
      if (data.booked) unbooked++
    }
    const slotEndS = (v.slot + 1) * data.slotS
    const phases = here ? phasesOf(v, asOfS) : null
    const passedS = reached(v.gateStartS, asOfS) ? (v.gateStartS as number) : asOfS
    rows.push({
      key: v.bookingId ?? (v.truckId as string),
      bookingId: v.bookingId,
      slot: v.slot,
      stage,
      late: v.bookingId !== null && here && passedS >= slotEndS,
      attendance,
      job: here || v.bookedTransaction === null ? v.transaction : v.bookedTransaction,
      truckId: here ? v.truckId : null,
      boxes: here ? v.boxes : [],
      blockId: reached(v.blockS, asOfS) ? v.blockId : null,
      vesselId: here ? v.vesselId : null,
      arrivedS: here ? v.arrivedS : null,
      phases,
      waitS: phases?.wait ?? null,
      totalS: phases && GATE_PHASES.reduce((n, p) => n + phases[p], 0),
      swapped: here && v.bookedTransaction !== null && v.bookedTransaction !== v.transaction,
      gateStartS: reached(v.gateStartS, asOfS) ? v.gateStartS : null,
      outS: reached(v.outS, asOfS) ? v.outS : null,
    })
  }
  const nowSlot = Math.floor(asOfS / data.slotS)
  const perSlot = new Map<number, GateRow[]>()
  for (const r of rows) {
    const list = perSlot.get(r.slot)
    if (list) list.push(r)
    else perSlot.set(r.slot, [r])
  }
  const count = data.booked ? data.slots : nowSlot + 1
  const slots = Array.from({ length: count }, (_, slot) => ({ slot, fromS: slot * data.slotS, toS: (slot + 1) * data.slotS, ...totalsOf(perSlot.get(slot) ?? []) }))
  return { booked: data.booked, slotS: data.slotS, capPerSlot: data.capPerSlot, refused: data.refused, moved: data.moved, unbooked, attendance: data.maxLateS === null ? null : countAttendance(data.visits.filter((v) => v.bookingId !== null).map(seen), data.slotS, data.maxLateS, asOfS), maxLateS: data.maxLateS ?? 0, nowS: asOfS, nowSlot, rows, totals: totalsOf(rows), slots, handover: data.handover ? placesNow(data.handover, asOfS) : null, land: data.land ?? null }
}

export function groupKeyOf(row: GateRow, by: GateGroupBy): string | null {
  if (by === 'job') return row.job
  if (by === 'slot') return String(row.slot)
  return by === 'block' ? row.blockId : row.vesselId
}

/** Rows gathered by job, slot, yard block or ship: slots in time order, the rest largest first, "not known" last. */
export function groupRows(rows: readonly GateRow[], by: GateGroupBy): GateGroup[] {
  const groups = new Map<string | null, GateRow[]>()
  for (const r of rows) {
    const key = groupKeyOf(r, by)
    const list = groups.get(key)
    if (list) list.push(r)
    else groups.set(key, [r])
  }
  return [...groups]
    .map(([key, list]) => ({ key, ...totalsOf(list) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) return a.key === b.key ? 0 : a.key === null ? 1 : -1
      return by === 'slot' ? Number(a.key) - Number(b.key) : b.total - a.total || a.key.localeCompare(b.key)
    })
}

export interface GateFilter {
  stage: GateStage | 'all' | 'late' | 'swapped' | 'cameEarly' | 'cameLate'
  /** One group picked in the summary or the slot chart. */
  group: { by: GateGroupBy; key: string | null } | null
  /** Matches the booking, truck, box, block or ship id. */
  text: string
}

export const ALL_TRUCKS: Readonly<GateFilter> = { stage: 'all', group: null, text: '' }

/** What a choice of the filter shows, beside the stages themselves. */
const SHOWS: Partial<Record<GateFilter['stage'], (r: GateRow) => boolean>> = {
  all: () => true,
  late: (r) => r.late,
  swapped: (r) => r.swapped,
  cameEarly: (r) => r.attendance === 'early',
  cameLate: (r) => r.attendance === 'late',
}

export function filterRows(rows: readonly GateRow[], f: GateFilter): GateRow[] {
  const text = f.text.trim().toLowerCase()
  return rows.filter((r) => {
    if (!SHOWS[f.stage]?.(r) && f.stage !== r.stage) return false
    if (f.group && groupKeyOf(r, f.group.by) !== f.group.key) return false
    if (!text) return true
    return [r.bookingId, r.truckId, r.blockId, r.vesselId, ...r.boxes.map((b) => b.containerId)].some((id) => id?.toLowerCase().includes(text))
  })
}

export const GATE_SORTS = ['now', 'booking', 'arrived', 'wait', 'total'] as const
export type GateSort = (typeof GATE_SORTS)[number]

/** `now` puts the trucks that are here first, the longest here on top, then the next ones due, then the latest to leave. */
export function sortRows(rows: readonly GateRow[], by: GateSort): GateRow[] {
  if (by === 'booking') return [...rows]
  const desc = (f: (r: GateRow) => number | null) => [...rows].sort((a, b) => (f(b) ?? -1) - (f(a) ?? -1))
  if (by === 'wait') return desc((r) => r.waitS)
  if (by === 'total') return desc((r) => r.totalS)
  if (by === 'arrived') return desc((r) => r.arrivedS)
  const rank: Record<GateStage, number> = { gate: 0, inside: 1, due: 2, gone: 3, absent: 4 }
  return [...rows].sort((a, b) => {
    if (a.stage !== b.stage) return rank[a.stage] - rank[b.stage]
    if (a.stage === 'due' || a.stage === 'absent') return a.slot - b.slot
    return a.stage === 'gone' ? (b.outS ?? 0) - (a.outS ?? 0) : (b.totalS ?? 0) - (a.totalS ?? 0)
  })
}

const HOUR_S = 3600
/** The pace is not worth quoting before this much of the run has gone. */
const PACE_MIN_S = 900
/** A queue shorter than this is just trucks taking their turn: no forecast. */
const QUEUE_MIN = 5
/** The gate's state by the longest wait in the queue now (s). */
const BUSY_WAIT_S = 600
const BACKED_UP_WAIT_S = 1800

/** How the gate is coping at the display time. */
export interface GatePulse {
  state: 'clear' | 'busy' | 'backed-up'
  waiting: number
  longestWaitS: number
  /** Trucks let in per hour, over the last hour (null too early in the run). */
  paceH: number | null
  /** Bookings due within the next hour (null without a booking system). */
  dueNextH: number | null
  /** With a real queue and the bookings known: growing, or the time to clear it at the present pace (s). Null while the gate is clear: it then lets in what comes, so its pace says nothing about what it could do. */
  forecast: { kind: 'growing' } | { kind: 'clearing'; inS: number } | null
}

/** Bookings due within `spanS` of now; a slot that is only partly inside counts for that part. */
export function bookedWithin(book: GateBook, spanS: number): number {
  let n = 0
  for (const r of book.rows) {
    if (r.stage !== 'due') continue
    const from = Math.max(book.nowS, r.slot * book.slotS)
    // after its slot a truck that has not come may still do so until the gate gives up on it
    const endS = (r.slot + 1) * book.slotS
    const to = endS > book.nowS ? endS : endS + book.maxLateS
    if (to > from) n += Math.min(1, Math.max(0, (book.nowS + spanS - from) / (to - from)))
  }
  return Math.round(n)
}

export function gatePulse(book: GateBook): GatePulse {
  const now = book.nowS
  const queue = book.rows.filter((r) => r.stage === 'gate' && r.gateStartS === null)
  const longestWaitS = queue.reduce((m, r) => Math.max(m, r.waitS ?? 0), 0)
  const spanS = Math.min(HOUR_S, now)
  const started = book.rows.filter((r) => r.gateStartS !== null && r.gateStartS > now - spanS).length
  const paceH = spanS >= PACE_MIN_S ? (started * HOUR_S) / spanS : null
  const state = longestWaitS >= BACKED_UP_WAIT_S ? 'backed-up' : longestWaitS >= BUSY_WAIT_S ? 'busy' : 'clear'
  const dueNextH = book.booked ? bookedWithin(book, HOUR_S) : null
  let forecast: GatePulse['forecast'] = null
  if (state !== 'clear' && queue.length >= QUEUE_MIN && paceH !== null && paceH > 0 && dueNextH !== null) {
    const gain = paceH - dueNextH
    forecast = gain > 0 ? { kind: 'clearing', inS: (queue.length / gain) * HOUR_S } : { kind: 'growing' }
  }
  return { state, waiting: queue.length, longestWaitS, paceH, dueNextH, forecast }
}

export interface MeanVisit {
  trucks: number
  phases: PhaseTimes
  totalS: number
  /** Arrival at the gate to gate-out (s) that half, and 95 in 100, of these visits did not exceed, by nearest rank. */
  p50S: number
  p95S: number
}

/** The average visit of the trucks that left in the last hour (null when none did). */
export function meanVisit(book: GateBook): MeanVisit | null {
  const left = book.rows.filter((r) => r.outS !== null && r.outS > book.nowS - HOUR_S)
  if (left.length === 0) return null
  const phases: PhaseTimes = { wait: 0, in: 0, work: 0, out: 0 }
  for (const r of left) for (const p of GATE_PHASES) phases[p] += (r.phases?.[p] ?? 0) / left.length
  const visits = left.map((r) => r.totalS ?? 0).sort((a, b) => a - b)
  return { trucks: left.length, phases, totalS: GATE_PHASES.reduce((n, p) => n + phases[p], 0), p50S: percentile(visits, 50), p95S: percentile(visits, 95) }
}

/** Something worth knowing, with the list filter that shows its trucks. */
export type GateInsight =
  /** `queued`: of the late ones, those that turned up before their slot ended, so the queue made them late. */
  | { id: 'on-time'; pct: number; late: number; queued: number }
  | { id: 'swapped'; trucks: number; of: number }
  | { id: 'worst-slot'; slot: number; waitS: number }
  | { id: 'slow-block'; blockId: string; insideS: number; meanS: number }
  | { id: 'next-peak'; slot: number; trucks: number }

/** A block needs this many finished visits, and this much more time than the average, to be called slow. */
const BLOCK_MIN_VISITS = 5
const SLOW_FACTOR = 1.25

export function gateInsights(book: GateBook): GateInsight[] {
  const out: GateInsight[] = []
  const decided = book.rows.filter((r) => r.bookingId !== null && (r.late || r.gateStartS !== null))
  const lateRows = decided.filter((r) => r.late)
  const late = lateRows.length
  const queued = lateRows.filter((r) => r.arrivedS !== null && r.arrivedS < (r.slot + 1) * book.slotS).length
  if (decided.length > 0) out.push({ id: 'on-time', pct: Math.round((100 * (decided.length - late)) / decided.length), late, queued })
  const swapped = book.rows.filter((r) => r.swapped).length
  if (swapped > 0) out.push({ id: 'swapped', trucks: swapped, of: book.rows.filter((r) => r.bookingId !== null && hasCome(r.stage)).length })
  const worst = book.slots.reduce<GateSlot | null>((w, s) => ((s.meanWaitS ?? 0) > (w?.meanWaitS ?? 0) ? s : w), null)
  if (worst?.meanWaitS && worst.meanWaitS >= BUSY_WAIT_S) out.push({ id: 'worst-slot', slot: worst.slot, waitS: worst.meanWaitS })

  const inside = (r: GateRow): number => (r.totalS ?? 0) - (r.waitS ?? 0)
  const gone = book.rows.filter((r) => r.stage === 'gone')
  const perBlock = new Map<string, { n: number; sum: number }>()
  for (const r of gone) {
    if (r.blockId === null) continue
    const b = perBlock.get(r.blockId) ?? { n: 0, sum: 0 }
    perBlock.set(r.blockId, { n: b.n + 1, sum: b.sum + inside(r) })
  }
  const meanS = gone.reduce((n, r) => n + inside(r), 0) / Math.max(1, gone.length)
  const slowest = [...perBlock].filter(([, b]) => b.n >= BLOCK_MIN_VISITS).map(([blockId, b]) => ({ blockId, insideS: b.sum / b.n })).sort((a, b) => b.insideS - a.insideS)[0]
  if (slowest && slowest.insideS >= meanS * SLOW_FACTOR) out.push({ id: 'slow-block', ...slowest, meanS })

  const next = book.slots.filter((s) => s.slot > book.nowSlot).reduce<GateSlot | null>((b, s) => (s.total > (b?.total ?? 0) ? s : b), null)
  if (book.booked && next) out.push({ id: 'next-peak', slot: next.slot, trucks: next.total })
  return out
}
