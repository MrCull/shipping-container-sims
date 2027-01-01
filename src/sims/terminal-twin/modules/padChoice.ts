/**
 * Why a `wtpPadSelection` decision took the pad it took, and what another rule takes for the same request (#656). It reads the request as
 * it was sent, never the yard as it is now, and has the engine's own rules score and choose. Pure TS.
 */
import { balancedPadCost, cheapestFreePad, fillCostM, isFreePad, PAD_TIE_M, padDistanceM, queuedCostM, resolveStrategyParams, type DecisionsConfig, type EventOf, type PadWeights, type WtpPadSelectionRequest } from '../engine'

/** The rules that one score per pad explains in full. */
export const PAD_RULES = ['balanced', 'nearest-box'] as const
export type PadRuleName = (typeof PAD_RULES)[number]
export const isPadRule = (name: string): name is PadRuleName => (PAD_RULES as readonly string[]).includes(name)

export interface PadRule {
  name: PadRuleName
  /** What `balanced` counts with; `nearest-box` counts the distance alone. */
  weights: PadWeights
}

export interface PadRow {
  id: string
  blockId: string
  distanceM: number
  /** The block as the request gave it (the fill of the part this kind of box may stand in, #565); null where it did not. */
  load: { fill: number; queued: number } | null
  /** Metres that the rule adds for a full and a busy block. */
  fillM: number
  queuedM: number
  totalM: number
}

export interface PadScores {
  /** The pad the rule takes, as the engine goes through the list; null when none is free. */
  winner: string | null
  /** The five cheapest free pads, and any asked for besides, by cost and then list order. */
  rows: PadRow[]
  free: number
  /** Pads that could not be chosen, each counted once: a box stood on it, else it was held or blocked by a machine, else its block had no room. */
  excluded: { occupied: number; full: number; claimed: number }
  /** Another free pad costs the same but for less than the engine tells apart, so the list order decided. */
  tie: boolean
  /** Some free pad has no record of its block: the engine adds nothing for it. */
  loadMissing: boolean
}

const TOP = 5

export function scorePads(req: WtpPadSelectionRequest, rule: PadRule, alsoShow: readonly (string | null)[] = []): PadScores {
  const cost = rule.name === 'balanced' ? balancedPadCost(req, rule.weights) : (p: WtpPadSelectionRequest['wtpPads'][number]) => padDistanceM(req, p)
  const winner = cheapestFreePad(req.wtpPads, cost)
  const excluded = { occupied: 0, full: 0, claimed: 0 }
  const all: PadRow[] = []
  for (const p of req.wtpPads) {
    if (!isFreePad(p)) {
      excluded[p.occupiedBy !== null ? 'occupied' : p.claimedBy === 'block-full' ? 'full' : 'claimed']++
      continue
    }
    const load = req.blockLoad?.[p.blockId] ?? null
    const counted = rule.name === 'balanced' ? load : null
    all.push({
      id: p.id,
      blockId: p.blockId,
      distanceM: padDistanceM(req, p),
      load,
      fillM: counted ? fillCostM(counted, rule.weights) : 0,
      queuedM: counted ? queuedCostM(counted, rule.weights) : 0,
      totalM: cost(p),
    })
  }
  // the sort is stable, so equal costs stay in list order
  const sorted = [...all].sort((a, b) => a.totalM - b.totalM)
  const shown = new Set([winner, ...alsoShow])
  const best = all.find((r) => r.id === winner)
  return {
    winner,
    rows: sorted.filter((r, i) => i < TOP || shown.has(r.id)),
    free: all.length,
    excluded,
    tie: best !== undefined && all.some((r) => r !== best && Math.abs(r.totalM - best.totalM) <= PAD_TIE_M),
    loadMissing: all.some((r) => r.load === null),
  }
}

export interface RecordedPad {
  /** The pad of the reply; null when the reply took none. */
  padId: string | null
  /** Who answered: the run's strategy, its fallback after a failure, or a handler from outside. */
  by: 'strategy' | 'fallback' | 'custom'
  /** The strategy's name; null for a handler from outside. */
  strategy: string | null
  /** The rule with the weights of the run; null when one score per pad does not explain the strategy. */
  rule: PadRule | null
  /** False when that rule takes another pad for this request than the recorded one; null without a rule. */
  reproduced: boolean | null
}

export function recordedPad({ payload }: EventOf<'DecisionResolved'>, decisions: DecisionsConfig | undefined): RecordedPad | null {
  if (payload.decisionPoint !== 'wtpPadSelection') return null
  const padId = payload.reply.wtpPadId
  const [kind, strategy] = payload.handler.split(':')
  if (kind !== 'strategy' && kind !== 'fallback') return { padId, by: 'custom', strategy: null, rule: null, reproduced: null }
  const rule = isPadRule(strategy) ? { name: strategy, weights: runWeights(strategy, decisions) } : null
  return { padId, by: kind, strategy, rule, reproduced: rule && scorePads(payload.request, rule).winner === padId }
}

/** The weights the run gave a strategy: its own params when it is the chosen one (as the engine does for a fallback too), else the defaults. */
export function runWeights(strategy: string, decisions: DecisionsConfig | undefined): PadWeights {
  const point = decisions?.points?.wtpPadSelection
  const params = point?.strategy === strategy ? point.params : undefined
  return resolveStrategyParams('wtpPadSelection', strategy === 'nearest-box' ? 'balanced' : strategy, params) as unknown as PadWeights
}

/** What a user starts from: the recorded rule; for `balanced-stack-first` the `balanced` part of it; else `balanced` as it comes. */
export function startRule(recorded: RecordedPad | null, decisions: DecisionsConfig | undefined): PadRule {
  if (recorded?.rule) return recorded.rule
  return { name: 'balanced', weights: runWeights(recorded?.strategy === 'balanced-stack-first' ? recorded.strategy : 'balanced', decisions) }
}
