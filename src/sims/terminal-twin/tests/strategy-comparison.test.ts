/** The browser's comparison of two strategies (#653): the same figures and verdicts as `tt:experiment`, and its runner. */
import { describe, expect, it } from 'vitest'
import { runExperiment } from '../cli/experiment'
import type { ExperimentPlan } from '../experiment/plan'
import { executeReplicateHeadless, type ReplicatePlan, type ReplicateResult } from '../experiment/replicate'
import { compareReplicates } from '../experiment/statistics'
import { runReplicates, type ReplicateWorker } from '../modules/replicateRunner'
import { comparisonOutcome, comparisonPlan, parseSeeds, strategySettings, type ComparisonQuestion } from '../modules/strategyComparison'
import { fixtures } from '../scenario/fixtures'

const QUESTION: ComparisonQuestion = { scenario: 'shc-paired-dual-cycle', baseline: 'chained-nearest', challenger: 'paired-dual-cycle', seeds: [1, 2, 3], warmUpS: 0, measuredS: 3600 }
const ok = (ratio: number | null, moves: number | null): ReplicateResult => ({ kpis: { shcEmptyTravelRatio: ratio, movesDone: moves }, invariantViolations: 0, firstError: null, wallMs: 0 })

/** Results in plan order from [ratio, moves] by strategy, per seed. */
const resultsOf = (plan: ExperimentPlan, a: ReplicateResult[], b: ReplicateResult[]): ReplicateResult[] =>
  plan.replicates.map((r) => (r.config === plan.baseline ? a : b)[plan.seeds.indexOf(r.seed)])

describe('strategy comparison', () => {
  it('gives the figures, intervals and verdicts of tt:experiment', () => {
    const plan = comparisonPlan(QUESTION)
    const results = plan.replicates.map((p) => executeReplicateHeadless(p))
    const o = comparisonOutcome(plan, results)
    const report = runExperiment(plan.file)
    for (const [i, p] of plan.replicates.entries()) expect(report.replicates.find((r) => r.config === p.config && r.seed === p.seed)?.kpis).toEqual(results[i].kpis)
    expect(o.primary.n).toBe(3)
    expect(o.primary).toEqual(report.comparisons.find((c) => c.kpi === 'shcEmptyTravelRatio'))
    expect(o.guardKpi).toEqual(report.comparisons.find((c) => c.kpi === 'movesDone'))
    expect(o.guard).toEqual(report.guards[0].statuses['paired-dual-cycle'])
    expect(plan.replicates.map((r) => r.command).sort()).toEqual(report.replicates.map((r) => r.command).sort())
  })

  const A = [ok(0.4, 100), ok(0.3, 100), ok(0.8, 100)]
  const B = (moves: number) => [ok(0.3, moves), ok(0.2, moves), ok(null, moves)]

  it('pairs by seed for each figure apart, and holds the limit at exactly 2 %', () => {
    const plan = comparisonPlan(QUESTION)
    const o = comparisonOutcome(plan, resultsOf(plan, A, B(98)))
    expect(o.primary).toMatchObject({ n: 2, baseline: { n: 3 }, configStats: { n: 2 } })
    expect(o.primary.meanDiff).toBeCloseTo(-0.1, 12)
    expect(o.guardKpi.n).toBe(3)
    expect(o.guard.status).toBe('held')
    expect(o.conclusion).toBe('better')
    // the runs of the two sides in two other orders
    const side = (config: string, results: ReplicateResult[], order: number[]) => order.map((i) => ({ config, seed: plan.seeds[i], status: 'ok' as const, kpis: results[i].kpis }))
    const again = compareReplicates({ configs: ['a', 'b'], baseline: 'a', seeds: [1, 2, 3], replicates: [...side('b', B(98), [2, 0, 1]), ...side('a', A, [1, 2, 0])] })
    expect(again.comparisons.find((c) => c.kpi === 'shcEmptyTravelRatio')).toEqual({ ...o.primary, config: 'b' })
  })

  it('names no winner when the limit breaks, or with fewer than two valid pairs', () => {
    const plan = comparisonPlan(QUESTION)
    expect(comparisonOutcome(plan, resultsOf(plan, A, B(97)))).toMatchObject({ guard: { status: 'breached' }, conclusion: 'guard.breached' })
    const failed = { ...ok(0.2, 98), firstError: 'boom' }
    const short = comparisonOutcome(plan, resultsOf(plan, A, [B(98)[0], failed, B(98)[2]]))
    expect(short.primary).toMatchObject({ n: 1, ci: null, verdict: 'insufficient data' })
    expect(short.primary.meanDiff).toBeCloseTo(-0.1, 12)
    expect(short.conclusion).toBe('short')
    const one = comparisonPlan({ ...QUESTION, seeds: [7] })
    expect(comparisonOutcome(one, [ok(0.4, 100), ok(0.1, 100)]).conclusion).toBe('short')
  })

  it('takes an interval that touches zero as inconclusive, zero as a figure, and no change against a mean of zero', () => {
    const plan = comparisonPlan({ ...QUESTION, seeds: [1, 2] })
    const o = comparisonOutcome(plan, resultsOf(plan, [ok(0, 10), ok(0, 10)], [ok(0, 10), ok(0, 10)]))
    expect(o.primary).toMatchObject({ n: 2, meanDiff: 0, ci: [0, 0], relativeChangePct: null })
    expect(o.conclusion).toBe('open')
  })

  it('names the limit it could not check', () => {
    const plan = comparisonPlan(QUESTION)
    const noMoves = [ok(0.3, null), ok(0.2, null), ok(0.7, null)]
    expect(comparisonOutcome(plan, resultsOf(plan, A, noMoves)).conclusion).toBe('guard.insufficient')
    const spread = [ok(0.3, 90), ok(0.2, 110), ok(0.7, 100)]
    expect(comparisonOutcome(plan, resultsOf(plan, A, spread)).conclusion).toBe('guard.uncertain')
  })

  it.each([['1, 2, 3', [1, 2, 3]], ['5 7;9', [5, 7, 9]], ['', null], ['1,1', null], ['1.5', null], ['-4, 0', [-4, 0]], ['1 2 3 4 5 6 7 8 9 10', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]], ['a', null], ['1 2 3 4 5 6 7 8 9 10 11', null]])('reads the seeds "%s"', (text, seeds) => {
    expect(parseSeeds(text)).toEqual(seeds)
  })

  it('says which numbers a strategy runs with, also one that the scenario sets elsewhere', () => {
    const own = fixtures['shc-prepositioning']
    expect(strategySettings({ ...own, queueAreas: { ...own.queueAreas!, predispatchMarginS: 40 } })).toEqual([{ label: 'PREDISPATCH_MARGIN_S (s)', value: 40 }])
    expect(strategySettings(fixtures['shc-paired-dual-cycle'])).toEqual([{ label: 'Pairing distance (m)', value: 150 }])
  })
})

describe('replicate runner', () => {
  class FakeWorker implements ReplicateWorker {
    onmessage: ReplicateWorker['onmessage'] = null
    onerror: ReplicateWorker['onerror'] = null
    plans: ReplicatePlan[] = []
    stopped = false
    postMessage(plan: ReplicatePlan) {
      this.plans.push(plan)
    }
    terminate() {
      this.stopped = true
    }
    answer(r = ok(0.5, 1)) {
      this.onmessage?.({ data: r } as MessageEvent<ReplicateResult>)
    }
  }
  function setUp() {
    const workers: FakeWorker[] = []
    const log: string[] = []
    const run = () =>
      runReplicates(comparisonPlan(QUESTION).replicates, { onResult: (r) => log.push(r.error ?? 'ok'), onDone: () => log.push('done') }, () => {
        workers.push(new FakeWorker())
        return workers[workers.length - 1]
      })
    return { workers, log, run }
  }

  it('sends one run at a time and ends its worker after the last', () => {
    const { workers, log, run } = setUp()
    run()
    for (let i = 1; i <= 6; i++) {
      expect(workers[0].plans).toHaveLength(i)
      workers[0].answer()
    }
    expect(log).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'done'])
    expect(workers).toHaveLength(1)
    expect(workers[0].stopped).toBe(true)
  })

  it('stops at once, drops a late answer, and a new start has its own worker', () => {
    const { workers, log, run } = setUp()
    const job = run()
    workers[0].answer()
    job.cancel()
    expect(workers[0].stopped).toBe(true)
    workers[0].answer()
    expect(log).toEqual(['ok'])
    run()
    workers[0].answer()
    workers[1].answer()
    expect(log).toEqual(['ok', 'ok'])
  })

  it('counts a broken worker as one invalid run and goes on', () => {
    const { workers, log, run } = setUp()
    run()
    workers[0].onerror?.({ message: 'out of memory' } as ErrorEvent)
    workers[1].answer()
    expect(log).toEqual(['out of memory', 'ok'])
  })
})
