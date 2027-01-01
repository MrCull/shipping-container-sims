// @vitest-environment happy-dom
/** Component test (#653): the comparison of two strategies, from the start screen to its result, with a stand-in for the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick } from 'vue'
import type { ReplicatePlan, ReplicateResult } from '../../experiment/replicate'
import type { ReplicateHooks } from '../../modules/replicateRunner'

const job = vi.hoisted(() => ({ plans: [] as unknown[], hooks: null as unknown, cancelled: 0 }))
vi.mock('../../modules/replicateRunner', () => ({
  runReplicates: (plans: ReplicatePlan[], hooks: ReplicateHooks) => {
    Object.assign(job, { plans, hooks })
    return { cancel: () => job.cancelled++ }
  },
}))

const { default: CompareDialog } = await import('../../components/modals/CompareDialog.vue')
const { default: SetupDialog } = await import('../../components/modals/SetupDialog.vue')
const { useCompareStore } = await import('../../store/compareStore')
const { useTwinStore } = await import('../../store/twinStore')
const { useTwinShortcuts } = await import('../../composables/useTwinShortcuts')

const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    const c = useCompareStore()
    return () => h('div', [h(SetupDialog), c.open ? h(CompareDialog) : null])
  },
})

let w: VueWrapper
const plans = () => job.plans as ReplicatePlan[]
const hooks = () => job.hooks as ReplicateHooks
const get = (id: string) => w.get(`[data-testid=tt-compare-${id}]`)

/** Ends the next runs with these figures: [empty share, moves], null for a run that fails. */
async function answer(from: number, figures: ([number | null, number] | null)[]): Promise<void> {
  figures.forEach((f) => {
    const result: ReplicateResult = { kpis: f ? { shcEmptyTravelRatio: f[0], movesDone: f[1] } : {}, invariantViolations: 0, firstError: null, wallMs: 1, ...(f ? {} : { error: 'boom' }) }
    hooks().onResult(result)
  })
  if (from + figures.length === plans().length) hooks().onDone()
  await nextTick()
}

beforeEach(async () => {
  localStorage.clear()
  job.cancelled = 0
  const pinia = createPinia()
  setActivePinia(pinia)
  w = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
  await w.get('[data-testid=tt-home-compare]').trigger('click')
  await w.get('input[name=compare-seeds]').setValue('1, 2, 3')
})
afterEach(() => w.unmount())

describe('compare dialog', () => {
  it('says how many runs it will take and the numbers of each side, and refuses a question that is none', async () => {
    expect(get('plan').text()).toBe('3 pairs, 6 runs of 1 h each')
    expect(w.get('select[name=compare-challenger]').element.parentElement!.textContent).toContain('Pairing distance (m): 150')
    for (const [field, bad, good] of [['seeds', '1, 1', '1, 2, 3'], ['measured', '0', '1'], ['measured', '0.0001', '1'], ['warm-up', 'x', '0']]) {
      await w.get(`input[name=compare-${field}]`).setValue(bad)
      expect(get('start').attributes('disabled')).toBeDefined()
      expect(get('problem').text()).not.toBe('')
      await w.get(`input[name=compare-${field}]`).setValue(good)
    }
    await w.get('select[name=compare-challenger]').setValue('chained-nearest')
    expect(get('problem').text()).toContain('two different')
  })

  it('shows progress, then the winner with both figures, and leaves the run and the settings alone', async () => {
    const twin = useTwinStore()
    const before = JSON.stringify(twin.choice)
    await w.get('[data-testid=tt-compare] form').trigger('submit')
    expect(plans().map((p) => `${p.seed} ${p.config}`).slice(0, 3)).toEqual(['1 chained-nearest', '1 paired-dual-cycle', '2 chained-nearest'])
    await answer(0, [[0.5, 100], [0.4, 100]])
    expect(get('progress').text()).toBe('2 of 6 runs done')
    expect(w.find('[data-testid=tt-compare-conclusion]').exists()).toBe(false)
    await answer(2, [[0.5, 100], [0.41, 100], [0.5, 100], [0.39, 100]])
    expect(get('conclusion').attributes('data-conclusion')).toBe('better')
    expect(get('measures').text()).toContain('-10')
    expect(get('measures').text()).toContain('Limit held')
    expect(w.get('[data-testid=tt-compare-pairs] [data-seed="2"]').text()).toContain('-9')
    expect(get('result').text()).toContain('paired-dual-cycle: Pairing distance (m): 150')
    expect(JSON.stringify(twin.choice)).toBe(before)
    expect(twin.hasScenario).toBe(false)
  })

  it('names a failed run and a missing figure by seed and strategy', async () => {
    await w.get('[data-testid=tt-compare] form').trigger('submit')
    await answer(0, [[0.5, 100], null, [0.5, 100], [null, 100], [0.5, 100], [0.4, 100]])
    expect(get('conclusion').attributes('data-conclusion')).toBe('short')
    expect(w.get('[data-seed="1"] .note').text()).toBe('paired-dual-cycle: run not valid (boom)')
    expect(w.get('[data-seed="2"] .note').text()).toContain('paired-dual-cycle: no share of empty driving, as no shuttle carrier drove')
  })

  it('stops without a result, and starts again cleanly', async () => {
    await w.get('[data-testid=tt-compare] form').trigger('submit')
    await answer(0, [[0.5, 100], [0.4, 100], [0.5, 100], [0.4, 100]])
    await get('cancel').trigger('click')
    expect(job.cancelled).toBe(1)
    expect(get('conclusion').text()).toBe('Stopped after 4 of 6 runs, so there is no result.')
    expect(w.find('[data-testid=tt-compare-measures]').exists()).toBe(false)
    await w.get('[data-testid=tt-compare] form').trigger('submit')
    expect(get('progress').text()).toBe('0 of 6 runs done')
    await answer(0, [[0.5, 100], [0.4, 100], [0.5, 100], [0.4, 100], [0.5, 100], [0.4, 100]])
    expect(get('conclusion').attributes('data-conclusion')).toBe('better')
  })

  it('goes on behind a closed window', async () => {
    await w.get('[data-testid=tt-compare] form').trigger('submit')
    w.get('input[name=compare-seeds]').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(w.find('[data-testid=tt-compare]').exists()).toBe(false)
    expect(job.cancelled).toBe(0)
    await answer(0, [[0.5, 100], [0.4, 100]])
    await w.get('[data-testid=tt-home-compare]').trigger('click')
    expect(get('progress').text()).toBe('2 of 6 runs done')
  })
})
