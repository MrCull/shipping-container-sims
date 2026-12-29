/** The crane plan of the bay viewer's vessel at the display time, and what each of its cranes did: shared by the viewer's views. */
import { computed } from 'vue'
import { buildCranePlanModel } from '../modules/cranePlanView'
import { useTwinStore } from '../store/twinStore'

export function useCranePlanModel() {
  const store = useTwinStore()
  /** Null until the vessel has a crane plan. */
  const model = computed(() => {
    const data = store.cranePlanData
    const size = store.config?.vessels.find((v) => v.id === store.bayViewerVesselId)?.sizeClass
    if (!data || !size) return null
    try {
      return buildCranePlanModel(data, size, store.displayTime)
    } catch {
      return null
    }
  })
  const works = computed(() => new Map(store.craneWorkData.map((w) => [w.stsId, w])))

  const at = (s: number): { day: string; time: string } => store.fmt.shortClock(store.choice.startDateTime, s)
  /** The time of day, with the weekday when it is not today's. */
  function clockText(s: number): string {
    const c = at(s)
    return c.day === at(model.value?.nowS ?? 0).day ? c.time : `${c.day} ${c.time}`
  }
  return { model, works, at, clockText }
}
