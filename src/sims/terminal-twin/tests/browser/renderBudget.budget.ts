/**
 * Rendering budget (#326): the most draw calls and triangles one High-quality frame of the TTI Algeciras baseline may
 * cost at each fixed camera of `terminal-twin-render-budget.smoke.ts` (1280x720, run point and poses fixed there).
 *
 * Raising a budget is a reviewed edit in the same PR as the change that makes the scene heavier: say in the PR body
 * what got heavier and why it is worth it. Lower a budget when a change makes the scene lighter, so the room is not
 * spent silently. The counts are deterministic (no frame rate involved), so the tolerance only absorbs rounding-size
 * drift, not a new feature.
 */
import type { RenderCounts } from './renderBudget'

export const RENDER_BUDGET_FILE = 'src/sims/terminal-twin/tests/browser/renderBudget.budget.ts'

/** Allowed overshoot over each budget, as a fraction (0.02 is 2 %). */
export const RENDER_BUDGET_TOLERANCE = 0.02

export const RENDER_BUDGETS: Record<'start' | 'overview' | 'yard-closeup', RenderCounts> = {
  // measured 21 Nov 2026 (#326) on the smoke build, software WebGL, run point and poses as in the spec; re-measured
  // 22 Nov 2026 for spec #297 (STS booms, crane classes, boom visuals). Overview 299 to 310 calls: 9 from the new crane
  // class and boom detail (#300, #303; 308 with every boom down) and 2 from raised booms. Start (782 to 761 calls) and the
  // yard close-up (457 to 449) got lighter, so their budgets come down to keep the room from being spent silently.
  // Re-measured 22 Nov 2026 for #270 (booked boxes stack up their own group in the pre-fill): the baseline yard holds the
  // same 60 % of cells, but booked exports and empties now stand in taller stacks, so more box sides face the cameras.
  // Start 1,078,015 to 1,141,631 triangles (761 to 774 calls), overview 310 to 322 calls, yard close-up 449 to 464 calls
  // and 723,029 to 742,903 triangles. Worth it: it is the yard layout the peak day needs to reach its 75 % target.
  // Re-measured 22 Nov 2026 for spec #309 (#310, one RNG stream per source, engine 0.59.0): no renderer change, but the
  // new per-source draws put different equipment and boxes in view at the fixed run point (sim time 2684 s). Start 761
  // to 797 calls (lod0 boxes 221), yard close-up 449 to 472; overview unchanged at 310.
  // Re-measured 23 Nov 2026 on the merge of #270 and spec #309 (engine 0.60.0): both changes together give start 727
  // calls, overview 324 and yard close-up 436 (smoke build, software WebGL), so start and the close-up come down.
  // Re-measured 5 Dec 2026 for #430 (grouped load stowage, engine 0.65.0): no renderer change, but the new bookings
  // and draws put other boxes and equipment in view at the fixed run point. Start 727 to 805 calls and 1,153,545
  // triangles, yard close-up 436 to 483 calls and 761,423 triangles; overview stays within its budget.
  // Re-measured 6 Dec 2026 for #446 (layered arrival stow is the default, engine 0.72.0): every vessel now carries ROB
  // boxes under its discharge, so more box sides face the overview camera. Overview 324 to 332 calls and 394,343 to
  // 400,279 triangles. Worth it: the ROB layer is the point of spec #443. Start (730) and the close-up (476) stay within.
  // Re-measured 6 Dec 2026 for #448 (tier-first load stowage is the default, engine 0.73.0): no renderer change, but the
  // new bookings put other boxes and equipment in view at the fixed run point. Start 805 to 820 calls and 1,177,681
  // triangles, yard close-up 483 to 498 calls and 780,413 triangles; overview came down to 326 calls and 399,487.
  // Re-measured 16 Dec 2026 for #455 (trucks reverse into the LSTP, engine 0.75.0): no renderer change, but the longer truck
  // trips (set-up point, pause, reverse in) put trucks and boxes elsewhere at the fixed run point. Start 820 to 760 calls
  // and 1,177,681 to 1,177,419 triangles; overview 326 calls, 399,487 to 399,535 triangles; yard close-up 498 to 478
  // calls and 780,413 to 783,423 triangles.
  // Re-measured 25 Dec 2026 for the camera-following shadow map (and the new hulls of #467, which were within the old budget):
  // the map now covers the ground in view instead of 500 m round the origin. Start 760 to 890 calls and 1,177,419 to
  // 1,230,639 triangles, overview 326 to 354 calls (cranes and boxes outside the old square now cast shadows), yard close-up
  // 478 to 147 calls and 783,423 to 613,905 triangles (only what is near the camera casts). Worth it: these counts include the
  // shadow pass, which now runs on every second frame while things move and not at all when still. The sky is one more call.
  // Re-measured 26 Dec 2026 for the TTI surroundings (coast, town, port sheds, truck park, trees). Start 1,230,639 to 1,285,860
  // triangles, overview 396,441 to 482,106, yard close-up 613,905 to 684,354; at most 3 more calls each. Worth it: they replace
  // a flat plain and loose grey blocks. They are plain Lambert triangles outside the shadow pass, and the town is split into
  // chunks so that a camera facing the sea does not draw it.
  // Re-measured 26 Dec 2026 for the ground wear and the parked trailers, on top of the surroundings above: start 1,285,860 to
  // 1,299,620 triangles, overview 357 to 362 calls and 482,106 to 519,688, yard close-up 148 to 151 calls and 684,354 to
  // 705,990. The wear is one call; the trailers are three, and nearly all of the triangles (counted twice where they cast
  // shadows). Worth it: the lanes look driven and the landside looks used. Start fell from 891 to 852 calls for another reason:
  // the 4.5 m stall pitch (engine 0.76.0) puts other boxes and trucks in view at the fixed run point.
  start: { calls: 852, triangles: 1_299_620 },
  overview: { calls: 362, triangles: 519_688 },
  'yard-closeup': { calls: 151, triangles: 705_990 },
}
