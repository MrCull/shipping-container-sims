// @vitest-environment happy-dom
/** Component test: the user guide opens from the start screen, shows the whole text and closes again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { defineComponent, h } from 'vue'
import GuideDialog from '../../components/modals/GuideDialog.vue'
import SetupDialog from '../../components/modals/SetupDialog.vue'
import { useTwinShortcuts } from '../../composables/useTwinShortcuts'
import { GUIDE_SECTIONS, type GuideSection } from '../../modules/guideSections'
import { useTwinStore } from '../../store/twinStore'

let pinia: Pinia
let wrapper: VueWrapper

const Host = defineComponent({
  setup() {
    useTwinShortcuts()
    const store = useTwinStore()
    return () => h('div', [h(SetupDialog), store.guideOpen ? h(GuideDialog) : null])
  },
})

beforeEach(async () => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  wrapper = mount(Host, { global: { plugins: [pinia] }, attachTo: document.body })
  await wrapper.get('[data-testid=tt-home-guide]').trigger('click')
})

afterEach(() => wrapper.unmount())

describe('guide dialog', () => {
  it('opens from the start screen with its contents, headings and tables', () => {
    const guide = wrapper.get('[data-testid=tt-guide]')
    const contents = guide.findAll('nav button').map((b) => b.text())
    expect(contents).toContain('Bay viewer and crane plan')
    expect(guide.findAll('h3').map((x) => x.text())).toEqual(contents)
    expect(guide.findAll('table').length).toBeGreaterThan(5)
    expect(guide.text()).toContain('Press B for the Dashboard, which')
    expect(guide.text()).not.toMatch(/\*\*|\]\(/)
  })

  it('goes to a part from the contents and from a link in the text', async () => {
    const seen: string[] = []
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { seen.push(this.id) })
    await wrapper.findAll('[data-testid=tt-guide] nav button').find((b) => b.text() === 'Dashboard')!.trigger('click')
    await wrapper.get('[data-testid=tt-guide-body] a[href="#settings"]').trigger('click')
    expect(seen).toEqual(['guide-dashboard', 'guide-settings'])
    expect((document.activeElement as HTMLElement).dataset.testid).toBe('tt-guide-body') // so the keys scroll the text
    spy.mockRestore()
  })

  it('closes with its button and with Esc, and the start screen stays', async () => {
    await wrapper.get('[data-testid=tt-guide-close]').trigger('click')
    expect(wrapper.find('[data-testid=tt-guide]').exists()).toBe(false)
    await wrapper.get('[data-testid=tt-home-guide]').trigger('click')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid=tt-guide]').exists()).toBe(false)
    expect(wrapper.find('[data-testid=tt-home]').exists()).toBe(true)
  })

  it('opens from Settings at the part about the open settings and gives them back as they were (#651)', async () => {
    await wrapper.get('[data-testid=tt-guide-close]').trigger('click')
    await wrapper.get('[data-testid=tt-home-settings]').trigger('click')
    await wrapper.get('[data-testid=tt-setup-tab-advanced]').trigger('click')
    await wrapper.get('input[name=end-hours]').setValue('5')
    const seen: string[] = []
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { seen.push(this.id) })
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    for (const section of Object.keys(GUIDE_SECTIONS) as GuideSection[]) {
      const link = wrapper.get<HTMLButtonElement>(`[data-testid=tt-guide-link-${section}]`)
      link.element.focus()
      await link.trigger('click')
      expect(seen.pop()).toBe(`guide-${GUIDE_SECTIONS[section]}`)
      expect(wrapper.find(`[data-testid=tt-guide-body] [id="guide-${GUIDE_SECTIONS[section]}"]`).exists()).toBe(true)
      ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-testid=tt-guide]').exists()).toBe(false)
      expect(document.activeElement).toBe(link.element)
      expect(focus.mock.lastCall, 'the settings stay scrolled where they were').toEqual([{ preventScroll: true }])
    }
    spy.mockRestore()
    focus.mockRestore()
    expect(wrapper.get<HTMLInputElement>('input[name=end-hours]').element.value).toBe('5')
    expect(wrapper.get('[data-testid=tt-setup-tab-advanced]').attributes('aria-selected')).toBe('true')
    expect(useTwinStore().hasScenario).toBe(false)
  })

  it('the ordinary Guide button opens it at the top, also after a link to a part', async () => {
    const store = useTwinStore()
    store.setGuideOpen(true, 'vessels')
    store.setGuideOpen(true)
    expect(store.guideSection).toBeNull()
  })
})
