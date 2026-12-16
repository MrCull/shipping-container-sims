/**
 * `hatch-clear` crane plan (#419): the as-today split, each crane's bays ascending or descending with each bay's
 * packages in today's order, chosen against a simulated hatch laydown.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, hatchCost, orderBays, strategies, validatePlan, type CranePlanReply, type CranePlanRequest } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { fixtures } from '../scenario/fixtures'
import { runPlanCli } from '../cli/planCli'

const fourSts = fixtures['crane-split-4sts']

function shape(name: string, cranes: number, hatch: boolean, strategy: string): ScenarioConfig {
  const base = fixtures[name]
  return {
    ...base,
    sts: fourSts.sts.map((s) => ({ ...base.sts[0], id: s.id, gantryX: s.gantryX })),
    vessels: base.vessels.map((v) => ({ ...v, maxSts: cranes })),
    hatch: { ...base.hatch, enabled: hatch },
    decisions: { points: { cranePlan: { strategy } } },
  }
}

function firstPlan(config: ScenarioConfig): { request: CranePlanRequest; reply: CranePlanReply } {
  const sim = createSimulation(config)
  for (let t = 600; t <= 7200; t += 600) {
    sim.runUntil({ time: t })
    const ev = sim.eventLog().find((e) => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'cranePlan')
    if (ev?.type === 'DecisionResolved' && ev.payload.decisionPoint === 'cranePlan') return ev.payload
  }
  throw new Error('no crane plan')
}

describe('hatch-clear crane plan', () => {
  it('keeps the as-today split, works each crane\'s bays one way and each bay in today\'s order; the validator holds', () => {
    for (const fixture of ['stow-mixed-20-40', 'crane-split-4sts', 'mixed-discharge-then-load'])
      for (const cranes of [2, 3, 4]) {
        const today = firstPlan(shape(fixture, cranes, true, 'as-today'))
        const { request, reply } = firstPlan(shape(fixture, cranes, true, 'hatch-clear'))
        const pkgs = Object.fromEntries(request.bays.flatMap((b) => b.packages.map((p) => [p.id, p])))
        const rail = new Map(request.cranes.map((c) => [c.stsId, c.railIndex]))
        expect(
          validatePlan({ workBays: request.bays.map((b) => b.bay), cranes: reply.cranes.map((c) => ({ ...c, railIndex: rail.get(c.stsId) as number })), packages: pkgs }),
        ).toBeNull()
        for (const c of reply.cranes) {
          const t = today.reply.cranes.find((x) => x.stsId === c.stsId) as CranePlanReply['cranes'][number]
          expect(c.bays).toEqual(t.bays)
          const bays = c.packageIds.map((id) => pkgs[id].bay).filter((b, i, all) => i === 0 || all[i - 1] !== b)
          expect(new Set(bays).size).toBe(bays.length) // each bay worked in one stretch
          const up = bays.every((b, i) => i === 0 || b > bays[i - 1])
          const down = bays.every((b, i) => i === 0 || b < bays[i - 1])
          expect(up || down).toBe(true)
          for (const bay of c.bays)
            expect(c.packageIds.filter((id) => pkgs[id].bay === bay)).toEqual(t.packageIds.filter((id) => pkgs[id].bay === bay))
        }
      }
  })

  it('orders bays ascending and descending alike: bay by bay, each bay in today\'s order; the request carries the laydown', () => {
    // today's order without covers: every discharge, then every load
    const crane = { stsId: 'S1', bays: [1, 3], packageIds: ['d1', 'd3', 'l1', 'l3'] }
    const bayOf = new Map([['d1', 1], ['d3', 3], ['l1', 1], ['l3', 3]])
    expect(orderBays(crane, bayOf, 1)).toEqual(['d1', 'l1', 'd3', 'l3'])
    expect(orderBays(crane, bayOf, -1)).toEqual(['d3', 'l3', 'd1', 'l1'])
    expect(firstPlan(shape('crane-split-4sts', 2, true, 'hatch-clear')).request.laydown).toEqual({ firstXM: 0, pitchM: 25, stackLimit: 3 })
  })

  it('predicts a hatch wait when a cover lies within the spacing of a neighbour working there, none when it is clear', () => {
    const hatch = (kind: 'hatch-remove' | 'hatch-replace', s: number) => ({ bay: 1, x: 100, kind, startS: s, endS: s + 10 })
    const crane = [hatch('hatch-remove', 0), hatch('hatch-replace', 100)]
    const near = [{ bay: 3, x: 110, kind: 'load' as const, startS: 0, endS: 1000 }]
    const far = [{ bay: 9, x: 200, kind: 'load' as const, startS: 0, endS: 1000 }]
    const laydown = { firstXM: 0, pitchM: 25, stackLimit: 3 }
    expect(hatchCost([crane, near], 27, laydown)).toBe(1000 + 900)
    expect(hatchCost([crane, far], 27, laydown)).toBe(0)
    // the request's laydown, not a constant: at a 30 m pitch the cover lies at 90 m, clear of a neighbour at 120 m
    const at120 = [{ ...near[0], x: 120 }]
    expect(hatchCost([crane, at120], 27, laydown)).toBe(1000 + 900)
    expect(hatchCost([crane, at120], 27, { firstXM: 0, pitchM: 30, stackLimit: 3 })).toBe(0)
  })

  it('crane-split-4sts with hatch-clear ends with 0 violations; tt:plan shows its plan', () => {
    const sim = createSimulation({ ...fourSts, decisions: { points: { cranePlan: { strategy: 'hatch-clear' } } } })
    sim.runUntil()
    expect(sim.invariantReport().violations).toEqual([])
    expect(sim.firstError).toBeNull()
    expect(sim.cranePlan('V001')!.strategy).toBe('hatch-clear')
    const out: string[] = []
    expect(runPlanCli(['--fixture', 'crane-split-4sts', '--vessel', 'V001', '--strategy', 'hatch-clear'], (l) => out.push(l))).toBe(0)
    expect(out.join('\n')).toMatch(/strategy hatch-clear/)
    expect(Object.keys(strategies.cranePlan.strategies)).toContain('hatch-clear')
  })
})
