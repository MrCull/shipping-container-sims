/**
 * A panel the user can drag by its header and resize from a corner handle, kept inside its container (#288). A drag moves
 * it and leaves its size to its content; only a resize fixes the size. A double click on the header puts it back where the
 * CSS places it. Position and size are remembered in `localStorage` (a per-viewer convenience: every access is guarded).
 * The pure clamp is exported for tests.
 */
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'

export interface PanelRect {
  left: number
  top: number
  width: number
  height: number
}

/** What is remembered: `sized` once the user has resized the panel (else its width and height are only the last seen). */
export interface FloatingRect extends PanelRect {
  sized: boolean
}

export const MIN_PANEL = { width: 360, height: 240 }

/** This much of the header (px) stays inside the container, so a panel pushed over an edge can always be dragged back. */
const KEEP = { width: 160, height: 56 }

const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), hi)

/**
 * The panel as it may stand inside `bounds`: like a window, it can hang over the sides and the bottom as long as its header
 * can be reached, never over the top. A resized one is at least `MIN_PANEL` and at most as large as the bounds.
 */
export function fitPanel(r: FloatingRect, bounds: { width: number; height: number }): FloatingRect {
  const width = r.sized ? clamp(r.width, Math.min(MIN_PANEL.width, bounds.width), bounds.width) : r.width
  const height = r.sized ? clamp(r.height, Math.min(MIN_PANEL.height, bounds.height), bounds.height) : r.height
  return {
    sized: r.sized,
    width,
    height,
    left: clamp(r.left, Math.min(0, KEEP.width - width), Math.max(0, bounds.width - KEEP.width)),
    top: clamp(r.top, 0, Math.max(0, bounds.height - KEEP.height)),
  }
}

function load(key: string): FloatingRect | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<FloatingRect> | null
    if (raw && [raw.left, raw.top, raw.width, raw.height].every((n) => typeof n === 'number' && Number.isFinite(n))) return { ...(raw as PanelRect), sized: raw.sized === true }
  } catch {
    // no storage, or a damaged value: the default placement applies
  }
  return null
}

function save(key: string, r: FloatingRect): void {
  try {
    localStorage.setItem(key, JSON.stringify(r))
  } catch {
    // private window or blocked storage: the panel just does not remember
  }
}

export function useFloatingPanel(el: Ref<HTMLElement | null>, key: string) {
  const rect = ref<FloatingRect | null>(load(key))
  let drag: { dx: number; dy: number; moved: boolean } | null = null

  const bounds = () => {
    const p = el.value?.offsetParent as HTMLElement | null
    return { width: p?.clientWidth ?? window.innerWidth, height: p?.clientHeight ?? window.innerHeight }
  }
  const current = (): PanelRect => {
    const e = el.value as HTMLElement
    return { left: e.offsetLeft, top: e.offsetTop, width: e.offsetWidth, height: e.offsetHeight }
  }
  const sized = (): boolean => rect.value?.sized ?? false

  function startDrag(e: PointerEvent): void {
    if (!el.value || e.button !== 0 || (e.target as HTMLElement).closest('button, a, select, input')) return
    const c = current()
    drag = { dx: e.clientX - c.left, dy: e.clientY - c.top, moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function moveDrag(e: PointerEvent): void {
    if (!drag || !el.value) return
    drag.moved = true
    rect.value = fitPanel({ ...current(), sized: sized(), left: e.clientX - drag.dx, top: e.clientY - drag.dy }, bounds())
  }
  function endDrag(): void {
    if (drag?.moved && rect.value) save(key, rect.value)
    drag = null
  }

  /** Resize from the corner handle: the size follows the pointer, clamped to the container, and is remembered on release. */
  let grab: { w: number; h: number; x: number; y: number } | null = null
  function startResize(e: PointerEvent): void {
    if (!el.value) return
    const c = current()
    grab = { w: c.width, h: c.height, x: e.clientX, y: e.clientY }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  function moveResize(e: PointerEvent): void {
    if (!grab || !el.value) return
    rect.value = fitPanel({ ...current(), sized: true, width: grab.w + e.clientX - grab.x, height: grab.h + e.clientY - grab.y }, bounds())
  }
  function endResize(): void {
    if (grab && rect.value) save(key, rect.value)
    grab = null
  }

  /** Back to where the CSS places it, at its own size. */
  function reset(): void {
    rect.value = null
    try {
      localStorage.removeItem(key)
    } catch {
      // blocked storage: nothing was remembered
    }
  }

  /** A smaller window must not leave a moved panel out of reach. */
  let observer: ResizeObserver | null = null
  function refit(): void {
    if (!rect.value || !el.value || drag || grab) return
    const now = fitPanel(rect.value.sized ? rect.value : { ...current(), sized: false, left: rect.value.left, top: rect.value.top }, bounds())
    const was = rect.value
    if (now.left !== was.left || now.top !== was.top || now.width !== was.width || now.height !== was.height) rect.value = now
  }
  watch(
    el,
    (panel) => {
      observer?.disconnect()
      if (!panel || typeof ResizeObserver === 'undefined') return
      observer = new ResizeObserver(refit)
      observer.observe(panel)
      if (panel.offsetParent) observer.observe(panel.offsetParent)
    },
    { flush: 'post' },
  )
  onBeforeUnmount(() => observer?.disconnect())

  /** Inline style: absent until the panel has been moved or resized (then the CSS default placement applies). */
  const style = computed(() => {
    const r = rect.value
    if (!r) return {}
    const at = { left: `${r.left}px`, top: `${r.top}px`, right: 'auto', bottom: 'auto' }
    return r.sized ? { ...at, width: `${r.width}px`, height: `${r.height}px`, maxHeight: 'none' } : at
  })
  /** The header's listeners, for `v-on`. */
  const handle = { pointerdown: startDrag, pointermove: moveDrag, pointerup: endDrag, pointercancel: endDrag, dblclick: onDoubleClick }
  function onDoubleClick(e: MouseEvent): void {
    if (!(e.target as HTMLElement).closest('button, a, select, input')) reset()
  }
  return { style, resized: computed(sized), handle, startResize, moveResize, endResize, reset }
}
