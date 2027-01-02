/** What a yard crane outage costs, and whether sending boxes elsewhere helps (#664). */
import { describe, expect, it } from 'vitest'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { ScenarioBuilder } from '../scenario/builder'
import { StudyError, hasPairedTrucks, startRun } from '../study/common'
import { outageRequestOf, runOutageStudy, type OutageStudy } from '../study/outage'
import { excessJobSeconds, queueRecoveryS, type QueueStep } from '../study/queue'

const code = (f: () => unknown): string => {
  try {
    f()
  } catch (e) {
    if (e instanceof StudyError) return e.code
    throw e
  }
  return 'none'
}

describe('queue recovery', () => {
  const flat: QueueStep[] = [{ t: 0, n: 0 }]

  it('starts again at every breach, and counts all the waiting', () => {
    const branch = [{ t: 0, n: 2 }, { t: 599, n: 3 }, { t: 600, n: 0 }]
    expect(queueRecoveryS(flat, branch, 0, 1200)).toBe(1200)
    expect(queueRecoveryS(flat, branch, 0, 1199)).toBeNull()
    expect(excessJobSeconds(flat, branch, 0, 1200)).toBe(1201)
  })
  it('two jobs more is still normal, and it is confirmed without an event at that second', () => {
    expect(queueRecoveryS(flat, [{ t: 0, n: 2 }], 100, 700)).toBe(600)
    expect(queueRecoveryS(flat, [{ t: 0, n: 2 }], 100, 699.9)).toBeNull()
    expect(queueRecoveryS(flat, [{ t: 0, n: 3 }], 0, 1e6)).toBeNull()
  })
  it('sees a change that only the undisturbed run has', () => {
    const a = [{ t: 0, n: 5 }, { t: 300, n: 0 }, { t: 400, n: 5 }]
    expect(queueRecoveryS(a, [{ t: 0, n: 5 }], 0, 2000)).toBe(1000)
    expect(excessJobSeconds(a, [{ t: 0, n: 5 }], 0, 2000)).toBe(500)
  })
  it('a shorter queue later does not make up for waiting before', () => {
    expect(excessJobSeconds([{ t: 0, n: 4 }], [{ t: 0, n: 6 }, { t: 10, n: 0 }], 0, 100)).toBe(20)
  })
})

const two = (discharge: number, endS: number): ScenarioConfig => new ScenarioBuilder('two blocks', 'two twin blocks')
  .hatch({ enabled: false }).seed(3).moveVariation(10).driverVariability(10)
  .quay(400, { mooringS: 60, unmooringS: 60 })
  .sts('STS01', { gantryX: 60, groundPositions: 3 })
  .vesselCall('V001', { sizeClass: 'feeder', discharge, maxSts: 1, sizeMix: { '20': 1, '40': 1 } })
  .shcs(3).block('B01', { x: 20, bays: 10, tiers: 3 }).block('B02', { x: 70, bays: 10, tiers: 3 }).ascsPerBlock(2)
  .endWhen({ simDurationS: endS }).build()
const scenario = two(40, 7200)
const ask = (more = {}): OutageStudy => runOutageStudy({ scenario, seed: 3, ascId: 'B01-ASC1', at: 900, ...more })
const value = (s: OutageStudy, measure: string) => s.rows.find((r) => r.measure === measure)!

describe('an outage study', () => {
  const study = ask()
  it('its first run is the plain run, and the other two have the same stop', () => {
    const plain = startRun(scenario, 3)
    plain.runUntil()
    const { A, B, C } = study.arms
    expect([A.hash, A.events]).toEqual([plain.eventLogHash(), plain.eventLog().length])
    expect(A.stoppedAtS).toBeNull()
    expect(B.repairedAtS! - B.stoppedAtS!).toBe(1800)
    expect([C.stoppedAtS, C.repairedAtS]).toEqual([B.stoppedAtS, B.repairedAtS])
    expect(study.problems).toEqual([])
    expect(new Set([A.demand, B.demand, C.demand]).size).toBe(1)
  })

  it('the last state of a second counts, and the blocks add up to the whole', () => {
    for (const arm of Object.values(study.arms)) {
      const times = arm.queue.map((s) => s.t)
      expect(times).toEqual([...new Set(times)].sort((a, b) => a - b))
      const at = (line: QueueStep[], t: number) => line.filter((s) => s.t <= t).pop()?.n ?? 0
      for (const t of times) expect(Object.values(arm.blockQueues).reduce((n, q) => n + at(q, t), 0)).toBe(at(arm.queue, t))
    }
  })

  it('shows the queue where the boxes went, and what the other crane could reach', () => {
    const { B, C } = study.arms
    const most = (line: QueueStep[]): number => Math.max(...line.map((q) => q.n))
    expect(C.diversions).toBeGreaterThan(0)
    expect(most(C.blockQueues.B02)).toBeGreaterThan(most(B.blockQueues.B02))
    expect(B.partner).toMatchObject({ id: 'B01-ASC2', bays: { to: 10 } })
    expect(B.partner!.bays!.from).toBeGreaterThan(1)
    expect(B.partner!.mostBlocked).toBeGreaterThan(0)
    expect(study.arms.A.partner).toBeNull()
  })

  it('measures what diverting does, for better or worse, against the same stop', () => {
    expect(study.arms.C.diversions).toBeGreaterThan(0)
    const q = value(study, 'excessJobMinutes')
    expect(q.values.A).toBe(0)
    expect(q.values.B!).toBeGreaterThan(0)
    expect(q.diversion).toBeCloseTo(q.values.C! - q.values.B!)
    expect(value(study, 'truckP95S')).toMatchObject({ values: { A: null, B: null, C: null }, effect: null })
    expect(value(study, 'trainBoxesMissed').values.A).toBeNull()
  })

  it('can be made again from its saved input, to the event', () => {
    const again = runOutageStudy(outageRequestOf(JSON.parse(JSON.stringify(study))))
    for (const k of ['A', 'B', 'C'] as const) expect(again.arms[k].hash).toBe(study.arms[k].hash)
    expect(again.rows).toEqual(study.rows)
  })

  it('refuses a saved input that does not fit', () => {
    const { input } = JSON.parse(JSON.stringify(study)) as OutageStudy
    expect(code(() => runOutageStudy(outageRequestOf({ ...input, point: { ...input.point, hash: 'x' } })))).toBe('prefix-mismatch')
    expect(code(() => runOutageStudy(outageRequestOf({ ...input, point: { ...input.point, t: input.point.t + 500 } })))).toBe('prefix-mismatch')
    expect(code(() => outageRequestOf({ ...input, engineVersion: '0.0.1' }))).toBe('other-engine')
    expect(code(() => outageRequestOf({ ...input, scenario: { ...input.scenario, seed: 9 } }))).toBe('bad-input')
    expect(code(() => outageRequestOf({}))).toBe('bad-input')
    expect(code(() => outageRequestOf(null))).toBe('bad-input')
  })

  it('a moment in the middle of a second, by its count of events', () => {
    const sim = startRun(scenario, 3)
    while (!(sim.now > 900 && sim.eventLog().length > 1 && sim.eventLog()[sim.eventLog().length - 1].t === sim.eventLog()[sim.eventLog().length - 2].t)) sim.step()
    const point = { events: sim.eventLog().length - 1, hash: '', t: sim.now }
    const back = startRun(scenario, 3)
    while (back.eventLog().length < point.events) back.step()
    point.hash = back.eventLogHash()
    const s = ask({ at: point })
    expect(s.input.point).toEqual(point)
    expect(s.problems).toEqual([])
  })

  it('an early end: the repair is not seen, or the recovery not confirmed', () => {
    const early = ask({ horizonS: 2000 })
    expect(early.cutoffS).toBe(2000)
    expect(early.arms.B).toMatchObject({ repairedAtS: null, recovery: { status: 'repair-beyond-horizon' } })
    expect(early.arms.B.downtimeS).toBeCloseTo(2000 - early.arms.B.stoppedAtS!)
    expect(ask({ horizonS: early.arms.B.stoppedAtS! + 1800 + 599 }).arms.C.recovery).toEqual({ status: 'unconfirmed' })
  })

  it('a crane that is busy until the end never stops, and nothing is concluded', () => {
    const sim = startRun(scenario, 3)
    while (!(sim.now > 900 && sim.query.asc('B01-ASC1').status !== 'idle')) sim.step()
    const s = ask({ at: { events: sim.eventLog().length, hash: sim.eventLogHash(), t: sim.now }, horizonS: sim.now + 0.5 })
    expect(s.problems).toEqual(['not-observed'])
    expect(s.arms.B.recovery).toEqual({ status: 'not-observed' })
    expect(value(s, 'excessJobMinutes')).toMatchObject({ effect: null, diversion: null })
  })

  it('says why it cannot be made', () => {
    expect(code(() => ask({ ascId: 'B09-ASC1' }))).toBe('unknown-crane')
    expect(code(() => ask({ durationS: 0 }))).toBe('bad-duration')
    expect(code(() => ask({ at: 7200 }))).toBe('not-reached')
    expect(code(() => ask({ at: -1 }))).toBe('not-reached')
    expect(code(() => ask({ at: NaN }))).toBe('not-reached')
    expect(code(() => ask({ horizonS: 900 }))).toBe('bad-horizon')
    expect(code(() => ask({ known: { events: 400, hash: 'x' } }))).toBe('other-run')
  })
})

describe('the trucks of the three runs', () => {
  it('must be booked or given: random ones are refused before anything runs', () => {
    const random = fixtures['landside-morning-peak']
    expect(hasPairedTrucks(random)).toBe(false)
    expect(code(() => runOutageStudy({ scenario: random, seed: 1, ascId: 'B01-ASC1', at: 10 }))).toBe('random-trucks')
    expect(hasPairedTrucks(fixtures['truck-attendance'])).toBe(true)
    expect(hasPairedTrucks(fixtures['truck-gate-queue'])).toBe(true)
  })

  it('come at the same times, drivers who are late included', () => {
    const base = fixtures['truck-attendance']
    const twin = { ...base, yard: { ...base.yard!, ascsPerBlock: 2 as const } }
    const s = runOutageStudy({ scenario: twin, seed: 5, ascId: `${base.yard!.blocks[0].id}-ASC1`, at: 1200, durationS: 900, horizonS: 6000 })
    expect(s.problems).toEqual([])
    expect(s.arms.B.stoppedAtS).not.toBeNull()
    expect(s.arms.A.trucks.finished).toBeGreaterThan(0)
    expect(value(s, 'truckP95S').values.A).toBeGreaterThan(0)
  })
})
