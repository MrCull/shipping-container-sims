/** One bay that changes cranes during the work (#663): what is allowed, what it changes, and that a refusal changes nothing. */
import { describe, expect, it } from 'vitest'
import { createSimulation, restoreSimulation, transferredCranes, bayTransferProblem, type BayTransfer, type Simulation } from '../engine'
import { fixtures } from '../scenario/fixtures'

type SimState = ReturnType<Simulation['snapshot']>['state']

const config = fixtures['crane-split-4sts']
const V = 'V001'
const start = (seed = 2): Simulation => createSimulation(config, {}, { seed })
/** A state to tamper with, apart from the run. */
const stateOf = (sim: Simulation): SimState => sim.snapshot().state

/** On to the first moment a bay can change cranes. */
function toOpportunity(sim: Simulation): BayTransfer {
  for (;;) {
    const open = sim.bayTransfers(V).find((x) => x.problem === null)
    if (open && sim.now > 700) return open.transfer
    if (!sim.step()) throw new Error('no bay can change cranes')
  }
}
const first = (sim: Simulation, type: string) => sim.eventLog().find((e) => e.type === type)
const ask = (sim: Simulation, tr: BayTransfer) => {
  sim.inject('CraneBayTransferRequested', sim.now, {}, tr)
  const before = sim.eventLog().length
  sim.runUntil({ predicate: (e) => e.type === 'CraneBayTransferred' || e.type === 'CraneBayTransferRejected' })
  return sim.eventLog().slice(before).find((e) => e.type === 'CraneBayTransferred' || e.type === 'CraneBayTransferRejected')!
}

describe('a bay that changes cranes', () => {
  it('moves whole, keeps the first forecasts, and both cranes finish every package once', () => {
    const sim = start()
    const tr = toOpportunity(sim)
    const before = sim.cranePlan(V)!
    const first = new Map(before.cranes.flatMap((c) => c.packages.map((p) => [p.id, [p.plannedStartS, p.plannedEndS]])))
    const finishBefore = sim.planAccuracy()[0].predictedFinishS
    expect(ask(sim, tr)).toMatchObject({ type: 'CraneBayTransferred', payload: tr })
    const after = sim.cranePlan(V)!
    expect(after.revision).toBe(before.revision + 1)
    expect(after.cranes.find((c) => c.stsId === tr.fromStsId)!.bays).not.toContain(tr.bay)
    const to = after.cranes.find((c) => c.stsId === tr.toStsId)!
    expect(to.bays).toContain(tr.bay)
    // everything that says who works the bay agrees
    for (const c of after.cranes) {
      const sts = sim.query.sts(c.stsId)
      expect([sts.bays, sts.packageIds]).toEqual([c.bays, c.packages.map((p) => p.id)])
      c.packages.forEach((p, seq) => expect(sim.query.workPackages().find((w) => w.id === p.id)).toMatchObject({ stsId: c.stsId, seq }))
    }
    for (const p of after.cranes.flatMap((c) => c.packages)) expect([p.plannedStartS, p.plannedEndS]).toEqual(first.get(p.id))
    expect(sim.planAccuracy()[0].predictedFinishS).toBe(finishBefore)
    sim.runUntil()
    expect(sim.firstError).toBeNull()
    expect(sim.invariantReport().violations).toEqual([])
    const done = sim.eventLog().flatMap((e) => (e.type === 'WorkPackageCompleted' ? [e.payload.packageId] : []))
    expect([...done].sort()).toEqual([...first.keys()].sort())
  })

  it('comes only once per ship, and not from an old plan', () => {
    const sim = start()
    const tr = toOpportunity(sim)
    expect(ask(sim, { ...tr, revision: tr.revision + 1 })).toMatchObject({ type: 'CraneBayTransferRejected', payload: { reason: 'stale-revision' } })
    expect(ask(sim, tr).type).toBe('CraneBayTransferred')
    expect(ask(sim, { ...tr, revision: tr.revision + 1, fromStsId: tr.toStsId, toStsId: tr.fromStsId })).toMatchObject({ payload: { reason: 'already-transferred' } })
  })

  it('a refused one leaves the run as it was, apart from the two events of the request', () => {
    const [plain, asked] = [start(), start()]
    const tr = toOpportunity(asked)
    while (plain.eventLog().length < asked.eventLog().length) plain.step()
    ask(asked, { ...tr, toStsId: 'STS01', fromStsId: 'STS04' })
    for (const sim of [plain, asked]) sim.runUntil()
    const own = asked.eventLog().filter((e) => !e.type.startsWith('CraneBayTransfer')).map((e) => [e.t, e.type, e.payload])
    expect(own).toEqual(plain.eventLog().map((e) => [e.t, e.type, e.payload]))
  })

  it('nor does one at the very moment a package ends, while the next is being decided', () => {
    const [plain, asked] = [start(), start()]
    asked.runUntil({ predicate: (e) => e.type === 'WorkPackageCompleted' && asked.bayTransfers(V).some((x) => x.problem === 'release-pending') })
    const { transfer } = asked.bayTransfers(V).find((x) => x.problem === 'release-pending')!
    while (plain.eventLog().length < asked.eventLog().length) plain.step()
    asked.inject('CraneBayTransferRequested', asked.now, {}, { ...transfer, revision: transfer.revision + 1 })
    for (const sim of [plain, asked]) sim.runUntil()
    expect(first(asked, 'CraneBayTransferRejected')).toBeDefined()
    const own = asked.eventLog().filter((e) => !e.type.startsWith('CraneBayTransfer')).map((e) => [e.t, e.type, e.payload])
    expect(own).toEqual(plain.eventLog().map((e) => [e.t, e.type, e.payload]))
  })

  it('goes on the same from a save made before it', () => {
    const sim = start()
    const tr = toOpportunity(sim)
    sim.inject('CraneBayTransferRequested', sim.now, {}, tr)
    const resumed = restoreSimulation(sim.snapshot())
    sim.runUntil()
    resumed.runUntil()
    expect(resumed.eventLogHash()).toBe(sim.eventLogHash())
    expect(resumed.eventLog().some((e) => e.type === 'CraneBayTransferred')).toBe(true)
  })
})

describe('what stops a transfer', () => {
  const sim = start()
  const tr = toOpportunity(sim)
  const problem = (change: (s: SimState) => void, t = tr) => {
    const state = stateOf(sim)
    change(state)
    return bayTransferProblem({ state, config: sim.config }, t)
  }
  const own = (s: SimState) => Object.values(s.workPackages).filter((p) => p.bay === tr.bay && p.vesselId === V)

  it('nothing, as it stands', () => expect(problem(() => {})).toBeNull())
  it('a plan that loses the bay with all its packages', () => {
    const state = stateOf(sim)
    const ctx = { state, config: sim.config }
    const next = transferredCranes(state, state.cranePlans[V], tr)
    const ids = new Set(own(state).map((p) => p.id))
    const gone = next.map((c) => ({ ...c, bays: c.bays.filter((b) => b !== tr.bay), packageIds: c.packageIds.filter((id) => !ids.has(id)) }))
    expect(bayTransferProblem(ctx, tr, next)).toBeNull()
    expect(bayTransferProblem(ctx, tr, gone)).toBe('invalid-plan')
    const twice = next.map((c) => (c.stsId === tr.toStsId ? { ...c, packageIds: [...c.packageIds, [...ids][0]] } : c))
    expect(bayTransferProblem(ctx, tr, twice)).toBe('invalid-plan')
  })
  it('a crane whose next package is being decided', () => {
    expect(problem((s) => (s.sts[tr.fromStsId].releasing = true))).toBe('release-pending')
    expect(problem((s) => (s.sts[tr.toStsId].releasing = true))).toBe('release-pending')
  })
  it('work on the bay that has begun or been released', () => {
    expect(problem((s) => (own(s)[0].status = 'released'))).toBe('bay-started')
    expect(problem((s) => (own(s)[0].status = 'active'))).toBe('bay-started')
  })
  it('a box on its way to the quay for it', () => {
    const load = (s: SimState) => own(s).find((p) => p.containerIds.length > 0)!
    expect(problem((s) => (Object.values(s.groundPositions)[0].claimedBy = load(s).containerIds[0]))).toBe('boxes-committed')
  })
  it('a hatch of the bay that the lashers are down for, or have begun', () => {
    const panel = (s: SimState) => (s.hatchPanels['P'] = { id: 'P', vesselId: V, bay: tr.bay, status: 'secured', siteId: null, stsId: null, lashingScheduled: true } as never)
    expect(problem((s) => void panel(s))).toBe('hatch-committed')
  })
  it('a crane that has left the ship, or has nothing left to do', () => {
    expect(problem((s) => (s.sts[tr.toStsId].vesselId = null))).toBe('crane-elsewhere')
    expect(problem((s) => s.cranePlans[V].cranes.find((c) => c.stsId === tr.toStsId)!.packageIds.forEach((id) => (s.workPackages[id].status = 'complete')))).toBe('crane-finishing')
  })
  it('a bay that is not at the edge, or cranes that are not side by side', () => {
    const inner = sim.cranePlan(V)!.cranes.find((c) => c.stsId === tr.fromStsId)!.bays.find((b) => b !== tr.bay)!
    expect(problem(() => {}, { ...tr, bay: inner })).toBe('not-boundary-bay')
    expect(problem(() => {}, { ...tr, fromStsId: 'STS01', toStsId: 'STS03' })).toBe('not-neighbours')
    expect(problem(() => {}, { ...tr, vesselId: 'V999' })).toBe('no-plan')
  })
  it('a bay the other crane cannot reach', () => {
    expect(problem((s) => (s.vessels[V].berthX = -5000))).toBe('out-of-reach')
  })
})
