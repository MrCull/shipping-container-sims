// @vitest-environment happy-dom
/**
 * Component test (#670): the settings opened over a run from a saved or imported file show the settings of that file, and
 * Start runs them. The real settings window over the real store and the engine host in-process.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createSimulation } from '../../engine'
import type { EngineResponse } from '../../modules/engineClient'
import { makeConfigSave, makeSnapshotSave } from '../../persistence/saves'
import { composeScenario, type ScenarioEdits } from '../../scenario/compose'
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

const { resolveScenario, scenarioCatalogue, useTwinStore } = await import('../../store/twinStore')
const { default: SetupDialog } = await import('../../components/modals/SetupDialog.vue')

const FIXTURE = 'hatch-cover-cycle'
const SEED = 77
let pinia: Pinia
let wrapper: VueWrapper | null = null

/** "New scenario" over the run that is loaded. */
function openSettings(): VueWrapper {
  wrapper?.unmount()
  useTwinStore().newScenario()
  wrapper = mount(SetupDialog, { global: { plugins: [pinia] }, attachTo: document.body })
  return wrapper
}

async function start(w: VueWrapper): Promise<ScenarioConfig> {
  await w.get('form').trigger('submit')
  await vi.waitFor(() => expect(useTwinStore().phase).toBe('running'), { timeout: 20_000 }) // a preset takes over a second to load on a busy machine
  useTwinStore().togglePause()
  return JSON.parse(JSON.stringify(useTwinStore().config)) as ScenarioConfig
}

/** The config the app saves for a run of the scenario with these edits. */
function fileOf(name: string, edits: ScenarioEdits, more: Partial<ScenarioConfig> = {}): ScenarioConfig {
  const store = useTwinStore()
  return { ...composeScenario(resolveScenario(name), edits), startDateTime: '2026-03-02T08:00:00.000Z', display: { ...store.display }, ...more }
}

const importConfig = (config: ScenarioConfig) => useTwinStore().importSaveText(JSON.stringify(makeConfigSave('file', config, SEED)))
const value = (w: VueWrapper, name: string) => (w.get(`input[name=${name}]`).element as HTMLInputElement).value
const changes = (w: VueWrapper) => w.find('[data-testid=tt-setup-changes]').text()

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('settings over a run from a file (#670)', () => {
  const edits: ScenarioEdits = { overrides: { moveVariationPct: 12, lashingTeams: 3, emptyPool: { count: 4, maxAgeS: 86400 } }, endConditions: { vesselsCompleted: 1, moves: 6 } }

  it('show the settings of the file, and Start runs them', async () => {
    const file = fileOf(FIXTURE, edits)
    expect(await importConfig(file)).toBe('loaded')
    const w = openSettings()
    expect(value(w, 'lashing-teams')).toBe('3')
    expect(changes(w)).not.toContain('Settings not shown here')
    const ran = await start(w)
    expect(ran).toMatchObject({ moveVariationPct: 12, hatch: { lashingTeams: 3 }, emptyPool: { count: 4 }, endConditions: { vesselsCompleted: 1, moves: 6 } })
    expect(ran.startDateTime).toBe(file.startDateTime)
    expect(useTwinStore().choice).toMatchObject({ seed: SEED, edited: true })
  })

  it('do the same for a snapshot', async () => {
    const config = fileOf(FIXTURE, edits)
    const sim = createSimulation(config, undefined, { seed: SEED })
    sim.runUntil({ maxEvents: 20 })
    expect(await useTwinStore().importSaveText(JSON.stringify(makeSnapshotSave('file', sim.snapshot(), new Date())))).toBe('loaded')
    expect((await start(openSettings())).hatch?.lashingTeams).toBe(3)
  })

  it('fill the fields of the yard, the quay and the strategies', async () => {
    const file = fileOf('Small automated', { overrides: { stsCount: 2, derive: true, decisions: { points: { shcDispatch: { strategy: 'paired-dual-cycle', params: { PAIRING_RADIUS_M: 300 } } } } } })
    file.yard!.ascsPerBlock = 1
    await importConfig(file)
    const w = openSettings()
    expect(value(w, 'stsCount')).toBe('2')
    expect(changes(w)).not.toContain('Settings not shown here')
    const ran = await start(w)
    expect(ran.sts).toEqual(file.sts)
    expect(ran.yard?.ascsPerBlock).toBe(1)
    expect(ran.decisions).toEqual(file.decisions)
  }, 30_000)

  it('take an end condition of the file away, and keep the others', async () => {
    const ends = { vesselsCompleted: 1, moves: 6 }
    await importConfig(fileOf(FIXTURE, { endConditions: ends }, { measurementWarmUpS: 120 }))
    expect((await start(openSettings())).endConditions).toEqual(ends)
    const w = openSettings()
    expect(value(w, 'end-moves')).toBe('6')
    await w.get('input[name=end-moves]').setValue('')
    expect(await start(w)).toMatchObject({ measurementWarmUpS: 120, endConditions: { vesselsCompleted: 1 } })
    expect(useTwinStore().config!.endConditions.moves).toBeUndefined()
  })

  it('name what they have no field for, and keep it through Start, a second look and another scenario', async () => {
    await importConfig(fileOf(FIXTURE, {}, { measurementWarmUpS: 120 }))
    let w = openSettings()
    expect(changes(w)).toContain('Settings not shown here')
    expect((await start(w)).measurementWarmUpS).toBe(120)

    w = openSettings()
    expect(changes(w)).toContain('Settings not shown here')
    const pick = async (name: string) => {
      await w.get('[data-testid=tt-tab-benches]').trigger('click')
      await w.get(`[data-testid=tt-fixture-row][data-scenario=${name}]`).trigger('click')
    }
    await pick('tracer-1sts-10-boxes')
    expect(w.text()).not.toContain('Settings not shown here')
    await pick(FIXTURE)
    expect((await start(w)).measurementWarmUpS).toBe(120)
  })

  it('a run started in the app from a scenario as shipped comes back with nothing changed, for every scenario', () => {
    const store = useTwinStore()
    const different: string[] = []
    for (const { name } of scenarioCatalogue()) {
      const config = resolveScenario(name)
      const choice = { name, seed: config.seed, startDateTime: config.startDateTime }
      const open = (c: typeof store.choice) => {
        store.choice = c
        store.hasScenario = true
        wrapper = mount(SetupDialog, { global: { plugins: [pinia] } })
        return wrapper.find('[data-testid=tt-setup-changes]')
      }
      open(choice)
      const d = (wrapper!.vm as unknown as { d: { edits: ScenarioEdits } }).d
      const saved = composeScenario(config, d.edits)
      wrapper!.unmount()
      const shown = open({ ...choice, fromFile: true, base: saved })
      if (shown.exists() && shown.findAll('li').length > 0) different.push(`${name}: ${shown.text()}`)
      wrapper!.unmount()
      wrapper = null
    }
    expect(different).toEqual([])
  })
})
