/** Trains where trucks are served at the block ends (#600): terminal tractors with trailers run the boxes between the trucks. */
import { describe, expect, it } from 'vitest'
import { buildLandsideGraph, createSimulation, isRailTractorId, landsideGraphOf, landsideRoute, LOCOMOTIVE_M, positionAt, railCrossingOf, railLayoutOf, terminalExitS, type EngineEvent, type EventOf, type MotionSegment } from '../engine'
import { collectTrains } from '../modules/trains'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { composeScenario } from '../scenario/compose'
import { railWithShuttles } from '../scenario/railSetup'
import { validateScenario } from '../scenario/validate'
import { presets } from '../terminals/presets'
import { TTI_2028_PRESET_NAME } from '../terminals/tti-algeciras/constants'

const config = () => fixtureDefinitions['train-with-tractors']()
const of = <K extends EngineEvent['type']>(events: readonly EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]

/** The train should leave long before its boxes are done: it goes as soon as it is ready, in the middle of a stream of trucks. */
function lateRun(): readonly EngineEvent[] {
  const c = config()
  c.rail!.timetable = [{ arriveClockS: 36_000, departClockS: 37_800 }]
  c.landside!.scripted = [...c.landside!.scripted!, ...Array.from({ length: 20 }, (_, i) => ({ atS: 9000 + i * 45, transaction: 'dropEmpty' as const }))].sort((a, b) => a.atS - b.atS)
  const sim = createSimulation(c, {}, { invariants: { enabled: true, failFast: true } })
  sim.runUntil()
  expect(of(sim.eventLog(), 'TrainLeaving')[0].t).toBeGreaterThan(37_800 - 8 * 3600)
  return sim.eventLog()
}

describe('a train served by tractors at the block ends', () => {
  const sim = createSimulation(config(), {}, { invariants: { enabled: true, failFast: true } })
  sim.runUntil()
  const events = sim.eventLog()
  const train = sim.query.train('TRAIN01')
  const boxes = Object.values(train.boxes)

  it('is a scenario without problems', () => {
    expect(validateScenario(config()).errors).toEqual([])
  })

  it('brings every box to the yard and leaves on time with the booked ones', () => {
    expect(train.status).toBe('departed')
    const [came, went] = [boxes.filter((b) => b.way === 'in'), boxes.filter((b) => b.way === 'out')]
    expect(came).toHaveLength(10)
    expect(went.length).toBeGreaterThan(5)
    expect(came.every((b) => sim.query.container(b.containerId).custody.kind === 'yardSlot')).toBe(true)
    expect(went.every((b) => sim.query.container(b.containerId).custody.kind === 'external')).toBe(true)
    expect(train.missed).toEqual([])
  })

  it('runs each box once on a trailer, and the tractors go home empty', () => {
    const trips = sim.query.trucks().filter((x) => x.tractor)
    expect(trips.map((x) => x.id)).toEqual(['TT1', 'TT2', 'TT3', 'TT4'])
    expect(trips.reduce((n, x) => n + x.tractor!.trips, 0)).toBe(boxes.length)
    expect(trips.every((x) => x.status === 'at-track' && x.carrying === null)).toBe(true)
  })

  it('shares the places at the block ends with the trucks, one at a time', () => {
    const stays = new Map<string, { id: string; from: number; to: number }[]>()
    for (const e of of(events, 'TruckStallAssigned')) {
      const left = events.find((x) => x.t >= e.t && (x.type === 'TruckRoutingToExit' || x.type === 'TruckRoutingToTrack') && x.payload.truckId === e.payload.truckId)
      stays.set(e.payload.stallId, [...(stays.get(e.payload.stallId) ?? []), { id: e.payload.truckId, from: e.t, to: left!.t }])
    }
    const shared = [...stays.values()].filter((s) => s.some((x) => isRailTractorId(x.id)) && s.some((x) => !isRailTractorId(x.id)))
    expect(shared.length).toBeGreaterThan(0)
    for (const s of stays.values()) for (let i = 1; i < s.length; i++) expect(s[i].from, s[i].id).toBeGreaterThanOrEqual(s[i - 1].to)
  })

  it('lets a tractor and a truck wait for the same place, and neither for ever', () => {
    const waited = of(events, 'TruckStallAssigned').filter((e) => e.payload.waitedS > 0)
    expect(waited.some((e) => isRailTractorId(e.payload.truckId))).toBe(true)
    expect(waited.some((e) => !isRailTractorId(e.payload.truckId))).toBe(true)
    expect(Math.max(...waited.map((e) => e.payload.waitedS))).toBeLessThan(600)
    expect(sim.query.trucks().filter((x) => !x.tractor)).toEqual([])
  })

  it('counts no tractor as a truck, a waiting one included', () => {
    const { trucksOut, trucksIn } = sim.kpiReport().landside!
    expect([trucksIn, trucksOut]).toEqual([27, 27])
    expect(of(events, 'TruckArrived').some((e) => isRailTractorId(e.payload.truckId))).toBe(false)
    // a box on a trailer of the terminal's own is still here
    const seen = boxes.map((b) => sim.query.container(b.containerId)).filter((c) => c.custodyHistory.some((r) => r.owner.kind === 'truck' && isRailTractorId(r.owner.id)))
    expect(seen).toHaveLength(boxes.length)
    for (const c of seen.filter((x) => x.custody.kind === 'yardSlot')) expect(terminalExitS(c)).toBeNull()
  })

  it('stands clear of the crossing, locomotive included', () => {
    const layout = railLayoutOf(config())!
    const { x0 } = railCrossingOf(layout, landsideGraphOf(config())!)!
    expect(layout.trainX0 + layout.trainM + LOCOMOTIVE_M).toBeLessThan(x0 - 5)
  })

  it.each([
    ['a train on time', events, 1],
    ['a train that is late, among the trucks', lateRun(), 0],
  ] as const)('never has a train and a truck on the crossing together: %s', (_name, log, justAfter) => {
    const layout = railLayoutOf(config())!
    const crossing = railCrossingOf(layout, landsideGraphOf(config())!)!
    // when the train covers the lanes: from its locomotive's nose to its last wagon
    const runs = log.flatMap((e) => (e.type === 'TrainApproaching' || e.type === 'TrainLeaving' ? e.payload.segments : []))
    expect(runs).toHaveLength(2)
    const covers = (t: number): boolean => runs.some((s) => t >= s.t0 && t <= s.t1 && layout.trainX0 + positionAt(s, t) < crossing.x1 + 2 && layout.trainX0 + layout.trainM + LOCOMOTIVE_M + positionAt(s, t) > crossing.x0 - 2)
    for (const r of runs) expect(Array.from({ length: Math.ceil(r.t1 - r.t0) }, (_, i) => r.t0 + i).some(covers)).toBe(true)
    const over = log.flatMap((e) => (e.type.startsWith('Truck') && 'segments' in e.payload ? (e.payload.segments as MotionSegment[]) : [])).filter((s) => s.axis === 'z' && s.from < layout.trackZ && s.to > layout.trackZ)
    expect(over.length).toBeGreaterThan(10)
    for (const s of over) for (let t = s.t0; t <= s.t1; t++) if (Math.abs(positionAt(s, t) - layout.trackZ) < 12) expect(covers(t), `${s.entityId} at ${t}`).toBe(false)
    // and the two did meet: trucks cross within minutes of a train
    const near = over.filter((s) => runs.some((r) => s.t0 > r.t0 - 300 && s.t0 < r.t1 + 300))
    expect(near.length).toBeGreaterThan(justAfter)
  })

  it('makes a train that is ready wait for the truck on the crossing', () => {
    const late = lateRun()
    expect(of(late, 'TrainLeaving')[0].t).toBeGreaterThan(of(late, 'TrainReady')[0].t)
  })

  it('keeps a tractor of each stacker free while its boxes are still to come off', () => {
    // more boxes to take than to bring: wagon places are free from the start
    const c = config()
    Object.assign(c.rail!, { boxesIn: 8, boxesOut: 14 })
    const run = createSimulation(c)
    run.runUntil({ eventType: 'TrainArrived' })
    const most = Math.max(1, Math.floor((config().rail!.carriers as { count: number }).count / config().rail!.stackers * 0.65))
    let fetching = 0
    for (let t = run.now; run.query.train('TRAIN01').workDoneAt === null; t += 10) {
      run.runUntil({ time: t })
      const now = Object.values(run.query.train('TRAIN01').boxes)
      for (const section of [0, 1]) {
        const own = now.filter((b) => b.section === section)
        if (!own.some((b) => b.way === 'in' && b.stage === 'aboard')) continue
        const out = own.filter((b) => b.way === 'out' && b.rowPlaceId !== null).length
        fetching = Math.max(fetching, out)
        expect(out, `section ${section} at ${t}`).toBeLessThanOrEqual(most)
      }
    }
    expect(fetching).toBeGreaterThan(0)
  })

  it('leaves the tractors out of every figure of the trucks', () => {
    const own = (id: string | null | undefined): id is string => !!id && !isRailTractorId(id)
    const allocated = of(events, 'TruckStallAssigned').filter((e) => own(e.payload.truckId)).map((e) => e.payload.waitedS)
    const waits = of(events, 'TruckAtStall').filter((e) => own(e.payload.truckId)).map((at) => {
      const start = of(events, 'AscJobAssigned').find((e) => e.payload.truckId === at.payload.truckId && !e.payload.early)!
      return Math.max(0, start.payload.departAt - at.t)
    })
    const { stallAllocWaitS, stallWaitS } = sim.kpiReport().landside!
    const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length
    expect(stallAllocWaitS.mean).toBeCloseTo(mean(allocated), 1)
    expect(stallAllocWaitS.max).toBeCloseTo(Math.max(...allocated), 1)
    expect(stallWaitS.mean).toBeCloseTo(mean(waits), 1)

    const { boxesDropped, boxesPicked, serviceS, road } = sim.kpiReport().landside!
    const byTruck = sim.query.containers().flatMap((c) => c.custodyHistory.filter((r) => r.owner.kind === 'truck' && !isRailTractorId(r.owner.id)))
    expect(boxesDropped + boxesPicked).toBe(byTruck.length)
    expect(serviceS).toBeCloseTo(mean(of(events, 'TruckInterchangeDone').filter((e) => own(e.payload.truckId)).map((e) => e.payload.serviceS)), 1)
    // trucks on the roads inside: +1 when one sets off, -1 when it is there
    let [inside, most, area, last] = [0, 0, 0, 0]
    for (const e of events) {
      const d = e.type === 'TruckRoutingToStall' || e.type === 'TruckRoutingToExit' ? 1 : e.type === 'TruckAtStall' || e.type === 'TruckGateOut' ? -1 : 0
      if (d === 0 || !own((e.payload as { truckId: string }).truckId)) continue
      area += inside * (e.t - last)
      last = e.t
      inside += d
      most = Math.max(most, inside)
    }
    expect(road.maxTrucks).toBe(most)
    expect(road.meanTrucks).toBeCloseTo(area / sim.now, 2)
    // the hourly series are counted on their own, from the events
    const { series } = sim.kpiSeries()
    const total = (id: string) => series[id].entities.terminal.total!
    expect(total('landside.stall-wait-s')).toBeCloseTo(mean(waits), 1)
    expect(total('landside.road-trucks')).toBeCloseTo(area / sim.now, 2)
  })

  it('leaves them out where the yard crane fetches a box before its truck is there, too', () => {
    const run = createSimulation({ ...config(), decisions: { points: { ascDispatch: { strategy: 'pre-retrieval' } } } })
    run.runUntil()
    const early = of(run.eventLog(), 'AscJobAssigned').filter((e) => e.payload.early && e.payload.truckId)
    expect(early.some((e) => isRailTractorId(e.payload.truckId!))).toBe(true)
    // counted twice, apart: by the engine, and by the series from the events
    expect(run.kpiReport().landside!.stallWaitS.mean).toBeCloseTo(run.kpiSeries().series['landside.stall-wait-s'].entities.terminal.total!, 2)
  })

  it('spreads the waits over the trucks alone while a tractor waits too', () => {
    const run = createSimulation(config())
    run.runUntil({ predicate: (e) => e.t > 9500 && run.query.trucks().some((x) => x.tractor && x.status === 'waiting-for-stall') && run.query.trucks().every((x) => x.tractor || x.status !== 'waiting-for-stall') })
    expect(run.query.trucks().some((x) => x.tractor && x.status === 'waiting-for-stall')).toBe(true)
    const waited = of(run.eventLog(), 'TruckStallAssigned').filter((e) => !isRailTractorId(e.payload.truckId)).map((e) => e.payload.waitedS)
    expect(run.kpiReport().landside!.stallAllocWaitS.mean).toBeCloseTo(waited.reduce((a, x) => a + x, 0) / waited.length, 3)
  })

  it('shows its figures: the boxes on trailers, and trucks apart from tractors', () => {
    const data = collectTrains(sim.query, sim.config, sim.now)
    expect(data.waitsOn).toBe('trailers')
    expect(data.row.map((r) => r.id)).toEqual(['TT1', 'TT2', 'TT3', 'TT4'])
    expect(data.land.train).toEqual({ in: 10, out: boxes.length - 10 })
    expect(data.land.truck.in + data.land.truck.out).toBeLessThanOrEqual(27)
    const during = Array.from({ length: 40 }, (_, i) => collectTrains(sim.query, sim.config, train.workStartedAt! + ((train.workDoneAt! - train.workStartedAt!) * i) / 40))
    const beside = during.filter((x) => x.row.some((r) => r.containerId !== null))
    expect(beside.length).toBeGreaterThan(5)
    expect(beside.every((x) => x.trains[0].boxes.some((b) => b.place === 'beside'))).toBe(true)
  })
})

describe('the setting', () => {
  const errors = (change: (c: ReturnType<typeof config>) => void): string => {
    const c = config()
    change(c)
    return validateScenario(c).errors.map((e) => JSON.stringify(e)).join(' ')
  }

  it('needs the way out at the far end and enough tractors, and takes no places on the ground', () => {
    expect(errors((c) => void delete c.landside!.gate.outAt)).toContain('far-end')
    expect(errors((c) => void (c.rail!.carriers = { kind: 'tractors', count: 1 }))).toContain('count')
    expect(errors((c) => void (c.rail!.rowPlaces = 8))).toContain('rowPlaces')
  })
  it('is refused with a reason where the bays or the train do not fit beside the yard, instead of failing on the way', () => {
    const blocks = (n: number) => (c: ReturnType<typeof config>) => void c.yard!.blocks.splice(n)
    expect(errors(blocks(5))).toBe('')
    expect(errors(blocks(3))).toContain('too short for the bays of 4 tractors')
    expect(errors((c) => void (c.rail!.wagons = 12))).toContain('too short for a train of 12 wagons')
    expect(errors((c) => void (c.landside!.gate.end = 'high-x'))).toContain('high-x')
  })

  it('is refused where nobody could hand a box to a tractor, or where the tracks would lie on the way out', () => {
    expect(errors((c) => c.yard!.blocks.forEach((b) => void (b.transferStalls = 0)))).toContain('need truck places')
    const long = (bays: number): string => {
      const c = structuredClone(presets[TTI_2028_PRESET_NAME]!())
      for (const b of c.yard!.blocks) b.bays = bays
      return validateScenario(c).errors.map((e) => JSON.stringify(e)).join(' ')
    }
    expect(long(60)).toBe('')
    expect(long(62)).toContain('tracks')
  })

  it('leads the tractors past every block, whatever order the blocks are listed in', () => {
    const c = config()
    const { onX } = buildLandsideGraph(c).track!
    c.yard!.blocks.reverse()
    expect(buildLandsideGraph(c).track!.onX).toBe(onX)
  })

  it('brings a train in from beyond the way out, however wide the yard is', () => {
    const c = composeScenario(presets[TTI_2028_PRESET_NAME]!(), { overrides: { quayLengthM: 1500, derive: true }, yard: { blocks: Array.from({ length: 40 }, () => ({ bays: 45, tiers: 5, wtpPads: 5, transferStalls: 5 })), asc: presets[TTI_2028_PRESET_NAME]!().kinematics.asc! } })
    expect(validateScenario(c).errors).toEqual([])
    // the first train at once, and no ships or boxes: only its way in matters here
    Object.assign(c, { vessels: [], yardStart: { mode: 'empty' } })
    c.rail!.timetable = [{ arriveClockS: 9.5 * 3600, departClockS: 15 * 3600 }]
    const layout = railLayoutOf(c)!
    const sim = createSimulation(c)
    sim.runUntil({ eventType: 'TrainApproaching' })
    const [from] = of(sim.eventLog(), 'TrainApproaching')[0].payload.segments
    expect(layout.trainX0 + from.from).toBeGreaterThan(railCrossingOf(layout, landsideGraphOf(c))!.x1 + 5)
  })

  it('is refused where a stacker would have no wagon beside it', () => {
    expect(errors((x) => Object.assign(x.rail!, { wagons: 1 }))).toContain('no wagon')
  })

  it('stops a train nearer to the gate than its bays where its locomotive would stand on the way out', () => {
    const layout = railLayoutOf(config())!
    const bays = layout.rowOf.flat().map((p) => p.x)
    expect(layout.trainX0).toBeLessThan((Math.min(...bays) + Math.max(...bays)) / 2 - layout.trainM / 2)
  })

  it('has as many ground places as today for its train, when its trucks are switched to the area beside the gate', () => {
    expect(railWithShuttles(presets[TTI_2028_PRESET_NAME]!().rail!).rowPlaces).toBe(28)
  })

  it('fits TTI 2028 as shipped, and says so when its yard is cut down in the settings', () => {
    const tti = presets[TTI_2028_PRESET_NAME]!()
    expect(validateScenario(tti).errors).toEqual([])
    for (const [n, fits] of [[22, true], [16, true], [13, true], [12, false], [8, false]] as const) {
      const c = structuredClone(tti)
      c.yard!.blocks.splice(n)
      const graph = buildLandsideGraph(c)
      expect(validateScenario(c).errors.length === 0, `${n} blocks`).toBe(fits)
      if (!fits) continue
      // every bay can be reached from every place at the blocks, and back
      for (const b of graph.track!.bays) for (const s of graph.stalls) {
        expect(landsideRoute(graph, graph.stallNode[s.id], b.nodeId).at(-1)).toBe(b.nodeId)
        expect(landsideRoute(graph, b.nodeId, graph.stallNode[s.id]).length).toBeGreaterThan(1)
      }
    }
  })
})
