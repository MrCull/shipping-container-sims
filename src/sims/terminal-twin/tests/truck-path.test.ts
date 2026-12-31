/**
 * The curve trucks are drawn along (`modules/truckPath.ts`) and the trucks on it, over real engine runs: no jumps, no
 * turning on the spot, the trailer behind the cab, and exactly the engine's place wherever a truck stands.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, landsideGraphOf, ROAD_HALF_WIDTH_M, TRUCK_FRONT_M, type MotionSegment } from '../engine'
import { SceneModel, TRUCK_BOX20_OFFSET_M } from '../modules/sceneModel'
import { TRUCK } from '../modules/equipmentDims'
import { SHELTER_M, shelterAt } from '../modules/truckPlaceSigns'
import { BOGIE_M, FRONT_AXLE_M, KINGPIN_M, roundedPath, truckOnPath } from '../modules/truckPath'
import { presets } from '../terminals/presets'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import truckMeta from '../assets/models/trucks/truck-cab-high.meta.json'
import { TTI_2028_PRESET_NAME, TTI_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { emptyDelta } from './delta'
import { atBlockEnds } from './blockEnds'

describe('roundedPath', () => {
  it('turns a corner on a quarter circle and keeps to the legs elsewhere', () => {
    const p = roundedPath([{ x: 0, z: 0 }, { x: 30, z: 0 }, { x: 30, z: 40 }])
    expect(p.length).toBe(70)
    expect(p.at(10)).toMatchObject({ x: 10, straight: true })
    const mid = p.at(30)
    expect(mid.yaw).toBeCloseTo(-Math.PI / 4, 9)
    expect(Math.hypot(mid.x - 18, mid.z - 12)).toBeCloseTo(12, 9)
    expect(p.at(60)).toMatchObject({ x: 30, straight: true })
    expect(p.at(60).z).toBeCloseTo(30, 9)
    expect(p.at(75).z).toBeCloseTo(45, 9) // straight on past the end
  })

  it('draws a sidestep between two legs of one direction as an S, also from a stand', () => {
    const lane = roundedPath([{ x: 0, z: 0 }, { x: 40, z: 0 }, { x: 40, z: 10 }, { x: 80, z: 10 }])
    for (let s = 0; s <= lane.length; s += 0.5) expect(Math.abs(lane.at(s).yaw)).toBeLessThan(0.6) // never across the road
    expect(lane.at(80).z).toBeCloseTo(10, 9)
    const gate = roundedPath([{ x: 0, z: 0 }, { x: 4.7, z: 0 }, { x: 4.7, z: -20 }], Math.PI / 2)
    expect(gate.at(0)).toMatchObject({ x: 0, yaw: Math.PI / 2 })
    expect(gate.at(gate.length).x).toBeCloseTo(4.7, 9)
    expect(gate.at(gate.length).z).toBeCloseTo(-20, 9)
  })
})

it('pivots where the truck model does', () => {
  const pivotX = (name: string) => (truckMeta.nodes.find((n) => n.name === name) as { pivot: number[] }).pivot[0]
  expect([pivotX('wheel_t2'), pivotX('fifth_wheel'), pivotX('steer_fl')]).toEqual([BOGIE_M, KINGPIN_M, FRONT_AXLE_M])
})

/** Half a truck's width (m). */
const TRUCK_HALF_M = 1.275

/** The truck's own centre: a truck with a single 20 ft box is drawn behind the engine's place, the box on its front pins. */
const truckCentre = <P extends { x: number; z: number; yaw: number; loadOffsetM: number }>(p: P): P => ({ ...p, x: p.x + Math.cos(p.yaw) * p.loadOffsetM, z: p.z - Math.sin(p.yaw) * p.loadOffsetM })

interface Drive {
  model: SceneModel
  trucks: Map<string, MotionSegment[]>
}

function play(config: ScenarioConfig, until?: number): Drive {
  const sim = createSimulation(config, undefined, { invariants: { enabled: false } })
  const model = new SceneModel(config)
  const trucks = new Map<string, MotionSegment[]>()
  const last = new Map<string, MotionSegment[]>()
  sim.subscribe((e) => {
    if (!e.type.startsWith('Truck')) return
    for (const t of sim.query.trucks()) {
      if (last.get(t.id) === t.motion || t.motion.length === 0) continue
      last.set(t.id, t.motion as MotionSegment[])
      const segments = t.motion.map((m) => ({ ...m }))
      model.apply(emptyDelta({ motion: [{ entityId: t.id, segments }], entities: [{ kind: 'truck', id: t.id, t: e.t, status: t.status, loadSize: Number(t.id.slice(1)) % 2 ? '40' : '20' }] }))
      const all = trucks.get(t.id) ?? []
      for (const s of segments) if ((s.axis === 'x' || s.axis === 'z') && s.from !== s.to && !all.some((a) => a.t0 === s.t0 && a.axis === s.axis)) all.push(s)
      trucks.set(t.id, all)
    }
  })
  sim.runUntil(until === undefined ? undefined : { time: until })
  return { model, trucks }
}

describe.each([
  ['dual-truck-transaction', () => fixtures['dual-truck-transaction'], undefined],
  ['truck-holding-overflow', () => fixtures['truck-holding-overflow'], undefined],
  [TTI_PRESET_NAME, () => presets[TTI_PRESET_NAME]({ movesScale: 0.1 }), 2400],
  ['TTI at the block ends', () => atBlockEnds(presets[TTI_PRESET_NAME]({ movesScale: 0.1 })), 2400],
  [TTI_2028_PRESET_NAME, () => presets[TTI_2028_PRESET_NAME]({ movesScale: 0.1 }), 2400],
] as const)('trucks of %s', (_name, build, until) => {
  const config = build()
  const { model, trucks } = play(config, until)
  const graph = landsideGraphOf(config)
  const STEP_S = 0.1

  it('move and turn smoothly the whole way, at no more than their speed', { timeout: 60_000 }, () => {
    expect(trucks.size).toBeGreaterThan(0)
    for (const [id, legs] of [...trucks].slice(0, 12)) {
      let prev = model.truckPose(id, legs[0].t0)
      const end = Math.min(legs[legs.length - 1].t1, until ?? Infinity)
      for (let t = legs[0].t0; t <= end; t += STEP_S) {
        const p = model.truckPose(id, t)
        const at = `${id} at ${t.toFixed(1)}`
        const moved = Math.hypot(p.x - prev.x, p.z - prev.z)
        expect(moved, at).toBeLessThan(8.5 * STEP_S)
        const turned = Math.abs(p.yaw - prev.yaw)
        expect(turned, at).toBeLessThan(0.09)
        if (moved < 1e-9) expect(turned, `${at} turns on the spot`).toBeLessThan(1e-6)
        expect(Math.abs(p.yaw + p.articulationRad - prev.yaw - prev.articulationRad), at).toBeLessThan(0.12)
        prev = p
      }
    }
  })

  it('stand straight in their stall, where the engine has them, cab to the road', () => {
    let stood = 0
    for (const [id, legs] of trucks) {
      for (let i = 1; i < legs.length; i++) {
        if (!legs[i - 1].reverse || legs[i - 1].axis !== 'z' || legs[i - 1].to > legs[i - 1].from) continue
        const p = model.truckPose(id, legs[i - 1].t1 + 1)
        expect(graph.stalls.some((s) => s.x === p.x && s.z === p.z), id).toBe(true)
        expect(Math.cos(p.yaw + Math.PI / 2)).toBeCloseTo(1, 9)
        expect(p.articulationRad).toBeCloseTo(0, 9)
        stood++
      }
    }
    expect(stood).toBeGreaterThan(0)
  })

  it('keep off the road while they reverse into a stall, and off the trucks in the stalls beside', () => {
    // beside the gate (#577) a truck turns in from the road straight to its place and leaves straight over it: only the reversing counts
    const beside = config.landside?.handover !== undefined
    const roadEdge = graph.gate.roadInZ - ROAD_HALF_WIDTH_M
    // collected, not expected one by one: that is millions of assertions
    const clashes: string[] = []
    let poses = 0
    for (const [id, legs] of trucks) {
      const back = legs.filter((s) => s.reverse && s.axis === 'z' && s.to < s.from)
      const out = back.map((b) => legs[legs.indexOf(b) + 1]).filter(Boolean)
      for (const [from, to] of [...back.map((b) => [beside ? b.t0 : legs[legs.indexOf(b) - 1].t0, b.t1]), ...(beside ? [] : out.map((o) => [o.t0, o.t1]))]) {
        const stall = graph.stalls.find((s) => s.x === back[0].from || Math.abs(s.x - model.truckPose(id, back[0].t1).x) < 1e-6)!
        for (let t = from; t <= to; t += 0.25) {
          poses++
          const p = truckCentre(model.truckPose(id, t))
          const cab = p.yaw + p.articulationRad
          const pin = { x: p.x + Math.cos(p.yaw) * KINGPIN_M, z: p.z - Math.sin(p.yaw) * KINGPIN_M }
          const reach = TRUCK_FRONT_M - KINGPIN_M
          for (const side of [-1.3, 1.3]) {
            const nose = { x: pin.x + Math.cos(cab) * reach + Math.sin(cab) * side, z: pin.z - Math.sin(cab) * reach + Math.cos(cab) * side }
            if (nose.z >= roadEdge) clashes.push(`${id} on the road at ${t.toFixed(1)}`)
            // the chassis from its rear bar to the fifth wheel
            for (let d = -6.6; d <= KINGPIN_M; d += 0.5) {
              const c = { x: p.x + Math.cos(p.yaw) * d + Math.sin(p.yaw) * side, z: p.z - Math.sin(p.yaw) * d + Math.cos(p.yaw) * side }
              for (const s of graph.stalls)
                if (s.id !== stall.id && Math.abs(c.x - s.x) < 1.3 && c.z < s.z + TRUCK_FRONT_M) clashes.push(`${id} over ${s.id} at ${t.toFixed(1)}`)
            }
          }
        }
      }
    }
    expect(poses).toBeGreaterThan(0)
    expect(clashes).toEqual([])
  })
})

describe.each([TTI_PRESET_NAME, TTI_2028_PRESET_NAME])('backing into any place at a block of %s', (name) => {
  // the runs above seldom fill a second place, so this one tries each place with trucks on both sides
  it.each([['a 40 ft box', 0], ['a single 20 ft box', -TRUCK_BOX20_OFFSET_M]])('keeps the trailer off the trucks beside with %s (#601)', (_box, loadOffsetM) => {
    const g = landsideGraphOf(atBlockEnds(presets[name]()))!
    const block = g.stalls.filter((s) => s.blockId === g.stalls[0]!.blockId)
    expect(block.length).toBeGreaterThan(2)
    for (const s of block) {
      const at = (id: string) => ({ x: g.nodes[id]!.x, z: g.nodes[id]!.z })
      const path = roundedPath([at(g.stallReverse[s.id]!.setupNode), at(g.stallJunction[s.id]!), { x: s.x, z: s.z }])
      let gap = Infinity
      for (let d = 0; d <= path.length; d += 0.1) {
        const p = truckCentre({ ...truckOnPath(path, d, false, 0.45, 0.6, loadOffsetM), loadOffsetM })
        for (const beside of block.filter((o) => o.id !== s.id))
          for (const side of [-TRUCK_HALF_M, TRUCK_HALF_M])
            for (let k = -6.6; k <= KINGPIN_M; k += 0.2) {
              const c = { x: p.x + Math.cos(p.yaw) * k + Math.sin(p.yaw) * side, z: p.z - Math.sin(p.yaw) * k + Math.cos(p.yaw) * side }
              if (c.z < beside.z + TRUCK_FRONT_M) gap = Math.min(gap, Math.abs(c.x - beside.x) - TRUCK_HALF_M)
            }
      }
      expect(gap, s.id).toBeGreaterThan(0)
    }
  })
})

describe('the truck places beside the gate (#577)', () => {
  it("have drivers' shelters that no truck touches as it backs in or drives off", { timeout: 60_000 }, () => {
    const { model, trucks } = play(fixtures['trucks-beside-the-gate'])
    const shelters = model.landside!.stalls.map(shelterAt)
    let nearest = Infinity
    for (const [id, legs] of trucks) {
      for (let t = legs[0].t0; t <= legs[legs.length - 1].t1; t += 0.5) {
        const p = truckCentre(model.truckPose(id, t))
        if (!p.visible) continue
        const at = (u: number) => {
          const [behind, ahead, turned] = [Math.min(u, TRUCK.couplingX), Math.max(0, u - TRUCK.couplingX), p.yaw + p.articulationRad]
          return { x: p.x + behind * Math.cos(p.yaw) + ahead * Math.cos(turned), z: p.z - behind * Math.sin(p.yaw) - ahead * Math.sin(turned) }
        }
        for (let u = TRUCK.rearX; u <= TRUCK.frontX; u += 0.4) for (const s of shelters) nearest = Math.min(nearest, Math.hypot(at(u).x - s.x, at(u).z - s.z))
      }
    }
    expect(trucks.size).toBeGreaterThan(0)
    expect(nearest).toBeGreaterThan(TRUCK.width / 2 + (SHELTER_M / 2) * Math.SQRT2)
  })
})
