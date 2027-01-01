// @vitest-environment happy-dom
/**
 * Component test (#338): the final report, mounted with the real Pinia store over the engine host in-process (fixture
 * `asc-1sts-10-boxes-1block`, or the bench that shows the case). Asserts the end reason, the highlights, the headline moves, close and reopen, and the four
 * exports (KPI report and event log as JSON and CSV). Moved from `browser/terminal-twin-kpi.smoke.ts` and
 * `browser/terminal-twin-dashboard.smoke.ts`, which keep the wiring (an end condition locks the time controls, the
 * report opens as the dashboard's report tab and docks over the 3D view, Reset hides it).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { defineComponent, h } from 'vue'
import type { EngineResponse } from '../../modules/engineClient'
import { makeConfigSave } from '../../persistence/saves'
import { createEngineHost } from '../../worker/engineHost'
import type { Delta, EngineInfo, WorkerRequest } from '../../worker/protocol'
import { boxWaits, type BoxWait, type EngineEvent } from '../../engine'
import type { ScenarioChoice } from '../../store/twinStore'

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
const { useLogCompareStore } = await import('../../store/logCompareStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')
const { default: FinalReport } = await import('../../components/FinalReport.vue')

let pinia: Pinia
let wrapper: VueWrapper | null = null
let downloads: { blob: Blob; name: string }[] = []

const Host = defineComponent({ setup: () => () => h(FinalReport) })

async function endedReport(endConditions?: ScenarioChoice['endConditions'], name = 'asc-1sts-10-boxes-1block', more: Partial<ScenarioChoice> = {}): Promise<VueWrapper> {
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name, ...(endConditions ? { endConditions } : {}), ...more }, { autoplay: false })
  return finish()
}

/** Runs the loaded scenario to its end and shows its report. */
async function finish(): Promise<VueWrapper> {
  const store = useTwinStore()
  wrapper?.unmount()
  await store.controller()!.runUntil()
  store.sync()
  await store.refreshKpis()
  store.sync()
  wrapper = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

async function download(w: VueWrapper, kind: string): Promise<{ name: string; text: string }> {
  const before = downloads.length
  await w.get(`[data-testid=tt-export-${kind}]`).trigger('click')
  await flushPromises()
  expect(downloads.length).toBe(before + 1)
  const d = downloads[before]
  return { name: d.name, text: await d.blob.text() }
}

beforeEach(() => {
  localStorage.clear()
  downloads = []
  let pending: Blob | null = null
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    pending = b as Blob
    return 'blob:fake'
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (pending) downloads.push({ blob: pending, name: this.download })
    pending = null
  })
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.restoreAllMocks()
})

describe('final report', () => {
  it('names the end reason, the highlights and the moves; closes and reopens', async () => {
    const w = await endedReport({ moves: 4 })
    const store = useTwinStore()
    expect(store.runEnded).toBe(true)
    expect(w.get('[data-testid=tt-report-reason]').text()).toContain('Reached 4 container moves')
    expect(w.get('[data-testid=tt-report-highlights]').text()).toContain('STS01 worked hardest')
    expect(w.get('[data-testid=tt-report-moves]').text()).toBe('4')
    store.reportOpen = true
    await flushPromises()
    await w.get('[data-testid=tt-report-close]').trigger('click')
    expect(w.find('[data-testid=tt-final-report]').exists()).toBe(false)
    await w.get('[data-testid=tt-report-reopen]').trigger('click')
    expect(w.find('[data-testid=tt-final-report]').exists()).toBe(true)
  })

  it('exports the KPI report and the event log as JSON and CSV downloads', async () => {
    const w = await endedReport()
    const events = await useTwinStore().controller()!.query<unknown[]>('eventLog')
    const kpiJson = await download(w, 'kpi-json')
    expect(kpiJson.name).toMatch(/kpi-report\.json$/)
    const parsed = JSON.parse(kpiJson.text) as { format: string; kpis: { movesCompleted: number } }
    expect(parsed.format).toBe('terminal-twin-kpi-report')
    expect(parsed.kpis.movesCompleted).toBe(10)
    expect(JSON.parse((await download(w, 'events-json')).text)).toHaveLength(events.length)
    expect((await download(w, 'kpi-csv')).text.split('\n')[0]).toBe('kpi,unit,entityKind,entity,bucket,index,startS,endS,value')
    expect((await download(w, 'events-csv')).text.trim().split('\n').length).toBeGreaterThan(events.length)
  })
})

const text = (w: VueWrapper, id: string) => w.get(`[data-testid=${id}]`).text()
const cells = (w: VueWrapper, id: string) => w.findAll(`[data-testid=${id}] td`).map((c) => c.text())
/** Tracer bench of one crane and nothing else. */
const TRACER = 'tracer-1sts-10-boxes'
const failing = (latency: object): Partial<ScenarioChoice> => ({ overrides: { decisions: { points: { stsGroundPosition: { latency } } } } })

describe('failed requests (#635)', () => {
  it.each([
    ['errors', { errorPct: 100 }, (n: number) => `${n} (0 timed out, ${n} errors)`],
    ['timeouts', { delay: { kind: 'fixed', ms: 10 }, timeoutPct: 100 }, (n: number) => `${n} (${n} timed out, 0 errors)`],
  ])('counts %s once, beside the fallback replies', async (_, latency, failed) => {
    const w = await endedReport({ moves: 4 }, TRACER, failing(latency as object))
    const k = useTwinStore().finalReport!.kpis.handlers.stsGroundPosition
    expect(k.timeouts + k.errors).toBeGreaterThan(0)
    expect(k.timeouts * k.errors).toBe(0)
    expect(cells(w, 'tt-report-handler-stsGroundPosition').slice(0, 3)).toEqual([String(k.calls), failed(k.timeouts + k.errors), String(k.fallbacks)])
    expect(k.timeouts + k.errors).toBeLessThanOrEqual(k.calls)
  })

  it('a normal reply is neither', async () => {
    const w = await endedReport({ moves: 4 }, TRACER)
    expect(cells(w, 'tt-report-handler-stsGroundPosition').slice(1, 3)).toEqual(['0', '0'])
  })
})

describe('crane cycles (#640)', () => {
  it('shows twin lifts as two moves in one cycle', async () => {
    expect(cells(await endedReport(undefined, 'twin-20-lift'), 'tt-report-crane-STS01').slice(0, 4)).toEqual(['4', '2', '2', '2.00'])
  })
  it('shows single lifts as one box a cycle, and no ratio before the first box is down', async () => {
    expect(cells(await endedReport(undefined, TRACER), 'tt-report-crane-STS01').slice(0, 4)).toEqual(['10', '10', '0', '1.00'])
    expect(cells(await endedReport({ simDurationS: 60 }, TRACER), 'tt-report-crane-STS01')[3]).toBe('–')
  })
})

describe('unfinished work (#637)', () => {
  it('counts the queue once and agrees with the trucks themselves', async () => {
    const w = await endedReport({ simDurationS: 3300 }, 'truck-gate-queue')
    const trucks = (await useTwinStore().controller()!.query<{ tractor?: boolean; gateStartedAt: number | null }[]>('trucks')).filter((x) => !x.tractor)
    const queued = trucks.filter((x) => x.gateStartedAt === null).length
    expect(queued).toBeGreaterThan(0)
    expect(text(w, 'tt-report-unfinished-queued')).toBe(String(queued))
    expect(text(w, 'tt-report-unfinished-past')).toBe(String(trucks.length - queued))
    expect(text(w, 'tt-report-unfinished')).toContain('Reached the sim duration of 55 min 00 s')
    expect(w.find('[data-testid=tt-report-unfinished-trains]').exists()).toBe(false)
  })
  it('counts a train that is not ready', async () => {
    const store = useTwinStore()
    const w = await endedReport({ simDurationS: 8000 }, 'train-in-and-out')
    expect(Object.values(store.finalReport!.kpis.rail!.trains).map((x) => x.readyS)).toEqual([null])
    expect(text(w, 'tt-report-unfinished-trains')).toBe('1')
  })
  it('a finished crane-only bench has no ship left and no gate or rail rows; a stopped one has its ship', async () => {
    const w = await endedReport(undefined, TRACER)
    expect(w.findAll('[data-testid=tt-report-unfinished] dd').map((x) => x.text())).toEqual(['0'])
    expect(text(await endedReport({ moves: 4 }, TRACER), 'tt-report-unfinished-ships')).toBe('1')
  })
})

describe('longest waits (#642)', () => {
  it('lists on request what boxWaits finds in the log, and goes with the report', async () => {
    const store = useTwinStore()
    const w = await endedReport({ moves: 4 })
    expect(w.find('[data-testid=tt-report-waits] table').exists()).toBe(false)
    const log = JSON.parse(await store.exportRun('events-json')) as EngineEvent[]
    const expected = boxWaits(log, store.info!.now).top
    expect(expected.some((x) => x.open)).toBe(true)
    await w.get('[data-testid=tt-report-waits-find]').trigger('click')
    await flushPromises()
    const rows = w.findAll('[data-testid=tt-report-waits] tbody tr')
    expect(rows.map((r) => r.get('button').text())).toEqual(expected.map((x) => x.containerId))
    expect(rows.map((r) => r.findAll('td')[3].text())).toEqual(expected.map((x) => store.fmt.duration(x.seconds)))
    expect(rows.map((r) => r.findAll('td')[4].text() === 'Still waiting')).toEqual(expected.map((x) => x.open))
    await rows[0].get('button').trigger('click')
    expect(store.selectedId).toBe(expected[0].containerId)
    // the same mounted report, over a reset and a rerun
    await store.reset()
    await flushPromises()
    await store.controller()!.runUntil()
    store.sync()
    await store.refreshKpis()
    await flushPromises()
    expect(w.find('[data-testid=tt-report-waits-find]').exists()).toBe(true)
    expect(w.find('[data-testid=tt-report-waits] table').exists()).toBe(false)
  })
  it('counts an open wait to the end of the run, not to the length measured after a warm-up', async () => {
    const store = useTwinStore()
    await endedReport({ moves: 4 }, TRACER)
    await store.importSaveText(JSON.stringify(makeConfigSave('warm', { ...store.config!, measurementWarmUpS: 100 }, 7)))
    await finish()
    expect(store.finalReport!.kpis.warmUp).toMatchObject({ durationS: 100, ended: true })
    expect(store.finalReport!.kpis.simTimeS).toBeLessThan(store.info!.now)
    const open = (await store.longestWaits()).filter((x) => x.open)
    expect(open.length).toBeGreaterThan(0)
    for (const x of open) expect(x.endS).toBe(store.info!.now)
  })
  it('drops an answer that arrives after a reset', async () => {
    const store = useTwinStore()
    const w = await endedReport({ moves: 4 }, TRACER)
    let answer: (rows: BoxWait[]) => void = () => {}
    const rows = await store.longestWaits()
    vi.spyOn(store, 'longestWaits').mockReturnValue(new Promise((done) => (answer = done)))
    await w.get('[data-testid=tt-report-waits-find]').trigger('click')
    await store.reset()
    await store.controller()!.runUntil()
    store.sync()
    await store.refreshKpis()
    answer(rows)
    await flushPromises()
    expect(w.find('[data-testid=tt-report-waits]').exists()).toBe(true)
    expect(w.find('[data-testid=tt-report-waits] table').exists()).toBe(false)
  })
  it('says so when no box waited', async () => {
    const w = await endedReport({ simDurationS: 60 }, TRACER)
    await w.get('[data-testid=tt-report-waits-find]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid=tt-report-waits-none]').exists()).toBe(true)
  })
})

describe('copy run summary (#638)', () => {
  const clipboard = (writeText: (s: string) => Promise<void>) => vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  afterEach(() => vi.unstubAllGlobals())

  it('copies the run in plain text, the same for an identical rerun', async () => {
    const copies: string[] = []
    clipboard(async (s) => void copies.push(s))
    for (let i = 0; i < 2; i++) {
      const w = await endedReport({ moves: 4 }, TRACER, { edited: true })
      await w.get('[data-testid=tt-report-copy]').trigger('click')
      await flushPromises()
      expect(text(w, 'tt-report-copy-said')).toBe('Copied')
      expect(w.find('textarea').exists()).toBe(false)
    }
    const store = useTwinStore()
    expect(copies[1]).toBe(copies[0])
    for (const part of [`[${TRACER}] (settings edited)`, `Seed: ${store.choice.seed}`, 'Warm-up: none', 'Stopped: Reached 4 container moves', `Event-log hash: ${store.info!.eventLogHash}`, 'Moves: 4', 'stsGroundPosition: '])
      expect(copies[0]).toContain(part)
    expect(copies[0]).not.toContain('Truck turnaround')
  })
  it('says how often the fallback answered in place of the strategy', async () => {
    const copies: string[] = []
    clipboard(async (s) => void copies.push(s))
    const w = await endedReport({ moves: 4 }, TRACER, failing({ errorPct: 100 }))
    await w.get('[data-testid=tt-report-copy]').trigger('click')
    await flushPromises()
    expect(copies[0]).toMatch(/stsGroundPosition: \S+ \(the fallback answered \d+ of \d+ calls\)/)
    expect(copies[0]).toMatch(/Gross moves\/h: \d/)
  })
  it('offers the text to copy by hand when the clipboard refuses, and says the settings came from a file', async () => {
    clipboard(() => Promise.reject(new Error('no')))
    const store = useTwinStore()
    await endedReport({ moves: 4 }, TRACER, { edited: true })
    await store.importSaveText(JSON.stringify(makeConfigSave('mine', store.config!, 7)))
    const w = await finish()
    await w.get('[data-testid=tt-report-copy]').trigger('click')
    await flushPromises()
    expect(text(w, 'tt-report-copy-said')).not.toContain('Copied')
    const value = (w.get('[data-testid=tt-report-copy-text]').element as HTMLTextAreaElement).value
    expect(value).toContain('(settings from a file)')
    expect(value).toContain('Seed: 7')
  })
})

describe('a run that stopped with an error (#634)', () => {
  it('can be read against the baseline but not pinned', async () => {
    const store = useTwinStore()
    const w = await endedReport({ moves: 4 }, TRACER)
    await w.get('[data-testid=tt-report-pin]').trigger('click')
    store.finalReport = { ...store.finalReport!, run: { ...store.finalReport!.run, failed: true } }
    await flushPromises()
    expect(w.find('[data-testid=tt-report-pin]').exists()).toBe(false)
    expect(text(w, 'tt-report-compare-warnings')).toContain('stopped with an error')
  })
})

describe('baseline (#634)', () => {
  const changes = (w: VueWrapper) => ['moves', 'gross', 'truckTurnaround', 'shcEmpty'].map((id) => cells(w, `tt-report-compare-${id}`)[2])

  it('pins a run, keeps it over reset and a new scenario, shows the change, and clears', async () => {
    const store = useTwinStore()
    let w = await endedReport({ moves: 4 }, TRACER)
    await w.get('[data-testid=tt-report-pin]').trigger('click')
    expect(w.find('[data-testid=tt-report-compare] table').exists()).toBe(false)
    const pinned = store.baseline

    await store.reset()
    w = await finish()
    expect(changes(w)).toEqual(['0 (0.0 %)', '0.0 (0.0 %)', '–', '–'])
    expect(w.find('[data-testid=tt-report-compare-warnings]').exists()).toBe(false)

    w = await endedReport({ moves: 6 }, TRACER, { seed: store.choice.seed + 1 })
    expect(store.baseline).toBe(pinned)
    expect(changes(w)[0]).toBe('+2 (+50.0 %)')
    expect(w.findAll('[data-testid=tt-report-compare-warnings] li')).toHaveLength(2)

    await w.get('[data-testid=tt-report-unpin]').trigger('click')
    expect(w.find('[data-testid=tt-report-compare] table').exists()).toBe(false)
    expect(w.find('[data-testid=tt-report-pin]').exists()).toBe(true)
  })
})

describe('finish against plan (#648)', () => {
  it('reads early, late or on time from the seconds, and nothing for unfinished work', async () => {
    const store = useTwinStore()
    const w = await endedReport()
    const [row] = store.finalReport!.planAccuracy
    const day = 86_400
    const cases = [
      [1489, 1566, '1 min 17 s late'],
      [1566, 1489, '1 min 17 s early'],
      [1489, 1489.4, 'on time'],
      [day - 30, day + 30, '1 min 00 s late'],
      [1489, null, '–'],
    ] as const
    for (const [predictedFinishS, actualFinishS, words] of cases) {
      store.finalReport = { ...store.finalReport!, planAccuracy: [{ ...row, predictedFinishS, actualFinishS }] }
      await flushPromises()
      expect(text(w, `tt-report-plan-difference-${row.vesselId}`)).toBe(words)
    }
    expect(w.get('[data-testid=tt-report-plan-accuracy]').text()).toContain('still working')
  })
})

describe('shuttle driving and truck visits (#646, #647)', () => {
  it('has the shuttle card where there are carriers, in the chosen units, and the trucks by what applies', async () => {
    const store = useTwinStore()
    const plain = await endedReport(undefined, TRACER)
    expect(plain.find('[data-testid=tt-report-shuttles]').exists()).toBe(false)
    expect(plain.find('[data-testid=tt-report-trucks]').exists()).toBe(false)

    const shuttles = await endedReport(undefined, 'shc-1sts-2shc-1wtp')
    store.setDisplay({ units: 'metric' })
    await flushPromises()
    expect(text(shuttles, 'tt-report-shuttles-perTrip')).toMatch(/ m$/)
    store.setDisplay({ units: 'imperial' })
    await flushPromises()
    for (const id of ['empty', 'perTrip']) expect(text(shuttles, `tt-report-shuttles-${id}`)).toMatch(/ ft$/)

    const walkIn = await endedReport(undefined, 'truck-gate-queue')
    expect(walkIn.find('[data-testid=tt-report-trucks-made]').exists()).toBe(false)
    expect(Number(text(walkIn, 'tt-report-trucks-completed'))).toBeGreaterThan(0)
    const booked = await endedReport(undefined, 'truck-appointment-windows')
    expect(Number(text(booked, 'tt-report-trucks-refused'))).toBeGreaterThan(0)
    expect(text(booked, 'tt-report-trucks')).toContain('One booking can be both')
    expect(booked.find('[data-testid=tt-report-trucks-noShow]').exists()).toBe(false)
    const strayed = await endedReport(undefined, 'truck-attendance') // #658
    const kept = ['early', 'onTime', 'late', 'noShow', 'pending'].map((k) => Number(text(strayed, `tt-report-trucks-${k}`)))
    expect(kept.reduce((a, b) => a + b)).toBe(Number(text(strayed, 'tt-report-trucks-made')))
    expect(Number(text(strayed, 'tt-report-trucks-queueMissed'))).toBeGreaterThan(0)
  })

  it('tells what a crane lost for want of a lashing team, only with a limit (#661)', async () => {
    const w = await endedReport(undefined, 'hatch-lashing-team')
    expect(text(w, 'tt-report-lashing')).toContain('Lashing teams per ship: 1.')
    expect(text(w, 'tt-report-lashing-release-done')).toBe('2')
    for (const id of ['queue', 'craneTeam']) expect(text(w, `tt-report-lashing-release-${id}`)).toBe('5 min 00 s')
    expect(text(w, 'tt-report-lashing-release-active')).toBe('10 min 00 s')
    expect(text(w, 'tt-report-lashing-secure-craneTeam')).toBe('0 s')
    expect(w.find('[data-testid=tt-report-lashing-release-left]').exists()).toBe(false)
    const free = await endedReport(undefined, 'hatch-lashing-team', { overrides: { lashingTeams: null } })
    expect(free.find('[data-testid=tt-report-lashing]').exists()).toBe(false)
  })

  it('opens the comparison of event logs over the run, which then gets no keys (#660)', async () => {
    const w = await endedReport()
    const store = useTwinStore()
    const logs = useLogCompareStore()
    const keys = mount(defineComponent({ setup: () => (useTwinShortcuts(), () => null) }), { global: { plugins: [pinia] } })
    const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }))
    const state = () => JSON.stringify([store.phase, store.hasScenario, store.reportOpen, store.inspectorOpen, store.choice])
    const before = state()
    await w.get('[data-testid=tt-report-log-compare]').trigger('click')
    expect(logs.open).toBe(true)
    press('i')
    press('w')
    expect(state()).toBe(before)
    expect(store.cameraKeys.held.size).toBe(0)
    press('Escape')
    expect(logs.open).toBe(false)
    expect(state()).toBe(before)
    press('i')
    expect(state()).not.toBe(before)
    keys.unmount()
  })
})
