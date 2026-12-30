// @vitest-environment happy-dom
/**
 * Component test: a tap by finger only names the machine, tapping the label opens the inspector on it, and an event
 * looked at earlier is gone once the inspector is closed. Real store over the engine host in-process. The touch itself
 * is in `browser/terminal-twin-phone.smoke.ts`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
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

const { useTwinStore } = await import('../../store/twinStore')
const { default: InspectorPanel } = await import('../../components/debug/InspectorPanel.vue')
const { default: TapLabel } = await import('../../components/TapLabel.vue')

let pinia: Pinia
let wrappers: VueWrapper[] = []
const label = () => document.querySelector<HTMLElement>('[data-testid="tt-tap-label"]')
const eventHeading = () => document.querySelector('[data-testid="tt-event-heading"]')
const toggle = () => document.querySelector<HTMLElement>('[data-testid="tt-inspector-toggle"]')!

beforeEach(async () => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: 'two-vessels-compete-for-berth' }, { autoplay: false })
  const options = { global: { plugins: [pinia] }, attachTo: document.body }
  wrappers = [mount(InspectorPanel, options), mount(TapLabel, options)]
})
afterEach(() => {
  vi.useRealTimers()
  for (const w of wrappers) w.unmount()
  useTwinStore().dispose()
})

function tap(id: string | null, gatehouse = false): void {
  const store = useTwinStore()
  store.showTapped({ id, gatehouse })
  store.placeTapped({ x: 200, y: 200 })
}

it('names the tapped machine and opens the inspector only from the label', async () => {
  const store = useTwinStore()
  tap('STS01')
  await flushPromises()
  expect(label()!.textContent).toContain('STS crane STS01')
  expect(store.inspectorOpen).toBe(false)
  expect(store.selectedId).toBeNull()

  label()!.click()
  await flushPromises()
  expect(label()).toBeNull()
  expect(store.inspectorOpen).toBe(true)
  expect(document.querySelector('[data-testid="tt-entity-heading"]')!.textContent).toContain('STS crane STS01')
  expect(store.bayViewerVesselId).toBeNull()
})

it('opens the bay viewer of a vessel only from the label', async () => {
  const store = useTwinStore()
  tap('V001')
  await flushPromises()
  const { name } = store.config!.vessels.find((v) => v.id === 'V001')!
  expect(name).toBeTruthy()
  expect(label()!.textContent).toContain(`Vessel ${name}`)
  expect(store.bayViewerVesselId).toBeNull()
  label()!.click()
  await flushPromises()
  expect(store.bayViewerVesselId).toBe('V001')
})

it('takes the label away after a few seconds, and hides it while the machine is off screen', async () => {
  vi.useFakeTimers()
  const store = useTwinStore()
  tap('STS01')
  store.placeTapped(null)
  await flushPromises()
  expect(label()).toBeNull()
  store.placeTapped({ x: 10, y: 10 })
  await flushPromises()
  expect(label()).not.toBeNull()
  vi.advanceTimersByTime(10_000)
  await flushPromises()
  expect(label()).toBeNull()
  expect(store.inspectorOpen).toBe(false)
})

it('forgets the event when the inspector is closed, also one still being fetched', async () => {
  const store = useTwinStore()
  await store.runTo(700)
  const { id } = (await store.controller()!.query<{ id: number }[]>('eventLog')).at(-1)!
  await store.inspectEvent(id)
  await flushPromises()
  expect(eventHeading()).not.toBeNull()

  toggle().click()
  await flushPromises()
  store.select('STS01')
  await flushPromises()
  expect(eventHeading()).toBeNull()

  const pending = store.inspectEvent(id)
  toggle().click()
  await pending
  await flushPromises()
  expect(store.inspectorOpen).toBe(false)
  expect(store.inspectedEvent).toBeNull()
})

it('shows the tapped machine, not an event opened earlier', async () => {
  const store = useTwinStore()
  await store.runTo(700)
  const { id } = (await store.controller()!.query<{ id: number }[]>('eventLog')).at(-1)!
  await store.inspectEvent(id)
  tap('STS01')
  await flushPromises()
  expect(eventHeading()).not.toBeNull()
  label()!.click()
  await flushPromises()
  expect(eventHeading()).toBeNull()
})

it('keeps one side panel open on a narrow window, and both on a wide one', async () => {
  const store = useTwinStore()
  const wide = window.innerWidth
  try {
    window.innerWidth = 820
    store.toggleFeed()
    await flushPromises()
    store.select('V001')
    await flushPromises()
    expect([store.feedOpen, store.inspectorOpen]).toEqual([false, true])
    expect(document.querySelector('[data-testid="tt-entity-heading"]')!.textContent).toContain('HMM Tarifa (V001)')
    store.toggleFeed()
    await flushPromises()
    expect([store.feedOpen, store.inspectorOpen]).toEqual([true, false])
    window.innerWidth = 1440
    store.toggleInspector()
    await flushPromises()
    expect([store.feedOpen, store.inspectorOpen]).toEqual([true, true])
  } finally {
    window.innerWidth = wide
  }
})
