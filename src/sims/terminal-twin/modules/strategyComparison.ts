/**
 * The question of the browser's strategy comparison (#653): two shuttle dispatch strategies on one shipped scenario, over paired
 * seeds. It writes the same experiment file as `tt:experiment` reads, so plan, statistics and verdicts are the command line's
 * (`docs/experiments.md`). Everything else an experiment can do stays there.
 */
import { PREDISPATCH_MARGIN_PARAM, strategies } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { planExperiment, type ExperimentFile, type ExperimentPlan } from '../experiment/plan'
import { classify, type ReplicateResult } from '../experiment/replicate'
import { compareReplicates, type Comparison, type GuardResult } from '../experiment/statistics'
import type { MessageKey } from '../i18n/messages'
import { fixtures } from '../scenario/fixtures'
import { declaredParams, paramLabel } from './strategyTuning'

export const PRIMARY_KPI = 'shcEmptyTravelRatio'
export const GUARD_KPI = 'movesDone'
export const GUARD_TOLERANCE_PCT = 2
export const MAX_SEEDS = 10
export const MAX_HOURS = 168
export const DISPATCH_STRATEGIES = Object.keys(strategies.shcDispatch.strategies)

export interface ComparisonQuestion {
  /** Name of a preset or fixture. */
  scenario: string
  baseline: string
  challenger: string
  seeds: number[]
  warmUpS: number
  measuredS: number
}

/** 1 to `MAX_SEEDS` different whole numbers, by commas or spaces; null for anything else. */
export function parseSeeds(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  const seeds = parts.map(Number)
  const ok = parts.length > 0 && parts.length <= MAX_SEEDS && parts.every((p) => /^-?\d+$/.test(p)) && seeds.every(Number.isSafeInteger) && new Set(seeds).size === seeds.length
  return ok ? seeds : null
}

export function comparisonPlan(q: ComparisonQuestion): ExperimentPlan {
  const file: ExperimentFile = {
    format: 'terminal-twin-experiment',
    version: 1,
    name: `${q.challenger} against ${q.baseline}`,
    base: q.scenario in fixtures ? { fixture: q.scenario } : { preset: q.scenario },
    warmUpS: q.warmUpS,
    horizonS: q.measuredS,
    seeds: q.seeds,
    baseline: q.baseline,
    primary: { kpi: PRIMARY_KPI },
    guards: [{ kpi: GUARD_KPI, tolerance: { pct: GUARD_TOLERANCE_PCT } }],
    configs: [q.baseline, q.challenger].map((name) => ({ name, strategies: { shcDispatch: name } })),
  }
  const plan = planExperiment(file)
  // pair by pair, so that a comparison on its way shows whole pairs
  return { ...plan, replicates: q.seeds.flatMap((seed) => plan.replicates.filter((r) => r.seed === seed)) }
}

/** The numbers a side runs with. The margin of `predispatch` can also come from the scenario's queue areas. */
export function strategySettings(scenario: ScenarioConfig): { label: string; value: number }[] {
  const point = scenario.decisions?.points?.shcDispatch
  return Object.entries(declaredParams('shcDispatch', point?.strategy ?? strategies.shcDispatch.default)).map(([name, spec]) => {
    const own = name === PREDISPATCH_MARGIN_PARAM ? scenario.queueAreas?.predispatchMarginS : undefined
    return { label: paramLabel(name, spec), value: point?.params?.[name] ?? own ?? spec.default }
  })
}

/** What may be said. A winner needs a conclusive primary result and a guard that held. */
export type Conclusion = 'better' | 'worse' | 'open' | 'short' | 'guard.breached' | 'guard.uncertain' | 'guard.insufficient'

function conclude(primary: Comparison, guard: GuardResult): Conclusion {
  if (guard.status === 'breached') return 'guard.breached'
  if (primary.verdict === 'insufficient data') return 'short'
  if (primary.verdict === 'no difference detected') return 'open'
  if (guard.status !== 'held') return guard.status === 'insufficient data' ? 'guard.insufficient' : `guard.${guard.status}`
  return primary.verdict
}

const VERDICT_KEYS = { better: 'better', worse: 'worse', 'no difference detected': 'open', 'insufficient data': 'short' } as const
/** Catalogue key of a verdict, and of what came of the limit. */
export const verdictKey = (v: Comparison['verdict']): MessageKey => `compare.verdict.${VERDICT_KEYS[v]}`
export const guardKey = (s: GuardResult['status']): MessageKey => (s === 'insufficient data' ? 'compare.verdict.short' : `compare.guard.${s}`)

export interface ComparisonOutcome {
  primary: Comparison
  guardKpi: Comparison
  guard: GuardResult
  conclusion: Conclusion
}

/** The result of a comparison that ran to its end; `results[i]` belongs to `plan.replicates[i]`. */
export function comparisonOutcome(plan: ExperimentPlan, results: readonly ReplicateResult[]): ComparisonOutcome {
  const challenger = plan.configs.find((c) => c.name !== plan.baseline)!.name
  const { comparisons, guards } = compareReplicates({
    configs: plan.configs.map((c) => c.name),
    baseline: plan.baseline,
    seeds: plan.seeds,
    replicates: plan.replicates.map((p, i) => ({ config: p.config, seed: p.seed, status: classify(results[i]), kpis: results[i].kpis })),
    guards: plan.file.guards,
  })
  const of = (kpi: string) => comparisons.find((c) => c.kpi === kpi)!
  const guard = guards[0].statuses[challenger]
  return { primary: of(PRIMARY_KPI), guardKpi: of(GUARD_KPI), guard, conclusion: conclude(of(PRIMARY_KPI), guard) }
}

/** One run of a pair, as far as it has got. */
export interface PairSide {
  strategy: string
  /** As it ran, settings included. */
  scenario: ScenarioConfig
  command: string
  /** Null until it has run. */
  result: ReplicateResult | null
  valid: boolean
}

export interface SeedPair {
  seed: number
  baseline: PairSide
  challenger: PairSide
}

/** The runs by seed, in the order the seeds were given. */
export function seedPairs(plan: ExperimentPlan, results: readonly ReplicateResult[]): SeedPair[] {
  const side = (seed: number, isBaseline: boolean): PairSide => {
    const i = plan.replicates.findIndex((r) => r.seed === seed && (r.config === plan.baseline) === isBaseline)
    const result = results[i] ?? null
    const { config, scenario, command } = plan.replicates[i]
    return { strategy: config, scenario, command, result, valid: result !== null && classify(result) === 'ok' }
  }
  return plan.seeds.map((seed) => ({ seed, baseline: side(seed, true), challenger: side(seed, false) }))
}

/** A figure of a valid run; null where the run is not valid or has none. */
export const kpiOf = (side: PairSide, kpi: string): number | null => (side.valid ? (side.result?.kpis[kpi] ?? null) : null)

export function pairDifference(pair: SeedPair, kpi: string): number | null {
  const [a, b] = [kpiOf(pair.baseline, kpi), kpiOf(pair.challenger, kpi)]
  return a === null || b === null ? null : b - a
}
