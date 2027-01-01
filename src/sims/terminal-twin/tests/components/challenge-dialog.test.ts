// @vitest-environment happy-dom
/** Component test (#659): the challenge from the start screen to a score, with a stand-in for the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick } from 'vue'
import type { RunCompletion } from '../../experiment/completion'
import type { ReplicatePlan } from '../../experiment/replicate'
import type { ReplicateHooks } from '../../modules/replicateRunner'
import { CHALLENGE_WORK as work, madeCompletion } from '../madeCompletion'

const job = vi.hoisted(() => ({ plans: [] as unknown[], hooks: null as unknown, cancelled: 0, broken: false }))
vi.mock('../../modules/replicateRunner', () => ({
  runReplicates: (plans: ReplicatePlan[], hooks: ReplicateHooks) => {
    if (job.broken) throw new Error('no worker')
    job.plans.push(...plans)
    job.hooks = hooks
    return { cancel: () => job.cancelled++ }
  },
}))

const { default: ChallengeDialog } = await import('../../components/modals/ChallengeDialog.vue')
const { default: SetupDialog } = await import('../../components/modals/SetupDialog.vue')
const { useChallengeStore } = await import('../../store/challengeStore')
const { useTwinStore } = await import('../../store/twinStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')
const { fixtures } = await import('../../scenario/fixtures')

const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    const c = useChallengeStore()
    return () => h('div', [h(SetupDialog), c.open ? h(ChallengeDialog) : null])
  },
})

let w: VueWrapper
const plans = () => job.plans as ReplicatePlan[]
const lastPlan = () => plans()[plans().length - 1]
const get = (id: string) => w.get(`[data-testid=tt-challenge-${id}]`)
const verdict = () => get('verdict').attributes('data-verdict')

/** Ends the run on its way with this distance and time. */
async function answer(shcEmptyDistanceM: number, finishedAtS: number, over: Partial<RunCompletion> = {}): Promise<void> {
  const completion = madeCompletion({ seed: lastPlan().seed, shcEmptyDistanceM, finishedAtS, trace: `${shcEmptyDistanceM} ${finishedAtS}`, ...over })
  const hooks = job.hooks as ReplicateHooks
  hooks.onResult({ kpis: {}, invariantViolations: 0, firstError: null, wallMs: 1, completion })
  hooks.onDone()
  await nextTick()
}
async function tryIt(pairing: string): Promise<void> {
  await w.get('input[name=challenge-pairing]').setValue(pairing)
  await w.get('[data-testid=tt-challenge] form').trigger('submit')
}

beforeEach(async () => {
  localStorage.clear()
  Object.assign(job, { plans: [], hooks: null, cancelled: 0, broken: false })
  const pinia = createPinia()
  setActivePinia(pinia)
  w = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
  useTwinStore().setDisplay({ locale: 'en-GB', units: 'metric' })
  await w.get('[data-testid=tt-home-challenge]').trigger('click')
})
afterEach(() => w.unmount())

describe('challenge dialog', () => {
  it('shows the target before a try can start, then the score with both differences and the settings', async () => {
    expect(lastPlan().scenario.decisions?.points?.shcDispatch).toEqual({ strategy: 'chained-nearest' })
    expect(w.find('[data-testid=tt-challenge-try]').exists()).toBe(false)
    await answer(1000, 600)
    expect(get('target').text()).toContain('less than 1,000 m')
    expect(get('target').text()).toContain('600 s')
    await tryIt('300')
    expect(lastPlan().scenario.decisions?.points?.shcDispatch).toEqual({ strategy: 'paired-dual-cycle', params: { PAIRING_RADIUS_M: 300 } })
    await answer(990, 612.5, { shcKindSwitches: 9 })
    expect(verdict()).toBe('time')
    expect(get('verdict').text()).toContain('10 m less')
    expect(get('verdict').text()).toContain('12.5 s later')
    expect(get('verdict').text()).toContain('9 in your run, 4 in the baseline')
    await tryIt('220')
    await answer(999.999, 600)
    expect(verdict()).toBe('win')
    expect(get('verdict').text()).toContain('0.001 m less')
    const rows = get('attempts').findAll('tbody tr').map((r) => r.text())
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatch(/paired-dual-cycle, Pairing distance \(m\): 300.*-10 m.*\+12\.5 s/)
    // the reference ran once for all tries of the round
    expect(plans().filter((p) => p.config === 'chained-nearest')).toHaveLength(1)
  })

  it('shows a close result in feet too', async () => {
    useTwinStore().setDisplay({ units: 'imperial' })
    await answer(1000, 600)
    await tryIt('300')
    await answer(999.999, 600)
    expect(verdict()).toBe('win')
    expect(get('verdict').text()).toContain('0.003 ft less')
  })

  it('says a draw was the same run only when it was', async () => {
    await answer(1000, 600)
    await tryIt('100')
    await answer(1000, 600)
    expect(verdict()).toBe('draw')
    expect(get('verdict').text()).toContain('exactly the same things')
    await tryIt('101')
    await answer(1000, 600, { trace: 'other' })
    expect(verdict()).toBe('draw')
    expect(get('verdict').text()).not.toContain('exactly the same things')
  })

  it('gives no score without a valid baseline, and lets it run again', async () => {
    await answer(1000, 600, { done: work.slice(1) })
    expect(get('target').text()).toContain('31 of 32')
    expect(get('try').attributes('disabled')).toBeDefined()
    await get('again').trigger('click')
    await answer(1000, 600)
    expect(get('try').attributes('disabled')).toBeUndefined()
  })

  it('does not count a try that leaves work undone', async () => {
    await answer(1000, 600)
    await tryIt('300')
    await answer(1, 1, { done: work.slice(1) })
    expect(verdict()).toBe('invalid')
    await tryIt('300')
    await answer(1, 1, { departed: ['V001'] })
    expect(get('verdict').text()).toContain('32 of 32 planned boxes moved, 1 of 2 ships left')
  })

  it('says why a try could not run, and still gives its command', async () => {
    await answer(1000, 600)
    job.broken = true
    await tryIt('300')
    expect(verdict()).toBe('invalid')
    expect(get('verdict').text()).toContain('no worker')
    expect(get('result').get('details').text()).toContain('PAIRING_RADIUS_M=300')
  })

  it('works out a new target for the second round and keeps the first', async () => {
    await answer(1000, 600)
    await tryIt('300')
    await answer(990, 600)
    await w.get('select[name=challenge-round]').setValue('78')
    expect(lastPlan()).toMatchObject({ seed: 78, config: 'chained-nearest' })
    expect(w.find('[data-testid=tt-challenge-result]').exists()).toBe(false)
    await answer(2000, 700)
    expect(get('target').text()).toContain('2,000 m')
    await w.get('select[name=challenge-round]').setValue('73')
    expect(get('target').text()).toContain('1,000 m')
    expect(verdict()).toBe('win')
    expect(plans()).toHaveLength(3)
  })

  it('refuses a pairing distance that is none', async () => {
    await answer(1000, 600)
    await w.get('input[name=challenge-pairing]').setValue('-1')
    expect(get('try').attributes('disabled')).toBeDefined()
  })

  it('a try that is stopped or closed leaves no trace: not in the tries, the fixture, the settings or the run', async () => {
    const twin = useTwinStore()
    const before = JSON.stringify([twin.choice, fixtures['shc-paired-dual-cycle']])
    await answer(1000, 600)
    await tryIt('300')
    await get('stop').trigger('click')
    expect(job.cancelled).toBe(1)
    expect(w.find('[data-testid=tt-challenge-result]').exists()).toBe(false)
    await tryIt('300')
    w.get('input[name=challenge-pairing]').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(w.find('[data-testid=tt-challenge]').exists()).toBe(false)
    expect(job.cancelled).toBe(2)
    expect(JSON.stringify([twin.choice, fixtures['shc-paired-dual-cycle']])).toBe(before)
    expect(twin.hasScenario).toBe(false)
  })
})
