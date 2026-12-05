/**
 * #430 (spec #425 stories 1 to 5, 9 to 11, 14, 15): `grouped` load stowage, read at the bay-plan generator seam
 * (config plus seed in, plan out). Sections of one size where the mix allows, POD bands with later ports lower, empties
 * on top, stacks bottom-up with no 20 on a 40, freed and never-used cells both used; `round-robin` keeps the bookings
 * of 0.64.0.
 */
import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createSimulation, summarizeRun, type RunSummary } from '../engine'
import { runCli } from '../cli/runCli'
import { makeConfigSave, parseSaveFile, planLoad } from '../persistence/saves'
import { loadPurposeOf, planCargo, type CargoPlan } from '../scenario/bayPlan'
import { DEFAULT_LOAD_STOWAGE, loadStowageOf } from '../scenario/loadBooking'
import { ScenarioBuilder } from '../scenario/builder'
import { presets, SMALL_PRESET_NAME } from '../scenario/presets'
import { DEFAULT_PORT_ROTATION } from '../scenario/containerProps'
import { stackBaseTier, vesselClass } from '../scenario/vesselClasses'
import type { LoadStowage, ScenarioConfig } from '../scenario/types'

const spec = vesselClass('feeder')
const ports = DEFAULT_PORT_ROTATION.ports
/** POD rank in the rotation: a later port is a higher index. */
const podRank = (ports: readonly string[], pod: string | undefined): number => Math.max(0, pod ? ports.indexOf(pod) : 0)

function config(loadStowage?: LoadStowage): ScenarioConfig {
  const b = new ScenarioBuilder('grp', 'grouped load stowage')
    .seed(11)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', {
      sizeClass: 'feeder',
      discharge: 140,
      load: 90,
      transshipment: 20,
      maxSts: 1,
      sizeMix: { '20': 1, '40': 1 },
      empties: [{ size: '40', line: 'MSC', count: 6 }],
    })
    .shcs(2)
    .block('B01', { x: 20, bays: 40, tiers: 4 })
  if (loadStowage) b.vesselPlanning({ loadStowage })
  return b.build()
}

interface LoadCell {
  bay: number
  row: number
  tier: number
  deck: boolean
  size: '20' | '40'
  rank: number | null
  empty: boolean
  freed: boolean
}

/** Every load booking of the plan, one entry per box (an empties booking has no POD). */
function loadCells(plan: CargoPlan): LoadCell[] {
  const boxBySlot = new Map(plan.containers.filter((c) => c.flow === 'load').map((c) => [c.slotId, c]))
  return plan.slots.flatMap((s) => {
    if (!loadPurposeOf(s)) return []
    const box = boxBySlot.get(s.id)
    const size = s.emptyReq ? s.emptyReq.size : box?.size
    if (!size) return []
    return [{ bay: s.bay, row: s.row, tier: s.tier, deck: s.deck, size: size === '20' ? '20' : '40', rank: box ? podRank(ports, box.props?.pod) : null, empty: !!s.emptyReq, freed: s.purpose === 'discharge' }]
  })
}

const stacksOf = (cells: LoadCell[]) => {
  const m = new Map<string, LoadCell[]>()
  for (const c of cells) m.set(`${c.bay}:${c.row}:${c.deck}`, [...(m.get(`${c.bay}:${c.row}:${c.deck}`) ?? []), c])
  for (const list of m.values()) list.sort((a, b) => a.tier - b.tier)
  return m
}

describe('grouped load stowage (bay-plan generator)', () => {
  const plan = planCargo(config(), 11)
  const cells = loadCells(plan)

  it('is the default', () => {
    expect(DEFAULT_LOAD_STOWAGE).toBe('grouped')
    expect(loadStowageOf(config())).toBe('grouped')
    expect(cells.length).toBe(90 + 20 + 6)
  })

  it('gives each bay section one size, except at most one where the 20s end', () => {
    const sizes = new Map<string, Set<string>>()
    for (const c of cells.filter((x) => !x.empty)) sizes.set(`${c.bay}:${c.deck}`, (sizes.get(`${c.bay}:${c.deck}`) ?? new Set()).add(c.size))
    const mixed = [...sizes.values()].filter((s) => s.size > 1).length
    expect(mixed).toBeLessThanOrEqual(1)
    expect(sizes.size).toBeGreaterThan(2)
  })

  it('fills every stack bottom-up with no 20 on a 40', () => {
    for (const list of stacksOf(cells).values()) {
      const tiers = [...new Set(list.map((c) => c.tier))]
      expect(tiers[0]).toBe(stackBaseTier(spec, list[0].row, list[0].deck))
      tiers.forEach((t, i) => expect(t).toBe(tiers[0] + i))
      const firstForty = list.findIndex((c) => c.size === '40')
      if (firstForty >= 0) expect(list.slice(firstForty).every((c) => c.size === '40')).toBe(true)
    }
  })

  it('lays POD in bands with later ports lower, in each stack of one size', () => {
    for (const list of stacksOf(cells).values())
      for (const size of ['20', '40'])
        list
          .filter((c) => !c.empty && c.size === size)
          .forEach((c, i, all) => {
            if (i > 0) expect(c.rank as number).toBeLessThanOrEqual(all[i - 1].rank as number)
          })
  })

  it('puts later ports in the hold before the deck of a bay', () => {
    for (let bay = 0; bay < spec.bays; bay++) {
      const hold = cells.filter((c) => c.bay === bay && !c.deck && !c.empty && c.size === '40').map((c) => c.rank as number)
      const deck = cells.filter((c) => c.bay === bay && c.deck && !c.empty && c.size === '40').map((c) => c.rank as number)
      if (hold.length && deck.length) expect(Math.min(...hold)).toBeGreaterThanOrEqual(Math.max(...deck))
    }
  })

  it('keeps empties as the top band of their stacks, one requirement in one bay', () => {
    const empties = cells.filter((c) => c.empty)
    expect(new Set(empties.map((c) => c.bay)).size).toBe(1)
    for (const list of stacksOf(cells).values()) {
      const first = list.findIndex((c) => c.empty)
      if (first >= 0) expect(list.slice(first).every((c) => c.empty)).toBe(true)
    }
  })

  it('uses freed and never-used cells alike', () => {
    expect(cells.some((c) => c.freed)).toBe(true)
    expect(cells.some((c) => !c.freed)).toBe(true)
  })

  it('groups better than round-robin: fewer POD and size profiles per bay section', () => {
    const profilesPerSection = (list: LoadCell[]) => {
      const m = new Map<string, Set<string>>()
      for (const c of list.filter((x) => !x.empty)) m.set(`${c.bay}:${c.deck}`, (m.get(`${c.bay}:${c.deck}`) ?? new Set()).add(`${c.rank}|${c.size}`))
      return [...m.values()].reduce((n, s) => n + s.size, 0) / m.size
    }
    const rr = profilesPerSection(loadCells(planCargo(config('round-robin'), 11)))
    expect(profilesPerSection(cells)).toBeLessThan(rr / 2)
  })

  // #433: the crane plan splits a vessel by bay and counts moves (boxes), so a bay share counted in booking units (a
  // twin pair is one unit, two boxes) put the 20s' extra boxes in the first bays and slowed the crane working them.
  it('spreads the laden load boxes evenly over the bays, as round-robin does', () => {
    const spread = (list: LoadCell[]) => {
      const perBay = new Map<number, number>()
      for (const c of list.filter((x) => !x.empty)) perBay.set(c.bay, (perBay.get(c.bay) ?? 0) + 1)
      return Math.max(...perBay.values()) - Math.min(...perBay.values())
    }
    const rr = spread(loadCells(planCargo(config('round-robin'), 11)))
    expect(spread(cells)).toBeLessThanOrEqual(Math.max(2, rr))
  })
})

describe('round-robin load stowage', () => {
  it('books exactly as 0.64.0 (#429) for a fixed seed', () => {
    const c = presets[SMALL_PRESET_NAME]()
    c.vesselPlanning = { ...c.vesselPlanning, loadStowage: 'round-robin' }
    const plan = planCargo(c, 7)
    expect(plan.containers.some((x) => x.flow === 'load')).toBe(true)
    const text = JSON.stringify([plan.slots, plan.containers.map((x) => [x.id, x.slotId, x.flow])])
    // hash of the Small preset plan at seed 7, taken on the integration branch before #430
    expect(createHash('sha256').update(text).digest('hex').slice(0, 16)).toBe('061b1e8a42e3ec72')
  })
})

describe('engine runs', () => {
  let grouped: RunSummary
  let roundRobin: RunSummary
  const run = (c: ScenarioConfig) => {
    const sim = createSimulation(c)
    sim.runUntil()
    return summarizeRun(sim)
  }
  beforeAll(() => {
    // a config save made before #430 has no loadStowage: it loads and plans with the default
    const file = makeConfigSave('before 430', config(), 11, new Date('2026-12-01T00:00:00Z'))
    const loaded = planLoad(parseSaveFile(JSON.stringify(file)))
    if (loaded.action !== 'config') throw new Error(`unexpected ${loaded.action}`)
    expect(loaded.config.vesselPlanning?.loadStowage).toBeUndefined()
    grouped = run(loaded.config)
    roundRobin = run(config('round-robin'))
  })

  it('a save from before the change loads and runs every load box with no invariant broken', () => {
    expect(grouped.invariants.violations).toBe(0)
    expect(grouped.kpis.loadStowage!.loadBoxes).toBe(90 + 20 + 6)
  })

  it('round-robin runs with no invariant broken, and grouped has fewer profiles per load package', () => {
    expect(roundRobin.invariants.violations).toBe(0)
    expect(grouped.kpis.loadStowage!.meanProfilesPerPackage).toBeLessThan(roundRobin.kpis.loadStowage!.meanProfilesPerPackage)
  })
})

describe('tt:run --load-stowage', () => {
  it('takes grouped or round-robin and refuses anything else (exit 2)', () => {
    const out: string[] = []
    expect(runCli(['--fixture', 'load-1sts-10-boxes-1block', '--load-stowage', 'round-robin'], (l) => out.push(l))).toBe(0)
    expect(runCli(['--fixture', 'load-1sts-10-boxes-1block', '--load-stowage', 'stacked'], (l) => out.push(l))).toBe(2)
    expect(out.join('\n')).toMatch(/Bad --load-stowage "stacked"/)
  })
})
