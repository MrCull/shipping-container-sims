/**
 * The `cranePlan` decision point (#355): the whole crane plan for a vessel, each crane's bays and ordered packages.
 * The built-in strategies answer it; every reply goes through the plan validator before it is applied.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, validatePlan, type Simulation } from '../engine'
import { strategies, type CranePlanReply, type CranePlanRequest, type DecisionHandler } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { fixtures } from '../scenario/fixtures'

const fourSts = fixtures['crane-split-4sts']

/** A fixture's vessels and cargo on the 4-STS quay, with `cranes` as every vessel's max STS and hatch covers on or off. */
function shape(name: string, cranes: number, hatch: boolean, strategy?: string): ScenarioConfig {
  const base = fixtures[name]
  return {
    ...base,
    sts: fourSts.sts.map((s) => ({ ...base.sts[0], id: s.id, gantryX: s.gantryX })),
    vessels: base.vessels.map((v) => ({ ...v, maxSts: cranes })),
    hatch: { ...base.hatch, enabled: hatch },
    ...(strategy ? { decisions: { points: { cranePlan: { strategy } } } } : {}),
  }
}

type Resolved = { request: CranePlanRequest; reply: CranePlanReply }

/** Run until the first vessel has its plan; its `cranePlan` request and reply. */
function firstPlan(sim: Simulation): Resolved {
  for (let t = 600; t <= 7200; t += 600) {
    sim.runUntil({ time: t })
    const ev = sim.eventLog().find((e) => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'cranePlan')
    if (ev?.type === 'DecisionResolved' && ev.payload.decisionPoint === 'cranePlan') return ev.payload
  }
  throw new Error(`no crane plan (${sim.firstError?.message ?? 'no error'})`)
}

const packagesOf = (req: CranePlanRequest) => Object.fromEntries(req.bays.flatMap((b) => b.packages.map((p) => [p.id, p])))

function check(req: CranePlanRequest, reply: CranePlanReply): string | null {
  const rail = new Map(req.cranes.map((c) => [c.stsId, c.railIndex]))
  return validatePlan({
    workBays: req.bays.map((b) => b.bay),
    cranes: reply.cranes.map((c) => ({ ...c, railIndex: rail.get(c.stsId) as number })),
    packages: packagesOf(req),
  })
}

describe('cranePlan decision point', () => {
  it('is the logged decision point with packages, creation order and estimator inputs; craneSplit is gone from the log', () => {
    const sim = createSimulation(fourSts)
    sim.runUntil()
    const types = sim.eventLog().filter((e) => e.type === 'DecisionRequested' || e.type === 'DecisionResolved')
    expect(types.some((e) => JSON.stringify(e.payload).includes('craneSplit'))).toBe(false)
    const { request, reply } = firstPlan(createSimulation(fourSts))
    expect(request.bays.every((b) => b.packages.length > 0 && b.packages.every((p) => p.bay === b.bay))).toBe(true)
    expect(request.order.sort()).toEqual(request.bays.flatMap((b) => b.packages.map((p) => p.id)).sort())
    expect(request.estimator.cycleS).toBeGreaterThan(0)
    expect(reply.cranes).toHaveLength(4)
  })

  it('as-today gives each crane its share of the package creation order, and the engine works that order', () => {
    for (const hatch of [false, true]) {
      const sim = createSimulation(shape('stow-mixed-20-40', 3, hatch))
      const { request, reply } = firstPlan(sim)
      const bayOf = new Map(request.bays.flatMap((b) => b.packages.map((p) => [p.id, b.bay] as const)))
      for (const c of reply.cranes) {
        expect(c.packageIds).toEqual(request.order.filter((id) => c.bays.includes(bayOf.get(id) as number)))
        expect(sim.cranePlan(request.vesselId)!.cranes.find((x) => x.stsId === c.stsId)!.packages.map((p) => p.id)).toEqual(c.packageIds)
      }
    }
  })

  it('every built-in strategy passes the validator: hatch covers on and off, twin-20 bays, 2 to 4 cranes', () => {
    const names = Object.keys(strategies.cranePlan.strategies)
    expect(names).toEqual(expect.arrayContaining(['as-today', 'balanced-moves', 'equal-bays', 'hatch-clear']))
    let plans = 0
    let full = 0
    for (const fixture of ['stow-mixed-20-40', 'crane-split-4sts', 'mixed-discharge-then-load'])
      for (const cranes of [2, 3, 4])
        for (const hatch of [false, true])
          for (const name of names) {
            const { request, reply } = firstPlan(createSimulation(shape(fixture, cranes, hatch, name)))
            expect(check(request, reply), `${fixture} ${cranes} STS hatch ${hatch} ${name}`).toBeNull()
            expect(reply.cranes.length).toBeLessThanOrEqual(cranes)
            plans++
            if (reply.cranes.length === cranes) full++
          }
    expect(plans).toBe(72)
    expect(full).toBe(72) // every plan uses every crane it may
  })

  it('old strategy names select the same plans (balanced-moves = as-today; craneSplit config still read)', () => {
    const asToday = firstPlan(createSimulation(shape('crane-split-4sts', 4, false, 'as-today'))).reply
    expect(firstPlan(createSimulation(shape('crane-split-4sts', 4, false, 'balanced-moves'))).reply).toEqual(asToday)
    const old = { ...fourSts, decisions: { points: { craneSplit: { strategy: 'equal-bays' } } } }
    expect(firstPlan(createSimulation(old)).reply).toEqual(firstPlan(createSimulation(shape('crane-split-4sts', 4, false, 'equal-bays'))).reply)
  })

  /** A handler that answers as-today, then lets `edit` change one crane's list. */
  const editing = (edit: (ids: string[], req: CranePlanRequest) => string[]): DecisionHandler<'cranePlan'> => (msg, query) => {
    const reply = strategies.cranePlan.strategies['as-today'].handler(msg, query) as CranePlanReply
    return { cranes: reply.cranes.map((c, i) => (i === 0 ? { ...c, packageIds: edit(c.packageIds, msg.payload) } : c)) }
  }

  it('rejects a reply that breaks hatch order with the validator reason', () => {
    const sim = createSimulation(shape('stow-mixed-20-40', 1, true), {
      cranePlan: editing((ids, req) => {
        const kind = new Map(req.bays.flatMap((b) => b.packages.map((p) => [p.id, p.kind] as const)))
        const remove = ids.find((id) => kind.get(id) === 'hatch-remove') as string
        return [...ids.filter((id) => id !== remove), remove]
      }),
    })
    expect(sim.runUntil().reason).toBe('failed')
    expect(sim.firstError?.message).toMatch(/^cranePlan for V\d+: STS\d+ bay \d+: hold package WP\d+ comes before the hatch cover is off/)
  })

  it('rejects a reply that breaks stack order (a load before the discharge of its cell) with the validator reason', () => {
    const sim = createSimulation(shape('stow-mixed-20-40', 1, false), {
      cranePlan: editing((ids, req) => {
        const kind = new Map(req.bays.flatMap((b) => b.packages.map((p) => [p.id, p.kind] as const)))
        return [...ids.filter((id) => kind.get(id) === 'load'), ...ids.filter((id) => kind.get(id) !== 'load')]
      }),
    })
    expect(sim.runUntil().reason).toBe('failed')
    expect(sim.firstError?.message).toMatch(/^cranePlan for V\d+: STS\d+ bay \d+: (load WP\d+ comes before the discharge|row \d+ loads tier)/)
  })
})
