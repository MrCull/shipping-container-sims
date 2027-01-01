// @vitest-environment happy-dom
/**
 * Component test (#652): the tuning fields of the decision strategies, in the real settings window over the real store and the
 * engine host in-process: what is typed, refused, reset and kept, and that a tuned run survives export and import and is the run
 * the command line gives for the same number.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { runCli } from '../../cli/runCli'
import { createSimulation, type DecisionsConfig } from '../../engine'
import type { EngineResponse } from '../../modules/engineClient'
import { fixtures } from '../../scenario/fixtures'
import type { ScenarioConfig } from '../../scenario/types'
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
const { default: SetupDialog } = await import('../../components/modals/SetupDialog.vue')

const FIXTURE = 'shc-paired-dual-cycle'
const RADIUS = 'dp-param-shcDispatch-PAIRING_RADIUS_M'
const FILL = 'dp-param-wtpPadSelection-BALANCED_FILL_M'
const QUEUED = 'dp-param-wtpPadSelection-BALANCED_QUEUED_M'

let pinia: Pinia
let wrapper: VueWrapper | null = null

/** The settings of the paired dispatch bench, or of a run of it with other decisions, on the Advanced tab. */
async function open(decisions?: DecisionsConfig): Promise<VueWrapper> {
  const store = useTwinStore()
  store.choice = { ...store.choice, name: FIXTURE, seed: fixtures[FIXTURE].seed, overrides: decisions && { decisions } }
  wrapper = mount(SetupDialog, { global: { plugins: [pinia] }, attachTo: document.body })
  await wrapper.get('[data-testid=tt-home-settings]').trigger('click')
  await wrapper.get('[data-testid=tt-setup-tab-advanced]').trigger('click')
  return wrapper
}

const field = (w: VueWrapper, name: string) => w.get(`input[name=${name}]`)
const text = (w: VueWrapper, name: string) => (field(w, name).element as HTMLInputElement).value
const resetButton = (w: VueWrapper, name: string) => field(w, name).element.parentElement!.querySelector('button')!
const error = (w: VueWrapper, name: string) => {
  const id = field(w, name).attributes('aria-describedby')!.split(' ').find((x) => x.endsWith('-error'))
  return id ? document.getElementById(id)!.textContent!.trim() : null
}
const choose = (w: VueWrapper, dp: string, strategy: string) => w.get(`select[name=dp-strategy-${dp}]`).setValue(strategy)

/** Presses Start and gives the decisions that were sent, or null when nothing started. */
async function sent(w: VueWrapper): Promise<DecisionsConfig | null> {
  const store = useTwinStore()
  const fake = vi.fn<(choice: { overrides: { decisions: DecisionsConfig } }) => Promise<void>>(() => Promise.resolve())
  const real = store.startScenario
  store.startScenario = fake as unknown as typeof real
  await w.get('form').trigger('submit')
  await flushPromises()
  store.startScenario = real
  return fake.mock.calls.length ? fake.mock.calls[0][0].overrides.decisions : null
}

const hashOf = (config: ScenarioConfig): string => {
  const sim = createSimulation(config)
  sim.runUntil()
  return sim.eventLogHash()
}
const cliHash = (...args: string[]): string | undefined => {
  const out: string[] = []
  runCli(['--fixture', FIXTURE, ...args], (line) => out.push(line))
  return /hash\W+([0-9a-f]{8,})/i.exec(out.join('\n'))?.[1]
}

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.restoreAllMocks()
})

describe('strategy tuning', () => {
  it('offers the numbers of the chosen strategy with default, range and unit, and sends none untouched', async () => {
    const w = await open()
    expect(text(w, RADIUS)).toBe('150')
    expect(w.get('[data-testid=tt-tuning-shcDispatch]').text()).toContain('0 to 10,000 m, default 150 m.')
    expect(w.find('[data-testid=tt-tuning-yardAllocation]').exists()).toBe(false)
    expect(resetButton(w, RADIUS).disabled).toBe(true)
    await choose(w, 'shcDispatch', 'predispatch')
    expect(w.find('[data-testid=tt-tuning-shcDispatch]').exists()).toBe(false)
    await choose(w, 'shcDispatch', 'paired-dual-cycle')
    expect(await sent(w)).toEqual(fixtures[FIXTURE].decisions)
  })

  it.each(['', '  ', '-1', '10000.01', '12abc', '200,5', '0x10', '1e999', 'NaN', '1.2.3'])('refuses "%s", keeps it as typed and does not start', async (typed) => {
    const w = await open()
    await field(w, RADIUS).setValue(typed)
    await field(w, RADIUS).trigger('change')
    expect(text(w, RADIUS)).toBe(typed)
    expect(field(w, RADIUS).attributes('aria-invalid')).toBe('true')
    expect(error(w, RADIUS)).toContain('from 0 to 10,000 m')
    await w.get('[data-testid=tt-setup-tab-yard]').trigger('click')
    expect(await sent(w)).toBeNull()
    expect(w.get('[data-testid=tt-setup-tab-advanced]').attributes('aria-selected')).toBe('true')
    expect(w.get('[data-testid=tt-setup-issues-advanced]').text()).toContain('shcDispatch, Pairing distance (m)')
    expect(text(w, RADIUS)).toBe(typed)
    resetButton(w, RADIUS).click()
    await flushPromises()
    expect(w.get('[data-testid=tt-setup-tab-advanced]').attributes('data-has-error')).toBeUndefined()
    expect(document.activeElement).toBe(field(w, RADIUS).element)
    expect(await sent(w)).toEqual(fixtures[FIXTURE].decisions)
  })

  it.each([['0', 0], ['10000', 10000], ['200.5', 200.5], ['200.', 200], ['.5', 0.5]])('takes "%s" in full, whatever the units', async (typed, value) => {
    const w = await open()
    const el = field(w, RADIUS)
    ;(el.element as HTMLInputElement).value = typed
    await el.trigger('input') // setValue would leave the field as well
    expect(text(w, RADIUS)).toBe(typed)
    useTwinStore().display = { ...useTwinStore().display, units: 'imperial' }
    await w.get('[data-testid=tt-setup-tab-yard]').trigger('click')
    await w.get('[data-testid=tt-setup-tab-advanced]').trigger('click')
    await field(w, RADIUS).trigger('change')
    expect(text(w, RADIUS)).toBe(String(value))
    expect((await sent(w))?.points?.shcDispatch?.params).toEqual({ PAIRING_RADIUS_M: value })
  })

  it('resets one weight and keeps the other, the latency and a strategy number that has no field', async () => {
    const w = await open({ points: { yardAllocation: { strategy: 'nearest-wtp', params: { TIER_COST_M: 9 } }, wtpPadSelection: { strategy: 'balanced', latency: { errorPct: 5 } } } })
    await field(w, FILL).setValue('3000')
    await field(w, QUEUED).setValue('0')
    resetButton(w, FILL).click()
    await flushPromises()
    const points = (await sent(w))!.points!
    expect(points.wtpPadSelection).toEqual({ strategy: 'balanced', latency: { errorPct: 5 }, params: { BALANCED_QUEUED_M: 0 } })
    expect(points.yardAllocation?.params).toEqual({ TIER_COST_M: 9 })
  })

  it('another strategy keeps only the numbers it takes itself', async () => {
    const w = await open()
    await field(w, RADIUS).setValue('300')
    await choose(w, 'shcDispatch', 'nearest-job')
    await choose(w, 'wtpPadSelection', 'balanced')
    await field(w, FILL).setValue('3000')
    await choose(w, 'wtpPadSelection', 'balanced-stack-first')
    expect(text(w, FILL)).toBe('3000')
    const points = (await sent(w))!.points!
    expect(points.shcDispatch).toEqual({ strategy: 'nearest-job' })
    expect(points.wtpPadSelection).toEqual({ strategy: 'balanced-stack-first', params: { BALANCED_FILL_M: 3000 } })
  })

  it('does not leave the front part of a refused number among the changes', async () => {
    const w = await open()
    await field(w, RADIUS).setValue('300')
    expect(w.get('[data-testid=tt-setup-changes]').text()).toContain('300')
    await field(w, RADIUS).setValue('300x')
    expect(w.findAll('[data-testid=tt-setup-changes] li')).toHaveLength(0)
  })

  it('a refused number goes away with its strategy', async () => {
    const w = await open()
    await field(w, RADIUS).setValue('-1')
    expect(await sent(w)).toBeNull()
    await choose(w, 'shcDispatch', 'nearest-job')
    await flushPromises()
    expect(w.get('[data-testid=tt-setup-tab-advanced]').attributes('data-has-error')).toBeUndefined()
    expect((await sent(w))?.points?.shcDispatch).toEqual({ strategy: 'nearest-job' })
  })

  it('a tuned run comes through export and import as it was, and is the run of the command line', async () => {
    const w = await open()
    await field(w, RADIUS).setValue('300.5')
    const decisions = (await sent(w))!
    resetButton(w, RADIUS).click()
    await flushPromises()
    const untuned = (await sent(w))!
    expect(hashOf({ ...fixtures[FIXTURE], decisions: untuned })).toBe(cliHash())
    const tuned = cliHash('--param', 'shcDispatch.PAIRING_RADIUS_M=300.5')
    expect(tuned).toBeDefined()
    expect(tuned).not.toBe(cliHash())

    const store = useTwinStore()
    await store.startScenario({ ...store.choice, overrides: { decisions } }, { autoplay: false })
    let file: Blob | undefined
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((file = b as Blob), 'blob:fake'))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await store.exportToFile('config')
    const saved = await file!.text()
    expect(JSON.parse(saved).config.decisions.points.shcDispatch.params).toEqual({ PAIRING_RADIUS_M: 300.5 })
    await store.startScenario({ ...store.choice, overrides: undefined }, { autoplay: false })
    expect(await store.importSaveText(saved)).toBe('loaded')
    expect(hashOf(store.config!)).toBe(tuned)
  })
})
