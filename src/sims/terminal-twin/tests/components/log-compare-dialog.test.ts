// @vitest-environment happy-dom
/** Component test (#660): two event-log files from the start screen to what differs, with a stand-in for the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick } from 'vue'
import { createSimulation, eventLogJson } from '../../engine'
import { MAX_LOG_BYTES } from '../../modules/eventLogFile'
import type { LogWorker } from '../../modules/logCompareWorker'
import { fixtures } from '../../scenario/fixtures'
import { answerLogRequest, type LogAnswer, type LogRequest } from '../../worker/logCompare'

interface Stub extends LogWorker {
  request: LogRequest | null
  stopped: boolean
}
const made = vi.hoisted(() => ({ workers: [] as unknown[] }))
vi.mock('../../modules/logCompareWorker', () => ({
  createLogWorker: (): Stub => {
    const stub: Stub = { request: null, stopped: false, onmessage: null, onerror: null, postMessage: (r) => void (stub.request = r), terminate: () => void (stub.stopped = true) }
    made.workers.push(stub)
    return stub
  },
}))

const { default: LogCompareDialog } = await import('../../components/modals/LogCompareDialog.vue')
const { default: SetupDialog } = await import('../../components/modals/SetupDialog.vue')
const { useLogCompareStore } = await import('../../store/logCompareStore')
const { useTwinStore } = await import('../../store/twinStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')

const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    const c = useLogCompareStore()
    return () => h('div', [h(SetupDialog), c.open ? h(LogCompareDialog) : null])
  },
})

const log = (strategy: string): string => {
  const config = structuredClone(fixtures['shc-paired-dual-cycle'])
  config.decisions!.points!.shcDispatch = { strategy }
  const sim = createSimulation(config, {}, { asyncMode: 'pause' })
  sim.runUntil({ time: 600 })
  return eventLogJson(sim)
}
const LOG = log('nearest-job')

let w: VueWrapper
const workers = () => made.workers as Stub[]
const last = () => workers()[workers().length - 1]
const get = (id: string) => w.get(`[data-testid=tt-logs-${id}]`)
const has = (id: string) => w.find(`[data-testid=tt-logs-${id}]`).exists()

async function pick(side: 'a' | 'b', text: string): Promise<void> {
  const input = get(`file-${side}`)
  Object.defineProperty(input.element, 'files', { value: [new File([text], `${side}.json`)], configurable: true })
  await input.trigger('change')
}
/** Presses Compare and lets the worker do its work. */
async function compare(a: string, b: string): Promise<void> {
  await pick('a', a)
  await pick('b', b)
  await w.get('[data-testid=tt-logs] form').trigger('submit')
  await answer(await answerLogRequest(last().request!))
}
async function answer(data: LogAnswer, worker = last()): Promise<void> {
  worker.onmessage!({ data } as MessageEvent<LogAnswer>)
  await nextTick()
}

beforeEach(async () => {
  localStorage.clear()
  made.workers = []
  const pinia = createPinia()
  setActivePinia(pinia)
  w = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
  useTwinStore().setDisplay({ locale: 'en-GB', units: 'metric' })
  await w.get('[data-testid=tt-home-log-compare]').trigger('click')
})
afterEach(() => w.unmount())

describe('log compare dialog', () => {
  it('needs two files, and shows the first different choice with both answers', async () => {
    expect(get('start').attributes('disabled')).toBeDefined()
    const events = JSON.parse(LOG)
    const d = events.filter((e: { type: string; payload: { decisionPoint?: string } }) => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'wtpPadSelection')[1]
    const pad = d.payload.reply.wtpPadId
    d.payload.reply.wtpPadId = '<b>P9</b>'
    await compare(LOG, JSON.stringify(events))
    expect(get('finding').attributes('data-kind')).toBe('different')
    expect(get('finding').text()).toContain(`Pad ${pad}`)
    // what is in a file is text, never markup
    expect(get('finding').text()).toContain('Pad <b>P9</b>')
    expect(get('result').text()).toContain('payload.reply.wtpPadId')
    expect(get('result').text()).toContain('shc-paired-dual-cycle, seed 48')
    expect(last().stopped).toBe(true)
  })

  it('says where two runs stop being comparable, and where choices agree but names differ', async () => {
    await compare(LOG, log('chained-nearest'))
    expect(get('finding').attributes('data-kind')).toBe('boundary')
    expect(get('edge').findAll('tbody tr')).toHaveLength(2)
    await compare(LOG, LOG.split('strategy:nearest-job').join('strategy:other'))
    expect(get('finding').attributes('data-kind')).toBe('same')
    expect(get('asides').text()).toContain('name of the strategy')
    await compare(LOG, LOG)
    expect(get('raw').text()).toContain('the same, event by event')
    expect(has('asides')).toBe(false)
    await compare(LOG, JSON.stringify(JSON.parse(LOG).slice(0, 50)))
    expect(get('raw').text()).toContain('Log B has no more events')
    await compare(LOG, JSON.stringify(JSON.parse(LOG).map((e: object) => Object.fromEntries(Object.entries(e).reverse()))))
    expect(get('raw').text()).toContain('Only the order')
  })

  it('names the file and the event that is wrong, and a new file takes that away', async () => {
    await compare(LOG, '[{"id":1}]')
    expect(get('refusal').text()).toBe('Log B, event 1: seq is missing or not valid.')
    expect(has('result')).toBe(false)
    await pick('b', LOG)
    expect(has('refusal')).toBe(false)
    await compare(LOG, LOG)
    expect(get('finding').attributes('data-kind')).toBe('same')
    await pick('a', LOG)
    expect(has('result')).toBe(false)
  })

  it('never hands over a file that is too large', async () => {
    await pick('a', LOG)
    const input = get('file-b')
    Object.defineProperty(input.element, 'files', { value: [{ name: 'b.json', size: MAX_LOG_BYTES + 1 }], configurable: true })
    await input.trigger('change')
    await w.get('[data-testid=tt-logs] form').trigger('submit')
    expect(get('refusal').text()).toContain('Log B is larger than 10 MiB')
    expect(workers()).toHaveLength(0)
  })

  it('can be stopped, drops the late answer and starts again; a worker that breaks down is a message', async () => {
    await pick('a', LOG)
    await pick('b', LOG)
    await w.get('[data-testid=tt-logs] form').trigger('submit')
    const first = last()
    await get('stop').trigger('click')
    expect(first.stopped).toBe(true)
    await answer(await answerLogRequest(first.request!), first)
    expect(has('result')).toBe(false)
    await w.get('[data-testid=tt-logs] form').trigger('submit')
    last().onerror!({ message: 'out of memory' } as ErrorEvent)
    await nextTick()
    expect(get('refusal').text()).toContain('out of memory')
    await compare(LOG, LOG)
    expect(get('finding').attributes('data-kind')).toBe('same')
  })

  it('leaves the run and the settings alone, and forgets the files when it closes', async () => {
    const twin = useTwinStore()
    const before = JSON.stringify(twin.choice)
    await compare(LOG, LOG)
    get('file-a').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(has('result')).toBe(false)
    expect(JSON.stringify(twin.choice)).toBe(before)
    expect(twin.hasScenario).toBe(false)
    await w.get('[data-testid=tt-home-log-compare]').trigger('click')
    expect(has('result')).toBe(false)
    expect(get('start').attributes('disabled')).toBeDefined()
  })
})
