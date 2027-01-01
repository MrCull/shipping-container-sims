/**
 * Beat the baseline (#659): one shuttle test bench as a challenge. Everything but the dispatch of the shuttle carriers is fixed by
 * the fixture, which is never changed. The target is a run of the reference strategy on the same seed, with the same engine. To
 * win, a run does the same ship work with strictly fewer empty metres and ends no later. Values are compared as the engine gives
 * them, without a tolerance; only the dialog rounds.
 */
import type { RunCompletion } from '../experiment/completion'
import { classify, type ReplicatePlan, type ReplicateResult } from '../experiment/replicate'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { declaredParams, withParam, withStrategy } from './strategyTuning'

export const CHALLENGE_FIXTURE = 'shc-paired-dual-cycle'
/** The seed to learn on, where some pairing distances win and others do not, and a second one to test the idea on. */
export const CHALLENGE_SEEDS = [73, 78] as const
export const REFERENCE_STRATEGY = 'chained-nearest'
export const CHALLENGE_STRATEGIES = ['paired-dual-cycle', 'chained-nearest', 'nearest-job'] as const
export const PAIRING_PARAM = 'PAIRING_RADIUS_M'

export interface Dispatch {
  strategy: string
  /** Null for a strategy without one. */
  pairingM: number | null
}

export const REFERENCE: Dispatch = { strategy: REFERENCE_STRATEGY, pairingM: null }

export const pairingSpec = (strategy: string) => declaredParams('shcDispatch', strategy)[PAIRING_PARAM]

/** The run of one dispatch on one seed, to the fixture's own end: both vessels away. */
export function challengePlan(seed: number, { strategy, pairingM }: Dispatch): ReplicatePlan {
  const scenario: ScenarioConfig = structuredClone(fixtures[CHALLENGE_FIXTURE])
  let decisions = withStrategy(scenario.decisions ?? {}, 'shcDispatch', strategy)
  if (pairingM !== null) decisions = withParam(decisions, 'shcDispatch', PAIRING_PARAM, pairingM)
  const command = [`pnpm run tt:run --fixture ${CHALLENGE_FIXTURE} --seed ${seed} --async-mode pause --strategy shcDispatch=${strategy}`]
  if (pairingM !== null) command.push(`--param shcDispatch.${PAIRING_PARAM}=${pairingM}`)
  return { config: strategy, seed, scenario: { ...scenario, decisions }, command: command.join(' '), complete: true }
}

/** The ship work of the fixture: how many boxes each vessel has to discharge and load. */
function workOfFixture(): { vessels: string[]; counts: Map<string, number> } {
  const calls = fixtures[CHALLENGE_FIXTURE].vessels
  const counts = new Map(calls.flatMap((c) => [[`${c.id} discharge`, c.discharge ?? 0], [`${c.id} load`, c.load ?? 0]] as [string, number][]).filter(([, n]) => n > 0))
  return { vessels: calls.map((c) => c.id).sort(), counts }
}

/** Why a run does not count. */
export type RunProblem =
  | { kind: 'error'; message: string }
  | { kind: 'invariant'; count: number }
  /** It ended early, or not every box was moved, or not both vessels left. */
  | { kind: 'unfinished'; done: number; planned: number; left: number; ships: number }
  | { kind: 'noScore' }
  /** Its work, engine, scenario or seed is not that of the reference. */
  | { kind: 'other' }

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

/** What is wrong with a run on its own; null for one that may be scored. */
export function runProblem(result: ReplicateResult): RunProblem | null {
  const status = classify(result)
  if (status === 'invalid: invariant') return { kind: 'invariant', count: result.invariantViolations }
  const run = result.completion
  if (status !== 'ok' || !run) return { kind: 'error', message: result.error ?? result.firstError ?? '' }
  const { vessels, counts } = workOfFixture()
  const planned = [...counts.values()].reduce((a, b) => a + b, 0)
  const wholePlan = [...counts].every(([prefix, n]) => run.planned.filter((w) => w.startsWith(`${prefix} `)).length === n) && run.planned.length === planned
  if (run.status !== 'ended' || !wholePlan || !sameList(run.done, run.planned) || !sameList(run.departed, vessels)) {
    const done = new Set(run.done)
    return { kind: 'unfinished', done: run.planned.filter((w) => done.has(w)).length, planned, left: run.departed.length, ships: vessels.length }
  }
  if (run.shcEmptyDistanceM === null || !Number.isFinite(run.shcEmptyDistanceM) || !Number.isFinite(run.finishedAtS)) return { kind: 'noScore' }
  return null
}

/** `distance`, `time` and `both` name the targets that were missed. */
export type Verdict = 'win' | 'draw' | 'distance' | 'time' | 'both'

export type Score =
  | { valid: false; problem: RunProblem }
  | {
      valid: true
      verdict: Verdict
      /** Attempt minus reference. */
      distanceM: number
      timeS: number
      /** Event for event the run of the reference. */
      identical: boolean
    }

/** Scores an attempt against a reference that has no `runProblem` of its own. */
export function scoreAttempt(reference: RunCompletion, result: ReplicateResult): Score {
  const problem = runProblem(result)
  if (problem) return { valid: false, problem }
  const run = result.completion!
  const same = run.engineVersion === reference.engineVersion && run.scenario === reference.scenario && run.seed === reference.seed && sameList(run.planned, reference.planned)
  if (!same) return { valid: false, problem: { kind: 'other' } }
  const [distance, target] = [run.shcEmptyDistanceM!, reference.shcEmptyDistanceM!]
  const late = run.finishedAtS > reference.finishedAtS
  const verdict: Verdict =
    distance < target ? (late ? 'time' : 'win') : distance === target && run.finishedAtS === reference.finishedAtS ? 'draw' : late ? 'both' : 'distance'
  return { valid: true, verdict, distanceM: distance - target, timeS: run.finishedAtS - reference.finishedAtS, identical: run.trace === reference.trace }
}
