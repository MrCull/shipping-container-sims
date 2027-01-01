/** The change figures of a run against the pinned baseline (#634). */
import { describe, expect, it } from 'vitest'
import type { HeadlineKpis } from '../engine'
import { createFormatter } from '../i18n/format'
import { compareRuns, comparisonWarnings } from '../modules/runComparison'
import type { RunSummary } from '../modules/runSummary'

const fmt = createFormatter({ locale: 'en-GB', units: 'metric' })
const run = (h: Partial<HeadlineKpis>, more: Partial<RunSummary> = {}): RunSummary =>
  ({ scenario: 'a', seed: 1, warmUpS: 0, inWarmUp: false, measuredS: 3600, failed: false, headline: { movesDone: 0, grossMovesPerHour: null, truckTurnaroundS: null, shcEmptyTravelRatio: null, ...h }, ...more }) as RunSummary
const changes = (a: RunSummary, b: RunSummary) => Object.fromEntries(compareRuns(a, b, fmt).map((r) => [r.id, r.change]))

describe('compareRuns', () => {
  it('is this run minus the baseline, a share in percentage points', () => {
    const base = run({ movesDone: 200, grossMovesPerHour: 100, truckTurnaroundS: 1800, shcEmptyTravelRatio: 0.38 })
    const now = run({ movesDone: 210, grossMovesPerHour: 95, truckTurnaroundS: 1710, shcEmptyTravelRatio: 0.29 })
    expect(changes(base, now)).toEqual({ moves: '+10 (+5.0 %)', gross: '−5.0 (−5.0 %)', truckTurnaround: '−1 min 30 s (−5.0 %)', shcEmpty: '−9.0 percentage points' })
  })

  it('has no percentage from a zero baseline, and no change where a figure is missing', () => {
    expect(changes(run({ movesDone: 0, truckTurnaroundS: 60 }), run({ movesDone: 5 }))).toEqual({ moves: '+5', gross: '–', truckTurnaround: '–', shcEmpty: '–' })
  })

  it('shows zero without a sign for an identical run', () => {
    const r = run({ movesDone: 10, grossMovesPerHour: 30.04, truckTurnaroundS: 60, shcEmptyTravelRatio: 0.5 })
    expect(changes(r, r)).toEqual({ moves: '0 (0.0 %)', gross: '0.0 (0.0 %)', truckTurnaround: '0 s (0.0 %)', shcEmpty: '0.0 percentage points' })
  })
})

describe('comparisonWarnings', () => {
  it('names each difference that makes the comparison unfair', () => {
    expect(comparisonWarnings(run({}), run({}))).toEqual([])
    expect(comparisonWarnings(run({}), run({}, { scenario: 'b', seed: 2, measuredS: 60, failed: true }))).toHaveLength(4)
  })
})
