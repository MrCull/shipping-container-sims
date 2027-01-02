/**
 * The paired comparison of an experiment: each config against the baseline, seed by seed, with a 95% interval, a verdict and the
 * guards (`docs/experiments.md`, Statistics and verdicts). Pure: `tt:experiment` and the browser's comparison (#653) share it.
 */
import { EXPERIMENT_KPIS, type KpiDirection } from './kpis'
import type { ReplicateStatus } from './replicate'

export interface ExperimentGuard {
  kpi: string
  tolerance: { abs: number } | { pct: number }
}

export type Verdict = 'better' | 'worse' | 'no difference detected' | 'insufficient data'
export type GuardStatus = 'held' | 'breached' | 'uncertain' | 'insufficient data'

export interface GuardResult {
  status: GuardStatus
  /** The tolerance in KPI units (a percent tolerance is taken of the baseline mean); null without a baseline mean. */
  toleranceAbs: number | null
  /** 95% CI of the degradation (config minus baseline, signed so positive is worse). */
  degradationCi: [number, number] | null
}

export interface MeanCi {
  n: number
  mean: number | null
  ci: [number, number] | null
}

export interface Comparison {
  config: string
  kpi: string
  direction: KpiDirection
  /** Valid pairs with a non-null KPI on both sides. */
  n: number
  meanDiff: number | null
  sdDiff: number | null
  ci: [number, number] | null
  /** meanDiff against the baseline mean, in %. */
  relativeChangePct: number | null
  /** The baseline's own mean and CI over its valid replicates. */
  baseline: MeanCi
  /** This config's own mean and CI over its valid replicates. */
  configStats: MeanCi
  verdict: Verdict
}

const T_975 = [
  12.7062, 4.3027, 3.1824, 2.7764, 2.5706, 2.4469, 2.3646, 2.306, 2.2622, 2.2281, 2.201, 2.1788, 2.1604, 2.1448, 2.1314,
  2.1199, 2.1098, 2.1009, 2.093, 2.086, 2.0796, 2.0739, 2.0687, 2.0639, 2.0595, 2.0555, 2.0518, 2.0484, 2.0452, 2.0423,
]

/** Two-sided 95% quantile of Student's t with `df` degrees of freedom. */
function t975(df: number): number {
  if (df <= T_975.length) return T_975[df - 1]
  const z = 1.959964
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df)
}

/** Mean and 95% interval of its own values; no interval from fewer than two. */
export function meanCi(xs: number[]): MeanCi & { sd: number | null } {
  const n = xs.length
  if (n === 0) return { n, mean: null, ci: null, sd: null }
  const mean = xs.reduce((a, b) => a + b, 0) / n
  if (n < 2) return { n, mean, ci: null, sd: null }
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1))
  const half = (t975(n - 1) * sd) / Math.sqrt(n)
  return { n, mean, ci: [mean - half, mean + half], sd }
}

function verdictOf(ci: [number, number] | null, direction: KpiDirection): Verdict {
  if (!ci) return 'insufficient data'
  const [lo, hi] = ci
  if (lo > 0) return direction === 'higher' ? 'better' : 'worse'
  if (hi < 0) return direction === 'higher' ? 'worse' : 'better'
  return 'no difference detected'
}

function guardResult(c: Comparison, tolerance: ExperimentGuard['tolerance']): GuardResult {
  const toleranceAbs =
    'abs' in tolerance ? tolerance.abs : c.baseline.mean === null ? null : (Math.abs(c.baseline.mean) * tolerance.pct) / 100
  const degradationCi: [number, number] | null = !c.ci ? null : c.direction === 'lower' ? [c.ci[0], c.ci[1]] : [-c.ci[1], -c.ci[0]]
  if (!degradationCi || toleranceAbs === null) return { status: 'insufficient data', toleranceAbs, degradationCi }
  const status: GuardStatus = degradationCi[1] <= toleranceAbs ? 'held' : degradationCi[0] > toleranceAbs ? 'breached' : 'uncertain'
  return { status, toleranceAbs, degradationCi }
}

/** What the comparison reads of a replicate. */
export interface ComparedReplicate {
  config: string
  seed: number
  status: ReplicateStatus
  kpis: Record<string, number | null>
}

export interface ComparisonInput {
  /** Config names in order, the baseline among them. */
  configs: readonly string[]
  baseline: string
  seeds: readonly number[]
  /** One per config and seed, in any order. */
  replicates: readonly ComparedReplicate[]
  guards?: readonly ExperimentGuard[]
}

export interface ComparisonResult {
  comparisons: Comparison[]
  guards: (ExperimentGuard & { direction: KpiDirection; statuses: Record<string, GuardResult> })[]
  droppedSeeds: { config: string; seed: number; reason: string }[]
}

/** Every catalogue KPI of every config against the baseline, over the seeds where both runs are valid and have the KPI. */
export function compareReplicates({ configs, baseline, seeds, replicates, guards: guardList = [] }: ComparisonInput): ComparisonResult {
  const byKey = new Map(replicates.map((r) => [`${r.config}\u0000${r.seed}`, r]))
  const valid = (config: string, seed: number) => {
    const r = byKey.get(`${config}\u0000${seed}`)
    return r && r.status === 'ok' ? r : undefined
  }
  const droppedSeeds: ComparisonResult['droppedSeeds'] = []
  const comparisons: Comparison[] = []
  for (const config of configs) {
    if (config === baseline) continue
    for (const seed of seeds) {
      const a = byKey.get(`${baseline}\u0000${seed}`)!
      const b = byKey.get(`${config}\u0000${seed}`)!
      if (a.status !== 'ok' || b.status !== 'ok')
        droppedSeeds.push({ config, seed, reason: a.status !== 'ok' ? `baseline ${a.status}` : b.status })
    }
    for (const [kpi, k] of Object.entries(EXPERIMENT_KPIS)) {
      const diffs: number[] = []
      const baseValues: number[] = []
      const configValues: number[] = []
      for (const seed of seeds) {
        const a = valid(baseline, seed)?.kpis[kpi]
        const b = valid(config, seed)?.kpis[kpi]
        if (a !== undefined && a !== null) baseValues.push(a)
        if (b !== undefined && b !== null) configValues.push(b)
        if (a !== undefined && a !== null && b !== undefined && b !== null) diffs.push(b - a)
      }
      const d = meanCi(diffs)
      const baseStats = meanCi(baseValues)
      const verdict = verdictOf(d.ci, k.direction)
      comparisons.push({
        config,
        kpi,
        direction: k.direction,
        n: d.n,
        meanDiff: d.mean,
        sdDiff: d.sd,
        ci: d.ci,
        relativeChangePct: d.mean !== null && baseStats.mean ? (d.mean / baseStats.mean) * 100 : null,
        baseline: { n: baseStats.n, mean: baseStats.mean, ci: baseStats.ci },
        configStats: (({ n, mean, ci }) => ({ n, mean, ci }))(meanCi(configValues)),
        verdict,
      })
    }
  }

  const guards: ComparisonResult['guards'] = guardList.map((g) => {
    const statuses: Record<string, GuardResult> = {}
    for (const c of comparisons) if (c.kpi === g.kpi) statuses[c.config] = guardResult(c, g.tolerance)
    return { kpi: g.kpi, tolerance: g.tolerance, direction: EXPERIMENT_KPIS[g.kpi].direction, statuses }
  })

  return { comparisons, guards, droppedSeeds }
}
