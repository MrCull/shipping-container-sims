/** What the 3D view draws of a rail terminal with gantries and cassettes (#602): everything meets where the engine hands a box over. */
import { describe, expect, it } from 'vitest'
import { createSimulation, isCassetteId, LANE_A_M, landsideGraphOf, railLayoutOf, restoreSimulation, STAND_AT_M, trackPoint, trackYaw, type EngineEvent, type EventOf } from '../engine'
import { cassetteYardGround } from '../modules/cassetteYardGround'
import { kindNameKey } from '../modules/entityInspector'
import { railMastSpots } from '../modules/infrastructureLayout'
import { planOf } from '../modules/planModel'
import { eventWords } from '../modules/plainWords'
import { GANTRY_LEGS_Z } from '../modules/railGantryModel'
import { CASSETTE_RAISE_M, SceneModel } from '../modules/sceneModel'
import { collectTrains } from '../modules/trains'
import { viewPresetPose } from '../modules/viewPresets'
import { applyOverrides } from '../scenario/overrides'
import { trainChoices } from '../scenario/railSetup'
import { fixtures } from '../scenario/fixtures'
import { validateScenario } from '../scenario/validate'
import { presets } from '../terminals/presets'
import { createEngineHost } from '../worker/engineHost'
import type { Delta, WorkerRequest } from '../worker/protocol'

const config = fixtures['train-with-cassettes']
const LONDON = 'London Gateway, normal day'
const of = <K extends EngineEvent['type']>(events: readonly EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
/** Difference between two directions of a box, whichever end is its front. */
const askew = (a: number, b: number) => Math.abs(Math.sin(a - b))

/** Runs along `times` as the browser does, and looks at the 3D model just after each: it forgets what lies long behind. */
async function follow(times: readonly number[], look: (model: SceneModel, t: number) => void): Promise<void> {
  const host = createEngineHost()
  const model = new SceneModel(config, config.seed)
  let rid = 0
  const call = async (req: WorkerRequest) => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    model.apply(reply.delta as Delta)
  }
  await call({ op: 'load', config, seed: config.seed })
  for (const t of [...times].sort((x, y) => x - y)) {
    // in one big step the worker sends only where a box ended up
    await call({ op: 'run', condition: { time: t - 1 } })
    await call({ op: 'run', condition: { time: t + 1 } })
    look(model, t)
  }
}

describe('a rail terminal at an angle in the 3D view', () => {
  const END = 10_800
  const sim = createSimulation(config)
  sim.runUntil({ time: END })
  const events = sim.eventLog()
  const rail = railLayoutOf(config)!
  const yard = rail.gantries!

  it('hands every box over without a jump, in place, height and direction', async () => {
    const picks = of(events, 'StackerPicked')
    const downs = of(events, 'StackerSetDown')
    expect(picks.length).toBeGreaterThan(20)
    const at = new Map([...picks, ...downs].map((e) => [e.t, e]))
    await follow([...at.keys()], (model, t) => {
      const e = at.get(t)!
      const where = `${e.type} ${e.payload.containerId} at ${t}`
      expect(model.containerPose(e.payload.containerId, t - 1e-3), where).not.toBeNull()
      const [before, after] = [model.containerPose(e.payload.containerId, e.t - 1e-3)!, model.containerPose(e.payload.containerId, e.t + 1e-3)!]
      expect(far(before, after), where).toBeLessThan(0.15)
      expect(Math.abs(before.y - after.y), where).toBeLessThan(0.1)
      expect(askew(before.yaw ?? 0, after.yaw ?? 0), where).toBeLessThan(0.02)
    })
  })

  it('has a tractor under every cassette that moves, in the same place', async () => {
    const lifted = of(events, 'CassetteLifted')
    expect(lifted.length).toBeGreaterThan(20)
    const towed = new Map([1, 20, 40].flatMap((later) => lifted.map((e) => [e.t + later, e.payload] as const)))
    await follow([...towed.keys()], (model, t) => {
      const { cassetteId, tractorId } = towed.get(t)!
      expect(far(model.truckPose(cassetteId, t), model.truckPose(tractorId, t)), `${cassetteId} at ${t}`).toBeLessThan(0.01)
    })
  })

  it('holds a cassette off the ground on its way, and stands it down before a crane comes', async () => {
    const drives = of(events, 'TruckRoutingToTrack').filter((e) => isCassetteId(e.payload.truckId))
    const left = of(events, 'CassetteLeft')
    expect(Math.min(drives.length, left.length)).toBeGreaterThan(8)
    const look = new Map<number, (m: SceneModel, t: number) => void>()
    for (const e of drives) look.set(e.t + 15, (m, t) => expect(m.truckPose(e.payload.truckId, t).y, `${e.payload.truckId} at ${t}`).toBeCloseTo(CASSETTE_RAISE_M, 6))
    for (const e of left) look.set(e.t, (m, t) => expect(m.truckPose(e.payload.cassetteId, t).y ?? 0, `${e.payload.cassetteId} at ${t}`).toBe(0))
    await follow([...look.keys()], (m, t) => look.get(t)!(m, t))
  })

  it('stands the cassettes on their marks, 45 degrees to the tracks', () => {
    const model = new SceneModel(config, config.seed)
    const marks = cassetteYardGround(landsideGraphOf(config), rail)
    for (const bay of landsideGraphOf(config).track!.bays) {
      const p = model.truckPose(`CS${bay.index + 1}`, 0)
      expect(far(p, trackPoint(yard, bay.x, yard.z + STAND_AT_M))).toBeLessThan(0.01)
      expect(askew(p.yaw, trackYaw(yard) + Math.PI / 4)).toBeLessThan(0.01)
      const sides = marks.filter((m) => m.kind === 'yellow' && m.w === 13 && far(m, p) < 2)
      expect(sides).toHaveLength(2)
      for (const m of sides) expect(askew(m.yaw, p.yaw)).toBeLessThan(0.01)
    }
  })

  it('draws each train on its own track, and the plan and the camera find it', async () => {
    await follow([of(events, 'TrainArrived')[1].t + 60], (model, t) => {
      for (const id of ['TRAIN01', 'TRAIN02']) {
        const track = sim.query.train(id).track!
        expect(model.trainTrackZ(id)).toBe(rail.tracksZ[track])
      }
      const middle = model.entityCentre('TRAIN02', t)!
      expect(far(middle, trackPoint(yard, rail.trainX0 + rail.trainM / 2, rail.tracksZ[1]))).toBeLessThan(0.01)
      const { region } = viewPresetPose(model, 'trains')!
      expect(region.minX).toBeLessThan(middle.x)
      expect(region.maxX).toBeGreaterThan(middle.x)
    })
    expect(planOf(config).train!.turn!.deg).toBeCloseTo(5)
  })

  it('puts no light mast where a gantry drives', () => {
    const spots = railMastSpots(rail, landsideGraphOf(config))
    expect(spots.length).toBeGreaterThan(0)
    // measured across the tracks, from the first
    const across = ([x, z]: [number, number]) => (x - yard.x) * Math.sin(trackYaw(yard)) + (z - yard.z) * Math.cos(trackYaw(yard))
    for (const spot of spots) {
      expect(across(spot)).toBeLessThan(LANE_A_M)
      expect(across(spot)).toBeLessThan(GANTRY_LEGS_Z[0])
    }
  })

  it('names things as what they are', () => {
    expect([kindNameKey('truck', 'CS3'), kindNameKey('truck', 'TL1'), kindNameKey('truck', 'TT1'), kindNameKey('truck', 'T0001'), kindNameKey('stacker', 'RG1'), kindNameKey('stacker', 'RS1')]).toEqual([
      'inspector.kind.cassette', 'inspector.kind.cassetteTractor', 'inspector.kind.railTractor', 'inspector.kind.truck', 'inspector.kind.railGantry', 'inspector.kind.stacker'])
    expect(eventWords('StackerPicked', undefined, ['RG1'])).toBe('Rail gantry picked')
    expect(eventWords('TruckAtStall', undefined, ['CS1'])).toBe('Cassette at stall')
  })

  it('shows the cassettes and gantries on the Trains page', () => {
    const data = collectTrains(sim.query, config, END)
    expect(data.waitsOn).toBe('cassettes')
    expect(data.row.map((p) => p.id)).toEqual(sim.query.trucks().filter((x) => isCassetteId(x.id)).map((x) => x.id))
    expect(data.stackers.reduce((n, s) => n + s.lifts, 0)).toBe(of(events, 'StackerPicked').length)
  })

  it('goes on the same after it was saved with a tractor under a cassette', () => {
    const first = createSimulation(config)
    first.runUntil({ time: of(events, 'CassetteLifted')[3].t + 5 })
    expect(first.query.cassetteTractors().some((x) => x.status === 'towing')).toBe(true)
    const again = restoreSimulation(first.snapshot())
    again.runUntil({ time: END })
    expect(again.eventLogHash()).toBe(sim.eventLogHash())
  })
})

describe('the trains of London Gateway in the settings', () => {
  const own = presets[LONDON]!()

  it('offers none up to its own eleven a day, spread over the day', () => {
    expect(trainChoices(own.rail)).toEqual([0, 1, 2, 4, 6, 8, 11])
    expect(trainChoices(undefined)).toEqual([0, 1, 2])
    const four = applyOverrides(own, { trains: { perDay: 4, stacked: false } })
    expect(validateScenario(four).errors).toEqual([])
    const hours = four.rail!.timetable.map((x) => x.arriveClockS / 3600)
    expect(hours).toHaveLength(4)
    expect(Math.max(...hours) - Math.min(...hours)).toBeGreaterThan(12)
    expect(applyOverrides(own, { trains: { perDay: 0, stacked: false } }).rail).toBeUndefined()
  })
})
