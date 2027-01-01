/** Trucks drawn through each other (#614, #622): checked on the trucks as the 3D view has them (`SceneModel.truckPose`), trailer and cab, not just centres. */
import { createSimulation, isCassetteId, isCassetteTractorId, KINGPIN_M, type MotionSegment } from '../engine'
import { SceneModel, type TruckPose } from '../modules/sceneModel'
import type { ScenarioConfig } from '../scenario/types'
import { emptyDelta } from './delta'

/** Measured off the model, on purpose not the engine's own figures. Trailer and tractor (m along the truck from its centre, and from the fifth wheel), and half its width. */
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

/** Runs the scenario and returns every overlap of two trucks drawn where `where` says, once a second up to `until`, and the most trucks seen there. */
export function truckOverlaps(config: ScenarioConfig, until: number, where: (pose: TruckPose, id: string) => boolean): { overlaps: string[]; most: number } {
  const sim = createSimulation(config, undefined, { invariants: { enabled: false } })
  // the model only draws the trucks here: planning the pre-filled yard a second time for it took 4 s of London Gateway's 25
  const model = new SceneModel(config.yardStart ? { ...config, yardStart: { mode: 'empty' } } : config)
  const sent = new Map<string, readonly MotionSegment[]>()
  const under: Record<string, { t: number; cassetteId: string }[]> = {}
  /** A tractor stands or drives under a cassette: the one it goes to, or the one it left last (at the start: the one it stands at). */
  const belongs = (id: string, other: string, t: number) => {
    if (!isCassetteTractorId(id) || !isCassetteId(other)) return false
    const sofar = (under[id] ?? []).filter((u) => u.t <= t)
    const [a, b] = [model.truckPose(id, 0), model.truckPose(other, 0)]
    return sofar.slice(-2).some((u) => u.cassetteId === other) || (sofar.length < 2 && Math.hypot(a.x - b.x, a.z - b.z) < 1)
  }
  sim.subscribe((e) => {
    if (!e.type.startsWith('Truck') && !e.type.startsWith('Cassette')) return
    // a tractor under a cassette drives as the cassette does, as the worker tells the 3D view
    for (const t of sim.query.cassetteTractors()) {
      const motion = t.status === 'towing' ? sim.query.truck(t.cassetteId!).motion : t.motion
      if (e.type === 'CassetteTractorAssigned' && e.payload.tractorId === t.id) (under[t.id] ??= []).push({ t: e.t, cassetteId: e.payload.cassetteId })
      if (sent.get(t.id) === motion || motion.length === 0) continue
      sent.set(t.id, motion)
      model.apply(emptyDelta({ motion: [{ entityId: t.id, segments: motion.map((m) => ({ ...m, entityId: t.id })) }], entities: [{ kind: 'truck', id: t.id, t: e.t, status: t.status }] }))
    }
    for (const t of sim.query.trucks()) {
      if (sent.get(t.id) === t.motion || t.motion.length === 0) continue
      sent.set(t.id, t.motion)
      const loadSize = sim.query.container(t.legs[0].containerId).size
      model.apply(emptyDelta({ motion: [{ entityId: t.id, segments: t.motion.map((m) => ({ ...m })) }], entities: [{ kind: 'truck', id: t.id, t: e.t, status: t.status, loadSize }] }))
    }
    if (e.type === 'TruckDeparted') model.apply(emptyDelta({ entities: [{ kind: 'truck', id: e.payload.truckId, t: e.t, status: 'gone' }] }))
  })
  sim.runUntil({ time: until })
  const overlaps: string[] = []
  let most = 0
  for (let t = 0; t < until; t++) {
    const here = model.truckIds
      .map((id) => ({ id, pose: model.truckPose(id, t) }))
      .filter(({ id, pose }) => pose.visible && where(pose, id))
      .map((x) => ({ ...x, parts: bodies(x.pose).slice(0, isCassetteId(x.id) ? 1 : 2) })) // the tractor under a cassette is a vehicle of its own
    most = Math.max(most, here.length)
    here.forEach((a, i) => {
      for (const b of here.slice(i + 1)) {
        if (Math.hypot(a.pose.x - b.pose.x, a.pose.z - b.pose.z) > 30 || belongs(a.id, b.id, t) || belongs(b.id, a.id, t)) continue
        const into = Math.max(...a.parts.flatMap((p) => b.parts.map((q) => depth(p, q))))
        if (into > 0.05) overlaps.push(`${a.id} and ${b.id} at ${t} s: ${into.toFixed(1)} m`)
      }
    })
  }
  return { overlaps, most }
}
