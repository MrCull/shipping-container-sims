/** Trains where trucks are served at the block ends (#600): terminal tractors with trailers run the boxes between the trucks. */
import { describe, expect, it } from 'vitest'
import { createSimulation, isRailTractorId, landsideGraphOf, positionAt, railCrossingOf, railLayoutOf, terminalExitS, type EngineEvent, type EventOf, type MotionSegment } from '../engine'
import { collectTrains } from '../modules/trains'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { validateScenario } from '../scenario/validate'

const config = () => fixtureDefinitions['train-with-tractors']()
const of = <K extends EngineEvent['type']>(events: readonly EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]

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

  it('counts no tractor as a truck', () => {
    expect(sim.kpiReport().landside?.trucksOut).toBe(24)
    expect(of(events, 'TruckArrived').some((e) => isRailTractorId(e.payload.truckId))).toBe(false)
    // a box on a trailer of the terminal's own is still here
    const seen = boxes.map((b) => sim.query.container(b.containerId)).filter((c) => c.custodyHistory.some((r) => r.owner.kind === 'truck' && isRailTractorId(r.owner.id)))
    expect(seen).toHaveLength(boxes.length)
    for (const c of seen.filter((x) => x.custody.kind === 'yardSlot')) expect(terminalExitS(c)).toBeNull()
  })

  it('never has a train and a truck on the crossing together', () => {
    const layout = railLayoutOf(config())!
    const crossing = railCrossingOf(layout, landsideGraphOf(config())!)!
    // when the train covers the lanes: from its locomotive's nose to its last wagon
    const runs = events.flatMap((e) => (e.type === 'TrainApproaching' || e.type === 'TrainLeaving' ? e.payload.segments : []))
    expect(runs).toHaveLength(2)
    const covers = (t: number): boolean => runs.some((s) => t >= s.t0 && t <= s.t1 && layout.trainX0 + positionAt(s, t) < crossing.x1 + 2 && layout.trainX0 + layout.trainM + positionAt(s, t) > crossing.x0 - 2)
    for (const r of runs) expect(Array.from({ length: Math.ceil(r.t1 - r.t0) }, (_, i) => r.t0 + i).some(covers)).toBe(true)
    const over = events.flatMap((e) => (e.type.startsWith('Truck') && 'segments' in e.payload ? (e.payload.segments as MotionSegment[]) : [])).filter((s) => s.axis === 'z' && s.from < layout.trackZ && s.to > layout.trackZ)
    expect(over.length).toBeGreaterThan(10)
    for (const s of over) for (let t = s.t0; t <= s.t1; t++) if (Math.abs(positionAt(s, t) - layout.trackZ) < 12) expect(covers(t), `${s.entityId} at ${t}`).toBe(false)
  })

  it('shows its figures: the boxes on trailers, and trucks apart from tractors', () => {
    const data = collectTrains(sim.query, sim.config, sim.now)
    expect(data.onTrailers).toBe(true)
    expect(data.row.map((r) => r.id)).toEqual(['TT1', 'TT2', 'TT3', 'TT4'])
    expect(data.land.train).toEqual({ in: 10, out: boxes.length - 10 })
    expect(data.land.truck.in + data.land.truck.out).toBeLessThanOrEqual(24)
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
})
