/**
 * Waiting for more cranes (`quay.waitForCranes`, #563). A ship is given its cranes once. When the ship before it is nearly
 * done its cranes come free minutes apart, and a ship that took the first one was left to a single crane for the whole call
 * while the others stood idle. With this rule it waits when that gets it finished sooner.
 */
import type { EngineContext } from '../context'
import { estimateTimes } from '../cranePlan/estimate'
import { cranePackageIds, estimatorParams } from '../cranePlan/plan'
import type { PlanPackage } from '../cranePlan/types'
import type { SimState, StsState } from '../state'
import { railOrder } from './rail'

/** Waiting has to bring the finish forward by this share to be worth it. */
const MIN_GAIN = 0.05

/** Seconds of work left on the crane's ship, from its plan's times. */
function busyS(state: SimState, sts: StsState): number {
  return cranePackageIds(state, sts)
    .map((id) => state.workPackages[id])
    .filter((p) => p.status !== 'complete')
    .reduce((s, p) => {
      const whole = (p.predictedEndS ?? 0) - (p.predictedStartS ?? 0)
      const boxes = p.containerIds.length
      return s + (p.id === sts.activePackageId && boxes > 0 ? (whole * sts.workQueue.length) / boxes : whole)
    }, 0)
}

/** A crane as the wait decision sees it, in rail order. */
export interface WaitCrane {
  able: boolean
  /** Seconds until it is through with its ship (0 = free now). */
  freeInS: number
  /** Which way the ship it works lies: -1 towards the quay start, 1 towards its end, 0 for a free crane. */
  side: number
}

/** Most cranes side by side on the rail that can come to the ship `byS` seconds from now: free, and with no crane still at work to pass. */
function sideBySide(cranes: WaitCrane[], byS: number): number {
  const busy = (c: WaitCrane) => c.freeInS > byS
  const from = Math.max(-1, ...cranes.map((c, i) => (busy(c) && c.side < 0 ? i : -1))) + 1
  const to = cranes.findIndex((c) => busy(c) && c.side > 0)
  let best = 0
  let run = 0
  for (const c of cranes.slice(from, to < 0 ? undefined : to)) {
    run = c.able && !busy(c) ? run + 1 : 0
    best = Math.max(best, run)
  }
  return best
}

/** Does work of `workS` crane seconds, at most `maxCranes` at a time, finish sooner by waiting than with the cranes free now? */
export function soonerByWaiting(cranes: WaitCrane[], maxCranes: number, workS: number): boolean {
  const now = Math.min(maxCranes, sideBySide(cranes, 0))
  if (now === 0 || now === maxCranes) return false
  return cranes
    .filter((c) => c.able && c.freeInS > 0)
    .some((c) => c.freeInS + workS / Math.min(maxCranes, sideBySide(cranes, c.freeInS)) < (1 - MIN_GAIN) * (workS / now))
}

/** True when the ship finishes sooner by waiting for cranes that are about to come free than by starting with those free now. */
export function worthWaiting(ctx: EngineContext, vesselId: string, maxCranes: number, able: (stsId: string) => boolean, packages: PlanPackage[]): boolean {
  const { state } = ctx
  const here = state.vessels[vesselId].berthX ?? 0
  const cranes = railOrder(state).map(
    (c): WaitCrane =>
      c.vesselId === null
        ? { able: able(c.id), freeInS: 0, side: 0 }
        : { able: able(c.id), freeInS: Math.max(1, busyS(state, c)), side: Math.sign((state.vessels[c.vesselId].berthX ?? 0) - here) },
  )
  if (packages.length === 0) return false
  const times = estimateTimes(estimatorParams(ctx, vesselId), { x: packages[0].bayX, s: 0 }, packages)
  return soonerByWaiting(cranes, maxCranes, times[times.length - 1].endS)
}
