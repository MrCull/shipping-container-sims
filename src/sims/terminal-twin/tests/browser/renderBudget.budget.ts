/**
 * Rendering budget (#326): the most draw calls and triangles one High-quality frame of the TTI Algeciras baseline may
 * cost at each fixed camera of `terminal-twin-render-budget.smoke.ts` (1280x720, run point and poses fixed there).
 *
 * Raising a budget is a reviewed edit in the same PR as the change that makes the scene heavier: say in the PR body
 * what got heavier and why it is worth it, and keep one reason here for the current counts (git has the earlier ones).
 * Lower a budget when a change makes the scene lighter, so the room is not spent silently. The counts are deterministic
 * (no frame rate involved), so the tolerance only absorbs rounding-size drift, not a new feature.
 */
import type { RenderCounts } from './renderBudget'

export const RENDER_BUDGET_FILE = 'src/sims/terminal-twin/tests/browser/renderBudget.budget.ts'

/** Allowed overshoot over each budget, as a fraction (0.02 is 2 %). */
export const RENDER_BUDGET_TOLERANCE = 0.02

export const RENDER_BUDGETS: Record<'start' | 'overview' | 'yard-closeup', RenderCounts> = {
  // Measured 30 Dec 2026 on engine 0.91.0. Against the change before it (#577: start 738, overview 350, yard-closeup 142 calls; 1,008,636,
  // 524,104 and 541,098 triangles) this is what container trains (#564) and the numbers and shelters at the truck places add: the track,
  // two reach stackers of six moving parts with their shadows, and the row beside the track. From afar a stacker leaves out its rams and panes.
  // The start and close-up views had become lighter with the yard and gate of #563 and #577; the budget now follows them down.
  // What the overview pays for besides: coast, town and port (#474, about 86k triangles), the parked trailers (#476, about 38k), the
  // parked lorries (#502) and the boxes and trailers north of the yard (#562).
  start: { calls: 744, triangles: 1_051_012 },
  overview: { calls: 381, triangles: 563_602 },
  'yard-closeup': { calls: 151, triangles: 577_254 },
}
