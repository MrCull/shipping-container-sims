/**
 * The yard pages' figures on the peak day at 8 hours, against the ones measured for #513 (seed 99, engine 0.84.0). In a file
 * of its own because the run takes about a minute. The boxes to dig out
 * were measured again when they began to follow the cranes' work order (378 before), and every figure when the TTI scenarios
 * got their own shipping lines (#561: imports and empties stack by line, so the run is another one). A change of `ENGINE_VERSION` may move them: measure again and say so.
 */
import { describe, expect, it } from 'vitest'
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
import { presets } from '../scenario/presets'
import { createCraneWorkReader } from '../worker/craneWork'
import { createShuttleWorkReader } from '../worker/shuttleWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

const NOW_S = 28_800
const sim = createSimulation(presets['TTI Algeciras, peak day']())
const ages = startAges(sim.query)
sim.runUntil({ time: NOW_S })
const quayLogs = createCraneWorkReader().cranes(sim.eventLog())
const yardLog = createYardCraneReader()(sim.eventLog())

describe('the yard cranes', () => {
  const data = collectYardCranes(sim.query, sim.config, yardLog, quayLogs, NOW_S)

  it('has each crane working one end of its block, and both digging', () => {
    expect(data.cranes).toHaveLength(32)
    for (const c of data.cranes) {
      expect(YARD_ACTIVITIES.reduce((n, a) => n + c.split[a], 0)).toBeCloseTo(7200, 6)
      expect(c.end === 'wstp' ? c.split.truck : c.split.ship).toBe(0)
    }
    const [wstp, lstp] = [averageYardCrane(data, 'wstp')!, averageYardCrane(data, 'lstp')!]
    expect([wstp.count, lstp.count]).toEqual([16, 16])
    expect([wstp, lstp].map((a) => Math.round(a.split.dig / 60))).toEqual([30, 9])
  })

  it('counts the digging lifts', () => {
    expect(data.digLifts).toBe(1311)
    expect(totalYardHourly(data.cranes, 'hourlyDigs').at(-1)).toBe(162)
    const [most] = sortYardCranes(data.cranes, 'digging')
    expect([most.id, Math.round(most.split.dig / 60)]).toEqual(['B02-ASC1', 48])
  })

  it('charges quay crane waits to the blocks as the quay crane pages do', () => {
    const waits = new Map(totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).map((w) => [w.blockId, w.s]))
    for (const b of data.blocks) expect(b.waitS).toBeCloseTo(waits.get(b.id) ?? 0, 6)
    expect(['B12', 'B02', 'B08'].map((id) => Math.round(data.blocks.find((b) => b.id === id)!.waitS / 60))).toEqual([19, 38, 6])
  })
})

describe('the yard blocks', () => {
  const data = collectYard(sim.query, sim.config, yardLog, quayLogs, ages, NOW_S)
  const total = (of: (b: (typeof data.blocks)[number]) => number) => data.blocks.reduce((n, b) => n + of(b), 0)

  it('counts the boxes, and the wanted ones that need digging out', () => {
    expect(data.blocks).toHaveLength(16)
    expect([total((b) => b.boxes.length), total((b) => b.wanted), total((b) => b.toDig), total((b) => b.lifts)]).toEqual([11_354, 1492, 666, 721])
    expect(data.toCome).toBe(1773)
    expect(Math.round(100 * ownKind(data.blocks)!)).toBe(92)
  })

  it('has the figures of B13, and opens it on the bay with most to dig out', () => {
    const b13 = data.blocks.find((b) => b.id === 'B13')!
    expect([b13.boxes.length, Math.round(100 * b13.fill), b13.toDig, b13.wanted, Math.round(100 * ownKind([b13])!)]).toEqual([685, 67, 37, 92, 98])
    const bay = boxesInBay(b13, worstBay(b13))
    expect([worstBay(b13), bay.length, bay.filter((b) => b.inWay !== null).length, bay.filter((b) => b.inWay).length]).toEqual([4, 33, 30, 14])
  })

  it('adds the waits per block up to all the time quay cranes waited for boxes', () => {
    const waits = totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).filter((w) => w.blockId !== null)
    expect(total((b) => b.waitS)).toBeCloseTo(waits.reduce((n, w) => n + w.s, 0), 6)
    expect(Math.round(averageBlock(data, (b) => b.waitS) / 60)).toBe(18)
    // the last two whole hours are the period
    for (const b of data.blocks) expect(b.hourlyWaitS.slice(-2).reduce((n, s) => n + s, 0)).toBeCloseTo(b.waitS, 6)
  })
})

describe('all equipment', () => {
  const quay = collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S)
  const shuttles = collectShuttles(sim.query, sim.config, createShuttleWorkReader().shuttles(sim.eventLog()), NOW_S)
  const data = { nowS: NOW_S, periodS: 7200, quay, shuttles, yard: collectYardCranes(sim.query, sim.config, yardLog, quayLogs, NOW_S) }

  it('says who waits, and what each type spent its time on', () => {
    expect(waitingCranes(quay).map((c) => c.id).sort()).toEqual(['STS101', 'STS103', 'STS105', 'STS106', 'STS108'])
    const types = equipmentTypes(data)
    expect(types.map((x) => x.machines.length)).toEqual([8, 23, 32])
    expect([['sts', 'box'], ['asc', 'dig'], ['shc', 'idle']].map(([kind, id]) => Math.round(shareOf(types.find((x) => x.kind === kind)!.states, id)))).toEqual([29, 17, 76])
    expect(workDone(data).map((w) => w.total)).toEqual([160, 159, 480])
  })

  it('comes together in the terminal overview', () => {
    const yard = collectYard(sim.query, sim.config, yardLog, quayLogs, ages, NOW_S)
    const book = createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook())
    const o = collectOverview(sim.query, sim.config, data, yard, book, quayLogs)
    expect(overviewLead(data, String)).toBe('Right now 5 of 8 quay cranes are waiting for a box, 15 of 23 shuttles have no job and 2 of 32 yard cranes are digging boxes out.')
    expect(o.ships.filter((s) => s.at === 'quay').map((s) => [s.done, s.boxes])).toEqual([[368, 541], [783, 3901]])
    expect(o.ships.filter((s) => s.at === 'anchor').map((s) => s.done)).toEqual([0, 0, 0])
    // every box the cranes have moved is on one of the two ships at the quay
    expect(o.ships.reduce((n, s) => n + s.done, 0)).toBe(totalHourly(quay.cranes).reduce((n: number, x) => n + (x ?? 0), 0))
    expect([Math.round(100 * o.yard!.fill), o.yard!.toDig, o.yard!.wanted]).toEqual([67, 666, 1492])
    expect([o.gate!.inside, o.gate!.queue, Math.round(o.gate!.visitS! / 60)]).toEqual([21, 10, 17])
    expect(buildGateBook(book, NOW_S).totals.stages.inside).toBe(21)
  })
})
