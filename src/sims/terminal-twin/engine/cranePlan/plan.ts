/**
 * Crane plan (#288), engine side: builds the plan record when a vessel's cranes are assigned, validates it, predicts
 * package times and conflicts, answers the plan read (lazy recalculation) and holds the re-plan hook.
 *
 * The `cranePlan` decision point (#355) replies with the whole plan; the
 * plan module is applied to its resolved reply. State only, no events.
 */
import type { PlanPaceConfig, ScenarioConfig, VesselSizeClass } from '../../scenario/types'
import { slotX, vesselClass } from '../../scenario/vesselClasses'
import { stsCycleGeometry, stsNominalCycle } from '../cycleTime'
import { hatchEnabled, hatchSettings, planLaydown } from '../hatch'
import { stsBoom, stsParkPose, stsSafeHoist, type SimState, type StsState, type VesselSlotState, type WorkPackage } from '../state'
import { boomObstacles, boomReal } from '../subsystems/boom'
import { travelTime } from '../kinematics'
import { predictConflicts, type CranePath } from './conflicts'
import { estimateTimes, isHatch, type BoomPassing, type EstimatorPace, type EstimatorParams } from './estimate'
import { hatchKey, walkRail, type LaidPanel, type LoadSupply, type RailCrane, type RailWalk } from './railWalk'
import type { ConflictWindow, CranePlanRecord, PackageTime, PlanCrane, PlanPackage } from './types'
import { validatePlan } from './validate'

type PlanCtx = { state: SimState; config: ScenarioConfig }

/** The crane's packages in plan order: the plan is the source, `StsState.packageIds` only before it exists. */
export function cranePackageIds(state: SimState, sts: StsState): string[] {
  const plan = sts.vesselId ? state.cranePlans?.[sts.vesselId] : undefined
  return plan?.cranes.find((c) => c.stsId === sts.id)?.packageIds ?? sts.packageIds
}

export function estimatorParams(ctx: PlanCtx, vesselId: string): EstimatorParams {
  const { state, config } = ctx
  const instant = state.subsystems.quay === 'instant'
  const boom = instant ? {} : boomPassing(ctx)
  return {
    cycleS: instant ? 0 : stsNominalCycle(config.kinematics.sts, config.layout.stsSafeHoistM, stsCycleGeometry(config)).cycleS,
    hatchCycleS: instant || !hatchEnabled(config) ? 0 : hatchSettings(config, state.vessels[vesselId].sizeClass).cycleS,
    gantry: config.kinematics.sts.gantry,
    ...(config.quay.planPace && !instant ? { pace: paceParams(config, config.quay.planPace, state.vessels[vesselId].sizeClass) } : {}),
    ...(Object.keys(boom).length > 0 ? { boom } : {}),
  }
}

/** Per crane, the bridges and funnels on the quay it must raise its boom for, and what that takes (#568). */
function boomPassing(ctx: PlanCtx): Record<string, BoomPassing> {
  const { state, config } = ctx
  const out: Record<string, BoomPassing> = {}
  if (!boomReal(ctx)) return out
  const k = config.kinematics.sts
  const laneZ = config.layout.stsGroundLaneZ0M + config.layout.stsGroundLaneSpacingM
  for (const { id } of Object.values(state.sts)) {
    const obstacles = boomObstacles(ctx, id).map((o): [number, number] => [o.fromX, o.toX])
    if (obstacles.length === 0) continue
    const park = stsParkPose(config, id)
    // out to the backreach and up to the parking height, and back again once the boom is down
    const parkS = travelTime(park.trolleyZ - laneZ, k.trolley) + travelTime(park.hoistY - stsSafeHoist(config, id), k.hoistEmpty)
    out[id] = { obstacles, passS: 2 * (stsBoom(config).transitionS + parkS) }
  }
  return out
}

/** The measured waits of the scenario with the lift geometry they are added to (#423). */
function paceParams(config: ScenarioConfig, pace: PlanPaceConfig, sizeClass: VesselSizeClass): EstimatorPace {
  const { trolley, hoistLoaded, hoistEmpty, lockS, unlockS, overlap } = config.kinematics.sts
  const { stsGroundLaneZ0M, stsGroundLaneSpacingM } = config.layout
  return {
    ...pace,
    sizeClass,
    sts: { trolley, hoistLoaded, hoistEmpty, lockS, unlockS, ...(overlap ? { overlap } : {}) },
    safeHoistM: Object.fromEntries(config.sts.map((s) => [s.id, stsSafeHoist(config, s.id)])),
    groundZM: stsGroundLaneZ0M + stsGroundLaneSpacingM,
    twinLift: config.quay.twinLift,
    lashingSecureS: hatchEnabled(config) ? hatchSettings(config, sizeClass).lashingSecureS : 0,
  }
}

const moves = (p: WorkPackage): number => (p.emptyReq ? p.emptyReq.count : p.containerIds.length)

/** Plan-function view of a vessel's packages. */
export function planPackages(state: SimState, vesselId: string): Record<string, PlanPackage> {
  const vessel = state.vessels[vesselId]
  const spec = vesselClass(vessel.sizeClass)
  const slots = Object.values(state.vesselSlots).filter((s) => s.vesselId === vesselId)
  const byBox = new Map<string, VesselSlotState>()
  for (const s of slots) {
    if (s.containerId) byBox.set(s.containerId, s)
    if (s.plannedContainerId) byBox.set(s.plannedContainerId, s)
  }
  const out: Record<string, PlanPackage> = {}
  for (const p of Object.values(state.workPackages)) {
    if (p.vesselId !== vesselId) continue
    const cells: PlanPackage['cells'] = p.emptyReq
      ? p.emptyReq.slotIds.map((id) => state.vesselSlots[id]).filter(Boolean).map((s) => ({ row: s.row, tier: s.tier }))
      : p.containerIds.map((id) => byBox.get(id)).filter((s): s is VesselSlotState => !!s).map((s) => ({ row: s.row, tier: s.tier }))
    out[p.id] = {
      id: p.id,
      kind: p.kind,
      section: p.section,
      bay: p.bay,
      bayX: slotX(spec, vessel.berthX ?? 0, p.bay),
      moves: moves(p),
      status: p.status,
      cells,
    }
  }
  return out
}

/** Conflict windows of cranes on one rail, plus the cranes of other vessels as fixed obstacles. */
function conflictsOf(
  ctx: PlanCtx,
  vesselId: string,
  paths: CranePath[],
): ConflictWindow[] {
  const { state, config } = ctx
  const fixed: CranePath[] = Object.values(state.sts)
    .filter((c) => c.vesselId !== null && c.vesselId !== vesselId)
    .map((c) => ({ stsId: c.id, railIndex: c.railIndex, from: { x: c.gantryX, s: state.now }, packages: [], fixed: true }))
  return predictConflicts([...paths, ...fixed], config.quay.stsMinSpacingM, config.kinematics.sts.gantry)
}

/** A crane's packages still to work, in plan order; of the active one only the boxes still in the crane's queue. */
function openPackages(sts: StsState, ids: readonly string[], packages: Record<string, PlanPackage>): (PlanPackage & { begun?: boolean })[] {
  return ids
    .map((id) => packages[id])
    .filter((p) => p.status !== 'complete')
    .map((p) => {
      if (p.id !== sts.activePackageId || isHatch(p)) return p
      // a load keeps its whole cell list, a discharge loses the cells already emptied: the queue is the end of both
      return { ...p, begun: sts.workQueue.length < p.moves, moves: sts.workQueue.length, cells: sts.workQueue.length ? p.cells.slice(-sts.workQueue.length) : [] }
    })
}

/** When a crane can start to move: its boom, if raised or turning up, is lowered first (boom mode real). */
function readyAt(ctx: PlanCtx, sts: StsState): number {
  const { state, config } = ctx
  if (state.subsystems.boom !== 'real') return state.now
  const boom = stsBoom(config)
  const stillS = Math.max(state.now, sts.boomUntil ?? 0)
  return (sts.boomDeg ?? boom.workingDeg) === boom.workingDeg ? stillS : stillS + boom.transitionS
}

/** Is the crane's boom up now (boom mode real)? */
const boomUp = ({ state, config }: PlanCtx, sts: StsState): boolean => state.subsystems.boom === 'real' && sts.boomDeg === stsBoom(config).stowedDeg

/**
 * Cranes that vessels moored or mooring without a plan will take soon: of the free cranes on that vessel's side of this
 * one (cranes never pass), as many as it may have. So the first ship of a pair already counts with the second.
 */
function expectedCranes(ctx: PlanCtx, vesselId: string): number {
  const { state, config } = ctx
  const here = state.vessels[vesselId].berthX ?? 0
  const rail = Object.values(state.sts)
  const own = rail.filter((c) => c.vesselId === vesselId).map((c) => c.railIndex)
  const taken = new Set<string>()
  for (const v of config.vessels) {
    const { status, berthX } = state.vessels[v.id]
    if (berthX === null || state.cranePlans[v.id] || (status !== 'mooring' && status !== 'berthed')) continue
    const free = rail.filter((c) => c.vesselId === null && !taken.has(c.id) && (berthX > here ? c.railIndex > Math.max(...own) : c.railIndex < Math.min(...own)))
    for (const c of free.slice(0, v.maxSts)) taken.add(c.id)
  }
  return taken.size
}

/**
 * Where a crane stands for the outermost boxes of each package (#663). A 20 ft box lies about 3 m off the middle of its
 * bay: two cranes two bays apart have just enough room at the middle of both, and too little for such a box. Two
 * discharged together in one lift are taken from the middle.
 */
function liftRanges({ state, config }: PlanCtx, vesselId: string): (p: PlanPackage) => { lo: number; hi: number } {
  const vessel = state.vessels[vesselId]
  const spec = vesselClass(vessel.sizeClass)
  const slotOf = new Map<string, VesselSlotState>()
  for (const s of Object.values(state.vesselSlots)) {
    if (s.vesselId !== vesselId) continue
    if (s.containerId) slotOf.set(s.containerId, s)
    if (s.plannedContainerId) slotOf.set(s.plannedContainerId, s)
  }
  return (p) => {
    const work = state.workPackages[p.id]
    const slots = work.emptyReq ? work.emptyReq.slotIds.map((id) => state.vesselSlots[id]) : work.containerIds.map((id) => slotOf.get(id))
    const halves = slots.filter((s): s is VesselSlotState => !!s && s.half !== null)
    const cells = new Map<string, number>()
    for (const s of halves) cells.set(`${s.row}:${s.tier}`, (cells.get(`${s.row}:${s.tier}`) ?? 0) + 1)
    const xs = halves.filter((s) => p.kind !== 'discharge' || !config.quay.twinLift || cells.get(`${s.row}:${s.tier}`) === 1).map((s) => slotX(spec, vessel.berthX ?? 0, p.bay, s.half))
    return { lo: Math.min(p.bayX, ...xs), hi: Math.max(p.bayX, ...xs) }
  }
}

/** No pace was measured: nothing is known of waits for boxes, so loading goes as fast as the cranes do. */
const UNLIMITED_SUPPLY = { loadBoxesPerHour: Infinity, dischargeLoadShare: 0 }

/**
 * The rail walk from now (#423) over every crane on the quay: those of other vessels follow their own plans, so a
 * neighbour in the way and the shared supply of load boxes are both seen.
 */
function walkFrom(ctx: PlanCtx, vesselId: string, pace: Pick<PlanPaceConfig, 'loadBoxesPerHour' | 'dischargeLoadShare'>, byLift = false): RailWalk {
  const { state, config } = ctx
  const byVessel = new Map<string, { packages: Record<string, PlanPackage>; params: EstimatorParams }>()
  const vesselOf = (id: string) => {
    let v = byVessel.get(id)
    if (!v) byVessel.set(id, (v = { packages: planPackages(state, id), params: estimatorParams(ctx, id) }))
    return v
  }
  const cranes: RailCrane[] = Object.values(state.sts).map((sts) => {
    const plan = sts.vesselId ? state.cranePlans[sts.vesselId] : undefined
    const own = plan?.cranes.find((c) => c.stsId === sts.id)
    const vessel = vesselOf(sts.vesselId ?? vesselId)
    const open = own ? openPackages(sts, own.packageIds, vessel.packages) : []
    const rangeOf = byLift && own ? liftRanges(ctx, sts.vesselId as string) : null
    const packages = rangeOf ? open.map((p) => ({ ...p, liftX: rangeOf(p) })) : open
    return {
      stsId: sts.id,
      railIndex: sts.railIndex,
      x: sts.gantryX,
      readyS: packages.length ? readyAt(ctx, sts) : state.now,
      boomUp: boomUp(ctx, sts),
      vesselId: sts.vesselId,
      params: vessel.params,
      packages,
    }
  })
  const supply: LoadSupply = {
    loadBoxesPerHour: pace.loadBoxesPerHour,
    dischargeLoadShare: pace.dischargeLoadShare,
    expectedCranes: expectedCranes(ctx, vesselId),
    dischargePerHour: 3600 / vesselOf(vesselId).params.cycleS,
  }
  const laydown = planLaydown(config, state.vessels[vesselId].sizeClass)
  const laid: LaidPanel[] = Object.values(state.hatchPanels)
    .filter((p) => p.siteId !== null && p.level !== null)
    .sort((a, b) => (a.level as number) - (b.level as number))
    .map((p) => ({ hatch: hatchKey(p.vesselId, p.bay), site: Math.round((p.pos.x - laydown.firstXM) / laydown.pitchM) }))
  return walkRail(config.kinematics.sts.gantry, supply, config.quay.stsMinSpacingM, laydown, cranes, laid)
}

/** The waits of the cranes working this vessel (a crane of its plan may have gone on to another). */
const waitsOf = (walk: RailWalk, state: SimState, vesselId: string): ConflictWindow[] =>
  walk.waits.filter((w) => w.waiting !== undefined && state.sts[w.waiting].vesselId === vesselId)

/** Register a crane's package list in the vessel's plan record (created on the first crane). */
export function registerCrane(ctx: PlanCtx, vesselId: string, strategy: string, sts: StsState, bays: number[]): void {
  const { state } = ctx
  const plan = (state.cranePlans[vesselId] ??= {
    vesselId,
    strategy,
    revision: 1,
    madeAtS: state.now,
    cranes: [],
    predictedConflictS: 0,
    railWaitStartS: {},
    railWaitEndS: {},
  })
  plan.cranes.push({ stsId: sts.id, railIndex: sts.railIndex, bays: [...bays], packageIds: [...sts.packageIds] })
  plan.railWaitStartS[sts.id] = state.kpis.perSts[sts.id]?.railWaitS ?? 0
  plan.railWaitEndS[sts.id] = null
}

/** Validate the plan and attach predicted times. A broken plan is an error. */
export function finishPlan(ctx: PlanCtx, vesselId: string): void {
  const { state } = ctx
  const plan = state.cranePlans[vesselId]
  const packages = planPackages(state, vesselId)
  const workBays = [...new Set(plan.cranes.flatMap((c) => c.bays))].sort((a, b) => a - b)
  const why = validatePlan({ workBays, cranes: plan.cranes, packages })
  if (why) throw new Error(`cranePlan for ${vesselId}: ${why}`)
  const params = estimatorParams(ctx, vesselId)
  const walk = params.pace ? walkFrom(ctx, vesselId, params.pace) : null
  const paths: CranePath[] = []
  for (const c of plan.cranes) {
    const sts = state.sts[c.stsId]
    const list = c.packageIds.map((id) => packages[id])
    const times = walk ? walk.times[c.stsId] : estimateTimes(params, { x: sts.gantryX, s: state.now, stsId: sts.id, boomUp: boomUp(ctx, sts) }, list)
    c.packageIds.forEach((id, i) => {
      state.workPackages[id].predictedStartS = times[i].startS
      state.workPackages[id].predictedEndS = times[i].endS
    })
    paths.push({ stsId: c.stsId, railIndex: c.railIndex, from: { x: sts.gantryX, s: state.now }, packages: list.map((p, i) => ({ bayX: p.bayX, ...times[i] })) })
  }
  plan.predictedConflictS = (walk ? waitsOf(walk, state, vesselId) : conflictsOf(ctx, vesselId, paths)).reduce((n, w) => n + (w.toS - w.fromS), 0)
}

/** A crane is through with a vessel: remember its rail wait so far. */
export function closeCrane(state: SimState, vesselId: string, stsId: string): void {
  const plan = state.cranePlans?.[vesselId]
  if (plan && plan.railWaitEndS[stsId] === null) plan.railWaitEndS[stsId] = state.kpis.perSts[stsId]?.railWaitS ?? 0
}

/**
 * Re-plan hook (called at WorkPackageCompleted). A policy returns the new crane lists, or null to keep the plan.
 * v1 policy: keep. A later policy may reorder a crane's `planned` packages; the validator keeps the rest in place.
 */
export type ReplanPolicy = (ctx: PlanCtx, plan: CranePlanRecord) => PlanCrane[] | null
export const keepPolicy: ReplanPolicy = () => null
let replanPolicy: ReplanPolicy = keepPolicy
export const setReplanPolicy = (p: ReplanPolicy): void => {
  replanPolicy = p
}

export function maybeReplan(ctx: PlanCtx, vesselId: string): void {
  const plan = ctx.state.cranePlans?.[vesselId]
  if (!plan) return
  const next = replanPolicy(ctx, plan)
  if (!next) return
  const packages = planPackages(ctx.state, vesselId)
  const previous = Object.fromEntries(plan.cranes.map((c) => [c.stsId, c.packageIds]))
  // the bays of the plan as it is: taken from `next`, a bay dropped with all its packages would pass (#663)
  const workBays = plan.cranes.flatMap((c) => c.bays).sort((a, b) => a - b)
  const why = validatePlan({ workBays, cranes: next, packages, previous })
  if (why) throw new Error(`cranePlan for ${vesselId}: ${why}`)
  plan.cranes = next
  plan.revision++
}

/** Move a crane's package before another one of its list (`neighbourBays.ts`): the plan, the crane and the order numbers. */
export function movePackageUp(state: SimState, sts: StsState, id: string, beforeId: string): void {
  const ids = cranePackageIds(state, sts).filter((p) => p !== id)
  ids.splice(ids.indexOf(beforeId), 0, id)
  sts.packageIds = [...ids]
  ids.forEach((p, i) => (state.workPackages[p].seq = i))
  const plan = sts.vesselId ? state.cranePlans?.[sts.vesselId] : undefined
  const own = plan?.cranes.find((c) => c.stsId === sts.id)
  if (!plan || !own) return
  own.packageIds = ids
  plan.revision++
}

// ── the plan read ────────────────────────────────────────────────────────

export interface PlanPackageView {
  id: string
  stsId: string
  kind: WorkPackage['kind']
  section: 'deck' | 'hold'
  bay: number
  bayX: number
  moves: number
  status: WorkPackage['status']
  /** As predicted when the plan was made. */
  plannedStartS: number
  plannedEndS: number
  /** Recalculated from where the crane is now (equal to the actual times once worked). */
  predictedStartS: number
  predictedEndS: number
  actualStartS: number | null
  actualEndS: number | null
}

export interface CranePlanView {
  vesselId: string
  strategy: string
  revision: number
  now: number
  cranes: { stsId: string; railIndex: number; bays: number[]; packages: PlanPackageView[] }[]
  conflicts: ConflictWindow[]
  /** Cranes of other vessels, with their gantry X (fixed obstacles). */
  obstacles: { stsId: string; vesselId: string; x: number }[]
  /** Gantry X of the work bays, by internal bay. */
  bayX: Record<number, number>
  minSpacingM: number
}

/** The plan with times recalculated from each crane's position now. Reads only; costs the engine nothing. */
export function readCranePlan(ctx: PlanCtx, vesselId: string, withWaits = false): CranePlanView | null {
  const { state } = ctx
  const plan = state.cranePlans?.[vesselId]
  if (!plan) return null
  const packages = planPackages(state, vesselId)
  const params = estimatorParams(ctx, vesselId)
  const now = state.now
  const pace = params.pace ?? (withWaits ? UNLIMITED_SUPPLY : null)
  const walk = pace ? walkFrom(ctx, vesselId, pace, withWaits) : null
  const paths: CranePath[] = []
  const bayX: Record<number, number> = {}
  const cranes = plan.cranes.map((c) => {
    const sts = state.sts[c.stsId]
    const list = c.packageIds.map((id) => packages[id])
    list.forEach((p) => (bayX[p.bay] = p.bayX))
    const open = list.filter((p) => p.status !== 'complete')
    const done = walk ? walk.times[c.stsId] : estimateTimes(params, { x: sts.gantryX, s: now, stsId: sts.id, boomUp: boomUp(ctx, sts) }, openPackages(sts, c.packageIds, packages))
    const times = new Map<string, PackageTime>(open.map((p, i) => [p.id, done[i]]))
    const views = list.map((p): PlanPackageView => {
      const wp = state.workPackages[p.id]
      const t = times.get(p.id)
      const startS = wp.startedAt ?? t?.startS ?? now
      return {
        id: p.id,
        stsId: c.stsId,
        kind: p.kind,
        section: p.section,
        bay: p.bay,
        bayX: p.bayX,
        moves: p.moves,
        status: p.status,
        plannedStartS: wp.predictedStartS ?? startS,
        plannedEndS: wp.predictedEndS ?? startS,
        predictedStartS: startS,
        predictedEndS: wp.completedAt ?? t?.endS ?? now,
        actualStartS: wp.startedAt,
        actualEndS: wp.completedAt,
      }
    })
    paths.push({
      stsId: c.stsId,
      railIndex: c.railIndex,
      from: { x: sts.gantryX, s: now },
      packages: views.filter((v) => v.status !== 'complete').map((v) => ({ bayX: v.bayX, startS: v.predictedStartS, endS: v.predictedEndS })),
    })
    return { stsId: c.stsId, railIndex: c.railIndex, bays: c.bays, packages: views }
  })
  const obstacles = Object.values(state.sts)
    .filter((c) => c.vesselId !== null && c.vesselId !== vesselId)
    .map((c) => ({ stsId: c.id, vesselId: c.vesselId as string, x: c.gantryX }))
  return {
    vesselId,
    strategy: plan.strategy,
    revision: plan.revision,
    now,
    cranes,
    conflicts: walk ? waitsOf(walk, state, vesselId) : conflictsOf(ctx, vesselId, paths),
    obstacles,
    bayX,
    minSpacingM: ctx.config.quay.stsMinSpacingM,
  }
}

/**
 * The plan read for other crane lists than the vessel's own (#663): before its cranes are assigned (`free` cranes then
 * count as assigned), or as they would be after a change. Cranes that wait for each other count in the times on every
 * terminal, with a measured pace or not, and so does where in its bay a 20 ft box lies (`liftRanges`): without that, splits that share a busy crane all end at the same time. Reads only.
 */
export function estimateCranes(ctx: PlanCtx, vesselId: string, cranes: PlanCrane[]): CranePlanView {
  const { state } = ctx
  const now = state.now
  const known = state.cranePlans[vesselId]
  const plan: CranePlanRecord = { ...(known ?? { vesselId, strategy: '', revision: 0, madeAtS: now, predictedConflictS: 0, railWaitStartS: {}, railWaitEndS: {} }), cranes }
  const sts = { ...state.sts }
  for (const c of cranes) if (sts[c.stsId].vesselId === null) sts[c.stsId] = { ...sts[c.stsId], vesselId, bays: c.bays, packageIds: c.packageIds, workQueue: [], activePackageId: null }
  return readCranePlan({ ...ctx, state: { ...state, sts, cranePlans: { ...state.cranePlans, [vesselId]: plan } } }, vesselId, true) as CranePlanView
}

// ── plan accuracy ────────────────────────────────────────────────────────

export interface PlanAccuracy {
  vesselId: string
  strategy: string
  revision: number
  predictedFinishS: number | null
  actualFinishS: number | null
  predictedConflictS: number
  actualRailWaitS: number
  meanStartErrorS: number | null
  packages: number
  worked: number
}

/** Per vessel: predicted against actual finish, predicted conflict against actual rail wait, mean start error. */
export function planAccuracy(state: SimState): PlanAccuracy[] {
  const out: PlanAccuracy[] = []
  for (const plan of Object.values(state.cranePlans ?? {})) {
    const ids = plan.cranes.flatMap((c) => c.packageIds)
    const pkgs = ids.map((id) => state.workPackages[id])
    const ends = pkgs.map((p) => p.predictedEndS).filter((x): x is number => x !== undefined)
    const allDone = pkgs.length > 0 && pkgs.every((p) => p.status === 'complete')
    const errs = pkgs.filter((p) => p.startedAt !== null && p.predictedStartS !== undefined).map((p) => Math.abs((p.startedAt as number) - (p.predictedStartS as number)))
    let wait = 0
    for (const c of plan.cranes) {
      const end = plan.railWaitEndS[c.stsId] ?? state.kpis.perSts[c.stsId]?.railWaitS ?? 0
      wait += end - (plan.railWaitStartS[c.stsId] ?? 0)
    }
    out.push({
      vesselId: plan.vesselId,
      strategy: plan.strategy,
      revision: plan.revision,
      predictedFinishS: ends.length ? Math.max(...ends) : null,
      actualFinishS: allDone ? Math.max(...pkgs.map((p) => p.completedAt as number)) : null,
      predictedConflictS: Math.round(plan.predictedConflictS * 1000) / 1000,
      actualRailWaitS: Math.round(wait * 1000) / 1000,
      meanStartErrorS: errs.length ? Math.round((errs.reduce((a, b) => a + b, 0) / errs.length) * 1000) / 1000 : null,
      packages: pkgs.length,
      worked: errs.length,
    })
  }
  return out
}
