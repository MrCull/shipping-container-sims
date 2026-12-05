/**
 * `hatch-clear` crane plan (#419, spec #355 stage 3), pure. Aimed at hatch waits: #417 found 63.3 % of the peak-day
 * rail wait is a crane waiting to put hatch covers back, 43.1 % behind a neighbour still loading on the same vessel.
 * Removed covers lie on the quay at the laydown bays nearest their hatch (`req.laydown`: one hatch per laydown bay,
 * `stackLimit` panels high), so when neighbouring hatches are open together the covers spill in front of a neighbour,
 * and putting them back waits while that neighbour works there.
 *
 * The split is `as-today`'s. Each crane then works its bays one by one, ascending or descending (each bay's own
 * packages keep `as-today`'s order, so hatch and stack order hold), choosing the direction set with the least predicted
 * cost: the hatch waits of a simulated laydown (`hatchCost`) plus the seconds two neighbours are planned closer than
 * `stsMinSpacingM`. Times come from the plan estimator, scored under three pace cases (the estimator as it is, and the
 * even or the odd cranes `PACE_SLOW_FACTOR` times slower) because real cranes run at uneven pace. A direction set must
 * beat `as-today`'s own order clearly (`MIN_GAIN_S`, `MIN_GAIN_SHARE`), else the plan is `as-today`'s. With hatch covers
 * `as-today` already works bay by bay ascending; without them it works every discharge package before every load
 * package, so there the ascending set differs from `as-today` too.
 */
import { estimateTimes } from '../cranePlan/estimate'
import type { PlanPackage } from '../cranePlan/types'
import { asTodayPlan, packageBays } from './quayStrategies'
import type { CranePlanLaydown, CranePlanReply, CranePlanRequest } from './types'

/** Tunable weights of `hatch-clear` (registry params; defaults `HATCH_CLEAR_DEFAULTS`). */
export interface HatchClearParams {
  /** A direction set must beat as-today's order by at least this many seconds of predicted cost... */
  MIN_GAIN_S: number
  /** ...and by at least this share of as-today's predicted cost. */
  MIN_GAIN_SHARE: number
  /** Factor on the predicted times of the slow cranes in the uneven pace cases. */
  PACE_SLOW_FACTOR: number
}

export const HATCH_CLEAR_DEFAULTS: HatchClearParams = { MIN_GAIN_S: 1800, MIN_GAIN_SHARE: 0.1, PACE_SLOW_FACTOR: 1.5 }

/** At most this many cranes are searched over every direction set (2^n plans); more keep the as-today order. */
const MAX_SEARCH_CRANES = 10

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
  const bays = [...crane.bays].sort((a, b) => dir * (a - b))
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

/** The laydown bay (index k, at `firstXM + pitchM * k`) a panel of `p` goes to: the nearest with room that holds only panels of its hatch. */
function claimSite(sites: Map<number, { bay: number; count: number }>, p: Timed, laydown: CranePlanLaydown): number {
  const siteX = (i: number) => laydown.firstXM + i * laydown.pitchM
  const home = Math.max(0, Math.round((p.x - laydown.firstXM) / laydown.pitchM))
  const free = (i: number) => {
    const site = sites.get(i)
    return i >= 0 && (!site || (site.bay === p.bay && site.count < laydown.stackLimit))
  }
  for (let d = 0; ; d++) {
    const cands = d === 0 ? [home] : [home - d, home + d]
    cands.sort((a, b) => Math.abs(siteX(a) - p.x) - Math.abs(siteX(b) - p.x) || a - b)
    for (const i of cands) if (free(i)) return i
  }
}

/**
 * Predicted seconds cranes wait to set down or pick up hatch covers. The laydown bays are simulated with the engine's
 * rule (each panel to the nearest laydown bay with room that holds only panels of its hatch, freed when the hatch is
 * back on), and a crane that must reach a laydown bay within the minimum spacing of a neighbour standing on that side
 * waits until that neighbour's package ends.
 */
export function hatchCost(paths: Timed[][], spacingM: number, laydown: CranePlanLaydown): number {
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
      site = claimSite(sites, p, laydown)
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
    const siteX = laydown.firstXM + site * laydown.pitchM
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
export function hatchClearPlan(req: CranePlanRequest, params: HatchClearParams = HATCH_CLEAR_DEFAULTS): CranePlanReply {
  const base = asTodayPlan(req)
  const n = base.cranes.length
  if (n < 2 || n > MAX_SEARCH_CRANES) return base
  const pkg = new Map<string, { p: PlanPackage; x: number }>()
  for (const b of req.bays) for (const p of b.packages) pkg.set(p.id, { p, x: b.x })
  const bayOf = packageBays(req)
  const rail = new Map(req.cranes.map((c) => [c.stsId, c]))
  const cranes = [...base.cranes].sort((a, b) => (rail.get(a.stsId)?.railIndex ?? 0) - (rail.get(b.stsId)?.railIndex ?? 0))

  const timedOf = (c: Crane, ids: string[]) => {
    const list = ids.map((id) => pkg.get(id) as { p: PlanPackage; x: number })
    const from = { x: rail.get(c.stsId)?.gantryX ?? list[0]?.x ?? 0, s: 0 }
    const times = estimateTimes(req.estimator, from, list.map((v) => ({ ...v.p, bayX: v.x })))
    return { ids, timed: list.map((v, i): Timed => ({ bay: v.p.bay, x: v.x, kind: v.p.kind, ...times[i] })) }
  }
  // each crane's predicted path: [as-today, ascending, descending]
  const paths = cranes.map((c) => [timedOf(c, c.packageIds), ...([1, -1] as const).map((dir) => timedOf(c, orderBays(c, bayOf, dir)))])
  // the estimator's pace is uncertain: score each choice under every pace case and take the mean
  const slow = params.PACE_SLOW_FACTOR
  const paceCases: ((k: number) => number)[] = [() => 1, (k) => (k % 2 === 0 ? slow : 1), (k) => (k % 2 === 1 ? slow : 1)]
  const cases = paceCases.map((pace) =>
    paths.map((all, k) => all.map((p) => p.timed.map((t) => ({ ...t, startS: t.startS * pace(k), endS: t.endS * pace(k) })))),
  )
  /** Mean predicted cost when crane k follows path `pick(k)` (0 as-today, 1 ascending, 2 descending). */
  const costOf = (pick: (k: number) => number) => {
    let sum = 0
    for (const timed of cases) {
      sum += hatchCost(
        timed.map((all, k) => all[pick(k)]),
        req.stsMinSpacingM,
        req.laydown,
      )
      for (let k = 0; k + 1 < n; k++) sum += spacingCost(timed[k][pick(k)], timed[k + 1][pick(k + 1)], req.stsMinSpacingM)
    }
    return sum / cases.length
  }
  const dirOf = (mask: number) => (k: number) => 1 + ((mask >> k) & 1)
  const today = costOf(() => 0)
  let best: { cost: number; mask: number } | null = null
  for (let mask = 0; mask < 1 << n; mask++) {
    const cost = costOf(dirOf(mask))
    if (!best || cost < best.cost - 1e-6) best = { cost, mask }
  }
  // a direction set must beat as-today clearly; else keep today's order
  if (!best || today - best.cost < Math.max(params.MIN_GAIN_S, params.MIN_GAIN_SHARE * today)) return base
  const pick = dirOf(best.mask)
  return {
    cranes: base.cranes.map((c) => {
      const k = cranes.findIndex((x) => x.stsId === c.stsId)
      return { ...c, packageIds: paths[k][pick(k)].ids }
    }),
  }
}
