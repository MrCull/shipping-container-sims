/** Forecasts of a ship's finish: taken while the run goes, judged on days of their own (#665). */
import { describe, expect, it } from 'vitest'
import { createSimulation, type Simulation } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { quantile, startRun } from '../study/common'
import { captureShift, openWork } from '../study/forecast/capture'
import { evaluateForecasts, rangeOf, rangeScore } from '../study/forecast/evaluate'
import { demandDay, demandDayOf, simulateForecasts } from '../study/forecast/simulate'
import type { ForecastData, ForecastRow, ShiftMeta, SplitGroup } from '../study/forecast/types'

const ship = fixtures['crane-split-4sts']
const pair = fixtures['two-vessels-compete-for-berth']

describe('taking the forecasts', () => {
  /** One ship that works for over an hour, and one that does not. */
  const long = { ...ship, vessels: ship.vessels.map((v) => ({ ...v, discharge: 90, load: 90, maxSts: 2 })) }

  it('when the ship gets its cranes, and one hour later, without changing the run', () => {
    const [watched, plain] = [startRun(long, 1), startRun(long, 1)]
    const { forecasts, outcomes, skipped } = captureShift(watched, 's')
    plain.runUntil({ maxEvents: watched.eventLog().length - plain.eventLog().length })
    expect(watched.eventLogHash()).toBe(plain.eventLogHash())
    expect(forecasts.map((f) => [f.checkpoint, f.atS])).toEqual([['initial', 600], ['refresh', 4200]])
    const a = plain.planAccuracy()[0]
    expect(forecasts[0].finishS).toBe(a.predictedFinishS)
    expect(outcomes).toEqual([{ shift: 's', call: 'V001', finishS: a.actualFinishS }])
    expect(skipped).toEqual([])
    expect(forecasts[0].remainingMoves).toBe(90) // no yard in this scenario: nothing to load
    expect(forecasts[1].remainingMoves).toBeLessThan(90)
  })

  it('the second one is the plan as it reads at that second, event or not, and nothing later counts', () => {
    const taken = captureShift(startRun(long, 1), 's').forecasts[1]
    const sim = startRun(long, 1)
    sim.runUntil({ time: 4200 })
    expect(sim.now).toBe(4200)
    const then = openWork(sim, 'V001')!
    expect([taken.finishS, taken.remainingMoves, taken.events]).toEqual([then.finishS, then.remainingMoves, sim.eventLog().length])
    // stopping the run right after it gives the same rows: what comes later is not known to them
    const cut = captureShift(startRun(long, 1), 's', 4201)
    expect(cut.forecasts).toEqual(captureShift(startRun(long, 1), 's').forecasts)
    expect(cut.outcomes[0].finishS).toBeNull()
  })

  it('a plan that changes a second later leaves the second one as it was taken', () => {
    const four = { ...ship, vessels: ship.vessels.map((v) => ({ ...v, discharge: 400 })) }
    const sim = startRun(four, 2)
    sim.runUntil({ time: 4201 })
    const open = sim.bayTransfers('V001').find((x) => x.problem === null)
    expect(open).toBeDefined()
    sim.inject('CraneBayTransferRequested', 4201, {}, open!.transfer)
    sim.runUntil({ eventType: 'CraneBayTransferred' })
    expect(sim.cranePlan('V001')!.revision).toBeGreaterThan(1)
    const captured = captureShift(startRun(four, 2), 's', 4200).forecasts
    expect(captured.map((f) => f.atS)).toEqual([600, 4200])
    // the first one is the plan's own, and the change did not touch it
    expect(sim.planAccuracy()[0].predictedFinishS).toBe(captured[0].finishS)
  })

  it('a ship that is done first, or a run that stops first, has no second one, and the reason', () => {
    expect(captureShift(startRun(ship, 1), 's').skipped).toEqual([{ shift: 's', call: 'V001', checkpoint: 'refresh', reason: 'completed-before' }])
    expect(captureShift(startRun(long, 1), 's', 2000).skipped).toEqual([{ shift: 's', call: 'V001', checkpoint: 'refresh', reason: 'stopped-before' }])
    const none = captureShift(startRun(long, 1), 's', 10)
    expect(none.skipped.map((s) => s.reason)).toEqual(['no-plan', 'no-plan'])
    expect(none.forecasts).toEqual([])
  })

  it('a ship done exactly on the second of the checkpoint has no work left to forecast', () => {
    const sim = startRun(ship, 1)
    sim.runUntil()
    const end = sim.planAccuracy()[0].actualFinishS!
    const at: Simulation = startRun(ship, 1)
    at.runUntil({ time: end })
    expect(openWork(at, 'V001')).toBeNull()
    const before = startRun(ship, 1)
    before.runUntil({ time: end - 200 })
    expect(openWork(before, 'V001')).not.toBeNull()
  })

  it('each ship has its own hour', () => {
    const rows = captureShift(createSimulation(pair), 's')
    expect(rows.forecasts.filter((f) => f.checkpoint === 'initial').map((f) => f.call).sort()).toEqual(['V001', 'V002'])
    expect(rows.outcomes).toHaveLength(2)
  })
})

// ── judging ─────────────────────────────────────────────────────────────────

const shift = (id: string, group: SplitGroup, more: Partial<ShiftMeta> = {}): ShiftMeta => ({ id, group, day: id, workload: 'normal', layout: 'L', ...more })
const row = (shiftId: string, more: Partial<ForecastRow> = {}): ForecastRow => ({ shift: shiftId, call: 'V1', checkpoint: 'initial', atS: 500, finishS: 1000, cranes: 2, remainingMoves: 50, revision: 1, predictor: 'p', ...more })
const data = (more: Partial<ForecastData>): ForecastData => ({ study: 'test', basis: 'synthetic', engineVersion: 'x', shifts: [], forecasts: [], skipped: [], outcomes: [], ...more })
/** Errors in seconds of one-call shifts. */
const shiftsOf = (group: SplitGroup, errors: (number | null)[]) => errors.map((e, i) => ({ meta: shift(`${group}${i}`, group), row: row(`${group}${i}`), outcome: { shift: `${group}${i}`, call: 'V1', finishS: e === null ? null : 1000 + e } }))
const pack = (list: ReturnType<typeof shiftsOf>, more: Partial<ForecastData> = {}): ForecastData => data({ shifts: list.map((x) => x.meta), forecasts: list.map((x) => x.row), outcomes: list.map((x) => x.outcome), ...more })
const TWENTY = Array.from({ length: 20 }, (_, i) => -100 + 10 * i)

describe('judging the forecasts', () => {
  it('the nine London Gateway ships were 239 minutes late in the middle', () => {
    const days = [[124, 320, 69, 64], [217, 258, 599, 239, 554]]
    const shifts = days.map((_, d) => shift(`day${d}`, 'test'))
    const calls = days.flatMap((list, d) => list.map((m, i) => ({ d, call: `V${i}`, late: m * 60 })))
    const r = evaluateForecasts(data({ shifts, forecasts: calls.map((c) => row(`day${c.d}`, { call: c.call })), outcomes: calls.map((c) => ({ shift: `day${c.d}`, call: c.call, finishS: 1000 + c.late })) }))
    expect(r.scores[0]).toMatchObject({ predictor: 'plan', calls: 9, days: 2, medianS: 239 * 60, medianSizeS: 239 * 60, coverage: null })
  })

  it('takes the range from the errors of twenty days, and scores it', () => {
    expect(quantile(TWENTY, 0.1)).toBeCloseTo(-81)
    expect(quantile(TWENTY, 0.9)).toBeCloseTo(71)
    for (const [late, score, inRange] of [[71, 152, true], [80, 242, false], [-81, 152, true]] as const) {
      const r = evaluateForecasts(pack([...shiftsOf('calibration', TWENTY), ...shiftsOf('test', [late])]))
      const p = r.rows[0].plan
      expect(p.range!.lowS).toBeCloseTo(919)
      expect(p.range!.highS).toBeCloseTo(1071)
      expect(p.scoreS).toBeCloseTo(score)
      expect(p.inRange).toBe(inRange)
    }
  })

  it('gives no range when two of the twenty are the same day', () => {
    const list = [...shiftsOf('calibration', TWENTY), ...shiftsOf('test', [0])]
    list[1].meta.day = list[0].meta.day
    const r = evaluateForecasts(pack(list))
    expect(r.rows[0].plan).toMatchObject({ range: null, noRange: 'too-few-days', errorS: 0, scoreS: null })
    expect(r.scores[0]).toMatchObject({ calls: 1, ranges: 0, coverage: null, widthS: null, scoreS: null })
    expect(evaluateForecasts(pack(list), { minDays: 19 }).rows[0].plan.range).not.toBeNull()
  })

  it('a range cannot start before the forecast, be empty or lie in the past', () => {
    expect(rangeOf(1000, 950, { lowS: -81, highS: 71 })).toEqual({ lowS: 950, highS: 1071 })
    expect(rangeOf(1000, 500, { lowS: 40, highS: 40 })).toBeNull()
    expect(rangeOf(1000, 1080, { lowS: -81, highS: 71 })).toBeNull()
    expect(rangeScore({ lowS: 10, highS: 20 }, 8)).toEqual({ inRange: false, scoreS: 30 })
    const same = evaluateForecasts(pack([...shiftsOf('calibration', TWENTY.map(() => 30)), ...shiftsOf('test', [0])]))
    expect(same.rows[0].plan.noRange).toBe('collapsed')
  })

  it('the usual rate: all moves over all hours of earlier ships with as many cranes', () => {
    // 50 moves in 500 s and in 1,500 s: 100 moves in 2,000 s, so 50 take 1,000 s
    const r = evaluateForecasts(pack([...shiftsOf('fit', [0, 1000]), ...shiftsOf('test', [200])]))
    expect(r.rates).toEqual([{ layout: 'L', workload: 'normal', checkpoint: 'initial', cranes: 2, movesPerHour: 180, calls: 2, days: 2 }])
    expect(r.rows[0].rate).toMatchObject({ finishS: 1500, errorS: -300 })
    expect(r.paired[0]).toMatchObject({ against: 'rate', calls: 1, gainS: 100, better: 1, worse: 0 })
  })

  it('no rate for other cranes, a hatch that is left or no earlier ship; the plan stands', () => {
    for (const change of [{ cranes: 3 }, { remainingMoves: 0 }]) {
      const list = [...shiftsOf('fit', [0]), ...shiftsOf('test', [5])]
      Object.assign(list[1].row, change)
      const r = evaluateForecasts(pack(list))
      expect(r.rows[0]).toMatchObject({ rate: null, plan: { errorS: 5 } })
      expect(r.scores[1]).toMatchObject({ predictor: 'rate', calls: 0, medianS: null })
    }
  })

  it('a later outcome changes no forecast, rate or range of anything else', () => {
    const list = [...shiftsOf('fit', [0]), ...shiftsOf('calibration', TWENTY), ...shiftsOf('test', [10, 20])]
    const before = evaluateForecasts(pack(list))
    list[list.length - 1].outcome.finishS = 99999
    const after = evaluateForecasts(pack(list))
    expect(after.rows[1].plan.errorS).not.toBe(before.rows[1].plan.errorS)
    const made = (r: typeof before) => JSON.stringify([r.rates, r.offsets, r.rows[0], r.rows.map((x) => [x.plan.finishS, x.plan.range, x.rate?.finishS])])
    expect(made(after)).toBe(made(before))
  })

  it('one day cannot be in two groups, nor a shift, forecast or outcome be there twice', () => {
    const list = [...shiftsOf('fit', [0]), ...shiftsOf('test', [0])]
    list[1].meta.day = list[0].meta.day
    expect(() => evaluateForecasts(pack(list))).toThrow('one day cannot be in two groups')
    const one = shiftsOf('test', [0])
    expect(() => evaluateForecasts(pack([...one, ...one]))).toThrow('in the study twice')
    expect(() => evaluateForecasts(pack(one, { forecasts: [one[0].row, one[0].row] }))).toThrow('two initial forecasts')
    expect(() => evaluateForecasts(pack(one, { outcomes: [one[0].outcome, one[0].outcome] }))).toThrow('two outcomes')
  })

  it('unfinished ships and missing outcomes are counted, never zero, and warned about', () => {
    const r = evaluateForecasts(pack(shiftsOf('test', [60, null, 120]), { outcomes: [{ shift: 'test0', call: 'V1', finishS: 1060 }, { shift: 'test1', call: 'V1', finishS: null }] }))
    expect(r.rows.map((x) => x.status)).toEqual(['scored', 'unfinished', 'missing'])
    expect(r.scores[0]).toMatchObject({ calls: 1, medianS: 60, unfinished: 1, missing: 1 })
    expect(r.censored.unfinished).toBe(1)
    const none = evaluateForecasts(pack(shiftsOf('test', [null])))
    expect(none.scores[0]).toMatchObject({ calls: 0, biasS: null, medianS: null })
  })

  it('compares both forecasts on the ships that have both, and says who dropped out', () => {
    const list = shiftsOf('test', [100, 100])
    const r = evaluateForecasts(pack(list, { forecasts: [...list.map((x) => x.row), row('test0', { checkpoint: 'refresh', atS: 4100, finishS: 1070 })], skipped: [{ shift: 'test1', call: 'V1', checkpoint: 'refresh', reason: 'completed-before' }] }))
    expect(r.paired.find((p) => p.against === 'refresh')).toMatchObject({ calls: 1, gainS: 70, better: 1 })
    expect(r.skipped).toEqual([{ workload: 'normal', checkpoint: 'refresh', reason: 'completed-before', calls: 1 }])
    expect(r.censored.finishedBeforeRefresh).toBe(1)
  })

  it('normal and peak are judged apart', () => {
    const list = shiftsOf('test', [10, 1000])
    list[1].meta.workload = 'peak'
    expect(evaluateForecasts(pack(list)).scores.filter((s) => s.predictor === 'plan').map((s) => [s.workload, s.medianS])).toEqual([['normal', 10], ['peak', 1000]])
  })
})

describe('a study of made-up days', () => {
  it('another seed or policy is the same day; another day is not', () => {
    expect(demandDayOf({ ...pair, seed: 99, decisions: {}, sts: [] })).toBe(demandDayOf(pair))
    const days = [1, 2, 3].map((n) => demandDayOf(demandDay(pair, n, 1)))
    expect(new Set(days).size).toBe(3)
    expect(demandDay(pair, 2, 1)).toEqual(demandDay(pair, 2, 1))
    for (const [i, v] of demandDay(pair, 2, 1).vessels.entries()) expect(v.discharge).toBeLessThanOrEqual(pair.vessels[i].discharge)
  })

  it('the same demand under another seed cannot be learned from and judged on', () => {
    const day = demandDay(pair, 1, 1)
    const shifts = (['fit', 'test'] as const).map((group, i) => shift(group, group, { day: demandDayOf({ ...day, seed: i }), seed: i }))
    expect(() => evaluateForecasts(data({ shifts }))).toThrow('one day cannot be in two groups')
  })

  it('small ships still give days that all differ, or it is refused before anything runs', () => {
    const small = fixtures['asc-2asc-block-conflict']
    const d = simulateForecasts({ workloads: [{ name: 'normal', scenario: small }], days: { fit: 1, calibration: 3, test: 2 }, seed: 1 })
    expect(new Set(d.shifts.map((s) => s.day)).size).toBe(6)
    let ran = 0
    expect(() => simulateForecasts({ workloads: [{ name: 'normal', scenario: small }], days: { fit: 5, calibration: 20, test: 10 }, seed: 1 }, () => ran++)).toThrow('too little work')
    expect(ran).toBe(0)
  })

  it('runs every day once, end to end, the same each time', () => {
    const input = { workloads: [{ name: 'normal', scenario: pair }], days: { fit: 2, calibration: 3, test: 2 }, seed: 1 }
    const d = simulateForecasts(input)
    expect(d.shifts.map((s) => s.group)).toEqual(['fit', 'fit', 'calibration', 'calibration', 'calibration', 'test', 'test'])
    expect(simulateForecasts(input)).toEqual(d)
    const r = evaluateForecasts(d, { minDays: 3 })
    expect(r.basis).toBe('simulated')
    expect(r.rows.filter((x) => x.checkpoint === 'initial')).toHaveLength(4)
    expect(r.split.test.days).toHaveLength(2)
    // the saved data judge the same
    expect(evaluateForecasts(JSON.parse(JSON.stringify(d)) as ForecastData, { minDays: 3 })).toEqual(r)
  })
})
