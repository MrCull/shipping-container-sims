/**
 * #454: a motion leg may carry an explicit reverse mark. The scene model backs a marked leg up whatever its angle to
 * the heading, and falls back to the old 135 degree rule for an unmarked leg. The engine marks the legs it drives in
 * reverse (a truck leaving a transfer stall or a holding position, an SHC clearing a WTP pad). Driven with the same
 * Delta the worker sends, and a fixture run read through `sim.query`.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, planSegment, type Axis, type EngineEvent, type MotionSegment } from '../engine'
import { SceneModel } from '../modules/sceneModel'
import { fixtures } from '../scenario/fixtures'
import { emptyDelta } from './delta'

const config = fixtures['dual-truck-transaction']
const TRUCK = 'T1'
const PROFILE = { vMax: 8, accel: 2, decel: 2 }

function seg(axis: Axis, from: number, to: number, t0: number, reverse = false): MotionSegment {
  const s = planSegment(TRUCK, axis, from, to, t0, PROFILE)
  if (reverse) s.reverse = true
  return s
}

function drive(segments: MotionSegment[]): SceneModel {
  const m = new SceneModel(config)
  m.apply(emptyDelta({ motion: [{ entityId: TRUCK, segments }], entities: [{ kind: 'truck', id: TRUCK, t: 0, status: 'in-lane' }] }))
  return m
}

const mid = (s: MotionSegment) => (s.t0 + s.t1) / 2

describe('reverse mark in the scene model', () => {
  it('backs a marked straight leg up: reversing, wheels rolling backwards, heading kept', () => {
    const p0 = new SceneModel(config).truckPose(TRUCK, 0)
    const east = seg('x', p0.x, p0.x + 40, 0)
    const back = seg('x', p0.x + 40, p0.x + 10, east.t1 + 2, true)
    const m = drive([east, back])
    expect(m.isReversing(TRUCK, mid(back))).toBe(true)
    const during = m.truckPose(TRUCK, mid(back))
    expect(during.yaw).toBe(0)
    expect(during.steerRad).toBe(0)
    expect(during.odometerM).toBeLessThan(40)
    expect(m.truckPose(TRUCK, back.t1 + 1).odometerM).toBeCloseTo(10, 6)
  })

  it('keeps the old rule for an unmarked leg: a reversal is backed up, a 90 degree turn is driven forwards', () => {
    const p0 = new SceneModel(config).truckPose(TRUCK, 0)
    const east = seg('x', p0.x, p0.x + 40, 0)
    const back = seg('x', p0.x + 40, p0.x + 10, east.t1 + 2)
    const north = seg('z', p0.z, p0.z + 20, back.t1 + 2)
    const m = drive([east, back, north])
    expect(m.isReversing(TRUCK, mid(east))).toBe(false)
    expect(m.isReversing(TRUCK, mid(back))).toBe(true)
    expect(m.truckPose(TRUCK, mid(back)).yaw).toBe(0)
    expect(m.isReversing(TRUCK, mid(north))).toBe(false)
    expect(m.truckPose(TRUCK, north.t1 + 1).yaw).toBeCloseTo(-Math.PI / 2, 6) // cab towards +Z
    expect(m.truckPose(TRUCK, north.t1 + 1).odometerM).toBeCloseTo(10 + 20, 6)
  })

  it('backs a marked 90 degree leg up, which the 135 degree rule would drive forwards: tail first, rolling backwards', () => {
    const p0 = new SceneModel(config).truckPose(TRUCK, 0)
    const east = seg('x', p0.x, p0.x + 40, 0)
    const north = seg('z', p0.z, p0.z + 20, east.t1 + 2, true)
    const m = drive([east, north])
    expect(m.isReversing(TRUCK, mid(north))).toBe(true)
    const after = m.truckPose(TRUCK, north.t1 + 1)
    expect(after.yaw).toBeCloseTo(Math.PI / 2, 6) // cab towards -Z, tail leading towards +Z
    expect(after.odometerM).toBeCloseTo(40 - 20, 6)
  })
})

describe('the reverse into a transfer stall swings across the corner (#456)', () => {
  // backing in: west along the road (tail first, the cab still facing east), then down the spur towards -Z
  const legsIn = () => {
    const p0 = new SceneModel(config).truckPose(TRUCK, 0)
    const east = seg('x', p0.x, p0.x + 60, 0)
    const west = seg('x', p0.x + 60, p0.x + 45, east.t1 + 10, true)
    const spur = seg('z', p0.z, p0.z - 12, west.t1, true)
    const out = seg('z', p0.z - 12, p0.z, spur.t1 + 120)
    return { east, west, spur, out }
  }

  it('gives a continuous yaw that swings over the corner, ends with the cab facing the road, and is reversing throughout', () => {
    const { east, west, spur, out } = legsIn()
    const m = drive([east, west, spur, out])
    let prev = m.truckPose(TRUCK, west.t0).yaw
    for (let t = west.t0; t <= spur.t1; t += 0.05) {
      const yaw = m.truckPose(TRUCK, t).yaw
      expect(Math.abs(yaw - prev), `t=${t.toFixed(2)}`).toBeLessThan(0.05)
      prev = yaw
      if (t > west.t0 + 0.01 && t < spur.t1 - 0.01) expect(m.isReversing(TRUCK, t), `t=${t.toFixed(2)}`).toBe(true)
    }
    // the swing starts before the corner and is not done at it
    expect(m.truckPose(TRUCK, west.t0 + 1).yaw).toBe(0)
    const atCorner = m.truckPose(TRUCK, west.t1).yaw
    expect(atCorner).toBeLessThan(-0.1)
    expect(atCorner).toBeGreaterThan(-Math.PI / 2 + 0.1)
    expect(m.truckPose(TRUCK, west.t1 - 0.5).yaw).toBeLessThan(0)
    // in the stall: cab towards the road (+Z), wheels rolled backwards the whole way in
    const parked = m.truckPose(TRUCK, spur.t1 + 1)
    expect(parked.yaw).toBeCloseTo(-Math.PI / 2, 6)
    expect(parked.steerRad).toBe(0)
    expect(parked.odometerM).toBeCloseTo(60 - 15 - 12, 6)
    // the drive out is forwards, cab first, with no turn
    expect(m.isReversing(TRUCK, (out.t0 + out.t1) / 2)).toBe(false)
    expect(m.truckPose(TRUCK, (out.t0 + out.t1) / 2).yaw).toBeCloseTo(-Math.PI / 2, 6)
  })

  it('draws an engine truck backed into its stall with the cab facing the road', () => {
    const legs = runLegs('dual-truck-transaction')
    const m = new SceneModel(fixtures['dual-truck-transaction'])
    m.apply(emptyDelta({ motion: Object.entries(legs).map(([entityId, segments]) => ({ entityId, segments })) }))
    const truck = Object.keys(legs).find((id) => /^T\d+$/.test(id)) as string
    const marked = legs[truck].filter((s) => s.reverse)
    expect(marked.map((s) => s.axis)).toEqual(['x', 'z'])
    const [west, spur] = marked
    let prev = m.truckPose(truck, west.t0).yaw
    for (let t = west.t0; t <= spur.t1; t += 0.1) {
      const yaw = m.truckPose(truck, t).yaw
      expect(Math.abs(yaw - prev), `t=${t.toFixed(2)}`).toBeLessThan(0.05)
      prev = yaw
    }
    expect(m.truckPose(truck, spur.t1 + 1).yaw).toBeCloseTo(-Math.PI / 2, 6)
  })
})

/** Every drive leg of a fixture run, by entity, as the events carry them. */
function runLegs(fixture: string): Record<string, MotionSegment[]> {
  const sim = createSimulation(fixtures[fixture])
  const byEntity: Record<string, MotionSegment[]> = {}
  sim.subscribe((ev: EngineEvent) => {
    for (const s of (ev.payload as { segments?: MotionSegment[] }).segments ?? []) (byEntity[s.entityId] ??= []).push(s)
  })
  sim.runUntil()
  return byEntity
}

/** For each X/Z leg: whether the scene model backs it up, and the heading half-way and after it. */
function drawn(fixture: string, byEntity: Record<string, MotionSegment[]>, strip: boolean) {
  const m = new SceneModel(fixtures[fixture])
  const motion = Object.entries(byEntity).map(([entityId, segs]) => ({
    entityId,
    segments: segs.map((s) => {
      if (!strip) return s
      const rest = { ...s }
      delete rest.reverse
      return rest
    }),
  }))
  m.apply(emptyDelta({ motion }))
  const out: string[] = []
  for (const [id, segs] of Object.entries(byEntity)) {
    const truck = /^T\d+$/.test(id)
    for (const s of segs) {
      if ((s.axis !== 'x' && s.axis !== 'z') || s.from === s.to) continue
      const yaw = (t: number) => (truck ? m.truckPose(id, t).yaw : m.shcPose(id, t).yaw).toFixed(6)
      const backing = m.isReversing(id, (s.t0 + s.t1) / 2)
      // every truck leg backed along carries the mark. An SHC also backs out of its parking spot and on from a pad
      // clearing into its next trip; those stay unmarked and keep the old rule (drawn as before)
      if (!strip && truck) expect(backing, `${id} leg at ${s.t0}`).toBe(s.reverse === true)
      out.push(`${id}@${s.t0}:${backing}:${yaw((s.t0 + s.t1) / 2)}:${yaw(s.t1)}`)
    }
  }
  return out
}

describe('reverse mark on the engine legs', () => {
  it('shc-1sts-2shc-1wtp: an SHC clearing its WTP pad is marked, and the scene draws exactly what the 135 degree rule drew', () => {
    const legs = runLegs('shc-1sts-2shc-1wtp')
    expect(Object.values(legs).flat().some((s) => s.reverse && /^SHC/.test(s.entityId))).toBe(true)
    expect(drawn('shc-1sts-2shc-1wtp', legs, false)).toEqual(drawn('shc-1sts-2shc-1wtp', legs, true))
  })

  // #455: trucks back into their stall round a 90 degree corner the old rule would drive forwards, so only the marks say it
  for (const fixture of ['dual-truck-transaction', 'truck-holding-overflow']) {
    it(`${fixture}: the scene backs a truck up exactly along its marked legs`, () => {
      const legs = runLegs(fixture)
      expect(Object.values(legs).flat().some((s) => s.reverse && /^T\d+$/.test(s.entityId))).toBe(true)
      drawn(fixture, legs, false)
    })
  }

  it('a truck sent on from holding backs out of the holding spur first, and one from the gate drives off forwards', () => {
    const sim = createSimulation(fixtures['truck-holding-overflow'])
    const held = new Set<string>()
    const firstLegs: { held: boolean; seg: MotionSegment }[] = []
    sim.subscribe((ev: EngineEvent) => {
      const p = ev.payload as { truckId?: string; segments?: MotionSegment[] }
      if (ev.type === 'TruckAtHolding') held.add(p.truckId as string)
      if (ev.type === 'TruckReversingIntoStall') firstLegs.push({ held: held.has(p.truckId as string), seg: (p.segments ?? [])[0] })
    })
    sim.runUntil()
    expect(firstLegs.some((l) => l.held)).toBe(true)
    expect(firstLegs.some((l) => !l.held)).toBe(true)
    for (const l of firstLegs) expect(l.seg.reverse === true, l.seg.entityId).toBe(l.held)
  })
})
