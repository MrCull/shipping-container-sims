import { describe, expect, it } from 'vitest'
import { createSimulation, stsProductivity, type EngineEvent } from '../engine'
import { craneSummary, neededPerHour, sharedWait, waitShares, type CraneWork } from '../modules/craneWork'
import { hoursMinutes, shortTime, slipText } from '../modules/cranePlanText'
import { fixtures } from '../scenario/fixtures'
import { createCraneWorkReader } from '../worker/craneWork'

const ev = (type: string, t: number, payload: Record<string, unknown>): EngineEvent => ({ id: t, type, t, subjects: {}, payload }) as unknown as EngineEvent
const at = (type: string, t: number, stsId = 'STS01') => ev(type, t, { stsId })
const begin = (vesselId: string, t: number, stsId = 'STS01') => ev('WorkPackageStarted', t, { stsId, vesselId })

describe('crane work: reading the event log', () => {
  it('collects waits and set-downs per vessel, and reads only what is new', () => {
    const read = createCraneWorkReader().vessel
    const log = [
      at('StsWaitingForRail', 5), // before its first package: not on this vessel yet
      begin('V001', 10),
      at('StsWaitingForBox', 20),
      at('StsLoadStarted', 50),
      at('StsLoaded', 70),
      at('StsWaitingForRail', 80),
      at('StsRepositionStarted', 90),
    ]
    expect(read(log, 'V001')).toEqual([
      { stsId: 'STS01', startS: 10, doneS: null, moveTimes: [70], waits: [{ kind: 'box', fromS: 20, toS: 50 }, { kind: 'rail', fromS: 80, toS: null }] },
    ])
    log.push(at('StsMoveStarted', 100), at('StsGrounded', 130), at('StsWorkComplete', 130), at('StsWaitingForRail', 140), begin('V002', 200))
    expect(read(log, 'V001')).toMatchObject([{ doneS: 130, moveTimes: [70, 130], waits: [{ toS: 50 }, { kind: 'rail', fromS: 80, toS: 100 }] }])
    expect(read(log, 'V002')).toMatchObject([{ startS: 200, moveTimes: [], waits: [] }])
    expect(read(log, 'V003')).toEqual([])
  })

  it('starts again on another run', () => {
    const read = createCraneWorkReader().vessel
    read([begin('V001', 10), at('StsLoaded', 20)], 'V001')
    expect(read([begin('V001', 30)], 'V001')).toMatchObject([{ startS: 30, moveTimes: [] }])
  })

  // between them these two runs wait for all four kinds
  it.each(['vessel-ordering-pod-weight', 'shc-prepositioning'] as const)('agrees with the STS time breakdown of a real run (%s)', (name) => {
    const sim = createSimulation(fixtures[name])
    sim.runUntil({ time: 6000 })
    const works = createCraneWorkReader().vessel(sim.eventLog(), 'V001')
    const report = stsProductivity(sim.eventLog(), sim.now)
    expect(works.length).toBe(report.rows.length)
    let waited = 0
    for (const w of works) {
      const row = report.rows.find((r) => r.stsId === w.stsId)!
      const s = craneSummary(w, sim.now)!
      const { box, ground, lashing, rail, reposition } = row.buckets
      expect(w.startS).toBe(row.startS)
      expect(w.moveTimes.length).toBe(row.moves)
      expect(s.waitS).toBeCloseTo(box + ground + lashing + rail + reposition, 3)
      waited += s.waitS
    }
    expect(waited).toBeGreaterThan(0)
  })
})

describe('crane work: the card figures', () => {
  const work: CraneWork = {
    stsId: 'STS01',
    startS: 0,
    doneS: null,
    moveTimes: [600, 1100, 1300, 3500],
    waits: [{ kind: 'box', fromS: 100, toS: 460 }, { kind: 'rail', fromS: 1800, toS: 2520 }, { kind: 'lashing', fromS: 3000, toS: null }],
  }

  it('gives waiting as shares of the crane time, longest first', () => {
    const s = craneSummary(work, 3600)!
    expect(s.windowS).toBe(3600)
    expect(s.boxesPerHour).toBeCloseTo(4)
    expect(s.pace).toEqual([6, 3, 3])
    expect(s.kinds.map((k) => k.kind)).toEqual(['rail', 'lashing', 'box'])
    expect(s.kinds.map((k) => k.share)).toEqual([0.2, 600 / 3600, 0.1].map((x) => expect.closeTo(x)))
    expect(s.waitShare).toBeCloseTo((720 + 600 + 360) / 3600)
  })

  it('knows nothing of what the engine did after the time on show', () => {
    const s = craneSummary(work, 1200)!
    expect(s.boxesPerHour).toBeCloseTo(6)
    expect(s.kinds).toEqual([{ kind: 'box', share: expect.closeTo(0.3) }])
    expect(craneSummary(work, 0)).toBeNull()
    expect(craneSummary(undefined, 100)).toBeNull()
  })

  it('stops the clock when the crane is done', () => {
    const s = craneSummary({ ...work, doneS: 1800, waits: work.waits.slice(0, 1) }, 9000)!
    expect(s.windowS).toBe(1800)
    expect(s.waitShare).toBeCloseTo(0.2)
  })

  it('weighs the ship figure by each crane time, never above a whole', () => {
    const a = craneSummary({ ...work, moveTimes: [], waits: [{ kind: 'box', fromS: 0, toS: null }] }, 1000)
    const b = craneSummary({ ...work, startS: 0, doneS: 3000, moveTimes: [], waits: [] }, 3000)
    expect(sharedWait([a, b, null])).toBeCloseTo(0.25)
    expect(sharedWait([null])).toBeNull()
  })

  it('splits a stretch of time by wait kind', () => {
    expect(waitShares(work.waits, 2000, 3000)).toEqual([{ kind: 'rail', share: 0.52 }])
  })

  it('says what speed still makes the first plan, or that none does', () => {
    expect(neededPerHour(60, 0, 7200)).toBe(30)
    expect(neededPerHour(60, 0, 1800)).toBeNull()
    expect(neededPerHour(60, 7200, 7200)).toBeNull()
    expect(neededPerHour(0, 0, 7200)).toBeNull()
  })
})

describe('crane plan: slip in words', () => {
  it('rounds to minutes and names late, early and on time', () => {
    expect(hoursMinutes(8100)).toBe('2 h 15 min')
    expect(hoursMinutes(3599)).toBe('1 h')
    expect(hoursMinutes(-1700)).toBe('28 min')
    expect(shortTime(3660)).toBe('1h01')
    expect(slipText(8100, 'card')).toBe('2 h 15 min late')
    expect(slipText(-1700, 'badge')).toBe('28m early')
    expect(slipText(-20, 'card')).toBe('On time')
  })
})
