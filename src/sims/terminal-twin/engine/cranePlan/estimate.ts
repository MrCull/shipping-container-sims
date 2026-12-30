/**
 * Package time estimator (#288), pure. A package starts when the crane takes it and lasts the gantry travel from the
 * previous bay plus its work. One function serves plan making, recalculation and the plan strategies.
 *
 * Without `pace` the work is moves times the nominal STS cycle (or the hatch cycle): an optimistic lower bound. With
 * `pace` (#423) it is the cycle of every lift to its own cell, two 20 ft boxes of one cell being one lift, plus the
 * waits measured on that terminal (`scenario/types.ts#PlanPaceConfig`).
 */
import type { StsKinematics, PlanPaceConfig, VesselSizeClass } from '../../scenario/types'
import { CONTAINER_HEIGHT_M, slotZ, tierBaseY, vesselClass } from '../../scenario/vesselClasses'
import { stsNominalCycle } from '../cycleTime'
import { travelTime, type AxisProfile } from '../kinematics'
import type { PackageTime, PlanPackage } from './types'

/** What a calibrated estimate needs besides the nominal cycle: the lift geometry and the measured waits. */
export interface EstimatorPace extends PlanPaceConfig {
  sizeClass: VesselSizeClass
  /** STS axis profiles and lock times. */
  sts: Pick<StsKinematics, 'trolley' | 'hoistLoaded' | 'hoistEmpty' | 'lockS' | 'unlockS' | 'overlap'>
  /** Height each crane carries at (m), by STS id: a smaller crane class carries lower. */
  safeHoistM: Record<string, number>
  /** Z of the middle ground lane (m). */
  groundZM: number
  /** Two 20 ft boxes of one cell are discharged in one lift. */
  twinLift: boolean
  /** Time to secure a replaced hatch cover before deck boxes may be loaded on it (s). */
  lashingSecureS: number
}

/** What a crane's boom adds to its travel (#568): the bridges and funnels it cannot pass boom down, and the time to pass. */
export interface BoomPassing {
  /** X ranges on the quay, `[from, to]`. */
  obstacles: [number, number][]
  /** Park the trolley, raise, lower and bring the trolley back (s), on top of the gantry travel. */
  passS: number
}

export interface EstimatorParams {
  /** Nominal STS cycle (s per move). */
  cycleS: number
  /** Seconds of one hatch cover move. */
  hatchCycleS: number
  gantry: AxisProfile
  /** Present only on a terminal with a measured pace (#423), so the event log of every other scenario is unchanged. */
  pace?: EstimatorPace
  /**
   * By STS id, the cranes that must raise their boom to pass a bridge or funnel on the quay (#568). Present only when
   * there is one, so the event log of every other scenario is unchanged.
   */
  boom?: Record<string, BoomPassing>
}

/** Seconds a crane needs to raise and lower its boom on the way from `from` to `to` (0 on a clear path). */
export function passTime({ boom }: EstimatorParams, stsId: string, from: number, to: number): number {
  const b = boom?.[stsId]
  return b?.obstacles.some(([a, z]) => Math.min(from, to) <= z && Math.max(from, to) >= a) ? b.passS : 0
}

export type EstimatedPackage = Pick<PlanPackage, 'kind' | 'moves' | 'bay' | 'section' | 'cells'> & {
  /** Its first boxes are already worked (`moves` and `cells` are what is left): no more waiting for a load to get going. */
  begun?: boolean
}

/** Lifts of a package: the first cell of each, counting two 20 ft boxes discharged from one cell as one lift. */
export function liftCells(p: Pick<EstimatedPackage, 'kind' | 'cells'>, twinLift: boolean): { row: number; tier: number }[] {
  if (!twinLift || p.kind !== 'discharge') return p.cells
  const out: { row: number; tier: number }[] = []
  for (let i = 0; i < p.cells.length; i++) {
    const a = p.cells[i]
    const b = p.cells[i + 1]
    out.push(a)
    if (b && a.row === b.row && a.tier === b.tier) i++
  }
  return out
}

export const isHatch = (p: { kind: PlanPackage['kind'] }): boolean => p.kind === 'hatch-remove' || p.kind === 'hatch-replace'

/** Seconds of a load package spent waiting for boxes (0 without a measured pace). */
export const boxWait = ({ pace }: EstimatorParams, p: EstimatedPackage): number => (pace && p.kind === 'load' ? (p.begun ? 0 : pace.loadStartS) + p.cells.length * pace.boxWaitS : 0)

/**
 * Seconds of work in a package once the crane stands at its bay. `prev` is the package the crane
 * worked just before, which decides whether hatch lashing holds it up.
 */
export function workTime(params: EstimatorParams, stsId: string, p: EstimatedPackage, prev?: Pick<EstimatedPackage, 'kind' | 'bay'>): number {
  const { pace } = params
  if (!pace) return isHatch(p) ? params.hatchCycleS : p.moves * params.cycleS
  const sameBay = prev?.bay === p.bay
  if (isHatch(p)) return params.hatchCycleS + pace.hatchExtraS + (p.kind === 'hatch-remove' && sameBay && prev?.kind === 'discharge' ? pace.lashingWaitS : 0)
  const spec = vesselClass(pace.sizeClass)
  const safe = pace.safeHoistM[stsId] ?? Math.max(...Object.values(pace.safeHoistM))
  const cycle = new Map<string, number>()
  let s = 0
  for (const c of liftCells(p, pace.twinLift)) {
    const key = `${c.row}:${c.tier}`
    let one = cycle.get(key)
    if (one === undefined) {
      one = stsNominalCycle(pace.sts as StsKinematics, safe, { laneZM: pace.groundZM, trolleyM: Math.abs(pace.groundZM - slotZ(spec, c.row)), pickHeightM: tierBaseY(spec, c.tier) + CONTAINER_HEIGHT_M['40HC'] }).cycleS
      cycle.set(key, one)
    }
    s += one + pace.liftExtraS
  }
  return s + boxWait(params, p) + (p.kind === 'load' && p.section === 'deck' && sameBay && prev?.kind === 'hatch-replace' ? pace.lashingSecureS : 0)
}

/**
 * Predicted times for the packages in order, for a crane standing at `from.x` at `from.s`, with no neighbour in its way.
 * A crane that starts `boomUp` passes a bridge or funnel on its first trip without raising; the lowering belongs to `from.s`.
 */
export function estimateTimes(
  params: EstimatorParams,
  from: { x: number; s: number; stsId?: string; boomUp?: boolean },
  packages: readonly (EstimatedPackage & Pick<PlanPackage, 'bayX'>)[],
): PackageTime[] {
  let t = from.s
  let x = from.x
  return packages.map((p, i) => {
    // a package starts when the crane takes it (the engine marks it started then); the gantry travel is part of it
    const startS = t
    if (Math.abs(p.bayX - x) > 1e-9) t += travelTime(p.bayX - x, params.gantry) + (i === 0 && from.boomUp ? 0 : passTime(params, from.stsId ?? '', x, p.bayX))
    x = p.bayX
    t += workTime(params, from.stsId ?? '', p, packages[i - 1])
    return { startS, endS: t }
  })
}
