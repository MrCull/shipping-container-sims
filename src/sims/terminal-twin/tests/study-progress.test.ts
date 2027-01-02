/** How far a study is, and how long it will take (#685): said from the start, within every run, and never backwards. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixtures } from '../scenario/fixtures'
import { startRun } from '../study/common'
import { runCraneStudy } from '../study/cranes'
import { FEW_DAYS, USUAL_DAYS, craneRuns, craneWork, durationOf, forecastWork, isLong, outageWork, startDays, timeLeft } from '../study/estimate'
import { evaluateForecasts } from '../study/forecast/evaluate'
import { simulateForecasts } from '../study/forecast/simulate'
import { runOutageStudy } from '../study/outage'
import { StudyMeter, boxMoves, type StudyProgress } from '../study/progress'
import type { ForecastData } from '../study/forecast/types'
import { presets } from '../terminals/presets'

const four = { ...fixtures['crane-split-4sts'], seed: 2 }
const pair = fixtures['two-vessels-compete-for-berth']
const shares = (all: StudyProgress[]): number[] => all.map((p) => p.share)
const sorted = (list: number[]): number[] => [...list].sort((a, b) => a - b)

/** Every look at the clock is a second later: no event waits for its turn to be told. */
function fastClock(): void {
  let t = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (t += 1000))
}
afterEach(() => vi.restoreAllMocks())

describe('the progress of a study', () => {
  it('moves within a run, by its moves, and the next run starts where the last one ends', () => {
    const all: StudyProgress[] = []
    const meter = new StudyMeter((p) => all.push(p), [1, 3], 0, 1)
    for (const i of [0, 1]) {
      const sim = startRun(pair, 1)
      const tick = meter.run(i, { kind: 'control' }, sim)
      sim.runUntil({ predicate: () => (tick(), false) })
    }
    const first = all.filter((p) => p.run === 1)
    expect(first[0].share).toBe(0)
    expect(new Set(shares(first)).size).toBeGreaterThan(20)
    // this scenario has no yard, so the boxes to load never come: the end of a run is not always at 100%
    expect(first[first.length - 1].share).toBeGreaterThan(0.1)
    expect(all.find((p) => p.run === 2)!.share).toBe(0.25)
    expect(shares(all)).toEqual(sorted(shares(all)))
    expect(Math.max(...shares(all))).toBeLessThanOrEqual(1)
  })

  it('a run that starts halfway counts from there, and fewer runs than planned never set it back', () => {
    const all: StudyProgress[] = []
    const meter = new StudyMeter((p) => all.push(p), [1, 1, 1, 1], 0, 1)
    const sim = startRun(pair, 1)
    sim.runUntil({ time: 2000 })
    const tick = meter.run(0, { kind: 'control' }, sim)
    expect(all[0].share).toBe(0)
    sim.runUntil({ predicate: () => (tick(), false) })
    meter.plan([1, 1])
    meter.run(1, { kind: 'transfer' }, startRun(pair, 1))
    expect(all[all.length - 1]).toMatchObject({ run: 2, of: 2, share: 0.5 })
  })

  it('crane study: names each run, gives the real number of runs, and gives the same result unwatched', () => {
    fastClock()
    const all: StudyProgress[] = []
    const input = { scenario: four, seed: 2, vesselId: 'V001', transfer: true }
    const study = runCraneStudy(input, (p) => all.push(p))
    expect(all[0]).toMatchObject({ run: 1, of: craneRuns(true), share: 0, step: { kind: 'control' } })
    expect(all.filter((p) => p.run === 1).length).toBeGreaterThan(3)
    expect(all[all.length - 1].run).toBe(1 + study.arms.length)
    expect(all[all.length - 1].of).toBe(1 + study.arms.length)
    for (const [i, arm] of study.arms.entries()) {
      const step = all.find((p) => p.run === i + 2)!.step
      if (step.kind === 'split') expect(step.change).toEqual(arm.change)
      else expect(step.kind).toBe('transfer')
    }
    expect(shares(all)).toEqual(sorted(shares(all)))
    const timeless = (x: unknown): unknown => JSON.parse(JSON.stringify(x, (k, v) => (k === 'wallMs' ? undefined : v)))
    expect(timeless(runCraneStudy(input))).toEqual(timeless(study))
  })

  it('crane study: the run as it is, watched for a bay to move, is the run nobody watched', () => {
    const plain = startRun(four, 2)
    plain.runUntil({})
    const known = { events: plain.eventLog().length, hash: plain.eventLogHash() }
    expect(() => runCraneStudy({ scenario: four, seed: 2, vesselId: 'V001', transfer: true, known })).not.toThrow()
    expect(() => runCraneStudy({ scenario: four, seed: 2, vesselId: 'V001', transfer: true, known: { ...known, hash: 'x' } })).toThrow()
  })

  it('crane study: a ship that comes late has shorter other runs', () => {
    const all: StudyProgress[] = []
    const late = presets['Small automated']()
    runCraneStudy({ scenario: late, seed: 1, vesselId: late.vessels[late.vessels.length - 1].id, transfer: false }, (p) => all.push(p))
    const end = all[all.length - 1]
    expect(end.work).toBeLessThan(end.of - 0.5)
    expect(craneWork(late, late.vessels[0].id, false)).toBeGreaterThan(craneWork(late, late.vessels[late.vessels.length - 1].id, false))
  })

  it('crane study: no run is made for a bay that never changes cranes', () => {
    const all: StudyProgress[] = []
    const study = runCraneStudy({ scenario: fixtures['tracer-1sts-10-boxes'], seed: 1, vesselId: 'V001', transfer: true }, (p) => all.push(p))
    expect(study.transfer?.status).toBe('no-opportunity')
    expect(study.arms).toEqual([])
    // and the progress says so: one run, one run's work
    expect(all[all.length - 1]).toMatchObject({ run: 1, of: 1, work: 1 })
  })

  it('outage study: three runs, and the time up to the stop belongs to the first', () => {
    fastClock()
    const all: StudyProgress[] = []
    runOutageStudy({ scenario: fixtures['asc-2asc-block-conflict'], seed: 3, ascId: 'B01-ASC1', at: 1200, durationS: 1200, horizonS: 3600 }, (p) => all.push(p))
    expect([...new Set(all.map((p) => (p.step.kind === 'outage' ? p.step.arm : '')))]).toEqual(['A', 'B', 'C'])
    // 3,600 s of the 8,400 s that are run
    expect(all.find((p) => p.run === 2)!.share).toBeCloseTo(3600 / 8400, 2)
    expect(shares(all)).toEqual(sorted(shares(all)))
  })
})

describe('a forecast study that ends early', () => {
  const input = { workloads: [{ name: 'normal', scenario: pair }], days: { fit: 2, calibration: 3, test: 3 }, seed: 1 }

  it('takes the groups in step, so that the days so far can be judged', () => {
    const parts: ForecastData[] = []
    const all = simulateForecasts(input, undefined, (d) => parts.push(d))
    expect(parts).toHaveLength(8)
    expect(parts[7]).toEqual(all)
    const half = parts[4]
    expect(new Set(half.shifts.map((s) => s.group))).toEqual(new Set(['fit', 'calibration', 'test']))
    expect(evaluateForecasts(half).scores.length).toBeGreaterThan(0)
  })

  it('a day whose run breaks a rule is left out and told; the others count', async () => {
    const common = await import('../study/common')
    let n = 0
    vi.spyOn(common, 'ranClean').mockImplementation(() => ++n !== 4)
    const d = simulateForecasts(input)
    expect(d.failed).toHaveLength(1)
    expect(d.shifts).toHaveLength(7)
    expect(d.forecasts.some((f) => f.shift === d.failed![0].shift)).toBe(false)
    vi.spyOn(common, 'ranClean').mockReturnValue(false)
    expect(() => simulateForecasts(input)).toThrow('no day to judge')
  })
})

describe('the time a study takes', () => {
  const lg = presets['London Gateway, normal day']()

  it('grows with the work, and is a closer guess once measured on the same terminal', () => {
    const d = { fit: 1, calibration: 0, test: 2 }
    const guess = durationOf(forecastWork(lg, d), null)
    // three days took 8 minutes in a browser
    expect(guess.lowS).toBeLessThan(486)
    expect(guess.highS).toBeGreaterThan(486)
    const measured = durationOf(forecastWork(lg, d), { perWork: 1e-3, same: true })
    expect(measured.highS - measured.lowS).toBeLessThan(guess.highS - guess.lowS)
    expect(forecastWork(lg, { ...d, test: 4 })).toBeGreaterThan(forecastWork(lg, d))
    expect(outageWork(lg, 3600, 20_000)).toBeLessThan(outageWork(lg, 3600, 40_000))
  })

  it('a large terminal starts with few days, a small one with enough for a range', () => {
    expect(isLong(durationOf(forecastWork(lg, USUAL_DAYS), null))).toBe(true)
    expect(startDays(lg, null)).toEqual(FEW_DAYS)
    expect(isLong(durationOf(forecastWork(lg, FEW_DAYS), null))).toBe(false)
    expect(startDays(presets['Small automated'](), null)).toEqual(USUAL_DAYS)
    expect(boxMoves(pair)).toBe(44)
  })

  it('the time left starts from the guess and ends at the measured pace', () => {
    expect(timeLeft(600, 0, 0)).toBe(600)
    expect(timeLeft(600, 0, 700)).toBe(0)
    expect(timeLeft(600, 0.5, 100)).toBe(100)
    const early = timeLeft(600, 0.05, 10) // measured alone: 190 s left
    expect(early).toBeGreaterThan(190)
    expect(early).toBeLessThan(590)
  })
})
