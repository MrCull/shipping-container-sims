/** The beat-the-baseline challenge (#659): the target of a seed, what the player tries and how it went. Kept until the page closes, nowhere else; it never touches the run on screen or the settings. */
import { defineStore } from 'pinia'
import { computed, ref, shallowReactive, watch } from 'vue'
import type { RunCompletion } from '../experiment/completion'
import { failedReplicate, type ReplicateResult } from '../experiment/replicate'
import { runReplicates } from '../modules/replicateRunner'
import { CHALLENGE_SEEDS, CHALLENGE_STRATEGIES, challengePlan, pairingSpec, REFERENCE, runProblem, scoreAttempt, type Dispatch, type RunProblem, type Score } from '../modules/shuttleChallenge'
import { parseParam } from '../modules/strategyTuning'

export interface Attempt {
  dispatch: Dispatch
  command: string
  result: ReplicateResult
  score: Score
}

interface Round {
  /** Null until it has run, and after one that failed. */
  reference: RunCompletion | null
  referenceCommand: string
  /** Why the reference gives no target. */
  problem: RunProblem | null
  /** Oldest first. */
  attempts: Attempt[]
}

export const useChallengeStore = defineStore('terminal-twin-challenge', () => {
  const open = ref(false)
  const seed = ref<number>(CHALLENGE_SEEDS[0])
  const strategy = ref<string>(CHALLENGE_STRATEGIES[0])
  const pairingText = ref(String(pairingSpec(CHALLENGE_STRATEGIES[0]).default))

  const rounds = shallowReactive(new Map<number, Round>())
  const round = computed(() => rounds.get(seed.value) ?? null)
  const running = ref<'none' | 'reference' | 'attempt'>('none')
  let job: { cancel: () => void } | null = null

  const dispatch = computed<Dispatch | null>(() => {
    const spec = pairingSpec(strategy.value)
    if (!spec) return { strategy: strategy.value, pairingM: null }
    const pairingM = parseParam(pairingText.value, spec)
    return pairingM === null ? null : { strategy: strategy.value, pairingM }
  })
  const canTry = computed(() => running.value === 'none' && dispatch.value !== null && !!round.value?.reference)
  const last = computed(() => round.value?.attempts[round.value.attempts.length - 1] ?? null)

  function cancel(): void {
    job?.cancel()
    job = null
    running.value = 'none'
  }

  function run(what: 'reference' | 'attempt', on: number, by: Dispatch, ended: (result: ReplicateResult, command: string) => void): void {
    cancel()
    running.value = what
    const plan = challengePlan(on, by)
    const finish = (result: ReplicateResult): void => {
      job = null
      running.value = 'none'
      ended(result, plan.command)
    }
    try {
      job = runReplicates([plan], { onResult: (result) => finish(result), onDone: () => {} })
    } catch (err) {
      finish(failedReplicate(err instanceof Error ? err.message : String(err)))
    }
  }

  function runReference(): void {
    const on = seed.value
    rounds.delete(on)
    run('reference', on, REFERENCE, (result, referenceCommand) => {
      const problem = runProblem(result)
      rounds.set(on, { reference: problem ? null : result.completion!, referenceCommand, problem, attempts: [] })
    })
  }

  function attempt(): void {
    const by = dispatch.value
    const on = seed.value
    const reference = round.value?.reference
    if (!canTry.value || !by || !reference) return
    run('attempt', on, by, (result, command) => {
      const r = rounds.get(on)!
      rounds.set(on, { ...r, attempts: [...r.attempts, { dispatch: by, command, result, score: scoreAttempt(reference, result) }] })
    })
  }

  /** Every seed gets its own reference, run when it is first looked at. */
  watch([open, seed], () => {
    cancel()
    if (open.value && !round.value) runReference()
  }, { flush: 'sync' })

  return { open, seed, strategy, pairingText, round, running, dispatch, canTry, last, runReference, attempt, cancel }
})
