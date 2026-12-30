/**
 * The yard pages' figures on the peak day at 8 hours, as measured for #513 (seed 99); last measured again with engine 0.89.0
 * (blocks 31 m apart, cranes that work around their neighbours, #563). In a file of its own because the run takes about a minute. A change of `ENGINE_VERSION` may move them: measure again and say so.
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
import { DEFAULT_ASC_KINEMATICS } from '../scenario/builder'
import { presets } from '../scenario/presets'
import { createCraneWorkReader } from '../worker/craneWork'
import { createShuttleWorkReader } from '../worker/shuttleWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

const NOW_S = 28_800
// the figures were measured with the default yard crane hoist, slower than the preset's (#571): with cranes still waiting for
// boxes at 8 hours, the waits these pages show have something to count
const peakDay = presets['TTI Algeciras, peak day']()
peakDay.kinematics.asc = DEFAULT_ASC_KINEMATICS
const sim = createSimulation(peakDay)
const ages = startAges(sim.query)
sim.runUntil({ time: NOW_S })
const quayLogs = createCraneWorkReader().cranes(sim.eventLog())
const yardLog = createYardCraneReader()(sim.eventLog())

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
    expect([wstp, lstp].map((a) => Math.round(a.split.dig / 60))).toEqual([29, 11])
  })

  it('counts the digging lifts', () => {
    expect(data.digLifts).toBe(1343)
    expect(totalYardHourly(data.cranes, 'hourlyDigs').at(-1)).toBe(198)
    const [most] = sortYardCranes(data.cranes, 'digging')
    expect([most.id, Math.round(most.split.dig / 60)]).toEqual(['B01-ASC1', 62])
  })

  it('charges quay crane waits to the blocks as the quay crane pages do', () => {
    const waits = new Map(totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).map((w) => [w.blockId, w.s]))
    for (const b of data.blocks) expect(b.waitS).toBeCloseTo(waits.get(b.id) ?? 0, 6)
    expect(['B12', 'B02', 'B08'].map((id) => Math.round(data.blocks.find((b) => b.id === id)!.waitS / 60))).toEqual([27, 2, 0])
  })
})

describe('the yard blocks', () => {
  const data = collectYard(sim.query, sim.config, yardLog, quayLogs, ages, NOW_S)
  const total = (of: (b: (typeof data.blocks)[number]) => number) => data.blocks.reduce((n, b) => n + of(b), 0)

  it('counts the boxes, and the wanted ones that need digging out', () => {
    expect(data.blocks).toHaveLength(16)
    expect([total((b) => b.boxes.length), total((b) => b.wanted), total((b) => b.toDig), total((b) => b.lifts)]).toEqual([11_382, 1449, 655, 698])
    expect(data.toCome).toBe(1701)
    expect(Math.round(100 * ownKind(data.blocks)!)).toBe(92)
  })

  it('has the figures of B13, and opens it on the bay with most to dig out', () => {
    const b13 = data.blocks.find((b) => b.id === 'B13')!
    expect([b13.boxes.length, Math.round(100 * b13.fill), b13.toDig, b13.wanted, Math.round(100 * ownKind([b13])!)]).toEqual([677, 67, 37, 85, 98])
    const bay = boxesInBay(b13, worstBay(b13))
    expect([worstBay(b13), bay.length, bay.filter((b) => b.inWay !== null).length, bay.filter((b) => b.inWay).length]).toEqual([4, 33, 30, 14])
  })

  it('adds the waits per block up to all the time quay cranes waited for boxes', () => {
    const waits = totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).filter((w) => w.blockId !== null)
    expect(total((b) => b.waitS)).toBeCloseTo(waits.reduce((n, w) => n + w.s, 0), 6)
    expect(Math.round(averageBlock(data, (b) => b.waitS) / 60)).toBe(23)
    // the last two whole hours are the period
    for (const b of data.blocks) expect(b.hourlyWaitS.slice(-2).reduce((n, s) => n + s, 0)).toBeCloseTo(b.waitS, 6)
  })
})

describe('all equipment', () => {
  const quay = collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S)
  const shuttles = collectShuttles(sim.query, sim.config, createShuttleWorkReader().shuttles(sim.eventLog()), NOW_S)
  const data = { nowS: NOW_S, periodS: 7200, quay, shuttles, yard: collectYardCranes(sim.query, sim.config, yardLog, quayLogs, NOW_S) }

  it('says who waits, and what each type spent its time on', () => {
    expect(waitingCranes(quay).map((c) => c.id).sort()).toEqual(['STS101', 'STS102', 'STS105', 'STS108'])
    const types = equipmentTypes(data)
    expect(types.map((x) => x.machines.length)).toEqual([8, 23, 32])
    expect([['sts', 'box'], ['asc', 'dig'], ['shc', 'idle']].map(([kind, id]) => Math.round(shareOf(types.find((x) => x.kind === kind)!.states, id)))).toEqual([39, 17, 68])
    expect(workDone(data).map((w) => w.total)).toEqual([161, 163, 517])
  })

  it('comes together in the terminal overview', () => {
    const yard = collectYard(sim.query, sim.config, yardLog, quayLogs, ages, NOW_S)
    const book = createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook())
    const o = collectOverview(sim.query, sim.config, data, yard, book, quayLogs)
    expect(overviewLead(data, String)).toBe('Right now 4 of 8 quay cranes are waiting for a box, 13 of 23 shuttles have no job and 7 of 32 yard cranes are digging boxes out.')
    expect(o.ships.filter((s) => s.at === 'quay').map((s) => [s.done, s.boxes])).toEqual([[446, 541], [822, 3901]])
    expect(o.ships.filter((s) => s.at === 'anchor').map((s) => s.done)).toEqual([0, 0, 0])
    // every box the cranes have moved is on one of the two ships at the quay
    expect(o.ships.reduce((n, s) => n + s.done, 0)).toBe(totalHourly(quay.cranes).reduce((n: number, x) => n + (x ?? 0), 0))
    expect([Math.round(100 * o.yard!.fill), o.yard!.toDig, o.yard!.wanted]).toEqual([67, 655, 1449])
    expect([o.gate!.inside, o.gate!.queue, Math.round(o.gate!.visitS! / 60)]).toEqual([24, 10, 16])
    expect(buildGateBook(book, NOW_S).totals.stages.inside).toBe(24)
  })
})
