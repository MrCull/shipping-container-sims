/** A rail terminal with gantries over several tracks and boxes on cassettes, as at London Gateway (#602). */
import { describe, expect, it } from 'vitest'
import { createSimulation, GANTRY_LEG_M, isCassetteId, isRailTractorId, landsideGraphOf, LEG_CLEAR_M, landsideRoute, positionAt, railLayoutOf, restoreSimulation, yardPoint, type EngineEvent, type EventOf, type MotionSegment, type SimSnapshot } from '../engine'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { validateScenario } from '../scenario/validate'
import { presets } from '../terminals/presets'

type SimState = SimSnapshot['state']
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
      // busy: the gantry that comes for it is at another box when the tractor lets go
      const gantryId = lift.payload.stackerId
      const before = [...of(events, 'StackerAssigned'), ...of(events, 'StackerSetDown')].filter((e) => e.payload.stackerId === gantryId && e.t <= left.t).sort((a, b) => a.t - b.t).pop()
      if (before?.type !== 'StackerAssigned') return false
      return of(events, 'CassetteTractorAssigned').some((e) => e.t >= left.t && e.t < lift.t && e.payload.tractorId === left.payload.tractorId && e.payload.cassetteId !== left.payload.cassetteId)
    })
    expect(decoupled.length).toBeGreaterThan(0)
  })

  it('serves a truck at a block while a cassette stands there without a tractor', () => {
    const { stalls } = landsideGraphOf(config())
    const blockOf = (stallId: string) => stalls.find((s) => s.id === stallId)!.blockId
    const stays = of(events, 'CassetteLeft').flatMap(({ t, payload }) => {
      const away = of(events, 'TruckRoutingToTrack').find((e) => e.t > t && e.payload.truckId === payload.cassetteId)
      return payload.placeId.startsWith('RL') || !away ? [] : [{ from: t, to: away.t, blockId: blockOf(payload.placeId) }]
    })
    expect(stays.length).toBe(boxes.length)
    const served = of(events, 'TruckInterchangeDone').filter((e) => !isRailTractorId(e.payload.truckId))
    expect(served.some((e) => stays.some((s) => s.from < e.t && e.t < s.to && s.blockId === blockOf(e.payload.stallId)))).toBe(true)
  })

  it('has one train at a time on the lead to the tracks', () => {
    const runs = [...of(events, 'TrainApproaching'), ...of(events, 'TrainLeaving')].map((e) => e.payload.segments[0]).sort((a, b) => a.t0 - b.t0)
    expect(runs).toHaveLength(4)
    for (let i = 1; i < runs.length; i++) expect(runs[i].t0).toBeGreaterThanOrEqual(runs[i - 1].t1)
  })

  it('has the gantries wait where no tractor drives through (#626)', () => {
    const { legCrossings } = railLayoutOf(config())!
    const lifts = of(events, 'StackerAssigned').map((e) => e.payload.segments.filter((s) => s.axis === 'x'))
    const rests = [...createSimulation(config()).query.stackers().map((g) => g.x), ...lifts.flatMap((drives) => (drives.length > 0 ? [drives[drives.length - 1].to] : []))]
    expect(rests.length).toBeGreaterThan(20)
    for (const x of rests) expect(Math.min(...legCrossings.map((c) => Math.abs(c.x - x)))).toBeGreaterThanOrEqual(LEG_CLEAR_M - 1e-6)
    // and some lift has to stand in a way meanwhile, or nothing was tried
    expect(lifts.some((drives) => drives.some((s) => legCrossings.some((c) => Math.abs(c.x - s.to) < LEG_CLEAR_M - 1)))).toBe(true)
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
      const moving = [...plans.values()].flatMap((l) => at(l, t) ?? []).filter((p) => p.x !== null && p.z !== null && p.z > graph.stretches[0].laneZ - 1)
      moving.forEach((a, i) => moving.slice(i + 1).forEach((b) => (nearest = Math.min(nearest, Math.hypot(a.x! - b.x!, a.z! - b.z!)))))
    }
    expect(nearest).toBeLessThan(100)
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

  it('leaves no way across the outbound road from the tractors to the blocks, or for trucks into the yard and back', () => {
    const g = landsideGraphOf(config())
    const into = g.edges.filter((e) => e.to === 'ls:YX').map((e) => e.from)
    const outOf = g.edges.filter((e) => e.from === 'ls:YX').map((e) => e.to)
    // over the crossing there is only the tractors' way back, straight on to the inbound road
    expect(into).toHaveLength(1)
    expect(into[0]).toMatch(/^ls:YB@/)
    expect(outOf).toHaveLength(1)
    expect(outOf[0]).toMatch(/^ls:RI@/)
    // and no truck that comes in and leaves again is sent through the yard
    for (const stall of [g.stalls[0], g.stalls[g.stalls.length - 1]]) {
      const route = landsideRoute(g, g.stallNode[stall.id], g.outLanes[0].kioskNode)
      expect(route.filter((id) => /^ls:(Y|RL)/.test(id))).toEqual([])
    }
  })

  it("knows every way of the tractors between the gantries' legs, whichever end the gate is at (#626)", () => {
    const lowX = config()
    lowX.landside!.gate.end = 'low-x'
    for (const c of [config(), lowX, presets['London Gateway, normal day']()]) {
      const [g, layout] = [landsideGraphOf(c), railLayoutOf(c)!]
      const legZ = layout.trackZ + GANTRY_LEG_M
      const over = g.edges.filter((e) => e.axis === 'z' && (g.nodes[e.from].z - legZ) * (g.nodes[e.to].z - legZ) < 0 && /^ls:Y/.test(e.zone ?? ''))
      const sorted = (list: { zone: string; x: number }[]) => list.map((w) => `${w.zone} ${w.x}`).sort()
      expect(over.length).toBeGreaterThan(3)
      expect(sorted(layout.legCrossings)).toEqual(sorted(over.map((e) => ({ zone: e.zone as string, x: g.nodes[e.from].x }))))
    }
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
    expect(errors((c) => (c.rail!.gantries!.turnDeg = 15))).toContain('too long')
    expect(errors((c) => (c.rail!.gantries!.tracksAtM = [0, 2]))).toContain('at least 4 m apart')
    expect(errors((c) => Object.assign(c.rail!, { stackers: 4 }))).toContain('no place to wait clear of the tractors')
  })
})

describe('the checks on cassettes and gantries fire', () => {
  /** Changes the state in a run, goes on for a while and gives the first rule that breaks. */
  const broken = (untilType: EngineEvent['type'], change: (state: SimState, e: EngineEvent) => void) => {
    const sim = createSimulation(config())
    sim.runUntil({ eventType: untilType })
    // a tractor that lets go and has nothing else to fetch
    if (untilType === 'CassetteLeft') while (sim.query.trucks().some((x) => x.tractor?.cassette?.tractorId === (sim.eventLog().at(-1) as EventOf<'CassetteLeft'>).payload.tractorId)) sim.runUntil({ eventType: untilType })
    const snap = sim.snapshot()
    change(snap.state, sim.eventLog().at(-1)!)
    const resumed = restoreSimulation(snap)
    resumed.runUntil({ time: snap.state.now + 7200 })
    const last = resumed.eventLog().find((e) => e.type === 'InvariantViolated')
    return last?.type === 'InvariantViolated' ? `${last.payload.invariant}: ${last.payload.message}` : 'nothing'
  }
  const cassetteOf = (state: SimState, id: string) => state.trucks[id].tractor!.cassette!

  it('when a cassette waits and nobody was asked to come', () => {
    expect(
      broken('CassetteTractorAssigned', (state, e) => {
        const { tractorId, cassetteId } = (e as EventOf<'CassetteTractorAssigned'>).payload
        Object.assign(cassetteOf(state, cassetteId), { tractorId: null, waitsFor: null })
        Object.assign(state.rail!.tractors![tractorId], { status: 'free', cassetteId: null, motion: [] })
      }),
    ).toMatch(/^rail\.cassette-towed: CS\d+ is waiting-for-tractor, but no tractor is asked for/)
  })

  it('when a cassette waits while a tractor is free', () => {
    expect(
      broken('CassetteLeft', (state, e) => {
        cassetteOf(state, (e as EventOf<'CassetteLeft'>).payload.cassetteId).waitsFor = 'stand'
      }),
    ).toMatch(/^rail\.cassette-towed: CS\d+ waits for a tractor while TL\d+ is free/)
  })

  it('when a tractor stays under a cassette that stands', () => {
    expect(
      broken('CassetteLeft', (state, e) => {
        // as if it had never been told to let go
        const { tractorId, cassetteId } = (e as EventOf<'CassetteLeft'>).payload
        cassetteOf(state, cassetteId).tractorId = tractorId
        Object.assign(state.rail!.tractors![tractorId], { status: 'towing', cassetteId })
      }),
    ).toMatch(/^rail\.cassette-towed: TL\d+ is towing with CS\d+ and has not moved/)
  })

  it("when a tractor drives through a gantry's legs", () => {
    expect(
      broken('CassetteLifted', (state) => {
        // the gantry jumps to the next link that this or another tractor takes, and stays
        const { legCrossings, borders } = railLayoutOf(config())!
        const ahead = Object.values(state.reservations).filter((r) => r.from > state.now && legCrossings.some((c) => c.zone === r.zone)).sort((a, b) => a.from - b.from)[0]
        const { x } = legCrossings.find((c) => c.zone === ahead.zone)!
        Object.assign(Object.values(state.rail!.stackers)[x > borders[0] ? 1 : 0], { x, motion: [] })
      }),
    ).toMatch(/^rail\.gantry-clear-of-tractors: TL\d+ drives through the legs of RG\d/)
  })

  it('when two gantries are in each other', () => {
    expect(
      broken('TrainArrived', (state) => {
        const [first, second] = Object.values(state.rail!.stackers)
        Object.assign(second, { x: first.x + 5, motion: [] })
        Object.assign(first, { motion: [] })
      }),
    ).toMatch(/^rail\.gantry-order: /)
  })
})
