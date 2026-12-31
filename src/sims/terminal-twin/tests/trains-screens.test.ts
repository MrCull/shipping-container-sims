/**
 * Trains (#564) as the screens show them: the Trains page, the gatehouse's trucks and trains, the yard page, the final report and
 * the setup choices agree with the engine and with each other.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createSimulation, type Simulation } from '../engine'
import { leavesBy } from '../modules/carrierKind'
import { buildGateBook, createGateBookReader, type GateBook } from '../modules/gateBookings'
import { gateForecast } from '../modules/gateForecast'
import { collectLandWork, landWork, visitsWithTrain } from '../modules/landWork'
import { carrierDoing, landMachines } from '../modules/landMachines'
import { planOf } from '../modules/planModel'
import { SceneModel } from '../modules/sceneModel'
import { boxesOfWay, buried, collectTrains, currentTrain, liftsDone, wagonsOf } from '../modules/trains'
import { viewPresetPose } from '../modules/viewPresets'
import { collectYard, startAges } from '../modules/yardBlocks'
import { fixtures } from '../scenario/fixtures'
import { applyOverrides } from '../scenario/overrides'
import { PEAK_DAY_PRESET_NAME, presets, SMALL_PRESET_NAME, TTI_PRESET_NAME } from '../terminals/presets'
import { TTI_2028_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { mayStack, trainSetupOf } from '../scenario/railSetup'
import { validateScenario } from '../scenario/validate'
import { createCraneWorkReader } from '../worker/craneWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

const config = fixtures['train-in-and-out']
/** The train is at the track from 7200 and is worked from 7500. */
const WORKING_S = 8700

describe('while the train is worked', () => {
  let sim: Simulation
  let book: GateBook
  beforeAll(() => {
    sim = createSimulation(config)
    sim.runUntil({ time: WORKING_S })
    const reader = createGateBookReader({ places: sim.query.transferStalls().map((s) => s.id), carriers: sim.query.landCarriers().map((c) => c.id) })
    book = buildGateBook({ ...reader.read(sim.eventLog(), undefined), land: collectLandWork(sim.query, config) }, WORKING_S)
  })

  it('has every box of the train in one place, and the lifts the stackers made', () => {
    const data = collectTrains(sim.query, config, WORKING_S)
    const train = currentTrain(data)!
    const live = sim.query.train('TRAIN01')
    expect(train.status).toBe('working')
    expect(train.boxes).toHaveLength(Object.keys(live.boxes).length)
    expect(liftsDone(train)).toBeGreaterThan(0)
    // a lift counts once the box is down: the stackers may each hold one more
    expect(live.lifts - liftsDone(train)).toBeLessThanOrEqual(2)
    expect(data.land.train.in).toBe(boxesOfWay(train, 'in').filter((b) => b.doneS !== null).length)
    const placed = wagonsOf(train, 'in', config.rail!.wagons).flatMap((w) => w.boxes)
    expect(placed).toHaveLength(boxesOfWay(train, 'in').length)
    expect(train.expectedReadyS).toBeGreaterThan(WORKING_S)
  })

  it('shows an earlier time as it was then', () => {
    const early = collectTrains(sim.query, config, 7400).trains[0]
    expect(early.status).toBe('arrived')
    expect(liftsDone(early)).toBe(0)
    expect(boxesOfWay(early, 'in').every((b) => b.place === 'train')).toBe(true)
  })

  it('counts the boxes of the shuttles at the gate as the engine does, for trucks and for trains', () => {
    const dropped = sim.eventLog().filter((e) => e.type === 'LandCarrierDropped')
    const byTrain = dropped.filter((e) => e.payload.truckId === null)
    const work = landWork(book, book.land!, gateForecast(book, config, 4).slots)
    const done = work.hours.reduce((n, h) => ({ truck: n.truck + h.done.truck, train: n.train + h.done.train }), { truck: 0, train: 0 })
    expect(done).toEqual({ truck: dropped.length - byTrain.length, train: byTrain.length })
    expect(byTrain.length).toBeGreaterThan(0)
    const all = Object.keys(sim.query.train('TRAIN01').boxes).length
    expect(work.train).toEqual({ id: 'TRAIN01', of: all, left: all - byTrain.length, comesS: null })
    // what is left is spread over the hours to come, none of it lost
    expect(work.hours.reduce((n, h) => n + h.due.train, 0)).toBeCloseTo(all - byTrain.length)
  })

  it('counts the boxes trucks brought and took, the ones that left the terminal included', () => {
    const done = createSimulation(config)
    done.runUntil()
    const { truck } = collectTrains(done.query, config, done.now).land
    const kpis = done.kpiReport().landside!
    expect(truck).toEqual({ in: kpis.boxesDropped, out: kpis.boxesPicked })
    expect(truck.in + truck.out).toBeGreaterThan(0)
  })

  it('has the shuttles for trucks and trains and the reach stackers on the equipment page, as the engine has them', () => {
    const live = createSimulation(config)
    let atWork = 0
    for (let time = 7600; time <= WORKING_S; time += 100) {
      live.runUntil({ time })
      const places = createGateBookReader({ places: live.query.transferStalls().map((s) => s.id), carriers: live.query.landCarriers().map((c) => c.id) }).read(live.eventLog(), undefined).handover!
      const land = landMachines(places, collectTrains(live.query, config, time), time, time)
      expect(land.carriers.map((c) => c.id)).toEqual(live.query.landCarriers().map((c) => c.id))
      expect(land.stackers.map((s) => [s.id, s.carrying])).toEqual(live.query.stackers().map((s) => [s.id, s.carrying]))
      expect(land.carriers.reduce((n, c) => n + c.boxesHour, 0)).toBe(live.eventLog().filter((e) => e.type === 'LandCarrierDropped' && e.t <= time && e.t > time - 3600).length)
      for (const c of land.carriers) {
        expect(c.busy).toBeGreaterThanOrEqual(0)
        expect(c.busy).toBeLessThanOrEqual(1)
        if (c.state !== 'free') {
          atWork++
          expect(carrierDoing(c)).toContain(c.truckId ?? 'train')
        }
      }
    }
    expect(atWork).toBeGreaterThan(0)
  })

  it('says of every import once whether a truck or a train takes it', () => {
    const here = sim.query.containers().filter((c) => c.props.direction === 'IMPORT' && !['truck', 'wagon', 'external', 'vesselSlot'].includes(c.custody.kind))
    const { truck, train } = book.land!.imports
    expect(train.here).toBe(here.filter((c) => leavesBy(c.props, c.full) === 'train').length)
    expect(truck.here + train.here).toBe(here.length)
  })

  it('counts the same boxes for the train on the yard page as on the page of the train', () => {
    const yard = collectYard(sim.query, sim.config, createYardCraneReader()(sim.eventLog()), createCraneWorkReader().cranes(sim.eventLog()), startAges(sim.query), WORKING_S)
    const train = collectTrains(sim.query, config, WORKING_S).trains[0]
    expect(yard.blocks.reduce((n, b) => n + b.forTrain, 0)).toBe(boxesOfWay(train, 'out').filter((b) => b.place === 'yard').length)
    expect(yard.blocks.reduce((n, b) => n + b.trainToDig, 0)).toBe(buried(train).boxes)
  })
})

describe('after the run', () => {
  const sim = createSimulation(config)
  sim.runUntil()

  it('reports the trains in time and the boxes they carried', () => {
    const { rail } = sim.kpiReport()
    const boxes = Object.values(sim.query.train('TRAIN01').boxes)
    expect(rail).toMatchObject({ trainsReady: 1, trainsInTime: 1, boxesIn: boxes.filter((b) => b.way === 'in').length, boxesOut: boxes.filter((b) => b.way === 'out').length, missed: 0 })
    expect(rail!.trains.TRAIN01.spareS).toBeGreaterThan(0)
    expect(createSimulation(fixtures['trucks-beside-the-gate']).kpiReport().rail).toBeUndefined()
  })

  it('tells visits with a train at the track from the others', () => {
    const trains = [{ id: 'T', boxes: [], arriveS: 100, arrivedS: 100, departedS: 200, fromS: 100, toS: 200 }]
    const row = (outS: number, totalS: number) => ({ outS, totalS }) as GateBook['rows'][number]
    expect(visitsWithTrain({ nowS: 300, rows: [row(150, 60), row(160, 80), row(250, 30)] }, trains)).toEqual({ withTrain: 70, without: 30 })
  })
})

describe('the setup choices', () => {
  const small = () => presets[SMALL_PRESET_NAME]()
  const gate = { places: 5, carriers: 3 }

  it('gives a terminal without trains a short one, single or double-stacked', () => {
    for (const stacked of [false, true]) {
      const c = applyOverrides(small(), { handover: gate, trains: { perDay: 2, stacked } })
      expect(validateScenario(c).errors).toEqual([])
      expect(trainSetupOf(c)).toEqual({ perDay: 2, stacked })
    }
  })

  it('keeps one layer at TTI, and its own second train', () => {
    const tti = presets[TTI_PRESET_NAME]()
    expect(mayStack(tti)).toBe(false)
    expect(mayStack(small())).toBe(true)
    expect(applyOverrides(tti, { trains: { perDay: 2, stacked: false } }).rail).toEqual(presets[PEAK_DAY_PRESET_NAME]().rail)
    expect(applyOverrides(tti, { trains: { perDay: 0, stacked: false } }).rail).toBeUndefined()
  })

  it('keeps the trains of a terminal whose own tractors run the boxes, and gives them ground places with shuttles', () => {
    const planned = presets[TTI_2028_PRESET_NAME]()
    expect(applyOverrides(planned, { trains: { perDay: 2, stacked: false } }).rail).toMatchObject({ carriers: { kind: 'tractors' }, timetable: [{}, {}] })
    expect(applyOverrides(planned, { trains: { perDay: 0, stacked: false } }).rail).toBeUndefined()
    const beside = applyOverrides(planned, { handover: gate })
    expect(beside.rail!.carriers).toBeUndefined()
    expect(validateScenario(beside).errors).toEqual([])
  })

  it('has no trains where trucks drive to the blocks', () => {
    expect(applyOverrides(presets[TTI_PRESET_NAME](), { handover: null }).rail).toBeUndefined()
    expect(applyOverrides(small(), { trains: { perDay: 1, stacked: true } }).rail).toBeUndefined()
  })

  it('draws the train in the plan where the 3D view has it, and aims the camera at it', () => {
    const model = new SceneModel(config)
    const train = planOf(config).train!
    expect(train.x0).toBe(model.rail!.trainX0)
    const { region } = viewPresetPose(model, 'trains')!
    expect(region.minX).toBeLessThan(train.x0)
    expect(region.maxZ).toBeGreaterThan(train.z1)
    expect(viewPresetPose(new SceneModel(fixtures['trucks-beside-the-gate']), 'trains')).toBeNull()
    const stacker = model.entityCentre('RS1', 0)!
    expect(stacker.z).toBe(model.rail!.laneZ)
    expect(Number.isFinite(stacker.x)).toBe(true)
  })
})
