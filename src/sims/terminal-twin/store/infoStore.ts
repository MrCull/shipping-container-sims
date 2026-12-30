/**
 * The Dashboard, which is the info window (#514, #518): which page it shows, the pages before it, and the data of the page on show. Kept apart from
 * `twinStore.ts`, which only tells it when the run changes.
 */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, watch } from 'vue'
import { infoPageDef } from '../components/info/pages'
import { samePage, type InfoPage } from '../modules/infoPages'
import type { BayPlan, BayViewMode } from '../modules/bayView'
import type { QueryKind } from '../worker/protocol'
import { useTwinStore } from './twinStore'

export const useInfoStore = defineStore('terminal-twin-info', () => {
  const twin = useTwinStore()
  /** The pages opened since the window opened, the one on show last. Empty = closed. */
  const history = ref<InfoPage[]>([])
  const page = computed<InfoPage | null>(() => history.value[history.value.length - 1] ?? null)
  const def = computed(() => (page.value && twin.config ? infoPageDef(page.value, twin.config) : null))
  const canGoBack = computed(() => history.value.length > 1)
  /** The answer to the page's query, at the time the 3D view shows; pages with the same query share it. */
  const data = shallowRef<{ query: QueryKind; value: unknown } | null>(null)
  let busy = false
  let readAt = ''

  /** Show a page, opening the window on it if it is closed. A page nobody has built is ignored. */
  function open(next: InfoPage): void {
    if (!twin.config || !infoPageDef(next, twin.config)) return
    if (page.value && samePage(page.value, next)) return
    history.value = [...history.value, next]
    void refresh()
  }

  /** The Dashboard button and `B`: open it on its front page, or close it wherever it is. */
  function toggle(): void {
    if (page.value) close()
    else open({ page: 'overview' })
  }

  function back(): void {
    if (!canGoBack.value) return
    history.value = history.value.slice(0, -1)
    void refresh()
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

  /** Close the window and open the bay viewer on a bay, in one of its modes. */
  async function showBay(vesselId: string, bay: number, mode: BayViewMode, plan: BayPlan | null): Promise<void> {
    close()
    if (plan) twin.setBayPlan(plan)
    twin.setBayViewMode(mode)
    await twin.openBayViewer(vesselId)
    twin.setBayViewerBay(bay)
  }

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

  return { page, def, canGoBack, data, open, toggle, back, close, refresh, showIn3D, showBay }
})
