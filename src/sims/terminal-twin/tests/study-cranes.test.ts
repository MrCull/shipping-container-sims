/** Other crane splits for one ship, run beside the plan (#663). */
import { describe, expect, it } from 'vitest'
import { ScenarioBuilder } from '../scenario/builder'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'
import { forkOf, startRun } from '../study/common'
import { compareArm, rankAlternatives, runCraneStudy, sameTrucks, type CraneArm } from '../study/cranes'
import { runCraneSeeds } from '../study/craneSeeds'
import { craneAlternatives, planKey } from '../study/craneAlternatives'
import type { CranePlanReply, CranePlanRequest } from '../engine'

const four = fixtures['crane-split-4sts']
const pair = fixtures['two-vessels-compete-for-berth']

/** Two cranes, a yard that fills and trucks that come when they come. */
const morning = fixtures['landside-morning-peak']
const withTrucks = (hourly: number) => ({
  ...morning,
  endConditions: { simDurationS: 12600 },
  landside: { ...morning.landside!, hourlyProfile: morning.landside!.hourlyProfile.map(() => hourly) },
  sts: [...morning.sts, { ...morning.sts[0], id: 'STS02', gantryX: 100 }],
  vessels: morning.vessels.slice(0, 1).map((v) => ({ ...v, discharge: 60, maxSts: 2 })),
})

/** The plan request and the reply of the first ship that gets cranes. */
function decisionOf(scenario = four, seed = scenario.seed): { request: CranePlanRequest; reply: CranePlanReply } {
  const sim = startRun(scenario, seed)
  for (;;) {
    const ev = sim.nextCranePlanReply()
    if (ev?.payload.decisionPoint === 'cranePlan' && ev.payload.reply.cranes.length > 0) return { request: ev.payload.request, reply: ev.payload.reply }
    if (!sim.step()) throw new Error('no plan')
  }
}

describe('the other splits', () => {
  const { request, reply } = decisionOf()
  const list = craneAlternatives(request, reply).map((a) => {
    if (a.reply === null) throw new Error(a.why)
    return { ...a, reply: a.reply }
  })

  it('one bay over each boundary both ways, and one crane fewer', () => {
    expect(list).toHaveLength(7)
    expect(list.filter((a) => a.change.kind === 'shift')).toHaveLength(6)
    expect(list[6].reply.cranes).toHaveLength(3)
  })

  it('have every bay and package once, in the order of the plan', () => {
    const place = new Map(request.order.map((id, i) => [id, i]))
    const sorted = (r: CranePlanReply) => [r.cranes.flatMap((c) => c.bays).sort((a, b) => a - b), r.cranes.flatMap((c) => c.packageIds).sort()]
    for (const a of list) {
      expect(sorted(a.reply)).toEqual(sorted(reply))
      for (const was of reply.cranes) for (const c of a.reply.cranes) {
        const kept = c.packageIds.filter((id) => was.packageIds.includes(id))
        expect(kept).toEqual(was.packageIds.filter((id) => kept.includes(id)))
      }
      expect(a.reply.cranes.flatMap((c) => c.packageIds).every((id) => place.has(id))).toBe(true)
    }
  })

  it('a crane fewer that leaves a bay out of reach is listed, with the reason', () => {
    // the second crane reaches nothing, and every three in a row have it
    const far = { ...request, cranes: request.cranes.map((c, i) => ({ ...c, unreachableBays: i === 1 ? request.bays.map((b) => b.bay) : [] })) }
    expect(craneAlternatives(far, reply).at(-1)).toMatchObject({ id: '3 cranes', reply: null, why: expect.stringContaining('can reach all bays') })
  })

  it('a plan is the same plan whatever order its cranes are listed in', () => {
    expect(planKey(request, { cranes: [...reply.cranes].reverse() })).toBe(planKey(request, reply))
    expect(new Set(list.map((a) => planKey(request, a.reply))).size).toBe(7)
  })

  it('a plan that loses or repeats work, or leaves a crane out of work, is refused with the reason', () => {
    const sim = startRun(four, four.seed)
    while (!sim.nextCranePlanReply()) sim.step()
    const [a, b, ...rest] = reply.cranes
    expect(sim.cranePlanProblem(reply)).toBeNull()
    expect(sim.cranePlanProblem({ cranes: [{ ...a, packageIds: a.packageIds.slice(1) }, b, ...rest] })).toBeTruthy()
    expect(sim.cranePlanProblem({ cranes: [{ ...a, packageIds: [...a.packageIds, a.packageIds[0]] }, b, ...rest] })).toBeTruthy()
    expect(sim.cranePlanProblem({ cranes: [{ ...a, bays: a.bays.slice(1), packageIds: a.packageIds }, b, ...rest] })).toBeTruthy()
    expect(sim.cranePlanProblem({ cranes: [{ ...a, bays: [], packageIds: [] }, b, ...rest] })).toContain('has no bays')
  })

  it('ties are ranked the same whichever came first', () => {
    const ranked = list.map((alternative) => ({ alternative, estimate: { finishS: 100, conflictS: 0 }, packagesMoved: 2, key: planKey(request, alternative.reply) }))
    expect(rankAlternatives([...ranked].reverse()).map((r) => r.key)).toEqual(rankAlternatives(ranked).map((r) => r.key))
    ranked[4].packagesMoved = 1
    ranked[2].estimate.finishS = 99
    expect(rankAlternatives(ranked).slice(0, 2).map((r) => r.key)).toEqual([ranked[2].key, ranked[4].key])
  })
})

describe('the verdict', () => {
  type Arm = Pick<CraneArm, 'finishS' | 'calls' | 'clean' | 'workload' | 'outstanding'>
  const arm = (finishS: number | null, a: number | null, b: number | null, more: Partial<Arm> = {}): Arm => ({ finishS, calls: [{ vesselId: 'A', departedAtS: a }, { vesselId: 'B', departedAtS: b }], clean: true, workload: 'w', outstanding: 0, ...more })
  const control = arm(1000, 1600, 2000)
  const verdict = (x: Arm) => compareArm(control, x).verdict

  it('needs a gain for the ship and no later departure at all', () => {
    expect(compareArm(control, arm(880, 1480, 2001))).toMatchObject({ verdict: 'trade-off', gainS: 120, departures: [{ vesselId: 'A', laterS: -120 }, { vesselId: 'B', laterS: 1 }] })
    expect(verdict(arm(880, 1480, 2000))).toBe('improvement')
    expect(verdict(arm(880, 1600.001, 2000))).toBe('trade-off')
  })
  it('makes nothing of a time that is missing', () => {
    expect(verdict(arm(880, 1480, null))).toBe('incomplete')
    expect(compareArm(control, arm(null, null, 2000))).toMatchObject({ verdict: 'incomplete', gainS: null })
    expect(verdict(arm(880, 1480, 2000, { outstanding: 1 }))).toBe('incomplete')
  })
  it('refuses another workload, other ships or a broken rule', () => {
    expect(verdict(arm(880, 1480, 2000, { workload: 'x' }))).toBe('invalid')
    expect(verdict(arm(880, 1480, 2000, { clean: false }))).toBe('invalid')
    expect(verdict(arm(880, 1480, 2000, { calls: [{ vesselId: 'A', departedAtS: 1480 }] }))).toBe('invalid')
  })
  it('refuses a run whose trucks came at other times', () => {
    expect(compareArm(control, arm(880, 1480, 2000), false).verdict).toBe('invalid')
    const a = { endedAtS: 100, trucksDue: [10, 50, 99] }
    // one run goes on for longer: only the part both have counts
    expect(sameTrucks(a, { endedAtS: 60, trucksDue: [10, 50] })).toBe(true)
    expect(sameTrucks(a, { endedAtS: 60, trucksDue: [10, 51] })).toBe(false)
    expect(sameTrucks(a, { endedAtS: 100, trucksDue: [10, 50] })).toBe(false)
  })
  it('tells no difference from a loss', () => {
    expect(verdict(arm(1000, 1600, 2000))).toBe('tie')
    expect(verdict(arm(1001, 1601, 2000))).toBe('no-gain')
    expect(verdict(arm(1001, 1601, 1900))).toBe('trade-off')
  })
})

describe('a crane study', () => {
  const study = runCraneStudy({ scenario: four, seed: 2, vesselId: 'V001', transfer: true })

  it('its control is the plain run, and every arm does the same work cleanly', () => {
    const plain = startRun(four, 2)
    plain.runUntil()
    expect(study.control.finishS).toBe(plain.planAccuracy()[0].actualFinishS)
    for (const a of study.arms) {
      expect(a).toMatchObject({ clean: true, outstanding: 0, workload: study.control.workload, moves: study.control.moves })
      expect(a.packagesMoved).toBeGreaterThan(0)
    }
  })

  it('finds a split that helps, and runs three at most besides the change during the work', () => {
    expect(study.arms.map((a) => a.comparison.verdict)).toContain('improvement')
    expect(study.screened.filter((s) => s.status === 'replayed')).toHaveLength(3)
    // no bay would be done sooner by the neighbour once their waits count, so none changes cranes
    expect(study.transfer).toMatchObject({ status: 'no-opportunity' })
    const s = runCraneStudy({ scenario: four, seed: 12, vesselId: 'V001', transfer: true })
    expect(s.transfer).toMatchObject({ status: 'transferred' })
    expect(s.arms).toHaveLength(4)
    expect(s.arms[3]).toMatchObject({ clean: true, outstanding: 0, change: { kind: 'transfer' } })
  })

  it('comes out the same again, also with another study running beside it', () => {
    const strip = (x: unknown): unknown => JSON.parse(JSON.stringify(x, (k, v) => (k === 'wallMs' ? undefined : v)))
    runCraneStudy({ scenario: pair, seed: 1, vesselId: 'V001' })
    expect(strip(runCraneStudy({ scenario: four, seed: 2, vesselId: 'V001', transfer: true }))).toEqual(strip(study))
  })

  it('a second crane helps, and the other ship is looked at too', () => {
    const s = runCraneStudy({ scenario: pair, seed: pair.seed, vesselId: 'V001' })
    const one = s.arms.find((a) => a.cranes.length === 1)!
    expect(one.comparison.gainS).toBeLessThan(-600)
    expect(s.arms.find((a) => a.comparison.verdict === 'trade-off')!.comparison.departures.some((d) => d.vesselId === 'V002' && d.laterS > 0)).toBe(true)
  })

  it('two hatches leave no bay to shift: refused, each with its reason', () => {
    const s = runCraneStudy({ scenario: fixtures['hatch-lashing-team'], seed: 1, vesselId: 'V001' })
    expect(s.screened.filter((x) => x.status === 'rejected').map((x) => x.reason)).toEqual([expect.stringContaining('cannot reach bay'), expect.stringContaining('has no bays')])
  })

  it('trucks that come at random come in every plan, so there is a verdict', () => {
    const s = runCraneStudy({ scenario: withTrucks(40), seed: 1, vesselId: 'V001', only: 'fewer-cranes' })
    expect(s.control.trucks).toBeNull()
    expect(s.arms).toHaveLength(1)
    expect(s.arms[0]).toMatchObject({ clean: true, workload: s.control.workload, comparison: { verdict: 'no-gain' } })
    const { came, otherBox, otherErrand } = s.arms[0].trucks!
    expect(came).toBeGreaterThan(50)
    // one crane brings the boxes ashore later: some are not there yet when their truck comes
    expect(otherBox + otherErrand).toBeGreaterThan(0)
    expect(otherBox + otherErrand).toBeLessThan(came / 2)
  })

  it('a run that follows the trucks of another and changes nothing is that run, event for event', () => {
    const sim = startRun(withTrucks(40), 1)
    sim.runUntil({ time: 600 })
    const fork = forkOf(sim)
    sim.recordTrucks()
    sim.runUntil()
    const again = fork.open()
    again.followTrucks(sim.truckRecord())
    again.runUntil()
    expect(again.eventLogHash()).toBe(sim.eventLogHash())
    expect(again.trucksFollowed()).toEqual({ came: sim.truckRecord().length, otherBox: 0, otherErrand: 0 })
  })

  it('shows what each crane did when: work in its bays, and every wait for a neighbour', () => {
    for (const a of [study.control, ...study.arms]) {
      for (const c of a.cranes) {
        const work = c.spans.filter((s) => s.kind === 'work')
        expect(new Set(work.map((s) => s.bay))).toEqual(new Set(c.bays))
        for (const s of c.spans) expect(s.toS).toBeGreaterThan(s.fromS)
      }
      expect(Math.max(...a.cranes.flatMap((c) => c.spans.filter((s) => s.kind === 'work').map((s) => s.toS)))).toBe(a.finishS)
      expect(a.cranes.flatMap((c) => c.spans).some((s) => s.kind === 'wait')).toBe(a.worstWait !== null)
    }
  })

  it('the estimate sees a crane that cannot reach its 20 ft boxes while its neighbour works two bays on, on a terminal without a measured pace too', () => {
    const scenario = presets['London Gateway, normal day']()
    const sim = startRun(scenario, scenario.seed)
    while (!(sim.nextCranePlanReply()?.payload.request as CranePlanRequest | undefined)?.vesselId.startsWith('V001')) sim.step()
    const { request, reply } = sim.nextCranePlanReply()!.payload as unknown as { request: CranePlanRequest; reply: CranePlanReply }
    const rail = new Map(request.cranes.map((c) => [c.stsId, c.railIndex]))
    const waitS = (r: CranePlanReply): number =>
      sim.estimateCranes('V001', r.cranes.map((c) => ({ ...c, railIndex: rail.get(c.stsId)! }))).conflicts.reduce((n, w) => n + w.toS - w.fromS, 0)
    expect(waitS(reply)).toBeLessThan(1800)
    expect(waitS(craneAlternatives(request, reply).find((a) => a.id === 'bay 4: STS02 to STS01')!.reply!)).toBeGreaterThan(8 * 3600)
  })

  it('one crane on one bay has no other split', () => {
    const one = new ScenarioBuilder('one', 'one crane').hatch({ enabled: false }).seed(1).quay(400, { mooringS: 60, unmooringS: 60 }).sts('STS01', { gantryX: 60, groundPositions: 3 }).vesselCall('V001', { sizeClass: 'feeder', discharge: 4, maxSts: 1, sizeMix: { '20': 1 } }).endWhen({ vesselsCompleted: 1 }).build()
    const s = runCraneStudy({ scenario: one, seed: 1, vesselId: 'V001', transfer: true })
    expect(s).toMatchObject({ screened: [], arms: [], transfer: { status: 'no-opportunity' } })
  })

  it('an unfinished ship is not judged', () => {
    const s = runCraneStudy({ scenario: four, seed: 2, vesselId: 'V001', horizonS: 1500 })
    expect(s.control.finishS).toBeNull()
    expect(s.arms.every((a) => a.comparison.verdict === 'incomplete' && a.comparison.gainS === null)).toBe(true)
    // the work in hand where the run ends is in the picture too
    expect(Math.max(...s.control.cranes.flatMap((c) => c.spans.map((x) => x.toS)))).toBeCloseTo(1500, 0)
  })

  it('says so when there is no such ship, it gets no cranes, or the run on screen was changed', () => {
    const code = (f: () => unknown): string => {
      try {
        f()
      } catch (e) {
        return (e as { code: string }).code
      }
      return 'none'
    }
    expect(code(() => runCraneStudy({ scenario: four, seed: 1, vesselId: 'V9' }))).toBe('unknown-vessel')
    expect(code(() => runCraneStudy({ scenario: four, seed: 1, vesselId: 'V001', horizonS: 10 }))).toBe('no-plan')
    expect(code(() => runCraneStudy({ scenario: four, seed: 1, vesselId: 'V001', known: { events: 300, hash: 'other' } }))).toBe('other-run')
  })

  it('pairs each seed with its own control', () => {
    const s = runCraneSeeds({ scenario: pair, vesselId: 'V001', only: 'fewer-cranes' }, [1, 2, 3])
    expect(s.summary).toHaveLength(1)
    expect(s.summary[0]).toMatchObject({ id: '1 cranes', seeds: 3, gainS: { n: 3 }, verdicts: { 'no-gain': 3 } })
    expect(s.summary[0].gainS.ci![1]).toBeLessThan(0)
    expect(() => runCraneSeeds({ scenario: pair, vesselId: 'V001' }, [1, 1])).toThrow('different seeds')
  })
})
