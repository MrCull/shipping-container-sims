/**
 * Spec #425 (#431): under load stowage `grouped` a load package holds one profile (the engine cuts a new package where
 * the profile changes), and a bay's lower band is loaded before the band above. Under `round-robin` packages are cut as
 * before (one per bay section and empties requirement). Read through full runs: `sim.query` and the run summary.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createSimulation, summarizeRun, type RunSummary, type Simulation } from '../engine'
import { buildBayView } from '../modules/bayView'
import { collectBayViewData } from '../modules/bayViewData'
import { ScenarioBuilder } from '../scenario/builder'
import { profileKey } from '../scenario/loadProfile'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'
import type { LoadStowage, ScenarioConfig } from '../scenario/types'

const PORTS = ['ESALG', 'NLRTM', 'DEHAM', 'GBFXT']

/** The Small preset under `grouped` (the default was `grouped` until #448 made it `tier-first`). */
function smallGrouped(): ScenarioConfig {
  const c = presets[SMALL_PRESET_NAME]()
  return { ...c, vesselPlanning: { ...c.vesselPlanning, loadStowage: 'grouped' } }
}

function call(loadStowage: LoadStowage): ScenarioConfig {
  const config = new ScenarioBuilder('package-split', 'load package split')
    .seed(5)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', { sizeClass: 'feeder', discharge: 40, load: 80, maxSts: 1, sizeMix: { '20': 1, '40': 1 } as never })
    .shcs(3)
    .block('B01', { x: 20, bays: 40, tiers: 4 })
    .cargo({ emptyShare: 0 })
    .containerProps({ portRotation: { terminal: PORTS[0], ports: PORTS } })
    .build()
  return { ...config, vesselPlanning: { ...config.vesselPlanning, loadStowage } }
}

interface Run {
  sim: Simulation
  summary: RunSummary
}

function run(config: ScenarioConfig): Run {
  const sim = createSimulation(config)
  sim.runUntil()
  return { sim, summary: summarizeRun(sim) }
}

const loadPackages = (sim: Simulation) => sim.query.workPackages().filter((p) => p.kind === 'load' && !p.emptyReq)

const profilesOf = (sim: Simulation, containerIds: readonly string[]) =>
  new Set(
    containerIds.map((id) => {
      const c = sim.query.container(id)
      return profileKey({ pod: c.props.pod, laden: c.full, size: c.size })
    }),
  )

/** Bands of a run's laden load packages: vessel, bay, section, profile. */
const bandsOf = (sim: Simulation) =>
  new Set(loadPackages(sim).flatMap((p) => [...profilesOf(sim, p.containerIds)].map((k) => `${p.vesselId}:${p.bay}:${p.section}:${k}`)))

describe('load package split by profile', () => {
  let grouped: Run
  let roundRobin: Run
  beforeAll(() => {
    grouped = run(call('grouped'))
    roundRobin = run(call('round-robin'))
  }, 60_000)

  it('both runs finish with no invariant violation', () => {
    expect(grouped.summary.invariants.violations).toBe(0)
    expect(roundRobin.summary.invariants.violations).toBe(0)
  })

  it('grouped: each load package holds one profile, and a bay section can hold several', () => {
    const pkgs = loadPackages(grouped.sim)
    expect(pkgs.length).toBeGreaterThan(0)
    for (const p of pkgs) expect(profilesOf(grouped.sim, p.containerIds).size).toBe(1)
    const perSection = new Map<string, number>()
    for (const p of pkgs) perSection.set(`${p.bay}:${p.section}`, (perSection.get(`${p.bay}:${p.section}`) ?? 0) + 1)
    expect(Math.max(...perSection.values())).toBeGreaterThan(1)
    expect(grouped.summary.kpis.loadStowage!.meanProfilesPerPackage).toBe(1)
  })

  it('grouped: a band (one bay section, one profile) is exactly one load package', () => {
    const pkgs = loadPackages(grouped.sim)
    expect(pkgs.length).toBe(bandsOf(grouped.sim).size)
  })

  it('grouped: on the Small preset every band is exactly one load package', () => {
    const sim = createSimulation(smallGrouped())
    sim.runUntil()
    const pkgs = loadPackages(sim)
    expect(pkgs.length).toBeGreaterThan(0)
    expect(pkgs.length).toBe(bandsOf(sim).size)
  }, 60_000)

  it('grouped: in every stack the lower box is in the same or an earlier package of the crane', () => {
    const pkgs = loadPackages(grouped.sim)
    const seqOf = new Map<string, number>()
    for (const p of pkgs) for (const id of p.containerIds) seqOf.set(id, p.seq)
    const slots = grouped.sim.query.vesselSlots('V001').filter((s) => s.plannedContainerId && seqOf.has(s.plannedContainerId))
    let pairs = 0
    for (const upper of slots)
      for (const lower of slots)
        if (lower.bay === upper.bay && lower.deck === upper.deck && lower.row === upper.row && lower.tier < upper.tier) {
          pairs++
          expect(seqOf.get(lower.plannedContainerId!)!).toBeLessThanOrEqual(seqOf.get(upper.plannedContainerId!)!)
        }
    expect(pairs).toBeGreaterThan(0)
    // and the crane worked them in that order
    const done = pkgs.map((p) => ({ seq: p.seq, at: p.completedAt! })).sort((a, b) => a.seq - b.seq)
    for (let i = 1; i < done.length; i++) expect(done[i].at).toBeGreaterThanOrEqual(done[i - 1].at)
  })

  it('the Bay Viewer lists a bay section\'s several load packages, each with its own band of cells, lower band first', () => {
    const pkgs = loadPackages(grouped.sim)
    const count = new Map<string, number>()
    for (const p of pkgs) count.set(`${p.bay}:${p.section}`, (count.get(`${p.bay}:${p.section}`) ?? 0) + 1)
    const [key] = [...count].sort((a, b) => b[1] - a[1])[0]
    const [bay, sec] = [Number(key.split(':')[0]), key.split(':')[1]]
    const data = collectBayViewData(grouped.sim.query, 'V001', grouped.sim.config)
    const rows = buildBayView(data, bay, { colourMode: 'status' }).packages.filter((p) => p.kind === 'load' && p.section === sec)
    expect(rows.length).toBe(count.get(key))
    const seen = new Set<string>()
    for (const r of rows) {
      const pkg = pkgs.find((p) => p.id === r.id)!
      expect(r.total).toBe(pkg.containerIds.length)
      expect(r.done).toBe(r.total)
      expect(r.slotIds.length).toBe(r.total)
      for (const id of r.slotIds) {
        expect(seen.has(id)).toBe(false)
        seen.add(id)
      }
      expect(r.tiers).not.toBeNull()
    }
    // in the crane's order, a later band never starts below an earlier one
    const bySeq = [...rows].sort((a, b) => a.seq - b.seq)
    for (let i = 1; i < bySeq.length; i++) expect(bySeq[i].tiers![0]).toBeGreaterThanOrEqual(bySeq[i - 1].tiers![0])
  })

  it('round-robin: packages are still cut per bay section, mixing profiles', () => {
    const pkgs = loadPackages(roundRobin.sim)
    const sections = new Set(pkgs.map((p) => `${p.bay}:${p.section}`))
    expect(pkgs.length).toBe(sections.size)
    expect(roundRobin.summary.kpis.loadStowage!.meanProfilesPerPackage).toBeGreaterThan(1)
  })
})

describe('Small preset grouping guard', () => {
  let summary: RunSummary
  beforeAll(() => {
    summary = run(smallGrouped()).summary
  }, 60_000)

  it('mean distinct profiles per load package stays at or under the measured bound', () => {
    expect(summary.invariants.violations).toBe(0)
    const k = summary.kpis.loadStowage!
    expect(k.loadPackages).toBeGreaterThan(0)
    expect(k.meanProfilesPerPackage).toBeLessThanOrEqual(1)
  })
})
