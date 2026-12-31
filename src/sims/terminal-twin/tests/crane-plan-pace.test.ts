/** The crane plan's calibrated time estimates (#423): lift by lift work, the rail walk and the shared supply of boxes. */
import { describe, expect, it } from 'vitest'
import { claimSite, createSimulation, estimateTimes, walkRail, type PlanPackage, type RailCrane, type EstimatorParams } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'
import { TTI_PLAN_PACE } from '../terminals/tti-algeciras/layout.today'
import type { ScenarioConfig } from '../scenario/types'
import { validateScenario } from '../scenario/validate'

const NO_WAITS = { liftExtraS: 0, loadStartS: 0, boxWaitS: 0, loadBoxesPerHour: 1000, dischargeLoadShare: 0, hatchExtraS: 0, lashingWaitS: 0 }
const k = fixtures['crane-split-4sts'].kinematics.sts
const gantry = { vMax: 1, accel: 1, decel: 1 }
const paramsOf = (pace: Partial<typeof NO_WAITS> = {}): EstimatorParams => ({
  cycleS: 120,
  hatchCycleS: 240,
  gantry,
  pace: { ...NO_WAITS, ...pace, sizeClass: 'panamax', sts: k, safeHoistM: { A: 50, B: 50, C: 50, LOW: 40 }, groundZM: 10, twinLift: true, lashingSecureS: 180 },
})
const pkg = (o: Partial<PlanPackage>): PlanPackage => ({ id: 'p', kind: 'discharge', section: 'deck', bay: 0, bayX: 0, moves: o.cells?.length ?? 0, status: 'planned', cells: [], ...o })
const cells = (n: number) => Array.from({ length: n }, (_, row) => ({ row, tier: 6 }))
const lasts = (params: EstimatorParams, list: PlanPackage[], stsId = 'A') => estimateTimes(params, { x: 0, s: 0, stsId }, list).map((t) => t.endS - t.startS)

const crane = (stsId: string, railIndex: number, x: number, packages: PlanPackage[], o: Partial<RailCrane> = {}): RailCrane => ({
  stsId, railIndex, x, readyS: 0, vesselId: packages.length ? 'V1' : null, params: paramsOf(), packages, ...o,
})
const supply = (o = {}) => ({ loadBoxesPerHour: 1000, dischargeLoadShare: 0, expectedCranes: 0, dischargePerHour: 30, ...o })
const laydown = { firstXM: 0, pitchM: 25, stackLimit: 3 }
const walk = (cranes: RailCrane[], s = supply()) => walkRail(gantry, s, 27, laydown, cranes)

describe('work of one package', () => {
  it('counts two 20 ft boxes discharged from one cell as one lift, but not when loaded', () => {
    const twin = [{ row: 3, tier: 6 }, { row: 3, tier: 6 }]
    const [pair] = lasts(paramsOf(), [pkg({ cells: twin })])
    const [single] = lasts(paramsOf(), [pkg({ cells: twin.slice(1) })])
    const [loaded] = lasts(paramsOf(), [pkg({ kind: 'load', cells: twin })])
    expect(pair).toBeCloseTo(single, 6)
    expect(loaded).toBeCloseTo(2 * single, 6)
  })

  it('takes longer for a cell further out or deeper in the hold, and less time on a crane that carries lower', () => {
    const one = (row: number, tier: number, stsId = 'A') => lasts(paramsOf(), [pkg({ cells: [{ row, tier }] })], stsId)[0]
    expect(one(10, 6)).toBeGreaterThan(one(1, 6))
    expect(one(3, 0)).toBeGreaterThan(one(3, 6))
    expect(one(3, 6, 'LOW')).toBeLessThan(one(3, 6))
  })

  it('adds the measured waits where they happen', () => {
    const list = [
      pkg({ cells: cells(2) }),
      pkg({ kind: 'hatch-remove' }),
      pkg({ kind: 'hatch-remove' }),
      pkg({ kind: 'load', section: 'hold', cells: cells(2) }),
      pkg({ kind: 'hatch-replace' }),
      pkg({ kind: 'load', cells: cells(2) }),
    ]
    const plain = lasts(paramsOf(), list)
    const paced = lasts(paramsOf({ liftExtraS: 1, loadStartS: 100, boxWaitS: 10, hatchExtraS: 5, lashingWaitS: 50 }), list)
    // two lifts; first cover after the deck discharge; second cover; load; cover back; deck load
    const added = [2, 55, 5, 122, 5, 122]
    paced.forEach((s, i) => expect(s - plain[i]).toBeCloseTo(added[i], 6))
    expect(plain[5] - plain[3]).toBeGreaterThan(0) // the deck load waits until the cover is secured
  })
})

describe('a package that has begun', () => {
  it('no longer waits for its first boxes', () => {
    const p = pkg({ kind: 'load', cells: cells(2) })
    const [whole, rest] = [p, { ...p, begun: true }].map((x) => lasts(paramsOf({ loadStartS: 100, boxWaitS: 10 }), [x])[0])
    expect(whole - rest).toBeCloseTo(100, 6)
  })
})

describe('a bridge or funnel on the way (#568)', () => {
  const boom = { A: { obstacles: [[40, 60] as [number, number]], passS: 330 } }
  const trip = (from: number, list: PlanPackage[], o = {}) => estimateTimes({ ...paramsOf(), boom }, { x: from, s: 0, stsId: 'A', ...o }, list).map((t) => t.endS - t.startS)
  const plain = (from: number, list: PlanPackage[]) => estimateTimes(paramsOf(), { x: from, s: 0, stsId: 'A' }, list).map((t) => t.endS - t.startS)
  const list = [pkg({ bay: 0, bayX: 20, cells: cells(1) }), pkg({ bay: 1, bayX: 80, cells: cells(1) }), pkg({ bay: 2, bayX: 100, cells: cells(1) }), pkg({ bay: 1, bayX: 20, cells: cells(1) })]
  const extra = (a: number[], b: number[]) => a.map((s, i) => Math.round(s - b[i]) + 0)

  it('adds the raise and the lowering to the package past it, both ways, and to no other', () => {
    expect(extra(trip(0, list), plain(0, list))).toEqual([0, 330, 0, 330])
  })

  it('costs a crane nothing extra on the trip it starts boom up', () => {
    expect(extra(trip(100, list), plain(100, list))).toEqual([330, 330, 0, 330])
    expect(extra(trip(100, list, { boomUp: true }), plain(100, list))).toEqual([0, 330, 0, 330])
  })

  it('gives the same times in the rail walk of a crane alone on the quay', () => {
    const alone = (params: EstimatorParams, o = {}) => walk([crane('A', 0, 100, list, { params, ...o })]).times.A.map((t) => t.endS - t.startS)
    expect(extra(alone({ ...paramsOf(), boom }), alone(paramsOf()))).toEqual([330, 330, 0, 330])
    expect(extra(alone({ ...paramsOf(), boom }, { boomUp: true }), alone(paramsOf()))).toEqual([0, 330, 0, 330])
  })

  it('makes a neighbour wait while an idle crane raises its boom to step aside past it', () => {
    const passing = { obstacles: [[72, 74] as [number, number]], passS: 330 }
    // B wants bay X 50, so idle A must go from 70 to 77
    const at = (o: Partial<EstimatorParams>) => walk([crane('B', 0, 0, [pkg({ bayX: 50, cells: cells(1) })]), crane('A', 1, 70, [], { params: { ...paramsOf(), ...o } })]).times.B[0].endS
    expect(at({ boom: { A: passing } }) - at({})).toBeCloseTo(330 / 2, 6)
  })

  it('keeps a hatch cover on its own side of the obstacle, and never beside it', () => {
    const claim = (x: number, taken: number[] = []) =>
      claimSite(new Map(taken.map((i) => [i, { hatch: 'other', count: 3 }])), { hatch: 'h', x }, laydown, [[40, 60]])
    expect(claim(38)).toBe(1) // laydown bay 2 (X 50) is beside the obstacle, 1 (X 25) is on this side
    expect(claim(62)).toBe(3)
    expect(claim(62, [3])).toBe(4)
    expect(claim(38, [0, 1])).toBe(3) // its own side is full
  })

  it('reaches the plan of a ship with its bridge forward, for the cranes that must raise only', () => {
    const config = structuredClone(fixtures['boom-bridge'])
    const estimator = (c: ScenarioConfig) => {
      const sim = createSimulation(c)
      sim.runUntil({ time: 700 })
      const e = sim.eventLog().find((x) => x.type === 'DecisionResolved' && x.payload.decisionPoint === 'cranePlan')
      return (e?.payload as { request: { estimator: EstimatorParams } }).request.estimator
    }
    const { boom: passing } = estimator(config)
    expect(passing?.STS01.obstacles).toEqual([[71, 83], [281.5, 294.5]])
    expect(passing!.STS01.passS).toBeGreaterThan(300)
    config.vessels = config.vessels.map((v) => ({ ...v, sizeClass: 'panamax' }))
    expect(estimator(config).boom).toBeUndefined()
  })
})

describe('rail walk', () => {
  it('makes a crane wait until its neighbour has cleared the way, and counts the wait', () => {
    // A stands where B must go, and leaves for bay X 0 first
    const a = crane('A', 0, 50, [pkg({ bayX: 0, cells: cells(3) })])
    const b = crane('B', 1, 80, [pkg({ bay: 2, bayX: 40, cells: cells(3) })])
    const { times, waits } = walk([a, b])
    const travelA = 51 // 50 m at 1 m/s with 1 s up and 1 s down
    expect(waits).toHaveLength(1)
    expect(waits[0]).toMatchObject({ waiting: 'B', stsA: 'A', stsB: 'B', fromS: 0, obstacle: false })
    expect(waits[0].toS).toBeCloseTo(travelA + 30, 6) // A's first box is picked
    expect(times.B[0].startS).toBe(0) // the crane has taken the package, as in the engine
    const alone = walk([b]).times.B[0].endS
    expect(times.B[0].endS).toBeCloseTo(alone + waits[0].toS, 6)
  })

  it('sends free cranes aside one after another', () => {
    const { times, waits } = walk([crane('F1', 0, 30, []), crane('F2', 1, 60, []), crane('A', 2, 100, [pkg({ bayX: 60, cells: cells(1) })])])
    expect(waits.map((w) => w.waiting)).toEqual(['A'])
    expect(waits[0].toS).toBeCloseTo(25 + 28, 6) // F1 30 to 6, then F2 60 to 33
    expect(times.A).toHaveLength(1)
  })

  it('always ends, with every package timed, when two cranes want to pass each other', () => {
    const a = crane('A', 0, 0, [pkg({ bayX: 100, cells: cells(1) }), pkg({ bayX: 0, cells: cells(1) })])
    const b = crane('B', 1, 40, [pkg({ bay: 1, bayX: 40, cells: cells(1) }), pkg({ bay: 1, bayX: 10, cells: cells(1) })])
    const { times } = walk([a, b])
    for (const id of ['A', 'B']) {
      expect(times[id]).toHaveLength(2)
      for (const t of times[id]) expect(t.endS).toBeGreaterThan(t.startS)
    }
  })

  it('slows loading down once the cranes together want more boxes than the terminal can bring', () => {
    const load = (n: number) => Array.from({ length: n }, (_, i) => crane('ABC'[i], i, i * 60, [pkg({ kind: 'load', bay: i, bayX: i * 60, cells: cells(10) })]))
    const end = (n: number, o = {}) => walk(load(n), supply({ loadBoxesPerHour: 60, ...o })).times.A[0].endS
    expect(end(3)).toBeCloseTo(10 * 3 * 60, 3) // 60 boxes an hour for three cranes: one each every 180 s
    expect(end(1)).toBeLessThan(end(3))
    expect(end(1, { expectedCranes: 5, dischargeLoadShare: 0.5 })).toBeGreaterThan(end(1)) // a ship about to start work
  })
})

describe('the plan of a scenario with a measured pace', () => {
  const paced: ScenarioConfig = (() => {
    const c = fixtures['crane-split-4sts']
    return { ...c, quay: { ...c.quay, planPace: TTI_PLAN_PACE } }
  })()
  const planned = (c: ScenarioConfig) => {
    const sim = createSimulation(c)
    while (!sim.cranePlan('V001') && sim.step()) {
      /* run to the crane split */
    }
    return sim
  }

  it('changes predictions only: every crane does the same at the same time', () => {
    const work = (c: ScenarioConfig) => {
      const sim = createSimulation(c)
      sim.runUntil()
      return sim.eventLog().filter((e) => !e.type.startsWith('Decision')).map((e) => [e.t, e.type, e.payload])
    }
    expect(work(paced)).toEqual(work(fixtures['crane-split-4sts']))
  })

  it('gives a strategy the pace, and a scenario without one nothing new', () => {
    const estimator = (c: ScenarioConfig) => {
      const e = planned(c).eventLog().find((x) => x.type === 'DecisionRequested' && x.payload.decisionPoint === 'cranePlan')
      return (e?.payload as { request: { estimator: EstimatorParams } }).request.estimator
    }
    expect(estimator(paced).pace).toMatchObject(TTI_PLAN_PACE)
    expect(Object.keys(estimator(fixtures['crane-split-4sts'])).sort()).toEqual(['cycleS', 'gantry', 'hatchCycleS'])
  })

  it('reads the same times as planned right after the split, and shorter remaining work later', () => {
    const sim = planned(paced)
    const view = sim.cranePlan('V001')!
    for (const c of view.cranes) for (const p of c.packages) expect(p.predictedEndS).toBeCloseTo(p.plannedEndS, 6)
    sim.runUntil({ time: sim.now + 900 })
    const later = sim.cranePlan('V001')!
    for (const c of later.cranes) for (const p of c.packages) if (p.actualEndS === null) expect(p.predictedEndS).toBeGreaterThanOrEqual(later.now)
  })

  it('predicts on the peak day that cranes queue behind each other to start the first ship', () => {
    const sim = planned(presets['TTI Algeciras, peak day']({ movesScale: 0.1 }))
    const view = sim.cranePlan('V001')!
    expect(view.conflicts.length).toBeGreaterThan(0)
    const own = view.cranes.map((c) => c.stsId)
    for (const w of view.conflicts) expect(own).toContain(w.waiting)
    expect(sim.planAccuracy()[0].predictedConflictS).toBeGreaterThan(0)
  })

  it('rejects a pace that cannot be', () => {
    const errors = (o: object) => validateScenario({ ...paced, quay: { ...paced.quay, planPace: { ...TTI_PLAN_PACE, ...o } } }).errors.length
    expect(errors({})).toBe(0)
    expect(errors({ boxWaitS: -1 })).toBe(1)
    expect(errors({ loadBoxesPerHour: 0 })).toBe(1)
    expect(errors({ dischargeLoadShare: 2 })).toBe(1)
  })
})
