// @vitest-environment happy-dom
/** Component test (#663, #664, #665): the what-if window from its question to the answer, with a stand-in for the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick } from 'vue'
import type { StudyWorker } from '../../modules/studyWorker'
import { fixtures } from '../../scenario/fixtures'
import type { ScenarioConfig } from '../../scenario/types'
import { exampleShiftFile } from '../../study/forecast/example'
import { runCraneStudy, type CraneStudy } from '../../study/cranes'
import { answerStudyRequest, type StudyAnswer, type StudyRequest } from '../../worker/study'

interface Stub extends StudyWorker {
  request: StudyRequest | null
  stopped: boolean
}
const made = vi.hoisted(() => ({ workers: [] as unknown[] }))
vi.mock('../../modules/studyWorker', () => ({
  createStudyWorker: (): Stub => {
    // as a real worker gets it: a copy
    const stub: Stub = { request: null, stopped: false, onmessage: null, onerror: null, postMessage: (r) => void (stub.request = structuredClone(r)), terminate: () => void (stub.stopped = true) }
    made.workers.push(stub)
    return stub
  },
}))

const { default: CraneStudyResult } = await import('../../components/study/CraneStudyResult.vue')
const { default: StudyDialog } = await import('../../components/modals/StudyDialog.vue')
const { useStudyStore } = await import('../../store/studyStore')
const { useTwinStore } = await import('../../store/twinStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')

const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    const c = useStudyStore()
    return () => h('div', c.subject ? [h(StudyDialog)] : [])
  },
})

let w: VueWrapper
const workers = () => made.workers as Stub[]
const last = () => workers()[workers().length - 1]
const get = (id: string) => w.get(`[data-testid=tt-study-${id}]`)
const has = (id: string) => w.find(`[data-testid=tt-study-${id}]`).exists()

/** The run on screen, as far as a study reads it. */
function onScreen(scenario: ScenarioConfig, atS: number): { pause: ReturnType<typeof vi.fn> } {
  const store = useTwinStore()
  store.setDisplay({ locale: 'en-GB', units: 'metric' })
  const pause = vi.fn()
  store.pause = pause as never
  store.controller = (() => ({ model: { config: scenario, seed: scenario.seed }, displayTime: atS, info: { eventsTotal: 1e9, eventLogHash: 'later' } })) as never
  return { pause }
}
async function start(): Promise<void> {
  await w.get('[data-testid=tt-study] form').trigger('submit')
  await vi.waitFor(() => expect(last()?.request).toBeTruthy())
}
const tell = async (data: StudyAnswer, worker = last()): Promise<void> => {
  worker.onmessage!({ data: structuredClone(data) } as MessageEvent<StudyAnswer>)
  await nextTick()
}
async function work(worker = last()): Promise<StudyAnswer[]> {
  const all: StudyAnswer[] = []
  answerStudyRequest(worker.request!, (a) => all.push(structuredClone(a)))
  for (const data of all) worker.onmessage!({ data } as MessageEvent<StudyAnswer>)
  await nextTick()
  return all
}

beforeEach(() => {
  localStorage.clear()
  made.workers = []
  const pinia = createPinia()
  setActivePinia(pinia)
  w = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
})
afterEach(() => w.unmount())

describe('the crane study', () => {
  const four = { ...fixtures['crane-split-4sts'], seed: 2 }
  it('pauses the run, shows each plan with its verdict, and names the best', async () => {
    const { pause } = onScreen(four, 1000)
    useStudyStore().show({ kind: 'cranes', vesselId: 'V001' })
    await nextTick()
    expect(pause).toHaveBeenCalled()
    await start()
    expect(has('stop')).toBe(true)
    await work()
    expect(w.findAll('[data-testid=tt-study-arm]')).toHaveLength(4)
    // the best one is shown beside the plan, and a click shows another
    const bars = w.findAll('[data-testid=tt-study-bar]')
    const lanes = () => w.findAll('[data-testid=tt-study-lanes] figcaption').map((f) => f.text())
    expect(bars).toHaveLength(4)
    const best = bars.find((b) => b.attributes('data-sign') === '1')!
    expect(best.attributes('aria-pressed')).toBe('true')
    const other = bars.find((b) => b.attributes('aria-pressed') === 'false')!
    await other.trigger('click')
    expect(lanes()).toEqual(['As planned', other.get('.name').text()])
    expect(best.attributes('aria-pressed')).toBe('false')
    expect(get('finding').text()).toMatch(/done .* earlier, and no ship leaves later/)
    expect(w.findAll('[data-verdict=improvement]')).toHaveLength(1)
    expect(w.text()).not.toContain('study.')
    expect(has('save')).toBe(true)
  })

  it('says first what will be run and roughly how long, then how far it is', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
    try {
      onScreen({ ...four, vessels: four.vessels.map((v) => ({ ...v, discharge: 3000 })) }, 1000)
      useStudyStore().show({ kind: 'cranes', vesselId: 'V001' })
      await nextTick()
      expect(get('plan').text()).toContain('up to 5 full runs')
      const before = get('eta').text()
      expect(before).toMatch(/Rough time: .* to .*A guess/)
      await get('transfer-too').setValue(false)
      expect(get('plan').text()).toContain('up to 4 full runs')
      expect(get('eta').text()).not.toBe(before)
      await start()
      // at once, before the worker said a thing
      expect(get('step').text()).toBe('Getting ready')
      expect(has('plan')).toBe(false)
      await tell({ type: 'progress', progress: { run: 1, of: 4, work: 4, share: 0, step: { kind: 'control' } } })
      expect(get('step').text()).toBe('Run 1 of 4: the plan as it is')
      expect(get('left').text()).toMatch(/about .* left \(estimate\)/)
      vi.advanceTimersByTime(65_000)
      await nextTick()
      expect(get('elapsed').text()).toBe('1:05 gone')
      await tell({ type: 'progress', progress: { run: 2, of: 4, work: 4, share: 0.5, step: { kind: 'split', change: { kind: 'shift', bay: 2, fromStsId: 'STS01', toStsId: 'STS02' } } } })
      expect(get('step').text()).toMatch(/^Run 2 of 4: Bay \d+ from STS01 to STS02$/)
      expect(get('step').attributes('role')).toBe('status')
      expect(get('left').text()).toContain('about 1 min')
      // fewer runs or not, never back
      await tell({ type: 'progress', progress: { run: 2, of: 3, work: 4, share: 0.4, step: { kind: 'transfer' } } })
      expect(get('share').text()).toBe('50% done')
      expect((w.get('progress').element as HTMLProgressElement).value).toBe(0.5)
      // the worker dies
      last().onerror!({ message: 'out of memory' } as ErrorEvent)
      await nextTick()
      expect(get('refusal').text()).toContain('out of memory')
      expect(has('progress')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops, and what was on its way changes nothing', async () => {
    onScreen(four, 1000)
    useStudyStore().show({ kind: 'cranes', vesselId: 'V001' })
    await nextTick()
    await start()
    const old = last()
    await get('stop').trigger('click')
    expect(old.stopped).toBe(true)
    await work(old)
    expect(useStudyStore().result).toBeNull()
    expect(has('start')).toBe(true)
  })

  it('Esc closes it and stops the work', async () => {
    onScreen(four, 1000)
    useStudyStore().show({ kind: 'cranes', vesselId: 'V001' })
    await nextTick()
    await start()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(has('title')).toBe(false)
    expect(w.find('[data-testid=tt-study]').exists()).toBe(false)
    expect(last().stopped).toBe(true)
  })
})

describe('the outage study', () => {
  const conflict = fixtures['asc-2asc-block-conflict']
  const show = async (scenario = conflict, atS = 1200): Promise<void> => {
    onScreen(scenario, atS)
    useStudyStore().show({ kind: 'outage', ascId: 'B01-ASC1' })
    await nextTick()
  }

  it('asks for the time on screen, and shows the three runs', async () => {
    await show()
    await get('minutes').setValue('20')
    await get('follow').setValue('0.5')
    await start()
    expect(last().request).toMatchObject({ kind: 'outage', input: { at: 1200, durationS: 1200, horizonS: 4200, ascId: 'B01-ASC1' } })
    await work()
    expect(w.findAll('[data-testid=tt-study-queue-chart] path')).toHaveLength(3)
    expect(get('row-excessJobMinutes').findAll('td')[0].text()).toBe('0')
    expect(get('recovery').text()).toMatch(/after the repair|before the end/)
    expect(w.findAll('[data-testid=tt-study-block] option').map((o) => o.text())).toEqual(['all blocks', 'B01'])
    await get('block').setValue('B01')
    expect(w.text()).not.toContain('study.')
  })

  it('takes no impossible time', async () => {
    await show()
    for (const bad of ['0', '', 'x', '-5']) {
      await get('minutes').setValue(bad)
      expect(has('problem')).toBe(true)
      expect(get('start').attributes('disabled')).toBeDefined()
    }
  })

  it('says at once that random trucks cannot be compared', async () => {
    await show(fixtures['landside-morning-peak'])
    expect(has('random-trucks')).toBe(true)
    expect(has('start')).toBe(false)
  })

  it('gives the reason when the run cannot be made', async () => {
    await show(conflict, 4800)
    await start()
    await work()
    expect(get('refusal').attributes('data-code')).toBe('not-reached')
    last().onerror?.({ message: 'late' } as ErrorEvent)
    expect(useStudyStore().refusal?.code).toBe('not-reached')
  })
})

describe('the forecast study', () => {
  const pick = async (text: string): Promise<void> => {
    const input = get('file')
    Object.defineProperty(input.element, 'files', { value: [new File([text], 'shifts.json')], configurable: true })
    await input.trigger('change')
  }
  const show = async (): Promise<void> => {
    onScreen(fixtures['two-vessels-compete-for-berth'], 0)
    useStudyStore().show({ kind: 'forecast' })
    await nextTick()
  }

  it('made-up days: judged against the simulator, and no range from a few days', async () => {
    await show()
    for (const [g, n] of [['fit', '1'], ['calibration', '2'], ['test', '1']]) await get(`days-${g}`).setValue(n)
    expect(get('plan').text()).toMatch(/4 full runs.*no range/)
    await start()
    const answers = await work()
    expect(answers.filter((a) => a.type === 'progress').length).toBeGreaterThan(3)
    // the next estimate knows this computer
    expect(localStorage.getItem('terminal-twin.study-pace')).toContain(fixtures['two-vessels-compete-for-berth'].name)
    expect(get('basis').text()).toContain('this simulator')
    expect(has('no-range')).toBe(true)
    expect(w.findAll('[data-testid=tt-study-score]').length).toBeGreaterThan(1)
  })

  it('stopped halfway: judges the days it has, and says how many', async () => {
    await show()
    for (const [g, n] of [['fit', '1'], ['calibration', '1'], ['test', '3']]) await get(`days-${g}`).setValue(n)
    await start()
    const all: StudyAnswer[] = []
    answerStudyRequest(last().request!, (a) => all.push(structuredClone(a)))
    const days = all.filter((a) => a.type === 'days')
    await tell(days[0])
    expect(get('stop').text()).toBe('Stop')
    await tell(days[2])
    expect(get('stop').text()).toContain('judge the days so far')
    await get('stop').trigger('click')
    expect(last().stopped).toBe(true)
    expect(get('partial').text()).toContain('3 of 5 days')
    // a mark for every judged ship, and the same in words
    const report = (useStudyStore().result as { result: { report: { rows: { checkpoint: string }[] } } }).result.report
    const row = w.findAll('[data-testid=tt-study-error-row]')[0]
    const ships = report.rows.filter((r) => r.checkpoint === 'initial').length
    expect(row.findAll('.track .mark')).toHaveLength(ships)
    expect(row.get('[role=img]').attributes('aria-label')).toContain(`${ships} ships, middle`)
    expect(w.text()).not.toContain('study.')
  })

  it('a file: says it is made up, and has the same figures as the command line', async () => {
    await show()
    await pick(JSON.stringify(exampleShiftFile()))
    expect(has('days-fit')).toBe(false)
    expect(get('plan').text()).toContain('makes no runs')
    expect(has('eta')).toBe(false)
    await start()
    await work()
    expect(get('forecast').attributes('data-basis')).toBe('synthetic')
    expect(w.findAll('[data-testid=tt-study-score]')).toHaveLength(4)
    expect(w.text()).not.toContain('study.')
  })

  it('a file with mistakes: each one with its place', async () => {
    await show()
    const f = exampleShiftFile()
    f.shifts[0].inventory.boxes[0].slot = 'B99:01-1-1'
    await pick(JSON.stringify(f))
    await start()
    await work()
    expect(get('refusal').text()).toContain('shifts[0].inventory.boxes[0].slot')
    await pick('no json')
    expect(has('refusal')).toBe(false)
    await start()
    await work()
    expect(get('refusal').attributes('data-code')).toBe('no-json')
  })
})

describe('the result of a crane study', () => {
  const four = { ...fixtures['crane-split-4sts'], seed: 2 }
  const shown = (change: (s: CraneStudy) => void) => {
    const study = structuredClone(ran)
    change(study)
    return mount(CraneStudyResult, { props: { study, scenario: four }, global: { plugins: [createPinia()] } })
  }
  const ran = runCraneStudy({ scenario: four, seed: 2, vesselId: 'V001' })
  const finding = (r: ReturnType<typeof shown>) => r.get('[data-testid=tt-study-finding]').text()

  it('names the closest when none gets the ship done sooner', () => {
    const r = shown((s) => s.arms.forEach((a, i) => (a.comparison = { verdict: 'no-gain', gainS: -600 * (i + 1), departures: [] })))
    expect(finding(r)).toMatch(/^None of these gets the ship done sooner.*10 min later/)
  })
  it('a gain that costs another ship names both', () => {
    const r = shown((s) => s.arms.forEach((a, i) => (a.comparison = i === 0 ? { verdict: 'trade-off', gainS: 6000, departures: [{ vesselId: 'V001', laterS: 900 }] } : { verdict: 'no-gain', gainS: -60, departures: [] })))
    expect(finding(r)).toMatch(/done 1 h 40 min earlier, but .* leaves 15 min later\.$/)
  })
  it('a run that cannot be judged is no answer, and a ship that never left is not on time', () => {
    const r = shown((s) => {
      for (const a of s.arms) {
        a.comparison = { verdict: 'incomplete', gainS: null, departures: [] }
        a.finishS = null
        a.calls = a.calls.map((c) => ({ ...c, departedAtS: null }))
      }
    })
    expect(finding(r)).toMatch(/^No answer/)
    expect(r.findAll('button[data-testid=tt-study-bar]').every((b) => b.attributes('data-sign') === '0' && b.text().includes('cannot be judged'))).toBe(true)
    expect(r.get('[data-testid=tt-study-ships]').text()).toContain('not known')
    expect(r.get('[data-testid=tt-study-ships]').text()).not.toContain('same time')
  })
})
