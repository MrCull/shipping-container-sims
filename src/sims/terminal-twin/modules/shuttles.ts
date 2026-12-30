/**
 * The figures of the shuttle pages (info window): what each shuttle is doing, how it spent the last 2 hours, its jobs and
 * how far it drove. Pure: `collectShuttles` runs in the worker over the shuttle logs (`worker/shuttleWork.ts`) and counts
 * only what has happened by `nowS`, the time the 3D view shows (the engine runs ahead of it).
 */
import type { SimQuery } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { addHours, byId, lastHours, lastWhere, PERIOD_S, perHour } from './infoPeriod'
import { sortRows } from './tableSort'

/**
 * What a shuttle spends its time on: the states of `engine/shcStates.ts`, except that standing still is split by whether
 * it has a job. `wait`: it has one, but the way or the place at the yard is not free. `idle`: it has none, parked or
 * standing by; that is no wait.
 */
export const SHUTTLE_ACTIVITIES = ['carry', 'fetch', 'wait', 'idle'] as const
export type ShuttleActivity = (typeof SHUTTLE_ACTIVITIES)[number]
export type ShuttleSplit = Record<ShuttleActivity, number>

const LAST_JOBS = 6

/** One trip: a box, or two 20s at once, between a quay crane and a yard block. */
export interface JobLog {
  boxIds: string[]
  /** Off a ship to the yard; else from the yard to a crane that loads it. */
  toYard: boolean
  groundPositionId: string
  /** Its places at the yard, each from when it was given (a box can be fetched before there is one). */
  pads: { id: string; fromS: number }[]
  startS: number
  pickedS: number | null
  droppedS: number | null
  /** When the shuttle was clear and free again. */
  endS: number | null
}

/** Everything read about one shuttle, in time order. A span lasts until the next one starts. */
export interface ShuttleLog {
  id: string
  spans: { activity: ShuttleActivity; fromS: number }[]
  jobs: JobLog[]
  /** Metres driven up to `t`, one entry per stage of a trip. */
  drives: { t: number; m: number; loaded: boolean }[]
}

export interface ShuttleJob {
  boxIds: string[]
  toYard: boolean
  craneId: string
  /** Null while no place at the yard has been found for the box. */
  blockId: string | null
  startS: number
  endS: number | null
  /** The box is on the shuttle. */
  onBoard: boolean
}

export interface Shuttle {
  id: string
  now: { activity: ShuttleActivity; sinceS: number }
  /** The job it is on. */
  job: ShuttleJob | null
  /** Seconds of the period per activity; they add up to the period. */
  split: ShuttleSplit
  /** The same in time order, clipped to the period. */
  strip: { activity: ShuttleActivity; fromS: number; toS: number }[]
  /** Boxes of the jobs it finished in the period, and in the whole run. */
  periodBoxes: number
  totalBoxes: number
  /** Jobs finished in the period, and the seconds from getting each to finishing it, added up. */
  periodJobs: number
  periodJobS: number
  /** Metres driven in the period. */
  emptyM: number
  loadedM: number
  /** Boxes in each of the last whole hours, oldest first; null for an hour in which it had no job at all. */
  hourly: (number | null)[]
  /** Its last finished jobs, newest first. */
  last: ShuttleJob[]
  /** Boxes it took to or from each quay crane in the period, most first. */
  cranes: CraneBoxes[]
}

export interface CraneBoxes {
  craneId: string
  boxes: number
}

export interface ShuttlesData {
  nowS: number
  /** Length of the period: `PERIOD_S`, or the time since the start when that is shorter. */
  periodS: number
  shuttles: Shuttle[]
  /** The most shuttles that were on a job at the same moment of the period: how many were really needed. */
  mostBusy: number
}

const emptySplit = (): ShuttleSplit => ({ carry: 0, fetch: 0, wait: 0, idle: 0 })

function stripOf(log: ShuttleLog | undefined, fromS: number, toS: number): Shuttle['strip'] {
  const spans = log?.spans ?? [{ activity: 'idle' as const, fromS: 0 }]
  return spans.flatMap((span, i) => {
    const [a, b] = [Math.max(span.fromS, fromS), Math.min(spans[i + 1]?.fromS ?? toS, toS)]
    return b > a ? [{ activity: span.activity, fromS: a, toS: b }] : []
  })
}

/** Seconds per activity between two times; a shuttle that never had a job is idle, so they always add up. */
export function shuttleSplit(log: ShuttleLog | undefined, fromS: number, toS: number): ShuttleSplit {
  const out = emptySplit()
  for (const s of stripOf(log, fromS, toS)) out[s.activity] += s.toS - s.fromS
  return out
}

const ended = (job: JobLog, fromS: number, toS: number): boolean => job.endS !== null && job.endS > fromS && job.endS <= toS
const boxesOf = (jobs: readonly { boxIds: string[] }[]): number => jobs.reduce((n, j) => n + j.boxIds.length, 0)

function addCranes(list: readonly CraneBoxes[]): CraneBoxes[] {
  const by = new Map<string, number>()
  for (const c of list) by.set(c.craneId, (by.get(c.craneId) ?? 0) + c.boxes)
  return [...by].map(([craneId, boxes]) => ({ craneId, boxes })).sort((a, b) => b.boxes - a.boxes || byId({ id: a.craneId }, { id: b.craneId }))
}

/** A job as it stands at `nowS`. */
function jobAt(q: SimQuery, job: JobLog, nowS: number): ShuttleJob {
  const pad = lastWhere(job.pads, (p) => p.fromS <= nowS)
  const by = (s: number | null): boolean => s !== null && s <= nowS
  return {
    boxIds: job.boxIds,
    toYard: job.toYard,
    craneId: q.groundPosition(job.groundPositionId).stsId,
    blockId: pad ? q.wtpPad(pad.id).blockId : null,
    startS: job.startS,
    endS: by(job.endS) ? job.endS : null,
    onBoard: by(job.pickedS) && !by(job.droppedS),
  }
}

function collectShuttle(q: SimQuery, id: string, log: ShuttleLog | undefined, nowS: number, periodS: number): Shuttle {
  const fromS = nowS - periodS
  const span = log && lastWhere(log.spans, (s) => s.fromS <= nowS)
  const begun = log?.jobs.filter((j) => j.startS <= nowS) ?? []
  const done = begun.filter((j) => ended(j, -Infinity, nowS))
  const recent = done.filter((j) => ended(j, fromS, nowS))
  const current = begun[begun.length - 1]
  const driven = (loaded: boolean): number => log?.drives.reduce((n, d) => (d.loaded === loaded && d.t > fromS && d.t <= nowS ? n + d.m : n), 0) ?? 0
  return {
    id,
    now: { activity: span?.activity ?? 'idle', sinceS: span?.fromS ?? 0 },
    job: current && !ended(current, -Infinity, nowS) ? jobAt(q, current, nowS) : null,
    split: shuttleSplit(log, fromS, nowS),
    strip: stripOf(log, fromS, nowS),
    periodBoxes: boxesOf(recent),
    totalBoxes: boxesOf(done),
    periodJobs: recent.length,
    periodJobS: recent.reduce((n, j) => n + j.endS! - j.startS, 0),
    emptyM: driven(false),
    loadedM: driven(true),
    hourly: lastHours(nowS).map(({ fromS: a, toS: b }) => {
      const boxes = boxesOf(done.filter((j) => ended(j, a, b)))
      return boxes === 0 && shuttleSplit(log, a, b).idle > b - a - 1 ? null : boxes
    }),
    last: done.slice(-LAST_JOBS).reverse().map((j) => jobAt(q, j, nowS)),
    cranes: addCranes(recent.map((j) => ({ craneId: q.groundPosition(j.groundPositionId).stsId, boxes: j.boxIds.length }))),
  }
}

/** The most jobs under way at one moment between two times. A job that starts as another ends does not overlap it. */
function mostAtOnce(jobs: readonly JobLog[], fromS: number, toS: number): number {
  const steps = jobs
    .filter((j) => j.startS <= toS && (j.endS ?? Infinity) > fromS)
    .flatMap((j) => [{ t: j.startS, by: 1 }, { t: j.endS ?? Infinity, by: -1 }])
    .sort((a, b) => a.t - b.t || a.by - b.by)
  let [now, most] = [0, 0]
  for (const { t, by } of steps) {
    if (t > toS) break
    now += by
    if (t > fromS) most = Math.max(most, now, now - by) // the count before a step held at some moment of the period too
  }
  return Math.max(most, now)
}

/** Every shuttle of the scenario, as it stands at `nowS` (at most the engine's own time). */
export function collectShuttles(q: SimQuery, config: Pick<ScenarioConfig, 'shcs'>, logs: ReadonlyMap<string, ShuttleLog>, nowS: number): ShuttlesData {
  const periodS = Math.min(PERIOD_S, nowS)
  return {
    nowS,
    periodS,
    shuttles: (config.shcs ?? []).map((s) => collectShuttle(q, s.id, logs.get(s.id), nowS, periodS)),
    mostBusy: mostAtOnce([...logs.values()].flatMap((l) => l.jobs), nowS - periodS, nowS),
  }
}

/** The shuttles on a job for each quay crane at `nowS`, for the quay crane pages. */
export function shuttlesByCrane(q: SimQuery, logs: ReadonlyMap<string, ShuttleLog>, nowS: number): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const log of [...logs.values()].sort(byId)) {
    const job = lastWhere(log.jobs, (j) => j.startS <= nowS)
    if (!job || ended(job, -Infinity, nowS)) continue
    const { stsId } = q.groundPosition(job.groundPositionId)
    out.set(stsId, [...(out.get(stsId) ?? []), log.id])
  }
  return out
}

// ---- Figures over several shuttles ----

export const totalSplit = (shuttles: readonly Shuttle[]): ShuttleSplit =>
  shuttles.reduce((sum, s) => {
    for (const a of SHUTTLE_ACTIVITIES) sum[a] += s.split[a]
    return sum
  }, emptySplit())

/** The part of a split in which it had something to do, waits included (s). */
export const workTime = (split: ShuttleSplit): number => split.carry + split.fetch + split.wait

const sum = (shuttles: readonly Shuttle[], of: (s: Shuttle) => number): number => shuttles.reduce((n, s) => n + of(s), 0)

/** Boxes an hour over shuttles, for the time they had something to do. Null when they finished no job. */
export function workRate(shuttles: readonly Shuttle[]): number | null {
  const boxes = sum(shuttles, (s) => s.periodBoxes)
  return boxes > 0 ? perHour(boxes, workTime(totalSplit(shuttles))) : null
}

/** Average seconds from getting a job to finishing it, every job counting the same; null when none was finished. */
export function jobTime(shuttles: readonly Shuttle[]): number | null {
  const jobs = sum(shuttles, (s) => s.periodJobs)
  return jobs > 0 ? sum(shuttles, (s) => s.periodJobS) / jobs : null
}

/** Share (0 to 100) of the distance they drove without a box; null when none drove. */
export function emptyShare(shuttles: readonly Shuttle[]): number | null {
  const emptyM = sum(shuttles, (s) => s.emptyM)
  const m = emptyM + sum(shuttles, (s) => s.loadedM)
  return m > 0 ? (100 * emptyM) / m : null
}

/** The shuttles that had something to do during the period: the ones an average is taken over. */
export const atWork = (data: ShuttlesData): Shuttle[] => data.shuttles.filter((s) => workTime(s.split) > 0)

/** The average time split of the shuttles at work, in seconds, or null when none was. */
export function averageSplit(data: ShuttlesData): ShuttleSplit | null {
  const shuttles = atWork(data)
  if (shuttles.length === 0) return null
  const split = totalSplit(shuttles)
  for (const a of SHUTTLE_ACTIVITIES) split[a] /= shuttles.length
  return split
}

export const totalHourly = (shuttles: readonly Shuttle[]): Shuttle['hourly'] => addHours(shuttles)

/** Boxes taken to or from each quay crane, all the shuttles added up, most first. */
export const totalCranes = (shuttles: readonly Shuttle[]): CraneBoxes[] => addCranes(shuttles.flatMap((s) => s.cranes))

/** The columns the table of shuttles sorts by. */
export type ShuttleColumn = 'number' | 'boxes' | 'rate' | 'idle'

export function sortShuttles(shuttles: readonly Shuttle[], by: ShuttleColumn, down = true): Shuttle[] {
  const figure = { number: null, boxes: (s: Shuttle) => s.periodBoxes, rate: (s: Shuttle) => workRate([s]), idle: (s: Shuttle) => s.split.idle }[by]
  return sortRows([...shuttles].sort(byId), figure, down)
}
