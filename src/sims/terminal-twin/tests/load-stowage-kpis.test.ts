/**
 * Spec #425 (#428): the `loadStowage` block of the run summary, read through full engine runs of small calls with a
 * known answer, and the shared profile key (`scenario/loadProfile.ts`).
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createSimulation, summarizeRun, type RunSummary } from '../engine'
import { runCli } from '../cli/runCli'
import { planCargo } from '../scenario/bayPlan'
import { ScenarioBuilder } from '../scenario/builder'
import { profileKey, profileSize } from '../scenario/loadProfile'
import type { ContainerSize, ScenarioConfig } from '../scenario/types'
import { cellCapacity, vesselClass } from '../scenario/vesselClasses'

const CAP = cellCapacity(vesselClass('feeder'))

function call(o: { discharge: number; load: number; sizeMix: Partial<Record<ContainerSize, number>>; ports?: string[] }): ScenarioConfig {
  const b = new ScenarioBuilder('stowage-kpis', 'load stowage kpis')
    .seed(3)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', { sizeClass: 'feeder', discharge: o.discharge, load: o.load, maxSts: 1, sizeMix: o.sizeMix as never })
    .shcs(2)
    .block('B01', { x: 20, bays: 40, tiers: 4 })
    .cargo({ emptyShare: 0 })
  if (o.ports) b.containerProps({ portRotation: { terminal: o.ports[0], ports: o.ports } })
  return b.build()
}

function run(config: ScenarioConfig): RunSummary {
  const sim = createSimulation(config)
  sim.runUntil()
  return summarizeRun(sim)
}

describe('profile key', () => {
  it('is POD, then laden or empty, then size with a 40HC counted as a 40', () => {
    expect(profileKey({ pod: 'NLRTM', laden: true, size: '40' })).toBe('NLRTM|L|40')
    expect(profileKey({ pod: 'NLRTM', laden: true, size: '40HC' })).toBe(profileKey({ pod: 'NLRTM', laden: true, size: '40' }))
    expect(profileKey({ pod: 'NLRTM', laden: false, size: '20' })).toBe('NLRTM|E|20')
    expect(profileSize('20')).toBe('20')
    expect(profileSize('40HC')).toBe('40')
  })
})

describe('loadStowage summary block', () => {
  let none: RunSummary
  let full: RunSummary
  beforeAll(() => {
    // load only, one later port, laden 40s and 40HCs: one profile, no discharge cell to reuse, arrives empty
    none = run(call({ discharge: 0, load: 12, sizeMix: { '40': 1, '40HC': 1 }, ports: ['ESALG', 'NLRTM'] }))
    // the vessel arrives full of 40s: every load box can only go into a cell a discharge box leaves
    full = run(call({ discharge: CAP, load: 12, sizeMix: { '40': 1 } }))
  })

  it('a vessel with no discharge: no load box in a freed cell, arrival fill 0, one profile per package', () => {
    const k = none.kpis.loadStowage!
    expect(none.invariants.violations).toBe(0)
    expect(k.loadBoxes).toBe(12)
    expect(k.freedCellBoxes).toBe(0)
    expect(k.freedCellPct).toBe(0)
    expect(k.loadPackages).toBeGreaterThan(0)
    expect(k.meanProfilesPerPackage).toBe(1)
    expect(k.vessels.V001).toEqual({ arrivalFillPct: 0, filledCells: 0, cells: CAP, loadBoxes: 12, freedCellBoxes: 0 })
  })

  it('a vessel that arrives full: every load box in a freed cell, arrival fill 100 %', () => {
    const k = full.kpis.loadStowage!
    expect(full.invariants.violations).toBe(0)
    expect(k.loadBoxes).toBe(12)
    expect(k.freedCellBoxes).toBe(12)
    expect(k.freedCellPct).toBe(100)
    expect(k.vessels.V001).toMatchObject({ arrivalFillPct: 100, filledCells: CAP, cells: CAP })
  })

  it('counts freed cells per cell, as the bay plan books them', () => {
    const config = call({ discharge: 150, load: 60, sizeMix: { '20': 1, '40': 1 } })
    const plan = planCargo(config, config.seed)
    const cell = (s: { bay: number; row: number; tier: number }) => `${s.bay}:${s.row}:${s.tier}`
    const discharge = new Set(plan.containers.filter((c) => c.flow === 'discharge').map((c) => cell(plan.slots.find((s) => s.id === c.slotId)!)))
    const loads = plan.containers.filter((c) => c.flow === 'load').map((c) => plan.slots.find((s) => s.id === c.slotId)!)
    const expected = loads.filter((s) => discharge.has(cell(s))).length
    const k = run(config).kpis.loadStowage!
    expect(k.loadBoxes).toBe(loads.length)
    expect(k.freedCellBoxes).toBe(expected)
    expect(k.vessels.V001.filledCells).toBe(discharge.size)
    // tier-first (the default since #448) cuts load packages per bay section, not per profile band (`grouped`, #431)
    expect(k.meanProfilesPerPackage).toBeGreaterThan(1)
  })

  it('tt:run prints the block', () => {
    const out: string[] = []
    expect(runCli(['--fixture', 'load-1sts-10-boxes-1block'], (l) => out.push(l))).toBe(0)
    const text = out.join('\n')
    expect(text).toMatch(/Load stowage: +\d+ load packages, [\d.]+ profiles per package \(mean\), [\d.]+ % of \d+ load boxes in freed cells/)
    expect(text).toMatch(/arrival fill [\d.]+ % \(\d+ of \d+ cells\)/)
  })
})
