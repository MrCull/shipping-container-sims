/**
 * #614: trucks keep apart in the queue before the gate, on their way into it and on their way from it to a gate lane. Checked on the
 * trucks as they are drawn (`SceneModel.truckPose`): trailer and cab, not just centres.
 */
import { describe, expect, it } from 'vitest'
import { arrivalDrive, landsideGraphOf, moveUpDrive, positionAt, QUEUE_GAP_M, QUEUE_PITCH_M, queueSlotAt, type MotionSegment, type QueueDrive } from '../engine'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { presets } from '../terminals/presets'
import { PEAK_DAY_PRESET_NAME, TTI_2028_PEAK_DAY_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { truckOverlaps } from './truckOverlaps'

/** Every overlap of two trucks before the kiosks, and the most trucks seen there. */
function overlapsBeforeGate(config: ScenarioConfig, until: number) {
  const { gate, inLanes } = landsideGraphOf(config)
  const laneEdge = Math.max(...inLanes.map((l) => Math.abs(l.x - gate.queueX))) + 1
  return truckOverlaps(config, until, (pose) => pose.z >= gate.kioskZ - 1 && (Math.abs(pose.x - gate.queueX) < laneEdge || pose.z > gate.queueHeadZ + 100))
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
