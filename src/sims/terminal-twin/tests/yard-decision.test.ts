/** What a yard decision could choose from (#645), worked out from the captured request. */
import { describe, expect, it } from 'vitest'
import { createSimulation, type EventOf, type YardAllocationRequest } from '../engine'
import { yardDecisionOf } from '../modules/yardDecision'
import { fixtures } from '../scenario/fixtures'

/** One block of 4 bays and 1 row, 3 high. */
const request = (more: Partial<YardAllocationRequest>): YardAllocationRequest => ({
  blockId: 'B01', bays: 4, rows: 1, tiers: 3, size: '40', blockX: 0, firstBayZ: 50, wtpX: 0, wtpZ: 30,
  heights: [0, 0, 0, 0], topVessels: [null, null, null, null], stackSpans: [0, 0, 0, 0],
  containerId: 'BOX', full: true, line: 'L', vesselId: 'V1', wtpPadId: 'P1', random: 0.5, ...more,
})
const resolved = (slotId: string | null) => ({ payload: { decisionPoint: 'yardAllocation', reply: { slotId } } }) as unknown as EventOf<'DecisionResolved'>

describe('yardDecisionOf', () => {
  it('counts a 40 ft place once over its two bays, and only over stacks of one height and length', () => {
    expect(yardDecisionOf(request({}), null).positions).toBe(3) // bays 1+2, 2+3, 3+4: they overlap
    expect(yardDecisionOf(request({ heights: [1, 0, 1, 1], stackSpans: [1, 0, 2, 2] }), null).positions).toBe(1) // on the 40 ft pair
  })

  it('gives a reefer only the rows with plugs', () => {
    const reefer = request({ size: '20', rows: 2, bays: 2, reefer: true, poweredRows: [2] })
    expect(yardDecisionOf(reefer, null).positions).toBe(2)
    expect(yardDecisionOf({ ...reefer, reefer: undefined }, null).positions).toBe(4)
  })

  it('tells no legal place from a strategy that declined one', () => {
    const full = request({ heights: [3, 3, 3, 3], stackSpans: [1, 1, 1, 1] })
    expect(yardDecisionOf(full, resolved(null))).toMatchObject({ positions: 0, outcome: 'none-legal' })
    expect(yardDecisionOf(request({}), resolved(null))).toMatchObject({ positions: 3, outcome: 'declined' })
    expect(yardDecisionOf(request({}), resolved('B01:01-1-1')).outcome).toEqual({ slotId: 'B01:01-1-1' })
    expect(yardDecisionOf(request({}), null).outcome).toBeNull()
  })

  it('an old decision keeps its count while the yard fills', () => {
    const sim = createSimulation(fixtures['rehandle-random-yard'])
    const decisions = () => sim.eventLog().flatMap((e) => (e.type === 'DecisionResolved' && e.payload.decisionPoint === 'yardAllocation' ? [{ request: e.payload.request, event: e }] : []))
    sim.runUntil({ predicate: () => decisions().length > 0 })
    const [first] = decisions()
    const before = yardDecisionOf(first!.request, first!.event)
    sim.runUntil()
    expect(decisions().length).toBeGreaterThan(1)
    expect(yardDecisionOf(first!.request, first!.event)).toEqual(before)
    expect(before.outcome).toHaveProperty('slotId')
  })
})
