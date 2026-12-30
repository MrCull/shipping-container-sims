/**
 * The Dashboard, which is the info window (#514, #518): which page it shows, the pages before it, and the data of the page on show. Kept apart from
 * `twinStore.ts`, which only tells it when the run changes.
 *
 * The bay viewer and the truck bookings are steps of the same history (#519): with one of them last, the Dashboard is
 * hidden, that window is open and offers Back. They live in `twinStore.ts`, which opens them without any history.
 */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, watch } from 'vue'
import { infoPageDef, targetExists } from '../components/info/pages'
import { isPanel, samePage, type InfoPage, type InfoPanel, type InfoTarget } from '../modules/infoPages'
import type { QueryKind } from '../worker/protocol'
import { useTwinStore } from './twinStore'

export const useInfoStore = defineStore('terminal-twin-info', () => {
  const twin = useTwinStore()
  /** The pages and windows opened one from the other, the one on show last. Empty = closed. */
  const history = ref<InfoTarget[]>([])
  const last = computed<InfoTarget | null>(() => history.value[history.value.length - 1] ?? null)
  /** The page on show; null when the Dashboard is closed, or left for another window. */
  const page = computed<InfoPage | null>(() => (last.value && !isPanel(last.value) ? last.value : null))
  const def = computed(() => (page.value && twin.config ? infoPageDef(page.value, twin.config) : null))
  const canGoBack = computed(() => history.value.length > 1)
  /** The answer to the page's query, at the time the 3D view shows; pages with the same query share it. */
  const data = shallowRef<{ query: QueryKind; value: unknown } | null>(null)
  let busy = false
  let readAt = ''

  /** The window that was opened from a page, and that page's title, for its Back button. */
  const panelBack = computed(() => {
    const from = history.value[history.value.length - 2]
    if (!last.value || !isPanel(last.value) || !from || isPanel(from) || !twin.config) return null
    return { panel: last.value.panel, title: infoPageDef(from, twin.config)?.title ?? '' }
  })

  /**
   * Show a page or a window. What does not exist in this scenario is ignored. `from` names the window the link is in, so
   * that Back returns to it as it is now; a page opened from elsewhere over a window starts a new history.
   */
  function open(next: InfoTarget, from?: InfoPanel['panel']): void {
    if (!twin.config || !targetExists(next, twin.config)) return
    if (page.value && !isPanel(next) && samePage(page.value, next)) return
    const before = from ? leave(from) : page.value ? history.value : []
    history.value = [...before, next]
    arrive()
  }

  /** The history up to a window that is left through one of its links, with how it stands now. */
  function leave(panel: InfoPanel['panel']): InfoTarget[] {
    const { bayViewerVesselId: vesselId, bayViewMode: mode, bayViewerBay: bay, bayPlan: plan, gateView: view, gateFilter: filter } = twin
    if (panel === 'ship' && vesselId === null) return []
    const now: InfoPanel = panel === 'ship' ? { panel, vesselId: vesselId!, mode, bay, plan } : { panel, view, filter: { ...filter } }
    const known = last.value && isPanel(last.value) && last.value.panel === panel
    return [...(known ? history.value.slice(0, -1) : []), now]
  }

  /** Bring up the last step of the history. */
  function arrive(): void {
    if (last.value && isPanel(last.value)) void showPanel(last.value)
    else void refresh()
  }

  /** Open a window as a step says, in place of the other one: they stand on the same spot. */
  async function showPanel(step: InfoPanel): Promise<void> {
    if (step.panel === 'gate') {
      twin.closeBayViewer()
      twin.setGateView(step.view)
      if (step.filter) twin.gateFilter = { ...step.filter }
      return twin.openGatehouse()
    }
    twin.closeGatehouse()
    if (step.plan) twin.setBayPlan(step.plan)
    twin.setBayViewMode(step.mode)
    await twin.openBayViewer(step.vesselId)
    if (step.bay !== undefined && twin.bayViewerVesselId === step.vesselId) twin.setBayViewerBay(step.bay)
  }

  /** The Dashboard button and `B`: open it on its front page, or close it wherever it is. */
  function toggle(): void {
    if (page.value) close()
    else open({ page: 'overview' })
  }

  function back(): void {
    const left = last.value
    if (!left || !canGoBack.value) return
    history.value = history.value.slice(0, -1)
    if (isPanel(left)) {
      if (left.panel === 'ship') twin.closeBayViewer()
      else twin.closeGatehouse()
    }
    arrive()
  }

  function close(): void {
    history.value = []
    data.value = null
    readAt = ''
  }

  /** Re-read the page's data (the window calls this once a second). Asks nothing while closed or when time stands still. */
  async function refresh(): Promise<void> {
    const c = twin.controller()
    const query = def.value?.query
    if (!query || !c?.info || c.busy || busy) return
    const now = c.displayTime
    const key = `${query}|${now}|${c.info.eventsTotal}`
    if (key === readAt) return
    busy = true
    try {
      const value = await c.query(query, undefined, now)
      if (def.value?.query === query) {
        data.value = { query, value: markRaw(value as object) }
        readAt = key
      }
    } catch {
      // the scenario was replaced meanwhile: the next refresh shows the new state
    } finally {
      busy = false
      // another page was opened meanwhile
      if (def.value?.query && def.value.query !== query) void refresh()
    }
  }

  /** Close the window and fly to a machine in the 3D view. */
  function showIn3D(id: string): void {
    close()
    twin.select(id)
    twin.view()?.cameraTo(id)
  }

  /** A window closed by itself (its X, Esc) ends the way back through it. */
  function panelClosed(panel: InfoPanel['panel']): void {
    if (last.value && isPanel(last.value) && last.value.panel === panel) close()
  }
  watch(() => twin.bayViewerVesselId === null, (closed) => closed && panelClosed('ship'), { flush: 'sync' })
  watch(() => !twin.gatehouseOpen, (closed) => closed && panelClosed('gate'), { flush: 'sync' })

  // Reset, a new run and New scenario close the window at once: its machines may not exist in the next run
  watch(() => [twin.runCount, twin.phase], close, { flush: 'sync' })

  // The run is over: the final report shows itself, once
  watch(
    () => twin.finalReport,
    (report, before) => {
      if (report && !before) open({ page: 'report' })
    },
    { flush: 'sync' },
  )

  return { page, def, canGoBack, panelBack, data, open, toggle, back, close, refresh, showIn3D }
})
