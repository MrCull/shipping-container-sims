/**
 * The figures of the quay crane pages (info window): what each crane is doing, how it spent the last 2 hours, and where
 * its next boxes are. Pure: `collectQuayCranes` runs in the worker over the crane logs (`worker/craneWork.ts`) and the
 * engine state, and counts only what has happened by `nowS`, the time the 3D view shows (the engine runs ahead of it).
 * The seconds agree with `engine/stsProductivity.ts`: its totals at `nowS` minus those at the start of the period.
 */
import type { CustodyKind, SimQuery, StsTimeBucket } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { CraneLog } from './craneWork'
import { addHours, byId, lastHours, lastWhere, PERIOD_S, perHour } from './infoPeriod'
import { sortRows } from './tableSort'

const NEXT_BOXES = 6

/** What a crane spends its time on. `other` is every wait but the one for a yard box, and turning the boom. */
export const CRANE_ACTIVITIES = ['move', 'hatch', 'box', 'other', 'idle'] as const
export type CraneActivity = (typeof CRANE_ACTIVITIES)[number]
export type CraneSplit = Record<CraneActivity, number>

const ACTIVITY_OF: Record<StsTimeBucket, CraneActivity> = {
  cycle: 'move',
  hatch: 'hatch',
  box: 'box',
  lashing: 'other',
  ground: 'other',
  rail: 'other',
  reposition: 'other',
  boom: 'other',
  done: 'idle',
}

export interface QuayCrane {
  id: string
  /** The time bucket it is in now, and since when; null before its first package. */
  now: { bucket: StsTimeBucket; activity: CraneActivity; sinceS: number } | null
  vesselId: string | null
  /** The work package it is on (`bay` is the internal index). */
  work: { kind: 'discharge' | 'load' | 'hatch'; bay: number; section: 'deck' | 'hold' } | null
  /** Seconds of the period per activity; they add up to the period. */
  split: CraneSplit
  /** The same in time order, clipped to the period. */
  strip: { activity: CraneActivity; fromS: number; toS: number }[]
  /** Boxes moved in the period, and in the whole run. */
  periodBoxes: number
  totalBoxes: number
  /** Lifts of the run that took two boxes at once. */
  twinLifts: number
  /** Boxes it still has to move on its vessel. */
  left: number
  /** Boxes in each of the last whole hours, oldest first; null for an hour in which it had no work at all. */
  hourly: (number | null)[]
  /** Seconds it waited for boxes in each of those hours; null as above. */
  hourlyWaitS: (number | null)[]
  /** Seconds of the period it waited for boxes, per yard block they came from (null: the box was in no block), longest first. */
  waitBlocks: { blockId: string | null; s: number }[]
  /** Its next boxes in work order, with who holds each. */
  next: NextBox[]
  /** The shuttles on a job for it now. */
  shuttles: string[]
}

export interface NextBox {
  id: string
  at: CustodyKind
  /** The block, shuttle or truck that holds it, where that says something. */
  holderId: string | null
}

export interface QuayCranesData {
  nowS: number
  /** Length of the period: `PERIOD_S`, or the time since the start when that is shorter. */
  periodS: number
  cranes: QuayCrane[]
}

const emptySplit = (): CraneSplit => ({ move: 0, hatch: 0, box: 0, other: 0, idle: 0 })

/** Seconds per activity from the crane's first package to `endS`. */
function splitUntil(log: CraneLog, endS: number): CraneSplit {
  const out = emptySplit()
  for (let i = 0; i < log.spans.length && log.spans[i].fromS < endS; i++) {
    out[ACTIVITY_OF[log.spans[i].bucket]] += Math.min(log.spans[i + 1]?.fromS ?? endS, endS) - log.spans[i].fromS
  }
  const turned = Math.min(out.move, log.booms.reduce((n, b) => n + Math.max(0, Math.min(b.toS, endS) - b.fromS), 0))
  out.move -= turned
  out.other += turned
  return out
}

/** Seconds per activity between two times; before its first package a crane is idle, so they always add up. */
export function craneSplit(log: CraneLog | undefined, fromS: number, toS: number): CraneSplit {
  const out = emptySplit()
  if (!log) return { ...out, idle: toS - fromS }
  const [before, after] = [splitUntil(log, fromS), splitUntil(log, toS)]
  for (const a of CRANE_ACTIVITIES) out[a] = after[a] - before[a]
  out.idle += Math.max(0, Math.min(log.startS, toS) - fromS)
  return out
}

/** Boxes set down after `fromS`, up to and including `toS`. The one count behind every boxes-an-hour figure. */
export const boxesMoved = (log: CraneLog, fromS: number, toS: number): number => log.moveTimes.filter((s) => s > fromS && s <= toS).length

/** The part of a split in which there was work, waits included (s). */
export const workTime = (split: CraneSplit): number => split.move + split.hatch + split.box + split.other

/** Boxes an hour over cranes, for the time they had work: having none is no reason for a low figure. Null when none had any. */
export function workRate(cranes: readonly QuayCrane[]): number | null {
  const workS = workTime(totalSplit(cranes))
  return workS >= 1 ? perHour(cranes.reduce((n, c) => n + c.periodBoxes, 0), workS) : null
}

/** The crane's spans inside a period, with the boom turns of a cycle laid over them. */
function stripOf(log: CraneLog, fromS: number, toS: number): QuayCrane['strip'] {
  const out: QuayCrane['strip'] = []
  const add = (activity: CraneActivity, a: number, b: number): void => {
    if (b <= a) return
    const last = out[out.length - 1]
    if (last?.activity === activity && last.toS === a) last.toS = b
    else out.push({ activity, fromS: a, toS: b })
  }
  add('idle', fromS, Math.min(log.startS, toS))
  log.spans.forEach((span, i) => {
    let a = Math.max(span.fromS, fromS)
    const b = Math.min(log.spans[i + 1]?.fromS ?? toS, toS)
    if (b <= a) return
    if (span.bucket === 'cycle') {
      for (const boom of log.booms) {
        if (boom.toS <= a || boom.fromS >= b) continue
        add('move', a, boom.fromS)
        add('other', Math.max(a, boom.fromS), Math.min(b, boom.toS))
        a = Math.min(b, boom.toS)
      }
    }
    add(ACTIVITY_OF[span.bucket], a, b)
  })
  return out
}

function heldAt(q: SimQuery, boxId: string, nowS: number) {
  return lastWhere(q.container(boxId).custodyHistory, (r) => r.t <= nowS)?.owner ?? null
}

/** The yard block a box is in, or was last in. */
function blockOf(q: SimQuery, boxId: string, nowS: number): string | null {
  const slot = lastWhere(q.container(boxId).custodyHistory, (r) => r.t <= nowS && r.owner.kind === 'yardSlot')
  return slot ? slot.owner.id.split(':')[0] : null
}

function waitBlocks(q: SimQuery, log: CraneLog, fromS: number, toS: number): QuayCrane['waitBlocks'] {
  const by = new Map<string | null, number>()
  log.spans.forEach((span, i) => {
    if (span.boxId === undefined) return
    const s = Math.min(log.spans[i + 1]?.fromS ?? toS, toS) - Math.max(span.fromS, fromS)
    if (s <= 0) return
    const block = blockOf(q, span.boxId, toS)
    by.set(block, (by.get(block) ?? 0) + s)
  })
  return [...by].map(([blockId, s]) => ({ blockId, s })).sort((a, b) => b.s - a.s)
}

function nextBox(q: SimQuery, id: string, nowS: number): NextBox {
  const owner = heldAt(q, id, nowS)
  const at = owner?.kind ?? 'external'
  if (at === 'yardSlot') return { id, at, holderId: owner!.id.split(':')[0] }
  if (at === 'asc') return { id, at, holderId: q.asc(owner!.id).blockId }
  return { id, at, holderId: at === 'shc' || at === 'truck' ? owner!.id : null }
}

function collectCrane(q: SimQuery, id: string, log: CraneLog | undefined, nowS: number, periodS: number, shuttles: string[]): QuayCrane {
  const fromS = nowS - periodS
  const hours = lastHours(nowS)
  const none: QuayCrane = { id, now: null, vesselId: null, work: null, split: craneSplit(log, fromS, nowS), strip: [], periodBoxes: 0, totalBoxes: 0, twinLifts: 0, left: 0, hourly: hours.map(() => null), hourlyWaitS: hours.map(() => null), waitBlocks: [], next: [], shuttles }
  if (!log || log.startS > nowS) return none

  const span = lastWhere(log.spans, (s) => s.fromS <= nowS)!
  const call = lastWhere(log.calls, (c) => c.startS <= nowS && (c.doneS === null || c.doneS > nowS)) ?? null
  const packages = call ? q.workPackages(id).filter((p) => p.vesselId === call.vesselId) : []
  const activeId = lastWhere(log.packages, (p) => p.startS <= nowS)?.id
  const active = packages.find((p) => p.id === activeId)
  const boxWork = packages
    .filter((p) => p.kind === 'discharge' || p.kind === 'load')
    .sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity) || a.seq - b.seq)
  const planned = boxWork.reduce((n, p) => n + (p.containerIds.length || (p.emptyReq?.count ?? 0)), 0)
  const doneHere = call ? log.calls.filter((c) => c.vesselId === call.vesselId).reduce((n, c) => n + log.moveTimes.slice(c.moves[0], c.moves[1] ?? undefined).filter((s) => s <= nowS).length, 0) : 0
  const next: NextBox[] = []
  for (const p of boxWork) {
    if (p.completedAt !== null && p.completedAt <= nowS) continue
    for (const boxId of p.containerIds) {
      if (next.length === NEXT_BOXES) break
      if ((log.pickedAt.get(boxId) ?? Infinity) > nowS) next.push(nextBox(q, boxId, nowS))
    }
  }
  return {
    ...none,
    now: { bucket: span.bucket, activity: ACTIVITY_OF[span.bucket], sinceS: span.fromS },
    vesselId: call?.vesselId ?? null,
    work: active ? { kind: active.kind === 'discharge' || active.kind === 'load' ? active.kind : 'hatch', bay: active.bay, section: active.section } : null,
    strip: stripOf(log, fromS, nowS),
    periodBoxes: boxesMoved(log, fromS, nowS),
    totalBoxes: boxesMoved(log, -Infinity, nowS),
    twinLifts: log.twinTimes.filter((s) => s <= nowS).length,
    left: Math.max(0, planned - doneHere),
    hourly: hours.map(({ fromS: a, toS: b }) => {
      const boxes = boxesMoved(log, a, b)
      return boxes === 0 && craneSplit(log, a, b).idle > b - a - 1 ? null : boxes
    }),
    hourlyWaitS: hours.map(({ fromS: a, toS: b }) => {
      const split = craneSplit(log, a, b)
      return split.idle > b - a - 1 ? null : split.box
    }),
    waitBlocks: waitBlocks(q, log, fromS, nowS),
    next,
  }
}

/** Every quay crane of the scenario, as it stands at `nowS` (at most the engine's own time). `shuttles`: those on a job for each (`shuttlesByCrane`). */
export function collectQuayCranes(q: SimQuery, config: Pick<ScenarioConfig, 'sts'>, logs: ReadonlyMap<string, CraneLog>, nowS: number, shuttles: ReadonlyMap<string, string[]> = new Map()): QuayCranesData {
  const periodS = Math.min(PERIOD_S, nowS)
  return { nowS, periodS, cranes: config.sts.map((s) => collectCrane(q, s.id, logs.get(s.id), nowS, periodS, shuttles.get(s.id) ?? [])) }
}

// ---- Figures over several cranes ----

export const totalSplit = (cranes: readonly QuayCrane[]): CraneSplit =>
  cranes.reduce((sum, c) => {
    for (const a of CRANE_ACTIVITIES) sum[a] += c.split[a]
    return sum
  }, emptySplit())

/** The cranes that had a ship to work on during the period: the ones an average is taken over. */
export const atWork = (data: QuayCranesData): QuayCrane[] => data.cranes.filter((c) => c.split.idle < data.periodS)

/** The average crane at work: its split in seconds and its boxes an hour, or null when none had work. */
export function averageCrane(data: QuayCranesData): { count: number; split: CraneSplit; perHour: number } | null {
  const cranes = atWork(data)
  if (cranes.length === 0) return null
  const split = totalSplit(cranes)
  for (const a of CRANE_ACTIVITIES) split[a] /= cranes.length
  return { count: cranes.length, split, perHour: workRate(cranes) ?? 0 }
}

/** Waits for boxes per yard block, all the cranes added up, longest first. */
export function totalWaitBlocks(cranes: readonly Pick<QuayCrane, 'waitBlocks'>[]): QuayCrane['waitBlocks'] {
  const by = new Map<string | null, number>()
  for (const w of cranes.flatMap((c) => c.waitBlocks)) by.set(w.blockId, (by.get(w.blockId) ?? 0) + w.s)
  return [...by].map(([blockId, s]) => ({ blockId, s })).sort((a, b) => b.s - a.s)
}

/** The same straight from the logs, for pages that need nothing else of the quay cranes. */
export const blockWaits = (q: SimQuery, logs: Iterable<CraneLog>, fromS: number, toS: number): QuayCrane['waitBlocks'] =>
  totalWaitBlocks([...logs].map((log) => ({ waitBlocks: waitBlocks(q, log, fromS, toS) })))

/** The quay cranes that wait for a yard box at `nowS`, each with the block it comes from (null: from no block). */
export const waitingForYard = (q: SimQuery, logs: Iterable<CraneLog>, nowS: number): { stsId: string; blockId: string | null }[] =>
  [...logs].flatMap((log) => {
    const boxId = lastWhere(log.spans, (s) => s.fromS <= nowS)?.boxId
    return boxId === undefined ? [] : [{ stsId: log.stsId, blockId: blockOf(q, boxId, nowS) }]
  })

/** Boxes of all the cranes in each hour; null for an hour in which none had work. */
export const totalHourly = (cranes: readonly QuayCrane[]): QuayCrane['hourly'] => addHours(cranes)

/** Seconds all the cranes together waited for boxes in each hour; null for an hour in which none had work. */
export const totalHourlyWait = (cranes: readonly QuayCrane[]): (number | null)[] => addHours(cranes.map((c) => ({ hourly: c.hourlyWaitS })))

/** The columns the table of quay cranes sorts by. */
export type CraneColumn = 'number' | 'rate' | 'waiting'

export function sortCranes(cranes: readonly QuayCrane[], by: CraneColumn, down = true): QuayCrane[] {
  const figure = { number: null, rate: (c: QuayCrane) => workRate([c]), waiting: (c: QuayCrane) => c.split.box }[by]
  return sortRows([...cranes].sort(byId), figure, down)
}
