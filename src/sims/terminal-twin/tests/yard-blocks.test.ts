/**
 * The block page's figures (`modules/yardBlocks.ts`) on real runs: boxes, what is in their way and the counts agree with the
 * engine, and nothing the engine did after the time on show counts. The figures of a big terminal: `yard-peak-day.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { boxesInBay, collectYard, startAges, worstBay, type YardBox } from '../modules/yardBlocks'
import { boxClass, boxKey, BOX_COLOURS } from '../modules/yardBoxColours'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'
import type { ScenarioConfig } from '../scenario/types'
import { createCraneWorkReader } from '../worker/craneWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

function start(config: ScenarioConfig, untilS: number) {
  const sim = createSimulation(config)
  const ages = startAges(sim.query)
  sim.runUntil({ time: untilS })
  const [quay, yard] = [createCraneWorkReader(), createYardCraneReader()]
  return { sim, at: (nowS: number) => collectYard(sim.query, sim.config, yard(sim.eventLog()), quay.cranes(sim.eventLog()), ages, nowS) }
}

describe.each(['rehandle-random-yard', 'yard-grouped', 'transshipment-a-to-b', 'empties-load-4-of-16', 'dual-truck-transaction'])('%s', (name) => {
  const NOW_S = 5000

  it('shows the same whether the engine is there or far ahead', () => {
    expect(start(fixtures[name], 12_000).at(NOW_S)).toEqual(start(fixtures[name], NOW_S).at(NOW_S))
  })

  it('has every box of the yard once, on top of another, and counts them right', () => {
    const { sim, at } = start(fixtures[name], NOW_S)
    const data = at(NOW_S)
    const boxes = data.blocks.flatMap((b) => b.boxes)
    const inYard = sim.query.containers().filter((c) => c.custody.kind === 'yardSlot')
    expect(boxes.map((b) => b.id).sort()).toEqual(inYard.map((c) => c.id).sort())
    for (const b of data.blocks) {
      expect(b.boxes.filter((x) => x.inWay !== null)).toHaveLength(b.wanted)
      expect(b.boxes.filter((x) => x.inWay)).toHaveLength(b.toDig)
      for (const x of b.boxes) {
        expect(x.over).toHaveLength(x.inWay ?? 0)
        for (const id of x.over) expect(b.boxes.find((y) => y.id === id)!.tier).toBeGreaterThan(x.tier)
      }
      expect(b.next.length).toBe(Math.min(5, b.toDig))
      expect(b.fill).toBeCloseTo(b.boxes.reduce((n, x) => n + x.span, 0) / (b.bays * b.rows * b.tiers), 9)
      const most = (bay: number) => boxesInBay(b, bay).filter((x) => x.inWay).length
      expect(most(worstBay(b))).toBe(Math.max(...Array.from({ length: b.bays }, (_, i) => most(i + 1))))
    }
  })
})

it('counts trucks and the boxes they bring as the engine logged them', () => {
  const { sim, at } = start(fixtures['dual-truck-transaction'], 12_000)
  const nowS = Math.floor(sim.eventLog().at(-1)!.t)
  const data = at(nowS)
  const served = sim.eventLog().filter((e) => e.type === 'TruckInterchangeDone' && e.t > nowS - data.periodS && e.t <= nowS)
  expect(served.length).toBeGreaterThan(0)
  expect(data.blocks.reduce((n, b) => n + b.trucks, 0)).toBe(served.length)
  for (const b of data.blocks) if (b.trucks > 0) expect(b.truckS).toBeGreaterThan(0)
})

describe('what is in the way', () => {
  function scene(config: ScenarioConfig, nowS: number) {
    const { sim } = start(config, nowS)
    const [quay, yard] = [createCraneWorkReader().cranes(sim.eventLog()), createYardCraneReader()(sim.eventLog())]
    const at = (truckCameAt = yard.truckCameAt) => collectYard(sim.query, sim.config, { ...yard, truckCameAt }, quay, new Map(), nowS).blocks.flatMap((b) => b.boxes.map((x) => ({ ...x, block: b.id })))
    return { sim, at }
  }

  it('leaves out a box that its crane loads before the one below, and only that', () => {
    const { sim, at } = scene(presets['Small automated'](), 3600)
    const boxes = at()
    const packages = sim.query.workPackages().filter((p) => p.kind === 'load')
    const place = (id: string) => {
      const p = packages.find((x) => x.containerIds.includes(id))
      return p && { stsId: p.stsId, seq: p.seq, i: p.containerIds.indexOf(id) }
    }
    let [first, later] = [0, 0]
    for (const x of boxes.filter((b) => b.inWay !== null)) {
      for (const a of boxes.filter((b) => b.block === x.block && b.row === x.row && b.tier > x.tier && b.bay < x.bay + x.span && x.bay < b.bay + b.span)) {
        const [above, below] = [place(a.id), place(x.id)]
        if (!above || !below || above.stsId !== below.stsId) continue
        const leavesFirst = above.seq < below.seq || (above.seq === below.seq && above.i < below.i)
        expect(x.over.includes(a.id)).toBe(!leavesFirst)
        if (leavesFirst) first++
        else later++
      }
    }
    expect(first).toBeGreaterThan(0)
    expect(later).toBeGreaterThan(0)
  })

  it('leaves out a box whose truck has come, from the time it came', () => {
    const NOW_S = 5500 // ship 2 is at the quay, and random stacking buried its boxes under imports
    const { at } = scene(fixtures['rehandle-random-yard'], NOW_S)
    const buried = at().find((b) => b.inWay === 1)!
    const over = (cameS: number) => at(new Map([[buried.over[0], cameS]])).find((b) => b.id === buried.id)!.over
    expect(over(NOW_S - 1200)).toEqual([])
    expect(over(NOW_S + 1)).toEqual(buried.over)
  })
})

describe('the colours', () => {
  const box = (over: Partial<YardBox>): YardBox => ({ id: 'X', bay: 1, row: 1, tier: 1, span: 1, kind: 'import', sinceS: 0, inWay: null, over: [], vesselId: null, leavesBy: 'truck', trainId: null, ...over })

  it('deepens with every box in the way, and has a grey for a box no ship wants', () => {
    expect([null, 0, 1, 3, 7].map((inWay) => boxClass('dig', box({ inWay }), 0))).toEqual(['rest', 'clear', 'dig-1', 'dig-3', 'dig-4'])
  })

  it('steps the time in the yard at 1, 3, 5 and 7 days, the days before the start too', () => {
    expect([0.5, 1, 4, 6, 9].map((d) => boxClass('age', box({ sinceS: -86_400 * d }), 0))).toEqual(['step-1', 'step-2', 'step-3', 'step-4', 'step-5'])
  })

  it('has every colour it can draw in its key', () => {
    for (const by of BOX_COLOURS) {
      const key = boxKey(by, 5).map((k) => k.colour)
      for (const b of [box({}), box({ inWay: 0, tier: 5, kind: 'empty' }), box({ inWay: 9, tier: 3, kind: 'transhipment', sinceS: -1e6 })]) expect(key).toContain(boxClass(by, b, 0))
    }
  })
})
