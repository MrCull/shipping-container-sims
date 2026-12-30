/**
 * The shuttle pages' figures (`modules/shuttles.ts`) on real runs: each shuttle's time adds up to the period and matches
 * the engine's own totals, and nothing the engine did after the time on show counts.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { averageSplit, collectShuttles, emptyShare, jobTime, SHUTTLE_ACTIVITIES, shuttlesByCrane, sortShuttles, totalCranes, totalHourly, workRate, workTime } from '../modules/shuttles'
import { fixtures } from '../scenario/fixtures'
import { createShuttleWorkReader } from '../worker/shuttleWork'

function start(name: keyof typeof fixtures & string, untilS: number) {
  const sim = createSimulation(fixtures[name])
  sim.runUntil({ time: untilS })
  const reader = createShuttleWorkReader()
  return { sim, logs: () => reader.shuttles(sim.eventLog()), at: (nowS: number) => collectShuttles(sim.query, sim.config, reader.shuttles(sim.eventLog()), nowS) }
}

// off and onto ships, two 20s at once, chained jobs, and shuttles that wait with a box for a place at the yard
const RUNS = ['vessel-ordering-pod-weight', 'mixed-discharge-then-load', 'twin-discharge-shc', 'shc-queue-chained', 'shc-paired-dual-cycle', 'shc-prepositioning'] as const

describe.each(RUNS)('a real run (%s)', (name) => {
  const { sim, at } = start(name, 12_000)

  it.each([600, 1500, 4000, 12_000])('at %d s the four states add up to the period', (t) => {
    const data = at(t)
    expect(data.periodS).toBe(Math.min(7200, t))
    for (const s of data.shuttles) {
      expect(SHUTTLE_ACTIVITIES.reduce((n, a) => n + s.split[a], 0)).toBeCloseTo(data.periodS, 6)
      for (const a of SHUTTLE_ACTIVITIES) expect(s.strip.filter((p) => p.activity === a).reduce((n, p) => n + p.toS - p.fromS, 0)).toBeCloseTo(s.split[a], 6)
    }
  })

  it.each([500, 1300])('at %d s the times, boxes and metres are the engine\'s own', (t) => {
    const engine = start(name, t).sim
    const { shcs } = engine.kpiReport().horizontal!
    const metres = (kpi: string, id: string) => engine.kpiSeries().series[kpi].entities[id].total ?? 0
    for (const s of at(t).shuttles) {
      const { stateS, jobs } = shcs[s.id]
      expect(s.split.carry).toBeCloseTo(stateS['moving-to-deliver'] + stateS.delivering, 1)
      expect(s.split.fetch).toBeCloseTo(stateS['moving-to-collect'] + stateS.collecting, 1)
      expect(s.split.wait + s.split.idle).toBeCloseTo(stateS.parked + stateS['queuing-to-collect'] + stateS['queuing-to-deliver'], 1)
      // the engine counts a job when it is given, the page when it is done
      expect(s.totalBoxes + (s.job?.boxIds.length ?? 0)).toBe(jobs)
      expect(s.emptyM).toBeCloseTo(metres('shc.empty-distance-m', s.id), 0)
      expect(s.loadedM).toBeCloseTo(metres('shc.loaded-distance-m', s.id), 0)
    }
  })

  it('counts nothing the engine did after the time on show', () => {
    for (const t of [900, 2500]) expect(at(t)).toEqual(start(name, t).at(t))
  })

  it('has carried every box that left a crane or reached one', () => {
    const cleared = sim.eventLog().flatMap((e) => (e.type === 'ShcCleared' ? [e.t] : []))
    const lastS = Math.max(...cleared)
    const boxes = sim.eventLog().reduce((n, e) => (e.t > lastS ? n : e.type === 'ShcDroppedAtGround' ? n + 1 : e.type === 'ShcDroppedAtWtp' ? n + (e.payload.twin ? 2 : 1) : n), 0)
    expect(at(lastS).shuttles.reduce((n, s) => n + s.totalBoxes, 0)).toBe(boxes)
  })
})

describe('one shuttle', () => {
  const { sim, at, logs } = start('mixed-discharge-then-load', 30_000)
  const events = sim.eventLog()

  it('says which box it carries, from where to where, both ways', () => {
    const off = events.find((e) => e.type === 'ShcPicked')!
    const on = events.find((e) => e.type === 'ShcPickedAtWtp')!
    for (const [e, toYard] of [[off, true], [on, false]] as const) {
      const s = at(e.t + 1).shuttles.find((x) => x.id === e.payload.shcId)!
      expect(s.now).toEqual({ activity: 'carry', sinceS: e.t })
      expect(s.job).toMatchObject({ boxIds: [e.payload.containerId], toYard, onBoard: true, endS: null })
      expect(s.job!.craneId).toMatch(/^STS\d+$/)
      expect(s.job!.blockId).toMatch(/^B\d+$/)
      expect(shuttlesByCrane(sim.query, logs(), e.t + 1).get(s.job!.craneId)).toContain(s.id)
    }
  })

  it('lists its last jobs, newest first, each with how long it took', () => {
    const [s] = at(30_000).shuttles
    const mine = events.filter((e) => e.type === 'ShcCleared' && e.payload.shcId === s.id)
    expect(s.last.map((j) => j.endS)).toEqual(mine.slice(-6).reverse().map((e) => e.t))
    for (const j of s.last) expect(j.endS! - j.startS).toBeGreaterThan(0)
    expect(s.job).toBeNull()
  })

  it('has no figures, not NaN, before it has had a job', () => {
    const [s] = at(1).shuttles
    expect(s).toMatchObject({ now: { activity: 'idle', sinceS: 0 }, job: null, totalBoxes: 0, last: [], cranes: [], hourly: [null] })
    expect([workRate([s]), jobTime([s]), emptyShare([s]), averageSplit(at(1))]).toEqual([null, null, null, null])
  })
})

it('names both boxes of a twin carry and counts them as two', () => {
  const { sim, at } = start('twin-discharge-shc', 30_000)
  const e = sim.eventLog().flatMap((x) => (x.type === 'ShcPicked' && x.payload.twin ? [x] : []))[0]
  const s = at(e.t + 1).shuttles.find((x) => x.id === e.payload.shcId)!
  expect([...s.job!.boxIds].sort()).toEqual([e.payload.containerId, e.payload.twin!.containerId].sort())
})

it('waits, with a job, while it stands with a box and no place at the yard is free', () => {
  const { sim, at } = start('shc-queue-chained', 30_000)
  const e = sim.eventLog().flatMap((x) => (x.type === 'ShcQueued' && x.payload.loaded ? [x] : []))[0]
  const s = at(e.t + 0.5).shuttles.find((x) => x.id === e.payload.shcId)!
  expect(s.now.activity).toBe('wait')
  expect(s.job).toMatchObject({ onBoard: true, toYard: true })
})

describe('all shuttles', () => {
  const { sim, at } = start('shc-queue-chained', 30_000)
  const data = at(1500)

  it('weighs the time per job by jobs', () => {
    const jobs = sim.eventLog().filter((e) => e.type === 'ShcCleared' && e.t <= 1500).length
    expect(jobTime(data.shuttles)).toBeCloseTo(data.shuttles.reduce((n, s) => n + s.periodJobS, 0) / jobs)
  })

  it('counts the most shuttles that had a job at the same moment', () => {
    // the slow way: look at every moment a job starts
    const starts = sim.eventLog().flatMap((e) => (e.type === 'ShcJobAssigned' && e.t <= 1500 ? [e.t] : []))
    const at1500 = Math.max(...starts.map((t) => at(t).shuttles.filter((s) => s.job !== null).length))
    expect(data.mostBusy).toBe(at1500)
    expect(data.mostBusy).toBeGreaterThan(1)
    expect(at(1).mostBusy).toBe(0)
  })

  it('adds up the cranes and the hours', () => {
    const boxes = data.shuttles.reduce((n, s) => n + s.periodBoxes, 0)
    expect(boxes).toBeGreaterThan(0)
    expect(totalCranes(data.shuttles).reduce((n, c) => n + c.boxes, 0)).toBe(boxes)
    expect(totalHourly(data.shuttles)).toHaveLength(data.shuttles[0].hourly.length)
  })

  it('sorts by boxes, rate, time without a job or number', () => {
    const boxes = sortShuttles(data.shuttles, 'boxes').map((s) => s.periodBoxes)
    expect(boxes).toEqual([...boxes].sort((a, b) => b - a))
    const idle = sortShuttles(data.shuttles, 'idle').map((s) => s.split.idle)
    expect(idle).toEqual([...idle].sort((a, b) => b - a))
    const rates = sortShuttles(data.shuttles, 'rate', false).flatMap((s) => workRate([s]) ?? [])
    expect(rates).toEqual([...rates].sort((a, b) => a - b))
    expect(sortShuttles(data.shuttles, 'number', false).map((s) => s.id)).toEqual(data.shuttles.map((s) => s.id))
    expect(workTime(data.shuttles[0].split)).toBeGreaterThan(0)
  })
})

it('time without a job does not lower the boxes an hour, and is a gap in the hours', () => {
  const { sim, at } = start('mixed-discharge-then-load', 30_000)
  const lastS = Math.max(...sim.eventLog().flatMap((e) => (e.type === 'ShcCleared' || e.type === 'ShcParked' ? [e.t] : [])))
  const [before, after] = [at(lastS), at(lastS + 600)].map((d) => d.shuttles)
  expect(workRate(after)).toBeCloseTo(workRate(before)!, 6)
  const later = at((Math.ceil(lastS / 3600) + 2) * 3600)
  expect(totalHourly(later.shuttles).slice(-2)).toEqual([null, null])
  expect(workRate(later.shuttles)).toBeNull()
})
