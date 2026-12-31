/** A rail terminal with gantries over several tracks and boxes on cassettes, as at London Gateway (#602). */
import { describe, expect, it } from 'vitest'
import { createSimulation, isCassetteId, isRailTractorId, landsideGraphOf, landsideRoute, positionAt, railLayoutOf, yardPoint, type EngineEvent, type EventOf, type MotionSegment } from '../engine'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { validateScenario } from '../scenario/validate'
import { presets } from '../terminals/presets'

const config = () => fixtureDefinitions['train-with-cassettes']()
const of = <K extends EngineEvent['type']>(events: readonly EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]

describe('trains under rail gantries, their boxes on cassettes', () => {
  const sim = createSimulation(config(), {}, { invariants: { enabled: true, failFast: true } })
  sim.runUntil()
  const events = sim.eventLog()
  const trains = sim.query.trains()
  const boxes = trains.flatMap((t) => Object.values(t.boxes))

  it('is a scenario without problems', () => {
    expect(validateScenario(config()).errors).toEqual([])
  })

  it('works two trains on two tracks at once and sends both off with their boxes', () => {
    expect(trains.map((t) => [t.status, t.track, t.missed.length])).toEqual([['departed', 0, 0], ['departed', 1, 0]])
    expect(trains[1].arrivedAt!).toBeLessThan(trains[0].departedAt!)
    expect(boxes).toHaveLength(32)
    expect(boxes.filter((b) => b.way === 'in').every((b) => sim.query.container(b.containerId).custody.kind === 'yardSlot')).toBe(true)
    expect(boxes.filter((b) => b.way === 'out').every((b) => sim.query.container(b.containerId).custody.kind === 'external')).toBe(true)
  })

  it('moves every box once by gantry and once on a cassette', () => {
    expect(of(events, 'StackerSetDown').map((e) => e.payload.containerId).sort()).toEqual(boxes.map((b) => b.containerId).sort())
    const cassettes = sim.query.trucks().filter((x) => isCassetteId(x.id))
    expect(cassettes.reduce((n, x) => n + x.tractor!.trips, 0)).toBe(boxes.length)
    expect(cassettes.every((x) => x.status === 'at-track' && x.carrying === null)).toBe(true)
    for (const b of boxes) {
      const riding = sim.query.container(b.containerId).custodyHistory.filter((r) => r.owner.kind === 'truck' && isRailTractorId(r.owner.id))
      expect(riding, b.containerId).toHaveLength(1)
    }
  })

  it('lets a tractor leave a loaded cassette for a busy gantry and take another one meanwhile', () => {
    const decoupled = of(events, 'CassetteLeft').filter((left) => {
      const home = of(events, 'TruckAtTrack').find((e) => e.t === left.t && e.payload.truckId === left.payload.cassetteId)
      const lift = of(events, 'StackerPicked').find((e) => e.t > left.t && e.payload.from === left.payload.placeId)
      if (!home || !lift) return false
      return of(events, 'CassetteTractorAssigned').some((e) => e.t >= left.t && e.t < lift.t && e.payload.tractorId === left.payload.tractorId && e.payload.cassetteId !== left.payload.cassetteId)
    })
    expect(decoupled.length).toBeGreaterThan(0)
  })

  it('serves a truck at a block while a cassette stands there without a tractor', () => {
    const stays = of(events, 'CassetteLeft').flatMap(({ t, payload }) => {
      const away = of(events, 'TruckRoutingToTrack').find((e) => e.t > t && e.payload.truckId === payload.cassetteId)
      return payload.placeId.startsWith('RL') || !away ? [] : [{ from: t, to: away.t }]
    })
    expect(stays.length).toBe(boxes.length)
    const served = of(events, 'TruckInterchangeDone').filter((e) => !isRailTractorId(e.payload.truckId))
    expect(served.some((e) => stays.some((s) => s.from < e.t && e.t < s.to))).toBe(true)
  })

  it('has one train at a time on the lead to the tracks', () => {
    const runs = [...of(events, 'TrainApproaching'), ...of(events, 'TrainLeaving')].map((e) => e.payload.segments[0]).sort((a, b) => a.t0 - b.t0)
    expect(runs).toHaveLength(4)
    for (let i = 1; i < runs.length; i++) expect(runs[i].t0).toBeGreaterThanOrEqual(runs[i - 1].t1)
  })

  it('keeps tractors and trucks out of each other on the roads', () => {
    // every pair of vehicles, once a second: the clearance the zones give, less the length of the longest pair at a corner
    const graph = landsideGraphOf(config())
    const plans = new Map<string, MotionSegment[]>()
    for (const e of events) if ('segments' in e.payload && /^(Truck|Cassette)/.test(e.type)) for (const s of e.payload.segments as MotionSegment[]) plans.set(s.entityId, [...(plans.get(s.entityId) ?? []), s])
    const at = (list: MotionSegment[], t: number) => {
      const pos = (axis: 'x' | 'z') => {
        const s = list.filter((q) => q.axis === axis && q.t0 <= t)
        return s.length > 0 ? positionAt(s[s.length - 1], t) : null
      }
      return list.some((s) => s.t0 <= t && t <= s.t1) ? { x: pos('x'), z: pos('z') } : null
    }
    let nearest = Infinity
    for (let t = 5000; t < 14_000; t += 5) {
      const moving = [...plans.values()].flatMap((l) => at(l, t) ?? []).filter((p) => p.x !== null && p.z !== null && p.z > graph.gate.laneZ - 1)
      moving.forEach((a, i) => moving.slice(i + 1).forEach((b) => (nearest = Math.min(nearest, Math.hypot(a.x! - b.x!, a.z! - b.z!)))))
    }
    expect(nearest).toBeGreaterThan(3)
  })
})

describe('the yard of the rail terminal', () => {
  it('leads from every stand to every block and back', () => {
    for (const c of [config(), presets['London Gateway, normal day']()]) {
      const g = landsideGraphOf(c)
      for (const bay of [g.track!.bays[0], g.track!.bays[g.track!.bays.length - 1]])
        for (const stall of [g.stalls[0], g.stalls[g.stalls.length - 1]]) {
          expect(landsideRoute(g, bay.nodeId, g.stallNode[stall.id]).length).toBeGreaterThan(3)
          expect(landsideRoute(g, g.stallNode[stall.id], bay.nodeId).length).toBeGreaterThan(3)
        }
    }
  })

  it('leaves no short cut for trucks from the way out back to the blocks', () => {
    const g = landsideGraphOf(config())
    const lane = g.lanes[0]
    expect(() => landsideRoute(g, g.stallNode[g.stalls[0].id], g.inLanes[0].kioskNode)).toThrow()
    expect(lane.blockId).toBeTruthy()
  })

  it('gives every gantry wagons and stands, with no box beyond its borders', () => {
    const layout = railLayoutOf(presets['London Gateway, normal day']())!
    expect(layout.rowOf).toHaveLength(5)
    expect(Math.min(...layout.rowOf.map((r) => r.length))).toBeGreaterThanOrEqual(9)
    for (const b of layout.borders) {
      const wagons = (b - layout.trainX0) / layout.spec.pitchM
      expect(wagons).toBeCloseTo(Math.round(wagons), 6)
    }
  })

  it('stands at its angle, and joins the truck road square', () => {
    const c = presets['London Gateway, normal day']()
    const { gantries, tracksZ } = railLayoutOf(c)!
    const g = landsideGraphOf(c)
    expect(yardPoint(gantries!, g.track!.offX, g.gate.roadOutZ)).toEqual({ x: g.track!.offX, z: g.gate.roadOutZ })
    const [a, b] = [yardPoint(gantries!, 1600, tracksZ[0]), yardPoint(gantries!, 1000, tracksZ[0])]
    expect(((Math.atan2(a.z - b.z, a.x - b.x) * 180) / Math.PI)).toBeCloseTo(7.76, 6)
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(600, 6)
  })
})

describe('checks on the settings', () => {
  const errors = (change: (c: ReturnType<typeof config>) => void) => {
    const c = config()
    change(c)
    return validateScenario(c).errors.map((e) => String(e.params?.detail ?? e.key)).join(' | ')
  }

  it('says what is missing', () => {
    expect(errors((c) => delete c.rail!.gantries)).toContain('need rail.gantries')
    expect(errors((c) => (c.rail!.carriers = { kind: 'cassettes', count: 5, tractors: 3 }))).toContain('from 3 for each gantry')
    expect(errors((c) => (c.rail!.carriers = { kind: 'cassettes', count: 14, tractors: 0 }))).toContain('tractors must be')
    expect(errors((c) => (c.rail!.gantries!.z = 200))).toContain('too long')
    expect(errors((c) => (c.rail!.gantries!.tracksAtM = [0, 2]))).toContain('at least 4 m apart')
  })
})
