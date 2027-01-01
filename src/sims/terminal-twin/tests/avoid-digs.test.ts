/** New boxes keep off a stack that is being dug out for a ship (#657, `yard.avoidDigs`): which stacks, for how long, and what the two yard strategies make of it. */
import { describe, expect, it } from 'vitest'
import { candidateSlots, createSimulation, digOutcome, getStrategy, parseYardSlotId, restoreSimulation, type EventOf, type Simulation, type YardAllocationReply, type YardAllocationRequest, type YardBoxView } from '../engine'
import { ScenarioBuilder } from '../scenario/builder'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'

const ROWS = 4
/** A block of 4 bays and 4 rows, 3 high, all with one 20 ft box but for what `over` says. */
const plain = (over: Partial<YardAllocationRequest> = {}): YardAllocationRequest => ({
  containerId: 'NEW', size: '20', full: true, line: 'L', vesselId: 'V', wtpPadId: 'P', blockId: 'B01', bays: 4, rows: ROWS, tiers: 3, blockX: 0, firstBayZ: 10, wtpX: 0, wtpZ: 0,
  heights: new Array(16).fill(1), topVessels: new Array(16).fill('V'), stackSpans: new Array(16).fill(1), random: 0.5, ...over,
})
const ask = (strategy: string, req: YardAllocationRequest) => getStrategy('yardAllocation', strategy.split(' ')[0])({ payload: req } as never, undefined as never) as YardAllocationReply
const stackOf = (slotId: string): number => {
  const { bay, row } = parseYardSlotId(slotId)
  return (bay - 1) * ROWS + row - 1
}

/** With what `grouped` knows of the boxes: the cheapest stack of its own group is then not the nearest. */
const view = (pod: string): YardBoxView => ({ direction: 'EXPORT', line: 'L', size: '20', isoType: '22G1', outboundVesselId: 'V', pod, weightClass: 'MEDIUM', plannedDepartureS: 9000 })
const known = { box: view('A'), stackTops: Array.from({ length: 16 }, (_, i) => view(i % 3 === 2 ? 'A' : 'B')) }

describe.each([['nearest-wtp', {}], ['grouped', {}], ['grouped (knowing the boxes)', known]])('%s beside a dig', (strategy, knows) => {
  const request = (over: Partial<YardAllocationRequest> = {}) => plain({ ...knows, ...over })

  it('takes another slot only when its usual one is on the dig', () => {
    const usual = ask(strategy, request())
    expect(usual.usualSlotId).toBeUndefined()
    const dug = stackOf(usual.slotId!)
    const moved = ask(strategy, request({ digStacks: [dug] }))
    expect(moved.usualSlotId).toBe(usual.slotId)
    expect(stackOf(moved.slotId!)).not.toBe(dug)
    // the same rule over the other stacks: as if the dug one were full
    expect(moved.slotId).toBe(ask(strategy, request({ heights: request().heights.map((h, i) => (i === dug ? 3 : h)) })).slotId)
    expect(digOutcome(request({ digStacks: [dug] }), moved)).toBe('moved')
    const far = request({ digStacks: [dug === 15 ? 14 : 15] })
    expect(ask(strategy, far)).toEqual({ slotId: usual.slotId, usualSlotId: usual.slotId })
    expect(digOutcome(far, ask(strategy, far))).toBeNull()
  })

  it('goes on the dig when the block has no other legal slot, and nowhere when it has none at all', () => {
    const one = request({ heights: new Array(16).fill(3).map((h, i) => (i === 5 ? 1 : h)), digStacks: [5] })
    const reply = ask(strategy, one)
    expect(stackOf(reply.slotId!)).toBe(5)
    expect(digOutcome(one, reply)).toBe('forced')
    const full = request({ heights: new Array(16).fill(3), digStacks: [5] })
    expect(ask(strategy, full)).toEqual({ slotId: null })
    expect(digOutcome(full, ask(strategy, full))).toBeNull()
  })

  it('keeps both halves of a 40 ft box off a dig', () => {
    const empty = { size: '40' as const, heights: new Array(16).fill(0), stackSpans: new Array(16).fill(0), topVessels: new Array(16).fill(null) }
    const usual = stackOf(ask(strategy, request(empty)).slotId!)
    const reply = ask(strategy, request({ ...empty, digStacks: [usual + ROWS] }))
    expect([stackOf(reply.slotId!), stackOf(reply.slotId!) + ROWS]).not.toContain(usual + ROWS)
    expect(digOutcome(request({ ...empty, digStacks: [usual + ROWS] }), reply)).toBe('moved')
  })

  it('keeps off every stack that is being dug out at once', () => {
    const digStacks = [0, 1, 2, 3, 4, 5, 6, 7]
    expect(digStacks).not.toContain(stackOf(ask(strategy, request({ digStacks })).slotId!))
  })
})

it('leaves the random strategy as it is', () => {
  const req = plain()
  const dug = stackOf(ask('random', req).slotId!)
  expect(ask('random', plain({ digStacks: [dug] }))).toEqual(ask('random', req))
  expect(digOutcome(plain({ digStacks: [dug] }), ask('random', req))).toBeNull()
})

type Allocation = EventOf<'DecisionResolved'> & { payload: { request: YardAllocationRequest; reply: YardAllocationReply } }
const allocations = (sim: Simulation): Allocation[] => sim.eventLog().filter((e): e is Allocation => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'yardAllocation' && !e.payload.preRun)

/** One ship unloads while another loads from the same low, crowded block. */
const twoShips = (over: Partial<NonNullable<ScenarioConfig['yard']>> = {}, seed = 4): ScenarioConfig => {
  const c = new ScenarioBuilder('digs', 'boxes come in while others are dug out').hatch({ enabled: false })
    .seed(seed).moveVariation(10).driverVariability(10)
    .quay(600, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .sts('STS02', { gantryX: 300, groundPositions: 3 })
    .vesselCall('V001', { name: 'In', sizeClass: 'feeder', discharge: 60, maxSts: 1, sizeMix: { '20': 2, '40': 1 } })
    .vesselCall('V002', { name: 'Out', sizeClass: 'feeder', discharge: 0, load: 40, arrivalS: 600, maxSts: 1, sizeMix: { '20': 2, '40': 1 } })
    .shcs(5)
    .ascsPerBlock(2)
    .block('B01', { x: 100, bays: 8, tiers: 3 })
    .decisions({ points: { yardAllocation: { strategy: 'nearest-wtp' } } })
    .endWhen({ vesselsCompleted: 2 })
    .build()
  return { ...c, yard: { ...c.yard!, ...over } }
}

describe('a ship loads while another unloads into the same block', () => {
  const run = (config: ScenarioConfig) => {
    const sim = createSimulation(config, {}, { invariants: { enabled: true, failFast: true } })
    sim.runUntil({ maxEvents: 400_000 })
    expect(sim.status).toBe('ended')
    return sim
  }
  const first = run(twoShips({ avoidDigs: true }))
  const asked = allocations(first)
  /** In this one new boxes come between the moves of a dig; in the other after the last. */
  const second = run(twoShips({ avoidDigs: true }, 14))

  it('protects exactly the stacks whose dig has started and whose box has not been lifted, between two moves and after the last one too', () => {
    const seen = { during: 0, between: 0, cleared: 0 }
    for (const [e, sim] of [...asked.map((e) => [e, first] as const), ...allocations(second).map((e) => [e, second] as const)]) {
      const log = sim.eventLog()
      const before = log.filter((x) => x.seq < e.seq)
      const sent = before.filter((x) => x.type === 'DecisionRequested' && x.payload.correlationId === e.payload.correlationId)[0].seq
      const past = before.filter((x) => x.seq < sent)
      const lifted = new Set(past.flatMap((x) => (x.type === 'AscRetrieved' && !x.payload.rehandle ? [x.payload.containerId] : [])))
      // a dig has started once the first box in the way has a place to go to
      const digs = new Map<string, string>()
      for (const x of past) {
        if (x.type !== 'DecisionResolved' || x.payload.decisionPoint !== 'rehandleTarget' || x.payload.reply.slotId === null) continue
        const { containerId, slotId } = x.payload.request.retrieval
        if (!lifted.has(containerId)) digs.set(containerId, slotId)
      }
      const expected = [...digs].flatMap(([id, slotId]) => {
        const i = stackIn(slotId)
        return sim.query.container(id).size === '20' ? [i] : [i, i + 8]
      })
      expect(e.payload.request.digStacks ?? []).toEqual(expected.sort((a, b) => a - b))
      for (const id of digs.keys()) {
        const need = log.find((x) => x.type === 'RehandleRequired' && x.payload.containerId === id) as EventOf<'RehandleRequired'>
        const done = past.filter((x) => x.type === 'AscStacked' && x.payload.rehandle && need.payload.blockerIds.includes(x.payload.containerId) && x.seq > need.seq).length
        if (done >= need.payload.blockerIds.length) seen.cleared++
        else if (done > 0) seen.between++
        else seen.during++
      }
    }
    expect(seen.during).toBeGreaterThan(0)
    expect(seen.between).toBeGreaterThan(0)
    expect(seen.cleared).toBeGreaterThan(0)
  })
  const stackIn = (slotId: string): number => {
    const { bay, row } = parseYardSlotId(slotId)
    return (bay - 1) * first.query.yardBlock('B01').rows + row - 1
  }

  it('chooses by the usual rule among the clear slots, and counts what that changed', () => {
    const outcomes = asked.map((e) => digOutcome(e.payload.request, e.payload.reply))
    for (const e of [...asked, ...allocations(second)]) {
      const { digStacks, ...usual } = e.payload.request
      if (digStacks) {
        expect(e.payload.reply.usualSlotId ?? null).toBe(ask('nearest-wtp', usual).slotId)
        expect(digStacks).not.toContain(stackIn(e.payload.reply.slotId!)) // never forced here
      }
      else expect(e.payload.reply.usualSlotId).toBeUndefined()
      expect(candidateSlots(usual).map((c) => c.slotId)).toContain(e.payload.reply.slotId)
    }
    const digs = { moved: outcomes.filter((o) => o === 'moved').length, forced: outcomes.filter((o) => o === 'forced').length }
    expect(digs.moved).toBeGreaterThan(0)
    expect(first.kpiReport().yard!.digs).toEqual(digs)
  })

  it.each([['while a box in the way is on the move', true], ['with the way clear and the box not lifted yet', false]])('carries on the same after a restore %s', (_, moving) => {
    const half = createSimulation(twoShips({ avoidDigs: true }))
    const here = () => half.query.ascJobs().some((j) => j.digSlotId) && half.query.ascJobs().some((j) => j.kind === 'rehandle') === moving
    while (!here() && half.status !== 'ended') half.runUntil({ maxEvents: 1 })
    expect(here()).toBe(true)
    const back = restoreSimulation(JSON.parse(JSON.stringify(half.snapshot())))
    back.runUntil({ maxEvents: 400_000 })
    expect(back.eventLogHash()).toBe(first.eventLogHash())
  })

  it('says nothing of digs while the setting is off', () => {
    const off = run(twoShips())
    expect(allocations(off).some((e) => e.payload.request.digStacks || e.payload.reply.usualSlotId)).toBe(false)
    expect(off.kpiReport().yard!.digs).toBeUndefined()
    expect(run(twoShips({ avoidDigs: false })).eventLogHash()).toBe(off.eventLogHash())
  })

  it('lets go of a dig that is stuck for want of room, until it starts again', () => {
    const nearest = getStrategy('rehandleTarget', 'nearest-valid')
    let first: string | null = null
    let box: string | null = null
    const stuck = createSimulation(twoShips({ avoidDigs: true }), {
      rehandleTarget: (msg, q) => {
        const { containerId } = msg.payload.retrieval
        // refuse once, in the middle of a dig (the second one: nothing leaves the block any more to restart the first)
        if (box || !q.ascJobs().some((j) => j.containerId === containerId && j.digSlotId) || containerId === (first ??= containerId)) return nearest(msg, q)
        box = containerId
        return { slotId: null }
      },
    })
    const told: string[] = []
    while (told[told.length - 1] !== 'lifted' && stuck.status !== 'ended' && stuck.status !== 'failed') {
      stuck.runUntil({ maxEvents: 1 })
      const job = stuck.query.ascJobs().find((j) => j.kind === 'retrieve' && j.containerId === box)
      const now = job ? `${job.rehandle}, ${job.digSlotId ? 'kept clear' : 'open'}` : 'lifted'
      if (box && told[told.length - 1] !== now) told.push(now)
    }
    expect(told).toEqual(['required, kept clear', 'full, open', 'required, open', 'required, kept clear', 'lifted'])
  })
})

it.each([['train', 'train-in-and-out'], ['truck', 'landside-morning-peak']] as const)('protects no dig for a %s (%s)', (taker, name) => {
  const c = fixtures[name]
  const sim = createSimulation({ ...c, yard: { ...c.yard!, avoidDigs: true } }, {}, { seed: 1 })
  let dug = 0
  while (sim.status !== 'ended') {
    sim.runUntil({ maxEvents: 20 })
    for (const j of sim.query.ascJobs()) {
      const ofTaker = taker === 'train' ? j.trainId !== undefined : j.truckId !== undefined || j.landPad
      if (j.rehandle && ofTaker) dug++
      if (j.trainId !== undefined || j.truckId !== undefined || j.landPad) expect(j.digSlotId).toBeUndefined()
    }
  }
  expect(dug).toBeGreaterThan(0)
})
