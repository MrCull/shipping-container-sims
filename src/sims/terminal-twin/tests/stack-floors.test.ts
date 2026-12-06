/**
 * #445: stack floors, the one place that says where each stack starts (floor tier and TT-R07 state) for the arrival
 * discharge fill and every load booking. Seam: `planCargo(config, seed, { stackFloors })` and `extraLoadCell`.
 */
import { describe, expect, it } from 'vitest'
import { extraLoadCell, planCargo } from '../scenario/bayPlan'
import { ScenarioBuilder } from '../scenario/builder'
import type { BookedSlotView } from '../scenario/loadBooking'
import { hullStackFloors, robStackFloors, type StackFloors, type StackFloorsFor } from '../scenario/stackFloors'
import { stackBaseTier, vesselClass } from '../scenario/vesselClasses'
import type { LoadStowage } from '../scenario/types'

const spec = vesselClass('feeder')
const RAISED_BAY = 1

/** Every hold stack of bay 1 starts one tier above the hull floor, already `full` (a 40 ft cell below). */
const raised: StackFloorsFor = (_v, s, own) => (bay, row, deck) =>
  bay === RAISED_BAY && !deck ? { tier: stackBaseTier(s, row, false) + 1, state: 'full' } : own(bay, row, deck)

const scenario = (rule: LoadStowage, sizeMix: Record<'20' | '40', number> = { '20': 1, '40': 1 }) =>
  new ScenarioBuilder('floors', 'stack floors')
    .seed(7)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', { sizeClass: 'feeder', discharge: 60, load: 90, maxSts: 1, sizeMix })
    .vesselPlanning({ loadStowage: rule })
    .shcs(2)
    .block('B01', { x: 20, bays: 40, tiers: 4 })
    .build()

describe('stack floors (#445)', () => {
  it.each(['grouped', 'round-robin'] as const)('the hull floors plan exactly as the default (%s)', (rule) => {
    const config = scenario(rule)
    const hull: StackFloorsFor = (_v, s) => hullStackFloors(s)
    expect(planCargo(config, 7, { stackFloors: hull })).toEqual(planCargo(config, 7))
  })

  it.each(['grouped', 'round-robin'] as const)('a raised floor lifts discharge and load and keeps TT-R07 from a full start (%s)', (rule) => {
    const plan = planCargo(scenario(rule), 7, { stackFloors: raised })
    const inRaised = plan.slots.filter((s) => s.bay === RAISED_BAY && !s.deck)
    for (const s of inRaised) expect(s.tier, s.id).toBeGreaterThanOrEqual(stackBaseTier(spec, s.row, false) + 1)
    const discharge = inRaised.filter((s) => s.purpose === 'discharge')
    const load = inRaised.filter((s) => s.purpose !== 'discharge' || s.loadPurpose)
    expect(discharge.length).toBeGreaterThan(0)
    // the stacks start `full`: no load 20 may go on them (a 20 never sits on a 40)
    const containers = new Map(plan.containers.filter((c) => c.flow === 'load').map((c) => [c.slotId, c]))
    for (const s of load) {
      expect(s.half, s.id).toBeNull()
      const box = containers.get(s.id)
      if (box) expect(box.size).not.toBe('20')
    }
    // with 40s only, the load does use the raised stacks, from their floor up
    const forties = planCargo(scenario(rule, { '20': 0, '40': 1 }), 7, { stackFloors: raised })
    const loads = forties.slots.filter((s) => s.bay === RAISED_BAY && !s.deck && (s.purpose !== 'discharge' || s.loadPurpose))
    expect(loads.length).toBeGreaterThan(0)
    for (const s of loads) expect(s.tier, s.id).toBeGreaterThanOrEqual(stackBaseTier(spec, s.row, false) + 1)
  })

  it('an override is handed the plan\'s own floors: the ROB floors under layered, so it composes with them', () => {
    const config = { ...scenario('tier-first'), arrivalFill: 0.7 }
    let own: StackFloors | null = null
    const plan = planCargo(config, 7, { stackFloors: (_v, _s, floors) => (own = floors) })
    expect(plan.rob.length).toBeGreaterThan(0)
    const rob = robStackFloors(spec, plan.rob)
    for (let bay = 0; bay < spec.bays; bay++)
      for (let row = 0; row < spec.rows; row++) for (const deck of [false, true]) expect(own!(bay, row, deck)).toEqual(rob(bay, row, deck))
    expect(plan).toEqual(planCargo(config, 7))
  })

  it('a late export reads the same floors', () => {
    const floors: StackFloors = raised({} as never, spec, hullStackFloors(spec))
    const slots: BookedSlotView[] = []
    for (let i = 0; i < 60; i++) {
      const cell = extraLoadCell('feeder', slots, '20', [], { floors })
      if (!cell) break
      if (cell.bay === RAISED_BAY) expect(cell.deck, JSON.stringify(cell)).toBe(true)
      slots.push({ ...cell, purpose: 'load' })
    }
    for (let i = 0; i < 60; i++) {
      const cell = extraLoadCell('feeder', slots, '40', [], { floors })
      if (!cell) break
      expect(cell.tier).toBeGreaterThanOrEqual(floors(cell.bay, cell.row, cell.deck).tier)
      slots.push({ ...cell, purpose: 'load' })
    }
    expect(slots.some((s) => s.bay === RAISED_BAY && !s.deck)).toBe(true)
  })
})
