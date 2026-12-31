/** Container trains (#564): the load plan's rules, a train's day from its booked boxes to its departure, and what happens to a box that misses it. */
import { describe, expect, it } from 'vitest'
import { createSimulation, placeOnTrain, railLayoutOf, trainPlanProblems, trainWagons, WAGONS, type EngineEvent, type EventOf, type Simulation, type TrainBoxToPlace, type TrainWagons } from '../engine'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { PEAK_DAY_PRESET_NAME, TTI_PRESET_NAME, presets } from '../terminals/presets'
import type { ContainerSize, RailConfig, ScenarioConfig } from '../scenario/types'
import { validateScenario } from '../scenario/validate'

const scenario = (rail: Partial<RailConfig> = {}): ScenarioConfig => {
  const c = fixtureDefinitions['train-in-and-out']()
  return { ...c, rail: { ...(c.rail as RailConfig), ...rail } }
}

const run = (config: ScenarioConfig): { sim: Simulation; events: EngineEvent[] } => {
  const sim = createSimulation(config, {}, { invariants: { enabled: true, failFast: true } })
  sim.runUntil()
  return { sim, events: [...sim.eventLog()] }
}
const of = <K extends EngineEvent['type']>(events: EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]

const box = (containerId: string, size: ContainerSize, tonnes: number): TrainBoxToPlace => ({ containerId, size, grossKg: tonnes * 1000 })
const wagons = (type: 'flat-60' | 'well-40', n: number): TrainWagons => ({ spec: WAGONS[type], wagons: n, sectionOf: (w) => (w < n / 2 ? 0 : 1) })
const problems = (train: TrainWagons, boxes: TrainBoxToPlace[]) => {
  const placed = placeOnTrain(train, boxes)
  return { placed, problems: trainPlanProblems(train, new Map(boxes.map((b) => [b.containerId, b])), placed) }
}

describe('placing boxes on a train', () => {
  it('fills a flat wagon with a 40 ft and a 20 ft box, never over its weight', () => {
    const train = wagons('flat-60', 2)
    const all = problems(train, [box('A', '40', 20), box('B', '20', 20), box('C', '40', 20), box('D', '20', 20)])
    expect(all.problems).toEqual([])
    expect(all.placed).toHaveLength(4)
    // three heavy 20 ft boxes are more than the wagon carries
    expect(problems(wagons('flat-60', 1), [box('A', '20', 25), box('B', '20', 25), box('C', '20', 25)]).placed.map((p) => p.containerId)).toEqual(['A', 'B'])
  })

  it('stacks two layers on well wagons: light over heavy, 20 ft boxes in pairs at the bottom', () => {
    const { placed, problems: wrong } = problems(wagons('well-40', 2), [box('light', '40', 8), box('heavy', '40HC', 25), box('s1', '20', 12), box('s2', '20', 14), box('mid', '40', 18)])
    expect(wrong).toEqual([])
    expect(placed).toHaveLength(5)
    expect(placed.filter((p) => p.deck === 1).map((p) => p.containerId).sort()).toEqual(['light', 'mid'])
  })

  it('leaves out only the box that does not fit, and gives both stackers the same work', () => {
    const boxes = [box('s1', '20', 28), ...Array.from({ length: 8 }, (_, i) => box(`L${i}`, '40', 14))]
    const { placed, problems: wrong } = problems(wagons('well-40', 4), boxes)
    expect(wrong).toEqual([])
    // the single 20 ft box carries nothing, so one well stays without a top and the others are full
    expect(placed).toHaveLength(7)
    const flat = placeOnTrain(wagons('flat-60', 10), boxes.slice(1))
    expect(flat.filter((p) => p.wagon < 5)).toHaveLength(4)
  })

  it('names what is wrong with a plan', () => {
    const train = wagons('well-40', 1)
    const boxes = new Map([box('A', '40', 10), box('B', '40', 20), box('C', '20', 5)].map((b) => [b.containerId, b]))
    expect(trainPlanProblems(train, boxes, [{ containerId: 'A', wagon: 0, deck: 0, slot: 0 }, { containerId: 'B', wagon: 0, deck: 1, slot: 0 }])).toEqual(['wagon 1 is heavier at the top'])
    expect(trainPlanProblems(train, boxes, [{ containerId: 'C', wagon: 0, deck: 0, slot: 0 }, { containerId: 'A', wagon: 0, deck: 1, slot: 0 }])).toContain('wagon 1 has a top box over an empty place')
  })
})

describe('a train in and out', () => {
  const { sim, events } = run(scenario())
  const train = sim.query.train('TRAIN01')

  it('brings its boxes to the yard and leaves on time with the booked ones', () => {
    expect(of(events, 'TrainArrived').map((e) => e.t)).toEqual([7200])
    expect(train.status).toBe('departed')
    const boxes = Object.values(train.boxes)
    const [came, went] = [boxes.filter((b) => b.way === 'in'), boxes.filter((b) => b.way === 'out')]
    expect(came.length).toBeGreaterThan(5)
    expect(went.length).toBeGreaterThan(5)
    expect(came.every((b) => sim.query.container(b.containerId).custody.kind === 'yardSlot')).toBe(true)
    expect(went.every((b) => sim.query.container(b.containerId).custody.kind === 'external')).toBe(true)
    expect(train.lifts).toBe(boxes.length)
    expect(train.readyAt as number).toBeLessThanOrEqual(train.deadlineS)
  })

  it('has booked boxes beside the track before the train is there', () => {
    const early = of(events, 'LandCarrierDropped').filter((e) => e.payload.truckId === null && e.t < 7200)
    expect(early.length).toBeGreaterThan(0)
    expect(early.every((e) => e.payload.to.startsWith('RL'))).toBe(true)
  })

  it('takes every box over the row: yard crane, ground, carrier, row, reach stacker, wagon', () => {
    const out = Object.values(train.boxes).find((b) => b.way === 'out')!
    const kinds = sim.query.container(out.containerId).custodyHistory.map((r) => r.owner.kind)
    expect(kinds.slice(-8)).toEqual(['yardSlot', 'asc', 'wtpPad', 'shc', 'wtpPad', 'stacker', 'wagon', 'external'])
    const inb = Object.values(train.boxes).find((b) => b.way === 'in')!
    expect(sim.query.container(inb.containerId).custodyHistory.map((r) => r.owner.kind).slice(0, 7)).toEqual(['wagon', 'stacker', 'wtpPad', 'shc', 'wtpPad', 'asc', 'yardSlot'])
  })

  it('leaves the trucks their boxes: none collects a box booked on the train', () => {
    const booked = new Set(Object.values(train.boxes).filter((b) => b.way === 'out').map((b) => b.containerId))
    const taken = of(events, 'LandCarrierDropped').filter((e) => e.payload.truckId !== null && booked.has(e.payload.containerId))
    expect(taken).toEqual([])
    expect(of(events, 'TruckDeparted').length).toBeGreaterThan(0)
  })

  it('keeps each reach stacker in its own section', () => {
    const layout = railLayoutOf(scenario())!
    const { sectionOf } = trainWagons(layout, 8)
    expect([0, 7].map(sectionOf)).toEqual([0, 1])
    for (const e of of(events, 'StackerAssigned')) {
      const place = e.payload.from.startsWith('RL') ? e.payload.from : e.payload.to
      expect(layout.rowOf[Number(e.payload.stackerId.slice(2)) - 1].map((p) => p.id)).toContain(place)
    }
  })
})

describe('other trains', () => {
  it('unloads and loads a double-stacked train, tops off first and on last', () => {
    const { sim, events } = run(fixtureDefinitions['train-double-stacked']())
    expect(sim.query.train('TRAIN01').status).toBe('departed')
    const ends = of(events, 'StackerAssigned').map((e) => [e.payload.from, e.payload.to])
    expect(ends.some(([from]) => /-T1$/.test(from))).toBe(true)
    expect(ends.some(([, to]) => /-T1$/.test(to))).toBe(true)
  })

  it('moves a box that missed its train to the next one, and to a truck when there is none', () => {
    // the train leaves so soon that no more boxes are called once it stands there
    const start = 36_000
    const { sim, events } = run({ ...scenario({ timetable: [{ arriveClockS: start, departClockS: start + 3600 }, { arriveClockS: start + 7000, departClockS: start + 12_000 }], listClosesS: 600, boxesOut: 10 }), endConditions: { simDurationS: 21_600 } })
    const moved = of(events, 'TrainBoxMoved').filter((e) => e.payload.trainId === 'TRAIN01')
    expect(moved.length).toBeGreaterThan(0)
    for (const e of moved) {
      expect(e.payload.toTrainId).toBe('TRAIN02')
      expect(sim.query.train('TRAIN01').boxes[e.payload.containerId]).toBeUndefined()
    }
    for (const id of sim.query.train('TRAIN02').missed) expect(sim.query.container(id).props.outbound.kind).toBe('truck')
    // one train at a time on the track
    const [first] = of(events, 'TrainDeparted')
    expect(of(events, 'TrainApproaching')[1].t).toBeGreaterThanOrEqual(first.t)
  })

  it('refuses trains without shuttle carriers for them, and two layers where the lines do not allow them', () => {
    const c = scenario({ wagonType: 'well-40' })
    delete c.landside!.handover
    const details = validateScenario(c).errors.filter((m) => m.key === 'setup.check.rail').map((m) => String(m.params?.detail))
    expect(details.some((d) => d.includes('landside.handover'))).toBe(true)
    expect(details.some((d) => d.includes('maxStack'))).toBe(true)
  })
})

describe('booking boxes that are still on a ship', () => {
  it('counts on no ship that has to wait for a berth, unless it comes long before', () => {
    const sim = createSimulation({ ...presets[PEAK_DAY_PRESET_NAME](), endConditions: { simDurationS: 1 } }, {}, { invariants: { perEvent: false } })
    sim.runUntil()
    const ships = (id: string) => new Set(Object.values(sim.query.train(id).boxes).filter((b) => b.way === 'out').map((b) => sim.query.container(b.containerId)).filter((c) => c.custody.kind === 'vesselSlot').map((c) => c.vesselId))
    expect([...ships('TRAIN01')]).toEqual([])
    // the next morning's train: two of the five ships fit on the quay together
    expect([...ships('TRAIN03')].sort()).toEqual(['V001', 'V002'])
    expect(ships('TRAIN05').size).toBeGreaterThan(2)
  })
})

describe('the first train of a day at TTI', () => {
  it.each([TTI_PRESET_NAME, PEAK_DAY_PRESET_NAME])('comes when the first ship starts work: %s', (name) => {
    const sim = createSimulation({ ...presets[name](), endConditions: { simDurationS: 2700 } }, {}, { invariants: { perEvent: false } })
    sim.runUntil()
    const first = (type: EngineEvent['type']) => sim.eventLog().find((e) => e.type === type)!.t
    expect(Math.abs(first('TrainArrived') - first('StsMoveStarted'))).toBeLessThan(600)
  })
})
