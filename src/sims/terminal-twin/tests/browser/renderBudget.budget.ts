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
  // Measured again on engine 0.94.0: the first train comes at 08:30, the moment these views are drawn, so the overview now has a loaded train in it:
  // 20 far wagons (58,400 triangles), the far locomotive with its shadow (17,100). The other two views no longer draw trains they cannot see.
  // Overview measured on engine 0.93.0, 11,000 triangles more: the 24 reefer racks (#565), cars and trees with a shape, less 3 % of the boxes.
  // The rest measured 31 Dec 2026 on engine 0.92.0. Without trains (#577) the views cost 738, 350 and 142 calls and 1,008,636, 524,104 and
  // 541,098 triangles. Container trains (#564) add the rest: wagons, locomotive and sleepers as models, three tracks with waiting
  // wagons and the switches, signals and camera gate where they meet, two reach stackers (about 5,500 triangles each from afar), the row of boxes and a row of masts. From afar wagons are plain and cast the shadow
  // of a box, and a sleeper is a flat strip. Start and yard-closeup stay below what they were before #563 and #577.
  // What the overview pays for besides: coast, town and port (#474, about 86k triangles), the parked trailers (#476, about 38k), the
  // parked lorries (#502) and the boxes and trailers north of the yard (#562).
  start: { calls: 755, triangles: 1_037_818 },
  overview: { calls: 396, triangles: 709_133 },
  'yard-closeup': { calls: 135, triangles: 581_050 },
}
