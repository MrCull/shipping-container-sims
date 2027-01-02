/**
 * Rail walk (#423), pure: walks the planned packages of cranes that share a rail, so a crane that must wait for a
 * neighbour starts later and the wait is counted. It follows the engine's rail rules (`subsystems/rail.ts`): a crane
 * reserves the stretch from where it stands to its bay (and to the laydown bay for a hatch cover), neighbours'
 * reservations stay `spacingM` apart, and a crane with nothing to do steps aside.
 */
import type { CranePlanLaydown } from '../decisions/types'
import type { PlanPaceConfig } from '../../scenario/types'
import { travelTime, type AxisProfile } from '../kinematics'
import { boxWait, estimateTimes, isHatch, passTime, workTime, type EstimatedPackage, type EstimatorParams } from './estimate'
import { claimSite, laydownX, type LaydownSites } from './laydown'
import type { ConflictWindow, PackageTime, PlanPackage } from './types'

export interface RailCrane {
  stsId: string
  railIndex: number
  x: number
  /** When it can start its first package (s), its boom down. */
  readyS: number
  /** Its boom is up now: a bridge or funnel on its first trip costs no raise. */
  boomUp?: boolean
  /** Pace of its work: the estimator inputs of its vessel. */
  params: EstimatorParams
  /** `liftX`: where the crane stands for the outermost boxes of the package; absent = at the middle of the bay. */
  packages: readonly (EstimatedPackage & Pick<PlanPackage, 'bayX'> & { liftX?: { lo: number; hi: number } })[]
  /** Its vessel (null = free): hatch covers of the same bay number on two vessels are different hatches. */
  vesselId: string | null
}

/** A hatch cover on the quay when the walk starts, in the order they were set down. */
export interface LaidPanel {
  hatch: string
  /** Index of its laydown bay. */
  site: number
}

export const hatchKey = (vesselId: string | null, bay: number): string => `${vesselId}:${bay}`

export interface RailWalk {
  /** Per crane id, the predicted time of each of its packages, waits included. */
  times: Record<string, PackageTime[]>
  /** Every predicted wait of a crane for a neighbour. */
  waits: ConflictWindow[]
}

interface Walker {
  crane: RailCrane
  x: number
  /** Reserved stretch. */
  lo: number
  hi: number
  next: number
  /** Busy (working, travelling or stepping aside) until then, at its present pace. */
  freeS: number
  /** Loading: seconds one lift takes with the usual box waits (0 = not loading), and how many of them are those waits. */
  loadLiftS: number
  boxWaitS: number
  /** Discharging: boxes per hour it sends to the yard (0 = not discharging). */
  dischargePerHour: number
  /** Loading: the pace now, 1 = the usual waits; less while more cranes load than the terminal can feed. */
  pace: number
  /** When the reservation shrinks to `x` (null: it already has). */
  releaseS: number | null
  /** Boom up: seconds its next trip still spends on lowering it (null = boom down). */
  lowerS: number | null
  waitFrom: number | null
  waitFor: Walker | null
  /** Where the work it waits to start reaches (its bay, and the laydown bay of a hatch cover). */
  wantLo: number
  wantHi: number
  startS: number
}

const EPS = 1e-6

/** Share of the nominal cycle from reaching the bay to picking the box, when the engine releases the rail. */
const PICK_SHARE = 0.25

const STEPS_PER_PACKAGE = 20

/** Cranes at work from which a load waits the usual (measured) time for its boxes. */
const USUAL_CRANES = 3

/** However many cranes discharge, loading keeps this share of the supply. */
const MIN_SUPPLY_SHARE = 0.2

/** How fast the yard and the shuttles feed all loading cranes together. */
export interface LoadSupply extends Pick<PlanPaceConfig, 'loadBoxesPerHour' | 'dischargeLoadShare'> {
  /** Cranes a vessel at its berth will soon take but that have no plan yet. */
  expectedCranes: number
  /** Boxes per hour one of those discharges. */
  dischargePerHour: number
}

export function walkRail(gantry: AxisProfile, supply: LoadSupply, spacingM: number, laydown: CranePlanLaydown, cranes: readonly RailCrane[], laid: readonly LaidPanel[] = []): RailWalk {
  const line: Walker[] = [...cranes]
    .sort((a, b) => a.railIndex - b.railIndex)
    .map((c) => ({ crane: c, x: c.x, lo: c.x, hi: c.x, next: 0, freeS: c.readyS, loadLiftS: 0, boxWaitS: 0, dischargePerHour: 0, pace: 1, releaseS: null, lowerS: c.boomUp ? 0 : null, waitFrom: null, waitFor: null, wantLo: c.x, wantHi: c.x, startS: c.readyS }))
  const out: RailWalk = { times: Object.fromEntries(cranes.map((c) => [c.stsId, []])), waits: [] }
  const sites: LaydownSites = new Map()
  const stacks = new Map<string, number[]>()
  const setDown = (hatch: string, site: number) => {
    sites.set(site, { hatch, count: (sites.get(site)?.count ?? 0) + 1 })
    stacks.set(hatch, [...(stacks.get(hatch) ?? []), site])
  }
  const pickUp = (hatch: string, site: number) => {
    const at = sites.get(site)
    if (at && --at.count <= 0) sites.delete(site)
    stacks.get(hatch)?.pop()
  }
  for (const p of laid) setDown(p.hatch, p.site)

  const idle = (w: Walker, now: number) => w.freeS <= now + EPS && w.releaseS === null && (w.next >= w.crane.packages.length || w.waitFrom !== null)

  /** Clear `lo..hi` for the walker at `i`: null when free, else the neighbour in the way (asked to step aside if it can). */
  const blocker = (i: number, lo: number, hi: number, now: number): Walker | null => {
    for (const side of [-1, 1] as const) {
      const n = line[i + side]
      if (!n || (side < 0 ? n.hi + spacingM <= lo + EPS : hi + spacingM <= n.lo + EPS)) continue
      stepAside(i + side, side, side < 0 ? lo - spacingM : hi + spacingM, now)
      return n
    }
    return null
  }

  /** Move an idle crane out to `edge`, and the idle cranes behind it first. */
  function stepAside(i: number, side: -1 | 1, edge: number, now: number): void {
    const w = line[i]
    if (!idle(w, now)) return
    // a waiting crane whose own bay already clears the way goes there by itself
    if (w.waitFrom !== null && (side < 0 ? w.wantHi <= edge + EPS : w.wantLo >= edge - EPS)) return
    const behind = line[i + side]
    if (behind && (side < 0 ? behind.hi + spacingM > edge + EPS : edge + spacingM > behind.lo + EPS)) {
      stepAside(i + side, side, edge + side * spacingM, now)
      return
    }
    w.lo = Math.min(w.x, edge)
    w.hi = Math.max(w.x, edge)
    // past a bridge or funnel it raises its boom and keeps it up until its next work
    const passS = w.lowerS === null ? passTime(w.crane.params, w.crane.stsId, w.x, edge) : 0
    if (passS > 0) w.lowerS = passS / 2
    w.freeS = w.releaseS = now + travelTime(edge - w.x, gantry) + passS / 2
    w.x = edge
  }

  const start = (i: number, now: number): boolean => {
    const w = line[i]
    const p = w.crane.packages[w.next]
    const hatch = hatchKey(w.crane.vesselId, p.bay)
    let site: number | null = null
    if (p.kind === 'hatch-remove') site = claimSite(sites, { hatch, x: p.bayX }, laydown, w.crane.params.boom?.[w.crane.stsId]?.obstacles)
    else if (p.kind === 'hatch-replace') site = stacks.get(hatch)?.slice(-1)[0] ?? null
    const also = site === null ? p.bayX : laydownX(laydown, site)
    const reach = p.liftX ?? { lo: p.bayX, hi: p.bayX }
    const lo = Math.min(w.x, reach.lo, also)
    const hi = Math.max(w.x, reach.hi, also)
    const by = blocker(i, lo, hi, now)
    if (by) {
      w.wantLo = Math.min(reach.lo, also)
      w.wantHi = Math.max(reach.hi, also)
      if (w.waitFrom === null) {
        w.waitFrom = now
        w.waitFor = by
      }
      return false
    }
    if (w.waitFrom !== null) {
      const other = w.waitFor as Walker
      const [a, b] = other.crane.railIndex < w.crane.railIndex ? [other, w] : [w, other]
      if (now > w.waitFrom + EPS)
        out.waits.push({ stsA: a.crane.stsId, stsB: b.crane.stsId, waiting: w.crane.stsId, obstacle: other.crane.vesselId !== null && other.crane.vesselId !== w.crane.vesselId, fromS: w.waitFrom, toS: now, xA: a.x, xB: b.x })
      w.waitFrom = null
      w.waitFor = null
    }
    if (site !== null) {
      if (p.kind === 'hatch-remove') setDown(hatch, site)
      else pickUp(hatch, site)
    }
    const boomS = w.lowerS ?? passTime(w.crane.params, w.crane.stsId, w.x, p.bayX)
    w.lowerS = null
    const travel = (Math.abs(p.bayX - w.x) > EPS ? travelTime(p.bayX - w.x, gantry) : 0) + boomS
    const work = workTime(w.crane.params, w.crane.stsId, p, w.crane.packages[w.next - 1])
    const end = now + travel + work
    w.loadLiftS = p.kind === 'load' && p.moves > 0 ? work / p.moves : 0
    w.boxWaitS = w.loadLiftS > 0 ? boxWait(w.crane.params, p) / p.moves : 0
    w.dischargePerHour = p.kind === 'discharge' && work > 0 ? (p.moves * 3600) / work : 0
    w.pace = 1
    out.times[w.crane.stsId].push({ startS: w.startS, endS: end })
    w.lo = lo
    w.hi = hi
    w.x = p.bayX
    w.releaseS = isHatch(p) ? end : Math.min(end, now + travel + PICK_SHARE * w.crane.params.cycleS)
    w.freeS = end
    w.startS = end
    w.next++
    return true
  }

  /**
   * Share the terminal's supply of load boxes between the cranes loading now: a crane's end moves with its pace.
   * Discharge goes first (it was never seen waiting) and uses up part of the supply. Cranes still expected on the quay
   * count as half loading, half discharging.
   */
  const shareSupply = (now: number): void => {
    const busy = line.filter((w) => w.freeS > now + EPS)
    const loading = busy.filter((w) => w.loadLiftS > 0)
    if (loading.length === 0) return
    const expected = supply.expectedCranes / 2
    const dischargePerHour = busy.reduce((n, w) => n + w.dischargePerHour, expected * supply.dischargePerHour)
    const left = Math.max(MIN_SUPPLY_SHARE * supply.loadBoxesPerHour, supply.loadBoxesPerHour - supply.dischargeLoadShare * dischargePerHour)
    // a crane on its own hardly waits for boxes: the waits come from sharing the yard cranes and the shuttles
    const sharing = Math.min(1, (busy.length + supply.expectedCranes - 1) / (USUAL_CRANES - 1))
    const shareS = ((loading.length + expected) * 3600) / left
    for (const w of loading) {
      const pace = w.loadLiftS / Math.max(shareS, w.loadLiftS - (1 - sharing) * w.boxWaitS)
      if (Math.abs(pace - w.pace) < EPS) continue
      w.freeS = now + ((w.freeS - now) * w.pace) / pace
      w.pace = pace
      w.startS = w.freeS
      const mine = out.times[w.crane.stsId]
      mine[mine.length - 1].endS = w.freeS
    }
  }

  let now = Math.min(...line.map((w) => w.freeS))
  // every package takes a few steps; the cap only guards against two cranes stepping aside for each other for ever
  let steps = STEPS_PER_PACKAGE * (line.length + cranes.reduce((n, c) => n + c.packages.length, 0))
  while (steps-- > 0 && line.some((w) => w.next < w.crane.packages.length)) {
    for (const w of line)
      if (w.releaseS !== null && w.releaseS <= now + EPS) {
        w.lo = w.hi = w.x
        w.releaseS = null
      }
    for (let again = true; again; ) {
      again = false
      for (let i = 0; i < line.length; i++) {
        const w = line[i]
        if (w.freeS <= now + EPS && w.releaseS === null && w.next < w.crane.packages.length && start(i, now)) again = true
      }
    }
    shareSupply(now)
    const coming = line.flatMap((w) => [w.releaseS ?? Infinity, w.freeS]).filter((s) => s > now + EPS && s < Infinity)
    if (coming.length === 0) break
    now = Math.min(...coming)
  }
  // cranes that never got past each other: the rest of their work as if the rail were free
  for (const w of line) {
    const mine = out.times[w.crane.stsId]
    if (mine.length < w.crane.packages.length)
      mine.push(...estimateTimes(w.crane.params, { x: w.x, s: w.freeS, stsId: w.crane.stsId, boomUp: w.lowerS !== null }, w.crane.packages.slice(mine.length)))
  }
  return out
}
