/** Runs a replicate with the code of another checkout (`tt:experiment --before`). */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ReplicatePlan, ReplicateResult } from './experiment'

type ExperimentModule = Pick<typeof import('./experiment'), 'executeReplicateHeadless' | 'planExperiment'>

/**
 * The other checkout resolves the preset or fixture itself, so a change to a scenario counts as much as one to the engine.
 * The CLI, engine and scenario code import each other by relative paths only, so nothing of this checkout gets in.
 */
export async function executeBefore(plan: ReplicatePlan, before: NonNullable<ReplicatePlan['before']>): Promise<ReplicateResult> {
  try {
    const url = pathToFileURL(join(before.dir, 'src/sims/terminal-twin/cli/experiment.ts')).href
    const theirs = (await import(/* @vite-ignore */ url)) as ExperimentModule
    const same = theirs.planExperiment(before.file, before.options).replicates.find((r) => r.config === plan.config && r.seed === plan.seed)
    if (!same) throw new Error(`no replicate ${plan.config}, seed ${plan.seed}`)
    return theirs.executeReplicateHeadless(same)
  } catch (err) {
    return { kpis: {}, invariantViolations: 0, firstError: null, wallMs: 0, error: `before: ${(err as Error).message}` }
  }
}
