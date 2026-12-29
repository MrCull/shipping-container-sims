// @vitest-environment happy-dom
/**
 * Component test (#338): the bay viewer's Crane plan view (#288), mounted in the bay viewer with the real Pinia store
 * over the engine host in-process. Fixture `crane-split-4sts` (one vessel, four cranes) at sim 1500 s. Asserts a band
 * per crane, the now line, the summary, the key and its labels, the crane named on every bay column, the hover that dims
 * the other cranes' packages, and a package click landing on its bay. Moved from `browser/crane-plan.smoke.ts`, which
 * keeps the floating panel's real layout (key beside the chart, drag and resize remembered).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { buildCranePlanModel } from '../../modules/cranePlanView'
import { remainingByPlan } from '../../modules/bayView'
import type { CranePlanView } from '../../engine'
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
const { default: BayViewer } = await import('../../components/BayViewer.vue')

let pinia: Pinia
let wrapper: VueWrapper | null = null

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

async function openThisBay(): Promise<VueWrapper> {
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: 'crane-split-4sts' }, { autoplay: false })
  await store.controller()!.runTo(1500)
  store.sync()
  await store.openBayViewer('V001')
  wrapper = mount(BayViewer, { global: { plugins: [pinia] }, attachTo: document.body })
  await flushPromises()
  expect(wrapper.get('[data-testid=tt-bay-mode]').attributes('data-mode')).toBe('bays')
  return wrapper
}

async function openCranePlan(): Promise<VueWrapper> {
  const w = await openThisBay()
  await w.get('[data-testid=tt-bay-mode-crane-plan]').trigger('click')
  await flushPromises()
  return w
}

describe('this bay against its first plan (#512)', () => {
  const plan = () => useTwinStore().cranePlanData!
  type Packages = CranePlanView['cranes'][number]['packages']
  /** The same plan, with every crane's packages passed through `f`. */
  const editPlan = async (f: (packages: Packages) => Packages) => {
    useTwinStore().cranePlanData = { ...plan(), cranes: plan().cranes.map((c) => ({ ...c, packages: f(c.packages) })) }
    await flushPromises()
  }
  /** The strip button of the bay whose package is active now. */
  const activeBay = (w: VueWrapper) => w.get('[data-testid^=tt-bay-strip-][data-state=active]')

  it('shows how late the bay runs, its finish times and where the time went, in every colour mode', async () => {
    const w = await openThisBay()
    await activeBay(w).trigger('click')
    const times = () => w.get('[data-testid=tt-bay-times]')
    expect(times().get('[data-testid=tt-bay-times-slip]').text()).toMatch(/ (late|early)$|^On time$/)
    expect(times().get('[data-testid=tt-bay-times-due]').text()).toMatch(/^due \d{1,2}:\d\d.*, now expected \d{1,2}:\d\d/)
    expect(times().text()).toMatch(/STS0\d got here/)
    expect(times().get('[data-testid=tt-bay-times-waits]').text()).toMatch(/waiting here: *\d+%|has not waited here/)
    expect(times().text()).not.toMatch(/[-\u2212]\d/) // time won is a word, never a minus
    expect(times().findAll('[data-testid=tt-bay-times-block]').length).toBeGreaterThan(0)
    for (const mode of ['weight', 'length']) {
      await w.get('[data-testid=tt-bay-colour-mode]').setValue(mode)
      expect(w.find('[data-testid=tt-bay-times]').exists()).toBe(true)
    }
  })

  it('puts the delay of every planned bay under its number, and in its tooltip', async () => {
    const w = await openThisBay()
    const planned = new Set(plan().cranes.flatMap((c) => c.packages.map((p) => p.bay)))
    const labels = w.findAll('[data-testid^=tt-bay-slip-]').filter((l) => l.text() !== '')
    expect(labels).toHaveLength(planned.size)
    for (const l of labels) expect(l.text()).toMatch(/^\d+(m|h\d\d) (late|early)$|^on time$/)
    expect(activeBay(w).attributes('title')).toContain('against its first plan')
  })

  it('turns red only from half an hour late', async () => {
    const w = await openThisBay()
    await activeBay(w).trigger('click')
    const store = useTwinStore()
    const bay = store.bayViewerBay!
    const head = () => w.get('[data-testid=tt-bay-times-slip]')
    /** The same plan with this bay first planned to end `s` before it now will. */
    const lateBy = async (s: number) => {
      const slip = buildCranePlanModel(plan(), store.config!.vessels[0].sizeClass, store.displayTime).baySlips.find((b) => b.bay === bay)!
      const by = slip.toS - s - slip.planToS
      await editPlan((ps) => ps.map((p) => (p.bay === bay ? { ...p, plannedStartS: p.plannedStartS + by, plannedEndS: p.plannedEndS + by } : p)))
    }
    await lateBy(29 * 60)
    expect(head().text()).toBe('29 min late')
    expect(head().classes()).not.toContain('late')
    await lateBy(30 * 60)
    expect(head().text()).toBe('30 min late')
    expect(head().classes()).toContain('late')
    expect(w.get('[data-testid=tt-bay-times-overrun]').classes()).toContain('expected')
  })

  it('shows no strip for a bay without crane work', async () => {
    const w = await openThisBay()
    const store = useTwinStore()
    const bay = store.bayViewerBay!
    await editPlan((ps) => ps.filter((p) => p.bay !== bay))
    expect(w.find('[data-testid=tt-bay-times]').exists()).toBe(false)
    store.cranePlanData = null
    await flushPromises()
    expect(w.findAll('[data-testid^=tt-bay-slip-]').every((l) => l.text() === '')).toBe(true)
  })
})

describe('crane plan view', () => {
  it('shows a band per crane, the now line, the summary and the key with its labels', async () => {
    const w = await openCranePlan()
    expect(w.find('[data-testid=tt-crane-plan]').exists()).toBe(true)
    for (const id of ['STS01', 'STS02', 'STS03', 'STS04']) expect(w.find(`[data-testid=tt-crane-plan-band-${id}]`).exists()).toBe(true)
    expect(w.find('[data-testid=tt-crane-plan-now]').exists()).toBe(true)
    expect(w.get('[data-testid=tt-crane-plan-strategy]').text()).toContain('as-today')
    for (const k of ['discharge', 'load', 'hatch', 'conflict', 'obstacle', 'now', 'plan', 'ranLate', 'runsLate', 'wait-box', 'wait-ground', 'wait-lashing', 'wait-rail']) {
      expect(w.get(`[data-testid=tt-crane-plan-key-${k}]`).text()).not.toBe('')
    }
    expect(w.find('[data-testid=tt-crane-plan-key-crane-STS01]').exists()).toBe(true)
    const cols = w.findAll('[data-testid^=tt-crane-plan-col-]')
    expect(cols.length).toBeGreaterThan(0)
    for (const c of cols) expect(c.attributes('data-sts')).toMatch(/^STS\d+$/)
  })

  it('heads the plan with its finish, how late that is and the conflicts predicted', async () => {
    const w = await openCranePlan()
    expect(w.get('[data-testid=tt-crane-plan-fact-finish]').text()).toMatch(/expected finish.*\d{1,2}[:.]\d\d/)
    expect(w.get('[data-testid=tt-crane-plan-fact-late]').attributes('title')).toMatch(/^First planned to finish/)
    const conflicts = w.findAll('[data-testid=tt-crane-plan-conflict]').length
    const fact = w.find('[data-testid=tt-crane-plan-fact-conflicts]')
    expect(fact.exists() ? fact.get('dd').text() : '0').toBe(String(conflicts)) // left out when there are none
  })

  it('gives waiting as a share of crane time, on the ship and on every crane card, never as summed hours', async () => {
    const w = await openCranePlan()
    expect(w.get('[data-testid=tt-crane-plan-fact-waiting] dd').text()).toMatch(/^\d{1,3}%$/)
    for (const id of ['STS01', 'STS02', 'STS03', 'STS04']) {
      const card = w.get(`[data-testid=tt-crane-plan-card-${id}]`)
      expect(card.get('.slip').text()).toMatch(/late$|early$|^On time$/)
      expect(card.get('.waiting').text()).toMatch(/^\d{1,3}% /)
    }
    expect(w.findAll('[data-testid^=tt-crane-plan-slip-]').length).toBe(w.findAll('[data-testid^=tt-crane-plan-col-]').length)
  })

  it('gives each crane its boxes to go, adding up to the whole call', async () => {
    const w = await openCranePlan()
    const left = w.findAll('[data-testid^=tt-crane-plan-key-crane-]').map((c) => Number(/(\d+) to go/.exec(c.get('.chip-text').text())?.[1] ?? 0))
    expect(left).toHaveLength(4)
    const remaining = remainingByPlan(useTwinStore().bayViewData!)
    expect(left.reduce((a, b) => a + b, 0)).toBe(remaining.discharge + remaining.load)
  })

  it('hovering a package shows its bay, crane and times', async () => {
    const w = await openCranePlan()
    const pkg = w.get('[data-testid^=tt-crane-plan-pkg-][data-sts=STS01]')
    await pkg.trigger('mouseenter')
    const tip = w.get('[data-testid=tt-crane-plan-tooltip]').text()
    expect(tip).toMatch(/Bay \d\d/)
    expect(tip).toContain('STS01')
    expect(tip).toContain('Planned')
    await pkg.trigger('mouseleave')
    expect(w.find('[data-testid=tt-crane-plan-tooltip]').exists()).toBe(false)
  })

  it('hovering a crane in the key dims the other cranes packages', async () => {
    const w = await openCranePlan()
    await w.get('[data-testid=tt-crane-plan-key-crane-STS01]').trigger('mouseenter')
    expect(w.get('[data-testid^=tt-crane-plan-pkg-][data-sts=STS02]').classes()).toContain('dim')
    expect(w.get('[data-testid^=tt-crane-plan-pkg-][data-sts=STS01]').classes()).not.toContain('dim')
  })

  it('a package click opens its bay in the Bays view', async () => {
    const w = await openCranePlan()
    await w.get('[data-testid^=tt-crane-plan-pkg-]').trigger('click')
    expect(w.get('[data-testid=tt-bay-mode]').attributes('data-mode')).toBe('bays')
    expect(w.get('[data-testid=tt-bay-heading]').text()).toMatch(/bay \d\d/i)
  })
})

describe('crane plan view, hatch-clear (#419)', () => {
  it('shows the hatch-clear plan with its name, a band per crane and the conflict summary', async () => {
    const store = useTwinStore()
    // the setup dialog's decision settings: the cranePlan strategy as an override
    const overrides = { decisions: { points: { cranePlan: { strategy: 'hatch-clear' } } } }
    await store.startScenario({ ...store.choice, name: 'crane-split-4sts', overrides }, { autoplay: false })
    await store.controller()!.runTo(1500)
    store.sync()
    await store.openBayViewer('V001')
    wrapper = mount(BayViewer, { global: { plugins: [pinia] }, attachTo: document.body })
    await flushPromises()
    await wrapper.get('[data-testid=tt-bay-mode-crane-plan]').trigger('click')
    await store.refreshBayView()
    await flushPromises()
    expect(wrapper.get('[data-testid=tt-crane-plan-strategy]').text()).toContain('hatch-clear')
    for (const id of ['STS01', 'STS02', 'STS03', 'STS04']) expect(wrapper.find(`[data-testid=tt-crane-plan-band-${id}]`).exists()).toBe(true)
  })
})
