/**
 * STS rail-wait classes from the event log (#417, spec #355 stage 1). Pure: events in, classes out. Every second a
 * crane spends in the `rail` bucket of `stsProductivity` is charged to one class:
 *
 * - **waiting**: the kind of the waiting crane's active work package (last WorkPackageStarted with no
 *   WorkPackageCompleted). A wait between packages goes to the next package the crane starts, flagged `preStart`;
 *   `none` when it starts none before `endS`.
 * - **blocker**: `StsWaitingForRail.blockedBy`, re-read at every re-emit. `quay-end` is its own class; a blocking crane
 *   with no active package is `idle`, else its package kind at that moment (a wait is split at every package change of
 *   the blocker).
 * - **vessel**: `same` or `other` from the two packages' vessels; `n/a` for `idle`, `quay-end` and `none`.
 *
 * A wait ends on the same event that ends the `rail` bucket (`STS_BUCKET_ENTER`, or StsBoomCompleted); a wait still
 * open at `endS` runs to `endS`. `assertRailTotals` checks the classified seconds against the rail bucket.
 * `pnpm run tt:sts <events.jsonl> --rail-classes` prints it.
 */
import type { EngineEvent } from './events'
import type { WorkPackageKind } from './state'
import { STS_BUCKET_ENTER, stsProductivity, type StsTimeBucket } from './stsProductivity'

export type RailWaitingKind = WorkPackageKind | 'none'
export type RailBlockerKind = WorkPackageKind | 'idle' | 'quay-end'
export type RailVessel = 'same' | 'other' | 'n/a'

export interface RailClassRow {
  waiting: RailWaitingKind
  /** The wait came before the waiting crane started the package it is charged to. */
  preStart: boolean
  blocker: RailBlockerKind
  vessel: RailVessel
  seconds: number
  /** Share (0..1) of all rail-wait seconds. */
  share: number
  /** Rail waits (StsWaitingForRail emits) that put any seconds in this class. */
  count: number
}

export interface StsRailClassReport {
  endS: number
  /** Classified seconds (sum over the classes). */
  totalS: number
  /** The `rail` bucket of `stsProductivity` over the same events; must equal `totalS`. */
  railBucketS: number
  /** Most seconds first. */
  classes: RailClassRow[]
  /** The five cranes with the most rail wait, each with its top class (`topS`: the crane's seconds in it). */
  cranes: { stsId: string; seconds: number; top: RailClassRow; topS: number }[]
  /** Waiting on a load package (pre-start included), blocker on a discharge package of the same vessel. */
  gate: { seconds: number; share: number }
  /** Within the gate class: the waiting crane's package bay is the lowest bay of its craneSplit range. `share` is of the gate. */
  lowestBay: { seconds: number; share: number }
}

interface Pkg {
  kind: WorkPackageKind
  vesselId: string
  bay: number | null
}

interface Wait {
  blockedBy: string
  /** Start of the open slice (s). */
  from: number
  /** Class keys this wait has already counted. */
  counted: Set<string>
}

interface Crane {
  tracked: boolean
  bucket: StsTimeBucket
  beforeBoom: StsTimeBucket
  active: Pkg | null
  wait: Wait | null
  /** Slices between packages, charged when the crane starts its next package. */
  pending: { seconds: number; blocker: RailBlockerKind; blockerVessel: string | null; wait: Wait }[]
}

const key = (w: RailWaitingKind, pre: boolean, b: RailBlockerKind, v: RailVessel) => `${w}|${pre ? 'pre' : ''}|${b}|${v}`

/** The rail-wait classes of `events` (sim-time order) up to `endS`. */
export function stsRailClasses(events: readonly EngineEvent[], endS: number): StsRailClassReport {
  const cranes = new Map<string, Crane>()
  const packages = new Map<string, Pkg>()
  /** Lowest bay of each crane's range per vessel, `${vesselId}|${stsId}`. */
  const lowest = new Map<string, number>()
  const rows = new Map<string, RailClassRow>()
  const perCrane = new Map<string, Map<string, number>>()
  let gateS = 0
  let lowestS = 0

  const crane = (id: string): Crane => {
    let c = cranes.get(id)
    if (!c) {
      c = { tracked: false, bucket: 'cycle', beforeBoom: 'cycle', active: null, wait: null, pending: [] }
      cranes.set(id, c)
    }
    return c
  }

  const charge = (stsId: string, wait: Wait, seconds: number, pkg: Pkg | null, preStart: boolean, blocker: RailBlockerKind, blockerVessel: string | null) => {
    if (seconds <= 0) return
    const waiting: RailWaitingKind = pkg?.kind ?? 'none'
    const vessel: RailVessel = !pkg || blockerVessel === null ? 'n/a' : pkg.vesselId === blockerVessel ? 'same' : 'other'
    const k = key(waiting, preStart, blocker, vessel)
    let row = rows.get(k)
    if (!row) {
      row = { waiting, preStart, blocker, vessel, seconds: 0, share: 0, count: 0 }
      rows.set(k, row)
    }
    row.seconds += seconds
    if (!wait.counted.has(k)) {
      wait.counted.add(k)
      row.count++
    }
    let mine = perCrane.get(stsId)
    if (!mine) perCrane.set(stsId, (mine = new Map()))
    mine.set(k, (mine.get(k) ?? 0) + seconds)
    if (waiting === 'load' && blocker === 'discharge' && vessel === 'same') {
      gateS += seconds
      const low = lowest.get(`${pkg!.vesselId}|${stsId}`)
      if (pkg!.bay !== null && low !== undefined && pkg!.bay === low) lowestS += seconds
    }
  }

  /** Close the open slice of `stsId`'s wait at `t` (the state since its start is still the current state). */
  const closeSlice = (stsId: string, c: Crane, t: number) => {
    const w = c.wait!
    const seconds = t - w.from
    w.from = t
    let blocker: RailBlockerKind
    let blockerVessel: string | null = null
    if (w.blockedBy === 'quay-end') blocker = 'quay-end'
    else {
      const b = cranes.get(w.blockedBy)?.active ?? null
      blocker = b?.kind ?? 'idle'
      blockerVessel = b?.vesselId ?? null
    }
    if (c.active) charge(stsId, w, seconds, c.active, false, blocker, blockerVessel)
    else if (seconds > 0) c.pending.push({ seconds, blocker, blockerVessel, wait: w })
  }

  for (const e of events) {
    if (e.t > endS) break
    const p = e.payload as Record<string, unknown>
    if (e.type === 'WorkPackageReleased') {
      packages.set(p.packageId as string, { kind: p.kind as WorkPackageKind, vesselId: p.vesselId as string, bay: (p.bay as number | undefined) ?? null })
    } else if (e.type === 'DecisionResolved' && p.decisionPoint === 'craneSplit') {
      const vesselId = (p.request as { vesselId: string }).vesselId
      for (const a of (p.reply as { assignments: { stsId: string; bays: number[] }[] }).assignments)
        if (a.bays.length > 0) lowest.set(`${vesselId}|${a.stsId}`, Math.min(...a.bays))
    }
    const stsId = p.stsId as string | undefined
    if (!stsId) continue
    const c = crane(stsId)

    if (e.type === 'WorkPackageStarted' || e.type === 'WorkPackageCompleted') {
      // a package change of this crane cuts its own wait and every wait it blocks
      for (const [id, other] of cranes) if (other.wait && (id === stsId || other.wait.blockedBy === stsId)) closeSlice(id, other, e.t)
      if (e.type === 'WorkPackageStarted') {
        const id = p.packageId as string
        c.active = packages.get(id) ?? { kind: p.kind as WorkPackageKind, vesselId: p.vesselId as string, bay: null }
        for (const s of c.pending) charge(stsId, s.wait, s.seconds, c.active, true, s.blocker, s.blockerVessel)
        c.pending = []
        if (!c.tracked) {
          c.tracked = true
          c.bucket = 'cycle'
        }
      } else c.active = null
    }
    if (!c.tracked) continue
    if (e.type === 'StsBoomStarted') c.beforeBoom = c.bucket
    const next = e.type === 'StsBoomCompleted' ? (c.beforeBoom === 'done' ? 'done' : 'cycle') : STS_BUCKET_ENTER[e.type]
    if (!next) continue
    if (c.wait) {
      closeSlice(stsId, c, e.t)
      c.wait = null
    }
    c.bucket = next
    if (next === 'rail') c.wait = { blockedBy: (p.blockedBy as string | undefined) ?? 'quay-end', from: e.t, counted: new Set() }
  }
  for (const [id, c] of cranes) {
    if (c.wait) closeSlice(id, c, endS)
    for (const s of c.pending) charge(id, s.wait, s.seconds, null, true, s.blocker, s.blockerVessel)
  }

  const classes = [...rows.values()].sort((a, b) => b.seconds - a.seconds)
  const totalS = classes.reduce((n, r) => n + r.seconds, 0)
  for (const r of classes) r.share = totalS > 0 ? r.seconds / totalS : 0
  const craneRows = [...perCrane.entries()]
    .map(([stsId, m]) => {
      let seconds = 0
      let topKey = ''
      for (const [k, s] of m) {
        seconds += s
        if (!topKey || s > m.get(topKey)!) topKey = k
      }
      return { stsId, seconds, top: rows.get(topKey)!, topS: m.get(topKey)! }
    })
    .sort((a, b) => b.seconds - a.seconds || a.stsId.localeCompare(b.stsId))
    .slice(0, 5)
  return {
    endS,
    totalS,
    railBucketS: stsProductivity(events, endS).total.buckets.rail,
    classes,
    cranes: craneRows,
    gate: { seconds: gateS, share: totalS > 0 ? gateS / totalS : 0 },
    lowestBay: { seconds: lowestS, share: gateS > 0 ? lowestS / gateS : 0 },
  }
}

/** Throws when the classified seconds differ from the `rail` bucket (a classifier bug, never a rounding gap). */
export function assertRailTotals(r: StsRailClassReport): void {
  if (Math.abs(r.totalS - r.railBucketS) > 1e-6 * Math.max(1, r.railBucketS))
    throw new Error(`rail classes: classified ${r.totalS.toFixed(3)} s but the rail bucket holds ${r.railBucketS.toFixed(3)} s`)
}

const pct = (x: number) => `${(100 * x).toFixed(1)}%`

/** Plain-text report (the `tt:sts --rail-classes` output). */
export function formatStsRailClasses(r: StsRailClassReport): string {
  const cls = (c: RailClassRow) => `${c.waiting}${c.preStart ? ' (pre-start)' : ''} / ${c.blocker} / ${c.vessel}`
  const lines = [`Rail wait classes to ${Math.round(r.endS)} s: ${Math.round(r.totalS)} s in all (rail bucket ${Math.round(r.railBucketS)} s)`]
  lines.push(['waiting'.padEnd(15), 'pre-start'.padEnd(11), 'blocker'.padEnd(15), 'vessel'.padEnd(8), 'seconds'.padStart(11), 'share'.padStart(8), 'count'.padStart(8)].join(''))
  for (const c of r.classes)
    lines.push(
      [c.waiting.padEnd(15), (c.preStart ? 'yes' : '').padEnd(11), c.blocker.padEnd(15), c.vessel.padEnd(8), String(Math.round(c.seconds)).padStart(11), pct(c.share).padStart(8), String(c.count).padStart(8)].join(''),
    )
  lines.push('', 'Top cranes by rail wait:')
  for (const c of r.cranes) lines.push(`  ${c.stsId.padEnd(8)}${String(Math.round(c.seconds)).padStart(9)} s   top: ${cls(c.top)} (${Math.round(c.topS)} s)`)
  lines.push('', `Gate share: ${pct(r.gate.share)} (${Math.round(r.gate.seconds)} s; waiting load incl. pre-start, blocker discharge, same vessel)`)
  lines.push(`Lowest-bay share: ${pct(r.lowestBay.share)} of the gate (${Math.round(r.lowestBay.seconds)} s; waiting crane at the lowest bay of its range)`)
  return lines.join('\n')
}
