/**
 * One HUD menu (`hudStore.menu`): its open state, and closing it on a pointer-down outside `root` (its button and panel).
 * Esc closes it through the shared stack (`modules/escape.ts`).
 */
import { computed, onBeforeUnmount, onMounted, type ComputedRef, type Ref } from 'vue'
import { useHudStore, type HudMenu } from '../store/hudStore'

export function useHudMenu(name: HudMenu, root: Ref<HTMLElement | null>): { open: ComputedRef<boolean>; toggle: () => void } {
  const hud = useHudStore()
  const open = computed(() => hud.menu === name)

  // Capture, so a canvas stopping the event still closes the menu.
  function onPointerDown(e: PointerEvent): void {
    if (open.value && root.value && !root.value.contains(e.target as Node)) hud.closeMenu()
  }
  onMounted(() => document.addEventListener('pointerdown', onPointerDown, true))
  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    if (open.value) hud.closeMenu()
  })
  return { open, toggle: () => hud.toggleMenu(name) }
}
