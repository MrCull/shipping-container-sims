/**
 * #525: a booked truck does the job it booked. Exports are for ships calling after the simulated day, a share of the
 * starting imports is ready at t = 0, and a job that cannot be done is swapped while booking.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, prefillOf, swapImpossibleJobs, type EngineEvent, type JobSupply } from '../engine'
import { planCargo } from '../scenario/bayPlan'
import { DEFAULT_ASC_KINEMATICS, DEFAULT_LANDSIDE, withYard } from '../scenario/builder'
import { presets } from '../terminals/presets'
import type { TruckTransactionKind } from '../scenario/types'
import { validateScenario } from '../scenario/validate'

type Appointment = Parameters<typeof swapImpossibleJobs>[0][number]

const PEAK = 'TTI Algeciras, peak day'
const { mix } = DEFAULT_LANDSIDE
const bookings = (...jobs: TruckTransactionKind[]): Appointment[] => jobs.map((transaction, i) => ({ id: `A${i}`, windowIndex: 0, arriveAtS: (i + 1) * 100, transaction }))
const supply = (over: Partial<JobSupply> = {}): JobSupply => ({ importsReadyAt: [], emptiesReadyAt: [], emptiesHeld: 0, takesExport: () => true, ...over })
const jobs = (list: Appointment[]) => list.map((a) => a.transaction)

describe('swapImpossibleJobs', () => {
  it('keeps every job that can be done, without a draw', () => {
    const list = bookings('dual', 'pickImport', 'pickEmpty', 'dropExport', 'dropEmpty')
    swapImpossibleJobs(list, mix, supply({ importsReadyAt: [0, 200], emptiesReadyAt: [300] }), () => {
      throw new Error('no draw expected')
    })
    expect(jobs(list)).toEqual(['dual', 'pickImport', 'pickEmpty', 'dropExport', 'dropEmpty'])
    expect(list.every((a) => a.askedFor === undefined)).toBe(true)
  })

  it('counts each box once, and only from the time it is ready', () => {
    // one import ready at 0 and one at 250: the first truck takes the first, the second (at 200) finds none, the third (at 300) takes the other
    const list = bookings('pickImport', 'pickImport', 'dual')
    swapImpossibleJobs(list, mix, supply({ importsReadyAt: [250, 0] }), () => 0)
    expect(list.map((a) => a.askedFor)).toEqual([undefined, 'pickImport', undefined])
    expect(['dropExport', 'dropEmpty']).toContain(list[1].transaction)
  })

  it('swaps only for jobs of the mix that can be done, and keeps back the empties the vessels need', () => {
    const list = bookings('pickEmpty', 'dropExport', 'dual')
    swapImpossibleJobs(list, { pickEmpty: 1, dropExport: 1, dual: 1, pickImport: 1 }, supply({ importsReadyAt: [0, 0, 0], emptiesReadyAt: [0], emptiesHeld: 1, takesExport: () => false }), () => 0.99)
    expect(jobs(list)).toEqual(['pickImport', 'pickImport', 'pickImport'])
  })

  it('leaves the job when nothing in the mix can be done: the truck brings an empty as a last resort', () => {
    const list = bookings('pickImport')
    swapImpossibleJobs(list, { pickImport: 1 }, supply(), () => 0)
    expect(list[0]).toMatchObject({ transaction: 'pickImport' })
    expect(list[0].askedFor).toBeUndefined()
  })
})

describe('starting imports', () => {
  const plan = (importsReadyPct?: number) => {
    const config = presets[PEAK]({ movesScale: 0.1 })
    config.yardStart = { ...config.yardStart!, importsReadyPct }
    return prefillOf(config, planCargo(config, config.seed), config.seed)!
  }
  const base = plan()
  const imports = (p: typeof base) => p.imports.filter((i) => i.pickupReadyAt !== undefined)

  it('has the asked share ready at the start and none without it; no box stands anywhere else for it', () => {
    const half = plan(50)
    expect(half.placements).toEqual(base.placements)
    expect(imports(base).filter((i) => i.pickupReadyAt === 0)).toEqual([])
    const share = imports(half).filter((i) => i.pickupReadyAt === 0).length / imports(half).length
    expect(share).toBeGreaterThan(0.44)
    expect(share).toBeLessThan(0.56)
  })

  it('are spread over the blocks, so their trucks do not all queue for the same few', () => {
    const ids = new Set(imports(base).map((i) => i.id))
    const perBlock = new Map<string, number>()
    for (const p of base.placements) if (ids.has(p.containerId)) perBlock.set(p.blockId, (perBlock.get(p.blockId) ?? 0) + 1)
    expect(perBlock.size).toBe(16)
    expect(Math.max(...perBlock.values())).toBeLessThan((2 * ids.size) / 16)
  })

  it('keep their shares when the setup dialog sets the fill target', () => {
    const config = presets[PEAK]()
    const start = (s: NonNullable<Parameters<typeof withYard>[1]['start']>) => withYard(config, { blocks: [{ bays: 45, tiers: 5, wtpPads: 5, transferStalls: 5 }], asc: DEFAULT_ASC_KINEMATICS, start: s }).yardStart
    expect(start({ mode: 'prefilled', targetPct: 50 })).toEqual({ ...config.yardStart, targetPct: 50 })
    expect(start({ mode: 'empty' })).toEqual({ mode: 'empty' })
  })

  it('refuse a share outside 0 to 100 %', () => {
    const config = presets[PEAK]()
    config.yardStart!.importsReadyPct = 101
    expect(validateScenario(config).errors.map((e) => e.key)).toEqual(['setup.check.importsReady'])
  })
})

// "Small automated" starts without a stock of empties, so its trucks cannot collect one until much later
// long enough for each job to come up: with the baseline's seed the first empty box is collected in the third hour
describe.each([['TTI Algeciras baseline', 3 * 3600], [PEAK, 3600]] as const)('%s', (name, untilS) => {
  it('has trucks doing every job in the mix, exports for ships after the run, and hardly any empties instead', () => {
    const config = presets[name]({ movesScale: 0.1 })
    const planned = config.vessels.map((v) => v.load)
    const sim = createSimulation(config, {}, { invariants: { enabled: false } })
    sim.runUntil({ time: untilS })
    const arrivals = sim.eventLog().filter((e): e is Extract<EngineEvent, { type: 'TruckArrived' }> => e.type === 'TruckArrived')
    const k = sim.kpiReport().landside!
    for (const [kind, weight] of Object.entries(config.landside!.mix)) if (weight) expect(k.transactions[kind as TruckTransactionKind], kind).toBeGreaterThan(0)
    expect(k.fallbacks / arrivals.length).toBeLessThan(0.05)
    const exports = arrivals.flatMap((e) => e.payload.legs.filter((l) => l.purpose === 'export'))
    expect(exports.every((l) => l.vesselId === undefined && l.slotId === undefined)).toBe(true)
    // stored for a later ship: no truck may collect it, and the run's ships load what was planned
    for (const l of exports) {
      const box = sim.query.container(l.containerId)
      expect(box.props).toMatchObject({ direction: 'EXPORT', outbound: { kind: 'vessel' } })
      expect(box.pickupReadyAt).toBeUndefined()
    }
    expect(config.vessels.map((v) => v.load)).toEqual(planned)
    const extra = config.vessels.flatMap((v) => sim.query.vesselSlots(v.id).filter((s) => s.plannedContainerId && exports.some((l) => l.containerId === s.plannedContainerId)))
    expect(extra).toEqual([])
  })
})
