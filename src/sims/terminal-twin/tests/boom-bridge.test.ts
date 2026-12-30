/**
 * #302, #568: STS booms (boom mode real) raise to pass a vessel's bridge or funnel. A gantry move whose path crosses one, with the lowered boom's underside below the air draft plus the clearance, becomes
 * park trolley, raise, gantry boom up, lower. A step to the next clear bay never raises; with
 * `canGantryWithBoomRaised: false` the crossing is blocked.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, restoreSimulation, stsParkPose, type EngineEvent, type MotionSegment } from '../engine'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig, StsCraneClass, VesselSizeClass } from '../scenario/types'
import { vesselClass } from '../scenario/vesselClasses'

const bridgeFixture = fixtures['boom-bridge']

function withClass(sizeClass: VesselSizeClass): ScenarioConfig {
  const config = structuredClone(bridgeFixture)
  config.vessels = config.vessels.map((v) => ({ ...v, sizeClass }))
  return config
}

function run(config: ScenarioConfig) {
  const sim = createSimulation(config)
  const result = sim.runUntil()
  return { sim, result, log: sim.eventLog() }
}

/** Every planned motion segment of one crane, in time order (from the events that carry segments). */
function segmentsOf(log: readonly EngineEvent[], stsId: string): MotionSegment[] {
  const out: MotionSegment[] = []
  for (const e of log) {
    const p = e.payload as { stsId?: string; segments?: MotionSegment[] }
    if (p.stsId === stsId && Array.isArray(p.segments)) out.push(...p.segments.filter((s) => s.entityId === stsId))
  }
  return out.sort((a, b) => a.t0 - b.t0)
}

/** Gantry moves (from, to) planned while the boom was up, i.e. boom-up gantry runs between a raise and a lower. */
function boomUpGantries(segs: readonly MotionSegment[]): MotionSegment[] {
  const out: MotionSegment[] = []
  let up = false
  for (const s of segs) {
    if (s.axis === 'boom') up = s.to > s.from
    else if (s.axis === 'gantry' && up && s.from !== s.to) out.push(s)
  }
  return out
}

/** X range on the quay of a vessel's bridge or funnel, berthed at 0. */
function block(sizeClass: VesselSizeClass, kind: 'bridge' | 'funnel') {
  const b = vesselClass(sizeClass).superstructures.find((x) => x.kind === kind)!
  return { lo: b.fromM, hi: b.toM }
}
const touches = (s: MotionSegment, b: { lo: number; hi: number }): boolean => Math.min(s.from, s.to) <= b.hi && Math.max(s.from, s.to) >= b.lo

describe('STS booms pass a vessel bridge or funnel (#302, #568)', () => {
  it.each([['STS01', 'funnel'], ['STS02', 'bridge']] as const)('ULCV: %s crossing the %s parks its trolley, raises, gantries boom up and lowers, with no overlap', (stsId, kind) => {
    const { sim, result, log } = run(bridgeFixture)
    expect(result.reason).toBe('ended')
    expect(sim.invariantReport().violations).toEqual([])
    expect(sim.query.vessel('V001').berthX).toBe(0)
    const segs = segmentsOf(log, stsId)
    // the first trip to the ship is boom up; the crossing is one between two bays
    const working = segs.findIndex((s) => s.axis === 'boom' && s.to === 0)
    const i = segs.findIndex((s, n) => n > working && s.axis === 'gantry' && touches(s, block('ulcv', kind)))
    expect(i).toBeGreaterThan(0)
    const gantry = segs[i]
    const before = segs.slice(0, i)
    const raise = before.filter((s) => s.axis === 'boom').at(-1)!
    expect(raise.to).toBe(80)
    expect(raise.t1).toBeLessThanOrEqual(gantry.t0)
    // trolley parked on the backreach before the raise (#297 review: `stsParkPose`, class geometry)
    const park = before.filter((s) => s.axis === 'trolley').at(-1)!
    expect(park.to).toBeCloseTo(stsParkPose(bridgeFixture, stsId).trolleyZ, 6)
    expect(park.t1).toBeLessThanOrEqual(raise.t0)
    for (const s of before.filter((x) => x.axis === 'hoist')) expect(s.t1).toBeLessThanOrEqual(raise.t0)
    const lower = segs.slice(i + 1).find((s) => s.axis === 'boom')!
    expect(lower.to).toBe(0)
    expect(lower.t0).toBeGreaterThanOrEqual(gantry.t1)
    // the work after the crossing starts only once the boom is down
    const next = segs.slice(i + 1).find((s) => s.axis === 'trolley' || s.axis === 'hoist')!
    expect(next.t0).toBeGreaterThanOrEqual(lower.t1)
  })

  it('a step to the next clear bay never raises: each crane raises for its one crossing only', () => {
    const { log } = run(bridgeFixture)
    for (const id of ['STS01', 'STS02']) {
      const segs = segmentsOf(log, id)
      expect(segs.filter((s) => s.axis === 'gantry' && s.from !== s.to).length).toBeGreaterThan(3)
      const raises = segs.filter((s) => s.axis === 'boom' && s.to === 80)
      expect(raises, id).toHaveLength(2) // the crossing, and the end of its work
    }
  })

  it('a crane on its way to work past a bridge keeps its boom up and lowers it at its bay', () => {
    const { log } = run(bridgeFixture) // STS02 waits forward of the bridge, its first bay is aft of it
    const [gantry, lower] = segmentsOf(log, 'STS02')
    expect(gantry).toMatchObject({ axis: 'gantry' })
    expect(touches(gantry, block('ulcv', 'bridge'))).toBe(true)
    expect(lower).toMatchObject({ axis: 'boom', to: 0 })
    expect(lower.t0).toBeGreaterThanOrEqual(gantry.t1)
  })

  it('a crane parked right over the bridge or funnel of the ship that berths never lowers its boom there', () => {
    for (const kind of ['bridge', 'funnel'] as const) {
      const config = structuredClone(bridgeFixture)
      const { lo, hi } = block('ulcv', kind)
      config.sts = config.sts.slice(0, 1).map((s) => ({ ...s, gantryX: (lo + hi) / 2 }))
      const { sim, result, log } = run(config)
      expect(result.reason).toBe('ended')
      expect(sim.invariantReport().violations).toEqual([])
      expect(segmentsOf(log, 'STS01').slice(0, 2).map((s) => s.axis)).toEqual(['gantry', 'boom'])
    }
  })

  const PAIRS: [VesselSizeClass, StsCraneClass][] = [['ulcv', 'malaccamax'], ['neo-panamax', 'super-post-panamax']]
  it.each(PAIRS)('%s: a %s crane never stands or travels over bridge or funnel boom down, in either direction', (sizeClass, craneClass) => {
    // one crane discharges the whole ship forward, then goes back aft and loads it
    const config = structuredClone(fixtures['mixed-discharge-then-load'])
    config.quay.lengthM = 600
    config.subsystems = { ...config.subsystems, boom: 'real' }
    config.vessels = config.vessels.map((v) => ({ ...v, sizeClass }))
    config.sts = config.sts.map((s) => ({ ...s, craneClass }))
    const { sim, result, log } = run(config)
    expect(result.reason).toBe('ended')
    expect(sim.invariantReport().violations).toEqual([])
    const segs = segmentsOf(log, config.sts[0].id)
    for (const kind of ['bridge', 'funnel'] as const) {
      const over = block(sizeClass, kind)
      const seen = new Set<string>()
      let down = false
      for (const s of segs) {
        if (s.axis === 'boom') down = s.to === 0
        else if (s.axis === 'gantry' && touches(s, over)) {
          expect(down, `${kind} at ${s.t0}`).toBe(false)
          seen.add(s.to > s.from ? 'forward' : 'aft')
        }
      }
      expect(seen, kind).toEqual(new Set(['forward', 'aft']))
    }
  })

  it('a crane that steps aside past the bridge raises first, stays boom up and then goes on with its work', () => {
    const config = structuredClone(fixtures['crane-split-4sts'])
    config.seed = 8
    config.subsystems = { ...config.subsystems, boom: 'real' }
    config.vessels = config.vessels.map((v) => ({ ...v, sizeClass: 'ulcv' }))
    const sim = createSimulation(config)
    for (let k = 0; k < 2; k++) sim.runUntil({ eventType: 'StsWaitingForRail' })
    // STS03 waits for the rail just aft of the bridge, boom down: a neighbour asks it to clear the way past the bridge
    const snap = structuredClone(sim.snapshot())
    const sts = snap.state.sts.STS03
    expect(sts).toMatchObject({ status: 'waiting-for-rail', boomDeg: 0, gantryX: 240 })
    Object.assign(sts, { railTargetX: 298.5, railAlsoX: null, railYield: true })
    const resumed = restoreSimulation(snap)
    resumed.runUntil({ eventType: 'StsRepositionCompleted' })
    const moved = resumed.eventLog().at(-1) as Extract<EngineEvent, { type: 'StsRepositionCompleted' }>
    expect(moved.payload.segments.map((s) => [s.axis, s.to]).slice(-2)).toEqual([['boom', 80], ['gantry', 298.5]])
    expect(resumed.runUntil().reason).toBe('ended')
    expect(resumed.kpiReport().movesCompleted).toBe(60)
    expect(resumed.invariantReport().violations).toEqual([])
  })

  it('the invariant catches a boom down over a funnel', () => {
    const sim = createSimulation(bridgeFixture)
    sim.runUntil({ eventType: 'StsPicked' })
    const snap = structuredClone(sim.snapshot())
    Object.assign(snap.state.sts.STS01, { gantryX: 77, railLo: 77, railHi: 77, motion: [] })
    const resumed = restoreSimulation(snap)
    resumed.runUntil({ time: snap.state.now + 60 })
    expect(resumed.invariantReport().violations.some((v) => v.invariant === 'sts.boom-clear')).toBe(true)
  })

  it('Feeder: the lowered boom clears the bridge, so the same crossing stays boom down', () => {
    const { sim, result, log } = run(withClass('feeder'))
    expect(result.reason).toBe('ended')
    expect(sim.invariantReport().violations).toEqual([])
    expect(boomUpGantries(segmentsOf(log, 'STS01'))).toEqual([])
  })

  it('canGantryWithBoomRaised false: the crossing is blocked and reported, the crane split is unchanged', () => {
    const config = structuredClone(bridgeFixture)
    config.kinematics.sts.canGantryWithBoomRaised = false
    const { sim, log } = run(config)
    expect(sim.invariantReport().violations).toEqual([])
    const blocked = log.filter((e) => e.type === 'StsGantryBlocked')
    expect(blocked.length).toBeGreaterThan(0)
    expect(blocked.map((e) => e.payload)).toContainEqual(expect.objectContaining({ stsId: 'STS01', vesselId: 'V001' }))
    expect(boomUpGantries(segmentsOf(log, 'STS01'))).toEqual([])
    const splits = (l: readonly EngineEvent[]) =>
      l.filter((e) => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'cranePlan').map((e) => (e as { payload: { reply: unknown } }).payload.reply)
    expect(splits(log).length).toBeGreaterThan(0)
    expect(splits(log)).toEqual(splits(run(bridgeFixture).log))
  })

  it('boom mode off: no boom motion and no blocking', () => {
    const config = structuredClone(bridgeFixture)
    config.subsystems = { ...config.subsystems, boom: 'off' }
    const { result, log } = run(config)
    expect(result.reason).toBe('ended')
    expect(log.some((e) => e.type.startsWith('StsBoom') || e.type === 'StsGantryBlocked')).toBe(false)
  })
})
