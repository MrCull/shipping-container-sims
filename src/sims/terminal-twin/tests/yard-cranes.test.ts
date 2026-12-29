/**
 * The yard crane pages' figures (`modules/yardCranes.ts`) on real runs: each crane's time adds up to the period and
 * matches the engine's own series, and nothing the engine did after the time on show counts. The figures of a big terminal: `yard-peak-day.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { averageYardCrane, collectYardCranes, totalYardHourly, YARD_ACTIVITIES, yardJobRate, type YardCrane, worksJob } from '../modules/yardCranes'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { createCraneWorkReader } from '../worker/craneWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

function start(config: ScenarioConfig, untilS: number) {
  const sim = createSimulation(config)
  sim.runUntil({ time: untilS })
  const [quay, yard] = [createCraneWorkReader(), createYardCraneReader()]
  return { sim, at: (nowS: number) => collectYardCranes(sim.query, sim.config, yard(sim.eventLog()), quay.cranes(sim.eventLog()), nowS) }
}
const sum = (c: YardCrane) => YARD_ACTIVITIES.reduce((n, a) => n + c.split[a], 0)

// ship boxes both ways with digging, two cranes in each other's way, trucks both ways, and picks ahead of the truck
const RUNS = ['rehandle-random-yard', 'asc-2asc-block-conflict', 'dual-truck-transaction', 'asc-pre-retrieval'] as const

describe.each(RUNS)('a real run (%s)', (name) => {
  const { sim, at } = start(fixtures[name], 12_000)
  const TIMES = [300, 1500, 4000, 7200, 9500, 12_000].filter((t) => t <= sim.now)

  it.each(TIMES)('at %d s every crane splits its whole period', (t) => {
    const data = at(t)
    expect(data.periodS).toBe(Math.min(7200, t))
    for (const c of data.cranes) {
      expect(sum(c)).toBeCloseTo(data.periodS, 6)
      for (const a of YARD_ACTIVITIES) expect(c.strip.filter((s) => s.activity === a).reduce((n, s) => n + s.toS - s.fromS, 0)).toBeCloseTo(c.split[a], 6)
      expect(c.strip[c.strip.length - 1].activity).toBe(c.now.activity)
    }
  })

  it('counts jobs and their time as the engine\'s series do', () => {
    const { series } = sim.kpiSeries()
    for (const c of at(sim.now).cranes) expect(c.totalJobs).toBe(series['asc.jobs'].entities[c.id].total ?? 0)
  })

  it('counts nothing the engine did after the time on show', () => {
    for (const t of [300, 1500, 4000]) expect(at(t)).toEqual(start(fixtures[name], t).at(t))
  })
})

describe('the jobs of a block', () => {
  const { sim, at } = start(fixtures['rehandle-random-yard'], 12_000)
  const log = sim.eventLog()

  it('says what is dug out for which box, and how many are still in the way', () => {
    const need = log.flatMap((e) => (e.type === 'RehandleRequired' && e.payload.blockerIds.length > 1 ? [e] : []))[0]
    const lift = log.flatMap((e) => (e.type === 'AscJobAssigned' && e.payload.rehandle && e.t >= need.t && need.payload.blockerIds.includes(e.payload.containerId) ? [e] : []))[0]
    const data = at(lift.t + 1)
    expect(data.cranes.find((c) => c.id === lift.payload.ascId)!.now).toMatchObject({ task: 'dig', activity: 'dig', sinceS: lift.t, boxId: lift.payload.containerId, forBoxId: need.payload.containerId })
    const job = (t: number) => at(t).blocks.find((b) => b.id === need.payload.blockId)!.waiting.find((j) => j.boxId === need.payload.containerId)
    expect(job(lift.t + 1)).toMatchObject({ task: 'fetch', toDig: need.payload.blockerIds.length })
    const down = log.find((e) => e.type === 'AscReady' && e.t > lift.t && e.payload.ascId === lift.payload.ascId)!
    expect(job(down.t)).toMatchObject({ toDig: need.payload.blockerIds.length - 1 })
  })

  it('lists a job until a crane starts it, and never one that a crane is on', () => {
    for (let t = 200; t < 6000; t += 200) {
      const data = at(t)
      const busy = new Set(data.cranes.map((c) => c.now.boxId))
      for (const j of data.blocks.flatMap((b) => b.waiting)) expect(busy.has(j.boxId)).toBe(false)
      for (const b of data.blocks) expect(b.waiting.map((j) => j.sinceS)).toEqual(b.waiting.map((j) => j.sinceS).filter((s) => s <= t).sort((x, y) => x - y))
    }
  })
})

it('gives ship jobs to the WSTP crane, truck jobs to the LSTP crane and every job to an only crane', () => {
  const jobs = (['stack', 'fetch', 'unload', 'load'] as const).map((task) => ({ task }))
  expect(jobs.map((j) => worksJob('wstp', j))).toEqual([true, true, false, false])
  expect(jobs.map((j) => worksJob('lstp', j))).toEqual([false, false, true, true])
  expect(jobs.every((j) => worksJob(null, j))).toBe(true)
})

describe('time without work', () => {
  const { sim, at } = start(fixtures['rehandle-random-yard'], 60_000)
  const doneS = Math.max(...sim.eventLog().flatMap((e) => (e.type === 'AscReady' ? [e.t] : [])))

  it('does not lower jobs an hour, and is a gap in the hours', () => {
    const [before, after] = [at(doneS), at(doneS + 60)]
    expect(yardJobRate(after.cranes)).toBeCloseTo(yardJobRate(before.cranes)!, 0)
    const later = at((Math.ceil(doneS / 3600) + 2) * 3600)
    expect(totalYardHourly(later.cranes, 'hourly').slice(-2)).toEqual([null, null])
    expect(totalYardHourly(later.cranes, 'hourlyDigs').slice(-2)).toEqual([null, null])
    expect(yardJobRate(later.cranes)).toBeNull()
    expect(averageYardCrane(later, null)).toBeNull()
    expect(later.cranes[0].now).toMatchObject({ task: null, activity: 'idle' })
  })
})
