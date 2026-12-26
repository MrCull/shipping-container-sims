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
  // Measured 26 Dec 2026 on engine 0.80.0 (smoke build, software WebGL, main plus shadow pass). Since the ground wear (#476):
  // start 852 to 845 calls and 1,299,620 to 1,160,040 triangles, overview 362 to 358 calls, yard close-up 151 to 134 calls and
  // 705,990 to 656,786 triangles. Lighter near containers (440 to 188 triangles each, #485), and other boxes and trucks in view
  // on the newer engine (#482, #486), and new lettering (#489). What the overview pays for: coast, town and port (#474, about 86k) and the parked
  // trailers (#476, about 38k).
  // Start 1,160,040 to 1,211,116 triangles (#490): the rebuilt shuttle carriers, 14,500 / 3,600 / 800 triangles per LOD.
  start: { calls: 845, triangles: 1_211_116 },
  overview: { calls: 358, triangles: 519_192 },
  // Yard close-up 134 to 142 calls and 656,786 to 670,568 triangles (#491): the sun stands lower, so shadows are longer and
  // more objects cast one into view. The boxes themselves cost the same.
  'yard-closeup': { calls: 142, triangles: 670_568 },
}
