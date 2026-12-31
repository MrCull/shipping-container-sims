/** Trains where trucks are served at the block ends (#600): terminal tractors with trailers run the boxes between the trucks. */
import { describe, expect, it } from 'vitest'
import { buildLandsideGraph, createSimulation, isRailTractorId, landsideGraphOf, landsideRoute, LOCOMOTIVE_M, positionAt, railCrossingOf, railLayoutOf, terminalExitS, type EngineEvent, type EventOf, type MotionSegment } from '../engine'
import { collectTrains } from '../modules/trains'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { validateScenario } from '../scenario/validate'
import { presets } from '../terminals/presets'
import { TTI_2028_PRESET_NAME } from '../terminals/tti-algeciras/constants'

const config = () => fixtureDefinitions['train-with-tractors']()
const of = <K extends EngineEvent['type']>(events: readonly EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]

/** The train should leave long before its boxes are done: it goes as soon as it is ready, in the middle of the trucks. */
function lateRun(): readonly EngineEvent[] {
  const c = config()
  c.rail!.timetable = [{ arriveClockS: 36_000, departClockS: 37_800 }]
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

  it('shows its figures: the boxes on trailers, and trucks apart from tractors', () => {
    const data = collectTrains(sim.query, sim.config, sim.now)
    expect(data.onTrailers).toBe(true)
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

  it('fits TTI 2028 as shipped, and says so when its yard is cut down in the settings', () => {
    const tti = presets[TTI_2028_PRESET_NAME]!()
    expect(validateScenario(tti).errors).toEqual([])
    for (const n of [22, 16, 12, 11, 8]) {
      const c = structuredClone(tti)
      c.yard!.blocks.splice(n)
      const graph = buildLandsideGraph(c)
      if (validateScenario(c).errors.length > 0) continue
      // every bay can be reached from every place at the blocks, and back
      for (const b of graph.track!.bays) for (const s of graph.stalls) {
        expect(landsideRoute(graph, graph.stallNode[s.id], b.nodeId).at(-1)).toBe(b.nodeId)
        expect(landsideRoute(graph, b.nodeId, graph.stallNode[s.id]).length).toBeGreaterThan(1)
      }
    }
    const short = structuredClone(tti)
    short.yard!.blocks.splice(10)
    expect(validateScenario(short).errors).not.toEqual([])
  })
})
