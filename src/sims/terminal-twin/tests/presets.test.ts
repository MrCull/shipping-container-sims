/** TT-15: the three presets load, validate cleanly and run headless to their end condition with every invariant passing. */
import { describe, expect, it } from 'vitest'
import { createSimulation, validateScenario } from '../engine'
import { DEFAULT_ASC_KINEMATICS } from '../scenario/builder'
import { IMPORTS_READY_PCT } from '../terminals/composeDay'
import { presets } from '../terminals/presets'
import { TTI_BAYS } from '../terminals/tti-algeciras/constants'
import { TTI_MOVES_SCALE } from '../terminals/tti-algeciras/days'

describe('presets', () => {
  it('offers TTI Algeciras today and in 2028, London Gateway, and Small automated', () => {
    expect(Object.keys(presets)).toEqual(['TTI Algeciras baseline', 'TTI Algeciras, peak day', 'TTI Algeciras 2028, normal day', 'TTI Algeciras 2028, peak day', 'London Gateway, normal day', 'London Gateway, peak day', 'Small automated'])
  })

  it('TTI baseline has the published layout counts', () => {
    const c = presets['TTI Algeciras baseline']()
    expect(c.quay.lengthM).toBe(850)
    expect(c.sts.map((s) => s.id)).toEqual(['STS101', 'STS102', 'STS103', 'STS104', 'STS105', 'STS106', 'STS107', 'STS108'])
    expect(c.yard!.blocks).toHaveLength(16)
    expect(c.yard!.ascsPerBlock).toBe(2)
    expect(c.yard!.blocks.every((b) => b.tiers === 5 && b.bays === (b.reeferRacks === 3 ? TTI_BAYS - 1 : TTI_BAYS))).toBe(true)
    expect(TTI_BAYS).toBe(45)
    expect(Math.abs(16 * 8 * 5 * TTI_BAYS - 28647)).toBeLessThan(0.01 * 28647)
    // 23 shuttle carriers in all: 18 for the ships and 5 for the trucks (#577)
    expect(c.shcs).toHaveLength(18)
    expect(c.landside!.handover).toEqual({ kind: 'gate-area', places: 8, carriers: 5, fetchAhead: true })
    expect(c.landside!.gate).toMatchObject({ inLanes: 3, outLanes: 3, oogLane: true })
    const boxes = c.vessels.reduce((n, v) => n + v.discharge + v.load + v.transshipment, 0)
    const ts = c.vessels.reduce((n, v) => n + (v.dischargeTransshipment ?? 0) + v.transshipment, 0)
    expect(ts / boxes).toBeGreaterThan(0.8)
    expect(ts / boxes).toBeLessThan(0.9)
  })

  it('#571: yard cranes hoist at 36 m/min loaded and 72 m/min empty, their gantry and trolley as by default', () => {
    for (const make of Object.values(presets)) {
      const asc = make().kinematics.asc!
      expect([asc.hoistLoaded.vMax * 60, asc.hoistEmpty.vMax * 60]).toEqual([36, 72])
      expect(asc).toMatchObject({ gantry: DEFAULT_ASC_KINEMATICS.gantry, trolley: DEFAULT_ASC_KINEMATICS.trolley })
    }
  })

  it.each(['TTI Algeciras baseline', 'TTI Algeciras, peak day'])('#165: %s calls carry the volumes of TTI_MOVES_SCALE (#165, #188)', (name) => {
    // Typical moves per call [A] (discharge plus load) at scale 0.1, each drawn from 80 to 120 %; the committed scale multiplies them.
    const k = TTI_MOVES_SCALE / 0.1
    const typical = { feeder: 30 * k, feedermax: 55 * k, panamax: 110 * k, 'neo-panamax': 220 * k, ulcv: 340 * k }
    for (const v of presets[name]().vessels) {
      const moves = v.discharge + v.load + v.transshipment
      expect(moves, `${v.id} ${v.sizeClass}`).toBeGreaterThanOrEqual(0.78 * typical[v.sizeClass])
      expect(moves, `${v.id} ${v.sizeClass}`).toBeLessThanOrEqual(1.22 * typical[v.sizeClass])
    }
  })

  it('Small automated is 400 m, 3 STS, 6 blocks; TTI Algeciras, peak day has 5 near-simultaneous vessels and a heavy truck peak', () => {
    const small = presets['Small automated']()
    expect([small.quay.lengthM, small.sts.length, small.yard!.blocks.length]).toEqual([400, 3, 6])
    const stress = presets['TTI Algeciras, peak day']()
    const tti = presets['TTI Algeciras baseline']()
    expect(stress.yard).toEqual(tti.yard)
    expect(stress.vessels).toHaveLength(5)
    expect(Math.max(...stress.vessels.map((v) => v.arrivalS))).toBeLessThanOrEqual(3600)
    expect(Math.max(...stress.landside!.hourlyProfile)).toBeGreaterThan(2 * Math.max(...tti.landside!.hourlyProfile))
  })

  it('peak day has a realistic port rotation and a transshipment-heavy mix (spec #106); no preset sets ROB bays (spec #443)', () => {
    const peak = presets['TTI Algeciras, peak day']()
    expect(peak.containerProps?.portRotation?.terminal).toBe('ESALG')
    expect(peak.containerProps?.portRotation?.ports).toContain('ESALG')
    expect(peak.containerProps!.portRotation!.ports.length).toBeGreaterThanOrEqual(5)
    const moves = peak.vessels.reduce((n, v) => n + v.discharge + v.load + v.transshipment, 0)
    const ts = peak.vessels.reduce((n, v) => n + (v.dischargeTransshipment ?? 0) + v.transshipment, 0)
    expect(ts / moves).toBeGreaterThan(0.85)
    expect(peak.description).toMatch(/unverified/)
    for (const name of Object.keys(presets)) expect(presets[name]().robBayFraction, name).toBeUndefined()
    for (const name of ['TTI Algeciras baseline', 'Small automated']) {
      expect(presets[name]().containerProps).toBeUndefined()
    }
  })

  it('V11-03: every preset starts at 08:00 local (daylight), in the sim clock and the wall-clock start', () => {
    for (const build of Object.values(presets)) {
      const c = build()
      expect(c.startDateTime).toMatch(/T08:00:00Z$/)
      expect(c.kpi?.startTimeOfDayS).toBe(8 * 3600)
    }
  })

  it('each preset picks a yard start mode', () => {
    for (const build of Object.values(presets)) expect(build().yardStart?.mode).toBeDefined()
  })

  it.each(Object.keys(presets))('%s validates cleanly', (name) => {
    // London Gateway is above the scale of a TTI peak day, and says so
    const warnings = name.startsWith('London Gateway') ? [{ key: 'setup.check.heavy', params: undefined }] : []
    expect(validateScenario(presets[name]())).toEqual({ errors: [], warnings })
  })

  /**
   * Full-length TTI and Stress runs take minutes (tens of thousands of events on a 28,800-cell yard), so those two
   * run to a shortened end condition (10 productive moves); Small automated runs to its own (all vessels departed).
   * Invariants are checked incrementally, with a full sweep every 500th event and at the end.
   */
  it.each([
    ['Small automated', undefined],
    ['TTI Algeciras baseline', { moves: 10 }],
    ['TTI Algeciras, peak day', { moves: 10 }],
  ] as const)('%s runs headless to its end condition with all invariants passing', (name, end) => {
    const config = presets[name]()
    if (end) config.endConditions = { ...end }
    const sim = createSimulation(config, {}, { invariants: { sweepEvery: 500 } })
    sim.runUntil()
    expect(sim.firstError).toBeNull()
    expect(sim.status).toBe('ended')
    expect(sim.invariantReport().violations).toEqual([])
    expect(sim.invariantReport().checks).toBeGreaterThan(0)
  }, 600_000)

  it('regression: a pre-filled Small automated at 50% fill completes (no idle ASCs beside open jobs, no rehandle shuttling)', () => {
    const config = presets['Small automated']()
    config.yardStart = { mode: 'prefilled', targetPct: 50 }
    const sim = createSimulation(config, {}, { invariants: { sweepEvery: 500 } })
    const r = sim.runUntil({ maxEvents: 60_000 })
    expect(r.reason).toBe('ended')
    expect(sim.kpiReport().vesselsCompleted).toBe(3)
    const yard = sim.kpiReport().yard!
    expect(yard.rehandles.perProductiveMove).toBeLessThan(3) // 7.5 while a blocker shuttled between two stacks
  }, 120_000)

  it('Small automated is pre-filled to 60%', () => {
    expect(presets['Small automated']().yardStart).toEqual({ mode: 'prefilled', targetPct: 60, importsReadyPct: IMPORTS_READY_PCT })
  })
})
