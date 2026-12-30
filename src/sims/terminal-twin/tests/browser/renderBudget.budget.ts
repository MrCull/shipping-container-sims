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
  // Measured 29 Dec 2026 on engine 0.82.0: start 878 to 870 calls and 1,214,750 to 1,216,196 triangles;
  // overview 362 to 356 calls and 531,812 to 533,076 triangles; yard-closeup 149 to 149 calls and 674,416 to 691,454 triangles.
  // No model got heavier: trucks no longer queue behind a reversing one, so more of them, and other yard machines and boxes, are
  // in view at this run point. The turnaround, reversing lanes and their tyre tracks are a few thousand triangles in no new draw calls.
  // Over ten moments of the first 3 h, before the tracks were made coarser, the averages went from 837 to 831 calls (start),
  // 359 to 355 (overview) and 128 to 130 (yard close-up), triangles +0.7 to +1.1 %.
  // What the overview pays for: coast, town and port (#474, about 86k triangles), the parked trailers (#476, about 38k) and the
  // parked lorries (#502).
  // Overview raised on 30 Dec 2026 for the boxes and trailers north of TTI's yard (#562): 532,748 to 564,030 triangles in the same 352 draw calls.
  start: { calls: 870, triangles: 1_216_196 },
  overview: { calls: 352, triangles: 564_030 },
  'yard-closeup': { calls: 149, triangles: 691_454 },
}
