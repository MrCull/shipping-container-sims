/**
 * How the weight sits (#512 part C, `modules/bayWeight.ts`): the three stows of a call, the balance, the boxes on much
 * lighter ones, and that the weights drawn in the cells add up to the stack totals under them.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { bayOrder, buildBayView, type BayBox, type BayPlan, type BayViewData } from '../modules/bayView'
import { collectBayViewData } from '../modules/bayViewData'
import { balanceOf, buildBayWeight, heavyOnLight, shadeOf, stowOf, type StowedBox } from '../modules/bayWeight'
import type { VesselSlotState } from '../engine'
import { presets, TTI_PRESET_NAME } from '../terminals/presets'

const box = (id: string, grossKg: number, custody: BayBox['custody'] = 'vesselSlot'): BayBox => ({ id, size: '40', line: 'MSC', full: true, custody, grossKg })
const slot = (id: string, row: number, tier: number, over: Partial<VesselSlotState> = {}): VesselSlotState =>
  ({ id, vesselId: 'V001', bay: 1, row, tier, half: null, purpose: 'load', containerId: null, ...over }) as VesselSlotState
const at = (slotId: string, row: number, tier: number, grossKg: number, half: StowedBox['half'] = null, bay = 1): StowedBox => ({ slotId, bay, row, tier, half, grossKg, rob: false })

/** One ROB box, one box to discharge, one booked load, one cell shared by both and one waiting for an empty (a feeder: 8 rows, 4 hold tiers). */
const arrivalD = box('D', 10_000)
const arrivalX = box('X-in', 12_000)
const loadL = box('L', 20_000, 'yardSlot')
const loadX = box('X-out', 25_000, 'yardSlot')
function call(over: { d?: BayBox; x?: BayBox; l?: BayBox; xOut?: BayBox } = {}): BayViewData {
  const x = { slot: slot('x', 5, 1, { purpose: 'discharge', loadPurpose: 'load' }), arrival: over.x ?? arrivalX, load: over.xOut ?? loadX }
  return {
    vesselId: 'V001',
    sizeClass: 'feeder',
    status: 'berthed',
    slots: [
      slot('d', 2, 1, { purpose: 'discharge', containerId: 'D' }),
      slot('l', 3, 4, { plannedContainerId: 'L' }),
      x.slot,
      slot('e', 6, 4, { emptyReq: { index: 0, size: '40', line: 'MSC', isoType: '42G1' } }),
    ],
    boxes: { d: over.d ?? arrivalD, l: over.l ?? loadL, x: x.arrival },
    shared: { x },
    packages: [],
    robBoxes: [{ slotId: 'r', vesselId: 'V001', bay: 1, row: 2, tier: 0, deck: false, half: null, size: '40', isoType: '42G1', pod: 'NLRTM', line: 'MSC', weightClass: 'MEDIUM', grossKg: 15_000, full: true }],
  }
}
const weights = (data: BayViewData, stow: Parameters<typeof stowOf>[1]) => Object.fromEntries(stowOf(data, stow).map((b) => [b.slotId, b.grossKg]))

describe('the stows of a call', () => {
  it('sails: what stays aboard and every booked load, an empty not chosen yet as the tare of its size', () => {
    expect(weights(call(), 'sails')).toEqual({ r: 15_000, l: 20_000, x: 25_000, e: 3_750 })
  })

  it('arrived: what stays aboard and every box she brought, also once it has left', () => {
    expect(weights(call({ d: { ...arrivalD, custody: 'yardSlot' } }), 'arrived')).toEqual({ r: 15_000, d: 10_000, x: 12_000 })
  })

  it('now: only the boxes in her cells, not one on a spreader', () => {
    expect(weights(call(), 'now')).toEqual({ r: 15_000, d: 10_000, x: 12_000 })
    const mid = call({ d: { ...arrivalD, custody: 'sts' }, x: { ...arrivalX, custody: 'yardSlot' }, xOut: { ...loadX, custody: 'vesselSlot' }, l: { ...loadL, custody: 'sts' } })
    expect(weights(mid, 'now')).toEqual({ r: 15_000, x: 25_000 })
  })
})

describe('balance', () => {
  it('row 0 is the quay side; the middle row of an odd beam counts for neither side', () => {
    expect(balanceOf([at('a', 0, 0, 5), at('b', 2, 0, 7), at('c', 4, 0, 11)], 5)).toEqual({ totalKg: 23, quayKg: 5, waterKg: 11 })
  })

  it('an even beam has no middle row', () => {
    expect(balanceOf([at('a', 3, 0, 5), at('b', 4, 0, 7)], 8)).toEqual({ totalKg: 12, quayKg: 5, waterKg: 7 })
  })
})

describe('heavy on light', () => {
  const marked = (...boxes: StowedBox[]) => [...heavyOnLight(boxes, 4).keys()]

  it('marks a box on one more than 10 t lighter, not one exactly 10 t lighter', () => {
    expect(marked(at('low', 0, 0, 5_000), at('top', 0, 1, 15_001))).toEqual(['top'])
    expect(marked(at('low', 0, 0, 5_000), at('top', 0, 1, 15_000))).toEqual([])
  })

  it('looks at the box directly below only: same bay and row, next tier, overlapping half', () => {
    expect(marked(at('low', 0, 0, 2_000), at('mid', 0, 1, 11_000), at('top', 0, 2, 20_000))).toEqual([])
    expect(marked(at('low', 0, 0, 2_000), at('beside', 1, 1, 30_000), at('other', 0, 1, 30_000, null, 2))).toEqual([])
    expect(marked(at('aft', 0, 0, 2_000, 'aft'), at('fore', 0, 1, 30_000, 'fore'))).toEqual([])
    expect(marked(at('aft', 0, 0, 2_000, 'aft'), at('fore', 0, 0, 25_000, 'fore'), at('forty', 0, 1, 30_000))).toEqual(['forty'])
  })

  it('names the weight of the lightest box under it', () => {
    expect([...heavyOnLight([at('aft', 0, 0, 4_000, 'aft'), at('fore', 0, 0, 2_000, 'fore'), at('forty', 0, 1, 30_000)], 4)]).toEqual([['forty', 2_000]])
  })

  it('a box on the hatch cover does not stand on the box under it', () => {
    expect(marked(at('hold', 0, 3, 2_000), at('deck', 0, 4, 30_000))).toEqual([])
  })
})

it('the shade runs from light to dark and stops at its ends', () => {
  expect([0, 2_000, 17_000, 32_000, 40_000].map(shadeOf)).toEqual([0, 0, 0.5, 1, 1])
})

describe('the last ship of the TTI baseline (CMA CGM Andalucia)', () => {
  const config = presets[TTI_PRESET_NAME]()
  const data = collectBayViewData(createSimulation(config, {}).query, 'V004', config)
  const bay04 = 8

  it('bay 04 and the ship when she sails (measured again when the lines changed, #561)', () => {
    const w = buildBayWeight(data, bay04, 'load')
    const t = (kg: number) => Math.round(kg / 1000)
    expect([w.bay.totalKg, w.bay.quayKg, w.bay.waterKg].map(t)).toEqual([1085, 529, 557])
    expect([w.heavyInBay.all, w.heavyOnShip.all, w.marked.size]).toEqual([5, 62, 5])
    // those loaded here are the part that does not rest on the made-up weights of the boxes staying aboard
    const loads = new Set(stowOf(data, 'sails').filter((b) => !b.rob).map((b) => b.slotId))
    expect(w.heavyInBay.loadedHere).toBe([...w.marked.keys()].filter((id) => loads.has(id)).length)
  })

  it('names the bay with the most boxes on much lighter ones', () => {
    const counts = bayOrder(data.sizeClass).map((bay) => ({ bay, count: buildBayWeight(data, bay, 'load').heavyInBay.all }))
    const { worst, heavyOnShip } = buildBayWeight(data, bay04, 'load')
    expect(worst).toEqual(counts.find((c) => c.count === Math.max(...counts.map((x) => x.count))))
    expect(counts.reduce((n, c) => n + c.count, 0)).toBe(heavyOnShip.all)
  })

  it.each<BayPlan>(['discharge', 'load'])('%s plan: the weights in the drawn cells add up to the stack totals, in every bay', (plan) => {
    for (const bay of bayOrder(data.sizeClass)) {
      const w = buildBayWeight(data, bay, plan)
      const drawn = new Array<number>(w.stacksKg.length).fill(0)
      for (const s of buildBayView(data, bay, { colourMode: 'weight', plan }).sections)
        for (const tier of s.tiers) for (const p of tier.positions) for (const c of p.cells) if (c.status !== 'empty') drawn[p.row] += w.slotKg.get(c.slotId) ?? 0
      expect(drawn).toEqual(w.stacksKg)
    }
  })
})
