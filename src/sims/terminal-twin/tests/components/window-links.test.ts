// @vitest-environment happy-dom
/**
 * Component test: the ways between the Dashboard, the bay viewer with its crane plan, and the truck bookings (#519), with
 * the real stores over the engine host in-process. Asserts that Back returns to where a link was, that Esc closes one
 * thing at a time, and that a figure shown in two windows is the same at the same time.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { defineComponent, h } from 'vue'
import type { EngineResponse } from '../../modules/engineClient'
import { vesselProgress } from '../../modules/bayView'
import type { OverviewData } from '../../modules/infoOverview'
import type { QuayCranesData } from '../../modules/quayCranes'
import type { YardData } from '../../modules/yardBlocks'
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
const { useInfoStore } = await import('../../store/infoStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')
const { default: InfoWindow } = await import('../../components/info/InfoWindow.vue')
const { default: BayViewer } = await import('../../components/BayViewer.vue')
const { default: GatehousePanel } = await import('../../components/GatehousePanel.vue')

let pinia: Pinia
let w: VueWrapper

/** The three windows as `TerminalTwin.vue` shows them, with the keyboard. */
const Windows = defineComponent(() => {
  useTwinShortcuts()
  const [store, info] = [useTwinStore(), useInfoStore()]
  return () => [store.bayViewerVesselId ? h(BayViewer) : null, store.gatehouseOpen ? h(GatehousePanel) : null, info.page ? h(InfoWindow) : null]
})

async function boot(scenario: string, time: number) {
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: scenario }, { autoplay: false })
  await store.controller()!.runUntil({ time })
  store.sync()
  w = mount(Windows, { global: { plugins: [pinia] }, attachTo: document.body })
  return { store, info: useInfoStore() }
}
const id = (name: string) => w.get(`[data-testid=${name}]`)
const has = (name: string): boolean => w.find(`[data-testid=${name}]`).exists()
const press = async (el: { trigger(e: string): Promise<void> }) => {
  await el.trigger('click')
  await flushPromises()
}
/** The link with this text inside a part of a window. */
const link = (part: string, text: string) => id(part).findAll('button').find((b) => b.text() === text)!
const esc = async () => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await flushPromises()
}
const title = () => id('tt-info-title').text()

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})
afterEach(() => {
  w.unmount()
  useTwinStore().dispose()
})

it('goes from a crane to the crane plan, on to another crane, and back the same way', async () => {
  const { store, info } = await boot('crane-split-4sts', 1500)
  info.open({ page: 'machine', id: 'STS02' })
  await flushPromises()
  await press(id('tt-info-crane-plan'))
  expect(has('tt-info')).toBe(false)
  expect([store.bayViewerVesselId, store.bayViewMode]).toEqual(['V001', 'crane-plan'])
  expect(id('tt-bay-crane-pages').findAll('button').map((b) => b.text())).toEqual(['STS01', 'STS02', 'STS03', 'STS04'])
  expect(id('tt-panel-back').attributes('aria-label')).toBe('Back to STS02')

  // another view and bay: Back returns to these, not to the ones it opened on
  store.setBayViewMode('bays')
  const other = store.bayViewData!.packages.find((p) => p.stsId === 'STS04')!
  store.setBayViewerBay(other.bay)
  await flushPromises()
  await press(link('tt-bay-crane-pages', 'STS04'))
  expect(title()).toBe('STS04')
  await press(id('tt-info-bay-view')) // the same window once more, on the crane's own bay and plan
  await press(id('tt-panel-back'))
  expect(title()).toBe('STS04')
  await press(id('tt-info-back'))
  expect([store.bayViewerVesselId, store.bayViewMode, store.bayViewerBay]).toEqual(['V001', 'bays', other.bay])
  await press(id('tt-panel-back'))
  expect(title()).toBe('STS02')
  expect(has('tt-bay-viewer')).toBe(false)
  expect(has('tt-info-back')).toBe(false)
})

it('offers no way back from a window opened by itself, and Back to it from a page', async () => {
  const { store } = await boot('crane-split-4sts', 1500)
  await store.openBayViewer('V001')
  store.setBayViewMode('ship')
  await flushPromises()
  expect(has('tt-panel-back')).toBe(false)
  await press(link('tt-bay-crane-pages', 'STS03'))
  expect(title()).toBe('STS03')
  await press(id('tt-info-back'))
  expect(has('tt-info')).toBe(false)
  expect(id('tt-bay-mode').attributes('data-mode')).toBe('ship')
  expect(has('tt-panel-back')).toBe(false)
})

it('closes one thing for each Esc, the one on top first', async () => {
  const { store, info } = await boot('crane-split-4sts', 1500)
  info.open({ page: 'machine', id: 'STS02' })
  await flushPromises()
  await press(id('tt-info-bay-view'))
  await press(link('tt-bay-crane-pages', 'STS02'))
  expect([has('tt-info'), has('tt-bay-viewer')]).toEqual([true, true])
  await esc()
  expect([has('tt-info'), has('tt-bay-viewer')]).toEqual([false, true])
  await esc()
  expect(has('tt-bay-viewer')).toBe(false)

  // closed, the window is no longer a step: the Dashboard opens anew
  info.open({ page: 'machine', id: 'STS02' })
  await flushPromises()
  await press(id('tt-info-bay-view'))
  await esc()
  expect([has('tt-info'), has('tt-bay-viewer'), store.bayViewerVesselId]).toEqual([false, false, null])
  info.toggle()
  await flushPromises()
  expect(title()).toBe('Dashboard')
  expect(has('tt-info-back')).toBe(false)
})

it('goes from the overview to the truck bookings, on to a block, and back to the same list', async () => {
  const { store, info } = await boot('landside-morning-peak', 3600)
  info.toggle()
  await flushPromises()
  await press(id('tt-info-stage-gate').get('button'))
  expect(id('tt-panel-back').attributes('aria-label')).toBe('Back to Dashboard')
  await press(id('tt-gate-fact-inside'))
  const block = id('tt-gate-list').findAll('button').find((b) => /^B\d+$/.test(b.text()))!
  const name = block.text()
  await press(block)
  expect(title()).toBe(`Block ${name}`)

  await press(id('tt-info-block-bookings'))
  expect(id('tt-gate-filter-group').text()).toBe(name)
  const blocks = id('tt-gate-list').findAll('button').map((b) => b.text()).filter((x) => /^B\d+$/.test(x))
  expect(new Set(blocks)).toEqual(new Set([name]))
  await press(id('tt-panel-back'))
  await press(id('tt-info-back'))
  expect([store.gateView, store.gateFilter.stage, store.gateFilter.group]).toEqual(['list', 'inside', null])
  await press(id('tt-panel-back'))
  expect(title()).toBe('Dashboard')
  expect(has('tt-gatehouse')).toBe(false)
})

it('leads up from the truck bookings to the Dashboard, and closes the bay viewer for them', async () => {
  const { store, info } = await boot('landside-morning-peak', 900)
  await store.openGatehouse()
  await flushPromises()
  expect(has('tt-panel-back')).toBe(false)
  await press(id('tt-gate-dashboard'))
  expect(title()).toBe('Dashboard')
  await press(link('tt-info-ships', store.config!.vessels[0].name!))
  expect([has('tt-bay-viewer'), has('tt-gatehouse')]).toEqual([true, false])
  await press(id('tt-panel-back'))
  await press(id('tt-info-back'))
  expect([has('tt-bay-viewer'), has('tt-gatehouse'), info.page]).toEqual([false, true, null])
})

it('links a block to the quay cranes that wait for its boxes, with the same waiting on both pages', async () => {
  const { store, info } = await boot('vessel-ordering-pod-weight', 1)
  await store.controller()!.runUntil({ eventType: 'StsWaitingForBox' })
  await store.controller()!.runTo(store.controller()!.displayTime + 65)
  store.sync()
  const now = store.controller()!.displayTime
  const yard = await store.controller()!.query<YardData>('yard', undefined, now)
  const { cranes } = await store.controller()!.query<QuayCranesData>('quayCranes', undefined, now)
  for (const b of yard.blocks) expect(b.waitS).toBe(cranes.flatMap((c) => c.waitBlocks).filter((x) => x.blockId === b.id).reduce((n, x) => n + x.s, 0))

  const block = yard.blocks.find((b) => b.waitingSts.length > 0)!
  info.open({ page: 'block', id: block.id })
  await flushPromises()
  const lead = id('tt-info-lead')
  expect(lead.text()).toMatch(/^STS\d+ waits for a box from here now\. /)
  await press(lead.get('button'))
  expect(title()).toBe(block.waitingSts[0])
})

it('says the same of ships, cranes and trucks in every window', async () => {
  const { store } = await boot('landside-morning-peak', 900)
  const overview = await store.controller()!.query<OverviewData>('overview', undefined, store.controller()!.displayTime)
  await store.openGatehouse()
  await flushPromises()
  expect(id('tt-gate-fact-inside').get('strong').text()).toBe(String(overview.gate!.inside))
  expect(id('tt-gate-fact-gate').get('strong').text()).toBe(String(overview.gate!.queue))

  const ship = overview.ships.find((s) => s.at === 'quay')!
  await store.openBayViewer(ship.id)
  store.setBayViewMode('crane-plan')
  await flushPromises()
  const { overall } = vesselProgress(store.bayViewData!, 'load')
  expect([overall.done, overall.total]).toEqual([ship.done, ship.boxes])
  const cranes = overview.equipment.quay!.cranes.filter((c) => c.vesselId === ship.id && c.left > 0)
  expect(cranes.length).toBeGreaterThan(0)
  for (const c of cranes) expect(id(`tt-crane-plan-key-crane-${c.id}`).text()).toContain(`${c.left} to go`)
})
