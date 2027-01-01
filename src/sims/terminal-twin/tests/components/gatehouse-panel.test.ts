// @vitest-environment happy-dom
/**
 * Component test: the truck bookings panel, with the real store over the engine host in-process. Fixture
 * `truck-appointment-windows` (30 minute slots, one of them full). Asserts what the user sees in the summary, the slot
 * chart and the list, and that a group, a bar and a truck lead on to the list and the 3D selection.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import type { EngineResponse } from '../../modules/engineClient'
import { createEngineHost } from '../../worker/engineHost'
import type { Delta, EngineInfo, WorkerRequest, WorkerRunCondition } from '../../worker/protocol'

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
const { default: GatehousePanel } = await import('../../components/GatehousePanel.vue')

let pinia: Pinia
let wrapper: VueWrapper | null = null

async function open(scenario: string, until: WorkerRunCondition): Promise<VueWrapper> {
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: scenario }, { autoplay: false })
  await store.controller()!.runUntil(until)
  store.sync()
  await store.openGatehouse()
  wrapper = mount(GatehousePanel, { global: { plugins: [pinia] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}
const id = (w: VueWrapper, name: string) => w.get(`[data-testid=${name}]`)
const figure = (w: VueWrapper, name: string): number => Number(id(w, `tt-gate-fact-${name}`).get('strong').text())
const rows = (w: VueWrapper) => w.findAll('[data-testid=tt-gate-list] tbody tr')

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

it('says how the gate is coping, where the trucks are and what stands out', async () => {
  const w = await open('truck-appointment-windows', { time: 4000 })
  expect(id(w, 'tt-gate-pulse').text()).toMatch(/gate (is running freely|is backed up)|queue at the gate/)
  expect(id(w, 'tt-gate-note').text()).toMatch(/30 minute slots, at most 12.*Turned down: \d+/s)
  const total = useTwinStore().gateBook!.totals.total
  expect(figure(w, 'due') + figure(w, 'gate') + figure(w, 'inside') + figure(w, 'gone')).toBe(total)
  expect(id(w, 'tt-gate-phases').text()).toMatch(/Queueing at the gate .*min.*At the yard crane .*min/s)
  await id(w, 'tt-gate-insight-next-peak').trigger('click')
  expect(rows(w).every((r) => r.attributes('data-stage') === 'due')).toBe(true)
})

it('says how the drivers kept their bookings where they stray from them, and lists those who did not come (#658)', async () => {
  const w = await open('truck-attendance', { time: 7000 })
  const kept = useTwinStore().gateBook!.attendance!
  for (const a of ['early', 'onTime', 'late', 'noShow', 'pending'] as const) expect(id(w, `tt-gate-attendance-${a}`).get('strong').text()).toBe(String(kept[a]))
  expect(id(w, 'tt-gate-attendance-queue').text()).toContain(`${kept.queueMissed} turned up before their slot ended`)
  expect(kept.noShow).toBeGreaterThan(0)
  await id(w, 'tt-gate-fact-absent').trigger('click')
  expect(rows(w)).toHaveLength(kept.noShow)
  expect(rows(w)[0].text()).toContain('Did not come')
  await id(w, 'tt-gate-filter-stage').setValue('cameLate')
  expect(rows(w)).toHaveLength(kept.late)
  expect(rows(w)[0].text()).toContain('Came late')
})

it('says nothing of that where all drivers keep to their booking', async () => {
  const w = await open('truck-appointment-windows', { time: 4000 })
  expect(w.find('[data-testid=tt-gate-attendance]').exists()).toBe(false)
  expect(w.find('[data-testid=tt-gate-fact-absent]').exists()).toBe(false)
})

it('breaks the trucks down by job and by block', async () => {
  const w = await open('truck-appointment-windows', { time: 3000 })
  await id(w, 'tt-gate-view-groups').trigger('click')
  expect(id(w, 'tt-gate-groups').text()).toContain('Collect import')
  await id(w, 'tt-gate-group-block').trigger('click')
  expect(id(w, 'tt-gate-groups').text()).toContain('B01')
  expect(id(w, 'tt-gate-groups').text()).toContain('Not given a block yet')
})

it('a figure and a bar each open the list on their trucks', async () => {
  const w = await open('truck-appointment-windows', { time: 3000 })
  const due = figure(w, 'due')
  await id(w, 'tt-gate-fact-due').trigger('click')
  expect(rows(w)).toHaveLength(due)
  expect(rows(w).every((r) => r.attributes('data-stage') === 'due')).toBe(true)
  await id(w, 'tt-gate-view-slots').trigger('click')
  await id(w, 'tt-gate-slot-1').trigger('click')
  expect(rows(w)).toHaveLength(12) // the full slot
  await id(w, 'tt-gate-filter-group').trigger('click')
  expect(rows(w).length).toBeGreaterThan(12)
})

it('forecasts the bookings still to come, sorts them and leads to their trucks', async () => {
  const w = await open('truck-appointment-windows', { time: 1000 })
  const due = figure(w, 'due')
  await id(w, 'tt-gate-next').trigger('click')
  const slots = () => w.findAll('[data-testid=tt-gate-forecast-table] tbody tr').map((r) => r.attributes('data-slot'))
  expect(slots()).toEqual(['0', '1', '2', '3'])
  expect(id(w, 'tt-gate-forecast-total').text()).toContain(`${due} trucks`)
  expect(id(w, 'tt-gate-forecast').text()).toMatch(/There are no bookings after.*Places left/s)
  await id(w, 'tt-info-sort-trucks').trigger('click')
  expect(slots()[0]).toBe('1') // the full slot
  expect(id(w, 'tt-gate-forecast-picked').text()).toContain('12 trucks') // the busiest, until another is tapped
  await id(w, 'tt-gate-forecast-bar-2').trigger('click')
  const tapped = Number(w.get('tr.picked').findAll('td')[1].text())
  expect(id(w, 'tt-gate-forecast-picked').text()).toContain(`${tapped} trucks`)
  await id(w, 'tt-gate-forecast-list').trigger('click')
  expect(rows(w)).toHaveLength(tapped)
  expect(rows(w).every((r) => r.attributes('data-stage') === 'due')).toBe(true)
})

it('estimates the trucks to come when the scenario takes no bookings', async () => {
  const w = await open('truck-gate-queue', { time: 60 })
  await id(w, 'tt-gate-view-forecast').trigger('click')
  const text = id(w, 'tt-gate-forecast').text()
  expect(text).toContain('Trucks do not book in this scenario')
  expect(text).toContain('Likely range')
  expect(id(w, 'tt-gate-forecast-hour').text()).toMatch(/about \d+ trucks/)
  expect(w.find('[data-testid=tt-gate-forecast-table] .link').exists()).toBe(false)
})

it('shows trucks per hour by visit type, and empty and laden apart on request', async () => {
  const w = await open('truck-appointment-windows', { time: 1000 })
  await id(w, 'tt-gate-view-visits').trigger('click')
  const total = () => w.get('[data-testid=tt-gate-visits-table] tfoot').findAll('td').slice(1).map((c) => Number(c.text()))
  const [all, ...byVisit] = total()
  expect(all).toBe(useTwinStore().gateBook!.totals.total)
  expect(byVisit).toHaveLength(3)
  expect(byVisit.reduce((a, b) => a + b, 0)).toBe(all)
  await id(w, 'tt-info-sort-both').trigger('click')
  await id(w, 'tt-gate-visits-split-box').trigger('click')
  const [same, ...byBox] = total()
  expect(same).toBe(all)
  expect(byBox).toHaveLength(5)
  expect(byBox[0] + byBox[1]).toBe(byVisit[0])
  expect(id(w, 'tt-gate-visits-legend').text()).toContain('Drop off empty')
  for (const bar of w.findAll('[data-testid^=tt-gate-visits-bar-]')) expect(bar.get('.tick').text()).toMatch(/^\d+:00/) // the hour under every bar
  await id(w, 'tt-gate-visits-bar-0').trigger('click')
  expect(id(w, 'tt-gate-visits-picked').text()).toMatch(/came so far, \d+ still to come/)
})

it('searches the list and selects a truck that is here', async () => {
  const w = await open('truck-appointment-windows', { eventType: 'TruckAtStall' })
  const store = useTwinStore()
  await id(w, 'tt-gate-view-list').trigger('click')
  await id(w, 'tt-gate-filter-stage').setValue('inside')
  const truck = w.get('[data-testid=tt-gate-list] .link').text()
  await id(w, 'tt-gate-filter-text').setValue(truck.toLowerCase())
  expect(rows(w).length).toBeGreaterThan(0)
  await w.get('[data-testid=tt-gate-list] .link').trigger('click')
  expect(store.selectedId).toBe(truck)
  await id(w, 'tt-gate-filter-text').setValue('nothing like this')
  expect(w.text()).toContain('No trucks match.')
})

it('says so when the scenario takes no bookings', async () => {
  const w = await open('truck-gate-queue', { time: 3000 })
  expect(id(w, 'tt-gate-note').text()).toContain('no booking system')
  expect(w.find('[data-testid=tt-gate-fact-due]').exists()).toBe(false)
  expect(figure(w, 'gate') + figure(w, 'inside') + figure(w, 'gone')).toBeGreaterThan(0)
})

it('closes, and starts afresh with a new scenario', async () => {
  const w = await open('truck-appointment-windows', { time: 3000 })
  const store = useTwinStore()
  await id(w, 'tt-gatehouse-close').trigger('click')
  expect(store.gatehouseOpen).toBe(false)
  await store.startScenario({ ...store.choice, name: 'tracer-1sts-10-boxes' }, { autoplay: false })
  await store.openGatehouse() // no landside: there is no gatehouse to open
  expect(store.gatehouseOpen).toBe(false)
})

it('shows the truck places beside the gate and what their shuttles do (#577), and selects the truck or shuttle clicked', async () => {
  const w = await open('trucks-beside-the-gate', { eventType: 'LandCarrierPicked' })
  const card = id(w, 'tt-gate-places')
  expect(card.findAll('.places li')).toHaveLength(3)
  const shuttle = card.get('.shuttles li.is-carry')
  const [, carrierId, truckId] = shuttle.text().match(/^(SHC\d+) ?(?:taking a box off|bringing a box from B\d+ to) truck (T\d+)/)!
  expect(card.findAll('.places li.here').some((li) => li.text().includes(truckId))).toBe(true)
  await shuttle.get('button').trigger('click')
  expect(useTwinStore().selectedId).toBe(carrierId)
})
