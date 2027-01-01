/** Trucks and trains on shared shuttles (#655): the gradual priority of a train's box beside the sudden one, and what an experiment says of each train. */
import { describe, expect, it } from 'vitest'
import { EXPERIMENT_KPIS, pairTrains, planExperiment, runExperiment, trainOutcomes, type ExperimentFile } from '../cli/experiment'
import { formatExperimentMarkdown } from '../cli/experimentCli'
import { createSimulation, getStrategy, type DecisionReplies, type DecisionRequests, type KpiReport } from '../engine'
import { fixtures } from '../scenario/fixtures'
import trial from '../experiments/train-priority.json'

type Request = DecisionRequests['landCarrierDispatch']
type Job = Request['jobs'][number]
const PAD = [{ padId: 'B01-LP1', blockId: 'B01', distanceM: 50 }]
const job = (jobId: string, emptyM: number, over: Partial<Job> = {}): Job => ({ jobId, kind: 'drop', truckId: jobId, containerId: jobId, size: '40', placeId: jobId, waitedS: 60, pads: PAD, emptyM: { H1: emptyM }, ...over })
const train = (emptyM: number, spareS: number, over: Partial<Job> = {}): Job => job('train', emptyM, { truckId: null, train: { trainId: 'T1', spareS }, ...over })
const ask = (name: string, jobs: Job[], params?: Record<string, number>): string | undefined => {
  const payload: Request = { carriers: ['H1'], jobs, blockFill: { B01: 0.5 }, padsInUse: { B01: 0 } }
  const reply = getStrategy('landCarrierDispatch', name, params)({ payload } as never, undefined as never) as DecisionReplies['landCarrierDispatch']
  return reply.assignment?.jobId
}

describe('a box of a train against one of a truck', () => {
  /** The metres a train's box is put behind a truck's: the truck distance at which the two tie, found from both sides. */
  const behind = (name: string, spareS: number): number => {
    for (let m = -450; m <= 450; m += 10) if (ask(name, [train(1000, spareS), job('truck', 1000 + m)]) === 'train') return m
    return NaN
  }

  it('moves in a straight line from 400 m behind at 40 min to 400 m before at 20 min', () => {
    expect([3000, 2400, 2100, 1950, 1800, 1500, 1200, 600, -60].map((s) => behind('smooth-train-priority', s))).toEqual([400, 400, 200, 100, 0, -200, -400, -400, -400])
  })

  it('jumps below 30 min by the default rule, and chooses another box than the gradual one before that', () => {
    expect([2400, 1800, 1799, 1200].map((s) => behind('nearest-job', s))).toEqual([400, 400, -400, -400])
    const boxes = (spareS: number) => [job('truck', 300), train(200, spareS)]
    expect([1800, 1799].map((s) => ask('nearest-job', boxes(s)))).toEqual(['truck', 'train'])
    expect([1800, 1799].map((s) => ask('smooth-train-priority', boxes(s)))).toEqual(['train', 'train'])
  })

  it('settles a tie by the order of the request', () => {
    expect(ask('smooth-train-priority', [job('truck', 300), train(200, 1950)])).toBe('truck')
    expect(ask('smooth-train-priority', [train(200, 1950), job('truck', 300)])).toBe('train')
  })

  it('still gives way to a truck that has waited long, and follows the same numbers', () => {
    expect(ask('smooth-train-priority', [job('truck', 300, { waitedS: 700 }), train(200, 1200)])).toBe('truck')
    expect(ask('smooth-train-priority', [job('truck', 300), train(200, 1200)], { WAIT_M_PER_S: 1, SPREAD_FILL_M: 6000, SPREAD_TRUCK_M: 60, TRAIN_M: 0 })).toBe('train')
    expect(ask('smooth-train-priority', [job('truck', 300), train(200, 2400)], { WAIT_M_PER_S: 1, SPREAD_FILL_M: 6000, SPREAD_TRUCK_M: 60, TRAIN_M: 50 })).toBe('train')
  })

  it('is the default rule where no train asks', () => {
    for (const jobs of [[job('a', 300), job('b', 200)], [job('a', 300, { waitedS: 200 }), job('b', 200)]]) expect(ask('smooth-train-priority', jobs)).toBe(ask('nearest-job', jobs))
  })
})

describe('the two rules in a run', () => {
  it('sends the only shuttle to another box on the same request, once a train and a truck want it', () => {
    const c = fixtures['train-in-and-out']
    const resolved = (strategy: string) => {
      const sim = createSimulation({ ...c, landside: { ...c.landside!, hourlyProfile: Array(24).fill(40), handover: { ...c.landside!.handover!, carriers: 1 } }, decisions: { points: { landCarrierDispatch: { strategy } } }, endConditions: { simDurationS: 12_600 } }, {}, { seed: 1 })
      sim.runUntil()
      return sim.eventLog().flatMap((e) => (e.type === 'DecisionResolved' && e.payload.decisionPoint === 'landCarrierDispatch' ? [e.payload] : []))
    }
    const [step, smooth] = [resolved('nearest-job'), resolved('smooth-train-priority')]
    const i = step.findIndex((d, k) => JSON.stringify(d.reply) !== JSON.stringify(smooth[k]?.reply))
    expect(i).toBeGreaterThan(0)
    // all the same up to here, so both were asked the same
    expect(smooth[i].request).toEqual(step[i].request)
    const chosen = (d: (typeof step)[number]) => d.request.jobs.find((j) => j.jobId === d.reply.assignment?.jobId)!
    expect([chosen(step[i]), chosen(smooth[i])].map((j) => (j.train ? 'train' : 'truck'))).toEqual(['train', 'truck'])
    // between 20 and 30 min to spare the sudden rule already has the train first by its full 400 m
    const { spareS } = chosen(step[i]).train!
    expect(spareS).toBeGreaterThan(1200)
    expect(spareS).toBeLessThan(1800)
  })
})

describe('the trains of an experiment', () => {
  const rail = (trains: Record<string, { spareS: number | null; missed: number }>) => {
    const all = Object.values(trains)
    return { missed: all.reduce((n, t) => n + t.missed, 0), trains: Object.fromEntries(Object.entries(trains).map(([id, t]) => [id, { ...t, readyS: t.spareS === null ? null : 1 }])) } as unknown as NonNullable<KpiReport['rail']>
  }
  const kpi = (name: string, report: object, trucksLeaving = 0) => EXPERIMENT_KPIS[name].read({ headline: {} as never, report: { vessels: {}, ...report } as unknown as KpiReport, trucksLeaving, stsBoxWaitS: null, invariantViolations: 0 })

  it('puts the arrival delay beside the margin, which the later deadline hides, and keeps an unfinished train open', () => {
    // T1 came 120 s late and was ready 60 s before its deadline, which had moved by 120 s; one box missed T1 and then T2
    const report = rail({ T1: { spareS: 60, missed: 1 }, T2: { spareS: null, missed: 1 } })
    expect(trainOutcomes(report, [{ id: 'T1', arriveS: 1000, arrivedAt: 1120 }, { id: 'T2', arriveS: 5000, arrivedAt: 5000 }, { id: 'T3', arriveS: 9000, arrivedAt: null }])).toEqual([
      { trainId: 'T1', arrivalDelayS: 120, spareS: 60, missed: 1 },
      { trainId: 'T2', arrivalDelayS: 0, spareS: null, missed: 1 },
    ])
    expect(['trainBoxesMissed', 'trainMarginS', 'trainsUnfinished'].map((k) => kpi(k, { rail: report }))).toEqual([2, 60, 1])
    expect(['trainBoxesMissed', 'trainMarginS', 'trainsUnfinished', 'trucksCompleted', 'trucksOutstanding'].map((k) => kpi(k, {}))).toEqual([null, null, null, null, null])
  })

  it('measures a day with a delayed train, one still at work at the end and a box that misses two trains', () => {
    const start = 36_000
    const c = fixtures['train-in-and-out']
    // the second train comes while the first still stands on the only track
    const timetable = [0, 3792, 7800].map((s) => ({ arriveClockS: start + s, departClockS: start + s + 3600 }))
    const sim = createSimulation({ ...c, rail: { ...c.rail!, timetable, listClosesS: 600, boxesOut: 10 }, endConditions: { simDurationS: 16_200 } }, {}, { seed: 1 })
    sim.runUntil()
    const { rail } = sim.kpiReport()
    const trains = trainOutcomes(rail, sim.query.trains())
    const moves = new Map<string, number>()
    for (const e of sim.eventLog()) if (e.type === 'TrainBoxMoved') moves.set(e.payload.containerId, (moves.get(e.payload.containerId) ?? 0) + 1)
    const late = Math.round(sim.query.train('TRAIN02').arrivedAt! - sim.query.train('TRAIN02').arriveS)
    expect(late).toBeGreaterThan(60)
    expect(trains.map((t) => [Math.round(t.arrivalDelayS), t.spareS === null ? null : Math.sign(t.spareS)])).toEqual([[0, 1], [late, -1], [expect.any(Number), null]])
    // the later arrival moved the deadline: the margin alone would hide the wait for the track
    const second = sim.query.train('TRAIN02')
    expect(trains[1].spareS).toBeCloseTo(second.arriveS + 3600 - 900 + trains[1].arrivalDelayS - second.readyAt!, 2)
    expect(Math.max(...moves.values())).toBeGreaterThan(1)
    expect(rail!.missed).toBe([...moves.values()].reduce((a, b) => a + b, 0))
    expect(rail!.missed).toBeGreaterThan(moves.size)
  })

  it('counts a truck that is driving off as completed, not as outstanding', () => {
    const landside = { trucksOut: 10, trucksInside: 7, gateQueue: 2 }
    expect(kpi('trucksCompleted', { landside }, 3)).toBe(10)
    expect(kpi('trucksOutstanding', { landside }, 3)).toBe(4)
  })

  it('matches the trains by id, shows one that came on one side only, and leaves out a seed with a failed run', () => {
    const t = (trainId: string) => ({ trainId, arrivalDelayS: 0, spareS: 1, missed: 0 })
    const pairs = pairTrains({
      configs: ['a', 'b'],
      baseline: 'a',
      seeds: [1, 2],
      replicates: [{ config: 'b', seed: 1, trains: [t('T2'), t('T1')] }, { config: 'a', seed: 1, trains: [t('T1')] }, { config: 'a', seed: 2, trains: [t('T1')] }, { config: 'b', seed: 2 }],
    })
    expect(pairs).toEqual([
      { config: 'b', seed: 1, trainId: 'T1', baseline: t('T1'), challenger: t('T1') },
      { config: 'b', seed: 1, trainId: 'T2', baseline: null, challenger: t('T2') },
    ])
  })

  it('runs the two rules on a small terminal, and reports every train', () => {
    const report = runExperiment({ ...(trial as ExperimentFile), base: { fixture: 'train-in-and-out' }, horizonS: 14400, seeds: [1], configs: trial.configs.map(({ name, strategies }) => ({ name, strategies })) })
    expect(report.replicates.map((r) => r.status)).toEqual(['ok', 'ok'])
    expect(report.trains).toMatchObject([{ config: 'smooth', seed: 1, trainId: 'TRAIN01' }])
    const text = formatExperimentMarkdown(report)
    expect(text).toContain('## Trains')
    expect(text).toMatch(/\| smooth \| 1 \| TRAIN01 \| (not ready|[+-][\d.]+) \|/)
  })

  it('has a trial that the experiment tool accepts', () => {
    const plan = planExperiment(trial as ExperimentFile)
    expect(plan.replicates).toHaveLength(20)
    expect(plan.replicates[0].scenario.rail?.liftsPerHour).toBe(10)
  })
})
