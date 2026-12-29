/** Follow a crane in the bay viewer: the bay on show is the one it works, as it moves along the ship, until another bay or vessel is picked. */
import { computed, ref, watch, type ComputedRef } from 'vue'
import type { BayView } from '../modules/bayView'
import { useTwinStore } from '../store/twinStore'

export function useFollowCrane(view: ComputedRef<BayView | null>) {
  const store = useTwinStore()
  /** The crane of the bay's packages, named once over the list when it is the same for all of them. */
  const bayCrane = computed(() => {
    const ids = new Set(view.value?.packages.map((p) => p.stsId))
    return ids.size === 1 ? [...ids][0] : null
  })

  const followed = ref<string | null>(null)
  const followable = computed(() => followed.value ?? bayCrane.value)
  const bayOf = (sts: string): number | undefined => view.value?.strip.find((e) => e.cranes.includes(sts))?.bay
  watch([followed, () => (followed.value === null ? undefined : bayOf(followed.value))], ([sts, bay]) => {
    if (sts !== null && bay !== undefined) store.setBayViewerBay(bay)
  })
  watch(
    () => store.bayViewerBay,
    (bay) => {
      const at = followed.value === null ? undefined : bayOf(followed.value)
      if (at !== undefined && at !== bay) followed.value = null
    },
  )
  watch(
    () => store.bayViewerVesselId,
    () => (followed.value = null),
  )

  /** The Follow button: follow the crane it names, or stop. */
  const toggleFollow = (): void => {
    followed.value = followed.value === null ? followable.value : null
  }
  return { bayCrane, followed, followable, toggleFollow }
}
