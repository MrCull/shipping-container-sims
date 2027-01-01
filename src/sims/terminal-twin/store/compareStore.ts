/** The comparison of two strategies (#653): what is asked, the runs in the background and their figures. Apart from `twinStore.ts`, as it never touches the run on screen. */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef } from 'vue'
import type { ExperimentPlan } from '../experiment/plan'
import type { ReplicateResult } from '../experiment/replicate'
import { t } from '../i18n/messages'
import { runReplicates } from '../modules/replicateRunner'
import { comparisonOutcome, comparisonPlan, MAX_HOURS, parseSeeds, seedPairs, type ComparisonQuestion } from '../modules/strategyComparison'
import { parseParam } from '../modules/strategyTuning'
import { useTwinStore } from './twinStore'

const HOUR_S = 3600

export const useCompareStore = defineStore('terminal-twin-compare', () => {
  const twin = useTwinStore()
  const open = ref(false)

  // what is asked, as typed
  const scenario = ref('shc-paired-dual-cycle')
  const baseline = ref('chained-nearest')
  const challenger = ref('paired-dual-cycle')
  const seedsText = ref('1, 2, 3, 4, 5, 6, 7, 8, 9, 10')
  const warmUpText = ref('0')
  const measuredText = ref('1')

  const seeds = computed(() => parseSeeds(seedsText.value))
  /** Whole seconds of a typed number of hours; null when it is none or out of range. */
  function seconds(text: string): number | null {
    const hours = parseParam(text, { min: 0, max: MAX_HOURS })
    return hours === null ? null : Math.round(hours * HOUR_S)
  }
  const warmUpS = computed(() => seconds(warmUpText.value))
  const measuredS = computed(() => seconds(measuredText.value))
  /** Why it cannot start; null when it can. */
  const problem = computed(() => {
    const max = twin.fmt.number(MAX_HOURS, 0)
    if (baseline.value === challenger.value) return t('compare.error.same')
    if (!seeds.value) return t('compare.error.seeds')
    if (warmUpS.value === null) return t('compare.error.warmUp', { max })
    if (!measuredS.value) return t('compare.error.measured', { max })
    return null
  })
  /** Null while there is a problem. */
  const question = computed<ComparisonQuestion | null>(() =>
    problem.value ? null : { scenario: scenario.value, baseline: baseline.value, challenger: challenger.value, seeds: seeds.value!, warmUpS: warmUpS.value!, measuredS: measuredS.value! },
  )

  // the last comparison that was started, whatever is asked by now
  const asked = shallowRef<{ question: ComparisonQuestion; plan: ExperimentPlan } | null>(null)
  const results = shallowRef<readonly ReplicateResult[]>([])
  const status = ref<'none' | 'running' | 'done' | 'cancelled'>('none')
  const failure = ref<string | null>(null)
  let job: { cancel: () => void } | null = null

  const pairs = computed(() => (asked.value ? seedPairs(asked.value.plan, results.value) : []))
  /** Only of a comparison that ran to its end. */
  const outcome = computed(() => (asked.value && status.value === 'done' ? comparisonOutcome(asked.value.plan, results.value) : null))

  function start(): void {
    const q = question.value
    if (!q || status.value === 'running') return
    failure.value = null
    results.value = []
    status.value = 'none'
    asked.value = null
    try {
      const plan = comparisonPlan(q)
      asked.value = markRaw({ question: q, plan })
      status.value = 'running'
      job = runReplicates(plan.replicates, {
        onResult: (result) => (results.value = [...results.value, result]),
        onDone: () => (status.value = 'done'),
      })
    } catch (err) {
      status.value = 'none'
      failure.value = err instanceof Error ? err.message : String(err)
    }
  }

  function cancel(): void {
    if (status.value !== 'running') return
    job?.cancel()
    job = null
    status.value = 'cancelled'
  }

  function dispose(): void {
    cancel()
    open.value = false
  }

  return { open, scenario, baseline, challenger, seedsText, warmUpText, measuredText, question, problem, asked, results, status, failure, pairs, outcome, start, cancel, dispose }
})
