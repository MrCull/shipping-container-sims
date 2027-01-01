// @vitest-environment happy-dom
/**
 * Component test: what the top bar, the view bar and the inspector offer depends on the scenario and on the event looked
 * at (#643, #644, #645, #650). Mounted with the real store over the engine host in-process.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { defineComponent, h } from 'vue'
import type { EngineEvent } from '../../engine'
import type { EngineResponse } from '../../modules/engineClient'
import type { ScenarioChoice } from '../../store/twinStore'
import { createEngineHost } from '../../worker/engineHost'
import type { Delta, EngineInfo, EventSummary, WorkerRequest } from '../../worker/protocol'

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
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')
const { default: TopBar } = await import('../../components/TopBar.vue')
const { default: OverlayToggles } = await import('../../components/OverlayToggles.vue')
const { default: InspectorPanel } = await import('../../components/debug/InspectorPanel.vue')

const TRACER = 'tracer-1sts-10-boxes'
const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    return () => h('div', [h(TopBar), h(OverlayToggles), h(InspectorPanel)])
  },
})
let pinia: Pinia
let w: VueWrapper

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  w = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
})
afterEach(() => {
  w.unmount()
  useTwinStore().dispose()
  vi.unstubAllGlobals()
})

async function start(name: string, more: Partial<ScenarioChoice> = {}): Promise<void> {
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name, ...more }, { autoplay: false })
  await flushPromises()
}
const has = (id: string) => w.find(`[data-testid=${id}]`).exists()
const text = (id: string) => w.get(`[data-testid=${id}]`).text()
const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))

describe('views and trucks (#650)', () => {
  const shown = () => ['quay', 'yard', 'gate', 'trains', 'overview'].filter((v) => has(`tt-view-${v}`))

  it('offers only what the scenario has, before the first truck too, and follows a switch of scenario', async () => {
    await start(TRACER)
    expect([shown(), has('tt-follow-next-truck')]).toEqual([['quay', 'overview'], false])
    await start('truck-gate-queue')
    expect([shown(), has('tt-follow-next-truck')]).toEqual([['quay', 'yard', 'gate', 'overview'], true])
    await start('rehandle-random-yard')
    expect([shown(), has('tt-follow-next-truck')]).toEqual([['quay', 'yard', 'overview'], false])
  })

  it('a follow that still waits for a truck is dropped with its scenario, and N does not arm one without trucks', async () => {
    const store = useTwinStore()
    await start('truck-gate-queue')
    key('n')
    expect(store.followNextPending).toBe(true)
    await start(TRACER)
    expect(store.followNextPending).toBe(false)
    key('n')
    expect([store.followNextPending, store.following]).toEqual([false, false])
    expect(store.toast!.text).toContain('no trucks to follow')
  })
})

describe('Run to an event (#643)', () => {
  const offered = () => w.findAll('.run-to-pop [data-testid^=tt-run-to-]').map((b) => b.attributes('data-testid')!.slice(10)).filter((id) => id !== 'input')

  it('offers what can happen, and stops paused with the event in the inspector', async () => {
    const store = useTwinStore()
    await start(TRACER)
    store.setRunToOpen(true)
    await flushPromises()
    expect(offered()).toEqual(['departure'])
    await start('rehandle-random-yard')
    store.setRunToOpen(true)
    await flushPromises()
    expect(offered()).toEqual(['departure', 'rehandle'])
    await w.get('[data-testid=tt-run-to-rehandle]').trigger('click')
    await vi.waitFor(() => expect(store.inspectedEvent).not.toBeNull())
    await flushPromises()
    expect(store.paused).toBe(true)
    expect(text('tt-event-heading')).toContain('RehandleRequired')
    expect(store.breakpoints).toEqual([])
  })

  it('says so when the run ended first, or a breakpoint came first', async () => {
    const store = useTwinStore()
    await start('rehandle-random-yard')
    await store.runToNextEvent('train')
    expect(store.toast!.text).toBe('Not reached: Next train arrival. The run stopped first.')
    expect(store.runEnded).toBe(true)
    await start('rehandle-random-yard')
    await store.addBreakpoint('eventType', 'AscJobAssigned')
    await store.runToNextEvent('rehandle')
    expect(store.toast!.text).toContain('One of your breakpoints came first')
    await vi.waitFor(() => expect(store.inspectedEvent?.chain[0].type).toBe('AscJobAssigned'))
  })
})

describe('a decision in the inspector', () => {
  /** Runs to the end and opens the first event that fits. */
  async function inspect(fits: (e: EngineEvent) => boolean): Promise<EngineEvent> {
    const store = useTwinStore()
    const c = store.controller()!
    await c.runUntil()
    store.sync()
    for (const e of await c.query<EventSummary[]>('eventLog')) {
      if (!e.type.startsWith('Decision') && e.type !== 'StsPicked') continue
      const [full] = await c.passthrough<EngineEvent[]>({ op: 'why', eventId: e.id })
      if (!fits(full)) continue
      await open(e.id)
      return full
    }
    throw new Error('no such event')
  }
  async function open(id: number): Promise<void> {
    await useTwinStore().inspectEvent(id)
    await flushPromises()
  }

  it('copies as JSON; the box for a refused copy goes with the event (#644)', async () => {
    await start(TRACER)
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const decision = await inspect((e) => e.type === 'DecisionResolved')
    expect(writeText).not.toHaveBeenCalled()
    await w.get('[data-testid=tt-decision-copy]').trigger('click')
    await flushPromises()
    expect(JSON.parse(writeText.mock.calls[0]![0])).toMatchObject({ t: decision.t, outcome: 'ok' })
    expect(text('tt-decision-copy-said')).toBe('Copied')

    writeText.mockRejectedValueOnce(new Error('refused'))
    await w.get('[data-testid=tt-decision-copy]').trigger('click')
    await flushPromises()
    expect(w.get<HTMLTextAreaElement>('[data-testid=tt-decision-copy-text]').element.value).toBe(writeText.mock.calls[0]![0])
    const other = await inspect((e) => e.type === 'DecisionResolved' && e.id !== decision.id)
    expect(other.id).not.toBe(decision.id)
    expect(has('tt-decision-copy-text')).toBe(false)
    await inspect((e) => e.type === 'StsPicked')
    expect(has('tt-decision-copy')).toBe(false)
  })

  it('a yard decision shows how many places were legal and which was taken (#645)', async () => {
    await start('rehandle-random-yard')
    const isYard = (e: EngineEvent) => (e.type === 'DecisionRequested' || e.type === 'DecisionResolved') && e.payload.decisionPoint === 'yardAllocation'
    await inspect((e) => e.type === 'DecisionResolved' && isYard(e))
    expect(Number(text('tt-yard-positions').replace(/\D/g, ''))).toBeGreaterThan(0)
    expect(text('tt-yard-chosen')).not.toBe('')
    await inspect((e) => e.type === 'DecisionRequested' && isYard(e))
    expect([has('tt-yard-positions'), has('tt-yard-chosen')]).toEqual([true, false])
    await inspect((e) => e.type === 'DecisionResolved' && !isYard(e))
    expect(has('tt-yard-positions')).toBe(false)
  })
})
