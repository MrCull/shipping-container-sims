/**
 * The terminal overview's figures (`modules/infoOverview.ts`): the same as on the pages it leads to, at the time on show.
 * Those pages' own figures have their own tests.
 */
import { describe, expect, it } from 'vitest'
import { buildGateBook, type GateBookData } from '../modules/gateBookings'
import { trucksOut, type OverviewData } from '../modules/infoOverview'
import { overviewLead } from '../modules/infoOverviewText'
import type { YardData } from '../modules/yardBlocks'
import { fixtures } from '../scenario/fixtures'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerRequest } from '../worker/protocol'

async function start(name: keyof typeof fixtures & string, untilS: number) {
  const host = createEngineHost()
  let rid = 0
  const ask = async <T>(req: WorkerRequest): Promise<T> => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    return reply.result as T
  }
  await ask({ op: 'load', config: fixtures[name], seed: fixtures[name].seed ?? 1 })
  await ask({ op: 'advance', to: untilS })
  return { ask, at: (at: number) => ask<OverviewData>({ op: 'query', kind: 'overview', at }) }
}

describe('the terminal overview', () => {
  it('has the figures of the pages it leads to, at the time on show and not the engine\'s', async () => {
    const { ask, at } = await start('landside-morning-peak', 7200)
    const data = await at(3600)
    expect(data).toEqual(await (await start('landside-morning-peak', 3600)).at(3600))
    expect(data.equipment).toEqual(await ask({ op: 'query', kind: 'equipment', at: 3600 }))

    const { blocks } = await ask<YardData>({ op: 'query', kind: 'yard', at: 3600 })
    const boxes = blocks.reduce((n, b) => n + b.wanted, 0)
    expect([data.yard!.wanted, data.yard!.toDig]).toEqual([boxes, blocks.reduce((n, b) => n + b.toDig, 0)])
    expect(data.yard!.fill).toBeGreaterThanOrEqual(Math.min(...blocks.map((b) => b.fill)))
    expect(data.yard!.fill).toBeLessThanOrEqual(Math.max(...blocks.map((b) => b.fill)))

    const { totals } = buildGateBook(await ask<GateBookData>({ op: 'query', kind: 'gateBook' }), 3600)
    expect([data.gate!.queue, data.gate!.inside, data.gate!.visitS]).toEqual([totals.stages.gate, totals.stages.inside, totals.meanTotalS])
    expect(data.gate!.hourlyOut.reduce((n, x) => n + x, 0)).toBe(totals.stages.gone)
  })

  it('counts a ship\'s boxes from none to all, and the ship as here only while it is', async () => {
    const { at } = await start('crane-split-4sts', 100_000)
    const seen = await Promise.all([0, 1500, 3000].map(at))
    const done = seen.map((d) => d.ships.find((s) => s.id === 'V001')?.done ?? 0)
    expect(done).toEqual([...done].sort((a, b) => a - b))
    expect(done[1]).toBeGreaterThan(0)
    const working = seen[1]
    expect(working.ships[0].cranes).toEqual(working.equipment.quay!.cranes.filter((c) => c.vesselId === 'V001').map((c) => c.id))
    for (const d of seen) expect(d.ships.length + d.shipsToCome + d.shipsGone).toBe(fixtures['crane-split-4sts'].vessels.length)
    const end = await at(100_000)
    expect([end.ships, end.shipsGone]).toEqual([[], 1])
    const { boxes } = working.ships[0]
    let last = 0
    for (let t = 1500; t < 100_000; t += 300) {
      const [ship] = (await at(t)).ships
      if (!ship) break
      last = ship.done
    }
    expect(last).toBe(boxes)
  })

  it('has null for the yard, the trucks and the machines a scenario lacks, and does not name them', async () => {
    const data = await (await start('crane-split-4sts', 600)).at(600)
    expect([data.yard, data.gate, data.equipment.shuttles, data.equipment.yard]).toEqual([null, null, null, null])
    expect(overviewLead(data.equipment, String)).toMatch(/^Right now \d of 4 quay cranes are waiting for a box\.$/)
  })

  it('counts a truck in the hour it drove out', () => {
    const out = trucksOut([{ outS: 3600 }, { outS: 3601 }, { outS: 7200 }, { outS: 7201 }, { outS: null }], 7200)
    expect(out.slice(-2)).toEqual([1, 2])
  })
})
