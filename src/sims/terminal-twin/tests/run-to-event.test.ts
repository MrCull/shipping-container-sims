/** Run to the next rehandle, train arrival or TOS failure (#643): the controller over the engine host in-process. */
import { describe, expect, it } from 'vitest'
import type { EngineResponse } from '../modules/engineClient'
import { runToEventsOf } from '../modules/runToEvents'
import { TwinController } from '../modules/twinController'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { createEngineHost } from '../worker/engineHost'
import type { Delta, EngineInfo, EventSummary, WorkerRequest } from '../worker/protocol'

const rehandles = fixtures['rehandle-random-yard']
const trains = fixtures['train-in-and-out']
const tracer = fixtures['tracer-1sts-10-boxes']
const failing = (latency: object): ScenarioConfig => ({ ...tracer, decisions: { points: { stsGroundPosition: { latency } } } })

async function loaded(cfg: ScenarioConfig) {
  const host = createEngineHost()
  let rid = 0
  const ctl = new TwinController(() => {}, {
    async request<T>(req: WorkerRequest): Promise<EngineResponse<T>> {
      const reply = await host.handle({ ...req, rid: ++rid })
      if (!reply.ok) throw new Error(reply.error)
      return { result: reply.result as T, delta: reply.delta as Delta, info: reply.info as EngineInfo }
    },
    dispose() {},
  })
  await ctl.load(cfg, cfg.seed)
  return ctl
}
/** Every event of a type in the whole run. */
async function all(cfg: ScenarioConfig, type: string): Promise<EventSummary[]> {
  const ctl = await loaded(cfg)
  await ctl.runUntil()
  return (await ctl.query<EventSummary[]>('eventLog')).filter((e) => e.type === type)
}

describe('which events a scenario can have', () => {
  it('goes by its yard, trains and injected failures', () => {
    expect(runToEventsOf(tracer)).toEqual([])
    expect(runToEventsOf(rehandles)).toEqual(['rehandle'])
    expect(runToEventsOf(trains)).toEqual(['rehandle', 'train'])
    for (const latency of [{ errorPct: 5 }, { timeoutPct: 5 }, { delay: { kind: 'fixed', ms: 5000 } }, { delay: { kind: 'exponential', meanMs: 10 } }]) expect(runToEventsOf(failing(latency)), JSON.stringify(latency)).toEqual(['tosFailure'])
    for (const latency of [{}, { errorPct: 0 }, { delay: { kind: 'uniform', minMs: 0, maxMs: 400 } }]) expect(runToEventsOf(failing(latency)), JSON.stringify(latency)).toEqual([])
  })
})

describe('running to an event', () => {
  it('leaves a later breakpoint the look-ahead stands at for Play to stop at', async () => {
    const [first] = await all(rehandles, 'RehandleRequired')
    const ctl = await loaded(rehandles)
    await ctl.passthrough({ op: 'advance', to: first!.t }) // past the event, and only then the breakpoint
    await ctl.setBreakpoints([{ id: 7, kind: 'eventType', value: 'AscJobAssigned' }])
    const ahead = await ctl.passthrough<{ now: number }>({ op: 'advance', to: first!.t + 3600 })
    expect(ahead).toBeDefined()
    const stood = ctl.info!.now
    expect(stood).toBeGreaterThan(first!.t)
    expect(await ctl.runToEvent('RehandleRequired')).toEqual(first)
    expect([ctl.displayTime, ctl.breakHit]).toEqual([first!.t, null])
    ctl.play()
    for (let i = 0; i < 2000 && !ctl.breakHit; i++) {
      ctl.tick(i * 1000)
      await new Promise((r) => setTimeout(r, 0))
    }
    expect([ctl.breakHit?.breakpointId, ctl.breakHit?.event.t, ctl.paused]).toEqual([7, stood, true])
  })

  it('gives null, paused at the end, when the run ends by its clock before the event', async () => {
    const cfg: ScenarioConfig = { ...rehandles, endConditions: { simDurationS: 60 } }
    const ctl = await loaded(cfg)
    expect(await ctl.runToEvent('RehandleRequired')).toBeNull()
    expect([ctl.paused, ctl.displayTime]).toEqual([true, 60])
  })

  it('visits every rehandle in turn, paused at each, then says there is none', async () => {
    const expected = await all(rehandles, 'RehandleRequired')
    expect(expected.length).toBeGreaterThan(1)
    const ctl = await loaded(rehandles)
    ctl.play()
    for (const e of expected) {
      expect(await ctl.runToEvent('RehandleRequired')).toEqual(e)
      expect([ctl.paused, ctl.displayTime]).toEqual([true, e.t])
    }
    expect(await ctl.runToEvent('RehandleRequired')).toBeNull()
    expect([ctl.info!.status, ctl.breakHit]).toEqual(['ended', null])
    expect(ctl.ended).toBe(true)
  })

  it.each([['TrainArrived', trains], ['DecisionFailed', failing({ errorPct: 100 })]] as const)('stops at %s', async (type, cfg) => {
    const [first] = await all(cfg, type)
    const ctl = await loaded(cfg)
    expect(await ctl.runToEvent(type)).toEqual(first)
    expect(ctl.displayTime).toBe(first!.t)
  })

  it('finds an event the engine has already passed while the display is behind', async () => {
    const [first, second] = await all(rehandles, 'RehandleRequired')
    const ctl = await loaded(rehandles)
    await ctl.passthrough({ op: 'advance', to: second!.t + 1 }) // as the look-ahead does
    expect(ctl.displayTime).toBe(0)
    expect(await ctl.runToEvent('RehandleRequired')).toEqual(first)
    expect(ctl.displayTime).toBe(first!.t)
    expect(await ctl.runToEvent('RehandleRequired')).toEqual(second)
  })

  it('goes on behind the event shown, also among events of one instant', async () => {
    const same = (await all(tracer, 'StsPicked'))[0]!
    const ctl = await loaded(tracer)
    await ctl.passthrough({ op: 'advance', to: same.t + 1 })
    const at = (await ctl.query<EventSummary[]>('eventLog')).filter((e) => e.t === same.t)
    const host = (after: { t: number; eventId: number | null }, type: EventSummary['type']) => ctl.passthrough<EventSummary | null>({ op: 'runToEvent', type, after })
    expect((await host({ t: same.t, eventId: null }, 'StsPicked'))!.t).toBeGreaterThan(same.t)
    const next = at[at.findIndex((e) => e.id === same.id) + 1]!
    expect(next, 'an event at the same instant').toBeDefined()
    expect(await host({ t: same.t, eventId: same.id }, next.type)).toEqual(next)
  })

  it('stops at a user breakpoint that comes first, run or already reached by the look-ahead, and leaves none of its own', async () => {
    const [first] = await all(rehandles, 'RehandleRequired')
    const breakpoint = { id: 7, kind: 'eventType', value: 'AscJobAssigned' } as const
    for (const ahead of [false, true]) {
      const ctl = await loaded(rehandles)
      await ctl.setBreakpoints([breakpoint])
      if (ahead) await ctl.passthrough({ op: 'advance', to: first!.t + 1 })
      expect(await ctl.runToEvent('RehandleRequired'), `ahead: ${ahead}`).toBeNull()
      expect(ctl.breakHit?.breakpointId).toBe(7)
      expect(ctl.displayTime).toBe(ctl.breakHit!.event.t)
      expect(ctl.displayTime).toBeLessThan(first!.t)
      // pressed again it goes on, not stuck at the same breakpoint
      const t = ctl.displayTime
      await ctl.runToEvent('RehandleRequired')
      expect(ctl.displayTime).toBeGreaterThanOrEqual(t)
      await ctl.setBreakpoints([])
      await ctl.runUntil()
      expect([ctl.breakHit, ctl.info!.status]).toEqual([null, 'ended'])
    }
  })
})
