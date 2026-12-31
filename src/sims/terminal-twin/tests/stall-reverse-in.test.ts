/**
 * #455: trucks reverse into the LSTP (transfer stall) and drive out forwards. The landside graph gets a set-up point per
 * stall on the inbound road; the truck drives past its junction to it, raises `TruckReversingIntoStall`, pauses to line
 * up, backs in along two marked legs while it holds the road back to its junction, and later drives out cab first.
 * Seams: the pure graph, the engine API (events, reservations, `sim.query`), the invariant registry and the save module.
 */
import { describe, expect, it } from 'vitest'
import {
  blockSpecs,
  buildLandsideGraph,
  DEFAULT_STALL_REVERSE,
  stallReverseOf,
  createSimulation,
  INVARIANTS,
  ScenarioValidationError,
  validateScenario,
  type EngineEvent,
  type EventOf,
  positionAt,
  ROAD_HALF_WIDTH_M,
  TRUCK_FRONT_M,
  type MotionSegment,
  transferStallLayout,
} from '../engine'
import { makeConfigSave, parseSaveFile, planLoad } from '../persistence/saves'
import ascMeta from '../assets/models/asc/asc.meta.json'
import truckMeta from '../assets/models/trucks/truck-cab-high.meta.json'
import { TRUCK_BAY } from '../modules/equipmentDims'
import { fixtures } from '../scenario/fixtures'
import { SCALE_LIMITS } from '../scenario/limits'
import type { ScenarioConfig, StallReverseConfig } from '../scenario/types'

const FIXTURE = 'dual-truck-transaction'

const withReverse = (config: ScenarioConfig, stallReverse: StallReverseConfig): ScenarioConfig => ({
  ...config,
  landside: { ...(config.landside as NonNullable<ScenarioConfig['landside']>), stallReverse },
})

function run(config: ScenarioConfig, modes?: ScenarioConfig['subsystems']) {
  const sim = createSimulation(modes ? { ...config, subsystems: { ...config.subsystems, ...modes } } : config, undefined, { invariants: { failFast: false } })
  const events: EngineEvent[] = []
  sim.subscribe((e) => events.push(e))
  sim.runUntil()
  return { sim, events }
}

const ofType = <T extends EngineEvent['type']>(events: EngineEvent[], type: T) => events.filter((e) => e.type === type) as EventOf<T>[]
const drives = (segs: MotionSegment[]) => segs.filter((s) => (s.axis === 'x' || s.axis === 'z') && s.from !== s.to)

describe('landside graph: a set-up point per stall', () => {
  for (const setupM of [DEFAULT_STALL_REVERSE.setupM, 20]) {
    it(`puts one set-up node and reverse edge pair per stall ${setupM} m east of its junction, and the exit leads east onto the road`, () => {
      const config = setupM === DEFAULT_STALL_REVERSE.setupM ? fixtures[FIXTURE] : withReverse(fixtures[FIXTURE], { setupM })
      const g = buildLandsideGraph(config)
      expect(Object.keys(g.stallReverse).sort()).toEqual(g.stalls.map((s) => s.id).sort())
      for (const s of g.stalls) {
        const junction = g.nodes[g.stallJunction[s.id]]
        const rev = g.stallReverse[s.id]
        const setup = g.nodes[rev.setupNode]
        expect(setup.kind).toBe('lane')
        expect(setup.z).toBe(g.lanes[0].z)
        expect(setup.z).toBeLessThan(g.gate.roadInZ - 2 * ROAD_HALF_WIDTH_M) // the lane lies clear of the road
        expect(setup.x).toBeCloseTo(junction.x + setupM, 6)
        // the edge pair: back west along the lane from the set-up node to the junction, then down the spur to the stall
        const [road, spur] = rev.edges
        expect(road).toMatchObject({ from: rev.setupNode, to: g.stallJunction[s.id], axis: 'x', lengthM: setupM })
        expect(spur).toMatchObject({ from: g.stallJunction[s.id], to: g.stallNode[s.id], axis: 'z', zone: s.id })
        expect(rev.path[0]).toBe(rev.setupNode)
        expect(rev.path.at(-2)).toBe(g.stallJunction[s.id])
        expect(rev.path.at(-1)).toBe(g.stallNode[s.id])
        // no route uses the westbound edge: the lane stays one way
        expect(g.out[rev.setupNode].every((e) => g.nodes[e.to].x > setup.x || e.axis === 'z')).toBe(true)
        // the set-up node is reached eastbound along the lane, through the junction
        expect(g.out[g.stallJunction[s.id]].some((e) => e.axis === 'x' && g.nodes[e.to].x > junction.x)).toBe(true)
        // the exit: out of the spur onto the junction, then east
        expect(g.out[g.stallNode[s.id]]).toEqual([expect.objectContaining({ to: g.stallJunction[s.id] })])
      }
    })
  }
})

describe('transfer stalls fit between the ASC legs', () => {
  it('leaves at least 1 m between a truck in any stall, mirrors included, and the legs, and between neighbouring trucks', () => {
    /** Half the truck width over the mirrors, and how far a leg reaches in from the rail centre line (generators truck.py, asc.py). */
    const truckHalfW = 1.55
    const legInward = 0.7
    const legFace = ascMeta.dimensions.railGaugeM / 2 - legInward
    for (let transferStalls = 1; transferStalls <= SCALE_LIMITS.stalls; transferStalls++) {
      const block = { ...blockSpecs(fixtures[FIXTURE])[0], transferStalls }
      const xs = transferStallLayout(block).map((s) => s.x - block.x)
      for (const x of xs) expect(legFace - (Math.abs(x) + truckHalfW)).toBeGreaterThanOrEqual(1)
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1] - 2 * truckHalfW).toBeGreaterThanOrEqual(1)
    }
  })
})

describe('a parked truck stays off the terminal road', () => {
  it('fits inside its painted bay, and the bay ends before the road edge, for stalls and holding positions', () => {
    const cabFront = truckMeta.dimensions.lengthM - 6.55 // the chassis starts 6.55 m behind the box centre (truck.py REAR_X)
    // the engine's round figure: the cabs' bumpers stand up to 0.3 m ahead of it, inside the 3.5 m a parked cab keeps from the lane
    expect(Math.abs(TRUCK_FRONT_M - cabFront)).toBeLessThan(0.3)
    expect(TRUCK_BAY.frontM).toBeGreaterThan(cabFront)
    expect(TRUCK_BAY.rearM).toBeGreaterThan(6.55)
    for (const name of [FIXTURE, 'truck-holding-overflow'] as const) {
      const g = buildLandsideGraph(fixtures[name])
      for (const bay of g.stalls) expect(g.lanes[0].z - ROAD_HALF_WIDTH_M - (bay.z + TRUCK_BAY.frontM)).toBeGreaterThanOrEqual(0.5)
      for (const bay of g.holding) expect(g.gate.roadInZ - ROAD_HALF_WIDTH_M - (bay.z + TRUCK_BAY.frontM)).toBeGreaterThanOrEqual(0.5)
    }
  })
})

describe('a truck reverses into its stall and drives out forwards', () => {
  const { sim, events } = run(fixtures[FIXTURE])
  const graph = buildLandsideGraph(fixtures[FIXTURE])
  const cfg = DEFAULT_STALL_REVERSE

  it('passes its junction, reverses in at the set-up point after the pause, at the reverse speed, with both legs marked', () => {
    expect(sim.invariantReport().violations).toEqual([])
    const [reversing] = ofType(events, 'TruckReversingIntoStall')
    const [atStall] = ofType(events, 'TruckAtStall')
    expect(reversing).toBeDefined()
    const order = events.filter((e) => e.payload && (e.payload as { truckId?: string }).truckId === reversing.payload.truckId).map((e) => e.type)
    expect(order.indexOf('TruckRoutingToStall')).toBeLessThan(order.indexOf('TruckReversingIntoStall'))
    expect(order.indexOf('TruckReversingIntoStall')).toBeLessThan(order.indexOf('TruckAtStall'))
    const stallId = reversing.payload.stallId
    const rev = graph.stallReverse[stallId]
    const setup = graph.nodes[rev.setupNode]
    const junction = graph.nodes[graph.stallJunction[stallId]]
    const stall = graph.nodes[graph.stallNode[stallId]]
    // the drive to the set-up point ends there, eastbound past the junction
    const there = drives(reversing.payload.segments)
    const lastX = there.filter((s) => s.axis === 'x').at(-1) as MotionSegment
    expect(lastX.to).toBe(setup.x)
    expect(lastX.from).toBeLessThan(junction.x)
    expect(there.every((s) => !s.reverse)).toBe(true)
    // then two marked legs: west along the road to the junction, down the spur to the stall
    const back = drives(atStall.payload.segments)
    expect(back.map((s) => [s.axis, s.from, s.to, s.reverse])).toEqual([
      ['x', setup.x, junction.x, true],
      ['z', junction.z, stall.z, true],
    ])
    expect(back[0].t0 - reversing.t).toBeCloseTo(cfg.alignPauseS, 6)
    for (const s of back) expect(s.vPeak).toBeLessThanOrEqual(cfg.reverseSpeedMps + 1e-9)
    expect(atStall.t).toBeCloseTo(back[1].t1, 6)
  })

  it('holds the lane out to the set-up point from its junction until its cab is off the lane, never the road, its own stall until it is in, and no neighbouring stall', () => {
    const [assigned] = ofType(events, 'TruckStallAssigned')
    const [reversing] = ofType(events, 'TruckReversingIntoStall')
    const [atStall] = ofType(events, 'TruckAtStall')
    const stallId = assigned.payload.stallId
    const rev = graph.stallReverse[stallId]
    const junctionX = graph.nodes[graph.stallJunction[stallId]].x
    const setupX = graph.nodes[rev.setupNode].x
    const held = new Set<string>([stallId])
    for (const id of rev.path) if (graph.nodes[id].zone) held.add(graph.nodes[id].zone as string)
    for (const [x, zone] of Object.entries(graph.zones)) if (zone.kind === 'road' && zone.z0 < graph.lanes[0].z && zone.z1 > graph.lanes[0].z && Number(x.split('@')[1]) >= junctionX && Number(x.split('@')[1]) < setupX) held.add(x)
    const xs = drives(reversing.payload.segments).filter((s) => s.axis === 'x')
    const last = xs.at(-1) as MotionSegment
    // when the truck reaches its junction on the way out to the set-up point
    let lo = last.t0
    let hi = last.t1
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (positionAt(last, mid) >= junctionX) hi = mid
      else lo = mid
    }
    const reachJunction = hi
    expect(reachJunction).toBeLessThan(last.t1)
    // when the cab front passes the lane edge on the way down the spur
    const down = drives(atStall.payload.segments).at(-1) as MotionSegment
    const cabOffLaneZ = graph.lanes[0].z - ROAD_HALF_WIDTH_M - TRUCK_FRONT_M
    lo = down.t0
    hi = down.t1
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (positionAt(down, mid) <= cabOffLaneZ) hi = mid
      else lo = mid
    }
    const cabOffLane = hi
    expect(cabOffLane).toBeLessThan(atStall.t - 1)
    for (const zone of held) {
      // one unbroken window from the junction: the stall until the truck is in, the lane until the cab is off it and no longer
      const until = zone === stallId ? atStall.t : cabOffLane
      const windows = assigned.payload.reservations.filter((r) => r.zone === zone)
      expect(windows.some((r) => r.from <= reachJunction + 1e-6 && Math.abs(r.to - until) < 1e-3), zone).toBe(true)
    }
    expect(held.size).toBeGreaterThanOrEqual(5)
    // the road itself is free for others from before the truck pauses until it drives out
    for (const r of assigned.payload.reservations) if (graph.zones[r.zone].z1 > graph.gate.roadInZ) expect(r.to, r.zone).toBeLessThan(reversing.t)
    for (const s of graph.stalls) if (s.id !== stallId) expect(assigned.payload.reservations.some((r) => r.zone === s.id), s.id).toBe(false)
  })

  it('drives out forwards, cab first, east onto the inbound road, and leaves through the gate', () => {
    const [gateOut] = ofType(events, 'TruckGateOut')
    const out = drives(gateOut.payload.segments)
    expect(out.every((s) => !s.reverse)).toBe(true)
    expect(out[0].axis).toBe('z')
    expect(out[1].axis).toBe('x')
    expect(out[1].to).toBeGreaterThan(out[1].from)
    expect(ofType(events, 'TruckDeparted')).toHaveLength(1)
  })

  it('takes the configured set-up distance, pause and speed', () => {
    const custom = { setupM: 20, reverseSpeedMps: 1.5, alignPauseS: 4 }
    const { events: ev } = run(withReverse(fixtures[FIXTURE], custom))
    const [reversing] = ofType(ev, 'TruckReversingIntoStall')
    const back = drives(ofType(ev, 'TruckAtStall')[0].payload.segments)
    expect(Math.abs(back[0].to - back[0].from)).toBeCloseTo(20, 6)
    expect(back[0].t0 - reversing.t).toBeCloseTo(4, 6)
    expect(back[0].vPeak).toBeLessThanOrEqual(1.5 + 1e-9)
  })
})

describe('holding and instant mode', () => {
  it('a truck sent on from holding reverses out of holding, drives east past its stall and backs in like any other', () => {
    const { sim, events } = run(fixtures['truck-holding-overflow'])
    expect(sim.invariantReport().violations).toEqual([])
    const held = new Set(ofType(events, 'TruckAtHolding').map((e) => e.payload.truckId))
    expect(held.size).toBeGreaterThan(0)
    const graph = buildLandsideGraph(fixtures['truck-holding-overflow'])
    let checked = 0
    for (const e of ofType(events, 'TruckReversingIntoStall')) {
      if (!held.has(e.payload.truckId)) continue
      const legs = drives(e.payload.segments)
      // out of the spur tail first and round to the west, then off east
      expect(legs[0]).toMatchObject({ axis: 'z', reverse: true })
      expect(legs[1]).toMatchObject({ axis: 'x', reverse: true })
      expect(legs[1].to).toBeLessThan(legs[1].from)
      expect(legs.slice(2).every((s) => !s.reverse)).toBe(true)
      expect((legs.at(-1) as MotionSegment).to).toBe(graph.nodes[graph.stallReverse[e.payload.stallId].setupNode].x)
      const back = drives(ofType(events, 'TruckAtStall').find((a) => a.payload.truckId === e.payload.truckId)?.payload.segments ?? [])
      expect(back.map((s) => s.reverse)).toEqual([true, true])
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('instant mode: the pause and the reverse legs take no time, the events keep their order', () => {
    const { sim, events } = run(fixtures[FIXTURE], { landside: 'instant' })
    expect(sim.invariantReport().violations).toEqual([])
    const types = events.map((e) => e.type)
    const r = types.indexOf('TruckRoutingToStall')
    const v = types.indexOf('TruckReversingIntoStall')
    const a = types.indexOf('TruckAtStall')
    expect(r).toBeGreaterThanOrEqual(0)
    expect(r).toBeLessThan(v)
    expect(v).toBeLessThan(a)
    expect(events[a].t).toBe(events[v].t)
    for (const s of (events[a] as EventOf<'TruckAtStall'>).payload.segments) expect(s.t1).toBe(s.t0)
  })
})

describe('invariant landside.stall-reverse-in', () => {
  const invariant = INVARIANTS.find((i) => i.id === 'landside.stall-reverse-in')

  it('is registered and holds over every fixture', () => {
    expect(invariant).toBeDefined()
    for (const [name, config] of Object.entries(fixtures)) {
      const sim = createSimulation(config, undefined, { invariants: { failFast: false } })
      sim.runUntil()
      expect(sim.invariantReport().violations.filter((v) => v.invariant === 'landside.stall-reverse-in'), name).toEqual([])
    }
  })

  it('fails a truck that drives into a stall unmarked, or backs out of one', () => {
    const config = fixtures[FIXTURE]
    const sim = createSimulation(config)
    sim.runUntil({ eventType: 'TruckStallAssigned' })
    const state = sim.snapshot().state
    const truck = Object.values(state.trucks)[0]
    expect(invariant?.check(state, config)).toEqual([])
    truck.motion = truck.motion.map((s) => {
      const copy = { ...s }
      delete copy.reverse
      return copy
    })
    expect(invariant?.check(state, config)[0]).toMatch(/drives into stall .* without reversing/)
    sim.runUntil({ eventType: 'TruckRoutingToExit' })
    const later = sim.snapshot().state
    const leaving = Object.values(later.trucks)[0]
    expect(invariant?.check(later, config)).toEqual([])
    leaving.motion = leaving.motion.map((s, i) => (i === 0 ? { ...s, reverse: true as const } : s))
    expect(invariant?.check(later, config)[0]).toMatch(/reverses out of stall/)
  })
})

describe('landside.stallReverse config', () => {
  it('takes the defaults when absent', () => {
    expect(fixtures[FIXTURE].landside?.stallReverse).toBeUndefined()
    expect(stallReverseOf(fixtures[FIXTURE])).toEqual({ setupM: 15, reverseSpeedMps: 2, alignPauseS: 10 })
    expect(stallReverseOf(withReverse(fixtures[FIXTURE], { alignPauseS: 3 }))).toEqual({ setupM: 15, reverseSpeedMps: 2, alignPauseS: 3 })
  })

  it('rejects invalid values in validation and at createSimulation', () => {
    for (const bad of [{ setupM: 0 }, { setupM: -5 }, { reverseSpeedMps: 0 }, { reverseSpeedMps: Number.NaN }, { alignPauseS: -1 }, { setupM: '15' as unknown as number }]) {
      const config = withReverse(fixtures[FIXTURE], bad)
      expect(validateScenario(config).errors.map((e) => e.key), JSON.stringify(bad)).toContain('setup.check.stallReverse')
      expect(() => createSimulation(config), JSON.stringify(bad)).toThrow(ScenarioValidationError)
    }
    expect(validateScenario(withReverse(fixtures[FIXTURE], { setupM: 20, reverseSpeedMps: 1, alignPauseS: 0 })).errors).toEqual([])
  })

  it('round-trips through a config save', () => {
    const config = withReverse(fixtures[FIXTURE], { setupM: 18, reverseSpeedMps: 1.5, alignPauseS: 6 })
    const plan = planLoad(parseSaveFile(JSON.stringify(makeConfigSave('reverse', config, config.seed, new Date('2026-12-16T12:00:00Z')))))
    expect(plan.action).toBe('config')
    if (plan.action !== 'config') return
    expect(plan.config.landside?.stallReverse).toEqual({ setupM: 18, reverseSpeedMps: 1.5, alignPauseS: 6 })
    const hash = (c: ScenarioConfig) => {
      const s = createSimulation(c, {}, { seed: config.seed })
      s.runUntil()
      return s.eventLogHash()
    }
    expect(hash(plan.config)).toBe(hash(config))
    expect(hash(config)).not.toBe(hash(fixtures[FIXTURE]))
  })
})
