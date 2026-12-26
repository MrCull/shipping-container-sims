// @vitest-environment happy-dom
/**
 * Component test: the HUD menus (`composables/useHudMenu.ts`), mounted with the real Pinia store and no engine. The top
 * bar shows the quick speeds and lists every speed in its menu; Display holds the settings; the overlay menu counts what
 * is on. One menu is open at a time and a pointer-down outside closes it. Real layout: `browser/terminal-twin-hud.smoke.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import OverlayToggles from '../../components/OverlayToggles.vue'
import TopBar from '../../components/TopBar.vue'
import { QUICK_SPEEDS, SPEEDS } from '../../modules/twinController'
import { useTwinStore } from '../../store/twinStore'

let pinia: Pinia
let mounted: VueWrapper[] = []

function show(component: typeof TopBar | typeof OverlayToggles): VueWrapper {
  const w = mount(component as typeof TopBar, { global: { plugins: [pinia] }, attachTo: document.body })
  mounted.push(w)
  return w
}
const byId = (w: VueWrapper, id: string) => w.find(`[data-testid=${id}]`)

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => {
  for (const w of mounted) w.unmount()
  mounted = []
})

describe('HUD menus', () => {
  it('keeps the quick speeds on the bar and every speed in the menu; a picked one joins the bar', async () => {
    const bar = show(TopBar)
    const onBar = () => bar.findAll('.speeds [data-speed]').map((b) => Number(b.attributes('data-speed')))
    expect(onBar()).toEqual([...QUICK_SPEEDS])
    expect(byId(bar, 'tt-speed-menu-panel').exists()).toBe(false)

    await byId(bar, 'tt-speed-menu').trigger('click')
    const listed = byId(bar, 'tt-speed-menu-panel').findAll('button')
    expect(listed.map((b) => b.text())).toEqual(SPEEDS.map((s) => `×${s}`))

    const store = useTwinStore()
    store.setSpeed = (s) => void (store.speed = s) // no engine to play here
    await listed[SPEEDS.indexOf(120)]!.trigger('click')
    expect(store.speed).toBe(120)
    expect(byId(bar, 'tt-speed-menu-panel').exists()).toBe(false)
    expect(onBar()).toContain(120)
  })

  it('opens one menu at a time and closes it on a pointer-down outside, not inside', async () => {
    const bar = show(TopBar)
    const overlays = show(OverlayToggles)
    await byId(bar, 'tt-display-menu').trigger('click')
    expect(byId(bar, 'tt-daylight-toggle').exists()).toBe(true)
    expect(byId(bar, 'tt-theme-toggle').exists()).toBe(true)
    expect(byId(bar, 'tt-quality-auto').exists()).toBe(true)

    await byId(bar, 'tt-settings').trigger('pointerdown')
    expect(byId(bar, 'tt-settings').exists()).toBe(true)

    await byId(overlays, 'tt-overlays-menu').trigger('click')
    expect(byId(bar, 'tt-settings').exists()).toBe(false)
    expect(byId(overlays, 'tt-overlays-panel').exists()).toBe(true)

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await overlays.vm.$nextTick()
    expect(byId(overlays, 'tt-overlays-panel').exists()).toBe(false)
  })

  it('the overlay button says how many overlays are on while its menu is closed', async () => {
    const overlays = show(OverlayToggles)
    const before = byId(overlays, 'tt-overlays-menu').text()
    expect(before).not.toMatch(/\d/)
    useTwinStore().setOverlays({ laneGraph: true, labels: true })
    await overlays.vm.$nextTick()
    expect(byId(overlays, 'tt-overlays-menu').text()).toContain('2 on')
  })
})
