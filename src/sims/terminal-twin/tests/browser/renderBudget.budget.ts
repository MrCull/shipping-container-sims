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
  // Measured 26 Dec 2026 on engine 0.80.0 (smoke build, software WebGL, main plus shadow pass). Against main the same day: overview 358
  // to 374 calls and 528,116 to 540,612 triangles, start 860 to 867 calls and 1,222,648 to 1,227,060, yard close-up 670,568 to
  // 655,838. The parked lorries are vehicles with wheels, glass and shadows instead of boxes in the port's mesh, and they and the
  // empty trailers are drawn in clusters: one call each in view, plain shapes from far off, none where the camera does not look.
  start: { calls: 867, triangles: 1_227_060 },
  overview: { calls: 374, triangles: 540_612 },
  // Yard close-up 134 to 142 calls and 656,786 to 670,568 triangles (#491): the sun stands lower, so shadows are longer and
  // more objects cast one into view. The boxes themselves cost the same.
  'yard-closeup': { calls: 142, triangles: 655_838 },
}
