/**
 * `hatch-clear` crane plan (#419, spec #355 stage 3), pure. Aimed at hatch waits: #417 found 63.3 % of the peak-day
 * rail wait is a crane waiting to put hatch covers back, 43.1 % behind a neighbour still loading on the same vessel.
 * Removed covers lie on the quay at the laydown bays nearest their hatch (25 m apart, one hatch per laydown bay, three
 * panels high), so when neighbouring hatches are open together the covers spill in front of a neighbour, and putting
 * them back waits while that neighbour works there.
 *
 * The split is `as-today`'s. Each crane then works its bays ascending or descending (each bay's own packages keep
 * `as-today`'s order, so hatch and stack order hold), choosing the direction set with the least predicted cost: the
 * hatch waits of a simulated laydown (`hatchCost`) plus the seconds two neighbours are planned closer than
 * `stsMinSpacingM`. Times come from the plan estimator, scored under three pace cases (`PACE_CASES`) because real
 * cranes run at uneven pace; a direction set other than `as-today`'s (every crane ascending) must beat it clearly
 * (`MIN_GAIN_S`, `MIN_GAIN_SHARE`), else the plan is `as-today`'s.
 */
import { estimateTimes } from '../cranePlan/estimate'
import type { PlanPackage } from '../cranePlan/types'
import { asTodayOrder, balancedMovesSplit } from './quayStrategies'
import type { CranePlanReply, CranePlanRequest } from './types'

/** Spacing of the hatch laydown bays along the quay (m), centred at multiples of it: the default lane station spacing. */
export const LAYDOWN_PITCH_M = 25
/** Panels one laydown bay holds (the vessel classes' `laydownStackLimit`). */
export const LAYDOWN_STACK = 3
/** At most this many cranes are searched over every direction set (2^n plans); more keep the as-today order. */
const MAX_SEARCH_CRANES = 10
/**
 * Pace cases a direction set is scored under (a factor on each crane's predicted times, by its place in the plan):
 * the estimator as it is, and the even or the odd cranes half as slow again, since real cranes run at uneven pace.
 */
const PACE_CASES: ((k: number) => number)[] = [() => 1, (k) => (k % 2 === 0 ? 1.5 : 1), (k) => (k % 2 === 1 ? 1.5 : 1)]
/** A direction set other than today's must beat it by at least this many seconds and this share of today's cost. */
const MIN_GAIN_S = 1800
const MIN_GAIN_SHARE = 0.1

type Crane = CranePlanReply['cranes'][number]
/** A package with its predicted interval. */
interface Timed {
  bay: number
  x: number
  kind: PlanPackage['kind']
  startS: number
  endS: number
}

/** A crane's packages with its bays in `dir` order (1 ascending, -1 descending), each bay's packages in today's order. */
export function orderBays(crane: Crane, bayOf: Map<string, number>, dir: 1 | -1): string[] {
  if (dir === 1) return crane.packageIds
  const bays = [...crane.bays].sort((a, b) => b - a)
  return bays.flatMap((bay) => crane.packageIds.filter((id) => bayOf.get(id) === bay))
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

/** Seconds two rail neighbours are planned to work closer than the minimum spacing. */
function spacingCost(a: Timed[], b: Timed[], spacingM: number): number {
  let cost = 0
  for (const p of a) for (const q of b) if (Math.abs(p.x - q.x) < spacingM) cost += overlap(p.startS, p.endS, q.startS, q.endS)
  return cost
}

/** Where a crane is at `s` and until when it stays there (the package it works; null before it starts or once done). */
function stayAt(path: Timed[], s: number): { x: number; untilS: number } | null {
  for (const p of path) if (p.startS <= s && s < p.endS) return { x: p.x, untilS: p.endS }
  return null
}

/** The laydown bay a panel of `p` goes to: the nearest with room that holds only panels of its hatch. */
function claimSite(sites: Map<number, { bay: number; count: number }>, p: Timed): number {
  const home = Math.max(0, Math.round(p.x / LAYDOWN_PITCH_M))
  const free = (i: number) => {
    const site = sites.get(i)
    return i >= 0 && (!site || (site.bay === p.bay && site.count < LAYDOWN_STACK))
  }
  for (let d = 0; ; d++) {
    const cands = d === 0 ? [home] : [home - d, home + d]
    cands.sort((a, b) => Math.abs(a * LAYDOWN_PITCH_M - p.x) - Math.abs(b * LAYDOWN_PITCH_M - p.x) || a - b)
    for (const i of cands) if (free(i)) return i
  }
}

/**
 * Predicted seconds cranes wait to set down or pick up hatch covers. The laydown bays are simulated with the engine's
 * rule (each panel to the nearest laydown bay with room that holds only panels of its hatch, freed when the hatch is
 * back on), and a crane that must reach a laydown bay within the minimum spacing of a neighbour standing on that side
 * waits until that neighbour's package ends.
 */
export function hatchCost(paths: Timed[][], spacingM: number): number {
  const evs: { s: number; k: number; p: Timed }[] = []
  paths.forEach((path, k) => {
    for (const p of path) if (p.kind === 'hatch-remove' || p.kind === 'hatch-replace') evs.push({ s: p.startS, k, p })
  })
  evs.sort((a, b) => a.s - b.s || a.k - b.k)
  const sites = new Map<number, { bay: number; count: number }>()
  const stacks = new Map<number, number[]>()
  let cost = 0
  for (const { s, k, p } of evs) {
    let site: number
    if (p.kind === 'hatch-remove') {
      site = claimSite(sites, p)
      const at = sites.get(site) ?? { bay: p.bay, count: 0 }
      at.count++
      sites.set(site, at)
      stacks.set(p.bay, [...(stacks.get(p.bay) ?? []), site])
    } else {
      const popped = stacks.get(p.bay)?.pop()
      if (popped === undefined) continue
      site = popped
      const at = sites.get(site)
      if (at && --at.count <= 0) sites.delete(site)
    }
    const siteX = site * LAYDOWN_PITCH_M
    for (const j of [k - 1, k + 1]) {
      const other = paths[j]
      if (!other) continue
      const at = stayAt(other, s)
      if (at && (j < k ? at.x > siteX - spacingM : at.x < siteX + spacingM)) cost += at.untilS - s
    }
  }
  return cost
}

/** `hatch-clear`: as-today's split, each crane's bay direction chosen for the least predicted hatch and spacing waits. */
export function hatchClearPlan(req: CranePlanRequest): CranePlanReply {
  const base = asTodayOrder(req, balancedMovesSplit(req))
  const n = base.cranes.length
  if (n < 2 || n > MAX_SEARCH_CRANES) return base
  const pkg = new Map<string, { p: PlanPackage; x: number }>()
  for (const b of req.bays) for (const p of b.packages) pkg.set(p.id, { p, x: b.x })
  const bayOf = new Map([...pkg].map(([id, v]) => [id, v.p.bay]))
  const rail = new Map(req.cranes.map((c) => [c.stsId, c]))
  const cranes = [...base.cranes].sort((a, b) => (rail.get(a.stsId)?.railIndex ?? 0) - (rail.get(b.stsId)?.railIndex ?? 0))

  // each crane's predicted path in both directions: [ascending, descending]
  const paths = cranes.map((c) =>
    ([1, -1] as const).map((dir) => {
      const ids = orderBays(c, bayOf, dir)
      const list = ids.map((id) => pkg.get(id) as { p: PlanPackage; x: number })
      const from = { x: rail.get(c.stsId)?.gantryX ?? list[0]?.x ?? 0, s: 0 }
      const times = estimateTimes(req.estimator, from, list.map((v) => ({ ...v.p, bayX: v.x })))
      return { ids, timed: list.map((v, i): Timed => ({ bay: v.p.bay, x: v.x, kind: v.p.kind, ...times[i] })) }
    }),
  )
  // the estimator's pace is uncertain: score each direction set under every pace case and take the mean
  const cases = PACE_CASES.map((pace) =>
    paths.map((both, k) => both.map((p) => p.timed.map((t) => ({ ...t, startS: t.startS * pace(k), endS: t.endS * pace(k) })))),
  )
  const costOf = (mask: number) => {
    const d = (k: number) => (mask >> k) & 1
    let sum = 0
    for (const timed of cases) {
      sum += hatchCost(
        timed.map((both, k) => both[d(k)]),
        req.stsMinSpacingM,
      )
      for (let k = 0; k + 1 < n; k++) sum += spacingCost(timed[k][d(k)], timed[k + 1][d(k + 1)], req.stsMinSpacingM)
    }
    return sum / cases.length
  }
  const today = costOf(0)
  let best = { cost: today, dirs: 0 }
  for (let mask = 1; mask < 1 << n; mask++) {
    const cost = costOf(mask)
    if (cost < best.cost - 1e-6) best = { cost, dirs: mask }
  }
  // a change of direction must win clearly; else keep today's order
  if (today - best.cost < Math.max(MIN_GAIN_S, MIN_GAIN_SHARE * today)) best = { cost: today, dirs: 0 }
  return {
    cranes: base.cranes.map((c) => {
      const k = cranes.findIndex((x) => x.stsId === c.stsId)
      return { ...c, packageIds: paths[k][(best.dirs >> k) & 1].ids }
    }),
  }
}
