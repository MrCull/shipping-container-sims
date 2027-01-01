// @vitest-environment happy-dom
/**
 * Component test: the Dashboard (info window) with the quay crane (#514), shuttle (#515), yard crane (#516), yard (#521), all equipment (#517) and overview pages (#518), with the real stores over the engine host in-process.
 * Asserts the ways round it (up, across, back, 3D), what a crane's page says, and that it only asks the engine while open.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import type { EngineResponse } from '../../modules/engineClient'
import type { OverviewData } from '../../modules/infoOverview'
import type { EquipmentData } from '../../modules/infoEquipment'
import type { QuayCranesData } from '../../modules/quayCranes'
import { DEFAULT_ASC_KINEMATICS } from '../../scenario/builder'
import { boxesInBay, worstBay, type YardData } from '../../modules/yardBlocks'
import type { YardCranesData } from '../../modules/yardCranes'
import type { ShuttlesData } from '../../modules/shuttles'
import type { TwinView } from '../../store/twinStore'
import { createEngineHost } from '../../worker/engineHost'
import type { Delta, EngineInfo, WorkerRequest } from '../../worker/protocol'

const asked: WorkerRequest[] = []

vi.mock('../../modules/engineClient', () => ({
  EngineClient: class {
    private host = createEngineHost()
    private rid = 0
    async request<T>(req: WorkerRequest): Promise<EngineResponse<T>> {
      asked.push(req)
      const reply = await this.host.handle({ ...req, rid: ++this.rid })
      if (!reply.ok) throw new Error(reply.error)
      return { result: reply.result as T, delta: reply.delta as Delta, info: reply.info as EngineInfo }
    }
    dispose() {}
  },
}))

const { useTwinStore } = await import('../../store/twinStore')
const { useInfoStore } = await import('../../store/infoStore')
const { default: InfoWindow } = await import('../../components/info/InfoWindow.vue')
const { default: InspectorPanel } = await import('../../components/debug/InspectorPanel.vue')

let pinia: Pinia
const mounted: VueWrapper[] = []

async function boot(scenario: string, time: number) {
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: scenario }, { autoplay: false })
  await store.controller()!.runUntil({ time })
  store.sync()
  return store
}
function show(component: typeof InfoWindow | typeof InspectorPanel): VueWrapper {
  const w = mount(component, { global: { plugins: [pinia] }, attachTo: document.body })
  mounted.push(w)
  return w
}
const id = (w: VueWrapper, name: string) => w.get(`[data-testid=${name}]`)
const press = async (w: VueWrapper, name: string) => {
  await id(w, name).trigger('click')
  await flushPromises()
}
/** One step up the path. */
const up = async (w: VueWrapper) => {
  await id(w, 'tt-info-path').findAll('button').at(-1)!.trigger('click')
  await flushPromises()
}
const tabs = (w: VueWrapper) => w.findAll('[data-testid^=tt-info-main-]').map((b) => b.text())
const title = (w: VueWrapper) => id(w, 'tt-info-title').text()
const queries = () => asked.filter((r) => r.op === 'query' && r.kind === 'quayCranes')

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  asked.length = 0
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  useTwinStore().dispose()
  vi.useRealTimers()
})

it('goes from a selected crane to its page, up to them all, across to another, back, and to 3D', async () => {
  const store = await boot('crane-split-4sts', 1500)
  const info = useInfoStore()
  store.select('STS02')
  const inspector = show(InspectorPanel)
  await flushPromises()
  await press(inspector, 'tt-open-info')
  const w = show(InfoWindow)
  await flushPromises()
  expect(title(w)).toBe('STS02')
  expect(w.find('[data-testid=tt-info-back]').exists()).toBe(false)

  await up(w)
  expect(title(w)).toBe('Quay cranes')
  expect(w.findAll('[data-testid=tt-info-crane-row]')).toHaveLength(4)

  await w.get('[data-testid=tt-info-crane-row][data-id=STS04]').trigger('click')
  await flushPromises()
  expect(title(w)).toBe('STS04')
  await press(w, 'tt-info-next-machine') // round to the first
  expect(title(w)).toBe('STS01')
  await press(w, 'tt-info-prev')
  expect(title(w)).toBe('STS04')
  await press(w, 'tt-info-chip-STS03')
  expect(title(w)).toBe('STS03')
  await id(w, 'tt-info-pick').setValue('type:sts')
  await flushPromises()
  expect(title(w)).toBe('Quay cranes')

  for (const before of ['STS03', 'STS04', 'STS01', 'STS04', 'Quay cranes', 'STS02']) {
    await press(w, 'tt-info-back')
    expect(title(w)).toBe(before)
  }

  const cameraTo = vi.fn(() => true)
  store.attachView({ cameraTo } as unknown as TwinView)
  await press(w, 'tt-info-next-machine')
  await press(w, 'tt-info-show-3d')
  expect(info.page).toBeNull()
  expect(store.selectedId).toBe('STS03')
  expect(cameraTo).toHaveBeenCalledWith('STS03')
})

it('offers no page for something that has none', async () => {
  const store = await boot('crane-split-4sts', 300)
  store.select('V001')
  const inspector = show(InspectorPanel)
  await flushPromises()
  expect(id(inspector, 'tt-entity-heading').text()).toContain('V001')
  expect(inspector.find('[data-testid=tt-open-info]').exists()).toBe(false)
  useInfoStore().open({ page: 'machine', id: 'V001' })
  useInfoStore().open({ page: 'type', kind: 'shc' }) // the scenario has no shuttles
  expect(useInfoStore().page).toBeNull()
})

it('goes from a shuttle to its quay crane and back to the shuttle, with a link to the block', async () => {
  const store = await boot('shc-queue-chained', 1)
  await store.controller()!.runUntil({ eventType: 'ShcPicked' })
  await store.controller()!.runTo(store.controller()!.displayTime + 1)
  store.sync()
  const info = useInfoStore()
  info.open({ page: 'type', kind: 'shc' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(title(w)).toBe('Shuttles')
  expect(id(w, 'tt-info-lead').text()).toMatch(/^1 of \d+ are carrying a box now\. (\d+ have|1 has) no job now\. \d+ have not carried a box yet\.$/)
  const { shuttles } = info.data!.value as ShuttlesData
  expect(w.findAll('[data-testid=tt-info-shuttle-row]')).toHaveLength(shuttles.filter((s) => s.split.idle < (info.data!.value as ShuttlesData).periodS).length)
  const shuttle = shuttles.find((s) => s.now.activity === 'carry')!

  await w.get(`[data-testid=tt-info-shuttle-row][data-id=${shuttle.id}]`).trigger('click')
  await flushPromises()
  const lead = id(w, 'tt-info-lead')
  expect(lead.text()).toMatch(/^Carrying \w+ from STS\d+ to block B\d+\.$/)
  expect(lead.findAll('button').map((b) => b.text())).toEqual([shuttle.job!.craneId, `block ${shuttle.job!.blockId}`])
  await lead.get('button').trigger('click')
  await flushPromises()
  expect(title(w)).toBe(shuttle.job!.craneId)
  const back = id(w, 'tt-info-shuttles-for').findAll('button').find((b) => b.text() === shuttle.id)!
  await back.trigger('click')
  await flushPromises()
  expect(title(w)).toBe(shuttle.id)
})

it('says so in words when a shuttle has not had a job yet', async () => {
  await boot('shc-queue-chained', 5)
  const info = useInfoStore()
  info.open({ page: 'machine', id: 'SHC01' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(id(w, 'tt-info-lead').text()).toBe('No job yet: it has not carried a box so far.')
  expect(id(w, 'tt-info-rate').text()).toContain('–')
  expect(w.text()).not.toMatch(/NaN|undefined|null|\{/)
  info.open({ page: 'type', kind: 'shc' })
  await flushPromises()
  expect(w.text()).not.toMatch(/NaN|undefined|null|\{/)
  await press(w, 'tt-info-tab-type:sts'.replace(':', '\\:'))
  expect(title(w)).toBe('Quay cranes')
})

it('says what a waiting crane waits for, with a link to the block', async () => {
  const store = await boot('vessel-ordering-pod-weight', 1)
  await store.controller()!.runUntil({ eventType: 'StsWaitingForBox' })
  await store.controller()!.runTo(store.controller()!.displayTime + 65)
  store.sync()
  useInfoStore().open({ page: 'machine', id: 'STS01' })
  const w = show(InfoWindow)
  await flushPromises()
  const lead = id(w, 'tt-info-lead')
  expect(lead.text()).toMatch(/^Waiting 1 min for its next box, which is (still in block B\d+|with a yard crane in block B\d+|at the WSTP, ready for a shuttle|on SHC\d+)\.$/)
  if (/block/.test(lead.text())) expect(lead.get('button').text()).toMatch(/^block B\d+$/)
  expect(id(w, 'tt-info-waited').text()).toContain('since the start')
  expect(id(w, 'tt-info-next').findAll('li')).toHaveLength(6)
  expect(id(w, 'tt-info-wait-blocks').text()).toMatch(/block B\d+\s*1 min/)
  await id(w, 'tt-info-wait-blocks').get('button').trigger('click')
  await flushPromises()
  expect(title(w)).toMatch(/^Block B\d+$/)
})

it('shows no work as a gap, not as a wait', async () => {
  const store = await boot('crane-split-4sts', 1)
  await store.controller()!.runUntil({ eventType: 'StsWorkComplete' })
  await store.controller()!.runTo(store.controller()!.displayTime + 1300)
  store.sync()
  const info = useInfoStore()
  info.open({ page: 'type', kind: 'sts' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(id(w, 'tt-info-lead').text()).toMatch(/No quay crane is waiting for a box now\.\s+(1 has|\d have) no work now\./)
  const idle = (info.data!.value as QuayCranesData).cranes.find((c) => c.now?.activity === 'idle')!
  info.open({ page: 'machine', id: idle.id })
  await flushPromises()
  expect(id(w, 'tt-info-lead').text()).toMatch(/^No work for \d+ min: it has finished with its ship\.$/)
  expect(id(w, 'tt-info-idle').text()).toMatch(/[1-9]\d* min/)
  expect(id(w, 'tt-info-waited').text()).toContain('0 min')
  expect(id(w, 'tt-info-strip').text()).toContain('No work')
})

it('opens the crane plan and the bay view on the bay it works', async () => {
  const store = await boot('crane-split-4sts', 1500)
  const info = useInfoStore()
  info.open({ page: 'machine', id: 'STS02' })
  const w = show(InfoWindow)
  await flushPromises()
  await press(w, 'tt-info-crane-plan')
  expect(info.page).toBeNull()
  expect([store.bayViewerVesselId, store.bayViewMode]).toEqual(['V001', 'crane-plan'])
  info.open({ page: 'machine', id: 'STS02' })
  await flushPromises()
  await press(w, 'tt-info-bay-view')
  expect(store.bayViewMode).toBe('bays')
  expect(store.controller()!.model!.config.vessels[0].id).toBe('V001')
})

it('names a yard crane by its block and end, and compares it with the cranes at that end', async () => {
  const store = await boot('asc-2asc-block-conflict', 900)
  store.select('B01-ASC1')
  const inspector = show(InspectorPanel)
  await flushPromises()
  await press(inspector, 'tt-open-info')
  const w = show(InfoWindow)
  await flushPromises()
  expect(title(w)).toBe('B01 WSTP crane')
  expect(id(w, 'tt-info-digging').text()).toMatch(/since the start\. Average WSTP crane: \d+ min|under 1 min/)
  expect(id(w, 'tt-info-lead').text()).toMatch(/^(No work for|Stacking|Fetching|Digging|Moving aside)/)
  await id(w, 'tt-info-other-crane').get('button').trigger('click')
  await flushPromises()
  expect(title(w)).toBe('B01 LSTP crane')
  await up(w)
  expect(title(w)).toBe('Yard cranes')
  expect(w.findAll('[data-testid=tt-info-crane-row]').map((r) => r.attributes('data-id'))).toEqual(['B01-ASC1', 'B01-ASC2'])
  await id(w, 'tt-info-pick').setValue('machine:B01-ASC2')
  await flushPromises()
  expect(title(w)).toBe('B01 LSTP crane')
})

it('has one list of yard cranes where each block has one, and says which box is dug out for which', async () => {
  const store = await boot('rehandle-random-yard', 1)
  await store.controller()!.runUntil({ eventType: 'AscRetrieved' })
  const info = useInfoStore()
  info.open({ page: 'type', kind: 'asc' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(w.findAll('[data-testid^=tt-info-end-]').map((s) => s.attributes('data-testid'))).toEqual(['tt-info-end-only'])

  for (let i = 0; i < 60 && !(info.data!.value as YardCranesData).cranes.some((c) => c.now.task === 'dig'); i++) {
    await store.controller()!.runTo(store.controller()!.displayTime + 20)
    store.sync()
    await info.refresh()
  }
  info.open({ page: 'machine', id: (info.data!.value as YardCranesData).cranes.find((c) => c.now.task === 'dig')!.id })
  await flushPromises()
  expect(id(w, 'tt-info-lead').text()).toMatch(/^Digging: moving \w+ off the stack to reach \w+\.$/)
  expect(id(w, 'tt-info-waiting').text()).toMatch(/fetch for a ship, \d to dig out first/)
})

it('says whose jobs wait in the block when a yard crane has no work', async () => {
  const store = await boot('asc-2asc-block-conflict', 100)
  const info = useInfoStore()
  info.open({ page: 'machine', id: 'B01-ASC2' })
  const w = show(InfoWindow)
  await flushPromises()
  const idle = () => {
    const d = info.data!.value as YardCranesData
    const waiting = d.blocks[0].waiting
    return d.cranes.find((c) => c.id === 'B01-ASC2')!.now.task === null && waiting.length > 0 && waiting.every((j) => j.truckId === null)
  }
  for (let i = 0; i < 100 && !idle(); i++) {
    await store.controller()!.runTo(store.controller()!.displayTime + 20)
    store.sync()
    await info.refresh()
  }
  await flushPromises()
  expect(id(w, 'tt-info-lead').text()).toMatch(/^No work for .+\. The jobs waiting in its block are for the crane at the other end\.$/)
})

it('goes from block to block with the strip, its arrows and the arrow keys, and round at the ends', async () => {
  await boot('landside-morning-peak', 900)
  const info = useInfoStore()
  info.open({ page: 'block', id: 'B01' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(id(w, 'tt-info-path').findAll('button').map((b) => b.text())).toEqual(['Dashboard', 'Yard'])
  expect(id(w, 'tt-info-pick').findAll('option').map((o) => o.text())).toEqual(['Whole yard', 'Block B01', 'Block B02'])
  expect(id(w, 'tt-info-next-block').attributes('aria-label')).toBe('Next block, B02')
  await press(w, 'tt-info-next-block')
  expect(title(w)).toBe('Block B02')
  await press(w, 'tt-info-block-B01')
  expect(title(w)).toBe('Block B01')
  expect(id(w, 'tt-info-block-B01').attributes('aria-current')).toBe('page')

  // the camera behind the window has the same keys: it must not hear them
  const camera = vi.fn()
  window.addEventListener('keydown', camera)
  const key = async (name: string, target: EventTarget = document.body) => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
    await flushPromises()
  }
  await key('ArrowLeft')
  expect(title(w)).toBe('Block B02')
  await key('ArrowRight')
  expect(title(w)).toBe('Block B01')
  expect(camera).not.toHaveBeenCalled()
  await key('ArrowRight', id(w, 'tt-info-pick').element) // the picker keeps its own
  expect(title(w)).toBe('Block B01')
  window.removeEventListener('keydown', camera)

  await id(w, 'tt-info-crane-lstp').get('button').trigger('click')
  await flushPromises()
  expect(title(w)).toBe('B01 LSTP crane')
})

it('compares the blocks in a table that sorts both ways, and opens a bay from the map', async () => {
  const store = await boot('landside-morning-peak', 900)
  const info = useInfoStore()
  info.open({ page: 'yard' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(title(w)).toBe('Yard')
  expect(tabs(w)).toEqual(['Overview', 'Equipment', 'Yard', 'Charts', 'Final report'])
  expect(w.findAll('[data-testid^=tt-info-tab-]')).toHaveLength(0)
  expect(w.find('[data-testid=tt-info-next-block]').exists()).toBe(false) // no block on show, so nothing to step from
  const order = () => w.findAll('[data-testid=tt-info-block-row]').map((r) => r.attributes('data-id'))
  await press(w, 'tt-info-sort-block')
  expect(order()).toEqual(['B01', 'B02'])
  await press(w, 'tt-info-sort-block')
  expect(order()).toEqual(['B02', 'B01'])
  await press(w, 'tt-info-sort-full')
  const [most, least] = [...(info.data!.value as YardData).blocks].sort((a, b) => b.fill - a.fill)
  expect(order()[0]).toBe(most.id)
  expect(id(w, 'tt-info-sort-full').element.closest('th')!.getAttribute('aria-sort')).toBe('descending')
  await press(w, 'tt-info-sort-full')
  if (most.fill > least.fill) expect(order()[0]).toBe(least.id)

  // happy-dom has no layout: a map of 1 pixel, clicked three quarters down
  await id(w, 'tt-info-map-B02').trigger('click', { clientX: 0, clientY: 0.75 })
  await flushPromises()
  expect(title(w)).toBe('Block B02')
  const bays = store.config!.yard!.blocks[1].bays ?? 0
  expect(id(w, 'tt-info-bay').text()).toBe(`Bay ${Math.ceil(0.75 * bays)} of ${bays}, end on`)
})

it('says what keeping off digs did, only when the run does that (#657)', async () => {
  const block = { bays: 4, tiers: 4, wtpPads: 5, transferStalls: 0 }
  for (const [strategy, avoidDigs, shown] of [['nearest-wtp', true, true], ['nearest-wtp', false, false], ['random', true, false]] as const) {
    const store = useTwinStore()
    const yard = { blocks: [block, block], asc: DEFAULT_ASC_KINEMATICS, avoidDigs }
    await store.startScenario({ ...store.choice, name: 'rehandle-random-yard', yard, overrides: { decisions: { points: { yardAllocation: { strategy } } } } }, { autoplay: false })
    await store.controller()!.runUntil({ eventType: 'RehandleRequired' })
    store.sync()
    useInfoStore().open({ page: 'yard' })
    const w = show(InfoWindow)
    await flushPromises()
    expect(w.find('[data-testid=tt-info-digs]').exists()).toBe(shown)
  }
})

it('shows a block from the side and a bay of it end on, with what a box is', async () => {
  const store = await boot('rehandle-random-yard', 1)
  await store.controller()!.runUntil({ eventType: 'RehandleRequired' })
  store.sync()
  const info = useInfoStore()
  info.open({ page: 'block', id: 'B01' })
  const w = show(InfoWindow)
  await flushPromises()
  const block = (info.data!.value as YardData).blocks[0]
  expect(w.findAll('[data-testid^=tt-info-row-]')).toHaveLength(block.rows)
  expect(w.findAll('[data-testid^=tt-info-row-] .box')).toHaveLength(block.boxes.length)
  expect(id(w, 'tt-info-to-dig').text()).toContain(`${block.toDig} of ${block.wanted}`)

  let bay = worstBay(block)
  expect(id(w, 'tt-info-bay').text()).toBe(`Bay ${bay} of ${block.bays}, end on`)
  const digs = boxesInBay(block, bay).filter((b) => b.inWay)
  expect(digs.length).toBeGreaterThan(0)
  expect(id(w, 'tt-info-bay-counts').text()).toContain(`${digs.length} to dig out`)
  const cells = w.findAll('.cell').filter((c) => c.text() !== '')
  expect(cells.map((c) => c.text()).sort()).toEqual(digs.map((b) => String(b.inWay)).sort())
  await cells[0].trigger('pointerenter')
  expect(id(w, 'tt-info-box-says').text()).toMatch(/^\w+\. Row \d, bay [\d-]+, \d up: (20|40) ft, .+ days in the yard\. Wanted by .+, \d in its way: \w+(, \w+)*\.$/)
  expect(w.findAll('.cell.over').length).toBeGreaterThan(0)
  await press(w, 'tt-info-next-dig')
  const first = block.boxes.find((b) => b.id === block.next[0].id)!
  expect(id(w, 'tt-info-bay').text()).toContain(`Bay ${first.bay} of`)
  expect(id(w, 'tt-info-box-says').text()).toContain(first.id)
  bay = first.bay

  // no colour of the boxes is one a crane's work has, and the numbers belong to digging only
  await press(w, 'tt-info-box-colour-kind')
  expect(id(w, 'tt-info-box-key').text()).toContain('Transhipment')
  expect(w.findAll('.cell').every((c) => c.text() === '')).toBe(true)
  if (bay < block.bays) {
    await press(w, 'tt-info-bay-next')
    expect(id(w, 'tt-info-bay').text()).toContain(`Bay ${bay + 1} of`)
  }
})

it('shows all equipment above the types: tiles that open machines, who waits for whom, and work done', async () => {
  const store = await boot('vessel-ordering-pod-weight', 1)
  await store.controller()!.runUntil({ eventType: 'StsWaitingForBox' })
  await store.controller()!.runTo(store.controller()!.displayTime + 65)
  store.sync()
  const info = useInfoStore()
  info.open({ page: 'machine', id: 'STS01' })
  const w = show(InfoWindow)
  await flushPromises()
  await up(w)
  expect(title(w)).toBe('Quay cranes')
  await up(w)
  expect(title(w)).toBe('All equipment')
  expect(id(w, 'tt-info-path').findAll('button').map((b) => b.text())).toEqual(['Dashboard'])
  expect(w.findAll('[data-testid^=tt-info-tab-]').map((b) => b.text())).toEqual(['All equipment', 'Quay cranes', 'Shuttles', 'Yard cranes'])
  expect(id(w, 'tt-info-lead').text()).toMatch(/^Since the start, quay cranes spent \d+% of their time waiting for a box; yard cranes spent \d+% digging boxes out; shuttles had no job for \d+%\.$/)
  expect(w.text()).not.toMatch(/NaN|undefined|null|\{/)

  const waiting = id(w, 'tt-info-waiting-cranes')
  expect(waiting.text()).toMatch(/^STS01 has waited 1 min for a box\./)
  const data = info.data!.value as EquipmentData
  for (const [kind, machines] of [['sts', data.quay!.cranes], ['shc', data.shuttles!.shuttles], ['asc', data.yard!.cranes]] as const) {
    expect(id(w, `tt-info-type-${kind}`).findAll('[data-testid^=tt-info-chip-]')).toHaveLength(machines.length)
  }
  expect(id(w, 'tt-info-chip-STS01').attributes('aria-label')).toBe('STS01: Waiting for a box')
  expect(id(w, 'tt-info-type-sts').get('[data-state=box] td').text()).toBe('1')
  await press(w, 'tt-info-chip-SHC01')
  expect(title(w)).toBe('SHC01')
})

it('leaves out the types a scenario does not have', async () => {
  await boot('crane-split-4sts', 1500)
  useInfoStore().open({ page: 'equipment' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(w.findAll('[data-testid^=tt-info-type-]').map((s) => s.attributes('data-testid'))).toEqual(['tt-info-type-sts'])
  expect(id(w, 'tt-info-lead').text()).toMatch(/waiting for a box\.$/)
  expect(id(w, 'tt-info-work').findAll('tbody tr')).toHaveLength(1)
  expect(w.text()).not.toContain('kept quay cranes waiting')
})

it('keeps the registry free of components: in an import circle Vite reloads the app for every edit of a page', () => {
  expect(readFileSync('src/sims/terminal-twin/components/info/pages.ts', 'utf8')).not.toMatch(/from '.*\.vue'/)
})

it.each([
  ['sts', 'crane-split-4sts', ['number', 'rate', 'waiting']],
  ['asc', 'landside-morning-peak', ['number', 'jobs', 'digging']],
  ['shc', 'shc-queue-chained', ['number', 'boxes', 'rate', 'idle']],
] as const)('sorts the %s table by every column', async (kind, scenario, columns) => {
  await boot(scenario, 900)
  useInfoStore().open({ page: 'type', kind })
  const w = show(InfoWindow)
  await flushPromises()
  for (const column of columns) {
    await press(w, `tt-info-sort-${column}`)
    expect(id(w, `tt-info-sort-${column}`).attributes('aria-pressed')).toBe('true')
  }
})

it('opens the Dashboard on the overview, whose stages lead to their pages', async () => {
  const store = await boot('landside-morning-peak', 3600)
  const info = useInfoStore()
  info.toggle()
  const w = show(InfoWindow)
  await flushPromises()
  expect(title(w)).toBe('Dashboard')
  expect(w.find('[data-testid=tt-info-path]').exists()).toBe(false)
  const data = info.data!.value as OverviewData
  expect(w.findAll('[data-testid^=tt-info-stage-]').map((s) => s.get('h3').text())).toEqual(['Ships', 'Quay cranes', 'Shuttles', 'Yard cranes', 'Yard blocks', 'Trucks and gate'])
  expect(w.text()).not.toMatch(/NaN|undefined|null|\{/)
  // no ships here now, so nothing that looks like a link
  expect(id(w, 'tt-info-stage-ships').find('button').exists()).toBe(false)
  expect(id(w, 'tt-info-stage-gate').get('strong').text()).toBe(`${data.gate!.inside} inside`)

  for (const [stage, name] of [['asc', 'Yard cranes'], ['yard', 'Yard']]) {
    await id(w, `tt-info-stage-${stage}`).get('button').trigger('click')
    await flushPromises()
    expect(title(w)).toBe(name)
    await id(w, 'tt-info-path').get('button').trigger('click')
    await flushPromises()
    expect(title(w)).toBe('Dashboard')
  }
  info.toggle()
  expect(info.page).toBeNull()
  expect(store.config).not.toBeNull()
})

it('leaves out of the overview what a scenario does not have, and names its ship and cranes', async () => {
  await boot('crane-split-4sts', 1500)
  useInfoStore().toggle()
  const w = show(InfoWindow)
  await flushPromises()
  expect(tabs(w)).toEqual(['Overview', 'Equipment', 'Charts', 'Final report'])
  expect(w.findAll('[data-testid^=tt-info-stage-]').map((s) => s.attributes('data-testid'))).toEqual(['tt-info-stage-ships', 'tt-info-stage-sts'])
  expect(w.findAll('[data-testid^=tt-info-hourly-]').map((s) => s.attributes('data-testid'))).toEqual(['tt-info-hourly-moved', 'tt-info-hourly-waited'])
  expect(id(w, 'tt-info-ships').text()).toMatch(/\d+ of \d+ boxes done/)
  // the ships have no page of their own: their stage leads to their list on this one
  await id(w, 'tt-info-stage-ships').get('button').trigger('click')
  expect(document.activeElement).toBe(id(w, 'tt-info-ships').get('button').element)
  await id(w, 'tt-info-ships').get('.cranes button').trigger('click')
  await flushPromises()
  expect(title(w)).toMatch(/^STS0\d$/)
})

it('opens the final report when the run ends, once', async () => {
  const store = await boot('crane-split-4sts', 1500)
  const info = useInfoStore()
  info.open({ page: 'report' })
  const w = show(InfoWindow)
  await flushPromises()
  expect(id(w, 'tt-info-report').text()).toContain('appears here when the scenario ends')
  info.close()
  await store.controller()!.runTo(100_000)
  store.sync()
  await vi.waitFor(() => expect(store.finalReport).not.toBeNull(), { timeout: 5000 })
  expect(info.page).toEqual({ page: 'report' })
  await flushPromises()
  expect(id(w, 'tt-info-report').text()).not.toContain('appears here when the scenario ends')
  info.close()
  store.sync()
  await flushPromises()
  expect(info.page).toBeNull()
})

it('sorts the cranes both ways', async () => {
  await boot('crane-split-4sts', 1500)
  useInfoStore().open({ page: 'type', kind: 'sts' })
  const w = show(InfoWindow)
  await flushPromises()
  await press(w, 'tt-info-sort-number')
  expect(id(w, 'tt-info-sort-number').attributes('aria-pressed')).toBe('true')
  const ids = (): (string | undefined)[] => w.findAll('[data-testid=tt-info-crane-row]').map((r) => r.attributes('data-id'))
  expect(ids()).toEqual(['STS01', 'STS02', 'STS03', 'STS04'])
  await press(w, 'tt-info-sort-number')
  expect(ids()).toEqual(['STS04', 'STS03', 'STS02', 'STS01'])
})

it('asks the engine only while it is open, at the time on show, and not again while time stands still', async () => {
  const store = await boot('crane-split-4sts', 1000)
  vi.useFakeTimers()
  await vi.advanceTimersByTimeAsync(5000)
  expect(queries()).toHaveLength(0)

  const info = useInfoStore()
  info.open({ page: 'type', kind: 'sts' })
  const w = show(InfoWindow)
  await vi.advanceTimersByTimeAsync(5000)
  expect(queries()).toEqual([expect.objectContaining({ at: store.controller()!.displayTime })])
  await store.controller()!.runTo(1100)
  await vi.advanceTimersByTimeAsync(1500)
  expect(queries().length).toBeGreaterThan(1)

  const before = queries().length
  await id(w, 'tt-info-close').trigger('click')
  w.unmount()
  mounted.length = 0
  await store.controller()!.runTo(1200)
  await vi.advanceTimersByTimeAsync(5000)
  expect(queries()).toHaveLength(before)
})

it('Reset and New scenario close it and forget the way back', async () => {
  const store = await boot('crane-split-4sts', 1000)
  const info = useInfoStore()
  const openTwo = () => {
    info.open({ page: 'type', kind: 'sts' })
    info.open({ page: 'machine', id: 'STS01' })
    expect(info.canGoBack).toBe(true)
  }
  openTwo()
  await store.reset()
  expect([info.page, info.canGoBack]).toEqual([null, false])
  openTwo()
  store.newScenario()
  expect([info.page, info.canGoBack]).toEqual([null, false])
})
