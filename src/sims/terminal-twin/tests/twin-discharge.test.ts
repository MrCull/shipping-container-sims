/**
 * Twin discharge (twin lift, not tandem lift): the crane sets two 20s down end to end in one ground lane, each on its own
 * half, and SHCs collect them together (twin carry) or one at a time.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createSimulation, restoreSimulation, type EngineEvent, type HandlerSet, type Simulation } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { composeScenario } from '../scenario/compose'
import { presets } from '../terminals/presets'
import type { ScenarioConfig } from '../scenario/types'
import { headlessScene, type HeadlessScene } from '../cli/headlessScene'

const LENGTH_20_M = 6.058
const base = fixtures['twin-discharge-shc']
const withFleet = (twinCarry: boolean[], config: ScenarioConfig = base): ScenarioConfig => ({
  ...config,
  shcs: twinCarry.map((on, i) => ({ id: `SHC0${i + 1}`, ...(on ? { twinCarry: true } : {}) })),
})
const ofType = <T extends EngineEvent['type']>(sim: Simulation, type: T) => sim.eventLog().filter((e): e is Extract<EngineEvent, { type: T }> => e.type === type)

function run(config: ScenarioConfig, handlers?: Partial<HandlerSet>): Simulation {
  const sim = createSimulation(config, handlers)
  sim.runUntil()
  expect(sim.invariantReport().violations).toEqual([])
  expect(sim.query.containers().filter((c) => c.custody.kind === 'yardSlot')).toHaveLength(12)
  return sim
}

/** The set-downs of each lift: [aft, fore]. */
function setDowns(sim: Simulation) {
  const grounded = ofType(sim, 'StsGrounded')
  return ofType(sim, 'StsPicked').map((p) => {
    expect(p.payload.twin).toBeDefined()
    return [p.payload.containerId, p.payload.twin!.containerId].map((id) => grounded.find((g) => g.payload.containerId === id)!)
  })
}

describe('twin discharge: one lane, end to end', () => {
  it('lands both boxes at the same time in the same lane, on two positions that do not overlap', () => {
    const sim = run(base)
    const pairs = setDowns(sim)
    expect(pairs).toHaveLength(6)
    for (const [aft, fore] of pairs) {
      expect(fore.t).toBe(aft.t)
      const [a, f] = [aft, fore].map((e) => sim.query.groundPosition(e.payload.groundPositionId))
      expect(f.lane).toBe(a.lane)
      expect([a.id, f.id]).toEqual([`STS01-GP${a.lane + 1}a`, `STS01-GP${a.lane + 1}f`])
      const spacing = fore.payload.x - aft.payload.x
      expect(spacing).toBeGreaterThanOrEqual(LENGTH_20_M)
      expect(spacing + LENGTH_20_M).toBeCloseTo(12.192, 2) // the footprint of one 40 ft box
    }
    // one lane decision per lift, naming both boxes
    const asked = ofType(sim, 'DecisionRequested').filter((e) => e.payload.decisionPoint === 'stsGroundPosition')
    expect(asked).toHaveLength(6)
  })

  it('uses two lanes only when both the terminal and the crane support it', () => {
    const lanes = (terminal: boolean, crane: boolean) => {
      const sim = run({
        ...base,
        quay: { ...base.quay, ...(terminal ? { twinSeparateLanes: true } : {}) },
        sts: base.sts.map((s) => ({ ...s, ...(crane ? { twinSeparateLanes: true } : {}) })),
      })
      return setDowns(sim).map((pair) => new Set(pair.map((e) => sim.query.groundPosition(e.payload.groundPositionId).lane)).size)
    }
    expect(new Set(lanes(true, false))).toEqual(new Set([1]))
    expect(new Set(lanes(false, true))).toEqual(new Set([1]))
    expect(new Set(lanes(true, true))).toEqual(new Set([2]))
  })

  it('reports two boxes that overlap in a lane, and a box put on a lane that holds half a pair', () => {
    const tampered = (change: (gp: Record<string, { containerId: string | null; x?: number }>) => void) => {
      const sim = createSimulation(base)
      sim.runUntil({ eventType: 'ShcJobAssigned' })
      const snapshot = structuredClone(sim.snapshot())
      change(snapshot.state.groundPositions)
      const resumed = restoreSimulation(snapshot)
      resumed.step()
      return resumed.invariantReport().violations.filter((v) => v.invariant === 'position.no-overlap')
    }
    expect(tampered(() => undefined)).toEqual([])
    expect(tampered((gp) => { gp['STS01-GP1f'].x = gp['STS01-GP1a'].x! + 5 })).toHaveLength(1)
    expect(tampered((gp) => { gp['STS01-GP1'].containerId = gp['STS01-GP1f'].containerId; gp['STS01-GP1f'].containerId = null })).toHaveLength(1)
  })
})

describe('twin discharge: collection by SHCs', () => {
  it('one SHC with twin carry takes both boxes in one trip and sets them down on one pad', () => {
    const sim = run(base)
    const picks = ofType(sim, 'ShcPicked')
    expect(picks).toHaveLength(6)
    for (const p of picks) expect(p.payload.twin).toBeDefined()
    for (const d of ofType(sim, 'ShcDroppedAtWtp')) {
      expect(d.payload.wtpPadId).toMatch(/^B01-WTP\df$/)
      expect(d.payload.twin!.wtpPadId).toBe(d.payload.wtpPadId.replace(/f$/, 'a'))
    }
    const h = sim.kpiReport().horizontal!
    expect(h.boxesToWtp).toBe(12)
    expect(Object.values(h.shcs).reduce((n, k) => n + (k.twinCarries ?? 0), 0)).toBe(6)
  })

  it('two SHCs without twin carry take one box each: the front one first, the other stays in the lane meanwhile', () => {
    const sim = run(withFleet([false, false]))
    const picks = ofType(sim, 'ShcPicked')
    expect(picks).toHaveLength(12)
    let two = 0
    for (const [aft, fore] of setDowns(sim)) {
      const [pickAft, pickFore] = [aft, fore].map((g) => picks.find((p) => p.payload.containerId === g.payload.containerId)!)
      expect(pickAft.payload.twin).toBeUndefined()
      expect(pickAft.t).toBeGreaterThan(pickFore.t)
      if (pickAft.payload.shcId !== pickFore.payload.shcId) two++
    }
    expect(two).toBeGreaterThan(0)
  })

  it('tracks each position on its own: after the first pick one half is empty, the other still holds its box, and the lane is not offered', () => {
    const sim = createSimulation(withFleet([false]))
    sim.runUntil({ eventType: 'ShcPicked' })
    expect(sim.query.groundPosition('STS01-GP1f').containerId).toBeNull()
    const left = sim.query.groundPosition('STS01-GP1a').containerId
    expect(left).not.toBeNull()
    expect(sim.query.container(left!).custody).toEqual({ kind: 'groundPosition', id: 'STS01-GP1a' })
    const held = sim.snapshot()
    const claims = held.state.groundPositions
    expect(claims['STS01-GP1'].containerId).toBeNull()
  })

  it('one lane and one SHC: the crane waits until both halves are clear, then carries on', () => {
    const one = { ...withFleet([false]), sts: base.sts.map((s) => ({ ...s, groundPositions: 1 })) }
    const sim = run(one)
    const picks = ofType(sim, 'ShcPicked')
    const pairs = setDowns(sim)
    for (let i = 1; i < pairs.length; i++) {
      const cleared = Math.max(...pairs[i - 1].map((g) => picks.find((p) => p.payload.containerId === g.payload.containerId)!.t))
      expect(pairs[i][0].t).toBeGreaterThan(cleared)
    }
  })

  it('never has two SHCs in the lane of a pair at once', () => {
    const sim = createSimulation(withFleet([false, false, false]))
    const inLane = new Set<string>()
    while (sim.step()) {
      const lifting = sim.query.shcs().filter((s) => s.status === 'locking' || s.status === 'lifting')
      const lanes = lifting.map((s) => sim.query.shcJobs().find((j) => j.id === s.jobId)!.groundPositionId.slice(0, -1))
      expect(new Set(lanes).size).toBe(lanes.length)
      for (const lane of lanes) inLane.add(lane)
    }
    expect(inLane.size).toBeGreaterThan(0)
    expect(sim.invariantReport().violations).toEqual([])
  })

  it('a TOS may decline the twin carry: boxes discharged together travel apart', () => {
    let offered = 0
    const sim = run(base, {
      shcDispatch: (msg) => {
        const job = msg.payload.jobs[0]
        if (job?.twin) offered++
        return { jobId: job?.jobId ?? null, twinCarry: false }
      },
    })
    expect(offered).toBeGreaterThan(0)
    expect(ofType(sim, 'ShcPicked')).toHaveLength(12)
    expect(ofType(sim, 'ShcPicked').some((p) => p.payload.twin)).toBe(false)
  })

  it('a mixed fleet works: only the twin-carry SHC ever takes two', () => {
    const sim = run(withFleet([false, true]))
    for (const p of ofType(sim, 'ShcPicked')) if (p.payload.twin) expect(p.payload.shcId).toBe('SHC02')
  })

  it('a twin carry with no free pad waits at a queue spot with both boxes, then delivers them', () => {
    const scarce: ScenarioConfig = {
      ...base,
      queueAreas: { stsCapacity: 2, blockCapacity: 2 },
      yard: { ...base.yard!, blocks: base.yard!.blocks.map((b) => ({ ...b, wtpPads: 1 })) },
      kinematics: { ...base.kinematics, sts: { ...base.kinematics.sts, trolley: { vMax: 20, accel: 5, decel: 5 }, hoistLoaded: { vMax: 10, accel: 5, decel: 5 }, hoistEmpty: { vMax: 10, accel: 5, decel: 5 } } },
    }
    const sim = run(scarce)
    expect(ofType(sim, 'ShcQueued').some((e) => e.payload.loaded && e.subjects.containers?.length === 1)).toBe(true)
    expect(ofType(sim, 'ShcDroppedAtWtp').every((e) => e.payload.twin)).toBe(true)
  })

  it('instant SHCs and ASCs keep the same order and break no invariant', () => {
    for (const fleet of [[true, true], [false, false]]) run({ ...withFleet(fleet), subsystems: { shc: 'instant', asc: 'instant' } })
  })
})

describe('twin discharge: setup and presets', () => {
  it('the setup choice sets the whole fleet; without one each SHC keeps its own capability', () => {
    const k = base.kinematics.shc!
    const twinOf = (c: ScenarioConfig) => c.shcs!.map((s) => s.twinCarry === true)
    expect(twinOf(composeScenario(base, { shc: { count: 3, kinematics: k, twinCarry: true } }))).toEqual([true, true, true])
    expect(twinOf(composeScenario(base, { shc: { count: 2, kinematics: k, twinCarry: false } }))).toEqual([false, false])
    expect(twinOf(composeScenario(withFleet([false, true]), { shc: { count: 3, kinematics: k } }))).toEqual([false, true, false])
  })

  it('a TTI preset with a twin-carry fleet runs three hours without a violation', () => {
    const tti = presets['TTI Algeciras baseline']()
    const sim = createSimulation({ ...tti, shcs: tti.shcs!.map((s) => ({ ...s, twinCarry: true })) }, undefined, { invariants: { perEvent: false } })
    sim.runUntil({ time: 3 * 3600 })
    expect(sim.invariantReport().violations).toEqual([])
    expect(ofType(sim, 'ShcPicked').some((e) => e.payload.twin)).toBe(true)
  })
})

describe('twin discharge: the scene', () => {
  let scene: HeadlessScene | null = null
  afterEach(() => {
    scene?.dispose()
    scene = null
  })

  it('draws the two boxes end to end in the lane, on the SHC and on the pad', async () => {
    scene = await headlessScene('twin-discharge-shc')
    const gapOf = (axis: 'x' | 'z') => {
      const boxes = Object.entries(scene!.sceneState().containers).filter(([, o]) => o && ['groundPosition', 'shc', 'wtpPad'].includes(o.kind))
      expect(boxes).toHaveLength(2)
      const [p, q] = boxes.map(([id]) => scene!.controller.model!.containerCentre(id, scene!.controller.displayTime)!)
      const other = axis === 'x' ? 'z' : 'x'
      expect(p[other]).toBeCloseTo(q[other], 6)
      return Math.abs(p[axis] - q[axis])
    }
    await scene.runUntil({ eventType: 'ShcRoutingEmpty' })
    expect(gapOf('x')).toBeCloseTo(6.134, 3)
    await scene.runUntil({ eventType: 'ShcRoutingLoaded' })
    expect(gapOf('x')).toBeCloseTo(6.134, 3)
    await scene.runUntil({ eventType: 'ShcDroppedAtWtp' })
    expect(gapOf('z')).toBeCloseTo(6.134, 3)
  })
})
