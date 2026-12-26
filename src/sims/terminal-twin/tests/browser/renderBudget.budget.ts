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
  // Measured 26 Dec 2026 on engine 0.81.0: start 845 to 879 calls and 1,211,116 to 1,232,990 triangles, overview 358 to 360 and
  // 519,192 to 528,372, yard close-up 142 to 150 and 670,568 to 692,656. No model got heavier: the straddles drive round the
  // cranes, so other machines and boxes are in view at this run point. Over ten moments of the first 3 h the averages went from
  // 840 to 850 calls (start), 351 to 355 (overview) and 129 to 132 (yard close-up), triangles +0.1 to +1 %; one moment alone
  // swings between about 780 and 910 calls at start on either engine.
  // What the overview pays for: coast, town and port (#474, about 86k triangles) and the parked trailers (#476, about 38k).
  start: { calls: 879, triangles: 1_232_990 },
  overview: { calls: 360, triangles: 528_372 },
  'yard-closeup': { calls: 150, triangles: 692_656 },
}
