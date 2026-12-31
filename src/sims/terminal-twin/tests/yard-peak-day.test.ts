/**
 * The pages' figures on the peak day at 8 hours (#513, seed 99). In a file of its own because the run takes about a minute.
 *
 * Two kinds of checks. What must hold whatever the engine does (sums, ends of the block, the same figure on two pages) is
 * written here. What is only measured is compared with `yard-peak-day.reference.json`, since every engine or layout change
 * moves it. When a change is meant to, measure again, read the diff and say so in the pull request:
 * `UPDATE_PEAK_DAY=1 pnpm exec vitest run src/sims/terminal-twin/tests/yard-peak-day.test.ts` (`scripts/sync-main.sh` does it too).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { buildGateBook, createGateBookReader } from '../modules/gateBookings'
import { collectQuayCranes, totalHourly, totalWaitBlocks } from '../modules/quayCranes'
import { averageBlock, boxesInBay, collectYard, ownKind, startAges, worstBay } from '../modules/yardBlocks'
import { waitingCranes, workDone } from '../modules/infoEquipment'
import { equipmentTypes } from '../modules/infoEquipmentText'
import { collectOverview } from '../modules/infoOverview'
import { overviewLead } from '../modules/infoOverviewText'
import { shareOf } from '../modules/infoPeriod'
import { collectShuttles } from '../modules/shuttles'
import { averageYardCrane, collectYardCranes, sortYardCranes, totalYardHourly, YARD_ACTIVITIES } from '../modules/yardCranes'
import { DEFAULT_ASC_KINEMATICS } from '../scenario/builder'
import { presets } from '../terminals/presets'
import { createCraneWorkReader } from '../worker/craneWork'
import { createShuttleWorkReader } from '../worker/shuttleWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

const REFERENCE = new URL('./yard-peak-day.reference.json', import.meta.url)
const UPDATE = process.env.UPDATE_PEAK_DAY === '1'
const reference = JSON.parse(readFileSync(REFERENCE, 'utf8')) as Record<string, unknown>
const measured: Record<string, unknown> = {}

/** Compares a measured figure with the reference file, or records it there with `UPDATE_PEAK_DAY=1`. */
function expectMeasured(name: string, value: unknown): void {
  expect(measured, 'each figure has a name of its own').not.toHaveProperty([name])
  measured[name] = value
  if (!UPDATE) expect.soft(value, `${name} (meant to move? see the head of this file)`).toEqual(reference[name])
}

const minutes = (s: number): number => Math.round(s / 60)
const percent = (share: number): number => Math.round(100 * share)

const NOW_S = 28_800
// measured with the default yard crane hoist, slower than the preset's (#571): with cranes still waiting for
// boxes at 8 hours, the waits these pages show have something to count
const peakDay = presets['TTI Algeciras, peak day']()
peakDay.kinematics.asc = DEFAULT_ASC_KINEMATICS
const sim = createSimulation(peakDay)
const ages = startAges(sim.query)
sim.runUntil({ time: NOW_S })
const quayLogs = createCraneWorkReader().cranes(sim.eventLog())
const yardLog = createYardCraneReader()(sim.eventLog())

afterAll(() => {
  if (UPDATE) writeFileSync(REFERENCE, `${JSON.stringify(measured, null, 2)}\n`)
  else expect(Object.keys(reference), 'figures no test measures any more').toEqual(Object.keys(measured))
})

describe('the yard cranes', () => {
  const data = collectYardCranes(sim.query, sim.config, yardLog, quayLogs, NOW_S)

  it('has each crane working its end of the block, the LSTP crane helping out at the rear WTP pads, and both digging', () => {
    expect(data.cranes).toHaveLength(32)
    for (const c of data.cranes) {
      expect(YARD_ACTIVITIES.reduce((n, a) => n + c.split[a], 0)).toBeCloseTo(7200, 6)
      if (c.end === 'wstp') expect(c.split.truck).toBe(0)
      else expect(c.split.ship).toBeLessThan(0.2 * 7200)
    }
    const [wstp, lstp] = [averageYardCrane(data, 'wstp')!, averageYardCrane(data, 'lstp')!]
    expect([wstp.count, lstp.count]).toEqual([16, 16])
    for (const a of [wstp, lstp]) expect(a.split.dig).toBeGreaterThan(0)
    expectMeasured('minutes of digging, average crane, WSTP and LSTP', [wstp, lstp].map((a) => minutes(a.split.dig)))
  })

  it('counts the digging lifts', () => {
    expect(data.digLifts).toBeGreaterThan(0)
    expectMeasured('digging lifts', data.digLifts)
    expectMeasured('digging lifts, last hour', totalYardHourly(data.cranes, 'hourlyDigs').at(-1))
    const [most] = sortYardCranes(data.cranes, 'digging')
    expectMeasured('crane that digs most, and its minutes', [most.id, minutes(most.split.dig)])
  })

  it('charges quay crane waits to the blocks as the quay crane pages do', () => {
    const waits = new Map(totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).map((w) => [w.blockId, w.s]))
    for (const b of data.blocks) expect(b.waitS).toBeCloseTo(waits.get(b.id) ?? 0, 6)
    expect(Math.max(...waits.values())).toBeGreaterThan(0)
    expectMeasured('minutes quay cranes waited for a block', Object.fromEntries(data.blocks.map((b) => [b.id, minutes(b.waitS)])))
  })
})

describe('the yard blocks', () => {
  const data = collectYard(sim.query, sim.config, yardLog, quayLogs, ages, NOW_S)
  const total = (of: (b: (typeof data.blocks)[number]) => number) => data.blocks.reduce((n, b) => n + of(b), 0)

  it('counts the boxes, and the wanted ones that need digging out', () => {
    expect(data.blocks).toHaveLength(16)
    const [boxes, wanted, toDig, lifts] = [total((b) => b.boxes.length), total((b) => b.wanted), total((b) => b.toDig), total((b) => b.lifts)]
    expect(boxes).toBeGreaterThan(wanted)
    expect(wanted).toBeGreaterThan(toDig)
    expect(toDig).toBeGreaterThan(0)
    expectMeasured('boxes in the yard, wanted, to dig out, lifts for it', [boxes, wanted, toDig, lifts])
    expectMeasured('boxes to come', data.toCome)
    expectMeasured('% of boxes in a block of their kind', percent(ownKind(data.blocks)!))
  })

  it('has the figures of B13, and opens it on the bay with most to dig out', () => {
    const b13 = data.blocks.find((b) => b.id === 'B13')!
    expectMeasured('B13: boxes, % full, to dig out, wanted, % of its kind', [b13.boxes.length, percent(b13.fill), b13.toDig, b13.wanted, percent(ownKind([b13])!)])
    const bay = boxesInBay(b13, worstBay(b13))
    expect(bay.filter((b) => b.inWay).length).toBeGreaterThan(0)
    expectMeasured('B13, its worst bay: number, boxes, wanted, to dig out for them', [worstBay(b13), bay.length, bay.filter((b) => b.inWay !== null).length, bay.filter((b) => b.inWay).length])
  })

  it('adds the waits per block up to all the time quay cranes waited for boxes', () => {
    const waits = totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).filter((w) => w.blockId !== null)
    expect(total((b) => b.waitS)).toBeCloseTo(waits.reduce((n, w) => n + w.s, 0), 6)
    expectMeasured('minutes of waiting, average block', minutes(averageBlock(data, (b) => b.waitS)))
    // the last two whole hours are the period
    for (const b of data.blocks) expect(b.hourlyWaitS.slice(-2).reduce((n, s) => n + s, 0)).toBeCloseTo(b.waitS, 6)
  })
})

describe('all equipment', () => {
  const quay = collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S)
  const shuttles = collectShuttles(sim.query, sim.config, createShuttleWorkReader().shuttles(sim.eventLog()), NOW_S)
  const data = { nowS: NOW_S, periodS: 7200, quay, shuttles, yard: collectYardCranes(sim.query, sim.config, yardLog, quayLogs, NOW_S) }

  it('says who waits, and what each type spent its time on', () => {
    expectMeasured('quay cranes that wait for a box', waitingCranes(quay).map((c) => c.id).sort())
    const types = equipmentTypes(data)
    expect(types.map((x) => x.machines.length)).toEqual([8, 15, 32])
    expectMeasured('% of time: STS waiting for a box, ASC digging, SHC idle', [['sts', 'box'], ['asc', 'dig'], ['shc', 'idle']].map(([kind, id]) => Math.round(shareOf(types.find((x) => x.kind === kind)!.states, id))))
    expectMeasured('work done by the quay cranes, shuttles and yard cranes', workDone(data).map((w) => w.total))
  })

  it('comes together in the terminal overview', () => {
    const yard = collectYard(sim.query, sim.config, yardLog, quayLogs, ages, NOW_S)
    const book = createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook())
    const o = collectOverview(sim.query, sim.config, data, yard, book, quayLogs)
    expect(overviewLead(data, String)).toContain(`${waitingCranes(quay).length} of 8 quay cranes`)
    expectMeasured('overview, first line', overviewLead(data, String))
    expectMeasured('ships at the quay: boxes done, boxes', o.ships.filter((s) => s.at === 'quay').map((s) => [s.done, s.boxes]))
    expect(o.ships.filter((s) => s.at === 'anchor').map((s) => s.done)).toEqual([0, 0, 0])
    // every box the cranes have moved is on one of the two ships at the quay
    expect(o.ships.reduce((n, s) => n + s.done, 0)).toBe(totalHourly(quay.cranes).reduce((n: number, x) => n + (x ?? 0), 0))
    const sum = (of: (b: (typeof yard.blocks)[number]) => number) => yard.blocks.reduce((n, b) => n + of(b), 0)
    expect([o.yard!.toDig, o.yard!.wanted]).toEqual([sum((b) => b.toDig), sum((b) => b.wanted)])
    expectMeasured('yard, % full', percent(o.yard!.fill))
    expectMeasured('trucks inside, in the queue, minutes a visit', [o.gate!.inside, o.gate!.queue, minutes(o.gate!.visitS!)])
    expect(buildGateBook(book, NOW_S).totals.stages.inside).toBe(o.gate!.inside)
  })
})
