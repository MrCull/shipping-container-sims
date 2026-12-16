/**
 * #429: one load-booking function (`bookLoadCell`) books every load cell, for the bay-plan generator and for a late
 * export. Seam: free cells plus a unit in, cell out.
 */
import { describe, expect, it } from 'vitest'
import { extraLoadCell, planCargo, loadPurposeOf } from '../scenario/bayPlan'
import { bookLoadCell, loadFreeCellsOf, planningFreeCells, type BookedSlotView, type LoadBookingUnit } from '../scenario/loadBooking'
import { ScenarioBuilder } from '../scenario/builder'
import { isStackBase, stackBaseTier, vesselClass } from '../scenario/vesselClasses'

const spec = vesselClass('feeder')
const forty: LoadBookingUnit = { boxes: [{ size: '40', purpose: 'load' }] }

describe('bookLoadCell, round-robin', () => {
  it('books one unit per bay in turn, each at the base of the first hold stack', () => {
    const free = planningFreeCells(spec, [])
    const cells = Array.from({ length: spec.bays }, () => bookLoadCell(free, forty)!)
    expect(cells.map((c) => c.bay)).toEqual([...Array(spec.bays).keys()])
    for (const c of cells) {
      expect(c.deck).toBe(false)
      expect(c.tier).toBe(stackBaseTier(spec, c.row, false))
      expect(c.halves).toEqual([null])
    }
  })

  it('keeps the bay of an empties requirement for its next box (one package)', () => {
    const free = planningFreeCells(spec, [])
    const empty: LoadBookingUnit = { boxes: [{ size: '40', purpose: 'load', emptyReq: 0 }] }
    expect(new Set([bookLoadCell(free, empty)!.bay, bookLoadCell(free, empty)!.bay]).size).toBe(1)
  })

  it('never puts a 20 on a 40 and skips ROB bays', () => {
    const free = planningFreeCells(spec, [0])
    const stacks = new Map<string, string[]>()
    for (let i = 0; i < 200; i++) {
      const unit: LoadBookingUnit = i % 2 ? forty : { boxes: [{ size: '20', purpose: 'load' }, { size: '20', purpose: 'load' }] }
      const c = bookLoadCell(free, unit)
      if (!c) break
      expect(c.bay).not.toBe(0)
      const k = `${c.bay}:${c.row}:${c.deck}`
      stacks.set(k, [...(stacks.get(k) ?? []), unit.boxes[0].size])
    }
    // bookings of a stack come bottom-up, so no 20 may follow a 40
    for (const sizes of stacks.values()) if (sizes.includes('40')) expect(sizes.slice(sizes.indexOf('40'))).not.toContain('20')
  })

  it('completes a lone aft half of the same booking class only', () => {
    const free = planningFreeCells(spec, [])
    const first = bookLoadCell(free, { boxes: [{ size: '20', purpose: 'load' }] })!
    const ts = bookLoadCell(free, { boxes: [{ size: '20', purpose: 'transshipment' }] })!
    expect(ts.bay).not.toBe(first.bay)
    const second = bookLoadCell(free, { boxes: [{ size: '20', purpose: 'load' }] })!
    expect(second).toEqual({ ...first, halves: ['fore'] })
  })
})

describe('lone 20 ft halves never float (#439)', () => {
  it.each(['round-robin', 'grouped'] as const)('late lone 20s on stacks topped by an open transshipment aft half (%s)', (rule) => {
    // every stack starts with a lone transshipment aft half, so a late export lone 20 can only go on top of one; a
    // later lone 20 must not complete that upper aft half, because its fore half would stand on the empty fore below
    const slots: BookedSlotView[] = []
    for (let bay = 0; bay < spec.bays; bay++)
      for (let row = 0; row < spec.rows; row++)
        for (const deck of [false, true]) {
          const tier = stackBaseTier(spec, row, deck)
          if (tier < spec.holdTiers + (deck ? spec.deckTiers : 0)) slots.push({ bay, row, tier, deck, half: 'aft', purpose: 'transshipment' })
        }
    for (let i = 0; i < 40; i++) {
      const cell = extraLoadCell('feeder', slots, '20', [], { rule })
      if (!cell) break
      slots.push({ ...cell, purpose: 'load' })
    }
    const at = new Set(slots.map((s) => `${s.bay}:${s.row}:${s.tier}:${s.half}`))
    for (const s of slots)
      if (s.half !== null && !isStackBase(spec, s.row, s.tier))
        expect(at.has(`${s.bay}:${s.row}:${s.tier - 1}:${s.half}`), `${s.bay}:${s.row}:${s.tier}:${s.half}`).toBe(true)
  })
})

describe('both callers use the one function', () => {
  it('a late export gets the cell bookLoadCell gives over the planned vessel', () => {
    const config = new ScenarioBuilder('lb', 'load booking')
      .seed(4)
      .quay(400, { mooringS: 60, unmooringS: 60 })
      .sts('STS01', { gantryX: 60, groundPositions: 3 })
      .vesselCall('V001', { sizeClass: 'feeder', discharge: 120, load: 61, maxSts: 1, sizeMix: { '20': 1, '40': 1 } })
      .shcs(2)
      .block('B01', { x: 20, bays: 40, tiers: 4 })
      .build()
    const plan = planCargo(config, 4)
    for (const size of ['20', '40'] as const) {
      const viaPlanner = bookLoadCell(loadFreeCellsOf('feeder', plan.slots), { boxes: [{ size, purpose: 'load' }] })!
      const late = extraLoadCell('feeder', plan.slots, size)!
      expect(late).toEqual({ bay: viaPlanner.bay, row: viaPlanner.row, tier: viaPlanner.tier, deck: viaPlanner.deck, half: viaPlanner.halves[0] })
    }
  })

  it('every planned load box has its stored properties drawn, transshipment boxes as TRANSSHIPMENT', () => {
    const config = new ScenarioBuilder('lb2', 'load booking props')
      .seed(4)
      .quay(400, { mooringS: 60, unmooringS: 60 })
      .sts('STS01', { gantryX: 60, groundPositions: 3 })
      .vesselCall('V001', { sizeClass: 'feeder', discharge: 120, load: 40, transshipment: 20, maxSts: 1 })
      .shcs(2)
      .block('B01', { x: 20, bays: 40, tiers: 4 })
      .build()
    const plan = planCargo(config, 4)
    const slots = new Map(plan.slots.map((s) => [s.id, s]))
    const loads = plan.containers.filter((c) => c.flow === 'load')
    expect(loads.length).toBeGreaterThan(0)
    for (const c of loads) {
      const purpose = loadPurposeOf(slots.get(c.slotId)!)
      expect(c.props?.direction).toBe(purpose === 'transshipment' ? 'TRANSSHIPMENT' : 'EXPORT')
    }
  })
})
