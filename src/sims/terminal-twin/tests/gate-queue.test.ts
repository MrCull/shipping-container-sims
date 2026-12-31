/**
 * #614: trucks keep apart in the queue before the gate, on their way into it and on their way from it to a gate lane. Checked on the
 * trucks as they are drawn (`SceneModel.truckPose`): trailer and cab, not just centres.
 */
import { describe, expect, it } from 'vitest'
import { arrivalDrive, createSimulation, landsideGraphOf, moveUpDrive, positionAt, QUEUE_GAP_M, QUEUE_PITCH_M, queueSlotAt, type MotionSegment, type QueueDrive } from '../engine'
import { SceneModel, type TruckPose } from '../modules/sceneModel'
import { KINGPIN_M } from '../modules/truckPath'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { presets } from '../terminals/presets'
import { PEAK_DAY_PRESET_NAME, TTI_2028_PEAK_DAY_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { emptyDelta } from './delta'

/** The model's trailer and tractor (m along the truck from its centre, and from the fifth wheel), and half its width. */
const TRAILER = [-6.6, 6.2]
const TRACTOR = [-0.9, 4.8]
const HALF_WIDTH_M = 1.275

interface Body { cos: number; sin: number; corners: [number, number][] }

function body(x: number, z: number, yaw: number, [rear, front]: number[]): Body {
  const [cos, sin] = [Math.cos(yaw), -Math.sin(yaw)]
  const corners = [[rear, -1], [rear, 1], [front, 1], [front, -1]].map(([a, side]): [number, number] => [x + a * cos - side * HALF_WIDTH_M * sin, z + a * sin + side * HALF_WIDTH_M * cos])
  return { cos, sin, corners }
}

function bodies(p: TruckPose): Body[] {
  const at = (m: number) => [p.x + Math.cos(p.yaw) * (p.loadOffsetM + m), p.z - Math.sin(p.yaw) * (p.loadOffsetM + m)] as const
  return [body(...at(0), p.yaw, TRAILER), body(...at(KINGPIN_M), p.yaw + p.articulationRad, TRACTOR)]
}

/** How far two bodies are in each other (m); 0 or less = clear. */
function depth(a: Body, b: Body): number {
  let least = Infinity
  for (const { cos, sin } of [a, b])
    for (const [ux, uz] of [[cos, sin], [-sin, cos]]) {
      const [pa, pb] = [a, b].map((q) => q.corners.map(([x, z]) => x * ux + z * uz))
      least = Math.min(least, Math.max(...pa) - Math.min(...pb), Math.max(...pb) - Math.min(...pa))
    }
  return least
}

/** Runs the scenario and returns every overlap of two trucks before the kiosks, once a second, and the most trucks seen there. */
function overlapsBeforeGate(config: ScenarioConfig, until: number): { overlaps: string[]; most: number } {
  const sim = createSimulation(config, undefined, { invariants: { enabled: false } })
  const model = new SceneModel(config)
  const sent = new Map<string, readonly MotionSegment[]>()
  sim.subscribe((e) => {
    if (!e.type.startsWith('Truck')) return
    for (const t of sim.query.trucks()) {
      if (sent.get(t.id) === t.motion || t.motion.length === 0) continue
      sent.set(t.id, t.motion)
      const loadSize = sim.query.container(t.legs[0].containerId).size
      model.apply(emptyDelta({ motion: [{ entityId: t.id, segments: t.motion.map((m) => ({ ...m })) }], entities: [{ kind: 'truck', id: t.id, t: e.t, status: t.status, loadSize }] }))
    }
    if (e.type === 'TruckDeparted') model.apply(emptyDelta({ entities: [{ kind: 'truck', id: e.payload.truckId, t: e.t, status: 'gone' }] }))
  })
  sim.runUntil({ time: until })
  const { gate, inLanes } = landsideGraphOf(config)
  const laneEdge = Math.max(...inLanes.map((l) => Math.abs(l.x - gate.queueX))) + 1
  const overlaps: string[] = []
  let most = 0
  for (let t = 0; t < until; t++) {
    const here = model.truckIds
      .map((id) => ({ id, pose: model.truckPose(id, t) }))
      .filter(({ pose }) => pose.visible && pose.z >= gate.kioskZ - 1 && (Math.abs(pose.x - gate.queueX) < laneEdge || pose.z > gate.queueHeadZ + 100))
      .map((x) => ({ ...x, parts: bodies(x.pose) }))
    most = Math.max(most, here.length)
    here.forEach((a, i) => {
      for (const b of here.slice(i + 1)) {
        const into = Math.max(...a.parts.flatMap((p) => b.parts.map((q) => depth(p, q))))
        if (into > 0.05) overlaps.push(`${a.id} and ${b.id} at ${t} s: ${into.toFixed(1)} m`)
      }
    })
  }
  return { overlaps, most }
}

type Landside = NonNullable<ScenarioConfig['landside']>

/** `n` trucks turning up every `gapS` seconds at a gate with `inLanes` lanes. */
const burst = (n: number, gapS: number, inLanes: number, more: Partial<Landside> = {}): ScenarioConfig => {
  const base = fixtures['truck-gate-queue']
  const landside = base.landside as Landside
  const scripted = Array.from({ length: n }, (_, i) => ({ atS: 100 + i * gapS, transaction: 'dropEmpty' as const }))
  return { ...base, landside: { ...landside, ...more, gate: { ...landside.gate, inLanes }, scripted } }
}

describe('trucks before the gate', () => {
  it.each([
    ['a burst longer than the road up to one gate lane', () => burst(16, 1, 1), 900, 14],
    ['six gate lanes, a truck every few seconds', () => burst(24, 6, 6), 900, 8],
    ['off an access road, with the queue round the corner', () => burst(20, 4, 2, { accessRoad: { z: 330, fromX: 400 } }), 900, 12],
    ['trucks held outside', () => fixtures['truck-holding-overflow'], 4200, 4],
    ['TTI 2028, peak day', () => presets[TTI_2028_PEAK_DAY_PRESET_NAME]({ movesScale: 0.1 }), 2400, 5],
  ] as const)('never drive into each other: %s', (_name, build, until, atLeast) => {
    const { overlaps, most } = overlapsBeforeGate(build(), until)
    expect(most).toBeGreaterThanOrEqual(atLeast) // the case is what it says it is
    expect(overlaps).toEqual([])
  })
})

describe('a drive in the queue', () => {
  const graph = landsideGraphOf(presets[PEAK_DAY_PRESET_NAME]())
  const plan = (ahead: MotionSegment[][], now = 0): QueueDrive => ({ id: 'T', now, drive: { vMax: 8, accel: 1, decel: 1.5 }, corner: { radiusM: 12, lateralAccel: 1.5 }, instant: false, ahead })
  const last = (motion: MotionSegment[], axis: 'x' | 'z') => motion.filter((s) => s.axis === axis).at(-1)!

  it('leaves the turn off the access road free, and one truck length and more between two slots', () => {
    const slots = Array.from({ length: 20 }, (_, i) => queueSlotAt(graph, i))
    const corner = { x: graph.gate.queueX, z: graph.access!.z }
    for (const s of slots) expect(Math.abs(s.x - corner.x) + Math.abs(s.z - corner.z)).toBeGreaterThanOrEqual(11)
    slots.slice(1).forEach((s, i) => expect(Math.abs(s.x - slots[i].x) + Math.abs(s.z - slots[i].z)).toBeGreaterThanOrEqual(QUEUE_PITCH_M))
  })

  it('starts behind a truck that turned up in the same second', () => {
    const first = arrivalDrive(graph, 0, plan([]))
    const second = arrivalDrive(graph, 1, plan([first]))
    expect(first[0].from).toBe(graph.access!.fromX)
    expect(second[0].from - first[0].from).toBeGreaterThanOrEqual(QUEUE_GAP_M)
  })

  it('waits for a truck in front that has not moved yet', () => {
    const inFront = moveUpDrive(graph, arrivalDrive(graph, 1, plan([])), 0, false, plan([], 1000))
    const late = inFront.map((s) => ({ ...s, t0: s.t0 + 30, t1: s.t1 + 30 }))
    const behind = moveUpDrive(graph, arrivalDrive(graph, 2, plan([])), 1, false, plan([late], 1000))
    expect(behind[0].t0).toBeGreaterThan(1030 - 1)
    for (let t = 1000; t < 1100; t++) expect(positionAt(behind[0], t) - positionAt(late[0], t)).toBeGreaterThanOrEqual(QUEUE_GAP_M - 1e-6)
  })

  it('takes a truck that may go ahead past the others, beside them all the way to the head', () => {
    const queued = arrivalDrive(graph, 9, plan([]))
    const past = moveUpDrive(graph, queued, 0, true, plan([], 1000))
    // out of the file first, on the driver's left, then round the outside of the turn
    expect(past.map((s) => s.axis)).toEqual(['z', 'x', 'z'])
    expect(past[0].to - past[0].from).toBeCloseTo(4.7, 6)
    expect(last(past, 'x').to).toBeCloseTo(graph.gate.queueX - 4.7, 6)
    expect(last(past, 'z').to).toBe(graph.gate.queueHeadZ)
  })
})
