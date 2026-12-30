/**
 * The quay crane pages' figures (`modules/quayCranes.ts`) on real runs: each crane's time adds up to the period and
 * matches the engine's own breakdown, and nothing the engine did after the time on show counts.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, stsProductivity, type StsTimeRow } from '../engine'
import { averageCrane, collectQuayCranes, CRANE_ACTIVITIES, sortCranes, totalHourly, totalSplit, totalWaitBlocks, workRate } from '../modules/quayCranes'
import { fixtures } from '../scenario/fixtures'
import { createCraneWorkReader } from '../worker/craneWork'

function start(name: keyof typeof fixtures & string, untilS: number) {
  const sim = createSimulation(fixtures[name])
  sim.runUntil({ time: untilS })
  const reader = createCraneWorkReader()
  return { sim, at: (nowS: number) => collectQuayCranes(sim.query, sim.config, reader.cranes(sim.eventLog()), nowS) }
}

/** `stsProductivity` buckets as the pages group them, without the time before the first package. */
function grouped(row: StsTimeRow | undefined) {
  const b = row?.buckets
  return b ? { move: b.cycle, hatch: b.hatch, box: b.box, other: b.lashing + b.ground + b.rail + b.reposition + b.boom, idle: b.done } : { move: 0, hatch: 0, box: 0, other: 0, idle: 0 }
}

// loads with waits for boxes, hatch covers, several cranes on one rail, and booms that turn
const RUNS = ['vessel-ordering-pod-weight', 'shc-prepositioning', 'hatch-cover-cycle', 'crane-split-4sts', 'boom-berthing'] as const

describe.each(RUNS)('a real run (%s)', (name) => {
  const { sim, at } = start(name, 12_000)
  const TIMES = [900, 4000, 7200, 9500, 12_000]

  it.each(TIMES)('at %d s every crane splits its whole period, as the engine counts it', (t) => {
    const data = at(t)
    expect(data.periodS).toBe(Math.min(7200, t))
    const [before, after] = [stsProductivity(sim.eventLog(), t - data.periodS), stsProductivity(sim.eventLog(), t)]
    for (const c of data.cranes) {
      const [a, b] = [before, after].map((r) => r.rows.find((x) => x.stsId === c.id))
      expect(CRANE_ACTIVITIES.reduce((n, k) => n + c.split[k], 0)).toBeCloseTo(data.periodS, 6)
      for (const k of ['move', 'hatch', 'box', 'other'] as const) expect(c.split[k]).toBeCloseTo(grouped(b)[k] - grouped(a)[k], 6)
      expect(c.totalBoxes).toBe(b?.moves ?? 0)
      expect(c.periodBoxes).toBe((b?.moves ?? 0) - (a?.moves ?? 0))
      expect(c.waitBlocks.reduce((n, w) => n + w.s, 0)).toBeCloseTo(c.split.box, 6)
      for (const k of CRANE_ACTIVITIES) if (c.strip.length > 0) expect(c.strip.filter((s) => s.activity === k).reduce((n, s) => n + s.toS - s.fromS, 0)).toBeCloseTo(c.split[k], 6)
    }
  })

  it('counts nothing the engine did after the time on show', () => {
    for (const t of [2500, 6000]) expect(at(t)).toEqual(start(name, t).at(t))
  })
})

describe('one crane', () => {
  const { sim, at } = start('vessel-ordering-pod-weight', 30_000)
  const waits = sim.eventLog().flatMap((e) => (e.type === 'StsWaitingForBox' ? [e] : []))

  it('says how long it has waited, and that the box it waits for is its next', () => {
    expect(waits.length).toBeGreaterThan(0)
    const e = waits[0]
    const c = at(e.t + 5).cranes.find((x) => x.id === e.payload.stsId)!
    expect(c.now).toEqual({ bucket: 'box', activity: 'box', sinceS: e.t })
    expect(c.next[0].id).toBe(e.payload.containerId)
    expect(c.next.length).toBeLessThanOrEqual(6)
    expect(c.waitBlocks[0].blockId).toMatch(/^B\d+$/)
  })

  it('has fewer boxes left with every box it moves, down to none', () => {
    const moves = sim.eventLog().filter((e) => (e.type === 'StsGrounded' || e.type === 'StsLoaded') && e.payload.stsId === 'STS01')
    const lefts = moves.slice(0, -1).map((e) => at(e.t).cranes[0].left)
    for (let i = 1; i < lefts.length; i++) expect(lefts[i]).toBeLessThanOrEqual(lefts[i - 1])
    expect(lefts[lefts.length - 1]).toBeLessThanOrEqual(2)
  })

  it('lists its next boxes in the order it goes on to lift them', () => {
    const picks = sim.eventLog().flatMap((e) =>
      e.type === 'StsPicked' || e.type === 'StsLoadPicked' ? (e.payload.stsId === 'STS01' ? [{ t: e.t, ids: [e.payload.containerId, ...('twin' in e.payload && e.payload.twin ? [e.payload.twin.containerId] : [])] }] : []) : [],
    )
    for (const t of [1000, 5000, 9000, 15_000]) {
      const lifted = picks.filter((p) => p.t > t).flatMap((p) => p.ids).slice(0, 6)
      expect(at(t).cranes[0].next.map((n) => n.id)).toEqual(lifted)
    }
  })

  it('is idle, with no figures, before its first package', () => {
    const c = at(1).cranes[0]
    expect(c).toMatchObject({ now: null, vesselId: null, work: null, periodBoxes: 0, next: [] })
    expect(c.split.idle).toBe(1)
    expect(averageCrane(at(1))).toBeNull()
  })
})

describe('time without work', () => {
  const { sim, at } = start('crane-split-4sts', 30_000)
  const doneS = Math.max(...sim.eventLog().flatMap((e) => (e.type === 'StsWorkComplete' ? [e.t] : [])))

  it('does not lower a crane\'s boxes an hour', () => {
    const [before, after] = [at(doneS), at(doneS + 1800)].map((d) => d.cranes[0])
    expect(after.split.idle - before.split.idle).toBeCloseTo(1800, 6)
    expect(after.periodBoxes).toBe(before.periodBoxes)
    expect(workRate([after])).toBeCloseTo(workRate([before])!, 6)
  })

  it('is a gap in the hours, not an hour with 0 boxes', () => {
    const data = at((Math.ceil(doneS / 3600) + 2) * 3600)
    expect(data.cranes[0].hourly.slice(-2)).toEqual([null, null])
    expect(data.cranes[0].hourly.some((n) => n !== null && n > 0)).toBe(true)
    expect(totalHourly(data.cranes).slice(-2)).toEqual([null, null])
    expect(workRate(data.cranes)).toBeNull()
  })
})

describe('all cranes', () => {
  const data = start('crane-split-4sts', 6000).at(6000)

  it('adds up and averages the cranes', () => {
    const avg = averageCrane(data)!
    const workS = data.cranes.reduce((n, c) => n + data.periodS - c.split.idle, 0)
    expect(avg.perHour).toBeCloseTo((data.cranes.reduce((n, c) => n + c.periodBoxes, 0) * 3600) / workS)
    expect(totalSplit(data.cranes).box).toBeCloseTo(totalWaitBlocks(data.cranes).reduce((n, w) => n + w.s, 0))
    expect(totalHourly(data.cranes)).toHaveLength(data.cranes[0].hourly.length)
  })

  it('sorts by waiting, rate or number, both ways', () => {
    const waits = sortCranes(data.cranes, 'waiting').map((c) => c.split.box)
    expect(waits).toEqual([...waits].sort((a, b) => b - a))
    const rates = sortCranes(data.cranes, 'rate').map((c) => workRate([c]) ?? -1)
    expect(rates).toEqual([...rates].sort((a, b) => b - a))
    expect(sortCranes(data.cranes, 'waiting', false).map((c) => c.split.box)).toEqual([...waits].reverse())
    expect(sortCranes(data.cranes, 'number', false).map((c) => c.id)).toEqual(['STS01', 'STS02', 'STS03', 'STS04'])
  })
})
