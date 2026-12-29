/**
 * Truck bookings at the gatehouse: pure TS, no Vue, no Three.js. `createGateBookReader` runs beside the engine and turns
 * the booking plan and the truck events into one `TruckVisit` per booking (or per truck that came without one);
 * `buildGateBook` turns those into what the panel shows at a display time (the engine runs ahead of the display, so
 * anything that happens later than `asOfS` is not known yet). Read-only: no engine state, event or KPI depends on it.
 */
import type { AppointmentBook, EngineEvent, TruckLegInfo } from '../engine'
import type { TruckTransactionKind } from '../scenario/types'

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
  visits: TruckVisit[]
}

/** Reads only the events added since the last call, so an open panel costs the worker next to nothing. */
export function createGateBookReader() {
  let next = 0
  let planned = false
  const visits: TruckVisit[] = []
  const byBooking = new Map<string, TruckVisit>()
  const byTruck = new Map<string, TruckVisit>()

  function take(e: EngineEvent, slotS: number): void {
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
      return
    }
    if (e.type !== 'TruckGateStarted' && e.type !== 'TruckGateIn' && e.type !== 'TruckStallAssigned' && e.type !== 'TruckGateOut') return
    const v = byTruck.get(e.payload.truckId)
    if (!v) return
    if (e.type === 'TruckGateStarted') v.gateStartS = e.t
    else if (e.type === 'TruckGateIn') v.gateInS = e.t
    else if (e.type === 'TruckGateOut') v.outS = e.t
    else {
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
      return { booked: !!book, slotS, slots: Math.max(book?.windows ?? 0, lastSlot + 1), capPerSlot: book?.capPerWindow ?? null, refused: book?.rejected ?? 0, visits }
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
    outS: null,
  }
}

/** Where a truck is, in the order it goes through them. */
export const GATE_STAGES = ['due', 'gate', 'inside', 'gone'] as const
export type GateStage = (typeof GATE_STAGES)[number]

export const GATE_GROUPS = ['job', 'slot', 'block', 'vessel'] as const
export type GateGroupBy = (typeof GATE_GROUPS)[number]

export const GATE_VIEWS = ['summary', 'slots', 'list'] as const
export type GateView = (typeof GATE_VIEWS)[number]

/** A visit as it stands at the display time. */
export interface GateRow {
  key: string
  bookingId: string | null
  slot: number
  stage: GateStage
  /** Through the gate, or still waiting at it, after the end of its booked slot (the `delayed` KPI's rule). */
  late: boolean
  job: TruckTransactionKind
  truckId: string | null
  boxes: TruckVisit['boxes']
  blockId: string | null
  vesselId: string | null
  arrivedS: number | null
  /** Gate-in to gate-out (s), once it has left. */
  turnS: number | null
}

export interface GateTotals {
  total: number
  stages: Record<GateStage, number>
  late: number
  /** Mean gate-in to gate-out of the trucks that have left (s). */
  meanTurnS: number | null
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
  /** Trucks that came without a booking although the scenario takes bookings. */
  unbooked: number
  nowSlot: number
  rows: GateRow[]
  totals: GateTotals
  slots: GateSlot[]
}

const reached = (s: number | null, asOfS: number): boolean => s !== null && s <= asOfS

function stageOf(v: TruckVisit, asOfS: number): GateStage {
  if (!reached(v.arrivedS, asOfS)) return 'due'
  if (!reached(v.gateInS, asOfS)) return 'gate'
  return reached(v.outS, asOfS) ? 'gone' : 'inside'
}

export function totalsOf(rows: readonly GateRow[]): GateTotals {
  const stages: Record<GateStage, number> = { due: 0, gate: 0, inside: 0, gone: 0 }
  let late = 0
  let turnSum = 0
  let turns = 0
  for (const r of rows) {
    stages[r.stage]++
    if (r.late) late++
    if (r.turnS !== null) {
      turnSum += r.turnS
      turns++
    }
  }
  return { total: rows.length, stages, late, meanTurnS: turns > 0 ? turnSum / turns : null }
}

export function buildGateBook(data: GateBookData, asOfS: number): GateBook {
  const rows: GateRow[] = []
  let unbooked = 0
  for (const v of data.visits) {
    const stage = stageOf(v, asOfS)
    const here = stage !== 'due'
    if (v.bookingId === null) {
      if (!here) continue // nobody knows about a truck without a booking until it turns up
      if (data.booked) unbooked++
    }
    const slotEndS = (v.slot + 1) * data.slotS
    const passedS = reached(v.gateStartS, asOfS) ? (v.gateStartS as number) : asOfS
    rows.push({
      key: v.bookingId ?? (v.truckId as string),
      bookingId: v.bookingId,
      slot: v.slot,
      stage,
      late: v.bookingId !== null && here && passedS >= slotEndS,
      job: here || v.bookedTransaction === null ? v.transaction : v.bookedTransaction,
      truckId: here ? v.truckId : null,
      boxes: here ? v.boxes : [],
      blockId: reached(v.blockS, asOfS) ? v.blockId : null,
      vesselId: here ? v.vesselId : null,
      arrivedS: here ? v.arrivedS : null,
      turnS: stage === 'gone' && v.gateInS !== null && v.outS !== null ? v.outS - v.gateInS : null,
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
  return { booked: data.booked, slotS: data.slotS, capPerSlot: data.capPerSlot, refused: data.refused, unbooked, nowSlot, rows, totals: totalsOf(rows), slots }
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
  stage: GateStage | 'all' | 'late'
  /** One group picked in the summary or the slot chart. */
  group: { by: GateGroupBy; key: string | null } | null
  /** Matches the booking, truck, box, block or ship id. */
  text: string
}

export function filterRows(rows: readonly GateRow[], f: GateFilter): GateRow[] {
  const text = f.text.trim().toLowerCase()
  return rows.filter((r) => {
    if (f.stage === 'late' ? !r.late : f.stage !== 'all' && r.stage !== f.stage) return false
    if (f.group && groupKeyOf(r, f.group.by) !== f.group.key) return false
    if (!text) return true
    return [r.bookingId, r.truckId, r.blockId, r.vesselId, ...r.boxes.map((b) => b.containerId)].some((id) => id?.toLowerCase().includes(text))
  })
}
