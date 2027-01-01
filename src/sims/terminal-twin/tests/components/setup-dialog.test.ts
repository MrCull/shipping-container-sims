// @vitest-environment happy-dom
/**
 * Component test (#332): the setup dialog (#161), mounted with the real Pinia store. The store's `startScenario` is
 * replaced by a fake, so Start records the request instead of booting the engine. Asserts what the user sees (tabs,
 * checked boxes, values, the Start button) and the request Start sends. Moved from the setup smoke specs
 * (`browser/terminal-twin-strict-checks.smoke.ts`, the dialog half of `browser/terminal-twin-yard-start.smoke.ts` and
 * `browser/terminal-twin-subsystem-modes.smoke.ts`), which keep the wiring to the running twin.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import SetupDialog from '../../components/modals/SetupDialog.vue'
import VesselTable from '../../components/setup/VesselTable.vue'
import { t } from '../../i18n/messages'
import { DEFAULT_LINE_WEIGHTS } from '../../scenario/lines'
import { generateVessels } from '../../scenario/vesselGenerator'
import { TTI_LINE_WEIGHTS } from '../../terminals/tti-algeciras/constants'
import { LAST_SCENARIO_KEY } from '../../modules/lastScenario'
import { useTwinStore } from '../../store/twinStore'

let pinia: Pinia
let wrapper: VueWrapper | null = null
let startScenario: ReturnType<typeof vi.fn>

/** The start screen, as before the first run. */
function mountHome(): VueWrapper {
  const store = useTwinStore()
  startScenario = vi.fn(() => Promise.resolve())
  store.startScenario = startScenario as unknown as typeof store.startScenario
  wrapper = mount(SetupDialog, { global: { plugins: [pinia] }, attachTo: document.body })
  return wrapper
}

/** The settings, opened from the start screen. */
async function mountDialog(): Promise<VueWrapper> {
  const w = mountHome()
  await w.get('[data-testid=tt-home-settings]').trigger('click')
  return w
}

const tabButton = (w: VueWrapper, id: string) => w.get(`[data-testid=tt-setup-tab-${id}]`)
const input = (w: VueWrapper, testid: string) => w.get(`[data-testid=${testid}]`).element as HTMLInputElement

async function openTab(w: VueWrapper, id: string): Promise<void> {
  await tabButton(w, id).trigger('click')
  expect(tabButton(w, id).attributes('aria-selected')).toBe('true')
}

async function start(w: VueWrapper): Promise<Record<string, unknown>> {
  await w.get('form').trigger('submit')
  await flushPromises()
  expect(startScenario).toHaveBeenCalledTimes(1)
  return startScenario.mock.calls[0][0] as Record<string, unknown>
}

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('setup dialog', () => {
  it('shows four tabs, Scenario open first, and a tab click opens its panel', async () => {
    const w = await mountDialog()
    const tabs = w.findAll('[data-testid^=tt-setup-tab-]')
    expect(tabs.map((t) => t.text())).toEqual(['Scenario', 'Vessels', 'Yard and equipment', 'Advanced'])
    expect(tabButton(w, 'scenario').attributes('aria-selected')).toBe('true')
    await openTab(w, 'yard')
    expect(tabButton(w, 'scenario').attributes('aria-selected')).toBe('false')
    expect(w.find('[data-testid=tt-subsystem-modes]').isVisible()).toBe(true)
  })

  it('the twin carry box is off for a TTI preset and sends the choice for the whole SHC fleet when ticked', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    const box = w.get('input[name=shc-twin-carry]')
    expect((box.element as HTMLInputElement).checked).toBe(false)
    await box.setValue(true)
    expect((await start(w)).shc).toMatchObject({ twinCarry: true })
  })

  it('Start is enabled for the default scenario and sends it to the store', async () => {
    const w = await mountDialog()
    expect(w.get('[data-testid=tt-setup-start-button]').attributes('disabled')).toBeUndefined()
    const req = await start(w)
    expect(req.name).toBe('TTI Algeciras baseline')
    expect(req.seed).toBe(2026)
  })

  it('the scenario picker lists scenarios and test benches; a picked bench is what Start sends', async () => {
    const w = await mountDialog()
    expect(Number(w.get('[data-testid=tt-count-scenarios]').text())).toBeGreaterThan(0)
    expect(Number(w.get('[data-testid=tt-count-benches]').text())).toBeGreaterThan(10)
    await w.get('[data-testid=tt-tab-benches]').trigger('click')
    await w.get('[data-testid=tt-fixture-row][data-scenario=landside-morning-peak]').trigger('click')
    expect(w.get('[data-testid=tt-setup-footer-name]').text()).not.toBe('')
    expect((await start(w)).name).toBe('landside-morning-peak')
  })

  it('a yard problem is listed on its tab, marks the tab, and Start does not start', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    expect(w.get('[data-testid=tt-yard-readout]').text()).toContain('Capacity')
    await w.get('[data-testid=tt-yard-target]').setValue('150')
    expect(tabButton(w, 'yard').attributes('data-has-error')).toBe('true')
    expect(w.get('[data-testid=tt-setup-issues-yard]').text()).toContain('The fill target must be from 0 to 100 %')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(startScenario).not.toHaveBeenCalled()
  })

  it('ASCs per block: one per block goes with Start', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    expect(input(w, 'tt-yard-ascs-2').checked).toBe(true)
    await w.get('[data-testid=tt-yard-ascs-1]').setValue(true)
    expect((await start(w)).yard).toMatchObject({ ascsPerBlock: 1 })
  })

  it('keeping new boxes off digs is off by default; ticked, it goes with Start (#657)', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    const box = w.get('input[name=yard-avoid-digs]')
    expect((box.element as HTMLInputElement).checked).toBe(false)
    await box.setValue(true)
    expect((await start(w)).yard).toMatchObject({ avoidDigs: true })
  })

  it('lashing teams per ship are without limit by default; a number goes with Start, a broken one does not (#661)', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    const teams = w.get('[data-testid=tt-lashing-teams]')
    expect((teams.element as HTMLInputElement).value).toBe('')
    await teams.setValue('1.5')
    expect(tabButton(w, 'yard').attributes('data-has-error')).toBe('true')
    await teams.setValue('2')
    expect(w.text()).toContain('Lashing teams per ship')
    expect((await start(w)).overrides).toMatchObject({ lashingTeams: 2 })
  })

  it('clears the lashing teams of a scenario that has them, and hides them without hatch covers (#661)', async () => {
    const at = async (id: string) => {
      useTwinStore().choice = { ...useTwinStore().choice, name: id }
      const w = await mountDialog()
      await openTab(w, 'yard')
      return w
    }
    const w = await at('hatch-lashing-team')
    const teams = w.get('[data-testid=tt-lashing-teams]')
    expect((teams.element as HTMLInputElement).value).toBe('1')
    await teams.setValue('')
    expect((await start(w)).overrides).toMatchObject({ lashingTeams: null })
    w.unmount()
    expect((await at('asc-1sts-10-boxes-1block')).find('[data-testid=tt-lashing-teams]').exists()).toBe(false)
  })

  it('strict checks is off by default; checking it sets the store and is remembered', async () => {
    const w = await mountDialog()
    await openTab(w, 'advanced')
    expect(input(w, 'tt-strict-checks').checked).toBe(false)
    await w.get('[data-testid=tt-strict-checks]').setValue(true)
    expect(useTwinStore().strictChecks).toBe(true)
    w.unmount()
    wrapper = null
    pinia = createPinia()
    setActivePinia(pinia)
    const again = await mountDialog()
    await openTab(again, 'advanced')
    expect(input(again, 'tt-strict-checks').checked).toBe(true)
  })

  it('subsystem modes default to real; the chosen modes go with Start', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    expect(input(w, 'tt-mode-quay-real').checked).toBe(true)
    await w.get('[data-testid=tt-mode-quay-instant]').setValue(true)
    await w.get('[data-testid=tt-mode-berth-off]').setValue(true)
    await w.get('[data-testid=tt-mode-yard-instant]').setValue(true)
    const req = await start(w)
    expect((req.overrides as { subsystems: unknown }).subsystems).toEqual({ quay: 'instant', berth: 'off', yard: 'instant' })
  })

  it('the yard starts pre-filled at 60 % by default; the empty start goes with Start', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    expect(input(w, 'tt-yard-start-prefilled').checked).toBe(true)
    expect(input(w, 'tt-yard-target').value).toBe('60')
    await w.get('[data-testid=tt-yard-start-empty]').setValue(true)
    expect((await start(w)).yard).toMatchObject({ start: { mode: 'empty' } })
  })

  it('the warm-up start shows its length field and goes with Start', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    expect(w.find('[data-testid=tt-yard-warmup]').exists()).toBe(false)
    await w.get('[data-testid=tt-yard-start-warmup]').setValue(true)
    await w.get('[data-testid=tt-yard-warmup]').setValue('1')
    expect((await start(w)).yard).toMatchObject({ start: { mode: 'warmup' } })
  })
})

describe('start screen', () => {
  const card = (w: VueWrapper, id: string) => w.get(`[data-testid=tt-preset-card][data-scenario="${id}"] input`)

  const tile = (w: VueWrapper, id: string) => w.get(`[data-testid=tt-terminal-tile][data-terminal=${id}] input`)
  const checked = (el: { element: Element }) => (el.element as HTMLInputElement).checked
  const cards = (w: VueWrapper) => w.findAll('[data-testid=tt-preset-card]').map((c) => c.attributes('data-scenario'))

  it('opens on TTI today, a normal day, and Start runs it', async () => {
    const w = mountHome()
    expect(checked(tile(w, 'tti-algeciras'))).toBe(true)
    expect(checked(w.get('[data-version=today] input'))).toBe(true)
    expect(cards(w)).toEqual(['TTI Algeciras baseline', 'TTI Algeciras, peak day'])
    expect(checked(card(w, 'TTI Algeciras baseline'))).toBe(true)
    expect(w.find('[data-testid=tt-setup-body]').exists()).toBe(false)
    expect((await start(w)).name).toBe('TTI Algeciras baseline')
  })

  it('offers London Gateway with its two days and says what is assumed and left out', async () => {
    const w = mountHome()
    expect(w.text()).not.toContain('Coming soon')
    await tile(w, 'london-gateway').setValue()
    expect(cards(w)).toEqual(['London Gateway, normal day', 'London Gateway, peak day'])
    expect(w.get('[data-testid=tt-home-assumed]').text()).toMatch(/assumed/i)
    expect(w.text()).toMatch(/trains/i)
    await card(w, 'London Gateway, peak day').setValue()
    expect((await start(w)).name).toBe('London Gateway, peak day')
  })

  it('a version of the future lists what is assumed, keeps the day and starts in its own year', async () => {
    const w = mountHome()
    expect(w.find('[data-testid=tt-home-assumed]').exists()).toBe(false)
    expect(w.get('[data-version="2028"]').text()).toBe('2028')
    await card(w, 'TTI Algeciras, peak day').setValue()
    await w.get('[data-version="2028"] input').setValue()
    expect(checked(card(w, 'TTI Algeciras 2028, peak day'))).toBe(true)
    expect(w.get('[data-testid=tt-home-assumed]').text()).toContain('850 m')
    expect(w.text()).not.toMatch(/planned|not built/i)
    const sent = await start(w)
    expect(sent.name).toBe('TTI Algeciras 2028, peak day')
    expect(new Date(sent.startDateTime as string).getFullYear()).toBe(2028)
  })

  it('another terminal changes the scenarios, the facts and the picture, and hides a choice of one version', async () => {
    const w = mountHome()
    const facts = w.get('[data-testid=tt-home-facts]').text()
    const picture = w.get('.art img').attributes('src')
    await tile(w, 'small').setValue()
    expect(cards(w)).toEqual(['Small automated'])
    expect(w.find('[data-testid=tt-home-versions]').exists()).toBe(false)
    expect(w.get('[data-testid=tt-home-facts]').text()).not.toBe(facts)
    expect(w.findAll('.art img').map((i) => i.attributes('src'))).not.toEqual([picture])
    expect((await start(w)).name).toBe('Small automated')
  })

  it('comes back to the day that was asked for, past a terminal that does not have it', async () => {
    const w = mountHome()
    await card(w, 'TTI Algeciras, peak day').setValue()
    await tile(w, 'small').setValue()
    await tile(w, 'tti-algeciras').setValue()
    expect(checked(card(w, 'TTI Algeciras, peak day'))).toBe(true)
  })

  it('keeps changed settings with their scenario, marks it, and undoes them on request', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    await w.get('input[name=stsCount]').setValue(7)
    await w.get('[data-testid=tt-setup-back]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid=tt-home-edited]').exists()).toBe(true)
    await card(w, 'TTI Algeciras, peak day').setValue()
    expect(w.find('[data-testid=tt-home-edited]').exists()).toBe(false)
    expect(w.get('[data-scenario="TTI Algeciras baseline"]').text()).toContain('Changed')
    expect(w.get('[data-scenario="TTI Algeciras, peak day"]').text()).not.toContain('Changed')
    await card(w, 'TTI Algeciras baseline').setValue()
    expect(w.get('[data-testid=tt-home-facts]').text()).toContain('7')
    await w.get('[data-testid=tt-home-undo]').trigger('click')
    expect(w.find('[data-testid=tt-home-edited]').exists()).toBe(false)
    expect((await start(w)).overrides).toMatchObject({ stsCount: 8 })
  })

  it('lists what changed on every tab, keeps it with its scenario, and drops a value that is put back (#636)', async () => {
    const w = await mountDialog()
    const lines = () => w.findAll('[data-testid=tt-setup-changes] li').map((li) => li.text())
    const scenario = async (label: string) => {
      await w.get('[data-testid=tt-setup-back]').trigger('click')
      await flushPromises()
      await card(w, label).setValue()
      await w.get('[data-testid=tt-home-settings]').trigger('click')
    }
    expect(w.find('[data-testid=tt-setup-changes]').exists()).toBe(false)
    const count = input(w, 'tt-setup-body').querySelector<HTMLInputElement>('input[name=shc-count]')!.value
    const strategy = w.get('select[name=dp-strategy-shcDispatch]')
    const was = (strategy.element as HTMLSelectElement).value
    await w.get('input[name=shc-count]').setValue(9)
    await strategy.setValue('nearest-job')
    expect(lines()).toEqual([`Count: ${count} 9`, `Strategy: ${was} nearest-job`])
    await scenario('TTI Algeciras, peak day')
    expect(lines()).toEqual([])
    await scenario('TTI Algeciras baseline')
    expect(lines()).toHaveLength(2)
    await w.get('select[name=dp-strategy-shcDispatch]').setValue(was)
    expect(lines()).toEqual([`Count: ${count} 9`])
    await w.get('input[name=seed]').setValue(5)
    expect(w.get('[data-testid=tt-setup-changes-seed]').text()).toMatch(/^Seed: 5 \(the scenario has \d+\)/)
    await w.get('[data-testid=tt-setup-back]').trigger('click')
    await flushPromises()
    await w.get('[data-testid=tt-home-undo]').trigger('click')
    await w.get('[data-testid=tt-home-settings]').trigger('click')
    expect(lines()).toEqual([])
    // the seed is not taken back with the edits, so it is still named
    expect(w.get('[data-testid=tt-setup-changes] summary').text()).toMatch(/^Only the seed/)
  })

  it('a run with changed settings says so to the store, and still shows them when the settings open again', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    await w.get('input[name=stsCount]').setValue(7)
    const sent = await start(w)
    expect(sent).toMatchObject({ edited: true, overrides: { stsCount: 7 } })
    w.unmount()
    const store = useTwinStore()
    store.choice = sent as unknown as typeof store.choice
    store.hasScenario = true
    const again = mountHome()
    await openTab(again, 'yard')
    expect((again.get('input[name=stsCount]').element as HTMLInputElement).value).toBe('7')
  })

  it('opens on the scenario this device started last, and on the default when that one is gone', async () => {
    const w = mountHome()
    await card(w, 'TTI Algeciras, peak day').setValue()
    await start(w)
    const reopened = (): string => {
      setActivePinia(createPinia())
      return useTwinStore().choice.name
    }
    expect(reopened()).toBe('TTI Algeciras, peak day')
    localStorage.setItem(LAST_SCENARIO_KEY, 'A terminal that is gone')
    expect(reopened()).toBe('TTI Algeciras baseline')
  })

  it('Test benches opens on the benches, and the chosen one shows on the way back', async () => {
    const w = mountHome()
    await w.get('[data-testid=tt-home-benches]').trigger('click')
    await w.get('[data-testid=tt-fixture-row][data-scenario=landside-morning-peak]').trigger('click')
    await w.get('[data-testid=tt-setup-back]').trigger('click')
    await flushPromises()
    expect(w.get('[data-testid=tt-home-bench]').text()).toContain('Test bench:')
    expect((await start(w)).name).toBe('landside-morning-peak')
    await w.get('[data-testid=tt-home-bench-back]').trigger('click')
    expect(checked(card(w, 'TTI Algeciras baseline'))).toBe(true)
  })

  it('names the tab to fix when a setting is wrong, and submitting opens it', async () => {
    const w = await mountDialog()
    await openTab(w, 'yard')
    await w.get('[data-testid=tt-yard-target]').setValue('150')
    // the browser-side range check is not what this covers
    w.get('[data-testid=tt-yard-target]').element.removeAttribute('max')
    await w.get('[data-testid=tt-setup-back]').trigger('click')
    await flushPromises()
    expect(w.get('[data-testid=tt-home-problem]').text()).toContain('Yard and equipment')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(startScenario).not.toHaveBeenCalled()
    expect(tabButton(w, 'yard').attributes('aria-selected')).toBe('true')
  })

  it('over a run it is the settings alone', () => {
    useTwinStore().hasScenario = true
    const w = mountHome()
    expect(w.find('[data-testid=tt-home]').exists()).toBe(false)
    expect(w.find('[data-testid=tt-setup-body]').exists()).toBe(true)
    expect(w.find('[data-testid=tt-setup-back]').exists()).toBe(false)
  })
})

describe('Generate vessels', () => {
  it.each([
    ['TTI Algeciras baseline', TTI_LINE_WEIGHTS],
    ['Small automated', DEFAULT_LINE_WEIGHTS],
  ])('draws the ships of %s from that scenario’s own line mix (#561)', async (scenario, lineWeights) => {
    useTwinStore().choice.name = scenario
    const w = await mountDialog()
    await openTab(w, 'vessels')
    const table = w.getComponent(VesselTable)
    await table.findAll('button').find((b) => b.text() === t('vessels.generate.run'))!.trigger('click')
    const expected = generateVessels({ count: 6, startS: 0, intervalS: 6 * 3600, jitterS: 3600, seed: 1, sizeMix: { panamax: 1, 'neo-panamax': 1 }, lineWeights })
    const made = table.emitted('update:modelValue')!.at(-1)![0] as { line: string }[]
    expect(made.map((v) => v.line)).toEqual(expected.map((v) => v.line))
  })
})
