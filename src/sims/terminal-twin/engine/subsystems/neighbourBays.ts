/**
 * Cranes that work around their neighbours (`quay.workAroundNeighbours`, #563). Cranes never pass and keep
 * `stsMinSpacingM` apart, so a crane may have to wait an hour or more for a neighbour to finish in its bay. Two rules make
 * such waits rarer:
 * - `neighbourBaysNear`: a removed hatch cover goes to a laydown bay the crane can reach without keeping a neighbour out
 *   of a bay it still has to work (hatch.ts#claimLaydown);
 * - `takeOtherBay`: a crane whose next package is held up by a busy neighbour first empties another of its bays.
 */
import type { EngineContext } from '../context'
import { slotX, vesselClass } from '../../scenario/vesselClasses'
import type { SimState, StsState, WorkPackage } from '../state'
import { cranePackageIds, movePackageUp } from '../cranePlan/plan'

/** A neighbour with fewer boxes than this left in its package is waited for. */
const MIN_NEIGHBOUR_BOXES = 8
/** Slack on the spacing (m): a crane works a little off the middle of its bay. */
const SPACING_SLACK_M = 1

const openPackagesOf = (state: SimState, sts: StsState): WorkPackage[] =>
  cranePackageIds(state, sts).map((id) => state.workPackages[id]).filter((p) => p.status !== 'complete')

const neighboursOf = (state: SimState, sts: StsState): StsState[] =>
  Object.values(state.sts).filter((o) => o.vesselId !== null && Math.abs(o.railIndex - sts.railIndex) === 1)

function bayX(state: SimState, p: WorkPackage): number {
  const vessel = state.vessels[p.vesselId]
  return slotX(vesselClass(vessel.sizeClass), vessel.berthX ?? 0, p.bay)
}

/** How many bays the neighbours still have to work lie too near a crane that gantries between `a` and `b`. */
export function neighbourBaysNear(ctx: Pick<EngineContext, 'state' | 'config'>, sts: StsState, a: number, b: number): number {
  const spacing = ctx.config.quay.stsMinSpacingM
  const lo = Math.min(a, b) - spacing
  const hi = Math.max(a, b) + spacing
  return neighboursOf(ctx.state, sts).reduce(
    (n, o) => n + new Set(openPackagesOf(ctx.state, o).map((p) => bayX(ctx.state, p)).filter((x) => x > lo && x < hi)).size,
    0,
  )
}

/** Does a neighbour with at least `minBoxes` left in its package stand too near for the crane to work `p`? */
function heldUp(ctx: EngineContext, sts: StsState, p: WorkPackage, minBoxes: number): boolean {
  const { state, config } = ctx
  const site = p.kind === 'hatch-replace' ? state.hatchPanels[p.hatchPanelId as string].siteId : null
  const xs = [bayX(state, p), ...(site ? [state.hatchLaydown[site].x] : [])]
  return neighboursOf(state, sts).some((o) => {
    if (!o.activePackageId || o.workQueue.length < minBoxes) return false
    const gap = o.railIndex < sts.railIndex ? Math.min(...xs) - o.gantryX : o.gantryX - Math.max(...xs)
    return gap < config.quay.stsMinSpacingM - SPACING_SLACK_M
  })
}

/**
 * The package a crane takes instead of `next` when a busy neighbour holds that one up: the first of another bay, if it is
 * a discharge or a hatch cover to take off and no neighbour is near. It moves up in the crane's plan. Null = keep `next`.
 * Not while a load box is on its way to the crane: discharged boxes need the same ground positions.
 */
export function takeOtherBay(ctx: EngineContext, sts: StsState, next: WorkPackage): WorkPackage | null {
  const { state } = ctx
  if (sts.releasing || !heldUp(ctx, sts, next, MIN_NEIGHBOUR_BOXES)) return null
  if (Object.values(state.loadOrders).some((o) => o.stsId === sts.id && !['released', 'staging', 'padded'].includes(o.stage))) return null
  const seen = new Set([next.bay])
  for (const p of openPackagesOf(state, sts)) {
    if (seen.has(p.bay)) continue
    seen.add(p.bay) // only the first package of a bay can start
    if ((p.kind !== 'discharge' && p.kind !== 'hatch-remove') || heldUp(ctx, sts, p, 0)) continue
    movePackageUp(state, sts, p.id, next.id)
    return p
  }
  return null
}
