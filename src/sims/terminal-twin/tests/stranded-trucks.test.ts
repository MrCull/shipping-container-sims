/**
 * TT-175: trucks are never stranded at an ASC landside transfer point.
 *
 * A "stranded" truck stands at its stall with its box on the chassis while no ASC of the block works and no job of the
 * block can start (the invariant `landside.stranded-truck`). Before #175 the cause was a stacking job whose
 * yardAllocation said "full" (never asked again) and drop-only trucks sent to a stall in a block with no room.
 */
import { describe, expect, it } from 'vitest'
import { blockSpecs, createSimulation, defaultHandlers, parseYardSlotId, stackIndex, type Simulation } from '../engine'
import { ScenarioBuilder } from '../scenario/builder'
import type { ScenarioConfig } from '../scenario/types'

const STRANDED = 'landside.stranded-truck'

type Transaction = 'dropEmpty' | 'pickImport' | 'dropExport' | 'dual'

/** A feeder unloads 4 import boxes into a yard of the given blocks, with scripted trucks (one every 20 s from 3000 s by default). */
function terminal(blocks: { id: string; x: number; bays: number; tiers: number }[], transactions: Transaction[], gapS = 20): ScenarioConfig {
  const builder = new ScenarioBuilder('stranded-trucks', 'Small block, drop-only trucks')
    .hatch({ enabled: false })
    .seed(8)
    .moveVariation(10)
    .driverVariability(10)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', { name: 'Import Star', sizeClass: 'feeder', discharge: 4, maxSts: 1, sizeMix: { '20': 1 } })
    .shcs(2)
  for (const b of blocks) builder.block(b.id, { x: b.x, bays: b.bays, tiers: b.tiers, transferStalls: 2 })
  return builder
    .landside({
      hourlyProfile: Array.from({ length: 24 }, () => 0),
      importDwell: { kind: 'fixed', s: 300 },
      exportWindow: { minBeforeEtaS: 3600, maxBeforeEtaS: 36000 },
      gate: { inLanes: 2, outLanes: 2, inProcessingS: 30, outProcessingS: 20 },
      scripted: transactions.map((transaction, i) => ({ atS: 3000 + i * gapS, transaction })),
    })
    .endWhen({ simDurationS: 9000 })
    .build()
}

/** A small block (2 bays of 8 rows and 1 tier: 16 cells) with 14 drop-only trucks. */
const smallBlockDrops = () =>
  terminal([{ id: 'B01', x: 20, bays: 2, tiers: 1 }], Array.from({ length: 14 }, () => 'dropEmpty' as const))

const strandedViolations = (sim: Simulation) => sim.invariantReport().violations.filter((v) => v.invariant === STRANDED)

describe('drop-only trucks on a small block', () => {
  it('never stay stranded at a stall: the run ends with no stranded-truck violation', () => {
    const sim = createSimulation(smallBlockDrops())
    expect(sim.runUntil().reason).toBe('ended')
    expect(sim.firstError).toBeNull()
    expect(strandedViolations(sim)).toEqual([])
  })

  it('sends a drop to a stall only in a block that has room (the stall choice respects block room)', () => {
    // block B01 (8 cells) fills up; the second block takes the rest, so B01 never gets more drops than it has cells
    const cfg = terminal(
      [
        { id: 'B01', x: 20, bays: 2, tiers: 1 },
        { id: 'B02', x: 60, bays: 4, tiers: 2 },
      ],
      Array.from({ length: 14 }, () => 'dropEmpty' as const),
    )
    const sim = createSimulation(cfg)
    expect(sim.runUntil().reason).toBe('ended')
    expect(strandedViolations(sim)).toEqual([])
    const assigned = sim.eventLog().filter((e) => e.type === 'TruckStallAssigned')
    const inFullBlock = assigned.filter((e) => e.type === 'TruckStallAssigned' && e.payload.blockId === 'B01')
    expect(inFullBlock.length).toBeLessThanOrEqual(8)
    expect(assigned.some((e) => e.type === 'TruckStallAssigned' && e.payload.blockId === 'B02')).toBe(true)
  })
})

describe('a "full" stacking job is retried when room appears in its block', () => {
  it('a refused drop is stacked after a pick frees a cell, and its truck leaves', () => {
    // the TOS refuses the first truck drop ("full"); a pick truck later takes a box out of the block, which frees room
    let refused = false
    const sim = createSimulation(
      terminal([{ id: 'B01', x: 20, bays: 2, tiers: 1 }], ['dropEmpty', 'pickImport']),
      {
        yardAllocation: (msg, query) => {
          if (!refused && msg.payload.stallId !== undefined) {
            refused = true
            return { slotId: null }
          }
          return defaultHandlers.yardAllocation(msg, query)
        },
      },
    )
    expect(sim.runUntil().reason).toBe('ended')
    expect(refused).toBe(true)
    expect(sim.kpiReport().yard!.allocationFailures).toBeGreaterThan(0)
    expect(strandedViolations(sim)).toEqual([])
    const arrived = sim.eventLog().filter((e) => e.type === 'TruckArrived').length
    const departed = sim.eventLog().filter((e) => e.type === 'TruckDeparted').length
    expect(departed).toBe(arrived)
  })
})

describe('the invariant catches a truck that stays stranded', () => {
  it('a truck whose drop is refused with no room ever freeing up is reported', () => {
    // every truck drop is refused and no pick ever frees room: the first truck stands at its stall for good
    const sim = createSimulation(
      terminal([{ id: 'B01', x: 20, bays: 2, tiers: 1 }], ['dropEmpty', 'dropEmpty']),
      {
        yardAllocation: (msg, query) => (msg.payload.stallId !== undefined ? { slotId: null } : defaultHandlers.yardAllocation(msg, query)),
      },
    )
    sim.runUntil()
    const violations = strandedViolations(sim)
    expect(violations.length).toBeGreaterThan(0)
    expect(violations[0].message).toMatch(/has waited .* s at stall B01-TS\d .*no job that can start/)
  })
})

describe('a drop that meets "full" at its stall goes to another block (TT-184, 0.42.0)', () => {
  it('sends the truck to a stall of a block that takes the box; nothing is stranded', () => {
    // the TOS refuses every truck drop in the block of the first truck (the block filled between the offer and the arrival)
    let refusedBlock: string | null = null
    const sim = createSimulation(
      terminal(
        [
          { id: 'B01', x: 20, bays: 2, tiers: 2 },
          { id: 'B02', x: 60, bays: 2, tiers: 2 },
        ],
        ['dropEmpty'],
      ),
      {
        yardAllocation: (msg, query) => {
          if (msg.payload.stallId === undefined) return defaultHandlers.yardAllocation(msg, query)
          refusedBlock ??= msg.payload.blockId
          return msg.payload.blockId === refusedBlock ? { slotId: null } : defaultHandlers.yardAllocation(msg, query)
        },
      },
    )
    expect(sim.runUntil().reason).toBe('ended')
    expect(sim.firstError).toBeNull()
    expect(strandedViolations(sim)).toEqual([])
    expect(sim.invariantReport().violations).toEqual([])
    const assigned = sim.eventLog().flatMap((e) => (e.type === 'TruckStallAssigned' ? [e.payload.blockId] : []))
    expect(assigned).toHaveLength(2)
    expect(assigned[1]).not.toBe(assigned[0])
    expect(sim.eventLog().filter((e) => e.type === 'TruckDeparted')).toHaveLength(1)
  })

  it('keeps the truck at its stall when no other block takes the box (the single-block case stays as before)', () => {
    const sim = createSimulation(terminal([{ id: 'B01', x: 20, bays: 2, tiers: 1 }], ['dropEmpty']), {
      yardAllocation: (msg, query) => (msg.payload.stallId !== undefined ? { slotId: null } : defaultHandlers.yardAllocation(msg, query)),
    })
    sim.runUntil()
    expect(sim.eventLog().filter((e) => e.type === 'TruckStallAssigned')).toHaveLength(1)
  })
})

describe('a truck that brings a box and collects one, at a block whose only room is its yard reserve (#615)', () => {
  /** One tier of 32 places, half of them kept free for reshuffles, the other half full of imports. */
  const fullButForReserve = (): ScenarioConfig =>
    new ScenarioBuilder('dual-at-full-block', 'Dual transaction, block full but for its reserve')
      .hatch({ enabled: false })
      .seed(8)
      .quay(400, { mooringS: 60, unmooringS: 60 })
      .sts('STS01', { gantryX: 60, groundPositions: 3 })
      .vesselCall('V001', { name: 'Idle', sizeClass: 'feeder', discharge: 0, load: 0, maxSts: 1 })
      .shcs(2)
      .block('B01', { x: 20, bays: 4, tiers: 1, transferStalls: 2 })
      .yardReserve(0.5)
      .yardStart({ mode: 'prefilled', targetPct: 100, mix: { import: 100, export: 0, transshipment: 0 } })
      .landside({
        hourlyProfile: Array.from({ length: 24 }, () => 0),
        importDwell: { kind: 'fixed', s: 60 },
        exportWindow: { minBeforeEtaS: 3600, maxBeforeEtaS: 36000 },
        exportsForLaterCalls: true,
        gate: { inLanes: 2, outLanes: 2, inProcessingS: 30, outProcessingS: 20 },
        scripted: [{ atS: 600, transaction: 'dual' }],
      })
      .endWhen({ simDurationS: 6000 })
      .build()

  it('drops its box in the reserve, gets the other one and leaves', () => {
    const config = fullButForReserve()
    const sim = createSimulation(config)
    const reserved = blockSpecs(config)[0].reserved
    expect(sim.query.yardSlots('B01').reduce((n, s) => n + s.span, 0)).toBe(reserved.filter((r) => !r).length) // no other room
    expect(sim.runUntil().reason).toBe('ended')
    expect(sim.firstError).toBeNull()
    const stacked = sim.eventLog().flatMap((e) => (e.type === 'AscStacked' ? [parseYardSlotId(e.payload.yardSlotId)] : []))
    expect(stacked.map((c) => reserved[stackIndex(blockSpecs(config)[0], c.bay, c.row)])).toEqual([true])
    expect(sim.kpiReport().landside).toMatchObject({ trucksOut: 1, boxesDropped: 1, boxesPicked: 1 })
  })
})
