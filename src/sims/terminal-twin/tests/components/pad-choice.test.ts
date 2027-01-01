// @vitest-environment happy-dom
/** Component test (#656): why a pad was chosen, and trying another rule, in the Inspector over the engine host in-process. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createSimulation, type EventOf, type WtpPadSelectionRequest } from '../../engine'
import type { EngineResponse } from '../../modules/engineClient'
import { scorePads, startRule } from '../../modules/padChoice'
import { fixtures } from '../../scenario/fixtures'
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
const { default: InspectorPanel } = await import('../../components/debug/InspectorPanel.vue')
const { default: PadChoice } = await import('../../components/debug/PadChoice.vue')

const FIXTURE = 'mixed-discharge-then-load'
const sim = createSimulation(fixtures[FIXTURE], {}, { seed: 1 })
sim.runUntil()
type Answer = EventOf<'DecisionResolved'>
const answers = sim.eventLog().filter((e): e is Answer => e.type === 'DecisionResolved' && e.payload.decisionPoint === 'wtpPadSelection')
const end = answers[1].t + 600

let w: VueWrapper
const pinia = createPinia()
const at = (id: string) => w.find(`[data-testid=tt-pad-${id}]`)
const weight = (name: string) => w.get<HTMLInputElement>(`input[name=pad-${name}]`)

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(pinia)
  const store = useTwinStore()
  await store.startScenario({ ...store.choice, name: FIXTURE, seed: 1 }, { autoplay: false })
  await store.controller()!.runUntil({ time: end })
  store.sync()
  w = mount(InspectorPanel, { global: { plugins: [pinia] } })
})
afterEach(() => w.unmount())

describe('the pad of a recorded decision', () => {
  it('keeps the recorded answer beside the rule being tried, and forgets the trial with the next decision', async () => {
    const store = useTwinStore()
    await store.inspectEvent(answers[0].id)
    await flushPromises()
    const recorded = at('recorded').text()
    // the yard has moved on since: the pads of the request are not those of now
    const captured = answers[0].payload.request as WtpPadSelectionRequest
    const later = answers.filter((a) => a.t <= end).pop()!.payload.request as WtpPadSelectionRequest
    expect(later.blockLoad).not.toEqual(captured.blockLoad)
    expect(at('table').findAll('tbody tr').map((r) => r.attributes('data-pad'))).toEqual(scorePads(captured, startRule(null, undefined)).rows.map((r) => r.id))
    expect(at('trial').exists()).toBe(true)
    expect(recorded).toContain((answers[0].payload.reply as { wtpPadId: string }).wtpPadId)
    expect(at('choice').text()).toContain('not from the yard as it is now')
    await at('rule').setValue('nearest-box')
    expect(w.find('input[name^=pad-]').exists()).toBe(false)
    expect(at('table').text()).toContain('not counted')
    await at('rule').setValue('balanced')
    await weight('BALANCED_FILL_M').setValue('-1')
    expect(at('table').exists()).toBe(false)
    expect(at('choice').text()).toContain('Enter a number from')
    await weight('BALANCED_FILL_M').setValue('10')
    expect(at('takes').text()).toContain('This rule takes')
    expect(at('recorded').text()).toBe(recorded)
    await store.inspectEvent(answers[1].id)
    await flushPromises()
    expect(weight('BALANCED_FILL_M').element.value).toBe('6000')
  })
})

describe('an answer and a rule that differ', () => {
  const req = { ...answers[0].payload.request, x: 0, z: 0, blockLoad: { A: { fill: 0.5, queued: 0 }, B: { fill: 0.48, queued: 0 } }, wtpPads: [100, 150].map((x, i) => ({ id: `PAD-${i}`, blockId: 'AB'[i], x, z: 0, occupiedBy: null, claimedBy: null })) }
  const show = (handler: string, wtpPadId: string | null) => {
    w.unmount()
    w = mount(PadChoice, { props: { request: req as never, resolved: { ...answers[0], payload: { ...answers[0].payload, handler, request: req, reply: { wtpPadId } } } as never }, global: { plugins: [pinia] } })
  }

  it('turns with the weight, and says whether it is the pad of the run', async () => {
    show('strategy:balanced', 'PAD-1')
    expect(at('takes').text()).toBe('This rule takes PAD-1 (the same as in the run)')
    expect(at('table').find('[data-pad=PAD-1]').text()).toContain('3,030')
    await weight('BALANCED_FILL_M').setValue('2000')
    expect(at('takes').text()).toBe('This rule takes PAD-0 (not the one of the run)')
    expect([at('mismatch').exists(), at('trial').exists()]).toEqual([false, true])
    await at('back').trigger('click')
    expect(at('takes').text()).toContain('PAD-1')
  })

  it('tells a wrong, a fallback and an outside answer apart, and what the table cannot explain', () => {
    show('fallback:balanced', 'PAD-0')
    expect(at('recorded').text()).toContain('PAD-0, chosen by the fallback balanced after a failure')
    expect(at('mismatch').text()).toContain('takes PAD-1 for the same request')
    show('strategy:balanced-stack-first', 'PAD-1')
    expect(at('beyond').text()).toContain('two steps')
    show('custom', null)
    expect(at('recorded').text()).toContain('No pad, chosen by a handler from outside')
    expect([at('beyond').exists(), at('mismatch').exists()]).toEqual([false, false])
  })
})
