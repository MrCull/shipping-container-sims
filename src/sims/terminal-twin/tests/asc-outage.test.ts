/** One yard crane of a twin block that stands still for a while (#664). */
import { describe, expect, it } from 'vitest'
import { checkInvariants, createSimulation, restoreSimulation, type Simulation } from '../engine'
import { ScenarioBuilder } from '../scenario/builder'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'

type SimState = ReturnType<Simulation['snapshot']>['state']

const conflict = fixtures['asc-2asc-block-conflict']
/** The same work with a second block, so that there is somewhere else to go. */
const twoBlocks: ScenarioConfig = new ScenarioBuilder('two blocks', 'two twin blocks')
  .hatch({ enabled: false }).seed(3).moveVariation(10).driverVariability(10)
  .quay(400, { mooringS: 60, unmooringS: 60 })
  .sts('STS01', { gantryX: 60, groundPositions: 3 })
  .vesselCall('V001', { name: 'Twin Trader', sizeClass: 'feeder', discharge: 40, maxSts: 1, sizeMix: { '20': 1, '40': 1 } })
  .shcs(3).block('B01', { x: 20, bays: 10, tiers: 3 }).block('B02', { x: 70, bays: 10, tiers: 3 }).ascsPerBlock(2)
  .endWhen({ simDurationS: 7200 }).build()

const at = (cfg: ScenarioConfig, t: number): Simulation => {
  const sim = createSimulation(cfg)
  sim.runUntil({ time: t })
  return sim
}
const stop = (sim: Simulation, ascId: string, durationS = 1800, divert = false): void =>
  void sim.inject('AscOutageRequested', sim.now, { equipment: [ascId] }, { ascId, durationS, divert })
const first = (sim: Simulation, type: string) => sim.eventLog().find((e) => e.type === type)
const clean = (sim: Simulation): void => {
  expect(sim.firstError).toBeNull()
  expect(sim.invariantReport().violations).toEqual([])
}
/** On until the crane does something, or nothing. */
const until = (sim: Simulation, ascId: string, idle: boolean): void => {
  while ((sim.query.asc(ascId).status === 'idle') !== idle && sim.step()) {
    // on
  }
}
const stacked = (sim: Simulation): string[] => sim.query.yardSlots().flatMap((s) => (s.containerId ? [s.containerId] : []))

describe('a yard crane outage', () => {
  it('starts at once for an idle crane and ends exactly its length later', () => {
    const sim = at(conflict, 1200)
    until(sim, 'B01-ASC1', true)
    const t = sim.now
    stop(sim, 'B01-ASC1')
    sim.runUntil()
    expect(first(sim, 'AscOutageStarted')!.t).toBe(t)
    expect(first(sim, 'AscOutageEnded')!.t).toBe(t + 1800)
    clean(sim)
  })

  it('lets a crane finish its lift first, and then gives it nothing until the repair', () => {
    const sim = at(conflict, 1200)
    until(sim, 'B01-ASC1', false)
    const t = sim.now
    stop(sim, 'B01-ASC1')
    sim.runUntil()
    const [from, to] = [first(sim, 'AscOutageStarted')!.t, first(sim, 'AscOutageEnded')!.t]
    expect(from).toBeGreaterThan(t)
    const mine = sim.eventLog().filter((e) => e.type.startsWith('Asc') && !e.type.startsWith('AscOutage') && (e.payload as { ascId?: string }).ascId === 'B01-ASC1')
    expect(mine.filter((e) => e.t > from && e.t < to)).toEqual([])
    expect(mine.some((e) => e.t >= to)).toBe(true)
    clean(sim)
    expect(new Set(stacked(sim)).size).toBe(stacked(sim).length)
  })

  it('keeps every box and every rule at many moments of the run, and repairs once', () => {
    for (let t = 300; t < 3000; t += 210) {
      for (const asc of ['B01-ASC1', 'B01-ASC2']) {
        const sim = at(conflict, t)
        stop(sim, asc, 600)
        sim.runUntil()
        clean(sim)
        expect(sim.eventLog().filter((e) => e.type === 'AscOutageEnded')).toHaveLength(1)
        expect(sim.query.completed().moves).toBe(30)
      }
    }
  })

  it('shows what the other crane can still reach, and holds it up in no other way', () => {
    const sim = at(conflict, 1200)
    stop(sim, 'B01-ASC1')
    sim.runUntil({ predicate: () => (sim.ascOutage()?.blocked.length ?? 0) > 0 })
    const view = sim.ascOutage()!
    expect(view).toMatchObject({ ascId: 'B01-ASC1', partnerId: 'B01-ASC2', repairedAt: null })
    expect(view.partnerReach!.toZ).toBeGreaterThan(view.partnerReach!.fromZ)
    // no busy waiting: nothing is asked again and again while the crane stands
    const asked = sim.eventLog().length
    sim.runUntil({ time: view.stoppedAt! + 1800 - 1 })
    expect(sim.eventLog().length - asked).toBeLessThan(400)
  })

  it('the other crane takes a job behind one it cannot get to, with no trucks in the scenario', () => {
    let seen = 0
    for (let t = 400; t < 2400; t += 100) {
      const sim = at(conflict, t)
      stop(sim, 'B01-ASC2')
      // it is being given a job, while one that came before it is out of reach
      const mixed = (): boolean => {
        const blocked = sim.ascOutage()?.blocked ?? []
        const jobs = sim.query.ascJobs()
        const given = jobs.findIndex((j) => j.dispatch === 'asked')
        return blocked.length > 0 && given > jobs.findIndex((j) => j.id === blocked[0])
      }
      sim.runUntil({ predicate: (e) => e.type === 'AscOutageEnded' || mixed() })
      if (!mixed()) continue
      const { blocked } = sim.ascOutage()!
      sim.runUntil({ predicate: () => sim.query.asc('B01-ASC1').status !== 'idle' })
      const taken = sim.query.ascJobs().find((j) => j.ascId === 'B01-ASC1')!
      expect(sim.ascOutage()!.repairedAt).toBeNull()
      expect(blocked).not.toContain(taken.id)
      seen++
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('goes on the same from a save while it is asked for, under way and over', () => {
    const sim = at(twoBlocks, 900)
    until(sim, 'B01-ASC1', false)
    stop(sim, 'B01-ASC1', 900, true)
    sim.step()
    expect(sim.ascOutage()!.stoppedAt).toBeNull()
    const saves = [sim.snapshot()]
    sim.runUntil({ eventType: 'AscOutageStarted' })
    sim.runUntil({ time: sim.now + 400 })
    saves.push(sim.snapshot())
    sim.runUntil({ eventType: 'AscOutageEnded' })
    saves.push(sim.snapshot())
    sim.runUntil()
    clean(sim)
    for (const save of saves) {
      const again = restoreSimulation(save)
      again.runUntil()
      expect(again.eventLogHash()).toBe(sim.eventLogHash())
    }
  })

  it('finishes a step aside it was asked for, and is not sent aside again', () => {
    const sim = at(conflict, 300)
    sim.runUntil({ eventType: 'AscYieldAssigned' })
    const yielded = first(sim, 'AscYieldAssigned')!.payload as { ascId: string; toZ: number }
    stop(sim, yielded.ascId, 600)
    sim.runUntil({ eventType: 'AscOutageStarted' })
    expect(sim.now).toBeGreaterThan(first(sim, 'AscOutageRequested')!.t)
    expect(sim.query.asc(yielded.ascId).gantryZ).toBeCloseTo(yielded.toZ)
    sim.runUntil()
    clean(sim)
    expect(sim.query.completed().moves).toBe(30)
  })

  it('a job that is being given out as the crane stops is done once, also from a save at that moment', () => {
    let seen = 0
    for (const asc of ['B01-ASC1', 'B01-ASC2']) {
      const sim = at(conflict, 600)
      const asked = (): string | undefined => sim.query.ascJobs().find((j) => j.dispatch === 'asked')?.id
      sim.runUntil({ predicate: () => asked() !== undefined && sim.query.asc(asc).status === 'idle' })
      const job = asked()!
      stop(sim, asc, 900)
      const again = restoreSimulation(sim.snapshot())
      for (const s of [sim, again]) {
        s.runUntil()
        clean(s)
        expect(s.eventLog().filter((e) => e.type === 'AscStacked' && e.payload.jobId === job)).toHaveLength(1)
        expect(s.query.completed().moves).toBe(30)
      }
      expect(again.eventLogHash()).toBe(sim.eventLogHash())
      seen++
    }
    expect(seen).toBe(2)
  })

  it('a repair at the same moment as another event, and work that waited for it starts then', () => {
    const plain = at(conflict, 1200)
    stop(plain, 'B01-ASC1', 1800)
    plain.runUntil({ eventType: 'AscOutageStarted' })
    const from = plain.now
    // work is out of reach, and something else happens then
    plain.runUntil({ predicate: (e) => e.t > from + 300 && (plain.ascOutage()?.blocked.length ?? 0) > 0 })
    const other = plain.eventLog().at(-1)!
    const sim = at(conflict, 1200)
    stop(sim, 'B01-ASC1', other.t - from)
    sim.runUntil({ eventType: 'AscOutageEnded' })
    expect(sim.now).toBeCloseTo(other.t, 6)
    const end = sim.now
    sim.runUntil()
    expect(sim.eventLog().some((e) => e.type === 'AscJobAssigned' && e.t === end)).toBe(true)
    clean(sim)
    expect(sim.query.completed().moves).toBe(30)
  })

  it('a stopped crane that moves, or has a job, breaks a rule', () => {
    const sim = at(conflict, 1200)
    stop(sim, 'B01-ASC1')
    sim.runUntil({ eventType: 'AscOutageStarted' })
    const rule = (change: (s: SimState) => void): number => {
      const s = sim.snapshot().state
      change(s)
      return checkInvariants(s, conflict).filter((v) => v.invariant === 'asc.out-of-service').length
    }
    expect(rule(() => {})).toBe(0)
    expect(rule((s) => (s.ascs['B01-ASC1'].status = 'retrieving' as never))).toBe(1)
    expect(rule((s) => (s.ascs['B01-ASC1'].jobId = 'A1'))).toBe(1)
    expect(rule((s) => s.ascs['B01-ASC1'].motion.push({ entityId: 'B01-ASC1', axis: 'gantry', from: 0, to: 9, t0: sim.now, t1: sim.now + 9 } as never))).toBe(1)
  })

  it('is refused for a crane, a block or a time that does not fit', () => {
    const sim = at(conflict, 100)
    expect(sim.ascOutageProblem('B09-ASC1', 60)).toBe('unknown-crane')
    for (const s of [0, -1, NaN, Infinity]) expect(sim.ascOutageProblem('B01-ASC1', s)).toBe('bad-duration')
    expect(at(fixtures['asc-1sts-10-boxes-1block'], 10).ascOutageProblem('B01-ASC1', 60)).toBe('not-twin-block')
    stop(sim, 'B01-ASC1')
    sim.step()
    expect(sim.ascOutageProblem('B01-ASC2', 60)).toBe('already-requested')
  })
})

describe('sending boxes elsewhere during an outage', () => {
  const run = (cfg: ScenarioConfig, t: number, divert: boolean) => {
    const sim = at(cfg, t)
    stop(sim, 'B01-ASC1', 1800, divert)
    sim.runUntil()
    clean(sim)
    return sim
  }
  const padsOf = (sim: Simulation) => sim.eventLog().filter((e) => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'wtpPadSelection')

  it('takes boxes to the other block only while the crane stands still, and is the same run until then', () => {
    const [b, c] = [run(twoBlocks, 900, false), run(twoBlocks, 900, true)]
    const o = c.ascOutage()!
    expect(o.diversions).toBeGreaterThan(0)
    expect(b.ascOutage()).toMatchObject({ diversions: 0, fallbacks: 0, returns: 0, stoppedAt: o.stoppedAt, repairedAt: o.repairedAt })
    const strip = (s: Simulation) => s.eventLog().filter((e) => e.t < o.stoppedAt! && e.type !== 'AscOutageRequested').map((e) => [e.t, e.type, e.payload])
    expect(strip(c)).toEqual(strip(b))
    const avoided = padsOf(c).filter((e) => (e.payload as { request: { avoidBlockId?: string } }).request.avoidBlockId)
    expect(avoided.length).toBeGreaterThan(0)
    for (const e of avoided) {
      expect(e.t).toBeGreaterThanOrEqual(o.stoppedAt!)
      expect(e.t).toBeLessThanOrEqual(o.repairedAt!)
    }
    const inB01 = (s: Simulation) => new Set(s.query.yardSlots('B01').flatMap((x) => x.containerId ?? [])).size
    expect(inB01(c)).toBeLessThan(inB01(b))
    expect(stacked(c)).toHaveLength(40)
  })

  it('leaves the usual choice standing where there is nowhere else, and counts it', () => {
    const o = run(conflict, 1000, true).ascOutage()!
    expect(o.diversions).toBe(0)
    expect(o.fallbacks).toBeGreaterThan(0)
  })

  it('changes nothing in a run without an outage', () => {
    const sim = createSimulation(conflict)
    sim.runUntil()
    expect((sim.snapshot().state as SimState).ascOutage).toBeUndefined()
    expect(padsOf(sim).every((e) => !('avoidBlockId' in (e.payload as { request: object }).request))).toBe(true)
  })
})
