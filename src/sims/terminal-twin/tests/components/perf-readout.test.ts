// @vitest-environment happy-dom
/**
 * Component test (#641): the performance panel asks before the benchmark replaces the loaded run. The real store and the Esc
 * shortcut over the engine host in-process, paused part-way through `tracer-1sts-10-boxes`; the benchmark itself is a fake
 * (`browser/terminal-twin-benchmark.prod.smoke.ts` runs the real one).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { defineComponent, h } from 'vue'
import type { EngineResponse } from '../../modules/engineClient'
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
const start = vi.fn(() => Promise.resolve(null))
vi.mock('../../composables/useFrameBenchmark', () => ({ useFrameBenchmark: () => ({ start, cancel: vi.fn() }) }))

const { useTwinStore } = await import('../../store/twinStore')
const { usePerfStore } = await import('../../store/perfStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')
const { default: PerfReadout } = await import('../../components/PerfReadout.vue')

let pinia: Pinia
let w: VueWrapper
const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    return () => h(PerfReadout)
  },
})
const press = async (id: string) => w.get(`[data-testid=tt-benchmark-${id}]`).trigger('click')
const asking = () => w.find('[data-testid=tt-benchmark-ask]').exists()

beforeEach(async () => {
  localStorage.clear()
  start.mockClear()
  pinia = createPinia()
  setActivePinia(pinia)
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: 'tracer-1sts-10-boxes' }, { autoplay: false })
  await store.controller()!.runTo(330)
  store.pause()
  store.sync()
  store.select('STS01')
  usePerfStore().overlayVisible = true
  w = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
})
afterEach(() => w.unmount())

it('keeps the run, its time, selection and pause when the answer is no, by button or Esc', async () => {
  const store = useTwinStore()
  const before = () => [store.choice.name, store.displayTime, store.selectedId, store.paused, store.inspectorOpen, store.runCount]
  const was = before()
  for (const no of [() => press('keep'), async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))]) {
    await press('start')
    expect(asking()).toBe(true)
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-testid')).toBe('tt-benchmark-keep')
    await no()
    await flushPromises()
    expect(asking()).toBe(false)
    expect(before()).toEqual(was)
  }
  expect(start).not.toHaveBeenCalled()
})

it('leaves a playing run playing', async () => {
  const store = useTwinStore()
  store.togglePause()
  await press('start')
  await press('keep')
  expect(store.paused).toBe(false)
  store.pause()
})

it('starts the benchmark once when confirmed', async () => {
  await press('start')
  expect(start).not.toHaveBeenCalled()
  await press('confirm')
  expect(start).toHaveBeenCalledTimes(1)
  expect(asking()).toBe(false)
})

it('drops the question with the panel, and with the run it was about', async () => {
  await press('start')
  usePerfStore().toggleOverlay()
  usePerfStore().toggleOverlay()
  await flushPromises()
  expect(asking()).toBe(false)
  await press('start')
  await useTwinStore().reset()
  await flushPromises()
  expect(asking()).toBe(false)
})
