/**
 * The yard pages' figures on the peak day at 8 hours, against the ones measured for #513 (seed 99, engine 0.84.0). In a file
 * of its own because the run takes about a minute. A change of `ENGINE_VERSION` may move them: measure again and say so.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { collectQuayCranes, totalWaitBlocks } from '../modules/quayCranes'
import { averageYardCrane, collectYardCranes, sortYardCranes, totalYardHourly, YARD_ACTIVITIES } from '../modules/yardCranes'
import { presets } from '../scenario/presets'
import { createCraneWorkReader } from '../worker/craneWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

const NOW_S = 28_800
const sim = createSimulation(presets['TTI Algeciras, peak day']())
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
    expect([wstp, lstp].map((a) => Math.round(a.split.dig / 60))).toEqual([31, 13])
  })

  it('counts the digging lifts', () => {
    expect(data.digLifts).toBe(1363)
    expect(totalYardHourly(data.cranes, 'hourlyDigs').at(-1)).toBe(213)
    const [most] = sortYardCranes(data.cranes, 'digging')
    expect([most.id, Math.round(most.split.dig / 60)]).toEqual(['B05-ASC1', 56])
  })

  it('charges quay crane waits to the blocks as the quay crane pages do', () => {
    const waits = new Map(totalWaitBlocks(collectQuayCranes(sim.query, sim.config, quayLogs, NOW_S).cranes).map((w) => [w.blockId, w.s]))
    for (const b of data.blocks) expect(b.waitS).toBeCloseTo(waits.get(b.id) ?? 0, 6)
    expect(['B12', 'B02', 'B08'].map((id) => Math.round(data.blocks.find((b) => b.id === id)!.waitS / 60))).toEqual([84, 50, 45])
  })
})
