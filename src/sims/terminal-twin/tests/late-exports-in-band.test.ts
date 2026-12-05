/**
 * #432 (spec #425 stories 12, 13, 21): under `grouped` load stowage a late export (a box a truck delivers after the
 * run starts) takes a cell in a band of its own profile; with no band of its profile left it falls back to the
 * bottom-up rule and still loads. Engine seam (headless run, read through `sim.query` and the invariant report),
 * plus the booking seam for a band that is full to the top.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createSimulation, type EngineEvent, type Simulation } from '../engine'
import { extraLoadCell, type PlannedSlot } from '../scenario/bayPlan'
import { ScenarioBuilder } from '../scenario/builder'
import { profileKey } from '../scenario/loadProfile'
import type { ContainerSize, LoadStowage, ScenarioConfig } from '../scenario/types'
import { stackBaseTier, vesselClass } from '../scenario/vesselClasses'
import type { ContainerProps } from '../scenario/containerProps'

const HOUR = 3600
const LATE = 8

function config(loadStowage: LoadStowage, planSize: ContainerSize): ScenarioConfig {
  return new ScenarioBuilder('late-band', 'late exports in band')
    .seed(11)
    .moveVariation(10)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', { name: 'Only', sizeClass: 'feeder', arrivalS: 6 * HOUR, discharge: 60, load: 60, maxSts: 1, sizeMix: { [planSize]: 1 } })
    .cargo({ sizeMix: { '40': 1 } })
    .vesselPlanning({ loadStowage })
    .shcs(3)
    .ascsPerBlock(2)
    .block('B01', { x: 20, bays: 20, tiers: 4 })
    .block('B02', { x: 60, bays: 20, tiers: 4 })
    .landside({
      hourlyProfile: Array.from({ length: 24 }, () => 0),
      exportWindow: { minBeforeEtaS: HOUR, maxBeforeEtaS: 30 * 86400 },
      scripted: Array.from({ length: LATE }, (_, i) => ({ atS: 60 + i * 300, transaction: 'dropExport' as const })),
    })
    .endWhen({ vesselsCompleted: 1 })
    .build()
}

interface LateRun {
  sim: Simulation
  /** Late exports whose load box directly below (same stack) has their own profile. */
  onOwnBand: number
  late: number
}

function run(loadStowage: LoadStowage, planSize: ContainerSize): LateRun {
  const sim = createSimulation(config(loadStowage, planSize))
  sim.runUntil()
  const ids = new Set(
    sim
      .eventLog()
      .filter((e): e is Extract<EngineEvent, { type: 'TruckArrived' }> => e.type === 'TruckArrived')
      .flatMap((e) => e.payload.legs.filter((l) => l.purpose === 'export').map((l) => l.containerId)),
  )
  const slots = sim.query.vesselSlots('V001')
  const loadBox = (s: (typeof slots)[number]) => s.plannedContainerId ?? null
  const profileOf = (id: string | null) => {
    const c = id ? sim.query.container(id) : undefined
    return c ? profileKey({ pod: c.props.pod, laden: c.full, size: c.size }) : null
  }
  const late = slots.filter((s) => s.plannedContainerId && ids.has(s.plannedContainerId))
  const onOwnBand = late.filter((s) => {
    const below = slots.find((o) => o.bay === s.bay && o.row === s.row && o.deck === s.deck && o.tier === s.tier - 1 && loadBox(o))
    return below !== undefined && profileOf(loadBox(below)) === profileOf(s.plannedContainerId ?? null)
  }).length
  return { sim, onOwnBand, late: late.length }
}

describe('late exports in band: engine', () => {
  let grouped: LateRun
  let roundRobin: LateRun
  let noBand: LateRun
  beforeAll(() => {
    grouped = run('grouped', '40')
    roundRobin = run('round-robin', '40')
    noBand = run('grouped', '20')
  })

  it('under grouped every late export lands on a band of its own profile, and the run is clean', () => {
    expect(grouped.sim.firstError).toBeNull()
    expect(grouped.sim.status).toBe('ended')
    expect(grouped.late).toBe(LATE)
    expect(grouped.onOwnBand).toBe(LATE)
    expect(grouped.sim.invariantReport().violations).toEqual([])
  })

  it('round-robin keeps the bottom-up rule (not every late export on its band)', () => {
    expect(roundRobin.late).toBe(LATE)
    expect(roundRobin.onOwnBand).toBeLessThan(LATE)
    expect(roundRobin.sim.invariantReport().violations).toEqual([])
  })

  it('with no band of its profile (a 40 on a vessel planned with 20s only) a late export falls back and still loads', () => {
    expect(noBand.sim.firstError).toBeNull()
    expect(noBand.sim.status).toBe('ended')
    expect(noBand.late).toBe(LATE)
    const loaded = noBand.sim.query.vesselSlots('V001').filter((s) => s.plannedContainerId && s.containerId === s.plannedContainerId)
    expect(loaded.length).toBeGreaterThanOrEqual(LATE)
    expect(noBand.sim.invariantReport().violations).toEqual([])
  })
})

describe('late exports in band: booking seam', () => {
  const spec = vesselClass('feeder')
  const props = { pod: 'ESALG' } as ContainerProps
  const band = profileKey({ pod: 'ESALG', laden: true, size: '40' })
  const other = profileKey({ pod: 'NLRTM', laden: true, size: '40' })
  /** Bay 0 hold stacks: row 3 a band of `band`, row 4 two tiers of `other`. */
  function slots(bandTiers: number): PlannedSlot[] {
    const out: PlannedSlot[] = []
    const add = (row: number, tiers: number, profile: string) => {
      const base = stackBaseTier(spec, row, false)
      for (let t = base; t < base + tiers; t++)
        out.push({ id: `V:0-${row}-${t}`, vesselId: 'V', bay: 0, row, tier: t, deck: false, half: null, purpose: 'load', profile } as PlannedSlot)
    }
    add(3, bandTiers, band)
    add(4, 2, other)
    return out
  }

  it('takes the top of its band when the band has room', () => {
    const cell = extraLoadCell('feeder', slots(2), '40', [], { props, rule: 'grouped', profile: band })!
    expect(cell).toMatchObject({ bay: 0, row: 3, deck: false, tier: stackBaseTier(spec, 3, false) + 2 })
  })

  it('with its band full to the top, falls back to the bottom-up cell', () => {
    const full = spec.holdTiers - stackBaseTier(spec, 3, false)
    const s = slots(full)
    const fallback = extraLoadCell('feeder', s, '40', [], { props, rule: 'round-robin' })
    const cell = extraLoadCell('feeder', s, '40', [], { props, rule: 'grouped', profile: band })
    expect(cell).not.toBeNull()
    expect(cell).toEqual(fallback)
  })
})
