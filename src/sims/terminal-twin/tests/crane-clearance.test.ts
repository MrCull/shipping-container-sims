/**
 * Shuttle carriers keep clear of the quay cranes' legs and bogies: they cross the crane rails only where no crane stands
 * or gantries, and a crane waits for the ones already on their way across its path (`engine/craneClearance.ts`).
 */
import { describe, expect, it } from 'vitest'
import stsMeta from '../assets/models/sts/sts-malaccamax.meta.json'
import shcMeta from '../assets/models/shc/shc.meta.json'
import { startHeadlessRun } from '../cli/headlessPose'
import {
  checkInvariants,
  createSimulation,
  crossingOpen,
  gantryClearAt,
  laneAccess,
  laneGraphOf,
  laneRoute,
  railCrossings,
  STS_LAND_RAIL_Z,
  STS_WATER_RAIL_Z,
  type Simulation,
} from '../engine'
import { fixtures } from '../scenario/fixtures'

type SimState = ReturnType<Simulation['snapshot']>['state']

const FIXTURE = 'shc-queue-chained'
const config = fixtures[FIXTURE]
const graph = laneGraphOf(config)

/** A state of the fixture at `t` with crane 1 standing at `x` and crane 2 out of the way. */
function stateWithCraneAt(x: number): SimState {
  const { state } = createSimulation(config).snapshot()
  const [a, b] = Object.values(state.sts)
  a.gantryX = a.railLo = a.railHi = x
  b.gantryX = b.railLo = b.railHi = config.quay.lengthM
  return state
}

/** Do an SHC's body (centre, yaw) and a crane bogie (centre) overlap in plan? Separating axes of two rectangles. */
function overlaps(shc: { x: number; z: number; yaw: number }, bogie: { x: number; z: number }): boolean {
  const [hl, hw] = [shcMeta.dimensions.lengthM / 2, shcMeta.dimensions.widthM / 2]
  const [bx, bz] = [4.2, 1.15] // four sub-bogies along the rail; drive motors across it (sts.py)
  const [dx, dz] = [bogie.x - shc.x, bogie.z - shc.z]
  const [c, s] = [Math.cos(shc.yaw), Math.sin(shc.yaw)]
  const [ac, as] = [Math.abs(c), Math.abs(s)]
  return (
    Math.abs(dx) < bx + hl * ac + hw * as &&
    Math.abs(dz) < bz + hl * as + hw * ac &&
    Math.abs(dx * c - dz * s) < hl + bx * ac + bz * as &&
    Math.abs(dx * s + dz * c) < hw + bx * as + bz * ac
  )
}

describe('shuttle carriers and crane legs', () => {
  it.each([FIXTURE, 'shc-paired-dual-cycle', 'twin-discharge-shc'])('no SHC body touches a crane bogie at any second of %s', async (name) => {
    const cfg = fixtures[name]
    const { model, runTo } = await startHeadlessRun(cfg)
    const until = 2400
    await runTo(until)
    const hits: string[] = []
    const legX = stsMeta.geometry.legSpacingM.value / 2
    for (let t = 0; t < until; t++) {
      const cranes = cfg.sts.map((s) => ({ id: s.id, x: model.stsPose(s.id, t).gantryX }))
      for (const { id } of cfg.shcs!) {
        const pose = model.shcPose(id, t)
        for (const crane of cranes)
          for (const x of [crane.x - legX, crane.x + legX])
            for (const z of [STS_WATER_RAIL_Z, STS_LAND_RAIL_Z]) if (overlaps(pose, { x, z })) hits.push(`${t} s: ${id} in a leg of ${crane.id}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('goes into and out of a lane at the nearest spines clear of the crane, past nearer blocked ones', () => {
    const open = crossingOpen(stateWithCraneAt(100), config)
    const x = (id: string): number => graph.nodes[id].x
    const free = laneAccess(graph, 1, 100).walk
    const clear = laneAccess(graph, 1, 100, open).walk
    expect([x(free[0]), x(free[free.length - 1])]).toEqual([85, 115])
    expect(x(clear[0])).toBe(60)
    expect(x(clear[clear.length - 1])).toBe(140)
  })

  it('finds a way in and out with a crane at either end of the quay', () => {
    for (const at of [0, config.quay.lengthM]) {
      const state = stateWithCraneAt(at)
      const open = crossingOpen(state, config)
      for (const lane of graph.laneZ.keys()) {
        const { walk } = laneAccess(graph, lane, at, open)
        for (const id of [walk[0], walk[walk.length - 1]]) expect(open(graph.nodes[id].x, graph.laneZ[lane]), id).toBe(true)
      }
    }
  })

  it('an SHC resting in a lane under a crane drives on to the first clear spine', () => {
    const from = graph.laneNodes[0].find((id) => graph.nodes[id].kind === 'laneUp' && graph.nodes[id].x === 90)!
    const pad = graph.padNode[graph.pads[0].id]
    const path = laneRoute(graph, from, pad, crossingOpen(stateWithCraneAt(100), config))!
    const apron = path.find((id) => graph.nodes[id].kind === 'apron')!
    expect(graph.nodes[apron].x).toBe(140)
    for (let i = 1; i < path.length; i++) expect(graph.out[path[i - 1]].some((e) => e.to === path[i]), `${path[i - 1]} to ${path[i]}`).toBe(true)
  })

  it('a crane waits to gantry until the SHC already planned across its path is over, and the invariant sees one that did not', () => {
    const sim = createSimulation(config)
    // Stop where an SHC has a crossing still ahead of it.
    do sim.step()
    while (!sim.query.shcs().some((shc) => railCrossings(graph, shc, sim.query.now()).length > 0))
    const { state } = sim.snapshot()
    const crossing = Object.values(state.shcs).flatMap((s) => railCrossings(graph, s, state.now))[0]
    const crane = Object.values(state.sts)[0]
    const rule = (s: SimState): string[] => checkInvariants(s, config).filter((v) => v.invariant === 'shc.clear-of-cranes').map((v) => v.message)
    expect(rule(state)).toEqual([])

    crane.railLo = Math.min(crane.gantryX, crossing.x)
    crane.railHi = Math.max(crane.gantryX, crossing.x)
    expect(gantryClearAt(state, config, graph, crane)).toBeGreaterThanOrEqual(crossing.to)

    crane.motion = []
    crane.gantryX = crossing.x
    expect(rule(state).join()).toContain(`into ${crane.id}`)
  })

  it('a crane carrying a hatch cover waits for an SHC planned before it took the rail, though it stood still until then', () => {
    const cfg = fixtures['hatch-cover-cycle']
    const lanes = laneGraphOf(cfg)
    // The first lift whose laydown lies along the rail, by step number; `sim` then stops one step ahead of it.
    const scout = createSimulation(cfg)
    const carriesAlongRail = (): boolean => {
      const { carryingPanel, motion } = scout.query.sts('STS01')
      return Boolean(carryingPanel) && motion.some((m) => m.axis === 'gantry' && m.from !== m.to)
    }
    let steps = 0
    do {
      scout.step()
      steps++
    } while (!carriesAlongRail())
    const sim = createSimulation(cfg)
    for (let i = 1; i < steps; i++) sim.step()
    const before = sim.snapshot()
    sim.step()
    const crane = () => sim.query.sts('STS01')
    const undisturbed = crane().motion.find((m) => m.axis === 'gantry')!

    const shc = Object.values(before.state.shcs)[0]
    const cross = { entityId: shc.id, vPeak: 1, accel: 1, decel: 1 }
    const x = undisturbed.to
    const t = undisturbed.t1 + 20
    shc.motion = [
      { ...cross, axis: 'x', from: x, to: x, t0: t, t1: t },
      { ...cross, axis: 'z', from: 46, to: lanes.laneZ[1], t0: t, t1: t + 10 },
    ]
    const [crossing] = railCrossings(lanes, shc, before.state.now)
    sim.restore(before)
    sim.step()
    const held = crane().motion.find((m) => m.axis === 'gantry')!
    expect(held.t0).toBeGreaterThanOrEqual(crossing.to)
    expect(sim.snapshot().state.kpis.horizontal!.stsStraddleWaitS!.STS01).toBeGreaterThan(0)
  })
})
