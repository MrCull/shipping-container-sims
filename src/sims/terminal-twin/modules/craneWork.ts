/**
 * What each quay crane has done so far: pure TS, no Vue, no engine values. The worker collects the raw times from the
 * event log (`worker/craneWork.ts`) into one `CraneLog` per crane. The Crane plan view's cards read a vessel's part of it
 * (`craneWorkOn`, `craneSummary`), the quay crane pages the whole of it (`modules/quayCranes.ts`), both at the time the 3D
 * view shows, since the engine runs ahead of it.
 */
import type { StsTimeBucket } from '../engine'

/**
 * Why a crane stands still: `box` the box to load is not there, `ground` no room on the quay for a box off the ship,
 * `lashing` the hatch cover is not free yet, `rail` another crane is too close (stepping aside for it counts too).
 */
export const WAIT_KINDS = ['box', 'ground', 'lashing', 'rail'] as const
export type WaitKind = (typeof WAIT_KINDS)[number]

const WAIT_OF: Partial<Record<StsTimeBucket, WaitKind>> = { box: 'box', ground: 'ground', lashing: 'lashing', rail: 'rail', reposition: 'rail' }

/** A stretch of a crane's time in one bucket of `engine/stsProductivity.ts`; it lasts until the next span starts. */
export interface CraneSpan {
  bucket: StsTimeBucket
  fromS: number
  /** The box it waits for (`box` only). */
  boxId?: string
}

/** A crane's stay at one vessel. `spans` and `moves` are its part of the log's lists: first index, and end (null = still there). */
export interface CraneCall {
  vesselId: string
  startS: number
  doneS: number | null
  spans: [number, number | null]
  moves: [number, number | null]
}

/** Everything read about one crane, over all its vessels, in time order. */
export interface CraneLog {
  stsId: string
  /** Start of its first package of the run. */
  startS: number
  spans: CraneSpan[]
  /** Boom turns planned inside a `cycle` span (passing a vessel's bridge). */
  booms: { fromS: number; toS: number }[]
  /** Set-down time of every box, on the quay or on the ship. */
  moveTimes: number[]
  /** Lifts that took two boxes at once. */
  twinTimes: number[]
  /** When each box was lifted. */
  pickedAt: Map<string, number>
  calls: CraneCall[]
  packages: { id: string; startS: number }[]
}

export interface CraneWait {
  kind: WaitKind
  fromS: number
  /** Null while it still waits. */
  toS: number | null
}

export interface CraneWork {
  stsId: string
  /** Start of its first package on this vessel. */
  startS: number
  /** When its last move on this vessel was done, else null. */
  doneS: number | null
  /** Set-down time of every box, on the quay or on the ship. */
  moveTimes: number[]
  waits: CraneWait[]
}

/** One crane's work on one vessel, or null when it never started there. */
export function craneWorkOn(log: CraneLog, vesselId: string): CraneWork | null {
  const calls = log.calls.filter((c) => c.vesselId === vesselId)
  if (calls.length === 0) return null
  const waits: CraneWait[] = []
  for (const { spans } of calls) {
    let open: CraneWait | null = null
    for (let i = spans[0]; i < (spans[1] ?? log.spans.length); i++) {
      const kind = WAIT_OF[log.spans[i].bucket]
      const toS = log.spans[i + 1]?.fromS ?? null
      if (open && open.kind === kind) open.toS = toS
      else if (kind) waits.push((open = { kind, fromS: log.spans[i].fromS, toS }))
      else open = null
    }
  }
  const moveTimes = calls.flatMap(({ moves }) => log.moveTimes.slice(moves[0], moves[1] ?? undefined))
  return { stsId: log.stsId, startS: calls[0].startS, doneS: calls[calls.length - 1].doneS, moveTimes, waits }
}

export interface CraneSummary {
  /** Seconds at work on the vessel so far (waiting included). */
  windowS: number
  boxesPerHour: number
  /** Boxes an hour in each of the last `PACE_SLOTS` twenty minutes, oldest first. */
  pace: number[]
  waitS: number
  /** `waitS` over `windowS`, 0 to 1. */
  waitShare: number
  /** The kinds it waited for, longest first, each with its share (0 to 1) of `windowS`. */
  kinds: { kind: WaitKind; share: number }[]
}

export const PACE_SLOT_S = 1200
export const PACE_SLOTS = 16

/** The part of a wait inside a window (s). */
const overlapS = (w: CraneWait, fromS: number, toS: number): number => Math.max(0, Math.min(w.toS ?? toS, toS) - Math.max(w.fromS, fromS))

/** Seconds waited per kind between two times. */
export function waitedS(waits: readonly CraneWait[], fromS: number, toS: number): Record<WaitKind, number> {
  const out: Record<WaitKind, number> = { box: 0, ground: 0, lashing: 0, rail: 0 }
  for (const w of waits) out[w.kind] += overlapS(w, fromS, toS)
  return out
}

/** Shares of a window per wait kind, longest first; kinds it did not wait for are left out. */
export function waitShares(waits: readonly CraneWait[], fromS: number, toS: number): CraneSummary['kinds'] {
  const by = waitedS(waits, fromS, toS)
  return WAIT_KINDS.filter((kind) => by[kind] > 0)
    .map((kind) => ({ kind, share: by[kind] / (toS - fromS) }))
    .sort((a, b) => b.share - a.share)
}

/** A crane's figures at `nowS`, or null when it had not started by then. */
export function craneSummary(work: CraneWork | undefined, nowS: number): CraneSummary | null {
  if (!work || work.startS >= nowS) return null
  const endS = Math.min(nowS, work.doneS ?? nowS)
  const windowS = Math.max(1, endS - work.startS)
  const moves = work.moveTimes.filter((s) => s <= endS)
  const kinds = waitShares(work.waits, work.startS, endS)
  const waitShare = kinds.reduce((n, k) => n + k.share, 0)
  const slots = Math.min(PACE_SLOTS, Math.floor(windowS / PACE_SLOT_S))
  const pace = Array.from({ length: slots }, () => 0)
  for (const s of moves) {
    const i = slots - 1 - Math.floor((endS - s) / PACE_SLOT_S)
    if (i >= 0) pace[i] += 3600 / PACE_SLOT_S
  }
  return { windowS, boxesPerHour: (moves.length * 3600) / windowS, pace, waitS: waitShare * windowS, waitShare, kinds }
}

/** Waiting as a share of all the cranes' time on the vessel so far, or null before any has started. */
export function sharedWait(summaries: readonly (CraneSummary | null)[]): number | null {
  const seen = summaries.filter((s) => s !== null)
  const windowS = seen.reduce((n, s) => n + s.windowS, 0)
  return windowS > 0 ? seen.reduce((n, s) => n + s.waitS, 0) / windowS : null
}

/** More than this is beyond any ship-to-shore crane, so the plan cannot be caught up [A]. */
export const TOP_BOXES_PER_HOUR = 50

/** Boxes an hour a crane needs from now to finish at its first planned time, or null when no crane could do that. */
export function neededPerHour(boxesLeft: number, nowS: number, dueS: number): number | null {
  if (boxesLeft <= 0 || dueS <= nowS) return null
  const need = (boxesLeft * 3600) / (dueS - nowS)
  return need <= TOP_BOXES_PER_HOUR ? need : null
}
