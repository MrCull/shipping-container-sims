/**
 * The figures of the yard crane pages (info window): what each crane is doing, how it spent the last 2 hours, how much of
 * that was digging boxes out, and which jobs wait in its block. Pure: `collectYardCranes` runs in the worker over the
 * yard log (`worker/yardCraneWork.ts`) and the engine state, and counts only what has happened by `nowS`, the time the 3D
 * view shows (the engine runs ahead of it). Jobs and their time agree with the series `asc.jobs` and `asc.cycle-time-s`.
 */
import { ascIdOf, type SimQuery } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { CraneLog } from './craneWork'
import { addHours, byId, lastHours, lastWhere, PERIOD_S, perHour } from './infoPeriod'
import { blockWaits } from './quayCranes'
import { sortRows } from './tableSort'
import { jobNumber, type YardCraneLog, type YardLog, type YardSpan, type YardTask } from './yardCraneWork'

/** What a yard crane spends its time on. `clear` is stepping aside for the block's other crane, `idle` has no work. */
export const YARD_ACTIVITIES = ['ship', 'truck', 'train', 'dig', 'clear', 'idle'] as const
export type YardActivity = (typeof YARD_ACTIVITIES)[number]
export type YardSplit = Record<YardActivity, number>

const ACTIVITY_OF: Record<YardSpan['task'], YardActivity> = { stack: 'ship', fetch: 'ship', unload: 'truck', load: 'truck', offTrain: 'train', toTrain: 'train', dig: 'dig', clear: 'clear' }

/** The end of the block a crane works from; null in a block with one crane, which does it all. */
export type YardEnd = 'wstp' | 'lstp' | null

export interface YardCrane {
  id: string
  blockId: string
  end: YardEnd
  /** What it is doing, and since when; without a task it has no work. */
  now: { task: YardSpan['task'] | null; activity: YardActivity; sinceS: number; boxId: string | null; truckId: string | null; forBoxId: string | null }
  /** Seconds of the period per activity; they add up to the period. */
  split: YardSplit
  /** The same in time order, clipped to the period. */
  strip: { activity: YardActivity; fromS: number; toS: number }[]
  /** Jobs finished in the period (digging out a box is a job), the seconds they took, and jobs since the start. */
  jobs: number
  jobS: number
  totalJobs: number
  /** Jobs, and digging lifts, in each of the last whole hours, oldest first; null for an hour without any work. */
  hourly: (number | null)[]
  hourlyDigs: (number | null)[]
}

export interface WaitingJob {
  boxId: string
  task: Exclude<YardTask, 'dig'>
  truckId: string | null
  /** Since when a crane could have started it. */
  sinceS: number
  /** Boxes that still have to be dug out before it. */
  toDig: number
}

/** Whether a crane at this end of the block does a job; the only crane of a block does every job. */
export const worksJob = (end: YardEnd, j: Pick<WaitingJob, 'task'>): boolean => end === null || (j.task === 'fetch' || j.task === 'stack') === (end === 'wstp')

export interface YardCraneBlock {
  id: string
  /** Seconds quay cranes stood waiting in the period for boxes from this block. */
  waitS: number
  /** Jobs no crane has started yet, oldest first. */
  waiting: WaitingJob[]
}

export interface YardCranesData {
  nowS: number
  /** Length of the period: `PERIOD_S`, or the time since the start when that is shorter. */
  periodS: number
  cranes: YardCrane[]
  blocks: YardCraneBlock[]
  /** Digging lifts of all the cranes since the start. */
  digLifts: number
}

const emptySplit = (): YardSplit => ({ ship: 0, truck: 0, train: 0, dig: 0, clear: 0, idle: 0 })

export function yardCraneIds(config: Pick<ScenarioConfig, 'yard'>): { id: string; blockId: string; end: YardEnd }[] {
  const n = config.yard?.ascsPerBlock ?? 1
  return (config.yard?.blocks ?? []).flatMap((b) => Array.from({ length: n }, (_, i) => ({ id: ascIdOf(b.id, i + 1), blockId: b.id, end: n === 1 ? null : i === 0 ? ('wstp' as const) : ('lstp' as const) })))
}

/** What a crane did between two times, in time order and without holes: between its spans it had no work. */
function stripOf(spans: readonly YardSpan[], fromS: number, toS: number): YardCrane['strip'] {
  const out: YardCrane['strip'] = []
  let at = fromS
  const add = (activity: YardActivity, untilS: number): void => {
    if (untilS <= at) return
    out.push({ activity, fromS: at, toS: untilS })
    at = untilS
  }
  for (const s of spans) {
    if (s.fromS >= toS) break
    if ((s.toS ?? toS) <= fromS) continue
    add('idle', s.fromS)
    add(ACTIVITY_OF[s.task], Math.min(s.toS ?? toS, toS))
  }
  add('idle', toS)
  return out
}

/** Seconds per activity between two times; they add up to the time between. */
export function yardSplit(log: YardCraneLog | undefined, fromS: number, toS: number): YardSplit {
  const out = emptySplit()
  for (const s of stripOf(log?.spans ?? [], fromS, toS)) out[s.activity] += s.toS - s.fromS
  return out
}

/** Digging lifts after `fromS`, up to and including `toS`: a box counts once it stands in its new place. */
export const digLifts = (log: YardCraneLog | undefined, fromS: number, toS: number): number => (log?.digTimes ?? []).filter((s) => s > fromS && s <= toS).length

/** Jobs finished after `fromS`, up to and including `toS`. */
const jobsDone = (log: YardCraneLog | undefined, fromS: number, toS: number): YardSpan[] => (log?.spans ?? []).filter((s) => s.task !== 'clear' && s.toS !== null && s.toS > fromS && s.toS <= toS)

function collectCrane(who: ReturnType<typeof yardCraneIds>[number], log: YardCraneLog | undefined, nowS: number, periodS: number): YardCrane {
  const fromS = nowS - periodS
  const span = lastWhere(log?.spans ?? [], (s) => s.fromS <= nowS)
  const busy = span && (span.toS === null || span.toS > nowS) ? span : null
  const done = jobsDone(log, fromS, nowS)
  const hours = lastHours(nowS).map((h) => ({ ...h, work: yardSplit(log, h.fromS, h.toS).idle < h.toS - h.fromS - 1e-6 }))
  return {
    ...who,
    now: busy
      ? { task: busy.task, activity: ACTIVITY_OF[busy.task], sinceS: busy.fromS, boxId: busy.boxId, truckId: busy.truckId, forBoxId: busy.forBoxId }
      : { task: null, activity: 'idle', sinceS: span?.toS ?? 0, boxId: null, truckId: null, forBoxId: null },
    split: yardSplit(log, fromS, nowS),
    strip: stripOf(log?.spans ?? [], fromS, nowS),
    jobs: done.length,
    jobS: done.reduce((n, s) => n + s.toS! - s.fromS, 0),
    totalJobs: jobsDone(log, -Infinity, nowS).length,
    hourly: hours.map((h) => (h.work ? jobsDone(log, h.fromS, h.toS).length : null)),
    hourlyDigs: hours.map((h) => (h.work ? digLifts(log, h.fromS, h.toS) : null)),
  }
}

/** The jobs of a block that no crane had started at `nowS`, though the engine may be past that already. Digging shows with the job it is for. */
function waitingJobs(q: SimQuery, log: YardLog, spans: readonly YardSpan[], blockId: string, nowS: number): WaitingJob[] {
  const later = spans.filter((s) => s.fromS > nowS)
  const open = q.ascJobs().filter((j) => j.blockId === blockId && j.ascId === null && j.kind !== 'rehandle')
  const jobs = [
    ...later.map((s) => ({ id: s.jobId!, boxId: s.boxId!, task: s.task, truckId: s.truckId })),
    ...open.map((j) => {
      const truckId = j.truckId ?? (j.landPad ? (log.truckOf.get(j.containerId) ?? null) : null)
      const inwards = j.kind !== 'retrieve'
      return { id: j.id, boxId: j.containerId, task: truckId ? (inwards ? 'unload' : 'load') : j.landPad ? (inwards ? 'offTrain' : 'toTrain') : inwards ? 'stack' : 'fetch', truckId } as const
    }),
  ]
  const besideGate = q.landCarriers().length > 0
  const since = (j: (typeof jobs)[number]): number => {
    if (j.truckId !== null && besideGate) return (j.task === 'unload' ? log.padAt.get(j.boxId) : log.truckInAt.get(j.truckId)) ?? Infinity
    if (j.truckId !== null) return log.stallAt.get(j.truckId) ?? Infinity
    if (j.task === 'stack' || j.task === 'offTrain') return log.padAt.get(j.boxId) ?? Infinity
    const n = jobNumber(j.id)
    return Math.min(log.calledAt.get(j.boxId) ?? Infinity, log.numbers.find((x) => x.n >= n)?.t ?? Infinity)
  }
  return jobs
    .flatMap((j) => (j.task === 'dig' || j.task === 'clear' ? [] : [{ ...j, task: j.task, sinceS: since(j) }]))
    .filter((j) => j.sinceS <= nowS)
    .sort((a, b) => a.sinceS - b.sinceS || jobNumber(a.id) - jobNumber(b.id))
    .map((j) => {
      const dig = log.digs.get(j.id)
      const left = dig && dig.t <= nowS ? dig.boxIds.filter((id) => !spans.some((s) => s.task === 'dig' && s.boxId === id && s.fromS >= dig.t && s.toS !== null && s.toS <= nowS)) : []
      return { boxId: j.boxId, task: j.task, truckId: j.truckId, sinceS: j.sinceS, toDig: left.length }
    })
}

/** Every yard crane of the scenario, as it stands at `nowS` (at most the engine's own time). */
export function collectYardCranes(q: SimQuery, config: Pick<ScenarioConfig, 'yard'>, log: YardLog, quayLogs: ReadonlyMap<string, CraneLog>, nowS: number): YardCranesData {
  const periodS = Math.min(PERIOD_S, nowS)
  const ids = yardCraneIds(config)
  const waits = blockWaits(q, quayLogs.values(), nowS - periodS, nowS)
  return {
    nowS,
    periodS,
    cranes: ids.map((who) => collectCrane(who, log.cranes.get(who.id), nowS, periodS)),
    digLifts: ids.reduce((n, c) => n + digLifts(log.cranes.get(c.id), -Infinity, nowS), 0),
    blocks: [...new Set(ids.map((c) => c.blockId))].map((id) => {
      const spans = ids.filter((c) => c.blockId === id).flatMap((c) => log.cranes.get(c.id)?.spans ?? [])
      return { id, waitS: waits.find((w) => w.blockId === id)?.s ?? 0, waiting: waitingJobs(q, log, spans, id, nowS) }
    }),
  }
}

// ---- Figures over several cranes ----

/** The cranes with a job in hand now; stepping aside for the block's other crane is none. */
export const busyYardCranes = (cranes: readonly YardCrane[]): YardCrane[] => cranes.filter((c) => c.now.task !== null && c.now.task !== 'clear')

export const totalYardSplit = (cranes: readonly YardCrane[]): YardSplit =>
  cranes.reduce((sum, c) => {
    for (const a of YARD_ACTIVITIES) sum[a] += c.split[a]
    return sum
  }, emptySplit())

/** Jobs an hour over cranes, for the time they had work: having none is no reason for a low figure. Null when none had any. */
export function yardJobRate(cranes: readonly YardCrane[]): number | null {
  const s = totalYardSplit(cranes)
  const workS = s.ship + s.truck + s.train + s.dig + s.clear
  return workS >= 1 ? perHour(cranes.reduce((n, c) => n + c.jobs, 0), workS) : null
}

/** Seconds of the average job, or null when none was finished. */
export function yardJobTime(cranes: readonly YardCrane[]): number | null {
  const jobs = cranes.reduce((n, c) => n + c.jobs, 0)
  return jobs > 0 ? cranes.reduce((n, c) => n + c.jobS, 0) / jobs : null
}

/**
 * The average crane at one end of the blocks, over those that had work in the period, or null when none had. The ends are
 * never mixed: WSTP cranes dig far more than LSTP cranes, so an average of both would make every WSTP crane look bad.
 */
export function averageYardCrane(data: YardCranesData, end: YardEnd): { count: number; split: YardSplit; perHour: number; jobS: number | null; jobs: number } | null {
  const cranes = data.cranes.filter((c) => c.end === end && c.split.idle < data.periodS)
  if (cranes.length === 0) return null
  const split = totalYardSplit(cranes)
  for (const a of YARD_ACTIVITIES) split[a] /= cranes.length
  return { count: cranes.length, split, perHour: yardJobRate(cranes) ?? 0, jobS: yardJobTime(cranes), jobs: cranes.reduce((n, c) => n + c.jobs, 0) / cranes.length }
}

/** Jobs, or digging lifts, of all the cranes in each hour; null for an hour in which none had work. */
export const totalYardHourly = (cranes: readonly YardCrane[], of: 'hourly' | 'hourlyDigs'): (number | null)[] => addHours(cranes.map((c) => ({ hourly: c[of] })))

/** The columns the tables of yard cranes sort by. */
export type YardCraneColumn = 'number' | 'jobs' | 'digging'

export function sortYardCranes(cranes: readonly YardCrane[], by: YardCraneColumn, down = true): YardCrane[] {
  const figure = { number: null, jobs: (c: YardCrane) => c.jobs, digging: (c: YardCrane) => c.split.dig }[by]
  return sortRows([...cranes].sort(byId), figure, down)
}
