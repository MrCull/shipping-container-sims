/** One replicate of an experiment: its plan, its run and its result. Runs in Node and in the browser (#653). */
import { createSimulation, headlineKpis, summarizeRun, type HandlerSet, type RunSummary } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { runToCompletion, type RunCompletion } from './completion'
import { readExperimentKpis } from './kpis'
import type { ExperimentFile, ExperimentOptions } from './plan'
import { trucksLeaving } from '../modules/unfinishedWork'
import { trainOutcomes, type TrainOutcome } from './trains'

/** Full invariant sweep every Nth event during experiments (incremental checks in between). */
export const EXPERIMENT_SWEEP_EVERY = 10000

export interface ReplicatePlan {
  config: string
  seed: number
  /** Fully resolved scenario (strategies, async mode, horizon as end condition); the seed is passed separately. */
  scenario: ScenarioConfig
  /** The `tt:run` command line that reproduces this replicate. */
  command: string
  /** Also say what work was done and when it was over (`ReplicateResult.completion`). For a scenario that ends by itself. */
  complete?: true
  /** Set by `--before`: run this replicate with the code (engine, presets, fixtures) of the checkout in `dir`. */
  before?: { dir: string; file: ExperimentFile; options: ExperimentOptions }
}

export interface ReplicateResult {
  /** One value per catalogue KPI; null when the KPI does not apply (subsystem absent). */
  kpis: Record<string, number | null>
  invariantViolations: number
  /** The run's first engine error, if any. */
  firstError: string | null
  wallMs: number
  /** The trains that arrived in the measured period; absent without rail. */
  trains?: TrainOutcome[]
  summary?: RunSummary
  /** Only when the plan asks for it. */
  completion?: RunCompletion
  /** Set when the executor itself failed (the replicate is `invalid: error`). */
  error?: string
}

export type ReplicateStatus = 'ok' | 'invalid: invariant' | 'invalid: failed' | 'invalid: error'

/**
 * The default executor: runs the engine headless as `tt:run` does, with sparse invariant sweeps. `handlers` replaces
 * decision-point handlers (tests use a deliberately broken set to prove invalid replicates).
 */
export function executeReplicateHeadless(plan: ReplicatePlan, handlers: Partial<HandlerSet> = {}): ReplicateResult {
  const started = performance.now()
  try {
    const sim = createSimulation(plan.scenario, handlers, {
      seed: plan.seed,
      asyncMode: 'pause',
      invariants: { failFast: false, sweepEvery: EXPERIMENT_SWEEP_EVERY },
    })
    const completion = plan.complete ? runToCompletion(sim) : undefined
    if (!completion) sim.runUntil({})
    const summary = summarizeRun(sim)
    const report = sim.kpiReport()
    const series = sim.kpiSeries()
    const headline = headlineKpis(series, report)
    const waits = Object.values(series.series['sts.wait-shc-s']?.entities ?? {}).flatMap((e) => e.total ?? [])
    const invariantViolations = summary.invariants.violations
    return {
      kpis: readExperimentKpis({ headline, report, trucksLeaving: trucksLeaving(sim.query.trucks()), stsBoxWaitS: waits.length > 0 ? waits.reduce((a, b) => a + b, 0) : null, invariantViolations }),
      ...(report.rail ? { trains: trainOutcomes(report.rail, sim.query.trains()) } : {}),
      invariantViolations,
      firstError: summary.firstError ? summary.firstError.message : null,
      wallMs: Math.round(performance.now() - started),
      summary,
      ...(completion ? { completion } : {}),
    }
  } catch (err) {
    return {
      kpis: {},
      invariantViolations: 0,
      firstError: null,
      wallMs: Math.round(performance.now() - started),
      error: (err as Error).message,
    }
  }
}

export function classify(r: ReplicateResult): ReplicateStatus {
  if (r.error) return 'invalid: error'
  if (r.firstError) return 'invalid: failed'
  if (r.invariantViolations > 0) return 'invalid: invariant'
  return 'ok'
}

/** True when a replicate result is valid (`ok`). */
export const replicateOk = (r: ReplicateResult) => classify(r) === 'ok'

export const failedReplicate = (error: string): ReplicateResult => ({ kpis: {}, invariantViolations: 0, firstError: null, wallMs: 0, error })

/** Run one replicate; an executor that throws gives an `invalid: error` result instead of ending the experiment. */
export function executeSafely(execute: (plan: ReplicatePlan) => ReplicateResult, plan: ReplicatePlan): ReplicateResult {
  try {
    return execute(plan)
  } catch (err) {
    return failedReplicate((err as Error).message)
  }
}
