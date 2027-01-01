// @vitest-environment happy-dom
/**
 * Component test (#654): where the box was while a quay crane waited for it, in the Inspector, with the real Pinia store over
 * the engine host in-process (no worker, no 3D). Fixture `load-1sts-10-boxes-1block`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createSimulation, type EventOf } from '../../engine'
import type { EngineResponse } from '../../modules/engineClient'
import { fixtures } from '../../scenario/fixtures'
import { createEngineHost } from '../../worker/engineHost'
import type { Delta, EngineInfo, WorkerRequest } from '../../worker/protocol'

vi.mock('../../modules/engineClient', () => ({
  EngineClient: class {
    private host = createEngineHost()
    private rid = 0
    async request<T>(req: WorkerRequest): Promise<EngineResponse<T>> {
      const reply = await this.host.handle({ ...req, rid: ++this.rid })
      if (!reply.ok) throw new Error(reply.error)
      return { result: reply.result as T, delta: reply.delta as Delta, info: reply.info as EngineInfo }
    }
    dispose() {}
  },
}))

const { useTwinStore } = await import('../../store/twinStore')
const { default: InspectorPanel } = await import('../../components/debug/InspectorPanel.vue')

const FIXTURE = 'load-1sts-10-boxes-1block'
const sim = createSimulation(fixtures[FIXTURE], {}, { seed: 1 })
sim.runUntil()
const end = sim.eventLog().find((e): e is EventOf<'StsBoxWaitEnded'> => e.type === 'StsBoxWaitEnded')!
const { stsId, containerId, waitedS } = end.payload

let w: VueWrapper
const trace = () => w.find('[data-testid=tt-box-wait]')

async function runTo(time: number): Promise<void> {
  const store = useTwinStore()
  await store.controller()!.runUntil({ time })
  store.sync()
  await vi.advanceTimersByTimeAsync(600)
  await flushPromises()
}

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: FIXTURE, seed: 1 }, { autoplay: false })
  w = mount(InspectorPanel, { global: { plugins: [pinia] } })
  store.select(stsId)
  await flushPromises()
})
afterEach(() => {
  w.unmount()
  vi.useRealTimers()
})

async function find(): Promise<void> {
  await w.get('[data-testid=tt-box-wait-find]').trigger('click')
  await flushPromises()
}

describe('the last wait of a crane for a box', () => {
  it('says when there was none yet', async () => {
    await find()
    expect(trace().exists()).toBe(false)
    expect(w.text()).toContain('had not waited for a box by T+')
  })

  it('follows an open wait to its end, and links to the box and the machines', async () => {
    await runTo(end.t - 5)
    await find()
    expect(trace().text()).toContain(`${stsId} has been waiting for ${containerId}`)
    await runTo(end.t + 1)
    expect(trace().text()).toContain(`${stsId} waited ${useTwinStore().fmt.duration(waitedS)} for ${containerId}`)
    expect(trace().findAll('li').map((li) => li.attributes('data-place'))).toEqual(['yard', 'yardCrane', 'pad', 'shuttle'])
    expect(trace().find('[data-testid=tt-box-wait-misfit]').exists()).toBe(false)
    await trace().findAll('button').find((b) => b.text() === containerId)!.trigger('click')
    expect(useTwinStore().selectedId).toBe(containerId)
  })

  it('goes with a reset, and is open again for a display before its end', async () => {
    await runTo(end.t + 1)
    await find()
    expect(trace().text()).toContain('waited')
    await useTwinStore().reset()
    await flushPromises()
    expect(trace().exists()).toBe(false)
    await runTo(end.t - 5)
    useTwinStore().select(stsId)
    await flushPromises()
    await find()
    expect(trace().text()).toContain('has been waiting')
  })
})
