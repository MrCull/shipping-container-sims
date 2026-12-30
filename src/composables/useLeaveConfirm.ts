import { onUnmounted, ref } from 'vue'
import type { LeaveGuard } from '@/types/sim'

/**
 * "Are you sure?" before a game in progress is left. `confirmLeave` answers at once when nothing would be lost, else it
 * holds the game, opens the dialog (`asking`) and answers with the player's choice (`answer`).
 */
export function useLeaveConfirm(guard: () => LeaveGuard | undefined) {
  const asking = ref(false)
  const warning = ref<string>()
  let settle: ((leave: boolean) => void) | null = null
  let release: (() => void) | null = null

  function confirmLeave(): boolean | Promise<boolean> {
    const current = guard()
    if (!current?.inProgress()) return true
    // Asked again while open (the browser's back button): the newest request gets the answer.
    settle?.(false)
    release ??= current.hold()
    warning.value = current.warning
    asking.value = true
    return new Promise((resolve) => {
      settle = resolve
    })
  }

  function answer(leave: boolean): void {
    asking.value = false
    release?.()
    release = null
    settle?.(leave)
    settle = null
  }

  onUnmounted(() => answer(false))

  return { asking, warning, confirmLeave, answer }
}
