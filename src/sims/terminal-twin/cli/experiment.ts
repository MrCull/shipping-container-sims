/**
 * Experiment runner of the CLI (spec #309): runs every config of an experiment file on every seed through an injectable
 * replicate executor and assembles an `ExperimentReport`. The plan, the replicate, the KPI catalogue and the statistics are in
 * `../experiment/`, which the browser shares (#653). No file or process work here beyond calling the executor; the CLI is
 * `experimentCli.ts`.
 *
 * Report format `terminal-twin-experiment-report` (version 2 added `guards`; version 3 added `expanded.warmUpS` and `warnings`; version 4 added each replicate's
 * `eventLogHash`; version 5 added `trains`).
 */
import { arch, cpus } from 'node:os'
import { ENGINE_VERSION } from '../engine'
import { EXPERIMENT_KPIS, type KpiDirection } from '../experiment/kpis'
import { ExperimentError, expandConfigs, planExperiment, type ExperimentConfig, type ExperimentFile, type ExperimentOptions, type ExperimentPlan } from '../experiment/plan'
import { classify, executeReplicateHeadless, executeSafely, type ReplicatePlan, type ReplicateResult, type ReplicateStatus } from '../experiment/replicate'
import { pairTrains, type TrainPair } from '../experiment/trains'
import { compareReplicates, type Comparison, type ExperimentGuard, type GuardResult, type Verdict } from '../experiment/statistics'

export * from '../experiment/kpis'
export * from '../experiment/plan'
export * from '../experiment/replicate'
export * from '../experiment/statistics'
export * from '../experiment/trains'
export { mergePatch } from '../experiment/mergePatch'

export const EXPERIMENT_REPORT_FORMAT = 'terminal-twin-experiment-report'
export const EXPERIMENT_REPORT_VERSION = 5

export interface ExperimentReport {
  format: typeof EXPERIMENT_REPORT_FORMAT
  version: typeof EXPERIMENT_REPORT_VERSION
  experiment: ExperimentFile
  expanded: { configs: ExperimentConfig[]; baseline: string; seeds: number[]; warmUpS: number; horizonS: number }
  /** Validation warnings (for example a yardStart warm-up the experiment's warm-up replaces). */
  warnings: string[]
  provenance: {
    engineVersion: string
    commit: string | null
    node: string
    cpu: string
    /** Timing fields: the only fields that differ between two runs of the same experiment. */
    startedAt: string
    endedAt: string
  }
  replicates: {
    config: string
    seed: number
    status: ReplicateStatus
    /** Timing field. */
    wallMs: number
    kpis: Record<string, number | null>
    invariantViolations: number
    firstError: string | null
    /** The replicate's event-log hash (null when the executor failed); its `command` reproduces it. */
    eventLogHash: string | null
    command: string
  }[]
  comparisons: Comparison[]
  primary: { kpi: string; direction: KpiDirection; verdicts: Record<string, Verdict> }
  /** One entry per guard of the file, with a result per non-baseline config. */
  guards: (ExperimentGuard & { direction: KpiDirection; statuses: Record<string, GuardResult> })[]
  droppedSeeds: { config: string; seed: number; reason: string }[]
  /** With rail: every train of the measured period in both runs of a pair; empty without, or when one side does not report its trains (an older commit, `--before`). */
  trains: TrainPair[]
  notes: string[]
}

export interface RunExperimentOptions {
  executeReplicate?: (plan: ReplicatePlan) => ReplicateResult
  /** Called after each replicate. */
  onProgress?: (done: number, total: number) => void
  /** Provenance the caller knows (the core does no process work). */
  commit?: string | null
}

/** Names of the two configs of a `--before` experiment. */
export const BEFORE = 'before'
export const AFTER = 'after'

/**
 * Turns an experiment into "this checkout against another one" (`tt:experiment --before`): its one config, or the bare
 * base, runs with the other commit's code as `before` (the baseline) and with this code as `after`.
 */
export function planBeforeAfter(file: ExperimentFile, before: { dir: string; commit: string }, options: ExperimentOptions = {}): ExperimentPlan {
  const own = expandConfigs(file)
  if (own.length > 1) throw new ExperimentError(`--before compares two commits on one config; this file has ${own.length}: ${own.map((c) => c.name).join(', ')}`)
  const plan = planExperiment({ ...file, grid: undefined, configs: [BEFORE, AFTER].map((name) => ({ ...own[0], name })), baseline: BEFORE }, options)
  const replicates = plan.replicates.map((r) =>
    r.config === BEFORE ? { ...r, command: `${r.command} # at ${before.commit}`, before: { dir: before.dir, file: plan.file, options } } : r,
  )
  return { ...plan, replicates }
}

/** Index in `plan.replicates` of the baseline's first seed: the replicate that runs first (the primary KPI probe). */
export const baselineProbeIndex = (plan: ExperimentPlan) =>
  plan.replicates.findIndex((r) => r.config === plan.baseline && r.seed === plan.seeds[0])

/**
 * Throws `ExperimentError` when the baseline probe ran cleanly but the primary KPI is null on it (the KPI does not
 * apply to the base scenario, so no config could ever be compared on it). An invalid probe says nothing either way.
 */
export function checkBaselineProbe(plan: ExperimentPlan, result: ReplicateResult): void {
  const kpi = plan.file.primary.kpi
  if (classify(result) === 'ok' && (result.kpis[kpi] ?? null) === null)
    throw new ExperimentError(
      `Primary KPI "${kpi}" is null on the baseline "${plan.baseline}" (seed ${plan.seeds[0]}): it does not apply to this scenario; pick another primary KPI`,
    )
}

/**
 * Run every replicate of a plan with `runBatch` (results in the order given): the baseline probe alone first, checked
 * with `checkBaselineProbe`, then the rest. Returns the results in plan order.
 */
export async function runPlanned(
  plan: ExperimentPlan,
  runBatch: (plans: ReplicatePlan[]) => Promise<ReplicateResult[]> | ReplicateResult[],
): Promise<ReplicateResult[]> {
  const probe = baselineProbeIndex(plan)
  const [first] = await runBatch([plan.replicates[probe]])
  checkBaselineProbe(plan, first)
  const rest = await runBatch(plan.replicates.filter((_, i) => i !== probe))
  return plan.replicates.map((_, i) => (i === probe ? first : rest[i < probe ? i : i - 1]))
}

/** Run an experiment in process, one replicate after another, and return its report. Throws `ExperimentError` for an invalid file. */
export function runExperiment(file: ExperimentFile, options: RunExperimentOptions = {}): ExperimentReport {
  const plan = planExperiment(file)
  const startedAt = new Date().toISOString()
  const execute = options.executeReplicate ?? executeReplicateHeadless
  const probe = baselineProbeIndex(plan)
  const results: ReplicateResult[] = new Array(plan.replicates.length)
  let done = 0
  const run = (i: number) => {
    results[i] = executeSafely(execute, plan.replicates[i])
    options.onProgress?.(++done, plan.replicates.length)
  }
  run(probe)
  checkBaselineProbe(plan, results[probe])
  for (let i = 0; i < plan.replicates.length; i++) if (i !== probe) run(i)
  return assembleReport(plan, results, { commit: options.commit ?? null, startedAt, endedAt: new Date().toISOString() })
}

/**
 * The report of a planned experiment from its results (`results[i]` belongs to `plan.replicates[i]`, whatever order
 * they ran in, so parallel runs give the same report as sequential ones apart from the timing fields).
 */
export function assembleReport(
  plan: ExperimentPlan,
  results: ReplicateResult[],
  provenance: { commit: string | null; startedAt: string; endedAt: string },
): ExperimentReport {
  const { file, warnings, configs, seeds, baseline } = plan
  const replicates: ExperimentReport['replicates'] = plan.replicates.map((p, i) => {
    const result = results[i]
    return {
      config: p.config,
      seed: p.seed,
      status: classify(result),
      wallMs: result.wallMs,
      kpis: result.kpis,
      invariantViolations: result.invariantViolations,
      firstError: result.error ?? result.firstError,
      eventLogHash: result.summary?.eventLogHash ?? null,
      command: p.command,
    }
  })

  const names = configs.map((c) => c.name)
  const { comparisons, guards, droppedSeeds } = compareReplicates({ configs: names, baseline, seeds, replicates, guards: file.guards })
  const verdicts = Object.fromEntries(comparisons.filter((c) => c.kpi === file.primary.kpi).map((c) => [c.config, c.verdict]))

  const notes: string[] = []
  if (configs.length > 2)
    notes.push('No correction for multiple comparisons: with many configs, expect some false "better" or "worse" verdicts.')
  return {
    format: EXPERIMENT_REPORT_FORMAT,
    version: EXPERIMENT_REPORT_VERSION,
    experiment: file,
    expanded: { configs, baseline, seeds, warmUpS: plan.warmUpS, horizonS: plan.horizonS },
    warnings,
    provenance: {
      engineVersion: ENGINE_VERSION,
      commit: provenance.commit,
      node: process.version,
      cpu: `${cpus()[0]?.model ?? 'unknown'} (${cpus().length} cores, ${arch()})`,
      startedAt: provenance.startedAt,
      endedAt: provenance.endedAt,
    },
    replicates,
    comparisons,
    primary: { kpi: file.primary.kpi, direction: EXPERIMENT_KPIS[file.primary.kpi].direction, verdicts },
    guards,
    droppedSeeds,
    trains: pairTrains({
      configs: names,
      baseline,
      seeds,
      replicates: plan.replicates.map((p, i) => ({ config: p.config, seed: p.seed, trains: classify(results[i]) === 'ok' ? results[i].trains : undefined })),
    }),
    notes,
  }
}
