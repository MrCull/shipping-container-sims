/**
 * Built-in yardAllocation strategies (TT-06). Each picks a slot from
 * `candidateSlots(request)`; all are pure (randomness comes from `request.random`).
 */
import { boxSpan, candidateSlots, firstRackBay, hasPlug, parseYardSlotId, type YardCandidate } from '../yardLayout'
import { yardGroupBreak, yardGroupKey } from './yardGrouping'
import type { DigCounts } from '../state'
import type { YardAllocationReply, YardAllocationRequest } from './types'

/**
 * Tunable costs of the yard strategies (#312), in m of plan distance; defaults in `YARD_COST_DEFAULTS`, declared as
 * strategy params in `strategies.ts` (`nearest-wtp` takes the first five, `grouped` all of them).
 */
export interface YardCostParams {
  /** Extra cost per tier: spreads boxes over nearby stacks before stacking high. */
  TIER_COST_M: number
  MISALIGNED_40_COST_M: number
  BREAK_EMPTY_PAIR_COST_M: number
  POWERED_ROW_COST_M: number
  MIXED_STACK_COST_M: number
  ORDER_BROKEN_COST_M: number
  FOREIGN_BAY_COST_M: number
  OWN_BAY_BONUS_M: number
}

/**
 * Bay pairs: bays (1,2), (3,4), ... A 40 ft box prefers an aligned pair (anchor on an odd bay) and a 20 ft box
 * prefers not to open a stack in a pair whose two stacks are both empty, so 20 ft and 40 ft areas form naturally.
 * Beside reefer racks the pairs line up with the racks. Costs in m of plan distance: a preference, not zoning (every legal slot stays available).
 */
function pairingCost(req: YardAllocationRequest, c: YardCandidate, p: YardCostParams): number {
  const rackBay = firstRackBay(req)
  const [first, last] = c.bay >= rackBay ? [rackBay, req.bays] : [1, rackBay - 1]
  const opens = (c.bay - first) % 2 === 0
  if (c.span === 2) return opens ? 0 : p.MISALIGNED_40_COST_M
  if (c.tier > 1) return 0
  const mate = opens ? c.bay + 1 : c.bay - 1
  if (mate > last) return 0
  return req.heights[(mate - 1) * req.rows + (c.row - 1)] === 0 ? p.BREAK_EMPTY_PAIR_COST_M : 0
}

/** Cost of a plain box taking a powered row (m of plan distance): plugs stay free for reefers when anything else fits (R19). */
function poweredRowCost(req: YardAllocationRequest, c: YardCandidate, p: YardCostParams): number {
  return !req.reefer && hasPlug(req, c.bay, c.row) ? p.POWERED_ROW_COST_M : 0
}

const none: YardAllocationReply = { slotId: null }

/** Candidate with the lowest cost; ties by bay, row, tier. */
function cheapest(list: YardCandidate[], cost: (c: YardCandidate) => number): YardCandidate | null {
  let best: YardCandidate | null = null
  let bestCost = Infinity
  for (const c of list) {
    const k = cost(c)
    if (k < bestCost - 1e-9) {
      best = c
      bestCost = k
    }
  }
  return best
}

export function randomSlot(req: YardAllocationRequest): YardAllocationReply {
  const list = candidateSlots(req)
  if (list.length === 0) return none
  return { slotId: list[Math.min(list.length - 1, Math.floor(req.random * list.length))].slotId }
}

export function nearestWtpSlot(req: YardAllocationRequest, p: YardCostParams = YARD_COST_DEFAULTS, candidates = candidateSlots(req)): YardAllocationReply {
  const best = cheapest(candidates, (c) => c.distanceM + p.TIER_COST_M * (c.tier - 1) + pairingCost(req, c, p) + poweredRowCost(req, c, p))
  return { slotId: best?.slotId ?? null }
}

/**
 * Keep a vessel's boxes together: first on top of this vessel's own stacks
 * (lowest bay first), then in a bay holding only this vessel's boxes, then in
 * the lowest empty bay; otherwise like nearest-wtp. The `grouped` strategy's fallback for a box without
 * properties (the pre-fill: its boxes do not exist yet).
 */
function vesselGroupedSlot(req: YardAllocationRequest, p: YardCostParams, all: YardCandidate[]): YardAllocationReply {
  // a plain box keeps out of the powered rows while anything else fits (R19; the pre-fill would otherwise fill the plugs, #114)
  const unpowered = req.reefer ? all : all.filter((c) => !hasPlug(req, c.bay, c.row))
  const list = unpowered.length > 0 ? unpowered : all
  const mine = (c: YardCandidate) => c.bayVesselIds.includes(req.vesselId)
  const own = list.filter((c) => c.bayVesselIds.length > 0 && c.bayVesselIds.every((v) => v === req.vesselId))
  const sameBay = own.length > 0 ? cheapest(own, (c) => c.bay * 1000 + c.tier * 20 + c.row) : null
  if (sameBay) return { slotId: sameBay.slotId }
  const empty = list.filter((c) => c.bayVesselIds.length === 0)
  const fresh = cheapest(empty, (c) => c.bay * 1000 + c.tier * 20 + c.row)
  if (fresh) return { slotId: fresh.slotId }
  const shared = cheapest(list.filter(mine), (c) => c.bay * 1000 + c.tier * 20 + c.row)
  if (shared) return { slotId: shared.slotId }
  return nearestWtpSlot(req, p, all)
}

/** Costs of a grouping mismatch (m of plan distance, like the other preferences): they outweigh a few bays of walking, never a slot's legality. */
export const YARD_COST_DEFAULTS: Readonly<YardCostParams> = {
  TIER_COST_M: 6,
  MISALIGNED_40_COST_M: 30,
  BREAK_EMPTY_PAIR_COST_M: 12,
  POWERED_ROW_COST_M: 60,
  MIXED_STACK_COST_M: 90,
  ORDER_BROKEN_COST_M: 45,
  FOREIGN_BAY_COST_M: 25,
  OWN_BAY_BONUS_M: 10,
}

/**
 * Group boxes (spec #106, #111): imports by line (earlier planned departure higher), exports by outbound vessel and
 * POD (heavy at the bottom), transshipment boxes by onward vessel and POD, storage empties by line, size and type.
 * Prices every legal slot like nearest-wtp and adds the cost of the grouping preferences it would break: standing
 * on another group's box, standing in the wrong order, or opening a stack in a bay of other groups. A mismatch
 * costs score and never removes a slot, so a slot is found whenever one is legal. A request without box
 * properties (the pre-fill) falls back to keeping a vessel's boxes together.
 */
export function groupedSlot(req: YardAllocationRequest, p: YardCostParams = YARD_COST_DEFAULTS, candidates = candidateSlots(req)): YardAllocationReply {
  const box = req.box
  const tops = req.stackTops
  if (!box || !tops) return vesselGroupedSlot(req, p, candidates)
  const key = yardGroupKey(box)
  const topKeys = tops.map((t) => (t ? yardGroupKey(t) : null))
  /** The top box of the stack under position `k` (0-based) of a candidate slot's span, or null for an empty stack. */
  const topAt = (c: YardCandidate, k: number) => tops[(c.bay + k - 1) * req.rows + (c.row - 1)]
  /** Per bay: what opening a stack there costs or gains (the same for every row, and one request has one span, so worked out once). */
  const openingCosts: (number | undefined)[] = []
  const openingCost = (bay: number, span: number): number => {
    // prefer a bay that already holds this group, avoid a bay of other groups
    let foreign = false
    for (let i = (bay - 1) * req.rows; i < (bay - 1 + span) * req.rows; i++) {
      if (topKeys[i] === key) return -p.OWN_BAY_BONUS_M
      if (topKeys[i] !== null) foreign = true
    }
    return foreign ? p.FOREIGN_BAY_COST_M : 0
  }
  const cost = (c: YardCandidate): number => {
    let group = 0
    if (c.tier > 1) {
      for (let k = 0; k < c.span; k++) {
        const below = topAt(c, k)
        if (below) group = Math.max(group, { none: 0, order: p.ORDER_BROKEN_COST_M, mixed: p.MIXED_STACK_COST_M }[yardGroupBreak(box, below)])
      }
    } else {
      group = openingCosts[c.bay] ??= openingCost(c.bay, c.span)
    }
    return c.distanceM + p.TIER_COST_M * (c.tier - 1) + pairingCost(req, c, p) + poweredRowCost(req, c, p) + group
  }
  const sameGroup = (c: YardCandidate): boolean => {
    if (c.tier === 1) return true
    for (let k = 0; k < c.span; k++) {
      const below = topKeys[(c.bay + k - 1) * req.rows + (c.row - 1)]
      if (below !== null && below !== key) return false
    }
    return true
  }
  const allowed = req.sameGroupOnly ? candidates.filter(sameGroup) : candidates
  if (req.stackOwnGroup) {
    // #270 (pre-fill, booked boxes): on top of the own group in order, before opening a new stack
    const onOwn = (c: YardCandidate): boolean => {
      if (c.tier === 1) return false
      for (let k = 0; k < c.span; k++) {
        const below = topAt(c, k)
        if (!below || yardGroupBreak(box, below) !== 'none') return false
      }
      return true
    }
    const up = cheapest(allowed.filter(onOwn), cost)
    if (up) return { slotId: up.slotId }
  }
  return { slotId: cheapest(allowed, cost)?.slotId ?? null }
}

const standsOnDig = (req: YardAllocationRequest, { bay, row }: { bay: number; row: number }): boolean =>
  Array.from({ length: boxSpan(req.size) }, (_, k) => (bay + k - 1) * req.rows + (row - 1)).some((i) => req.digStacks!.includes(i))

/** `choose` among the legal slots clear of every dig, and among all of them when none is clear (#657). Without digs it is `choose` itself. */
export function clearOfDigs(req: YardAllocationRequest, choose: (candidates: YardCandidate[]) => YardAllocationReply): YardAllocationReply {
  const all = candidateSlots(req)
  const usual = choose(all)
  if (!req.digStacks || usual.slotId === null) return usual
  const clear = all.filter((c) => !standsOnDig(req, c))
  return { slotId: (clear.length > 0 ? choose(clear).slotId : null) ?? usual.slotId, usualSlotId: usual.slotId }
}

/** What the preference did to a placement: null when it made no difference, or there was nothing to prefer. */
export function digOutcome(req: YardAllocationRequest, { slotId, usualSlotId }: YardAllocationReply): keyof DigCounts | null {
  if (slotId === null || usualSlotId === undefined) return null
  if (slotId !== usualSlotId) return 'moved'
  return standsOnDig(req, parseYardSlotId(slotId)) ? 'forced' : null
}
