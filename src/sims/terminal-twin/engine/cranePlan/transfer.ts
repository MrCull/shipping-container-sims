/**
 * One bay changes cranes while the ship is being worked (#663): a whole bay that nobody has touched goes from a crane to
 * the one next to it. Only through the injected event `CraneBayTransferRequested`; no strategy does it by itself.
 *
 * The times predicted when the plan was made stay as they are (`WorkPackage.predicted*`): the plan read recalculates.
 */
import type { EngineContext, ReactorMap } from '../context'
import { slotX, vesselClass } from '../../scenario/vesselClasses'
import type { SimState, StsState, WorkPackage } from '../state'
import { inRailReach, railReach } from '../subsystems/rail'
import { askRelease } from '../subsystems/workPackages'
import { planPackages } from './plan'
import type { BayTransfer, BayTransferProblem, CranePlanRecord, PlanCrane } from './types'
import { validatePlan } from './validate'

type PlanCtx = Pick<EngineContext, 'state' | 'config'>

const byRail = (plan: CranePlanRecord): PlanCrane[] => [...plan.cranes].sort((a, b) => a.railIndex - b.railIndex)
const idsInBay = (state: SimState, c: PlanCrane, bay: number): string[] => c.packageIds.filter((id) => state.workPackages[id].bay === bay)

/** The crane lists with the bay moved: behind the work of the crane that takes it, its packages in the order they had. */
export function transferredCranes(state: SimState, plan: CranePlanRecord, t: BayTransfer): PlanCrane[] {
  const from = plan.cranes.find((c) => c.stsId === t.fromStsId) as PlanCrane
  const moved = idsInBay(state, from, t.bay)
  return plan.cranes.map((c) => {
    if (c.stsId === t.fromStsId) return { ...c, bays: c.bays.filter((b) => b !== t.bay), packageIds: c.packageIds.filter((id) => !moved.includes(id)) }
    if (c.stsId === t.toStsId) return { ...c, bays: [...c.bays, t.bay].sort((a, b) => a - b), packageIds: [...c.packageIds, ...moved] }
    return { ...c, bays: [...c.bays], packageIds: [...c.packageIds] }
  })
}

/** Something outside the crane's own list already counts on this crane doing the work. */
function commitment(state: SimState, packages: WorkPackage[]): BayTransferProblem | null {
  const boxes = new Set(packages.flatMap((p) => p.containerIds))
  const slots = new Set(packages.flatMap((p) => p.emptyReq?.slotIds ?? []))
  if (packages.some((p) => p.emptyReq && p.emptyReq.stage !== 'pending')) return 'boxes-committed'
  if (Object.values(state.loadOrders).some((o) => boxes.has(o.containerId) || slots.has(o.slotId))) return 'boxes-committed'
  if (Object.values(state.shcJobs).some((j) => boxes.has(j.containerId))) return 'boxes-committed'
  if (Object.values(state.groundPositions).some((g) => (g.containerId !== null && boxes.has(g.containerId)) || (g.claimedBy !== null && boxes.has(g.claimedBy)))) return 'boxes-committed'
  const { vesselId, bay } = packages[0]
  // a lashing release queued, at work or done belongs to this opening of the hatch (#661)
  const touched = Object.values(state.hatchPanels).some((p) => p.vesselId === vesselId && p.bay === bay && (p.lashingScheduled || p.status !== 'secured' || p.siteId !== null || p.stsId !== null))
  const pool = state.lashing?.[vesselId]
  const teams = [...(pool?.active ?? []), ...(pool?.queue ?? [])].some((t) => state.hatchPanels[t.panelId]?.bay === bay)
  return touched || teams ? 'hatch-committed' : null
}

/** Started work comes first in a crane's list; a planned package before it would change the order boxes were sent for. */
const startedWorkLeads = (state: SimState, c: PlanCrane): boolean => {
  const firstPlanned = c.packageIds.findIndex((id) => state.workPackages[id].status === 'planned')
  return firstPlanned < 0 || c.packageIds.slice(firstPlanned).every((id) => state.workPackages[id].status === 'planned')
}

const hasOpenWork = (state: SimState, c: PlanCrane): boolean => c.packageIds.some((id) => state.workPackages[id].status !== 'complete')

/**
 * Why the bay cannot change cranes now, or null. Reads only what is known at this moment. `next` is checked against the
 * bays and packages of the plan as it is, never against itself, so work left out of it is seen.
 */
export function bayTransferProblem(ctx: PlanCtx, t: BayTransfer, next?: PlanCrane[]): BayTransferProblem | null {
  const { state, config } = ctx
  const plan = state.cranePlans[t.vesselId]
  if (!plan) return 'no-plan'
  if (plan.transfer) return 'already-transferred'
  if (plan.revision !== t.revision) return 'stale-revision'
  const line = byRail(plan)
  const i = line.findIndex((c) => c.stsId === t.fromStsId)
  const k = line.findIndex((c) => c.stsId === t.toStsId)
  if (i < 0 || k < 0 || Math.abs(i - k) !== 1) return 'not-neighbours'
  const [from, to] = [line[i], line[k]]
  if (from.bays.length < 2 || from.bays[k > i ? from.bays.length - 1 : 0] !== t.bay) return 'not-boundary-bay'
  const cranes: [StsState, StsState] = [state.sts[from.stsId], state.sts[to.stsId]]
  if (cranes.some((c) => c.vesselId !== t.vesselId)) return 'crane-elsewhere'
  if (cranes.some((c) => c.releasing)) return 'release-pending'
  const packages = idsInBay(state, from, t.bay).map((id) => state.workPackages[id])
  if (packages.length === 0) return 'invalid-plan'
  if (packages.some((p) => p.status !== 'planned' || p.stsId !== from.stsId)) return 'bay-started'
  const committed = commitment(state, packages)
  if (committed) return committed
  const lists = next ?? transferredCranes(state, plan, t)
  // a crane without work is, or is about to be, through with the ship
  if (!hasOpenWork(state, to) || !lists.every((c) => c.stsId !== from.stsId || hasOpenWork(state, c))) return 'crane-finishing'
  if (!startedWorkLeads(state, from) || !startedWorkLeads(state, to)) return 'work-behind-bay'
  const vessel = state.vessels[t.vesselId]
  const reach = railReach(config, to.railIndex)
  if (!(['aft', 'fore'] as const).every((half) => inRailReach(reach, slotX(vesselClass(vessel.sizeClass), vessel.berthX ?? 0, t.bay, half)))) return 'out-of-reach'
  const why = validatePlan({
    workBays: line.flatMap((c) => c.bays),
    cranes: lists,
    packages: planPackages(state, t.vesselId),
    previous: Object.fromEntries(plan.cranes.map((c) => [c.stsId, c.packageIds])),
  })
  return why ? 'invalid-plan' : null
}

/** Every bay at a boundary between two cranes that share one, in both directions, whether it can change cranes now or not. */
export function boundaryTransfers(state: SimState, vesselId: string): BayTransfer[] {
  const plan = state.cranePlans[vesselId]
  if (!plan) return []
  const line = byRail(plan)
  return line.slice(1).flatMap((right, i) => {
    const left = line[i]
    const base = { vesselId, revision: plan.revision }
    return [
      { ...base, bay: left.bays[left.bays.length - 1], fromStsId: left.stsId, toStsId: right.stsId },
      { ...base, bay: right.bays[0], fromStsId: right.stsId, toStsId: left.stsId },
    ]
  })
}

/** Everything that says which crane works the bay changes here, at once. */
function applyTransfer(ctx: EngineContext, t: BayTransfer): string[] {
  const { state } = ctx
  const plan = state.cranePlans[t.vesselId]
  const moved = idsInBay(state, plan.cranes.find((c) => c.stsId === t.fromStsId) as PlanCrane, t.bay)
  plan.cranes = transferredCranes(state, plan, t)
  plan.revision++
  plan.transfer = { ...t, atS: state.now }
  for (const c of plan.cranes) {
    if (c.stsId !== t.fromStsId && c.stsId !== t.toStsId) continue
    const sts = state.sts[c.stsId]
    sts.bays = [...c.bays]
    sts.packageIds = [...c.packageIds]
    c.packageIds.forEach((id, seq) => {
      state.workPackages[id].stsId = c.stsId
      state.workPackages[id].seq = seq
    })
  }
  return moved
}

export const bayTransferReactors: ReactorMap = {
  CraneBayTransferRequested: (e, ctx) => {
    const t = e.payload
    const subjects = { equipment: [t.fromStsId, t.toStsId], vessels: [t.vesselId] }
    const reason = bayTransferProblem(ctx, t)
    if (reason) {
      ctx.schedule('CraneBayTransferRejected', e.t, subjects, { ...t, reason })
      return
    }
    ctx.schedule('CraneBayTransferred', e.t, subjects, { ...t, packageIds: applyTransfer(ctx, t) })
    for (const id of [t.fromStsId, t.toStsId]) askRelease(ctx, ctx.state.sts[id])
  },
}
