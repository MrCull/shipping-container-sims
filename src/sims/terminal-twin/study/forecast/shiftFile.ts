/**
 * A file of recorded or made-up shifts (#665): what was known at the start of each shift and at each forecast, and apart
 * from that what came of it. Read on this computer only. A file with a mistake is refused, each mistake named with its
 * record; a record that cannot be used is left out and listed. Nothing is filled in or guessed.
 *
 * The shifts' yards are checked against the layout, but a run cannot start from them: the twin makes its own yard. The
 * forecasts in the file are the planner's, not the twin's.
 */
import { ENGINE_VERSION, blockSpecs, boxSpan, parseYardSlotId } from '../../engine'
import type { ScenarioConfig } from '../../scenario/types'
import { VESSEL_CLASSES } from '../../scenario/vesselClasses'
import { digest } from '../common'
import { REFRESH_AFTER_S } from './capture'
import { CHECKPOINTS, SPLIT_GROUPS, type Checkpoint, type ForecastData, type ForecastRow, type SplitGroup } from './types'

export const SHIFT_FILE_FORMAT = 'terminal-twin-shift-study'
export const SHIFT_FILE_VERSION = 1
/** A second forecast counts when it was made within this of one hour after the first (s). */
export const REFRESH_TOLERANCE_S = 60

/** Where a value comes from. Only `measured` outcomes make a comparison an observed one. */
export type Provenance = 'measured' | 'inferred' | 'assumed'
const PROVENANCES: readonly Provenance[] = ['measured', 'inferred', 'assumed']

/** Times are ISO 8601 with `Z` or an offset. Names and numbers of boxes, ships and drivers belong in no file: use made-up ids. */
export interface ShiftFile {
  format: typeof SHIFT_FILE_FORMAT
  version: typeof SHIFT_FILE_VERSION
  study: string
  basis: 'synthetic' | 'observed'
  /** IANA name, for the wall clock of the terminal. */
  timeZone: string
  /** One of the twin's terminals: the scenario whose quay and yard the shifts are for. */
  layout: { preset: string }
  shifts: ShiftRecord[]
  outcomes: OutcomeRecord[]
}

export interface ShiftRecord {
  id: string
  group: SplitGroup
  workload: string
  /** Second 0 of the shift, and the moment its inputs were true: the same. */
  origin: string
  asOf: string
  inventory: { provenance: Provenance; boxes: { id: string; size: '20' | '40' | '40HC'; slot: string; state?: string }[] }
  equipment: { provenance: Provenance; quayCranes: { id: string; available: boolean }[] }
  calls: { id: string; sizeClass: string; arrival: string; discharge: number; load: number; provenance: Provenance }[]
  bookings: { provenance: Provenance; trucks: { id: string; at: string; job: 'collect' | 'deliver'; box?: string }[] }
  forecasts: ForecastRecord[]
}

export interface ForecastRecord {
  call: string
  checkpoint: Checkpoint
  madeAt: string
  /** `observed` = the ship's real state at that moment was known to the planner. */
  state: 'observed' | 'simulated'
  finish: string
  cranes: number
  remainingMoves: number
  revision: number
  predictor: string
}

export interface OutcomeRecord {
  study: string
  shift: string
  call: string
  /** Only the end of the ship's cargo work is comparable; a departure is later for other reasons. */
  milestone: 'handling-complete' | 'departed'
  /** null = still at work when the record stops. */
  at: string | null
  provenance: Provenance
}

export interface FileIssue {
  /** Where in the file, such as `shifts[2].calls[0].arrival`. */
  record: string
  code: string
  message: string
}

export interface ReadShifts {
  /** null when the file has errors. */
  data: ForecastData | null
  errors: FileIssue[]
  /** Records left out, each with the reason. */
  excluded: FileIssue[]
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/

/** What clocks in `timeZone` show at a moment, as if it were UTC (ms). */
function wallClock(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms).map((p) => [p.type, Number(p.value)]))
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
}

/** How many moments have this time on the clocks of `timeZone`: 2 in the hour that comes twice, 0 in the one left out. */
export function momentsOf(wall: string, timeZone: string): number {
  const asUtc = Date.parse(`${wall}Z`)
  const offsets = new Set([-86_400_000, 86_400_000].map((d) => wallClock(asUtc + d, timeZone) - (asUtc + d)))
  return [...offsets].filter((o) => wallClock(asUtc - o, timeZone) === asUtc).length
}

class Reader {
  readonly errors: FileIssue[] = []
  readonly excluded: FileIssue[] = []
  timeZone = 'UTC'
  error(record: string, code: string, message: string): void {
    this.errors.push({ record, code, message })
  }
  leaveOut(record: string, code: string, message: string): void {
    this.excluded.push({ record, code, message })
  }
  object(v: unknown, record: string): Record<string, unknown> | null {
    if (isObject(v)) return v
    this.error(record, 'schema', 'an object is expected here')
    return null
  }
  list(v: unknown, record: string): Record<string, unknown>[] {
    if (!Array.isArray(v)) {
      this.error(record, 'schema', 'a list is expected here')
      return []
    }
    return v.filter((x, i) => this.object(x, `${record}[${i}]`) !== null)
  }
  text(v: unknown, record: string): string {
    if (typeof v === 'string' && v.trim() !== '') return v
    this.error(record, 'schema', 'text is expected here')
    return ''
  }
  whole(v: unknown, record: string, least = 0): number {
    if (typeof v === 'number' && Number.isInteger(v) && v >= least) return v
    this.error(record, 'schema', `a whole number of ${least} or more is expected here`)
    return least
  }
  oneOf<T extends string>(v: unknown, options: readonly T[], record: string): T {
    if (options.includes(v as T)) return v as T
    this.error(record, 'schema', `one of ${options.join(', ')} is expected here`)
    return options[0]
  }
  /** ms since 1970, or null with the reason noted. */
  time(v: unknown, record: string): number | null {
    const m = typeof v === 'string' ? TIME.exec(v) : null
    const ms = m ? Date.parse(m[7] ? m[0] : `${m[0]}Z`) : NaN
    // 30 February parses as 1 March: the day must come back as it was written
    if (!m || Number.isNaN(ms) || new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() !== +m[3]) {
      this.error(record, 'bad-time', 'a time such as 2028-03-01T06:00:00+01:00 is expected here')
      return null
    }
    if (m[7]) return ms
    const moments = momentsOf(m[0], this.timeZone)
    if (moments === 2) this.error(record, 'ambiguous-time', `${m[0]} comes twice in ${this.timeZone} when the clocks go back: give its offset`)
    else if (moments === 0) this.error(record, 'bad-time', `${m[0]} does not exist in ${this.timeZone}: the clocks go forward over it`)
    else this.error(record, 'no-offset', `${m[0]} has no offset: add Z or an offset such as +01:00`)
    return null
  }
  /** Notes an id that was there before. */
  once(seen: Set<string>, id: string, record: string, what: string): void {
    if (id === '') return
    if (seen.has(id)) this.error(record, 'duplicate-id', `${what} ${id} is there twice`)
    seen.add(id)
  }
}

/** Every box stands once, in cells of the layout that are free, on boxes that reach as far as it does. */
function checkInventory(r: Reader, list: Record<string, unknown>[], record: string, layout: ScenarioConfig): Set<string> {
  const blocks = new Map(blockSpecs(layout).map((b) => [b.id, b]))
  const ids = new Set<string>()
  const cells = new Map<string, string>()
  const placed: { id: string; columns: string[]; tier: number; at: string }[] = []
  list.forEach((box, i) => {
    const at = `${record}[${i}]`
    const id = r.text(box.id, `${at}.id`)
    if (ids.has(id)) r.error(at, 'duplicate-custody', `box ${id} stands in two places`)
    ids.add(id)
    if (box.state !== undefined && box.state !== 'stacked') r.error(`${at}.state`, 'unsupported', `box ${id} is ${JSON.stringify(box.state)}: only boxes stacked in the yard are supported`)
    const size = r.oneOf(box.size, ['20', '40', '40HC'] as const, `${at}.size`)
    let cell
    try {
      cell = parseYardSlotId(r.text(box.slot, `${at}.slot`))
    } catch {
      r.error(`${at}.slot`, 'bad-slot', `a slot such as B01:03-2-1 (block, bay, row, tier) is expected here`)
      return
    }
    const block = blocks.get(cell.blockId)
    const span = boxSpan(size)
    if (!block) return r.error(`${at}.slot`, 'bad-slot', `this layout has no block ${cell.blockId}`)
    if (cell.bay < 1 || cell.bay + span - 1 > block.bays || cell.row < 1 || cell.row > block.rows || cell.tier < 1 || cell.tier > block.tiers)
      return r.error(`${at}.slot`, 'bad-slot', `${String(box.slot)} is outside block ${block.id} (${block.bays} bays, ${block.rows} rows, ${block.tiers} high) for a ${size} ft box`)
    const columns = Array.from({ length: span }, (_, k) => `${block.id}|${cell.bay + k}|${cell.row}`)
    for (const c of columns) {
      const other = cells.get(`${c}|${cell.tier}`)
      if (other) r.error(`${at}.slot`, 'conflicting-custody', `boxes ${other} and ${id} stand in the same place`)
      cells.set(`${c}|${cell.tier}`, id)
    }
    placed.push({ id, columns, tier: cell.tier, at })
  })
  for (const p of placed) if (p.tier > 1 && p.columns.some((c) => !cells.has(`${c}|${p.tier - 1}`))) r.error(`${p.at}.slot`, 'bad-slot', `box ${p.id} has nothing under it`)
  return ids
}

interface ReadShift {
  id: string
  originMs: number
  calls: Set<string>
  forecasts: ForecastRow[]
}

function readShift(r: Reader, s: Record<string, unknown>, at: string, layout: ScenarioConfig, data: ForecastData): ReadShift | null {
  const before = r.errors.length
  const id = r.text(s.id, `${at}.id`)
  const group = r.oneOf(s.group, SPLIT_GROUPS, `${at}.group`)
  const workload = r.text(s.workload, `${at}.workload`)
  const origin = r.time(s.origin, `${at}.origin`)
  const asOf = r.time(s.asOf, `${at}.asOf`)
  if (origin !== null && asOf !== null && origin !== asOf) r.error(`${at}.asOf`, 'time-origin', 'the inputs must be those of the start of the shift: origin and asOf differ')
  const since = (v: unknown, where: string): number => {
    const ms = r.time(v, where)
    return ms === null || origin === null ? 0 : (ms - origin) / 1000
  }
  const provenance = (o: Record<string, unknown> | null, where: string): void => void (o && r.oneOf(o.provenance, PROVENANCES, `${where}.provenance`))

  const inventory = r.object(s.inventory, `${at}.inventory`)
  provenance(inventory, `${at}.inventory`)
  const boxes = checkInventory(r, r.list(inventory?.boxes, `${at}.inventory.boxes`), `${at}.inventory.boxes`, layout)

  const equipment = r.object(s.equipment, `${at}.equipment`)
  provenance(equipment, `${at}.equipment`)
  const cranes = new Set<string>()
  let available = 0
  r.list(equipment?.quayCranes, `${at}.equipment.quayCranes`).forEach((c, i) => {
    const where = `${at}.equipment.quayCranes[${i}]`
    const crane = r.text(c.id, `${where}.id`)
    r.once(cranes, crane, where, 'crane')
    if (!layout.sts.some((x) => x.id === crane)) r.error(`${where}.id`, 'unknown-crane', `this layout has no quay crane ${crane}`)
    if (typeof c.available !== 'boolean') r.error(`${where}.available`, 'schema', 'true or false is expected here')
    else if (c.available) available++
  })

  const calls = new Set<string>()
  const demand = r.list(s.calls, `${at}.calls`).map((c, i) => {
    const where = `${at}.calls[${i}]`
    r.once(calls, r.text(c.id, `${where}.id`), where, 'call')
    provenance(c, where)
    return [since(c.arrival, `${where}.arrival`), r.oneOf(c.sizeClass, Object.keys(VESSEL_CLASSES), `${where}.sizeClass`), r.whole(c.discharge, `${where}.discharge`), r.whole(c.load, `${where}.load`)]
  })

  const bookings = r.object(s.bookings, `${at}.bookings`)
  provenance(bookings, `${at}.bookings`)
  const trucks = new Set<string>()
  const collected = new Set<string>()
  const visits = r.list(bookings?.trucks, `${at}.bookings.trucks`).map((t, i) => {
    const where = `${at}.bookings.trucks[${i}]`
    r.once(trucks, r.text(t.id, `${where}.id`), where, 'truck')
    const job = r.oneOf(t.job, ['collect', 'deliver'] as const, `${where}.job`)
    if (t.box !== undefined) {
      const box = r.text(t.box, `${where}.box`)
      if (collected.has(box)) r.error(`${where}.box`, 'conflicting-custody', `two trucks are booked for box ${box}`)
      collected.add(box)
      if (job === 'collect' && !boxes.has(box)) r.error(`${where}.box`, 'unknown-box', `box ${box} is not in the yard at the start of the shift`)
      if (job === 'deliver' && boxes.has(box)) r.error(`${where}.box`, 'duplicate-custody', `box ${box} is in the yard already`)
    }
    return [since(t.at, `${where}.at`), job]
  })

  const made = new Set<string>()
  const forecasts: ForecastRow[] = []
  const records = r.list(s.forecasts, `${at}.forecasts`)
  records.forEach((f, i) => {
    const where = `${at}.forecasts[${i}]`
    const call = r.text(f.call, `${where}.call`)
    if (!calls.has(call)) r.error(`${where}.call`, 'unknown-call', `this shift has no call ${call}`)
    const checkpoint = r.oneOf(f.checkpoint, CHECKPOINTS, `${where}.checkpoint`)
    r.once(made, `${checkpoint} of ${call}`, where, 'forecast')
    const row: ForecastRow = {
      shift: id,
      call,
      checkpoint,
      atS: since(f.madeAt, `${where}.madeAt`),
      finishS: since(f.finish, `${where}.finish`),
      cranes: r.whole(f.cranes, `${where}.cranes`, 1),
      remainingMoves: r.whole(f.remainingMoves, `${where}.remainingMoves`),
      revision: r.whole(f.revision, `${where}.revision`),
      predictor: r.text(f.predictor, `${where}.predictor`),
    }
    if (row.atS < 0) r.error(`${where}.madeAt`, 'time-origin', 'made before the shift starts')
    if (row.finishS < row.atS) r.error(`${where}.finish`, 'bad-time', 'the forecast finish is before the forecast was made')
    if (row.cranes > available) r.error(`${where}.cranes`, 'unknown-crane', `${row.cranes} cranes, but ${available} are available`)
    const state = r.oneOf(f.state, ['observed', 'simulated'] as const, `${where}.state`)
    if (state === 'simulated' && data.basis === 'observed') {
      r.leaveOut(where, 'no-observed-state', 'made from a simulated state, which is not what the planner could see')
      data.skipped.push({ shift: id, call, checkpoint, reason: 'no-observed-state' })
      return
    }
    forecasts.push(row)
  })
  const first = new Map(forecasts.filter((f) => f.checkpoint === 'initial').map((f) => [f.call, f]))
  for (const call of calls) for (const checkpoint of CHECKPOINTS) if (!made.has(`${checkpoint} of ${call}`)) data.skipped.push({ shift: id, call, checkpoint, reason: checkpoint === 'initial' ? 'no-plan' : 'no-observed-state' })
  const kept = forecasts.filter((f) => {
    const start = first.get(f.call)
    if (f.checkpoint === 'initial' || (start && Math.abs(f.atS - start.atS - REFRESH_AFTER_S) <= REFRESH_TOLERANCE_S)) return true
    const i = records.findIndex((x) => x.call === f.call && x.checkpoint === 'refresh')
    r.leaveOut(`${at}.forecasts[${i}]`, 'not-at-checkpoint', 'not made one hour after the first forecast of this call')
    data.skipped.push({ shift: id, call: f.call, checkpoint: 'refresh', reason: 'no-observed-state' })
    return false
  })
  if (origin === null || r.errors.length > before) return null
  data.shifts.push({ id, group, day: digest([demand, visits]), workload, layout: layout.name, originMs: origin })
  data.forecasts.push(...kept)
  return { id, originMs: origin, calls, forecasts: kept }
}

/** Shifts are of one day when they start on the same date, whatever the group, or have the same ships and trucks under another name or date. */
function findDays(r: Reader, data: ForecastData): void {
  const dayOf = new Map<string, string>() // a date or a demand -> its day
  for (const s of [...data.shifts].sort((a, b) => (a.originMs as number) - (b.originMs as number))) {
    const date = new Date(wallClock(s.originMs as number, r.timeZone)).toISOString().slice(0, 10)
    const [known, other] = [dayOf.get(date), dayOf.get(s.day)]
    const day = known ?? other ?? date
    // two days that turn out to be one
    if (known !== undefined && other !== undefined) for (const [k, d] of dayOf) if (d === other) dayOf.set(k, day)
    dayOf.set(date, day)
    dayOf.set(s.day, day)
  }
  for (const s of data.shifts) s.day = dayOf.get(s.day) as string
}

/** At least one forecast that is to be judged has its measured end. */
function hasObservedComparison(data: ForecastData): boolean {
  const test = new Set(data.shifts.filter((s) => s.group === 'test').map((s) => s.id))
  return data.outcomes.some((o) => o.finishS !== null && test.has(o.shift) && data.forecasts.some((f) => f.shift === o.shift && f.call === o.call))
}

/** A ship that was done within the hour after its first forecast could have no second one: that is no gap in the record. */
function explainMissing(data: ForecastData): void {
  const first = new Map(data.forecasts.filter((f) => f.checkpoint === 'initial').map((f) => [JSON.stringify([f.shift, f.call]), f.atS]))
  const done = new Map(data.outcomes.map((o) => [JSON.stringify([o.shift, o.call]), o.finishS]))
  for (const s of data.skipped) {
    const key = JSON.stringify([s.shift, s.call])
    const [atS, finishS] = [first.get(key), done.get(key)]
    if (s.checkpoint === 'refresh' && atS !== undefined && typeof finishS === 'number' && finishS <= atS + REFRESH_AFTER_S) s.reason = 'completed-before'
  }
}

function readOutcomes(r: Reader, list: Record<string, unknown>[], shifts: Map<string, ReadShift>, data: ForecastData): void {
  const seen = new Set<string>()
  list.forEach((o, i) => {
    const at = `outcomes[${i}]`
    const [study, shiftId, call] = [r.text(o.study, `${at}.study`), r.text(o.shift, `${at}.shift`), r.text(o.call, `${at}.call`)]
    if (study !== data.study) return r.error(`${at}.study`, 'unknown-study', `this outcome is of study ${study}, not ${data.study}`)
    const shift = shifts.get(shiftId)
    if (!shift) return r.error(`${at}.shift`, 'unknown-shift', `the file has no usable shift ${shiftId}`)
    if (!shift.calls.has(call)) return r.error(`${at}.call`, 'unknown-call', `shift ${shiftId} has no call ${call}`)
    const milestone = r.oneOf(o.milestone, ['handling-complete', 'departed'] as const, `${at}.milestone`)
    const provenance = r.oneOf(o.provenance, PROVENANCES, `${at}.provenance`)
    const ms = o.at === null ? null : r.time(o.at, `${at}.at`)
    if (o.at !== null && ms === null) return
    if (milestone === 'departed') return r.leaveOut(at, 'departure-only', `only the departure of ${call} is known, not the end of its cargo work`)
    if (data.basis === 'observed' && provenance !== 'measured') return r.leaveOut(at, 'not-measured', `the end of ${call} is ${provenance}, not measured`)
    r.once(seen, `${shiftId} ${call}`, at, 'the outcome of')
    const finishS = ms === null ? null : (ms - shift.originMs) / 1000
    const open = shift.forecasts.find((f) => f.call === call && finishS !== null && f.remainingMoves > 0 && f.atS > finishS)
    if (open) return r.error(`${at}.at`, 'outcome-before-forecast', `${call} ends before its ${open.checkpoint} forecast, which still has ${open.remainingMoves} moves to do`)
    data.outcomes.push({ shift: shiftId, call, finishS })
  })
}

/** What was learned must have been known before the next group of shifts started. */
function checkOrder(r: Reader, data: ForecastData): void {
  const origin = new Map(data.shifts.map((s) => [s.id, s.originMs as number]))
  const group = new Map(data.shifts.map((s) => [s.id, s.group]))
  SPLIT_GROUPS.forEach((g, i) => {
    const known = Math.max(...data.outcomes.filter((o) => group.get(o.shift) === g && o.finishS !== null).map((o) => (origin.get(o.shift) as number) + (o.finishS as number) * 1000))
    for (const s of data.shifts)
      if (SPLIT_GROUPS.indexOf(s.group) > i && (s.originMs as number) < known)
        return r.error(`shifts[${data.shifts.indexOf(s)}].origin`, 'order', `shift ${s.id} (${s.group}) starts before the last outcome of the ${g} shifts is known`)
  })
}

/** Reads a shift file. `layoutOf` gives the scenario of a preset, or null when there is none of that name. */
export function readShiftFile(file: unknown, layoutOf: (preset: string) => ScenarioConfig | null): ReadShifts {
  const r = new Reader()
  const give = (data: ForecastData | null): ReadShifts => ({ data: r.errors.length > 0 ? null : data, errors: r.errors, excluded: r.excluded })
  const f = r.object(file, 'file')
  if (!f) return give(null)
  if (f.format !== SHIFT_FILE_FORMAT || f.version !== SHIFT_FILE_VERSION) {
    r.error('format', 'schema', `a file of format ${SHIFT_FILE_FORMAT}, version ${SHIFT_FILE_VERSION}, is expected`)
    return give(null)
  }
  const data: ForecastData = { study: r.text(f.study, 'study'), basis: r.oneOf(f.basis, ['synthetic', 'observed'] as const, 'basis'), engineVersion: ENGINE_VERSION, shifts: [], forecasts: [], skipped: [], outcomes: [] }
  const timeZone = r.text(f.timeZone, 'timeZone')
  try {
    wallClock(0, timeZone)
    r.timeZone = timeZone
  } catch {
    r.error('timeZone', 'schema', 'an IANA time zone such as Europe/Madrid is expected here')
  }
  const preset = r.text(r.object(f.layout, 'layout')?.preset, 'layout.preset')
  const layout = layoutOf(preset)
  if (!layout) {
    r.error('layout.preset', 'unknown-layout', `the twin has no scenario ${preset}`)
    return give(null)
  }
  const ids = new Set<string>()
  const shifts = new Map<string, ReadShift>()
  r.list(f.shifts, 'shifts').forEach((s, i) => {
    if (typeof s.id === 'string') r.once(ids, s.id, `shifts[${i}].id`, 'shift')
    const shift = readShift(r, s, `shifts[${i}]`, layout, data)
    if (shift) shifts.set(shift.id, shift)
  })
  // with a broken shift its outcomes would only repeat the message
  if (r.errors.length === 0) {
    findDays(r, data)
    readOutcomes(r, r.list(f.outcomes, 'outcomes'), shifts, data)
    explainMissing(data)
    if (data.basis === 'observed' && !hasObservedComparison(data)) r.error('outcomes', 'no-measured-outcome', 'an observed study needs a test shift with a forecast and the measured end of that cargo work: this file has none')
    checkOrder(r, data)
  }
  return give(data)
}
