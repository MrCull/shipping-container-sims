/**
 * Page layout of the Yardshift screen (#389): the HUD band, queue band, incoming band, play surface (the yard and
 * both truck bays), hint and control bar, stacked top to bottom inside the safe area. Pure: the host measures its
 * box and the safe-area insets and places every band at the rect this returns, so the layout tests here are the
 * layout the player sees. The play surface takes all the height the fixed bands leave, so the yard stays the hero.
 * Owner round 8: given the level's yard (stack count and capacity), the surface is capped at what the yard can need
 * (`surfaceNeed`: truck bays at their largest share, then full stacks plus crane headroom at full box size), and the
 * spare height goes to a modest hint and controls instead of empty concrete, up to their caps; the rest stays with
 * the surface as concrete headroom.
 */
import { layoutFor, MAX_BAY_SHARE } from './presentation'
import { yardFit } from './yardGeometry'
import type { Rect } from '../types/presentation'

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

export interface ScreenLayout {
  /** The safe area: the host box minus the insets. Every band lies inside it. */
  safe: Rect
  hud: Rect
  queue: Rect
  incoming: Rect
  surface: Rect
  hint: Rect
  controls: Rect
}

/** Below this width the HUD stacks the title over the stats (two rows); at or above it, one row. */
export const WIDE_PX = 620
/** The widest the game column grows on a desktop; the sides stay empty background. */
export const MAX_COLUMN_PX = 880
/** The play surface never gets less than this, even on a very short window. */
export const MIN_SURFACE_PX = 200

/** The controls band's least height: 48 px thumb targets plus a 4 px margin above and below (owner round 8). */
export const MIN_CONTROLS_PX = 56
/** The most the hint and controls bands grow from spare surface height (owner round 8). */
export const MAX_HINT_PX = 72
export const MAX_CONTROLS_PX = 60

/** Fixed band heights (CSS px) for a column of `width`. */
export function bandHeights(width: number): { hud: number; queue: number; incoming: number; hint: number; controls: number } {
  const wide = width >= WIDE_PX
  return { hud: wide ? 74 : 108, queue: 54, incoming: 28, hint: 42, controls: MIN_CONTROLS_PX }
}

/** The level's yard, for fitting the surface to it: stack count and stack capacity. */
export interface YardNeed {
  stacks: number
  capacity: number
}

/**
 * The least surface height (CSS px) at which a surface `width` wide gives the truck bays their largest share
 * (`MAX_BAY_SHARE`, owner round 8 review: trucks fill their bays) and the yard full-size boxes (the yard band reaches
 * what full stacks plus crane headroom need, `yardFit` with no height limit). Any more height is only empty concrete.
 */
export function surfaceNeed(width: number, yard: YardNeed): number {
  const enough = (h: number) => {
    const layout = layoutFor(yard.stacks, { width, height: h }, yard.capacity)
    const colW = layout.columns[0]?.w ?? layout.yard.w
    const total = layout.yard.y + layout.yard.h - layout.road.y
    // Owner round 8 review: the truck bays reach their largest share first (trucks fill their bays), then the yard.
    return layout.road.h >= Math.round(total * MAX_BAY_SHARE) - 1 && layout.yard.h >= yardFit(colW, yard.capacity, Infinity).h
  }
  let lo = MIN_SURFACE_PX
  let hi = 4096
  if (enough(lo)) return lo
  if (!enough(hi)) return hi
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (enough(mid)) hi = mid
    else lo = mid
  }
  return hi
}

export function screenLayout(box: { width: number; height: number }, insets: Insets = NO_INSETS, yard?: YardNeed): ScreenLayout {
  const safe: Rect = {
    x: insets.left,
    y: insets.top,
    w: Math.max(0, box.width - insets.left - insets.right),
    h: Math.max(0, box.height - insets.top - insets.bottom),
  }
  const w = Math.min(safe.w, MAX_COLUMN_PX)
  const x = safe.x + Math.round((safe.w - w) / 2)
  const h = bandHeights(w)
  const fixed = h.hud + h.queue + h.incoming + h.hint + h.controls
  let surfaceH = Math.max(MIN_SURFACE_PX, safe.h - fixed)
  if (yard && yard.stacks > 0) {
    // Spare height over a fitted yard grows the hint and the controls; what is left over their caps stays with the surface.
    const spare = Math.max(0, surfaceH - surfaceNeed(w, yard))
    // Two thirds to the hint, a third to the controls, each up to its cap; one band's overflow goes to the other.
    let hintGrow = Math.min(Math.round((spare * 2) / 3), MAX_HINT_PX - h.hint)
    const controlsGrow = Math.min(spare - hintGrow, MAX_CONTROLS_PX - h.controls)
    hintGrow = Math.min(spare - controlsGrow, MAX_HINT_PX - h.hint)
    h.hint += hintGrow
    h.controls += controlsGrow
    surfaceH -= hintGrow + controlsGrow
  }
  let y = safe.y
  const band = (height: number): Rect => {
    const r = { x, y, w, h: height }
    y += height
    return r
  }
  const hud = band(h.hud)
  const queue = band(h.queue)
  const incoming = band(h.incoming)
  const surface = band(surfaceH)
  const hint = band(h.hint)
  const controls = band(h.controls)
  return { safe, hud, queue, incoming, surface, hint, controls }
}

/** True when two rects share any area (touching edges do not count). */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** True when `inner` lies wholly inside `outer`. */
export function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
}

/** A rect in surface coordinates moved to page coordinates. */
export function offset(r: Rect, by: Rect): Rect {
  return { x: r.x + by.x, y: r.y + by.y, w: r.w, h: r.h }
}
